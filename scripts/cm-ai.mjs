#!/usr/bin/env node
/**
 * CM AI Agent CLI — CM-Studio77 · Creative Mind Studios
 * Own local gateway controls with a narrow adapter to the official AGY-BYOM
 * executable for Antigravity settings sync, diagnostics, and safe restart.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import process from 'node:process';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ensureEnvFile, loadEnv, ROOT_DIR, SOURCE_DIR } from '../src/env.mjs';

const execFileAsync = promisify(execFile);
const CREDIT = 'CM-Studio77 — Creative Mind Studios';
const envState = loadEnv(ROOT_DIR);
const env = envState.env;
const packageInfo = JSON.parse(fs.readFileSync(path.join(SOURCE_DIR, 'package.json'), 'utf8'));
const PID_FILE = path.join(ROOT_DIR, 'data', 'gateway.pid');
const gatewayPort = Number(env.GATEWAY_PORT) || 8000;
const gatewayHost = localClientHost(env.GATEWAY_PUBLIC_HOST || env.GATEWAY_HOST || '127.0.0.1');
const gatewayBase = `http://${formatHost(gatewayHost)}:${gatewayPort}`;

function localClientHost(value) {
  let host = String(value || '127.0.0.1').trim().replace(/^\[|\]$/g, '');
  if (host === '0.0.0.0' || host === '::' || host === '::0') host = '127.0.0.1';
  return host || '127.0.0.1';
}

function formatHost(host) {
  return String(host).includes(':') ? `[${host}]` : host;
}

function banner() {
  console.log(`CM AI Agent CLI v${packageInfo.version} — ${CREDIT}`);
}

function usage() {
  console.log(`
Usage: cm-ai <command> [options]

  init                                      Create local .env/data/logs safely
  start                                     Start the local gateway in this terminal
  stop                                      Gracefully stop this gateway only
  status                                    Show gateway, model, usage, and BYOM status
  list                                      List routable models and their status
  health [--deep] [--json]                  Check port/API/model state; --deep runs AGY doctor
  add-model --id ID --base-url URL --model MODEL [--api-key-env NAME|--no-key] [--sync]
  remove-model ID [--sync]                  Remove a custom provider/model by provider ID
  sync [--gateway-key-env NAME]             Sync active models into AGY-BYOM from this host
  doctor [--json]                           Run AGY-BYOM diagnostics
  fix [--json]                              Run safe AGY-BYOM repairs
  verify [--json]                           Verify the Antigravity picker integration
  restart-antigravity [--yes]               Gracefully restart and verify the catalog request
  help                                      Show this help

Examples:
  .\\cm-ai.bat init                          # Windows PowerShell / CMD
  ./cm-ai init                               # macOS / Linux / WSL2 / Termux
  ./cm-ai add-model --id local-ollama --name Ollama --base-url http://127.0.0.1:11434/v1 --model qwen2.5-coder:7b --no-key --sync
  ./cm-ai sync                               # after gateway + AGY-BYOM are installed
  ./cm-ai restart-antigravity                # asks before closing/reopening the app

Keys are never accepted as CLI literals. Use an environment variable with
--api-key-env; the CLI masks known secrets if a local tool echoes an error.
`);
}

function parseOptions(args) {
  const flags = {};
  const positional = [];
  const booleanFlags = new Set(['sync', 'no-key', 'deep', 'json', 'yes', 'help']);
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === '--') {
      positional.push(...args.slice(i + 1));
      break;
    }
    if (!token.startsWith('--')) {
      positional.push(token);
      continue;
    }
    const equalAt = token.indexOf('=');
    const key = token.slice(2, equalAt >= 0 ? equalAt : undefined);
    if (!key) throw new Error(`Invalid option: ${token}`);
    if (booleanFlags.has(key)) {
      flags[key] = equalAt >= 0 ? token.slice(equalAt + 1).toLowerCase() !== 'false' : true;
      continue;
    }
    if (equalAt >= 0) {
      flags[key] = token.slice(equalAt + 1);
      continue;
    }
    if (i + 1 >= args.length || args[i + 1].startsWith('--')) {
      throw new Error(`${token} requires a value.`);
    }
    flags[key] = args[++i];
  }
  return { flags, positional };
}

function secretValues() {
  const values = [];
  for (const [name, value] of Object.entries(env)) {
    if (/(key|token|secret|password)/i.test(name) && typeof value === 'string' && value.length >= 4) values.push(value);
  }
  for (const [name, value] of Object.entries(process.env)) {
    if (/(key|token|secret|password)/i.test(name) && typeof value === 'string' && value.length >= 4) values.push(value);
  }
  return [...new Set(values)].sort((a, b) => b.length - a.length);
}

function redact(value) {
  let text = String(value ?? '');
  for (const secret of secretValues()) text = text.split(secret).join('[REDACTED]');
  return text
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, '[REDACTED]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]{12,}/gi, 'Bearer [REDACTED]');
}

function printJson(value) {
  console.log(redact(JSON.stringify(value, null, 2)));
}

function errorText(data, fallback = 'Request failed.') {
  const message = data?.error?.message || data?.error || data?.message || fallback;
  return redact(message);
}

async function requestApi(pathname, { method = 'GET', body, auth = true, timeoutMs = 7000 } = {}) {
  const headers = { accept: 'application/json' };
  const gatewayKey = String(env.GATEWAY_API_KEY || '').trim();
  if (auth && gatewayKey) headers.authorization = `Bearer ${gatewayKey}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${gatewayBase}${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = { message: text.slice(0, 2000) }; }
  }
  return { ok: response.ok, status: response.status, data, text };
}

function connectionHint(error) {
  const code = error?.cause?.code || error?.code || '';
  if (code === 'ECONNREFUSED') {
    return `Gateway is not listening at ${gatewayBase}. Start it with ".\\cm-ai.bat start" (Windows) or "./cm-ai start" (macOS/Linux). If the port is occupied, change GATEWAY_PORT in .env and restart.`;
  }
  if (code === 'ETIMEDOUT' || error?.name === 'TimeoutError' || error?.name === 'AbortError') {
    return `Timed out contacting ${gatewayBase}. Check the process, firewall, and GATEWAY_PORT; do not expose this local gateway publicly.`;
  }
  return `Could not reach ${gatewayBase}: ${redact(error?.message || error)}.`;
}

async function getSnapshot({ withUsage = false, withProbe = true } = {}) {
  let healthRes;
  try {
    healthRes = await requestApi('/health', { auth: false });
  } catch (error) {
    throw new Error(connectionHint(error));
  }
  if (!healthRes.ok || !healthRes.data?.ok) {
    throw new Error(`Gateway health check returned HTTP ${healthRes.status}: ${errorText(healthRes.data)}`);
  }
  const [modelsRes, usageRes, probeRes] = await Promise.all([
    requestApi('/v1/models'),
    withUsage ? requestApi('/usage') : Promise.resolve(null),
    withProbe ? requestApi('/api/probe', { method: 'POST', body: {}, auth: false, timeoutMs: 9000 }) : Promise.resolve(null),
  ]);
  if (modelsRes.status === 401) {
    throw new Error('The gateway returned 401 for /v1/models. Check GATEWAY_API_KEY in your local .env; the key was not printed.');
  }
  if (!modelsRes.ok) throw new Error(`Model endpoint returned HTTP ${modelsRes.status}: ${errorText(modelsRes.data)}`);
  return {
    endpoint: gatewayBase,
    health: healthRes.data,
    models: Array.isArray(modelsRes.data?.data) ? modelsRes.data.data : [],
    usage: usageRes ? (usageRes.ok ? usageRes.data : { error: errorText(usageRes.data, `HTTP ${usageRes.status}`), status: usageRes.status }) : null,
    probe: probeRes?.ok ? probeRes.data : (probeRes ? { error: errorText(probeRes.data, `HTTP ${probeRes.status}`), status: probeRes.status } : null),
  };
}

function printModelTable(models) {
  if (!models.length) {
    console.log('No models were returned. Check config/models.json and the provider keys in .env.');
    return;
  }
  console.log(`${'MODEL'.padEnd(28)} ${'STATUS'.padEnd(14)} ROUTE`);
  console.log('-'.repeat(86));
  for (const model of models) {
    const name = String(model.id || '').slice(0, 27).padEnd(28);
    const status = String(model.status || 'unknown').slice(0, 13).padEnd(14);
    const route = model.active_target || (Array.isArray(model.fallback_targets) ? model.fallback_targets.join(' → ') : 'not configured');
    console.log(`${name} ${status} ${route}`);
  }
}

async function runAgyByom(args, { extraEnv = {}, timeoutMs = 60000 } = {}) {
  const home = os.homedir();
  const candidates = process.platform === 'win32'
    ? [
        'agy-byom.exe',
        path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'agy-byom', 'bin', 'agy-byom.exe'),
      ]
    : ['agy-byom', path.join(home, '.local', 'bin', 'agy-byom')];
  let lastError = null;
  for (const command of candidates) {
    try {
      const { stdout, stderr } = await execFileAsync(command, args, {
        timeout: timeoutMs,
        windowsHide: true,
        maxBuffer: 4 * 1024 * 1024,
        env: { ...process.env, ...extraEnv },
      });
      return { found: true, ok: true, stdout: redact(stdout), stderr: redact(stderr), exitCode: 0 };
    } catch (error) {
      if (error?.code === 'ENOENT') { lastError = error; continue; }
      return {
        found: true,
        ok: false,
        stdout: redact(error?.stdout || ''),
        stderr: redact(error?.stderr || error?.message || 'AGY-BYOM command failed.'),
        exitCode: typeof error?.code === 'number' ? error.code : 1,
      };
    }
  }
  return { found: false, ok: false, stdout: '', stderr: redact(lastError?.message || 'agy-byom was not found in PATH.'), exitCode: 127 };
}

function missingAgyHint(action) {
  return `The local gateway works, but the optional agy-byom executable is not installed or not in PATH. Install the verified AGY-BYOM release for your OS, then rerun "cm-ai ${action}". The CM AI Agent dashboard/API remains available without it.`;
}

async function init() {
  const result = ensureEnvFile(ROOT_DIR);
  fs.mkdirSync(path.join(ROOT_DIR, 'data'), { recursive: true });
  fs.mkdirSync(path.join(ROOT_DIR, 'logs'), { recursive: true });
  if (result.created && process.platform !== 'win32') {
    try { fs.chmodSync(result.envPath, 0o600); } catch { /* permission hardening is best-effort */ }
  }
  console.log(result.created ? `Created ${result.envPath} from .env.example.` : `Kept existing ${result.envPath}; no secrets were overwritten.`);
  console.log(`Created/checked data and logs directories in ${ROOT_DIR}.`);
  console.log('Next: install dependencies with install.ps1 (Windows), bash install.sh (macOS/Linux), or bash install_termux.sh (Termux), then run cm-ai start.');
}

