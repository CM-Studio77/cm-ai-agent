/**
 * CM AI Agent v4.0.0 — CM-Studio77 — Creative Mind Studios
 *
 * Clean health, model-status, usage, SSE/chat smoke-test, and AGY-BYOM checker
 * invoked by `test_gateway.bat` and `npm run test-gateway`.
 */
import { execFileSync } from 'node:child_process';
import { loadEnv, ROOT_DIR } from '../src/env.mjs';

const { env, envFileExists } = loadEnv(ROOT_DIR);
const host = (env.GATEWAY_HOST || '127.0.0.1').trim();
const port = Number(env.GATEWAY_PORT) || 8000;
const key = (env.GATEWAY_API_KEY || '').trim();
const base = `http://${host}:${port}`;

function headers() {
  const h = { 'content-type': 'application/json' };
  if (key) h.authorization = `Bearer ${key}`;
  return h;
}

function line(ch = '-', len = 68) {
  return ch.repeat(len);
}

async function run() {
  console.log(line('='));
  console.log(' CM AI Agent v4.0.0 — Health & Model Audit');
  console.log(' Built by CM-Studio77 — Creative Mind Studios');
  console.log(` Target: ${base} (.env ${envFileExists ? 'found' : 'MISSING - copy .env.example to .env'})`);
  console.log(line('='));

  let health;
  try {
    const r = await fetch(`${base}/health`);
    health = await r.json();
    console.log(`\n[1/5] /health -> HTTP ${r.status} OK`);
    console.log(`      Providers configured : ${health.configuredProviders}/${health.totalProviders}`);
    console.log(`      Models routable      : ${health.activeModels.length}/${health.totalModels} (${health.primaryModels.length} direct primary)`);
    console.log(`      Auto-reset countdown : ${health.reset.formattedCountdown} (every ${health.reset.intervalMinutes} min)`);
    console.log(`      Local auth           : ${health.authRequired ? 'enabled (GATEWAY_API_KEY)' : 'disabled'}`);
  } catch (err) {
    console.log(`\n[1/5] /health -> FAILED (${err?.cause?.code || err?.message || err})`);
    console.log('      FIX: Run start.bat first so the gateway listens on ' + base);
    process.exit(1);
  }

  // 2. /usage
  const uRes = await fetch(`${base}/usage`, { headers: headers() });
  if (!uRes.ok) {
    console.log(`\n[2/5] /usage -> HTTP ${uRes.status} (check GATEWAY_API_KEY in .env)`);
  } else {
    const u = await uRes.json();
    console.log(`\n[2/5] /usage -> HTTP ${uRes.status} OK`);
    console.log(`      Tokens this hour : ${u.totals.totalTokens} (${u.totals.requests} req, ${u.totals.errors} err, ${u.totals.fallbacks} fallback)`);
    console.log(`      Active cooldowns : ${u.activeCooldowns.length}`);
  }

  // 3. /v1/models
  const mRes = await fetch(`${base}/v1/models`, { headers: headers() });
  if (!mRes.ok) {
    console.log(`\n[3/5] /v1/models -> HTTP ${mRes.status}`);
  } else {
    const mData = await mRes.json();
    console.log(`\n[3/5] /v1/models -> HTTP ${mRes.status} OK (${mData.data.length} aliases)`);
    console.log(`      ${'MODEL ID'.padEnd(20)} ${'STATUS'.padEnd(18)} TARGET / HOW TO ENABLE`);
    console.log(`      ${line('-', 62)}`);
    for (const m of mData.data) {
      const label = m.route_mode === 'primary'
        ? 'ACTIVE (primary)'
        : (m.route_mode === 'fallback' ? 'ACTIVE (fallback)' : 'NEEDS KEY/OLLAMA');
      const detail = m.active_target || `Set key for: ${m.fallback_targets.slice(0, 2).join(' or ')}`;
      console.log(`      ${m.id.padEnd(20)} ${label.padEnd(18)} ${detail}`);
    }
  }

  // Optional remote inference test: never consume upstream quota by default.
  if (process.argv.includes('--smoke-chat')) {
    console.log('\n[4/5] /v1/chat/completions (model=auto)...');
  const cRes = await fetch(`${base}/v1/chat/completions`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({
      model: 'auto',
      messages: [{ role: 'user', content: 'Reply with OK only.' }],
      max_tokens: 16,
      stream: false,
    }),
  });
  const cBody = await cRes.json().catch(() => ({}));
  if (cRes.ok) {
    const reply = cBody.choices?.[0]?.message?.content?.trim() || '(empty)';
    const prov = cRes.headers.get('x-ai-hub-provider') || 'unknown';
    const mod = cRes.headers.get('x-ai-hub-model') || 'unknown';
    console.log(`      HTTP 200 OK -> provider=${prov}/${mod} | reply="${reply}"`);

    // 4b. Quick SSE streaming test
    const sRes = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        model: 'auto',
        messages: [{ role: 'user', content: 'Say hi.' }],
        max_tokens: 12,
        stream: true,
      }),
    });
    const ct = sRes.headers.get('content-type') || '';
    const txt = await sRes.text();
    console.log(`      SSE stream  -> HTTP ${sRes.status} (${ct.includes('text/event-stream') ? 'SSE OK' : ct}) | doneMarker=${txt.includes('[DONE]')}`);
  } else {
    console.log(`      HTTP ${cRes.status} -> ${cBody?.error?.type || 'error'}: ${cBody?.error?.message || JSON.stringify(cBody)}`);
    if (cRes.status === 503) {
      console.log(`      NEXT STEP: Open ${base} -> Providers & Keys tab to paste one free API key`);
      console.log('                 (Gemini, Groq, Cerebras, OpenRouter, or HF) or enable Ollama.');
    }
  }

  } else {
    console.log('\n[4/5] Chat/SSE inference smoke test skipped (pass --smoke-chat to send two short requests).');
  }

  // 5. Antigravity bridge status check
  console.log('\n[5/5] Antigravity bridge check...');
  try {
    const raw = execFileSync('agy-byom', ['status', '--json'], { timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'] }).toString('utf8');
    const st = JSON.parse(raw);
    const hubHealth = (st.health || []).find((h) => h.providerId === 'ai-hub');
    const syncedCount = st.antigravity?.hub?.syncedKeys?.length || st.antigravity?.syncedKeys?.length || 0;
    console.log(`      Gateway online : ${st.endpoint || st.gateway || 'unknown'}`);
    console.log(`      Synced models  : ${syncedCount}`);
    if (hubHealth) {
      console.log(`      ai-hub breaker : state=${hubHealth.state}, failures=${hubHealth.consecutiveFailures}`);
    } else {
      console.log('      ai-hub breaker : healthy (no failures)');
    }
  } catch {
    console.log('      Integration CLI not running or not installed in PATH (optional).');
  }
  console.log('\n' + line('='));
}

run().catch((err) => {
  console.error('Check failed:', err);
  process.exit(1);
});
