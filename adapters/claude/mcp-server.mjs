#!/usr/bin/env node
/**
 * Zero-dependency stdio MCP server exposing the Universal AI Hub to
 * Claude Desktop, Claude Code, Codex, Antigravity, or any MCP client.
 *
 * Tools:
 *   - gateway_health : check active providers, models, and 1-hour reset timer
 *   - list_models    : list configured model aliases & fallback targets
 *   - get_usage      : inspect local token usage & countdown to hourly reset
 *   - ask_model      : send a chat prompt to any hub alias with fallback routing
 */
import readline from 'node:readline';
import { loadEnv, ROOT_DIR } from '../../src/env.mjs';

const { env } = loadEnv(ROOT_DIR);
const GATEWAY_URL = (env.GATEWAY_URL || `http://${env.GATEWAY_HOST || '127.0.0.1'}:${env.GATEWAY_PORT || 8000}`).replace(/\/+$/, '');
const GATEWAY_API_KEY = (env.GATEWAY_API_KEY || '').trim();

const TOOLS = [
  {
    name: 'gateway_health',
    description: 'Check Universal AI Hub health, configured providers, active models, and countdown to the next 1-hour reset.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_models',
    description: 'List all model aliases registered in the Universal AI Hub along with active/missing_key status and fallback targets.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_usage',
    description: 'Get local prompt/completion token counts, per-model stats, active cooldowns, and hourly reset countdown.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'ask_model',
    description: 'Send a prompt to a Universal AI Hub model alias (e.g., auto, gemini-fast, groq-fast, claude-smart, gpt-6.3-astra, codex-code, ollama-local).',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'User message to send.' },
        model: { type: 'string', description: 'Model alias (defaults to auto).' },
        system: { type: 'string', description: 'Optional system instruction.' },
        temperature: { type: 'number', description: 'Optional sampling temperature.' },
        max_tokens: { type: 'integer', description: 'Optional max output tokens.' },
      },
      required: ['prompt'],
    },
  },
];

function authHeaders() {
  const headers = { 'content-type': 'application/json' };
  if (GATEWAY_API_KEY) headers.authorization = `Bearer ${GATEWAY_API_KEY}`;
  return headers;
}

async function callGateway(pathName, options = {}) {
  const res = await fetch(`${GATEWAY_URL}${pathName}`, {
    ...options,
    headers: { ...authHeaders(), ...(options.headers || {}) },
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${JSON.stringify(json)}`);
  }
  return json;
}

function send(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

async function handleRequest(msg) {
  const { id, method, params } = msg;
  if (method === 'initialize') {
    return send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'universal-ai-hub-mcp', version: '1.0.0' },
      },
    });
  }
  if (method === 'notifications/initialized') return;
  if (method === 'ping') return send({ jsonrpc: '2.0', id, result: {} });
  if (method === 'tools/list') {
    return send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
  }
  if (method === 'tools/call') {
    const name = params?.name;
    const args = params?.arguments || {};
    try {
      let data;
      if (name === 'gateway_health') {
        data = await callGateway('/health');
      } else if (name === 'list_models') {
        data = await callGateway('/v1/models');
      } else if (name === 'get_usage') {
        data = await callGateway('/usage');
      } else if (name === 'ask_model') {
        const messages = [];
        if (args.system) messages.push({ role: 'system', content: String(args.system) });
        messages.push({ role: 'user', content: String(args.prompt || '') });
        const body = { model: args.model || 'auto', messages, stream: false };
        if (args.temperature !== undefined) body.temperature = args.temperature;
        if (args.max_tokens !== undefined) body.max_tokens = args.max_tokens;
        const resp = await callGateway('/v1/chat/completions', {
          method: 'POST',
          body: JSON.stringify(body),
        });
        const reply = resp.choices?.[0]?.message?.content ?? '';
        return send({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: reply || JSON.stringify(resp) }],
          },
        });
      } else {
        throw new Error(`Unknown tool: ${name}`);
      }
      return send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        },
      });
    } catch (err) {
      return send({
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: String(err?.message || err) }],
        },
      });
    }
  }
  if (id !== undefined) {
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const msg = JSON.parse(trimmed);
    handleRequest(msg);
  } catch (err) {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: String(err?.message || err) } });
  }
});