async function start() {
  ensureEnvFile(ROOT_DIR);
  fs.mkdirSync(path.join(ROOT_DIR, 'data'), { recursive: true });
  fs.mkdirSync(path.join(ROOT_DIR, 'logs'), { recursive: true });
  console.log(`Starting CM AI Agent at ${gatewayBase}. Press Ctrl+C to stop.`);
  const child = spawn(process.execPath, [path.join(SOURCE_DIR, 'src', 'server.mjs')], {
    cwd: SOURCE_DIR,
    env: process.env,
    stdio: 'inherit',
    windowsHide: true,
  });
  const relay = (signal) => { if (!child.killed) child.kill(signal); };
  process.once('SIGINT', () => relay('SIGINT'));
  process.once('SIGTERM', () => relay('SIGTERM'));
  const exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
  process.exitCode = exitCode;
}

async function stop() {
  if (!fs.existsSync(PID_FILE)) {
    throw new Error(`No gateway PID file at ${PID_FILE}. If using Docker, run "docker compose down"; otherwise start with cm-ai start.`);
  }
  const pid = Number(fs.readFileSync(PID_FILE, 'utf8').trim());
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) throw new Error('The gateway PID file is invalid; refusing to signal a process.');
  let health;
  try { health = await requestApi('/health', { auth: false }); } catch { health = null; }
  if (!health?.ok || Number(health.data?.pid) !== pid) {
    throw new Error('The PID file does not match the gateway currently answering on this port. Nothing was stopped; check for a stale PID file before retrying.');
  }
  try { process.kill(pid, 'SIGTERM'); } catch (error) { throw new Error(`Could not request a graceful shutdown for PID ${pid}: ${error.message}`); }
  const deadline = Date.now() + 6000;
  while (Date.now() < deadline) {
    try {
      const res = await requestApi('/health', { auth: false, timeoutMs: 700 });
      if (!res.ok || Number(res.data?.pid) !== pid) break;
    } catch { break; }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  let stillAlive = false;
  try { process.kill(pid, 0); stillAlive = true; } catch (error) { stillAlive = error?.code === 'EPERM'; }
  if (stillAlive) throw new Error(`PID ${pid} has not exited yet. No force-kill was attempted; press Ctrl+C in its terminal or close it normally, then check status again.`);
  console.log(`Graceful stop requested and PID ${pid} exited.`);
}

