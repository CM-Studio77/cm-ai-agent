/**
 * CM AI Agent v4.0.0 — Keshav Raj — Creative Mind Studios
 *
 * Embedded model-engine integration bridge.
 * Drives all official `agy-byom` CLI commands cleanly (no shell injection,
 * zero raw credential exposure, masked emails/secrets) so the entire AI hub
 * and AGY-BYOM control plane operate as ONE unified application.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CACHE_TTL_MS = 4500;
let cachedSnapshot = null;
let cachedAt = 0;

function execByom(args, { timeoutMs = 20000, extraEnv = null } = {}) {
  return new Promise((resolve) => {
    const env = extraEnv ? { ...process.env, ...extraEnv } : process.env;
    execFile('agy-byom', args, { timeout: timeoutMs, windowsHide: true, env, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      const outStr = String(stdout || '').trim();
      const errStr = String(stderr || '').trim();
      let json = null;
      if (outStr) {
        try {
          json = JSON.parse(outStr);
        } catch {
          // Some commands emit non-JSON log lines before JSON; parse last JSON block if present.
          const firstBrace = outStr.indexOf('{');
          if (firstBrace >= 0) {
            try {
              json = JSON.parse(outStr.slice(firstBrace));
            } catch {
              json = null;
            }
          }
        }
      }
      resolve({
        ok: !err,
        notFound: err?.code === 'ENOENT',
        exitCode: err?.code ?? 0,
        stdout: outStr,
        stderr: errStr,
        json,
      });
    });
  });
}

function maskEmail(email) {
  const s = String(email || '').trim();
  const at = s.indexOf('@');
  if (at <= 1) return s ? '***' : '';
  return `${s.slice(0, 2)}***${s.slice(at)}`;
}

function sanitizeAccount(acc) {
  if (!acc || typeof acc !== 'object') return null;
  return {
    id: acc.id || '',
    name: acc.name || '',
    emailMasked: maskEmail(acc.email),
    authMode: acc.authMode || 'codex',
    planType: acc.planType || 'free',
    status: acc.status || 'unknown',
    sharingEnabled: Boolean(acc.sharingEnabled),
    active: Boolean(acc.active),
    priority: acc.priority ?? 1,
    expiresAt: acc.expiresAt || null,
    updatedAt: acc.updatedAt || null,
  };
}

export function invalidateByomCache() {
  cachedAt = 0;
  cachedSnapshot = null;
}

export async function getByomSnapshot({ force = false } = {}) {
  const now = Date.now();
  if (!force && cachedSnapshot && now - cachedAt < CACHE_TTL_MS) {
    return cachedSnapshot;
  }

  const [statusRes, settingsRes, chatgptStatusRes, chatgptModelsRes] = await Promise.all([
    execByom(['status', '--json'], { timeoutMs: 6000 }),
    execByom(['settings', '--json'], { timeoutMs: 5000 }),
    execByom(['chatgpt', 'status', '--json'], { timeoutMs: 6000 }),
    execByom(['chatgpt', 'models', '--json'], { timeoutMs: 8000 }),
  ]);

  if (statusRes.notFound) {
    const missing = {
      installed: false,
      online: false,
      error: 'agy-byom CLI not found in PATH.',
      endpoint: null,
      uptimeSec: 0,
      inFlight: 0,
      version: null,
      update: null,
      health: [],
      sync: { inSync: false, hubCount: 0, cliCount: 0, ideInstalled: false, desktopHookInstalled: false, syncedKeys: [], snippet: [] },
      settings: { proxyUrl: '', fallbackOnStatuses: [], hiddenModels: [] },
      chatgpt: { accounts: [], pool: { strategy: 'fill-first', stickyLimit: 3 }, models: [] },
    };
    cachedSnapshot = missing;
    cachedAt = now;
    return missing;
  }

  const st = statusRes.json || {};
  const set = settingsRes.json || {};
  const cgStatus = chatgptStatusRes.json || {};
  const cgModels = chatgptModelsRes.json || {};
  const agy = st.antigravity || {};
  const snippet = Array.isArray(agy.snippet) ? agy.snippet : [];
  const hubSynced = Array.isArray(agy.hub?.syncedKeys) ? agy.hub.syncedKeys : (Array.isArray(agy.syncedKeys) ? agy.syncedKeys : []);
  const cliSynced = Array.isArray(agy.cli?.syncedKeys) ? agy.cli.syncedKeys : [];
  const accounts = Array.isArray(cgStatus.accounts) ? cgStatus.accounts.map(sanitizeAccount).filter(Boolean) : [];
  const oAuthModels = Array.isArray(cgModels.models) ? cgModels.models : [];

  const snap = {
    installed: true,
    online: Boolean(statusRes.ok && st.endpoint),
    error: statusRes.ok ? null : (statusRes.stderr || 'AGY-BYOM background service is offline.'),
    endpoint: st.endpoint || 'http://127.0.0.1:24180',
    uptimeSec: st.uptimeSec || 0,
    inFlight: st.inFlight || 0,
    version: st.update?.currentVersion || null,
    update: st.update || null,
    health: Array.isArray(st.health) ? st.health : [],
    sync: {
      inSync: Boolean(agy.inSync),
      hubInSync: Boolean(agy.hub?.inSync),
      hubCount: hubSynced.length,
      cliInSync: Boolean(agy.cli?.inSync),
      cliCount: cliSynced.length,
      ideInstalled: Boolean(agy.ide?.installed),
      ideInSync: Boolean(agy.ide?.inSync),
      desktopHookInstalled: Boolean(agy.desktopHook?.installed),
      syncedKeys: hubSynced,
      snippet,
    },
    settings: {
      proxyUrl: set.proxyUrl || '',
      fallbackOnStatuses: Array.isArray(set.fallbackOnStatuses) ? set.fallbackOnStatuses : [],
      hiddenModels: Array.isArray(set.hiddenModels) ? set.hiddenModels : [],
    },
    chatgpt: {
      accounts,
      pool: cgStatus.pool || { strategy: 'fill-first', stickyLimit: 3 },
      models: oAuthModels,
    },
  };

  cachedSnapshot = snap;
  cachedAt = now;
  return snap;
}

export async function runByomDoctor() {
  const res = await execByom(['doctor', '--json', '--no-picker'], { timeoutMs: 18000 });
  const data = res.json ? JSON.parse(JSON.stringify(res.json)) : null;
  if (data && Array.isArray(data.chatgptAccounts)) {
    data.chatgptAccounts = data.chatgptAccounts.map(sanitizeAccount).filter(Boolean);
  }
  return {
    ok: Boolean(data),
    exitOk: res.ok,
    doctor: data,
    error: data ? null : (res.stderr || res.stdout || 'doctor failed'),
  };
}

export async function runByomFix() {
  invalidateByomCache();
  const res = await execByom(['fix', '--json'], { timeoutMs: 25000 });
  return {
    ok: res.ok,
    result: res.json || null,
    output: res.stdout,
    error: res.ok ? null : (res.stderr || 'fix failed'),
  };
}

export async function runDetectLocal({ add = true, sync = true } = {}) {
  invalidateByomCache();
  const args = ['detect-local'];
  if (add) args.push('--add');
  if (sync) args.push('--sync');
  args.push('--json');
  const res = await execByom(args, { timeoutMs: 20000 });
  return {
    ok: res.ok,
    result: res.json || null,
    output: res.stdout,
    error: res.ok ? null : (res.stderr || 'detect-local failed'),
  };
}

export async function runTestTools({ provider = 'ai-hub', model = 'auto' } = {}) {
  const safeProv = String(provider || 'ai-hub').replace(/[^a-zA-Z0-9._-]/g, '');
  const safeModel = String(model || 'auto').replace(/[^a-zA-Z0-9._:/-]/g, '');
  const res = await execByom(['test-tools', '--provider', safeProv, '--model', safeModel, '--json'], { timeoutMs: 30000 });
  return {
    ok: res.ok,
    provider: safeProv,
    model: safeModel,
    result: res.json || null,
    output: res.stdout,
    error: res.ok ? null : (res.json?.error || res.stderr || res.stdout || 'Tool test failed'),
  };
}

export async function updateByomSettings(opts = {}) {
  invalidateByomCache();
  const args = ['settings'];
  if (opts.clearProxy) {
    args.push('--clear-proxy');
  } else if (typeof opts.proxyUrl === 'string' && opts.proxyUrl.trim()) {
    args.push('--proxy-url', opts.proxyUrl.trim());
  }
  if (opts.clearFallback) {
    args.push('--clear-fallback-on-statuses');
  } else if (typeof opts.fallbackOnStatuses === 'string' && opts.fallbackOnStatuses.trim()) {
    args.push('--fallback-on-statuses', opts.fallbackOnStatuses.trim());
  }
  if (Array.isArray(opts.hide)) {
    for (const ref of opts.hide) {
      if (ref && String(ref).includes('/')) args.push('--hide', String(ref).trim());
    }
  }
  if (Array.isArray(opts.unhide)) {
    for (const ref of opts.unhide) {
      if (ref && String(ref).includes('/')) args.push('--unhide', String(ref).trim());
    }
  }
  if (opts.sync !== false) args.push('--sync');
  args.push('--json');
  const res = await execByom(args, { timeoutMs: 18000 });
  return {
    ok: res.ok,
    result: res.json || null,
    error: res.ok ? null : (res.stderr || res.stdout || 'settings update failed'),
  };
}

export async function syncHubToByom({ host = '127.0.0.1', port = 8000, gatewayApiKey = '', modelIds = null } = {}) {
  invalidateByomCache();
  const rawHost = String(host || '127.0.0.1').trim().replace(/^\\[|\\]$/g, '');
  const formattedHost = rawHost.includes(':') ? `[${rawHost}]` : rawHost;
  const baseUrl = `http://${formattedHost}:${port}/v1`;
  const defaultModels = [
    'auto', 'gemini-fast', 'gemini-pro', 'groq-fast', 'cerebras-fast', 'hf-free',
    'claude-smart', 'gpt-6.3-astra', 'codex-code', 'openrouter-free', 'ollama-local', 'lmstudio-local', 'custom-proxy',
  ];
  const selectedModels = modelIds === null
    ? defaultModels
    : [...new Set(modelIds.map((id) => String(id || '').trim()).filter(Boolean))];
  if (!selectedModels.length) {
    return { ok: false, error: 'No active CM AI Agent models are available to sync. Configure a provider key or start a local runtime first.' };
  }
  const modelsCsv = selectedModels.join(',');

  const args = [
    'add-provider',
    '--id', 'ai-hub',
    '--name', 'CM AI Agent',
    '--api', 'openai-compatible',
    '--base-url', baseUrl,
    '--model', modelsCsv,
    '--context', '128000',
    '--max-tokens', '8192',
    '--sync',
    '--json',
  ];

  let extraEnv = null;
  if (gatewayApiKey) {
    args.push('--auth', 'bearer', '--api-key-env', 'AI_HUB_GATEWAY_KEY');
    extraEnv = { AI_HUB_GATEWAY_KEY: gatewayApiKey };
  } else {
    args.push('--auth', 'none');
  }

  const res = await execByom(args, { timeoutMs: 25000, extraEnv });
  return {
    ok: res.ok,
    result: res.json || null,
    output: res.stdout,
    error: res.ok ? null : (res.stderr || 'Sync failed'),
  };
}

export async function manageChatgptPool({ action, strategy, stickyLimit, accountId } = {}) {
  invalidateByomCache();
  let args;
  if (action === 'sync-models') {
    args = ['chatgpt', 'models', '--add', '--sync', '--json'];
  } else if (action === 'reset-cooldown') {
    args = ['chatgpt', 'reset-cooldown'];
    if (accountId) args.push(String(accountId));
    args.push('--json');
  } else if (action === 'pool') {
    const strat = strategy === 'round-robin' ? 'round-robin' : 'fill-first';
    const sticky = Math.max(1, Math.min(20, Math.round(Number(stickyLimit) || 3)));
    args = ['chatgpt', 'pool', '--strategy', strat, '--sticky', String(sticky), '--json'];
  } else {
    return { ok: false, error: `Unknown ChatGPT action: ${action}` };
  }
  const res = await execByom(args, { timeoutMs: 20000 });
  return {
    ok: res.ok,
    result: res.json || null,
    output: res.stdout,
    error: res.ok ? null : (res.stderr || 'ChatGPT action failed'),
  };
}

export async function exportByomConfig({ format = 'json' } = {}) {
  const fmt = format === 'base64' ? 'base64' : 'json';
  const tmpFile = path.join(os.tmpdir(), `custom-ai-hub-export-${Date.now()}.${fmt === 'base64' ? 'txt' : 'json'}`);
  try {
    const res = await execByom(['export-config', '--format', fmt, '--out', tmpFile, '--json'], { timeoutMs: 12000 });
    if (!res.ok) return { ok: false, error: res.stderr || res.stdout || 'Export failed' };
    const content = fs.existsSync(tmpFile) ? fs.readFileSync(tmpFile, 'utf8') : res.stdout;
    return { ok: true, format: fmt, content };
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore cleanup error
    }
  }
}

export async function importByomConfig({ data, mode = 'merge', sync = true } = {}) {
  invalidateByomCache();
  if (!data || typeof data !== 'string') {
    return { ok: false, error: 'Import payload is empty.' };
  }
  const safeMode = mode === 'replace' ? 'replace' : 'merge';
  const tmpFile = path.join(os.tmpdir(), `custom-ai-hub-import-${Date.now()}.json`);
  try {
    fs.writeFileSync(tmpFile, data, 'utf8');
    const args = ['import-config', '--file', tmpFile, '--mode', safeMode];
    if (sync) args.push('--sync');
    const res = await execByom(args, { timeoutMs: 20000 });
    return {
      ok: res.ok,
      output: res.stdout,
      error: res.ok ? null : (res.stderr || res.stdout || 'Import failed'),
    };
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore cleanup error
    }
  }
}

export async function mirrorProviderToByom({ preset, apiKey, model = '', sync = true } = {}) {
  invalidateByomCache();
  const safePreset = String(preset || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!safePreset || !apiKey) return { ok: false, error: 'Preset and API key are required.' };
  const envName = 'HUB_BYOM_MIRROR_KEY';
  const args = ['add-provider', '--preset', safePreset, '--api-key-env', envName];
  if (model && String(model).trim()) args.push('--model', String(model).trim());
  if (sync) args.push('--sync');
  args.push('--json');
  const res = await execByom(args, { timeoutMs: 25000, extraEnv: { [envName]: String(apiKey).trim() } });
  return {
    ok: res.ok,
    result: res.json || null,
    error: res.ok ? null : (res.stderr || res.stdout || 'Direct mirror failed'),
  };
}

export async function checkByomUpdate() {
  const res = await execByom(['update', '--check', '--json'], { timeoutMs: 15000 });
  return {
    ok: res.ok,
    update: res.json || null,
    error: res.ok ? null : (res.stderr || 'Update check failed'),
  };
}

export async function applyByomUpdate() {
  invalidateByomCache();
  const res = await execByom(['update', '--yes', '--json'], { timeoutMs: 60000 });
  return {
    ok: res.ok,
    result: res.json || null,
    output: res.stdout,
    error: res.ok ? null : (res.stderr || 'Update failed'),
  };
}
