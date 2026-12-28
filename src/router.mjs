/**
 * CM AI Agent v4.0.0 — Keshav Raj — Creative Mind Studios
 *
 * Multi-provider model router with round-robin API key rotation, automatic
 * fallback routing, cooldown recovery, and SSE streaming safety guards.
 */
import { resolveTargets } from './config.mjs';
import { estimateTokens } from './quota.mjs';
import {
  anthropicToOpenAiRequest,
  anthropicToOpenAiResponse,
  makeId,
  openAiToAnthropicRequest,
  openAiToAnthropicResponse,
  parseSseStream,
  streamAnthropicAsOpenAi,
  streamOpenAiAsAnthropic,
} from './translators.mjs';

const RETRYABLE_STATUSES = new Set([401, 402, 403, 408, 429, 500, 502, 503, 504]);

export class ModelRouter {
  constructor(config, quota) {
    this.config = config;
    this.quota = quota;
    this.keyCursor = new Map();
  }

  updateConfig(nextConfig) {
    this.config = nextConfig;
  }

  getOrderedKeys(provider) {
    if (!provider.keys || provider.keys.length === 0) {
      return provider.requiresKey ? [] : [{ slot: 0, key: null }];
    }
    const total = provider.keys.length;
    const start = (this.keyCursor.get(provider.id) || 0) % total;
    this.keyCursor.set(provider.id, (start + 1) % total);

    const active = [];
    const cooling = [];
    for (let i = 0; i < total; i += 1) {
      const slot = (start + i) % total;
      const entry = { slot, key: provider.keys[slot] };
      if (this.quota.isKeyCooling(provider.id, slot)) cooling.push(entry);
      else active.push(entry);
    }
    return active.length > 0 ? active : cooling;
  }

  buildCooldownSec(status, response) {
    const retryAfter = response?.headers?.get?.('retry-after');
    if (retryAfter) {
      const sec = Number(retryAfter);
      if (Number.isFinite(sec) && sec > 0) return Math.min(900, sec);
    }
    if (status === 429) return 60;
    if (status === 401 || status === 403) return 300;
    if (status === 402) return 300;
    return 30;
  }