async function list() {
  const snapshot = await getSnapshot({ withProbe: false });
  printModelTable(snapshot.models);
  console.log(`\n${snapshot.health.activeModels.length}/${snapshot.health.totalModels} model(s) are currently routable.`);
  if (snapshot.health.activeModels.length === 0) console.log('Fix: configure a provider key or start/enable a local runtime, then run cm-ai health.');
}

async function status() {
  const snapshot = await getSnapshot({ withUsage: true, withProbe: true });
  console.log(`Gateway: online at ${snapshot.endpoint} (PID ${snapshot.health.pid ?? 'unknown'})`);
  console.log(`Provider readiness: ${snapshot.health.configuredProviders}/${snapshot.health.totalProviders} configured`);
  console.log(`Routable models: ${snapshot.health.activeModels.length}/${snapshot.health.totalModels}`);
  console.log(`Gateway key protection: ${snapshot.health.authRequired ? 'enabled (value hidden)' : 'disabled'}`);
  if (snapshot.usage?.totals) console.log(`Usage window: ${snapshot.usage.totals.totalTokens} tokens; ${snapshot.usage.totals.requests} request(s), ${snapshot.usage.totals.errors} error(s)`);
  if (snapshot.probe?.agyByom) {
    console.log(`AGY-BYOM: ${snapshot.probe.agyByom.installed ? (snapshot.probe.agyByom.online ? 'online' : 'installed, offline') : 'not detected'}`);
    if (snapshot.probe.agyByom.error) console.log(`  Detail: ${redact(snapshot.probe.agyByom.error)}`);
  }
  console.log('\nModels:');
  printModelTable(snapshot.models);
}

