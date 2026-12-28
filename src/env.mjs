/**
 * CM AI Agent v4.0.0 — Keshav Raj · Creative Mind Studios
 * Collision-safe `.env` loader, validator, masker, and local updater.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const SOURCE_DIR = path.resolve(__dirname, '..');
// Packaged desktop builds keep writable user data outside the installation folder.
export const ROOT_DIR = path.resolve(process.env.CM_AI_HOME || SOURCE_DIR);

export const APP_META = {
  name: 'CM AI Agent',
  edition: 'Desktop AI Workspace',
  fullTitle: 'CM AI Agent',
  version: '4.0.0',
  author: 'Keshav Raj',
  studio: 'Creative Mind Studios',
  creditLine: 'Keshav Raj — Creative Mind Studios',
  licenseNote: 'Privacy-first loopback workspace for multi-provider routing, local runtimes, usage insights, and voice tools. Keys stay strictly local in .env.',
};

/**
 * Parse a .env file without external dependencies.
 */
export function parseEnvText(text) {
  const result = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim().replace(/^export\s+/, '');
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    } else {
      const hashIdx = val.indexOf(' #');
      if (hashIdx >= 0) val = val.slice(0, hashIdx).trim();
    }
    result[key] = val;
  }
  return result;
}

/**
 * Ensure `.env` exists by copying `.env.example` when missing.
 */
export function ensureEnvFile(rootDir = ROOT_DIR) {
  const envPath = path.join(rootDir, '.env');
  const localExample = path.join(rootDir, '.env.example');
  const examplePath = fs.existsSync(localExample) ? localExample : path.join(SOURCE_DIR, '.env.example');
  if (!fs.existsSync(envPath) && fs.existsSync(examplePath)) {
    fs.mkdirSync(rootDir, { recursive: true });
    fs.copyFileSync(examplePath, envPath);
    return { created: true, envPath };
  }
  return { created: false, envPath };
}

/**
 * Load `.env` from project root. Values defined in `.env` take precedence over
 * inherited process env vars so local placeholders (e.g. agy-byom's
 * GEMINI_API_KEY="agy-byom-local") never silently shadow real keys.
 */
export function loadEnv(rootDir = ROOT_DIR) {
  const envPath = path.join(rootDir, '.env');
  const envFileExists = fs.existsSync(envPath);
  const fileVars = envFileExists
    ? parseEnvText(fs.readFileSync(envPath, 'utf8'))
    : {};

  const merged = { ...process.env };
  for (const [k, v] of Object.entries(fileVars)) {
    merged[k] = v;
  }
  return { env: merged, envPath, envFileExists, fileVars };
}

/**
 * Detect blank or placeholder API key values.
 */
export function isPlaceholderValue(value) {
  if (!value || typeof value !== 'string') return true;
  const trimmed = value.trim();
  if (!trimmed) return true;
  return /^(agy-byom-local|your[_-]|sk-your|replace[_-]|xxx+|changeme|placeholder|paste[_-]here|<.+>)$/i.test(trimmed);
}

/**
 * Return a safe masked representation of a secret for UI display.
 */
export function maskSecret(value) {
  if (!value || typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return `${trimmed.slice(0, 2)}${'*'.repeat(Math.max(2, trimmed.length - 2))}`;
  return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}

/**
 * Safely format an env value without introducing newlines.
 */
function sanitizeEnvValue(raw) {
  const s = String(raw ?? '').replace(/[\r\n]/g, '').trim();
  if (/[\s#]/.test(s) && !(s.startsWith('"') && s.endsWith('"'))) {
    return `"${s.replace(/"/g, '\\"')}"`;
  }
  return s;
}

/**
 * Update specific key/value entries inside `.env` while preserving comments,
 * ordering, and unrelated variables. Uses atomic write via temp file.
 */
export function updateEnvFile(updates, rootDir = ROOT_DIR) {
  ensureEnvFile(rootDir);
  const envPath = path.join(rootDir, '.env');
  const existingText = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  const lines = existingText ? existingText.split(/\r?\n/) : [];
  const handled = new Set();

  const updatedLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return line;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) return line;
    const key = trimmed.slice(0, eqIdx).trim().replace(/^export\s+/, '');
    if (Object.prototype.hasOwnProperty.call(updates, key)) {
      handled.add(key);
      return `${key}=${sanitizeEnvValue(updates[key])}`;
    }
    return line;
  });

  const missingKeys = Object.keys(updates).filter((k) => !handled.has(k));
  if (missingKeys.length > 0) {
    if (updatedLines.length > 0 && updatedLines[updatedLines.length - 1] !== '') {
      updatedLines.push('');
    }
    updatedLines.push('# --- Added via CM AI Agent Dashboard ---');
    for (const k of missingKeys) {
      updatedLines.push(`${k}=${sanitizeEnvValue(updates[k])}`);
    }
  }

  const out = `${updatedLines.join('\n').replace(/\n*$/, '')}\n`;
  const tmpPath = `${envPath}.tmp`;
  fs.writeFileSync(tmpPath, out, 'utf8');
  fs.renameSync(tmpPath, envPath);
  return { envPath, updatedKeys: Object.keys(updates) };
}
