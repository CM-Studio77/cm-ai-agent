/**
 * CM AI Agent v4.0.0 — Keshav Raj — Creative Mind Studios
 *
 * Config loader, custom provider registry, and model fallback resolver.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isPlaceholderValue, maskSecret, ROOT_DIR, SOURCE_DIR } from './env.mjs';

export const PROVIDER_META = {
  gemini: {
    tier: 'free-tier',
    signupUrl: 'https://aistudio.google.com/apikey',
    notes: 'Free tier via Google AI Studio. Ignores local placeholder values automatically.',
    recommendedModel: 'gemini-2.5-flash',
  },
  groq: {
    tier: 'free-tier',
    signupUrl: 'https://console.groq.com/keys',
    notes: 'Ultra-fast free tier for Llama 3.3 70B & Qwen models.',
    recommendedModel: 'llama-3.3-70b-versatile',
  },
  cerebras: {
    tier: 'free-tier',
    signupUrl: 'https://cloud.cerebras.ai/',
    notes: 'Very high-speed inference free tier (Llama 3.3 70B).',
    recommendedModel: 'llama-3.3-70b',
  },
  openrouter: {
    tier: 'free-tier',
    signupUrl: 'https://openrouter.ai/keys',
    notes: 'Unified router with dozens of free-tier (:free) and paid models.',
    recommendedModel: 'meta-llama/llama-3.3-70b-instruct:free',
  },
  huggingface: {
    tier: 'free-tier',
    signupUrl: 'https://huggingface.co/settings/tokens',
    notes: 'Hugging Face Inference Providers OpenAI-compatible router.',
    recommendedModel: 'meta-llama/Llama-3.1-8B-Instruct',
  },
  anthropic: {
    tier: 'paid',
    signupUrl: 'https://console.anthropic.com/settings/keys',
    notes: 'Official Anthropic Messages API (Claude Sonnet / Opus / Haiku).',
    recommendedModel: 'claude-sonnet-4-5-20250929',
  },
  openai: {
    tier: 'paid',
    signupUrl: 'https://platform.openai.com/api-keys',
    notes: 'Official OpenAI API for GPT-6.3 Astra, GPT-4.1, coding, and reasoning models.',
    recommendedModel: 'gpt-4.1-mini',
  },
  codestral: {
    tier: 'free-tier',
    signupUrl: 'https://console.mistral.ai/',
    notes: 'Mistral Codestral API with native Fill-in-the-Middle (FIM).',
    recommendedModel: 'codestral-latest',
  },
  ollama: {
    tier: 'local',
    signupUrl: 'https://ollama.com/download',
    notes: '100% offline unlimited local models on port 11434. No API key needed.',
    recommendedModel: 'qwen2.5-coder:7b',
  },
  lmstudio: {
    tier: 'local',
    signupUrl: 'https://lmstudio.ai/',
    notes: '100% offline local server via LM Studio on port 1234.',
    recommendedModel: 'local-model',
  },
  vllm: {
    tier: 'local',
    signupUrl: 'https://docs.vllm.ai/',
    notes: 'Local vLLM OpenAI-compatible server on port 8001 (avoids conflict with 8000).',
    recommendedModel: 'local-model',
  },
  custom_proxy: {
    tier: 'custom',
    signupUrl: '',
    notes: 'Point to any authorized OpenAI-compatible local or remote endpoint.',
    recommendedModel: 'auto',
  },
};

function splitKeys(raw) {
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => !isPlaceholderValue(s));
}

function dedupe(arr) {
  return [...new Set(arr)];
}

export function getCustomProvidersPath(rootDir = ROOT_DIR) {
  return path.join(rootDir, 'data', 'custom_providers.json');
}

export function loadCustomProviders(rootDir = ROOT_DIR) {
  const filePath = getCustomProvidersPath(rootDir);
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomProviders(list, rootDir = ROOT_DIR) {
  const filePath = getCustomProvidersPath(rootDir);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(list, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
  return filePath;
}

export function sanitizeProviderId(rawId) {
  return String(rawId || '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
}

export function customProviderEnvKey(id) {
  return `CUSTOM_PROV_${sanitizeProviderId(id).toUpperCase()}_API_KEY`;
}

export function loadConfig(env, rootDir = ROOT_DIR) {
  const localConfigPath = path.join(rootDir, 'config', 'models.json');
  const configPath = fs.existsSync(localConfigPath) ? localConfigPath : path.join(SOURCE_DIR, 'config', 'models.json');
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const customList = loadCustomProviders(rootDir);

  const providers = {};
  for (const [id, def] of Object.entries(raw.providers || {})) {
    const baseUrlRaw = (def.baseUrlEnv && env[def.baseUrlEnv]) || def.baseUrl || '';
    const trimmedBase = baseUrlRaw.replace(/\/+$/, '');
    const baseUrl = id === 'ollama' && !trimmedBase.endsWith('/v1')
      ? `${trimmedBase}/v1`
      : trimmedBase;
    const nativeBaseUrl = id === 'ollama'
      ? baseUrl.replace(/\/v1$/, '')
      : (def.nativeBaseUrl || '').replace(/\/+$/, '');

    const keyCandidates = [];
    if (Array.isArray(def.apiKeyEnv)) {
      for (const name of def.apiKeyEnv) {
        if (!isPlaceholderValue(env[name])) keyCandidates.push(env[name].trim());
      }
    }
    if (def.apiKeysListEnv && env[def.apiKeysListEnv]) {
      keyCandidates.push(...splitKeys(env[def.apiKeysListEnv]));
    }
    const keys = dedupe(keyCandidates);
    const meta = PROVIDER_META[id] || {};

    let enabled = true;
    if (def.enabledEnv) {
      enabled = String(env[def.enabledEnv] || 'false').toLowerCase() === 'true';
    }
    const configured = enabled && (!def.requiresKey || keys.length > 0);

    const extraHeaders = {};
    if (def.extraHeadersEnv) {
      for (const [headerName, envVar] of Object.entries(def.extraHeadersEnv)) {
        if (env[envVar] && !isPlaceholderValue(env[envVar])) {
          extraHeaders[headerName] = env[envVar].trim();
        }
      }
    }

    providers[id] = {
      ...def,
      id,
      isCustom: false,
      tier: def.tier || meta.tier || (def.requiresKey ? 'cloud' : 'local'),
      signupUrl: def.signupUrl || meta.signupUrl || '',
      notes: def.notes || meta.notes || '',
      recommendedModel: def.recommendedModel || meta.recommendedModel || '',
      baseUrl,
      nativeBaseUrl,
      keys,
      maskedKeys: keys.map(maskSecret),
      enabled,
      configured,
      extraHeaders,
    };
  }

  // Merge user-defined custom providers from data/custom_providers.json
  const extraModels = [];
  const customFallbackTargets = [];
  for (const cp of customList) {
    const id = sanitizeProviderId(cp.id);
    if (!id || providers[id]) continue;
    const keyEnvName = cp.apiKeyEnv || customProviderEnvKey(id);
    const rawKey = env[keyEnvName] || '';
    const keys = isPlaceholderValue(rawKey) ? [] : [rawKey.trim()];
    const requiresKey = Boolean(cp.requiresKey);
    const enabled = cp.enabled !== false;
    const configured = enabled && (!requiresKey || keys.length > 0);
    const defaultModel = String(cp.defaultModel || 'auto').trim();
    const baseUrl = String(cp.baseUrl || '').replace(/\/+$/, '');
    if (!baseUrl) continue;

    providers[id] = {
      id,
      label: cp.name || id,
      dialect: cp.dialect === 'anthropic-messages' ? 'anthropic-messages' : 'openai-compatible',
      baseUrl,
      nativeBaseUrl: '',
      apiKeyEnv: [keyEnvName],
      apiKeysListEnv: '',
      requiresKey,
      supportsStreamUsage: true,
      supportsTools: true,
      supportsFim: false,
      isCustom: true,
      tier: 'custom',
      signupUrl: '',
      notes: cp.notes || `Custom endpoint (${baseUrl})`,
      recommendedModel: defaultModel,
      keys,
      maskedKeys: keys.map(maskSecret),
      enabled,
      configured,
      extraHeaders: {},
    };

    const aliasId = String(cp.alias || `custom-${id}`).trim();
    extraModels.push({
      id: aliasId,
      description: cp.description || `Custom provider: ${cp.name || id} (${defaultModel})`,
      contextWindow: Number(cp.contextWindow) || 128000,
      maxOutputTokens: Number(cp.maxOutputTokens) || 8192,
      temperature: 0.2,
      topP: 0.95,
      timeoutMs: Number(env.DEFAULT_TIMEOUT_MS) || 60000,
      capabilities: ['chat', 'streaming', 'tools', 'custom'],
      targets: [{ provider: id, model: defaultModel }],
      isCustom: true,
    });
    if (configured) {
      customFallbackTargets.push({ provider: id, model: defaultModel });
    }
  }

  const baseModels = (raw.models || []).map((m) => ({
    ...m,
    contextWindow: m.contextWindow || 128000,
    maxOutputTokens: m.maxOutputTokens || raw.defaults?.max_tokens || 4096,
    temperature: m.temperature ?? raw.defaults?.temperature ?? 0.2,
    topP: m.topP ?? raw.defaults?.top_p ?? 0.95,
    timeoutMs: m.timeoutMs || Number(env.DEFAULT_TIMEOUT_MS) || raw.defaults?.timeout_ms || 60000,
    capabilities: m.capabilities || ['chat', 'streaming'],
    targets: Array.isArray(m.targets) ? m.targets : [],
    isCustom: false,
  }));

  const models = [...baseModels, ...extraModels];
  const modelMap = new Map(models.map((m) => [m.id, m]));
  const rawGatewayKey = (env.GATEWAY_API_KEY || '').trim();
  const baseFallback = Array.isArray(raw.defaultFallbackChain) ? raw.defaultFallbackChain : [];

  return {
    configPath,
    host: (env.GATEWAY_HOST || '127.0.0.1').trim(),
    port: Number(env.GATEWAY_PORT) || 8000,
    gatewayApiKey: rawGatewayKey,
    usingDefaultGatewayKey: rawGatewayKey === 'sk-hub-local-change-me',
    resetIntervalMinutes: Math.max(1, Number(env.RESET_INTERVAL_MINUTES) || 60),
    hourlySoftTokenLimit: Math.max(0, Number(env.HOURLY_SOFT_TOKEN_LIMIT) || 0),
    autoFallback: String(env.AUTO_FALLBACK ?? 'true').toLowerCase() !== 'false',
    persistUsage: String(env.PERSIST_USAGE ?? 'true').toLowerCase() !== 'false',
    defaultTimeoutMs: Math.max(1000, Number(env.DEFAULT_TIMEOUT_MS) || 60000),
    defaults: raw.defaults || {},
    providers,
    customProviders: customList,
    defaultFallbackChain: [...baseFallback, ...customFallbackTargets],
    models,
    modelMap,
  };
}

/**
 * Compute per-model availability distinguishing direct primary vs fallback-only vs offline.
 */