async function health(options) {
  const snapshot = await getSnapshot({ withProbe: true });
  const report = {
    ok: true,
    endpoint: snapshot.endpoint,
    gateway: {
      pid: snapshot.health.pid ?? null,
      uptimeSec: snapshot.health.uptimeSec,
      authRequired: snapshot.health.authRequired,
      providers: { configured: snapshot.health.configuredProviders, total: snapshot.health.totalProviders },
      activeModels: snapshot.health.activeModels,
      totalModels: snapshot.health.totalModels,
    },
    models: snapshot.models.map((model) => ({ id: model.id, status: model.status, activeTarget: model.active_target, fallbackTargets: model.fallback_targets })),
    localRuntimes: snapshot.probe?.localRuntimes || null,
    agyByom: snapshot.probe?.agyByom || null,
    diagnostics: 'No inference request was sent. Use --deep for optional AGY-BYOM doctor checks.',
  };
  if (options.deep) {
    const diagnostic = await runAgyByom(['doctor', '--json'], { timeoutMs: 45000 });
    report.deepDoctor = diagnostic.found
      ? { ok: diagnostic.ok, output: diagnostic.stdout, error: diagnostic.ok ? null : diagnostic.stderr }
      : { ok: false, error: missingAgyHint('health --deep') };
  }
  if (options.json) return printJson(report);
  console.log(`Gateway health: OK — ${snapshot.endpoint}`);
  console.log(`Providers configured: ${snapshot.health.configuredProviders}/${snapshot.health.totalProviders}`);
  console.log(`Models routable: ${snapshot.health.activeModels.length}/${snapshot.health.totalModels}`);
  for (const model of snapshot.models) {
    if (model.status !== 'active') {
      console.log(`! ${model.id}: ${model.status}. Check its provider key, endpoint, and fallback target.`);
    }
  }
  const runtimes = snapshot.probe?.localRuntimes || {};
  for (const [id, probe] of Object.entries(runtimes)) {
    if (probe?.reachable) console.log(`✓ ${id}: HTTP ${probe.status} (${probe.latencyMs} ms)`);
    else console.log(`- ${id}: ${probe?.error || 'not configured/reachable'}`);
  }
  if (snapshot.probe?.agyByom) {
    const byom = snapshot.probe.agyByom;
    console.log(`AGY-BYOM: ${byom.online ? 'online' : (byom.installed ? 'installed but offline' : 'optional executable not detected')}`);
    if (byom.error) console.log(`  ${redact(byom.error)}`);
  }
  if (options.deep) console.log(`Deep doctor: ${report.deepDoctor?.ok ? 'finished' : (report.deepDoctor?.error || 'failed')}`);
  console.log('No paid model inference was sent by this health check.');
  if (snapshot.health.activeModels.length === 0) console.log('Next: add a key or local runtime, then rerun cm-ai health.');
}