  async #fetchWithTimeout(url, options, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`Timeout after ${timeoutMs}ms`)), timeoutMs);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Dispatch an OpenAI Chat Completions request (streaming or JSON) across
   * fallback targets and rotated API keys.
   */
  async handleChatCompletion(body, res) {
    if (this.quota.isSoftLimitExceeded()) {
      return {
        status: 429,
        payload: {
          error: {
            message: `Local hourly soft token limit reached. Resets in ${this.quota.getResetCountdown().formattedCountdown}.`,
            type: 'local_quota_exceeded',
          },
        },
      };
    }

    const { alias, requestedModel, targets } = resolveTargets(this.config, body.model);
    const timeoutMs = alias?.timeoutMs || this.config.defaultTimeoutMs;
    const estPrompt = estimateTokens(body.messages || []);
    const attempts = [];

    const configuredTargets = targets.filter((t) => this.config.providers[t.provider]?.configured);
    if (configuredTargets.length === 0) {
      const hint = 'Open the CM AI Agent dashboard at http://127.0.0.1:' + this.config.port + ' (Providers tab) or paste a free API key in .env (GEMINI_API_KEY, GROQ_API_KEY, CEREBRAS_API_KEY, OPENROUTER_API_KEY) or set ENABLE_OLLAMA=true.';
      return {
        status: 503,
        payload: {
          error: {
            message: `No upstream provider is configured yet. ${hint}`,
            type: 'no_provider_configured',
            requested_model: requestedModel,
            checked_providers: targets.map((t) => t.provider),
          },
        },
      };
    }

    for (let tIdx = 0; tIdx < configuredTargets.length; tIdx += 1) {
      const target = configuredTargets[tIdx];
      const provider = this.config.providers[target.provider];
      const keyList = this.getOrderedKeys(provider);
      const didFallback = tIdx > 0;

      for (const { slot, key } of keyList) {
        const started = Date.now();
        try {
          if (provider.dialect === 'anthropic-messages') {
            const payload = openAiToAnthropicRequest(body, target.model, this.config.defaults);
            const upstream = await this.#fetchWithTimeout(
              `${provider.baseUrl}/messages`,
              {
                method: 'POST',
                headers: {
                  'content-type': 'application/json',
                  'x-api-key': key,
                  'anthropic-version': provider.anthropicVersion || '2023-06-01',
                  ...provider.extraHeaders,
                },
                body: JSON.stringify(payload),
              },
              timeoutMs,
            );
            if (!upstream.ok) {
              const errText = await upstream.text().catch(() => '');
              this.quota.recordError({
                providerId: provider.id,
                keySlot: slot,
                aliasId: alias?.id || requestedModel,
                model: target.model,
                status: upstream.status,
                latencyMs: Date.now() - started,
                reason: errText.slice(0, 120),
              });
              attempts.push({ provider: provider.id, model: target.model, keySlot: slot + 1, status: upstream.status, detail: errText.slice(0, 180) });
              if (RETRYABLE_STATUSES.has(upstream.status)) {
                this.quota.cooldownKey(provider.id, slot, this.buildCooldownSec(upstream.status, upstream), `http_${upstream.status}`);
                continue;
              }
              return { status: upstream.status, payload: { error: { message: errText || `Upstream error ${upstream.status}`, type: 'upstream_error' } } };
            }

            if (body.stream) {
              res.writeHead(200, {
                'content-type': 'text/event-stream; charset=utf-8',
                'cache-control': 'no-cache, no-transform',
                connection: 'keep-alive',
                'x-ai-hub-provider': provider.id,
                'x-ai-hub-model': target.model,
              });
              const usage = await streamAnthropicAsOpenAi(upstream.body, res, requestedModel);
              this.quota.recordSuccess({
                providerId: provider.id,
                model: target.model,
                aliasId: alias?.id || requestedModel,
                keySlot: slot,
                promptTokens: usage.promptTokens || estPrompt,
                completionTokens: usage.completionTokens,
                latencyMs: Date.now() - started,
                didFallback,
              });
              return { streamed: true };
            }

            const data = await upstream.json();
            const converted = anthropicToOpenAiResponse(data, requestedModel);
            this.quota.recordSuccess({
              providerId: provider.id,
              model: target.model,
              aliasId: alias?.id || requestedModel,
              keySlot: slot,
              promptTokens: converted.usage.prompt_tokens || estPrompt,
              completionTokens: converted.usage.completion_tokens,
              latencyMs: Date.now() - started,
              didFallback,
            });
            return {
              status: 200,
              headers: { 'x-ai-hub-provider': provider.id, 'x-ai-hub-model': target.model },
              payload: converted,
            };
          }

          // OpenAI-compatible upstream (Gemini, Groq, OpenRouter, OpenAI, Codestral, Ollama)
          const headers = {
            'content-type': 'application/json',
            ...provider.extraHeaders,
          };
          if (key) headers.authorization = `Bearer ${key}`;

          const isOpenAiAstra = provider.id === 'openai' && /^gpt-6\.3-astra/i.test(target.model);
          const payload = {
            ...body,
            model: target.model,
            temperature: body.temperature ?? alias?.temperature ?? this.config.defaults.temperature,
            top_p: body.top_p ?? alias?.topP ?? this.config.defaults.top_p,
            max_tokens: body.max_completion_tokens || body.max_tokens || alias?.maxOutputTokens || this.config.defaults.max_tokens,
          };
          if (isOpenAiAstra) {
            payload.max_completion_tokens = body.max_completion_tokens || body.max_tokens || alias?.maxOutputTokens || this.config.defaults.max_tokens;
            delete payload.max_tokens;
            delete payload.temperature;
            delete payload.top_p;
            delete payload.logprobs;
            delete payload.top_logprobs;
          } else if (payload.max_completion_tokens) {
            // Avoid sending both max_tokens and max_completion_tokens to strict OpenAI-compat servers.
            delete payload.max_tokens;
          }
          if (body.stream && provider.supportsStreamUsage && !payload.stream_options) {
            payload.stream_options = { include_usage: true };
          }

          let upstream = await this.#fetchWithTimeout(
            `${provider.baseUrl}/chat/completions`,
            { method: 'POST', headers, body: JSON.stringify(payload) },
            timeoutMs,
          );

          // Retry once without stream_options if upstream rejects it.
          if (upstream.status === 400 && payload.stream_options) {
            const retryPayload = { ...payload };
            delete retryPayload.stream_options;
            upstream = await this.#fetchWithTimeout(
              `${provider.baseUrl}/chat/completions`,
              { method: 'POST', headers, body: JSON.stringify(retryPayload) },
              timeoutMs,
            );
          }

          if (!upstream.ok) {
            const errText = await upstream.text().catch(() => '');
            this.quota.recordError({
              providerId: provider.id,
              keySlot: slot,
              aliasId: alias?.id || requestedModel,
              model: target.model,
              status: upstream.status,
              latencyMs: Date.now() - started,
              reason: errText.slice(0, 120),
            });
            attempts.push({ provider: provider.id, model: target.model, keySlot: slot + 1, status: upstream.status, detail: errText.slice(0, 180) });
            if (RETRYABLE_STATUSES.has(upstream.status)) {
              this.quota.cooldownKey(provider.id, slot, this.buildCooldownSec(upstream.status, upstream), `http_${upstream.status}`);
              continue;
            }
            return { status: upstream.status, payload: { error: { message: errText || `Upstream error ${upstream.status}`, type: 'upstream_error' } } };
          }

          if (body.stream) {
            res.writeHead(200, {
              'content-type': 'text/event-stream; charset=utf-8',
              'cache-control': 'no-cache, no-transform',
              connection: 'keep-alive',
              'x-ai-hub-provider': provider.id,
              'x-ai-hub-model': target.model,
            });
            let promptTokens = estPrompt;
            let completionTokens = 0;
            let textSeen = '';
            let sawDone = false;
            for await (const frame of parseSseStream(upstream.body)) {
              res.write(`data: ${frame.data}\n\n`);
              if (frame.data === '[DONE]') {
                sawDone = true;
                continue;
              }
              try {
                const parsed = JSON.parse(frame.data);
                if (parsed.usage) {
                  promptTokens = parsed.usage.prompt_tokens ?? promptTokens;
                  completionTokens = parsed.usage.completion_tokens ?? completionTokens;
                }
                const delta = parsed.choices?.[0]?.delta?.content;
                if (delta) textSeen += delta;
              } catch {
                // passthrough frame
              }
            }
            if (!sawDone) res.write('data: [DONE]\n\n');
            res.end();
            this.quota.recordSuccess({
              providerId: provider.id,
              model: target.model,
              aliasId: alias?.id || requestedModel,
              keySlot: slot,
              promptTokens,
              completionTokens: completionTokens || estimateTokens(textSeen),
              latencyMs: Date.now() - started,
              didFallback,
            });
            return { streamed: true };
          }

          const data = await upstream.json();
          const promptTokens = data.usage?.prompt_tokens ?? estPrompt;
          const completionTokens = data.usage?.completion_tokens
            ?? estimateTokens(data.choices?.[0]?.message?.content || '');
          this.quota.recordSuccess({
            providerId: provider.id,
            model: target.model,
            aliasId: alias?.id || requestedModel,
            keySlot: slot,
            promptTokens,
            completionTokens,
            latencyMs: Date.now() - started,
            didFallback,
          });
          return {
            status: 200,
            headers: { 'x-ai-hub-provider': provider.id, 'x-ai-hub-model': target.model },
            payload: { ...data, model: requestedModel },
          };
        } catch (err) {
          this.quota.recordError({
            providerId: provider.id,
            keySlot: slot,
            aliasId: alias?.id || requestedModel,
            model: target.model,
            status: 'network_error',
            latencyMs: Date.now() - started,
            reason: String(err?.message || err).slice(0, 120),
          });
          this.quota.cooldownKey(provider.id, slot, 30, 'network_error');
          attempts.push({ provider: provider.id, model: target.model, keySlot: slot + 1, status: 'network_error', detail: String(err?.message || err).slice(0, 180) });
          if (res?.headersSent) {
            try {
              res.end();
            } catch {
              // ignore
            }
            return { streamed: true };
          }
        }
      }
    }

    const all429 = attempts.length > 0 && attempts.every((a) => a.status === 429);
    return {
      status: all429 ? 429 : 502,
      payload: {
        error: {
          message: 'All configured upstream targets failed.',
          type: 'all_upstreams_failed',
          attempts,
        },
      },
    };
  }

  /**
   * Native Anthropic /v1/messages endpoint (for Claude Code and Anthropic SDKs).
   */
  async handleAnthropicMessages(body, res) {
    if (this.quota.isSoftLimitExceeded()) {
      return {
        status: 429,
        payload: {
          type: 'error',
          error: {
            type: 'rate_limit_error',
            message: `Local hourly soft token limit reached. Resets in ${this.quota.getResetCountdown().formattedCountdown}.`,
          },
        },
      };
    }

    const { alias, requestedModel, targets } = resolveTargets(this.config, body.model || 'claude-smart');
    const timeoutMs = alias?.timeoutMs || this.config.defaultTimeoutMs;
    const estPrompt = estimateTokens(body.messages || []);
    const configuredTargets = targets.filter((t) => this.config.providers[t.provider]?.configured);

    if (configuredTargets.length === 0) {
      return {
        status: 503,
        payload: {
          type: 'error',
          error: {
            type: 'api_error',
            message: 'No upstream provider is configured yet. Paste API keys in .env and restart the gateway.',
          },
        },
      };
    }

    const attempts = [];
    for (let tIdx = 0; tIdx < configuredTargets.length; tIdx += 1) {
      const target = configuredTargets[tIdx];
      const provider = this.config.providers[target.provider];
      const keyList = this.getOrderedKeys(provider);
      const didFallback = tIdx > 0;

      for (const { slot, key } of keyList) {
        const started = Date.now();
        try {
          if (provider.dialect === 'anthropic-messages') {
            const payload = { ...body, model: target.model };
            const upstream = await this.#fetchWithTimeout(
              `${provider.baseUrl}/messages`,
              {
                method: 'POST',
                headers: {
                  'content-type': 'application/json',
                  'x-api-key': key,
                  'anthropic-version': provider.anthropicVersion || '2023-06-01',
                  ...provider.extraHeaders,
                },
                body: JSON.stringify(payload),
              },
              timeoutMs,
            );
            if (!upstream.ok) {
              const errText = await upstream.text().catch(() => '');
              this.quota.recordError({ providerId: provider.id, keySlot: slot });
              attempts.push({ provider: provider.id, model: target.model, keySlot: slot + 1, status: upstream.status });
              if (RETRYABLE_STATUSES.has(upstream.status)) {
                this.quota.cooldownKey(provider.id, slot, this.buildCooldownSec(upstream.status, upstream), `http_${upstream.status}`);
                continue;
              }
              return { status: upstream.status, payload: { type: 'error', error: { type: 'api_error', message: errText } } };
            }
            if (body.stream) {
              res.writeHead(200, {
                'content-type': 'text/event-stream; charset=utf-8',
                'cache-control': 'no-cache, no-transform',
                connection: 'keep-alive',
              });
              let promptTokens = estPrompt;
              let completionTokens = 0;
              for await (const frame of parseSseStream(upstream.body)) {
                res.write(`event: ${frame.event}\ndata: ${frame.data}\n\n`);
                try {
                  const evt = JSON.parse(frame.data);
                  if (evt.message?.usage?.input_tokens) promptTokens = evt.message.usage.input_tokens;
                  if (evt.usage?.output_tokens) completionTokens = evt.usage.output_tokens;
                } catch {
                  // ignore
                }
              }
              res.end();
              this.quota.recordSuccess({
                providerId: provider.id,
                model: target.model,
                aliasId: alias?.id || requestedModel,
                keySlot: slot,
                promptTokens,
                completionTokens,
                latencyMs: Date.now() - started,
                didFallback,
              });
              return { streamed: true };
            }
            const data = await upstream.json();
            this.quota.recordSuccess({
              providerId: provider.id,
              model: target.model,
              aliasId: alias?.id || requestedModel,
              keySlot: slot,
              promptTokens: data.usage?.input_tokens ?? estPrompt,
              completionTokens: data.usage?.output_tokens ?? 0,
              latencyMs: Date.now() - started,
              didFallback,
            });
            return { status: 200, payload: data };
          }

          // Translate Anthropic -> OpenAI-compatible upstream
          const chatReq = { ...anthropicToOpenAiRequest(body), model: target.model };
          const headers = { 'content-type': 'application/json', ...provider.extraHeaders };
          if (key) headers.authorization = `Bearer ${key}`;
          const upstream = await this.#fetchWithTimeout(
            `${provider.baseUrl}/chat/completions`,
            { method: 'POST', headers, body: JSON.stringify(chatReq) },
            timeoutMs,
          );
          if (!upstream.ok) {
            const errText = await upstream.text().catch(() => '');
            this.quota.recordError({ providerId: provider.id, keySlot: slot });
            attempts.push({ provider: provider.id, model: target.model, keySlot: slot + 1, status: upstream.status, detail: errText.slice(0, 120) });
            if (RETRYABLE_STATUSES.has(upstream.status)) {
              this.quota.cooldownKey(provider.id, slot, this.buildCooldownSec(upstream.status, upstream), `http_${upstream.status}`);
              continue;
            }
            return { status: upstream.status, payload: { type: 'error', error: { type: 'api_error', message: errText } } };
          }
          if (body.stream) {
            res.writeHead(200, {
              'content-type': 'text/event-stream; charset=utf-8',
              'cache-control': 'no-cache, no-transform',
              connection: 'keep-alive',
            });
            const usage = await streamOpenAiAsAnthropic(upstream.body, res, requestedModel, estPrompt);
            this.quota.recordSuccess({
              providerId: provider.id,
              model: target.model,
              aliasId: alias?.id || requestedModel,
              keySlot: slot,
              promptTokens: usage.promptTokens,
              completionTokens: usage.completionTokens,
              latencyMs: Date.now() - started,
              didFallback,
            });
            return { streamed: true };
          }
          const data = await upstream.json();
          const converted = openAiToAnthropicResponse(data, requestedModel);
          this.quota.recordSuccess({
            providerId: provider.id,
            model: target.model,
            aliasId: alias?.id || requestedModel,
            keySlot: slot,
            promptTokens: converted.usage.input_tokens || estPrompt,
            completionTokens: converted.usage.output_tokens,
            latencyMs: Date.now() - started,
            didFallback,
          });
          return { status: 200, payload: converted };
        } catch (err) {
          this.quota.recordError({
            providerId: provider.id,
            keySlot: slot,
            aliasId: alias?.id || requestedModel,
            model: target.model,
            status: 'network_error',
            latencyMs: Date.now() - started,
            reason: String(err?.message || err).slice(0, 120),
          });
          this.quota.cooldownKey(provider.id, slot, 30, 'network_error');
          attempts.push({ provider: provider.id, model: target.model, keySlot: slot + 1, status: 'network_error', detail: String(err?.message || err).slice(0, 120) });
          if (res?.headersSent) {
            try {
              res.end();
            } catch {
              // ignore
            }
            return { streamed: true };
          }
        }
      }
      if (res?.headersSent) {
        try {
          res.end();
        } catch {
          // ignore
        }
        return { streamed: true };
      }
    }

    return {
      status: 502,
      payload: { type: 'error', error: { type: 'api_error', message: 'All configured upstreams failed.', attempts } },
    };
  }

  /**
   * Legacy /v1/completions + FIM (prompt + suffix) endpoint for autocomplete tools.
   */
  async handleCompletionOrFim(body, res) {
    const requestedModel = body.model || 'codex-fim';
    const prompt = typeof body.prompt === 'string' ? body.prompt : (Array.isArray(body.prompt) ? body.prompt.join('\n') : '');
    const suffix = typeof body.suffix === 'string' ? body.suffix : '';
    const { targets } = resolveTargets(this.config, requestedModel);

    // Try native FIM first if suffix is provided.
    if (suffix) {
      for (const target of targets) {
        const provider = this.config.providers[target.provider];
        if (!provider?.configured || !provider.supportsFim) continue;
        const started = Date.now();
        try {
          if (provider.id === 'codestral' && provider.fimEndpoint) {
            const key = provider.keys[0];
            const upstream = await this.#fetchWithTimeout(
              provider.fimEndpoint,
              {
                method: 'POST',
                headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
                body: JSON.stringify({
                  model: target.model,
                  prompt,
                  suffix,
                  max_tokens: body.max_tokens || 256,
                  temperature: body.temperature ?? 0,
                  stop: body.stop,
                }),
              },
              15000,
            );
            if (upstream.ok) {
              const data = await upstream.json();
              const text = data.choices?.[0]?.message?.content ?? data.choices?.[0]?.text ?? '';
              this.quota.recordSuccess({
                providerId: provider.id,
                model: target.model,
                aliasId: requestedModel,
                keySlot: 0,
                promptTokens: data.usage?.prompt_tokens ?? estimateTokens(prompt + suffix),
                completionTokens: data.usage?.completion_tokens ?? estimateTokens(text),
                latencyMs: Date.now() - started,
              });
              return {
                status: 200,
                payload: {
                  id: makeId('cmpl'),
                  object: 'text_completion',
                  created: Math.floor(Date.now() / 1000),
                  model: requestedModel,
                  choices: [{ text, index: 0, finish_reason: 'stop' }],
                  usage: data.usage || undefined,
                },
              };
            }
          } else if (provider.id === 'ollama') {
            const upstream = await this.#fetchWithTimeout(
              `${provider.nativeBaseUrl}/api/generate`,
              {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                  model: target.model,
                  prompt,
                  suffix,
                  stream: false,
                  options: { num_predict: body.max_tokens || 256, temperature: body.temperature ?? 0 },
                }),
              },
              20000,
            );
            if (upstream.ok) {
              const data = await upstream.json();
              const text = data.response || '';
              this.quota.recordSuccess({
                providerId: provider.id,
                model: target.model,
                aliasId: requestedModel,
                keySlot: 0,
                promptTokens: data.prompt_eval_count ?? estimateTokens(prompt + suffix),
                completionTokens: data.eval_count ?? estimateTokens(text),
                latencyMs: Date.now() - started,
              });
              return {
                status: 200,
                payload: {
                  id: makeId('cmpl'),
                  object: 'text_completion',
                  created: Math.floor(Date.now() / 1000),
                  model: requestedModel,
                  choices: [{ text, index: 0, finish_reason: 'stop' }],
                },
              };
            }
          }
        } catch {
          // Fall through to chat-based FIM fallback
        }
      }
    }

    // Fallback: route via chat completion with crisp FIM prompt.
    const chatPrompt = suffix
      ? `Complete the code directly at <CURSOR>. Output ONLY the missing code snippet, no markdown fences, no explanation.\n\n${prompt}<CURSOR>${suffix}`
      : prompt;
    const chatResult = await this.handleChatCompletion(
      {
        model: requestedModel,
        messages: [{ role: 'user', content: chatPrompt }],
        max_tokens: body.max_tokens || 512,
        temperature: body.temperature ?? 0,
        stop: body.stop,
        stream: false,
      },
      res,
    );
    if (chatResult.status !== 200) return chatResult;
    const text = chatResult.payload?.choices?.[0]?.message?.content || '';
    return {
      status: 200,
      payload: {
        id: makeId('cmpl'),
        object: 'text_completion',
        created: Math.floor(Date.now() / 1000),
        model: requestedModel,
        choices: [{ text, index: 0, finish_reason: 'stop' }],
        usage: chatResult.payload?.usage,
      },
    };
  }
}
