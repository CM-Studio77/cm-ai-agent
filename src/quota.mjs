/**
 * CM AI Agent v4.0.0 — Keshav Raj — Creative Mind Studios
 *
 * Local token usage tracker, per-key cooldowns, recent request metadata ring
 * buffer (never logs prompts or API keys), and 60-minute automatic reset timer.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from './env.mjs';

const MAX_RECENT_LOGS = 40;

function createEmptyWindow(nowMs, intervalMs) {
  return {
    windowStart: new Date(nowMs).toISOString(),
    nextResetAt: new Date(nowMs + intervalMs).toISOString(),
    totals: {
      requests: 0,
      errors: 0,
      fallbacks: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    },
    byModel: {},
    byProvider: {},
    byKeySlot: {},
    cooldowns: {},
    recent: [],
  };
}

export function estimateTokens(text) {
  if (!text) return 0;
  const s = typeof text === 'string' ? text : JSON.stringify(text);
  return Math.max(1, Math.ceil(s.length / 4));
}

export class QuotaManager {
  constructor({ intervalMinutes = 60, softTokenLimit = 0, persist = true, rootDir = ROOT_DIR }) {
    this.intervalMs = Math.max(1, intervalMinutes) * 60 * 1000;
    this.intervalMinutes = intervalMinutes;
    this.softTokenLimit = Math.max(0, softTokenLimit);
    this.persist = persist;
    this.filePath = path.join(rootDir, 'data', 'usage.json');
    this.resetCount = 0;
    this.lastResetAt = null;
    this.lastHourSummary = null;
    this.current = createEmptyWindow(Date.now(), this.intervalMs);
    this.timer = null;

    if (this.persist) this.#load();
    this.maybeReset();
  }

  updateSettings({ intervalMinutes, softTokenLimit, persist }) {
    if (intervalMinutes !== undefined) {
      const nextInterval = Math.max(1, Number(intervalMinutes) || 60);
      if (nextInterval !== this.intervalMinutes) {
        this.intervalMinutes = nextInterval;
        this.intervalMs = nextInterval * 60 * 1000;
        const startMs = Date.parse(this.current.windowStart) || Date.now();
        this.current.nextResetAt = new Date(startMs + this.intervalMs).toISOString();
      }
    }
    if (softTokenLimit !== undefined) {
      this.softTokenLimit = Math.max(0, Number(softTokenLimit) || 0);
    }
    if (persist !== undefined) {
      this.persist = Boolean(persist);
    }
    this.maybeReset();
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.maybeReset();
    }, 15_000);
    if (typeof this.timer.unref === 'function') this.timer.unref();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.persist) this.#save();
  }

  maybeReset(force = false) {
    const nowMs = Date.now();
    const nextMs = Date.parse(this.current.nextResetAt);
    if (!force && Number.isFinite(nextMs) && nowMs < nextMs) {
      let changed = false;
      for (const [k, cd] of Object.entries(this.current.cooldowns)) {
        if (cd.untilMs <= nowMs) {
          delete this.current.cooldowns[k];
          changed = true;
        }
      }
      if (changed && this.persist) this.#save();
      return false;
    }

    this.lastHourSummary = {
      windowStart: this.current.windowStart,
      windowEnd: new Date(nowMs).toISOString(),
      totals: { ...this.current.totals },
      byProvider: this.current.byProvider,
      byModel: this.current.byModel,
    };
    this.resetCount += 1;
    this.lastResetAt = new Date(nowMs).toISOString();
    this.current = createEmptyWindow(nowMs, this.intervalMs);
    if (this.persist) this.#save();
    return true;
  }

  isSoftLimitExceeded() {
    this.maybeReset();
    return this.softTokenLimit > 0 && this.current.totals.totalTokens >= this.softTokenLimit;
  }

  isKeyCooling(providerId, keySlot) {
    this.maybeReset();
    const id = `${providerId}:${keySlot}`;
    const cd = this.current.cooldowns[id];
    if (!cd) return false;
    if (cd.untilMs <= Date.now()) {
      delete this.current.cooldowns[id];
      return false;
    }
    return true;
  }

  cooldownKey(providerId, keySlot, durationSec = 60, reason = 'rate_limit') {
    const clampedSec = Math.max(5, Math.min(900, Math.round(durationSec)));
    const id = `${providerId}:${keySlot}`;
    this.current.cooldowns[id] = {
      provider: providerId,
      keySlot,
      reason,
      untilMs: Date.now() + clampedSec * 1000,
      until: new Date(Date.now() + clampedSec * 1000).toISOString(),
    };
    if (this.persist) this.#save();
  }

  #pushRecent(entry) {
    if (!Array.isArray(this.current.recent)) this.current.recent = [];
    this.current.recent.unshift({
      at: new Date().toISOString(),
      ...entry,
    });
    if (this.current.recent.length > MAX_RECENT_LOGS) {
      this.current.recent.length = MAX_RECENT_LOGS;
    }
  }

  recordSuccess({ providerId, model, aliasId, keySlot, promptTokens = 0, completionTokens = 0, latencyMs = 0, didFallback = false }) {
    this.maybeReset();
    const p = Math.max(0, Math.round(promptTokens));
    const c = Math.max(0, Math.round(completionTokens));
    const total = p + c;

    this.current.totals.requests += 1;
    if (didFallback) this.current.totals.fallbacks += 1;
    this.current.totals.promptTokens += p;
    this.current.totals.completionTokens += c;
    this.current.totals.totalTokens += total;

    const modelKey = aliasId ? `${aliasId} -> ${providerId}/${model}` : `${providerId}/${model}`;
    const mEntry = (this.current.byModel[modelKey] ||= { requests: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0, avgLatencyMs: 0 });
    mEntry.avgLatencyMs = Math.round(((mEntry.avgLatencyMs * mEntry.requests) + latencyMs) / (mEntry.requests + 1));
    mEntry.requests += 1;
    mEntry.promptTokens += p;
    mEntry.completionTokens += c;
    mEntry.totalTokens += total;

    const pEntry = (this.current.byProvider[providerId] ||= { requests: 0, errors: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0 });
    pEntry.requests += 1;
    pEntry.promptTokens += p;
    pEntry.completionTokens += c;
    pEntry.totalTokens += total;

    const slotKey = `${providerId}:key#${keySlot + 1}`;
    const kEntry = (this.current.byKeySlot[slotKey] ||= { requests: 0, errors: 0, totalTokens: 0 });
    kEntry.requests += 1;
    kEntry.totalTokens += total;

    this.#pushRecent({
      ok: true,
      alias: aliasId || model,
      provider: providerId,
      model,
      tokens: total,
      latencyMs: Math.round(latencyMs),
      fallback: didFallback,
      status: 200,
    });

    if (this.persist) this.#save();
  }

  recordError({ providerId, keySlot, aliasId, model, status, latencyMs = 0, reason = '' }) {
    this.maybeReset();
    this.current.totals.errors += 1;
    if (providerId) {
      const pEntry = (this.current.byProvider[providerId] ||= { requests: 0, errors: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0 });
      pEntry.errors += 1;
      if (typeof keySlot === 'number') {
        const slotKey = `${providerId}:key#${keySlot + 1}`;
        const kEntry = (this.current.byKeySlot[slotKey] ||= { requests: 0, errors: 0, totalTokens: 0 });
        kEntry.errors += 1;
      }
    }
    this.#pushRecent({
      ok: false,
      alias: aliasId || model || 'unknown',
      provider: providerId || 'none',
      model: model || '',
      tokens: 0,
      latencyMs: Math.round(latencyMs),
      fallback: false,
      status: status || 'error',
      reason: String(reason || '').slice(0, 120),
    });
    if (this.persist) this.#save();
  }

  getResetCountdown() {
    this.maybeReset();
    const nextMs = Date.parse(this.current.nextResetAt);
    const totalSec = Math.max(1, Math.round(this.intervalMs / 1000));
    const secondsUntilReset = Math.max(0, Math.round((nextMs - Date.now()) / 1000));
    const mins = Math.floor(secondsUntilReset / 60);
    const secs = secondsUntilReset % 60;
    const progressPct = Math.min(100, Math.max(0, Math.round(((totalSec - secondsUntilReset) / totalSec) * 100)));
    return {
      intervalMinutes: this.intervalMinutes,
      windowStart: this.current.windowStart,
      nextResetAt: this.current.nextResetAt,
      secondsUntilReset,
      totalIntervalSeconds: totalSec,
      progressPct,
      formattedCountdown: `${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`,
      resetCount: this.resetCount,
      lastResetAt: this.lastResetAt,
    };
  }

  getSnapshot() {
    const reset = this.getResetCountdown();
    const activeCooldowns = Object.values(this.current.cooldowns).map((cd) => ({
      provider: cd.provider,
      keySlot: cd.keySlot + 1,
      reason: cd.reason,
      until: cd.until,
      secondsRemaining: Math.max(0, Math.round((cd.untilMs - Date.now()) / 1000)),
    }));
    return {
      reset,
      softTokenLimit: this.softTokenLimit,
      softLimitNote: this.softTokenLimit === 0
        ? 'Unlimited local tracking (upstream provider quotas still apply).'
        : `${Math.max(0, this.softTokenLimit - this.current.totals.totalTokens)} tokens remaining before local soft limit.`,
      totals: this.current.totals,
      byModel: this.current.byModel,
      byProvider: this.current.byProvider,
      byKeySlot: this.current.byKeySlot,
      recentRequests: Array.isArray(this.current.recent) ? this.current.recent : [],
      activeCooldowns,
      lastHourSummary: this.lastHourSummary,
    };
  }

  #load() {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const saved = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (saved?.current?.nextResetAt) {
        this.current = {
          ...createEmptyWindow(Date.now(), this.intervalMs),
          ...saved.current,
        };
      }
      this.resetCount = saved.resetCount || 0;
      this.lastResetAt = saved.lastResetAt || null;
      this.lastHourSummary = saved.lastHourSummary || null;
    } catch {
      // Ignore corrupt usage file; start clean.
    }
  }

  #save() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmpPath = `${this.filePath}.tmp`;
      fs.writeFileSync(
        tmpPath,
        JSON.stringify(
          {
            current: this.current,
            resetCount: this.resetCount,
            lastResetAt: this.lastResetAt,
            lastHourSummary: this.lastHourSummary,
          },
          null,
          2,
        ),
        'utf8',
      );
      fs.renameSync(tmpPath, this.filePath);
    } catch {
      // Non-fatal persistence failure.
    }
  }
}
