/**
 * CM AI Agent v4.0.0 — Keshav Raj · Creative Mind Studios
 *
 * Zero-dependency loopback-only AI gateway & local web dashboard exposing:
 *   - Web Dashboard UI       : GET  /  (and /dashboard)
 *   - OpenAI Chat / SSE      : POST /v1/chat/completions
 *   - OpenAI Models          : GET  /v1/models
 *   - OpenAI Responses (Codex): POST /v1/responses
 *   - Legacy + FIM           : POST /v1/completions
 *   - Anthropic Messages     : POST /v1/messages
 *   - Health & Telemetry     : GET  /health, GET /usage, POST /usage/reset
 *   - Local Admin UI API     : /api/* (loopback + same-origin protected)
 */
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
  applyByomUpdate,
  checkByomUpdate,
  exportByomConfig,
  getByomSnapshot,
  importByomConfig,
  invalidateByomCache,
  manageChatgptPool,
  mirrorProviderToByom,
  runByomDoctor,
  runByomFix,
  runDetectLocal,
  runTestTools,
  syncHubToByom,
  updateByomSettings,
} from './byom-engine.mjs';
import {
  customProviderEnvKey,
  getModelStatus,
  loadConfig,
  loadCustomProviders,
  sanitizeProviderId,
  saveCustomProviders,
} from './config.mjs';
import {
  APP_META,
  loadEnv,
  maskSecret,
  ROOT_DIR,
  SOURCE_DIR,
  updateEnvFile,
} from './env.mjs';
import { QuotaManager } from './quota.mjs';
import { ModelRouter } from './router.mjs';
import {
  chatToResponsesObject,
  emitResponsesSseFromObject,
  responsesToChatRequest,
} from './translators.mjs';

const MAX_BODY_BYTES = 25 * 1024 * 1024;
const PID_FILE = path.join(ROOT_DIR, 'data', 'gateway.pid');
const PUBLIC_DIR = path.join(SOURCE_DIR, 'public');

const ALLOWED_ENV_KEYS = new Set([
  'GATEWAY_API_KEY',
  'RESET_INTERVAL_MINUTES',
  'HOURLY_SOFT_TOKEN_LIMIT',
  'AUTO_FALLBACK',
  'PERSIST_USAGE',
  'DEFAULT_TIMEOUT_MS',
  'GEMINI_API_KEY',
  'GOOGLE_AI_STUDIO_KEY',
  'GEMINI_API_KEYS',
  'GROQ_API_KEY',
  'GROQ_API_KEYS',
  'OPENROUTER_API_KEY',
  'OPENROUTER_API_KEYS',
  'OPENROUTER_SITE_URL',
  'OPENROUTER_APP_NAME',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_API_KEYS',
  'OPENAI_API_KEY',
  'OPENAI_API_KEYS',
  'CODESTRAL_API_KEY',
  'MISTRAL_API_KEY',
  'HF_TOKEN',
  'HF_TOKENS',
  'CEREBRAS_API_KEY',
  'CEREBRAS_API_KEYS',
  'OLLAMA_BASE_URL',
  'ENABLE_OLLAMA',
  'LMSTUDIO_BASE_URL',
  'ENABLE_LMSTUDIO',
  'VLLM_BASE_URL',
  'ENABLE_VLLM',
  'CUSTOM_PROXY_BASE_URL',
  'CUSTOM_PROXY_API_KEY',
  'ENABLE_CUSTOM_PROXY',
]);

let envState = loadEnv(ROOT_DIR);
let config = loadConfig(envState.env, ROOT_DIR);
const quota = new QuotaManager({
  intervalMinutes: config.resetIntervalMinutes,
  softTokenLimit: config.hourlySoftTokenLimit,
  persist: config.persistUsage,
  rootDir: ROOT_DIR,
});
const router = new ModelRouter(config, quota);
const startedAt = new Date().toISOString();

function reloadRuntimeConfig() {
  envState = loadEnv(ROOT_DIR);
  const next = loadConfig(envState.env, ROOT_DIR);
  // Keep bound host/port in sync with the running listener.
  next.host = config.host;
  next.port = config.port;
  config = next;
  quota.updateSettings({
    intervalMinutes: config.resetIntervalMinutes,
    softTokenLimit: config.hourlySoftTokenLimit,
    persist: config.persistUsage,
  });
  router.updateConfig(config);
  return config;
}