async function addModel(options) {
  const id = String(options.id || '').trim();
  const baseUrl = String(options['base-url'] || '').trim().replace(/\/+$/, '');
  const defaultModel = String(options.model || '').trim();
  const name = String(options.name || id).trim();
  const dialect = String(options.dialect || 'openai-compatible').trim();
  if (!id || !baseUrl || !defaultModel) throw new Error('Required: --id, --base-url, and --model.');
  if (!/^[a-zA-Z0-9_-]{1,32}$/.test(id)) throw new Error('--id must be 1–32 letters, digits, underscores, or hyphens.');
  let endpoint;
  try { endpoint = new URL(baseUrl); } catch { throw new Error('--base-url must be a valid http:// or https:// URL.'); }
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
    throw new Error('--base-url must use http(s) and must not embed credentials in the URL.');
  }
  if (!['openai-compatible', 'anthropic-messages'].includes(dialect)) throw new Error('--dialect must be openai-compatible or anthropic-messages.');
  const keyEnv = String(options['api-key-env'] || '').trim();
  if (!options['no-key'] && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(keyEnv)) {
    throw new Error('Use --api-key-env NAME (recommended), or --no-key for a local endpoint that needs no key. Do not pass raw keys as CLI arguments.');
  }
  const apiKey = options['no-key'] ? '' : String(process.env[keyEnv] || envState.fileVars[keyEnv] || env[keyEnv] || '').trim();
  if (!options['no-key'] && !apiKey) throw new Error(`Environment variable ${keyEnv} is empty/unset. Set it in this terminal or in .env; the key will not be displayed.`);
  const contextWindow = clampInteger(options.context, 128000, 2048, 2000000);
  const maxOutputTokens = clampInteger(options['max-output'], 8192, 256, 200000);
  const payload = {
    id,
    name,
    baseUrl,
    defaultModel,
    dialect,
    requiresKey: !options['no-key'],
    contextWindow,
    maxOutputTokens,
    apiKey,
    description: String(options.description || `${name} custom model endpoint`),
  };
  let result;
  try { result = await requestApi('/api/custom-providers', { method: 'POST', body: payload, auth: false, timeoutMs: 12000 }); }
  catch (error) { throw new Error(connectionHint(error)); }
  if (!result.ok) throw new Error(`Could not add model (HTTP ${result.status}): ${errorText(result.data)}`);
  console.log(`Saved custom model ${defaultModel} under provider ${id}. The API key value was not printed.`);
  if (options.sync) await syncActiveModels(options);
  else console.log('Next: run "cm-ai sync" to publish active models to Antigravity.');
}

function clampInteger(value, fallback, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.round(parsed)));
}

async function removeModel(options, positional) {
  const id = String(options.id || positional[0] || '').trim();
  if (!/^[a-zA-Z0-9_-]{1,32}$/.test(id)) throw new Error('Provide the custom provider ID (letters, digits, underscore, hyphen), for example: cm-ai remove-model local-ollama.');
  let result;
  try { result = await requestApi(`/api/custom-providers/${encodeURIComponent(id)}`, { method: 'DELETE', auth: false, timeoutMs: 12000 }); }
  catch (error) { throw new Error(connectionHint(error)); }
  if (!result.ok) throw new Error(`Could not remove custom model ${id} (HTTP ${result.status}): ${errorText(result.data)}`);
  console.log(`Removed custom provider/model ${id}; its generated key entry was cleared from the local .env.`);
  if (options.sync) await syncActiveModels(options);
  else console.log('Run "cm-ai sync" to refresh the Antigravity catalog after removal.');
}