export function getModelStatus(config, model) {
  const readyDirect = model.targets.filter((t) => config.providers[t.provider]?.configured);
  if (readyDirect.length > 0) {
    return {
      status: 'active',
      mode: 'primary',
      readyTarget: readyDirect[0],
      readyCount: readyDirect.length,
    };
  }
  if (config.autoFallback) {
    const readyFallback = config.defaultFallbackChain.filter((t) => config.providers[t.provider]?.configured);
    if (readyFallback.length > 0) {
      return {
        status: 'active',
        mode: 'fallback',
        readyTarget: readyFallback[0],
        readyCount: readyFallback.length,
      };
    }
  }
  return {
    status: 'missing_key',
    mode: 'offline',
    readyTarget: null,
    readyCount: 0,
  };
}

/**
 * Resolve requested model string to an ordered list of `{provider, model}` targets.
 * Supports:
 *   1. Configured alias in config/models.json (e.g. "auto", "gemini-fast", "claude-smart")
 *   2. Explicit "provider/model" syntax (e.g. "groq/llama-3.3-70b-versatile")
 *   3. Direct model name matching a known prefix (e.g. "gemini-*", "claude-*", "gpt-*")
 */
export function resolveTargets(config, requestedModel) {
  const name = (requestedModel || 'auto').trim();
  const alias = config.modelMap.get(name);
  const targets = [];
  const seen = new Set();

  const pushTarget = (t) => {
    if (!t || !t.provider || !t.model || !config.providers[t.provider]) return;
    const key = `${t.provider}::${t.model}`;
    if (!seen.has(key)) {
      seen.add(key);
      targets.push({ provider: t.provider, model: t.model });
    }
  };

  if (alias) {
    for (const t of alias.targets) pushTarget(t);
  } else if (name.includes('/')) {
    const idx = name.indexOf('/');
    const maybeProv = name.slice(0, idx);
    const maybeModel = name.slice(idx + 1);
    if (config.providers[maybeProv] && maybeModel) {
      pushTarget({ provider: maybeProv, model: maybeModel });
    } else if (config.providers.openrouter) {
      pushTarget({ provider: 'openrouter', model: name });
    }
  } else {
    if (/^gemini/i.test(name)) pushTarget({ provider: 'gemini', model: name });
    else if (/^claude/i.test(name)) pushTarget({ provider: 'anthropic', model: name });
    else if (/^(gpt-|o1|o3|o4|codex)/i.test(name)) pushTarget({ provider: 'openai', model: name });
    else if (/^codestral/i.test(name)) pushTarget({ provider: 'codestral', model: name });
    else if (/^(llama|qwen|mixtral|deepseek)/i.test(name)) {
      pushTarget({ provider: 'groq', model: name });
      pushTarget({ provider: 'ollama', model: name });
    }
  }

  if (config.autoFallback || targets.length === 0) {
    for (const t of config.defaultFallbackChain) pushTarget(t);
  }

  return { alias: alias || null, requestedModel: name, targets };
}