function safeCompare(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isLoopbackAddress(addr) {
  const v = String(addr || '').trim();
  return v === '127.0.0.1' || v === '::1' || v === '::ffff:127.0.0.1';
}

function isLoopbackOrigin(origin) {
  if (!origin) return true;
  return /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(origin);
}

function isLoopbackHostHeader(hostHeader) {
  if (!hostHeader) return false;
  try {
    const { hostname } = new URL(`http://${hostHeader}`);
    return ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(hostname.toLowerCase());
  } catch {
    return false;
  }
}

function getPublicHost() {
  const configuredHost = String(envState.env.GATEWAY_PUBLIC_HOST || config.host || '127.0.0.1').trim();
  if (configuredHost === '0.0.0.0' || configuredHost === '::' || configuredHost === '::0') return '127.0.0.1';
  return configuredHost.replace(/^\\[|\\]$/g, '') || '127.0.0.1';
}

function getPublicBaseUrl() {
  const publicHost = getPublicHost();
  const host = publicHost.includes(':') ? `[${publicHost}]` : publicHost;
  return `http://${host}:${config.port}`;
}

function isAuthorized(req) {
  if (!config.gatewayApiKey) return true;
  const auth = req.headers.authorization || '';
  const bearer = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
  const xApiKey = String(req.headers['x-api-key'] || '').trim();
  const xGoogKey = String(req.headers['x-goog-api-key'] || '').trim();
  const supplied = bearer || xApiKey || xGoogKey;
  if (!supplied) return false;
  return safeCompare(supplied, config.gatewayApiKey);
}

function isAdminAllowed(req) {
  const origin = req.headers.origin;
  const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') return false;

  if (isLoopbackAddress(req.socket?.remoteAddress)) {
    return isLoopbackOrigin(origin);
  }

  // Docker publishes the service only on host loopback. The browser reaches the
  // container through a bridge address, so its peer IP is not loopback there.
  // Require the explicit Docker opt-in plus loopback Host/Origin to preserve
  // same-origin CSRF protection for that local-only port mapping.
  return process.env.CM_AI_DOCKER_LOCAL_UI === 'true'
    && isLoopbackHostHeader(req.headers.host)
    && (!origin || isLoopbackOrigin(origin));
}

function setSecurityAndCors(req, res) {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'no-referrer');
  const origin = req.headers.origin;
  if (origin && isLoopbackOrigin(origin)) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('vary', 'Origin');
    res.setHeader('access-control-allow-headers', 'authorization, content-type, x-api-key, x-goog-api-key, anthropic-version, x-hub-ui');
    res.setHeader('access-control-allow-methods', 'GET, POST, PUT, DELETE, OPTIONS');
  }
}