async function syncActiveModels(options = {}) {
  let healthResult;
  try { healthResult = await requestApi('/health', { auth: false }); }
  catch (error) { throw new Error(connectionHint(error)); }
  if (!healthResult.ok) throw new Error(`Gateway health returned HTTP ${healthResult.status}: ${errorText(healthResult.data)}`);
  const modelIds = Array.isArray(healthResult.data?.activeModels) ? healthResult.data.activeModels.filter(Boolean) : [];
  if (!modelIds.length) throw new Error('No active models are available to sync. Configure a provider key or start a local runtime, then run cm-ai list.');
  const keyEnvOverride = String(options['gateway-key-env'] || '').trim();
  let gatewayKey = String(env.GATEWAY_API_KEY || '').trim();
  if (keyEnvOverride) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(keyEnvOverride)) throw new Error('--gateway-key-env must be a valid environment variable name.');
    gatewayKey = String(process.env[keyEnvOverride] || envState.fileVars[keyEnvOverride] || env[keyEnvOverride] || '').trim();
    if (!gatewayKey) throw new Error(`${keyEnvOverride} is empty/unset; refusing to sync an unusable gateway key.`);
  }
  if (healthResult.data.authRequired && !gatewayKey) {
    throw new Error('Gateway authentication is enabled but the key is not available to this host. Use --gateway-key-env NAME, especially with Docker.');
  }
  const args = [
    'add-provider', '--id', 'ai-hub', '--name', 'CM AI Agent', '--api', 'openai-compatible',
    '--base-url', `${gatewayBase}/v1`, '--model', modelIds.join(','), '--context', '128000', '--max-tokens', '8192',
  ];
  const extraEnv = {};
  if (gatewayKey) {
    args.push('--auth', 'bearer', '--api-key-env', 'AI_HUB_GATEWAY_KEY');
    extraEnv.AI_HUB_GATEWAY_KEY = gatewayKey;
  } else {
    args.push('--auth', 'none');
  }
  args.push('--sync', '--json');
  const result = await runAgyByom(args, { extraEnv, timeoutMs: 45000 });
  if (!result.found) throw new Error(missingAgyHint('sync'));
  if (!result.ok) throw new Error(`AGY-BYOM sync failed: ${result.stderr || result.stdout || `exit ${result.exitCode}`}`);
  let parsed = null;
  try { parsed = JSON.parse(result.stdout); } catch { /* show a success message below */ }
  if (parsed) {
    console.log(`Synced ${parsed.models ?? modelIds.length} active CM AI Agent model(s) to Antigravity through AGY-BYOM.`);
    if (parsed.antigravity?.pendingKeys?.length) console.log(`Restart may be needed: ${parsed.antigravity.pendingKeys.length} setting(s) are pending.`);
  } else {
    console.log(`Synced ${modelIds.length} active model(s) to Antigravity through AGY-BYOM.`);
    if (result.stdout) console.log(result.stdout);
  }
  console.log('If the picker does not refresh, run "cm-ai restart-antigravity" from a terminal outside Antigravity.');
}

async function runAgyAction(command, options) {
  const args = [command];
  if (options.json) args.push('--json');
  if (command === 'restart-antigravity' && options.yes) args.push('--yes');
  const result = await runAgyByom(args, { timeoutMs: command === 'restart-antigravity' ? 150000 : 60000 });
  if (!result.found) throw new Error(missingAgyHint(command));
  if (result.stdout) console.log(result.stdout);
  if (result.stderr) console.error(result.stderr);
  if (!result.ok) throw new Error(`${command} exited with code ${result.exitCode}. Follow the diagnostic above; do not force-kill Antigravity.`);
}

async function main() {
  const [command = 'help', ...args] = process.argv.slice(2);
  if (command === 'help' || command === '--help' || command === '-h') {
    banner(); usage(); return;
  }
  const { flags, positional } = parseOptions(args);
  if (flags.help) { banner(); usage(); return; }
  if (!flags.json) banner();
  switch (command) {
    case 'init':
      await init();
      return;
    case 'start':
      await start();
      return;
    case 'stop':
      await stop();
      return;
    case 'status':
      await status();
      return;
    case 'list':
      await list();
      return;
    case 'health':
      await health(flags);
      return;
    case 'sync':
      await syncActiveModels(flags);
      return;
    case 'add-model':
    case 'add':
      await addModel(flags);
      return;
    case 'remove-model':
    case 'remove':
      await removeModel(flags, positional);
      return;
    case 'doctor':
    case 'fix':
    case 'verify':
    case 'restart-antigravity':
      await runAgyAction(command, flags);
      return;
    default:
      throw new Error(`Unknown command "${command}". Run cm-ai help.`);
  }
}

main().catch((error) => {
  console.error(`\n[CM AI Agent] ${redact(error?.message || error)}`);
  process.exitCode = 1;
});