function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.headersSent) return;
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function serveStaticFile(res, fileName, contentType) {
  const safePath = path.join(PUBLIC_DIR, fileName);
  if (!safePath.startsWith(PUBLIC_DIR) || !fs.existsSync(safePath)) {
    return sendJson(res, 404, { error: { message: 'Asset not found', type: 'not_found' } });
  }
  const content = fs.readFileSync(safePath);
  res.writeHead(200, {
    'content-type': contentType,
    'content-length': content.length,
    'cache-control': 'no-cache',
  });
  res.end(content);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        reject(Object.assign(new Error('Request body exceeds 10MB limit'), { status: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(Object.assign(new Error('Invalid JSON payload'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function isValidHttpUrl(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        reject(Object.assign(new Error('Request body exceeds 25MB limit'), { status: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function getAudioCapabilities() {
  const groqReady = Boolean(config.providers.groq?.configured);
  const openaiReady = Boolean(config.providers.openai?.configured);
  return {
    browserMicAndTts: true,
    sttCloudReady: groqReady || openaiReady,
    sttProvider: groqReady ? 'groq' : (openaiReady ? 'openai' : null),
    sttModel: groqReady ? 'whisper-large-v3-turbo' : (openaiReady ? 'whisper-1' : null),
    ttsCloudReady: openaiReady,
    ttsProvider: openaiReady ? 'openai' : null,
    ttsModel: openaiReady ? 'gpt-4o-mini-tts' : null,
  };
}

async function handleAudioTranscriptionProxy(req, res) {
  const caps = getAudioCapabilities();
  if (!caps.sttCloudReady) {
    return sendJson(res, 503, {
      error: {
        message: 'No cloud STT (Whisper) provider configured yet. Add GROQ_API_KEY (free tier) or OPENAI_API_KEY in .env / Providers tab, or use the zero-key Browser Mic in Voice Studio.',
        type: 'no_audio_provider_configured',
      },
    });
  }
  const provider = config.providers[caps.sttProvider];
  const key = provider.keys[0];
  const contentType = String(req.headers['content-type'] || '');
  if (!contentType.includes('multipart/form-data')) {
    return sendJson(res, 400, {
      error: { message: 'Expected multipart/form-data with audio `file` field.', type: 'validation_error' },
    });
  }
  const rawBody = await readRawBody(req);
  const upstreamUrl = `${provider.baseUrl}/audio/transcriptions`;
  const upstream = await fetch(upstreamUrl, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${key}`,
      'content-type': contentType,
    },
    body: rawBody,
  });
  const respType = upstream.headers.get('content-type') || 'application/json; charset=utf-8';
  const buf = Buffer.from(await upstream.arrayBuffer());
  res.writeHead(upstream.status, {
    'content-type': respType,
    'content-length': buf.length,
    'x-ai-hub-provider': provider.id,
  });
  res.end(buf);
}

async function handleAudioSpeechProxy(req, res) {
  const caps = getAudioCapabilities();
  if (!caps.ttsCloudReady) {
    return sendJson(res, 503, {
      error: {
        message: 'No cloud TTS provider configured yet. Add OPENAI_API_KEY in .env / Providers tab, or use the zero-key Browser Voice (SpeechSynthesis) inside Voice Studio.',
        type: 'no_audio_provider_configured',
      },
    });
  }
  const body = await readJsonBody(req);
  const provider = config.providers.openai;
  const key = provider.keys[0];
  const payload = {
    model: body.model || 'gpt-4o-mini-tts',
    input: String(body.input || ''),
    voice: body.voice || 'alloy',
    response_format: body.response_format || 'mp3',
  };
  if (body.speed !== undefined) payload.speed = body.speed;
  const upstream = await fetch(`${provider.baseUrl}/audio/speech`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const respType = upstream.headers.get('content-type') || 'audio/mpeg';
  const buf = Buffer.from(await upstream.arrayBuffer());
  res.writeHead(upstream.status, {
    'content-type': respType,
    'content-length': buf.length,
    'x-ai-hub-provider': 'openai',
  });
  res.end(buf);
}

function buildHealthPayload() {
  const providers = Object.values(config.providers).map((p) => ({
    id: p.id,
    label: p.label,
    tier: p.tier,
    dialect: p.dialect,
    configured: p.configured,
    keyCount: p.requiresKey ? p.keys.length : 0,
    requiresKey: p.requiresKey,
    enabled: p.enabled,
    isCustom: Boolean(p.isCustom),
    supportsTools: Boolean(p.supportsTools),
    supportsFim: Boolean(p.supportsFim),
    status: p.configured ? 'ready' : (p.enabled ? 'missing_key' : 'disabled'),
  }));
  const activeModels = [];
  const primaryModels = [];
  for (const m of config.models) {
    const st = getModelStatus(config, m);
    if (st.status === 'active') activeModels.push(m.id);
    if (st.mode === 'primary') primaryModels.push(m.id);
  }
  const reset = quota.getResetCountdown();

  return {
    ok: true,
    service: 'custom-ai-hub',
    appName: APP_META.fullTitle,
    author: APP_META.creditLine,
    version: APP_META.version,
    startedAt,
    pid: process.pid,
    uptimeSec: Math.round(process.uptime()),
    endpoint: `${getPublicBaseUrl()}`,
    baseUrl: `${getPublicBaseUrl()}/v1`,
    envFileLoaded: envState.envFileExists,
    authRequired: Boolean(config.gatewayApiKey),
    usingDefaultGatewayKey: config.usingDefaultGatewayKey,
    autoFallback: config.autoFallback,
    configuredProviders: providers.filter((p) => p.configured).length,
    totalProviders: providers.length,
    activeModels,
    primaryModels,
    totalModels: config.models.length,
    providers,
    audio: getAudioCapabilities(),
    tokensUsedThisHour: quota.current.totals.totalTokens,
    reset,
  };
}

function buildModelsList() {
  const created = Math.floor(Date.parse(startedAt) / 1000);
  const data = config.models.map((m) => {
    const st = getModelStatus(config, m);
    return {
      id: m.id,
      object: 'model',
      created,
      owned_by: st.readyTarget?.provider || m.targets[0]?.provider || 'custom-ai-hub',
      description: m.description,
      context_window: m.contextWindow,
      max_output_tokens: m.maxOutputTokens,
      capabilities: m.capabilities,
      status: st.status,
      route_mode: st.mode,
      active_target: st.readyTarget ? `${st.readyTarget.provider}/${st.readyTarget.model}` : null,
      fallback_targets: m.targets.map((t) => `${t.provider}/${t.model}`),
      is_custom: Boolean(m.isCustom),
    };
  });
  return { object: 'list', data };
}

const BYOM_PRESET_MAP = {
  GEMINI_API_KEY: 'gemini',
  GOOGLE_AI_STUDIO_KEY: 'gemini',
  GROQ_API_KEY: 'groq',
  CEREBRAS_API_KEY: 'cerebras',
  OPENROUTER_API_KEY: 'openrouter',
  HF_TOKEN: 'huggingface',
  ANTHROPIC_API_KEY: 'anthropic',
  OPENAI_API_KEY: 'openai',
  CODESTRAL_API_KEY: 'codestral',
  MISTRAL_API_KEY: 'mistral',
};

async function buildDashboardState({ forceEngine = false } = {}) {
  const health = buildHealthPayload();
  const usage = quota.getSnapshot();
  const engine = await getByomSnapshot({ force: forceEngine });

  const breakerByProvider = new Map();
  for (const h of engine.health || []) {
    if (h?.providerId) breakerByProvider.set(h.providerId, h);
  }
  const hiddenSet = new Set(engine.settings?.hiddenModels || []);
  const syncedKeySet = new Set((engine.sync?.syncedKeys || []).map((k) => String(k).toLowerCase()));

  const providers = Object.values(config.providers).map((p) => ({
    id: p.id,
    label: p.label,
    tier: p.tier,
    dialect: p.dialect,
    baseUrl: p.baseUrl,
    baseUrlEnv: p.baseUrlEnv || null,
    enabledEnv: p.enabledEnv || null,
    apiKeyEnv: Array.isArray(p.apiKeyEnv) ? p.apiKeyEnv[0] || '' : '',
    apiKeysListEnv: p.apiKeysListEnv || '',
    requiresKey: Boolean(p.requiresKey),
    enabled: Boolean(p.enabled),
    configured: Boolean(p.configured),
    isCustom: Boolean(p.isCustom),
    keyCount: p.keys.length,
    maskedKeys: p.maskedKeys || [],
    signupUrl: p.signupUrl || '',
    notes: p.notes || '',
    recommendedModel: p.recommendedModel || '',
    supportsTools: Boolean(p.supportsTools),
    supportsFim: Boolean(p.supportsFim),
    canMirrorToByom: Boolean(BYOM_PRESET_MAP[Array.isArray(p.apiKeyEnv) ? p.apiKeyEnv[0] : '']),
    status: p.configured ? 'active' : (p.enabled ? 'offline' : 'disabled'),
  }));

  const hubBreaker = breakerByProvider.get('ai-hub') || null;
  const hubModels = config.models.map((m) => {
    const st = getModelStatus(config, m);
    const agyRef = `ai-hub/${m.id}`;
    return {
      id: m.id,
      displayName: m.id,
      source: m.isCustom ? 'custom-hub' : 'hub-routed',
      description: m.description,
      contextWindow: m.contextWindow,
      maxOutputTokens: m.maxOutputTokens,
      capabilities: m.capabilities,
      status: st.status,
      routeMode: st.mode,
      activeTarget: st.readyTarget ? `${st.readyTarget.provider}/${st.readyTarget.model}` : null,
      targets: m.targets.map((t) => ({
        provider: t.provider,
        model: t.model,
        configured: Boolean(config.providers[t.provider]?.configured),
      })),
      isCustom: Boolean(m.isCustom),
      agyProviderId: 'ai-hub',
      agyRef,
      inAntigravityPicker: syncedKeySet.has(m.id.toLowerCase()),
      isHiddenInPicker: hiddenSet.has(agyRef),
      agyBreakerState: hubBreaker?.state || 'closed',
      agyLastError: hubBreaker?.lastError || null,
      canChatTest: true,
    };
  });

  // Merge ChatGPT Subscription OAuth models directly into the SAME unified list!
  const cgBreaker = breakerByProvider.get('chatgpt-sub') || null;
  const cgAccounts = engine.chatgpt?.accounts || [];
  const cgConnected = cgAccounts.some((a) => a.status === 'connected');
  const oauthModels = (engine.chatgpt?.models || []).map((m) => {
    const agyRef = `chatgpt-sub/${m.id}`;
    const caps = ['chat', 'streaming', 'tools', 'oauth'];
    if (m.reasoning) caps.push('reasoning');
    if (Array.isArray(m.inputs) && m.inputs.includes('image')) caps.push('vision');
    const inPicker = syncedKeySet.has(String(m.name || '').toLowerCase()) || syncedKeySet.has(String(m.id || '').toLowerCase());
    return {
      id: m.id,
      displayName: m.name || m.id,
      source: 'chatgpt-oauth',
      description: `ChatGPT subscription OAuth (${m.authMode || 'codex'}) — routed through the connected model engine.`,
      contextWindow: m.contextWindow || 272000,
      maxOutputTokens: 128000,
      capabilities: caps,
      status: cgConnected ? 'active' : 'missing_key',
      routeMode: cgConnected ? 'oauth' : 'offline',
      activeTarget: cgConnected ? `chatgpt-sub/${m.id}` : null,
      targets: [{ provider: 'chatgpt-sub', model: m.id, configured: cgConnected }],
      isCustom: false,
      agyProviderId: 'chatgpt-sub',
      agyRef,
      inAntigravityPicker: inPicker,
      isHiddenInPicker: hiddenSet.has(agyRef),
      agyBreakerState: cgBreaker?.state || 'closed',
      agyLastError: cgBreaker?.lastError || null,
      canChatTest: false,
      reasoningEfforts: m.reasoningEfforts || [],
      defaultEffort: m.defaultEffort || 'medium',
    };
  });

  const models = [...oauthModels, ...hubModels];
  const readyHubModels = hubModels.filter((m) => m.status === 'active').length;
  const readyOauthModels = oauthModels.filter((m) => m.status === 'active').length;
  const totalReadyModels = readyHubModels + readyOauthModels;
  const totalConfiguredProviders = health.configuredProviders + (cgConnected ? 1 : 0);

  const baseUrl = `${getPublicBaseUrl()}/v1`;
  const anthropicBaseUrl = `${getPublicBaseUrl()}`;
  const keyPlaceholder = config.gatewayApiKey ? maskSecret(config.gatewayApiKey) : '(open localhost - no key required)';

  return {
    meta: APP_META,
    server: {
      startedAt,
      uptimeSec: health.uptimeSec,
      host: config.host,
      port: config.port,
      dashboardUrl: anthropicBaseUrl,
      baseUrl,
      anthropicBaseUrl,
      envFileLoaded: envState.envFileExists,
      authRequired: Boolean(config.gatewayApiKey),
      usingDefaultGatewayKey: config.usingDefaultGatewayKey,
      localApiKeyMasked: keyPlaceholder,
      autoFallback: config.autoFallback,
      resetIntervalMinutes: config.resetIntervalMinutes,
      hourlySoftTokenLimit: config.hourlySoftTokenLimit,
      persistUsage: config.persistUsage,
      defaultTimeoutMs: config.defaultTimeoutMs,
      hubConfiguredProviders: health.configuredProviders,
      configuredProviders: totalConfiguredProviders,
      totalProviders: health.totalProviders + 1, // + ChatGPT OAuth Pool
      activeModelsCount: totalReadyModels,
      readyHubModelsCount: readyHubModels,
      readyOauthModelsCount: readyOauthModels,
      primaryModelsCount: health.primaryModels.length,
      totalModelsCount: models.length,
    },
    engine,
    providers,
    models,
    audio: getAudioCapabilities(),
    customProviders: config.customProviders.map((cp) => ({
      ...cp,
      apiKeyEnv: cp.apiKeyEnv || customProviderEnvKey(cp.id),
    })),
    usage,
    adapters: {
      antigravityPs1: `powershell -ExecutionPolicy Bypass -File "${path.join(SOURCE_DIR, 'adapters', 'antigravity', 'setup-byom-studio.ps1')}"`,
      restartBat: `"${path.join(SOURCE_DIR, 'restart_antigravity.bat')}"`,
      codexToml: `[model_providers.cm_ai_agent]\nname = "CM AI Agent"\nbase_url = "${baseUrl}"\nwire_api = "responses"\nenv_key = "AI_HUB_API_KEY"\nrequires_openai_auth = false`,
      claudeCodeJson: JSON.stringify({
        env: {
          ANTHROPIC_BASE_URL: anthropicBaseUrl,
          ANTHROPIC_AUTH_TOKEN: '<GATEWAY_API_KEY>',
          ANTHROPIC_MODEL: 'auto',
          ANTHROPIC_DEFAULT_SONNET_MODEL: 'claude-smart',
          ANTHROPIC_DEFAULT_HAIKU_MODEL: 'claude-haiku',
        },
      }, null, 2),
      claudeMcpJson: JSON.stringify({
        mcpServers: {
          'custom-ai-hub': {
            command: 'node',
            args: [path.join(SOURCE_DIR, 'adapters', 'claude', 'mcp-server.mjs').replace(/\\/g, '/')],
            env: { GATEWAY_URL: anthropicBaseUrl },
          },
        },
      }, null, 2),
      cursorInfo: {
        openaiBaseUrl: baseUrl,
        defaultModel: 'auto',
      },
      clineInfo: {
        apiProvider: 'openai',
        openAiBaseUrl: baseUrl,
        openAiModelId: 'auto',
      },
    },
  };
}

function runCommandSafe(cmd, args, timeoutMs = 15000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, windowsHide: true }, (error, stdout, stderr) => {
      resolve({
        ok: !error,
        exitCode: error?.code ?? 0,
        stdout: String(stdout || '').trim(),
        stderr: String(stderr || '').trim(),
      });
    });
  });
}

async function probeLocalEndpoint(url, timeoutMs = 2000) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    return { reachable: true, status: res.status, latencyMs: Date.now() - started };
  } catch (err) {
    return { reachable: false, error: err?.name === 'AbortError' ? 'timeout' : String(err?.cause?.code || err?.message || 'offline'), latencyMs: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

const server = http.createServer(async (req, res) => {
  setSecurityAndCors(req, res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || `${config.host}:${config.port}`}`);
  const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';

  try {
    // --- Static Web Dashboard UI ---
    if (req.method === 'GET' && (pathname === '/' || pathname === '/dashboard')) {
      const accept = String(req.headers.accept || '');
      const wantsJsonOnly = pathname === '/' && accept.includes('application/json') && !accept.includes('text/html');
      if (!wantsJsonOnly) {
        return serveStaticFile(res, 'index.html', 'text/html; charset=utf-8');
      }
      return sendJson(res, 200, {
        ...APP_META,
        status: 'running',
        dashboard: `${getPublicBaseUrl()}`,
        baseUrl: `${getPublicBaseUrl()}/v1`,
        endpoints: {
          health: '/health',
          usage: '/usage',
          resetUsage: 'POST /usage/reset',
          models: '/v1/models',
          chatCompletions: 'POST /v1/chat/completions',
          anthropicMessages: 'POST /v1/messages',
          completionsAndFim: 'POST /v1/completions',
          responsesApi: 'POST /v1/responses',
        },
        reset: quota.getResetCountdown(),
      });
    }
    if (req.method === 'GET' && pathname === '/styles.css') {
      return serveStaticFile(res, 'styles.css', 'text/css; charset=utf-8');
    }
    if (req.method === 'GET' && pathname === '/app.js') {
      return serveStaticFile(res, 'app.js', 'application/javascript; charset=utf-8');
    }
    if (req.method === 'GET' && pathname === '/favicon.svg') {
      return serveStaticFile(res, 'favicon.svg', 'image/svg+xml');
    }

    // --- Public Health & Service Info ---
    if (req.method === 'GET' && pathname === '/api/info') {
      return sendJson(res, 200, { ...APP_META, endpoint: `${getPublicBaseUrl()}`, baseUrl: `${getPublicBaseUrl()}/v1` });
    }
    if (req.method === 'GET' && pathname === '/health') {
      return sendJson(res, 200, buildHealthPayload());
    }

    // --- Loopback-only Dashboard Admin API ---
    if (pathname.startsWith('/api/')) {
      if (!isAdminAllowed(req)) {
        return sendJson(res, 403, { error: { message: 'Dashboard API is restricted to same-origin loopback access.', type: 'forbidden' } });
      }

      if (req.method === 'GET' && pathname === '/api/state') {
        const forceEngine = parsedUrl.searchParams.get('fresh') === '1';
        return sendJson(res, 200, await buildDashboardState({ forceEngine }));
      }

      if (req.method === 'GET' && pathname === '/api/local-key') {
        if (req.headers['x-hub-ui'] !== '1') {
          return sendJson(res, 403, { error: { message: 'Missing UI header.', type: 'forbidden' } });
        }
        return sendJson(res, 200, {
          authRequired: Boolean(config.gatewayApiKey),
          gatewayApiKey: config.gatewayApiKey,
          usingDefaultGatewayKey: config.usingDefaultGatewayKey,
        });
      }

      if (req.method === 'POST' && pathname === '/api/env') {
        const body = await readJsonBody(req);
        const updates = {};
        const customEnvAllowlist = new Set(
          loadCustomProviders(ROOT_DIR).map((cp) => cp.apiKeyEnv || customProviderEnvKey(cp.id)),
        );
        const incoming = body?.updates && typeof body.updates === 'object' ? body.updates : {};
        for (const [key, rawVal] of Object.entries(incoming)) {
          if (!ALLOWED_ENV_KEYS.has(key) && !customEnvAllowlist.has(key)) continue;
          const val = String(rawVal ?? '').trim();
          if (key === 'RESET_INTERVAL_MINUTES') {
            const num = Math.max(1, Math.min(1440, Math.round(Number(val) || 60)));
            updates[key] = String(num);
          } else if (key === 'HOURLY_SOFT_TOKEN_LIMIT') {
            const num = Math.max(0, Math.round(Number(val) || 0));
            updates[key] = String(num);
          } else if (key === 'DEFAULT_TIMEOUT_MS') {
            const num = Math.max(1000, Math.min(600000, Math.round(Number(val) || 60000)));
            updates[key] = String(num);
          } else if (key.startsWith('ENABLE_') || key === 'AUTO_FALLBACK' || key === 'PERSIST_USAGE') {
            updates[key] = val.toLowerCase() === 'true' ? 'true' : 'false';
          } else if (key.endsWith('_BASE_URL') || key === 'OPENROUTER_SITE_URL') {
            if (val && !isValidHttpUrl(val)) {
              return sendJson(res, 400, { error: { message: `Invalid URL for ${key}`, type: 'validation_error' } });
            }
            updates[key] = val;
          } else {
            updates[key] = val;
          }
        }
        if (Object.keys(updates).length === 0) {
          return sendJson(res, 400, { error: { message: 'No valid settings supplied.', type: 'validation_error' } });
        }
        updateEnvFile(updates, ROOT_DIR);
        reloadRuntimeConfig();
        let mirrorResult = null;
        if (body.mirrorToByom) {
          for (const [envName, val] of Object.entries(updates)) {
            const preset = BYOM_PRESET_MAP[envName];
            if (preset && val) {
              const firstKey = val.split(',')[0].trim();
              mirrorResult = await mirrorProviderToByom({ preset, apiKey: firstKey, sync: true });
            }
          }
        }
        if (Object.prototype.hasOwnProperty.call(updates, 'GATEWAY_API_KEY')) {
          await syncHubToByom({ host: getPublicHost(), port: config.port, gatewayApiKey: config.gatewayApiKey, modelIds: buildHealthPayload().activeModels });
        }
        return sendJson(res, 200, {
          ok: true,
          updatedKeys: Object.keys(updates),
          mirrorResult,
          state: await buildDashboardState({ forceEngine: true }),
        });
      }

      if (req.method === 'POST' && pathname === '/api/custom-providers') {
        const body = await readJsonBody(req);
        const id = sanitizeProviderId(body.id || body.name);
        const baseUrl = String(body.baseUrl || '').trim().replace(/\/+$/, '');
        const defaultModel = String(body.defaultModel || 'auto').trim();
        if (!id) {
          return sendJson(res, 400, { error: { message: 'Provider ID or name is required.', type: 'validation_error' } });
        }
        if (!isValidHttpUrl(baseUrl)) {
          return sendJson(res, 400, { error: { message: 'Valid http:// or https:// Base URL is required.', type: 'validation_error' } });
        }
        const envKey = customProviderEnvKey(id);
        const list = loadCustomProviders(ROOT_DIR);
        const entry = {
          id,
          name: String(body.name || id).trim(),
          alias: sanitizeProviderId(body.alias || `custom_${id}`).replace(/_/g, '-'),
          dialect: body.dialect === 'anthropic-messages' ? 'anthropic-messages' : 'openai-compatible',
          baseUrl,
          defaultModel,
          apiKeyEnv: envKey,
          requiresKey: Boolean(body.requiresKey),
          enabled: body.enabled !== false,
          contextWindow: Math.max(2048, Number(body.contextWindow) || 128000),
          maxOutputTokens: Math.max(256, Number(body.maxOutputTokens) || 8192),
          description: String(body.description || `Custom endpoint: ${body.name || id}`).trim(),
        };
        const idx = list.findIndex((p) => sanitizeProviderId(p.id) === id);
        if (idx >= 0) list[idx] = entry;
        else list.push(entry);
        saveCustomProviders(list, ROOT_DIR);
        if (body.apiKey !== undefined && String(body.apiKey).trim() !== '') {
          updateEnvFile({ [envKey]: String(body.apiKey).trim() }, ROOT_DIR);
        }
        reloadRuntimeConfig();
        return sendJson(res, 200, { ok: true, provider: entry, state: await buildDashboardState() });
      }

      if (req.method === 'DELETE' && pathname.startsWith('/api/custom-providers/')) {
        const id = sanitizeProviderId(pathname.slice('/api/custom-providers/'.length));
        const list = loadCustomProviders(ROOT_DIR);
        const next = list.filter((p) => sanitizeProviderId(p.id) !== id);
        if (next.length === list.length) {
          return sendJson(res, 404, { error: { message: `Custom provider '${id}' not found.`, type: 'not_found' } });
        }
        saveCustomProviders(next, ROOT_DIR);
        updateEnvFile({ [customProviderEnvKey(id)]: '' }, ROOT_DIR);
        reloadRuntimeConfig();
        return sendJson(res, 200, { ok: true, state: await buildDashboardState() });
      }

      if (req.method === 'POST' && pathname === '/api/usage/reset') {
        quota.maybeReset(true);
        return sendJson(res, 200, { ok: true, usage: quota.getSnapshot() });
      }

      if (req.method === 'POST' && pathname === '/api/test-chat') {
        const body = await readJsonBody(req);
        const model = String(body.model || 'auto').trim();
        const prompt = String(body.prompt || '').trim();
        const system = String(body.system || '').trim();
        if (!prompt) {
          return sendJson(res, 400, { error: { message: 'Prompt cannot be empty.', type: 'validation_error' } });
        }
        const messages = [];
        if (system) messages.push({ role: 'system', content: system });
        messages.push({ role: 'user', content: prompt });

        const started = Date.now();
        const result = await router.handleChatCompletion({
          model,
          messages,
          max_tokens: Math.max(16, Math.min(2048, Number(body.max_tokens) || 256)),
          temperature: body.temperature ?? 0.2,
          stream: false,
        }, res);
        const latencyMs = Date.now() - started;

        if (result.status !== 200) {
          return sendJson(res, result.status, {
            ok: false,
            latencyMs,
            error: result.payload?.error || { message: 'Request failed.' },
          });
        }
        const choice = result.payload?.choices?.[0] || {};
        return sendJson(res, 200, {
          ok: true,
          latencyMs,
          requestedModel: model,
          routedProvider: result.headers?.['x-ai-hub-provider'] || 'unknown',
          routedModel: result.headers?.['x-ai-hub-model'] || model,
          reply: choice.message?.content ?? '',
          usage: result.payload?.usage || null,
        });
      }

      if (req.method === 'POST' && pathname === '/api/probe') {
        const [ollama, lmstudio, vllm, customProxy, agyByom] = await Promise.all([
          probeLocalEndpoint(`${(config.providers.ollama?.nativeBaseUrl || 'http://127.0.0.1:11434')}/api/tags`),
          probeLocalEndpoint(`${(config.providers.lmstudio?.baseUrl || 'http://127.0.0.1:1234/v1')}/models`),
          probeLocalEndpoint(`${(config.providers.vllm?.baseUrl || 'http://127.0.0.1:8001/v1')}/models`),
          probeLocalEndpoint(`${(config.providers.custom_proxy?.baseUrl || 'http://127.0.0.1:31415/v1')}/models`),
          runCommandSafe('agy-byom', ['status', '--json'], 6000),
        ]);
        let agyParsed = null;
        if (agyByom.ok && agyByom.stdout) {
          try {
            agyParsed = JSON.parse(agyByom.stdout);
          } catch {
            agyParsed = null;
          }
        }
        return sendJson(res, 200, {
          ok: true,
          localRuntimes: { ollama, lmstudio, vllm, custom_proxy: customProxy },
          agyByom: {
            installed: agyByom.ok || agyByom.exitCode !== 'ENOENT',
            online: Boolean(agyParsed),
            gateway: agyParsed?.endpoint || agyParsed?.gateway || null,
            providerHealth: agyParsed?.health || [],
            syncedModels: agyParsed?.antigravity?.hub?.syncedKeys?.length || agyParsed?.antigravity?.syncedKeys?.length || (Array.isArray(agyParsed?.models) ? agyParsed.models.length : 0),
            error: agyByom.ok ? null : (agyByom.stderr || 'Connected model integration is not running or is not installed'),
          },
        });
      }

      if (req.method === 'POST' && pathname === '/api/audio-transcribe') {
        await handleAudioTranscriptionProxy(req, res);
        return;
      }

      // --- Unified Embedded AGY-BYOM Engine Endpoints ---
      if (req.method === 'POST' && pathname === '/api/engine/doctor') {
        const out = await runByomDoctor();
        return sendJson(res, out.ok ? 200 : 500, out);
      }

      if (req.method === 'POST' && pathname === '/api/engine/fix') {
        const out = await runByomFix();
        return sendJson(res, out.ok ? 200 : 500, { ...out, state: await buildDashboardState({ forceEngine: true }) });
      }

      if (req.method === 'POST' && pathname === '/api/engine/detect-local') {
        const body = await readJsonBody(req);
        const out = await runDetectLocal({ add: body.add !== false, sync: body.sync !== false });
        return sendJson(res, out.ok ? 200 : 500, { ...out, state: await buildDashboardState({ forceEngine: true }) });
      }

      if (req.method === 'POST' && pathname === '/api/engine/test-tools') {
        const body = await readJsonBody(req);
        const out = await runTestTools({ provider: body.provider || 'ai-hub', model: body.model || 'auto' });
        return sendJson(res, out.ok ? 200 : 502, out);
      }

      if (req.method === 'POST' && pathname === '/api/engine/settings') {
        const body = await readJsonBody(req);
        const out = await updateByomSettings(body || {});
        return sendJson(res, out.ok ? 200 : 500, { ...out, state: await buildDashboardState({ forceEngine: true }) });
      }

      if (req.method === 'POST' && pathname === '/api/engine/sync') {
        const out = await syncHubToByom({
          host: getPublicHost(),
          port: config.port,
          gatewayApiKey: config.gatewayApiKey,
          modelIds: buildHealthPayload().activeModels,
        });
        invalidateByomCache();
        return sendJson(res, out.ok ? 200 : 500, {
          ...out,
          message: out.ok ? 'Unified sync complete! Antigravity Hub & CLI updated.' : 'Sync failed.',
          state: await buildDashboardState({ forceEngine: true }),
        });
      }

      if (req.method === 'POST' && pathname === '/api/engine/chatgpt') {
        const body = await readJsonBody(req);
        const out = await manageChatgptPool(body || {});
        return sendJson(res, out.ok ? 200 : 500, { ...out, state: await buildDashboardState({ forceEngine: true }) });
      }

      if (req.method === 'GET' && pathname === '/api/engine/export') {
        const fmt = parsedUrl.searchParams.get('format') === 'base64' ? 'base64' : 'json';
        const out = await exportByomConfig({ format: fmt });
        return sendJson(res, out.ok ? 200 : 500, out);
      }

      if (req.method === 'POST' && pathname === '/api/engine/import') {
        const body = await readJsonBody(req);
        const out = await importByomConfig({ data: body.data, mode: body.mode || 'merge', sync: body.sync !== false });
        return sendJson(res, out.ok ? 200 : 400, { ...out, state: await buildDashboardState({ forceEngine: true }) });
      }

      if (req.method === 'POST' && pathname === '/api/engine/update-check') {
        const out = await checkByomUpdate();
        return sendJson(res, out.ok ? 200 : 500, out);
      }

      if (req.method === 'POST' && pathname === '/api/engine/update-apply') {
        const out = await applyByomUpdate();
        return sendJson(res, out.ok ? 200 : 500, { ...out, state: await buildDashboardState({ forceEngine: true }) });
      }

      if (req.method === 'POST' && pathname === '/api/agy-sync') {
        const out = await syncHubToByom({
          host: getPublicHost(),
          port: config.port,
          gatewayApiKey: config.gatewayApiKey,
          modelIds: buildHealthPayload().activeModels,
        });
        return sendJson(res, out.ok ? 200 : 500, {
          ok: out.ok,
          message: out.ok ? 'Synced CM AI Agent model routes into Antigravity. Restart it cleanly to refresh the model list.' : 'Sync failed.',
          output: out.output,
          error: out.error || null,
          state: await buildDashboardState({ forceEngine: true }),
        });
      }

      return sendJson(res, 404, { error: { message: `Unknown admin endpoint: ${pathname}`, type: 'not_found' } });
    }

    // --- All OpenAI / Anthropic / Responses / FIM endpoints honor GATEWAY_API_KEY ---
    if (!isAuthorized(req)) {
      return sendJson(res, 401, {
        error: {
          message: 'Unauthorized. Pass Authorization: Bearer <GATEWAY_API_KEY> (or x-api-key).',
          type: 'invalid_api_key',
        },
      });
    }

    if (req.method === 'GET' && pathname === '/usage') {
      return sendJson(res, 200, {
        ...quota.getSnapshot(),
        activeModels: buildHealthPayload().activeModels,
      });
    }

    if (req.method === 'POST' && pathname === '/usage/reset') {
      quota.maybeReset(true);
      return sendJson(res, 200, { ok: true, message: 'Hourly counters and cooldowns reset.', ...quota.getSnapshot() });
    }

    if (req.method === 'GET' && pathname === '/v1/models') {
      return sendJson(res, 200, buildModelsList());
    }

    if (req.method === 'POST' && pathname === '/v1/chat/completions') {
      const body = await readJsonBody(req);
      const result = await router.handleChatCompletion(body, res);
      if (!result.streamed) sendJson(res, result.status, result.payload, result.headers);
      return;
    }

    if (req.method === 'POST' && pathname === '/v1/messages') {
      const body = await readJsonBody(req);
      const result = await router.handleAnthropicMessages(body, res);
      if (!result.streamed) sendJson(res, result.status, result.payload);
      return;
    }

    if (req.method === 'POST' && pathname === '/v1/completions') {
      const body = await readJsonBody(req);
      const result = await router.handleCompletionOrFim(body, res);
      if (!result.streamed) sendJson(res, result.status, result.payload);
      return;
    }

    if (req.method === 'POST' && pathname === '/v1/audio/transcriptions') {
      await handleAudioTranscriptionProxy(req, res);
      return;
    }

    if (req.method === 'POST' && pathname === '/v1/audio/speech') {
      await handleAudioSpeechProxy(req, res);
      return;
    }

    if (req.method === 'POST' && pathname === '/v1/responses') {
      const body = await readJsonBody(req);
      const requestedModel = body.model || 'codex-code';
      const wantStream = Boolean(body.stream);
      const chatReq = { ...responsesToChatRequest(body), stream: false };
      const result = await router.handleChatCompletion(chatReq, res);
      if (result.status !== 200) return sendJson(res, result.status, result.payload);
      const respObj = chatToResponsesObject(result.payload, requestedModel);
      if (wantStream) {
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache, no-transform',
          connection: 'keep-alive',
        });
        emitResponsesSseFromObject(respObj, res);
        return;
      }
      return sendJson(res, 200, respObj);
    }

    return sendJson(res, 404, { error: { message: `Not found: ${req.method} ${pathname}`, type: 'not_found' } });
  } catch (err) {
    const status = err?.status || 500;
    return sendJson(res, status, { error: { message: String(err?.message || err), type: 'server_error' } });
  }
});

function writePidFile() {
  try {
    fs.mkdirSync(path.dirname(PID_FILE), { recursive: true });
    fs.writeFileSync(PID_FILE, String(process.pid), 'utf8');
  } catch {
    // non-fatal
  }
}

function removePidFile() {
  try {
    if (fs.existsSync(PID_FILE)) fs.unlinkSync(PID_FILE);
  } catch {
    // non-fatal
  }
}

function shutdown(signal) {
  console.log(`\n[custom-ai-hub] Received ${signal}, shutting down cleanly...`);
  quota.stop();
  removePidFile();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

server.on('error', (err) => {
  if (err?.code === 'EADDRINUSE') {
    console.error(`[custom-ai-hub] ERROR: Port ${config.port} is already in use on ${config.host}.`);
    console.error('  If the hub is already running, open http://' + config.host + ':' + config.port);
    console.error('  Or run stop.bat first, or change GATEWAY_PORT in .env.');
    process.exit(1);
  }
  console.error('[custom-ai-hub] Server error:', err?.message || err);
  process.exit(1);
});

quota.start();
server.listen(config.port, config.host, () => {
  writePidFile();
  const h = buildHealthPayload();
  console.log('================================================================');
  console.log(` ${APP_META.fullTitle} v${APP_META.version}`);
  console.log(` Built by ${APP_META.creditLine}`);
  console.log(` Dashboard : ${getPublicBaseUrl()}`);
  console.log(` Base URL  : ${getPublicBaseUrl()}/v1`);
  console.log(` .env file : ${envState.envFileExists ? 'loaded' : 'NOT FOUND (copy .env.example to .env)'}`);
  console.log(` Auth      : ${h.authRequired ? 'GATEWAY_API_KEY enabled' : 'disabled (open localhost)'}`);
  console.log(` Providers : ${h.configuredProviders}/${h.totalProviders} configured`);
  console.log(` Models    : ${h.activeModels.length}/${h.totalModels} routable (${h.primaryModels.length} direct primary)`);
  console.log(` AutoReset : every ${config.resetIntervalMinutes} min (next in ${h.reset.formattedCountdown})`);
  console.log('================================================================');
  if (h.configuredProviders === 0) {
    console.log(' [!] No upstream API keys configured yet.');
    console.log(`     Open ${getPublicBaseUrl()} -> Providers tab to add a free key`);
    console.log('     (Gemini, Groq, Cerebras, OpenRouter, HF) or enable local Ollama.');
  }
});
