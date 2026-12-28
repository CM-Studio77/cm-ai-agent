import crypto from 'node:crypto';
import { estimateTokens } from './quota.mjs';

export function makeId(prefix = 'chatcmpl') {
  return `${prefix}-${crypto.randomBytes(8).toString('hex')}`;
}

export function extractTextContent(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part?.type === 'text' || part?.type === 'input_text' || part?.type === 'output_text') {
          return part.text || '';
        }
        return '';
      })
      .join('');
  }
  return '';
}

function safeJsonParse(raw, fallback = {}) {
  if (raw && typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return fallback;
  }
}

/**
 * Iterate SSE `event:` / `data:` frames from a Fetch Response body.
 */
export async function* parseSseStream(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split(/\r?\n\r?\n/);
      buffer = parts.pop() || '';
      for (const frame of parts) {
        let event = 'message';
        const dataLines = [];
        for (const line of frame.split(/\r?\n/)) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
        }
        if (dataLines.length > 0) {
          yield { event, data: dataLines.join('\n') };
        }
      }
    }
    const tail = buffer.trim();
    if (tail) {
      let event = 'message';
      const dataLines = [];
      for (const line of tail.split(/\r?\n/)) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
      }
      if (dataLines.length > 0) yield { event, data: dataLines.join('\n') };
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }
}

// =============================================================================
// 1. OpenAI Chat Completions  <-->  Anthropic Messages API
// =============================================================================

export function openAiToAnthropicRequest(body, model, defaults = {}) {
  const systemParts = [];
  const messages = [];

  for (const msg of body.messages || []) {
    if (msg.role === 'system' || msg.role === 'developer') {
      const txt = extractTextContent(msg.content);
      if (txt) systemParts.push(txt);
      continue;
    }

    if (msg.role === 'tool' || msg.role === 'function') {
      const block = {
        type: 'tool_result',
        tool_use_id: msg.tool_call_id || msg.name || makeId('tool'),
        content: extractTextContent(msg.content),
      };
      const prev = messages[messages.length - 1];
      if (prev && prev.role === 'user' && Array.isArray(prev.content)) {
        prev.content.push(block);
      } else {
        messages.push({ role: 'user', content: [block] });
      }
      continue;
    }

    if (msg.role === 'assistant') {
      const blocks = [];
      const txt = extractTextContent(msg.content);
      if (txt) blocks.push({ type: 'text', text: txt });
      if (Array.isArray(msg.tool_calls)) {
        for (const tc of msg.tool_calls) {
          blocks.push({
            type: 'tool_use',
            id: tc.id || makeId('toolu'),
            name: tc.function?.name || 'tool',
            input: safeJsonParse(tc.function?.arguments, {}),
          });
        }
      }
      messages.push({
        role: 'assistant',
        content: blocks.length > 0 ? blocks : [{ type: 'text', text: '' }],
      });
      continue;
    }

    // user role (text + optional image_url parts)
    if (Array.isArray(msg.content)) {
      const blocks = [];
      for (const part of msg.content) {
        if (part?.type === 'text') {
          blocks.push({ type: 'text', text: part.text || '' });
        } else if (part?.type === 'image_url' && part.image_url?.url) {
          const m = /^data:([^;]+);base64,(.+)$/.exec(part.image_url.url);
          if (m) {
            blocks.push({
              type: 'image',
              source: { type: 'base64', media_type: m[1], data: m[2] },
            });
          } else {
            blocks.push({
              type: 'image',
              source: { type: 'url', url: part.image_url.url },
            });
          }
        }
      }
      messages.push({ role: 'user', content: blocks.length ? blocks : '' });
    } else {
      messages.push({ role: 'user', content: extractTextContent(msg.content) });
    }
  }

  const req = {
    model,
    max_tokens: body.max_completion_tokens || body.max_tokens || defaults.max_tokens || 4096,
    messages: messages.length > 0 ? messages : [{ role: 'user', content: '' }],
    stream: Boolean(body.stream),
  };
  if (systemParts.length > 0) req.system = systemParts.join('\n\n');
  if (body.temperature !== undefined) req.temperature = body.temperature;
  else if (defaults.temperature !== undefined) req.temperature = defaults.temperature;
  if (body.top_p !== undefined) req.top_p = body.top_p;
  if (Array.isArray(body.stop)) req.stop_sequences = body.stop;
  else if (typeof body.stop === 'string') req.stop_sequences = [body.stop];

  if (Array.isArray(body.tools) && body.tools.length > 0) {
    req.tools = body.tools
      .filter((t) => t?.type === 'function' && t.function?.name)
      .map((t) => ({
        name: t.function.name,
        description: t.function.description || '',
        input_schema: t.function.parameters || { type: 'object', properties: {} },
      }));
  }
  if (body.tool_choice) {
    if (body.tool_choice === 'auto') req.tool_choice = { type: 'auto' };
    else if (body.tool_choice === 'required') req.tool_choice = { type: 'any' };
    else if (body.tool_choice === 'none') {
      delete req.tools;
    } else if (body.tool_choice?.function?.name) {
      req.tool_choice = { type: 'tool', name: body.tool_choice.function.name };
    }
  }

  return req;
}

export function anthropicToOpenAiResponse(data, requestedModel) {
  const textParts = [];
  const toolCalls = [];

  for (const block of data.content || []) {
    if (block.type === 'text') textParts.push(block.text || '');
    else if (block.type === 'tool_use') {
      toolCalls.push({
        id: block.id || makeId('call'),
        type: 'function',
        function: {
          name: block.name,
          arguments: JSON.stringify(block.input || {}),
        },
      });
    }
  }

  const stopMap = {
    end_turn: 'stop',
    stop_sequence: 'stop',
    max_tokens: 'length',
    tool_use: 'tool_calls',
  };
  const message = {
    role: 'assistant',
    content: textParts.length > 0 ? textParts.join('') : (toolCalls.length > 0 ? null : ''),
  };
  if (toolCalls.length > 0) message.tool_calls = toolCalls;

  const promptTokens = data.usage?.input_tokens ?? 0;
  const completionTokens = data.usage?.output_tokens ?? 0;
  return {
    id: data.id || makeId('chatcmpl'),
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: requestedModel || data.model,
    choices: [
      {
        index: 0,
        message,
        finish_reason: stopMap[data.stop_reason] || 'stop',
      },
    ],
    usage: {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens,
    },
  };
}

export function anthropicToOpenAiRequest(body) {
  const messages = [];
  if (body.system) {
    const sys = typeof body.system === 'string'
      ? body.system
      : (Array.isArray(body.system) ? body.system.map((b) => b.text || '').join('\n') : '');
    if (sys) messages.push({ role: 'system', content: sys });
  }

  for (const msg of body.messages || []) {
    if (typeof msg.content === 'string') {
      messages.push({ role: msg.role, content: msg.content });
      continue;
    }
    const blocks = Array.isArray(msg.content) ? msg.content : [];
    if (msg.role === 'user') {
      const toolResults = blocks.filter((b) => b.type === 'tool_result');
      const otherBlocks = blocks.filter((b) => b.type !== 'tool_result');
      for (const tr of toolResults) {
        messages.push({
          role: 'tool',
          tool_call_id: tr.tool_use_id || 'tool',
          content: extractTextContent(tr.content),
        });
      }
      if (otherBlocks.length > 0) {
        const text = otherBlocks.filter((b) => b.type === 'text').map((b) => b.text || '').join('');
        messages.push({ role: 'user', content: text });
      }
    } else if (msg.role === 'assistant') {
      const text = blocks.filter((b) => b.type === 'text').map((b) => b.text || '').join('');
      const toolUses = blocks.filter((b) => b.type === 'tool_use');
      const out = { role: 'assistant', content: text || (toolUses.length ? null : '') };
      if (toolUses.length > 0) {
        out.tool_calls = toolUses.map((tu) => ({
          id: tu.id || makeId('call'),
          type: 'function',
          function: { name: tu.name, arguments: JSON.stringify(tu.input || {}) },
        }));
      }
      messages.push(out);
    }
  }

  const out = {
    model: body.model,
    messages,
    max_tokens: body.max_tokens || 4096,
    stream: Boolean(body.stream),
  };
  if (body.temperature !== undefined) out.temperature = body.temperature;
  if (body.top_p !== undefined) out.top_p = body.top_p;
  if (Array.isArray(body.stop_sequences) && body.stop_sequences.length > 0) out.stop = body.stop_sequences;

  if (Array.isArray(body.tools) && body.tools.length > 0) {
    out.tools = body.tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description || '',
        parameters: t.input_schema || { type: 'object', properties: {} },
      },
    }));
  }
  if (body.tool_choice?.type === 'auto') out.tool_choice = 'auto';
  else if (body.tool_choice?.type === 'any') out.tool_choice = 'required';
  else if (body.tool_choice?.type === 'tool' && body.tool_choice.name) {
    out.tool_choice = { type: 'function', function: { name: body.tool_choice.name } };
  }

  return out;
}

export function openAiToAnthropicResponse(data, requestedModel) {
  const choice = data.choices?.[0] || {};
  const msg = choice.message || {};
  const content = [];
  if (msg.content) content.push({ type: 'text', text: msg.content });
  if (Array.isArray(msg.tool_calls)) {
    for (const tc of msg.tool_calls) {
      content.push({
        type: 'tool_use',
        id: tc.id || makeId('toolu'),
        name: tc.function?.name || 'tool',
        input: safeJsonParse(tc.function?.arguments, {}),
      });
    }
  }
  if (content.length === 0) content.push({ type: 'text', text: '' });

  const stopMap = { stop: 'end_turn', length: 'max_tokens', tool_calls: 'tool_use' };
  return {
    id: data.id || makeId('msg'),
    type: 'message',
    role: 'assistant',
    model: requestedModel || data.model,
    content,
    stop_reason: stopMap[choice.finish_reason] || 'end_turn',
    stop_sequence: null,
    usage: {
      input_tokens: data.usage?.prompt_tokens ?? 0,
      output_tokens: data.usage?.completion_tokens ?? 0,
    },
  };
}

/**
 * Stream Anthropic SSE upstream -> OpenAI chat.completion.chunk SSE downstream.
 * Returns observed `{ promptTokens, completionTokens }`.
 */
export async function streamAnthropicAsOpenAi(upstreamBody, res, requestedModel) {
  const id = makeId('chatcmpl');
  const created = Math.floor(Date.now() / 1000);
  let promptTokens = 0;
  let completionTokens = 0;
  let emittedRole = false;
  let toolIdx = -1;
  let emittedFinish = false;
  let generatedText = '';

  const writeChunk = (delta, finishReason = null, usage = null) => {
    const chunk = {
      id,
      object: 'chat.completion.chunk',
      created,
      model: requestedModel,
      choices: [{ index: 0, delta, finish_reason: finishReason }],
    };
    if (usage) chunk.usage = usage;
    res.write(`data: ${JSON.stringify(chunk)}\n\n`);
  };

  for await (const frame of parseSseStream(upstreamBody)) {
    if (!frame.data || frame.data === '[DONE]') continue;
    let evt;
    try {
      evt = JSON.parse(frame.data);
    } catch {
      continue;
    }

    if (evt.type === 'message_start') {
      promptTokens = evt.message?.usage?.input_tokens ?? promptTokens;
      if (!emittedRole) {
        writeChunk({ role: 'assistant', content: '' });
        emittedRole = true;
      }
    } else if (evt.type === 'content_block_start' && evt.content_block?.type === 'tool_use') {
      toolIdx += 1;
      if (!emittedRole) {
        writeChunk({ role: 'assistant' });
        emittedRole = true;
      }
      writeChunk({
        tool_calls: [{
          index: toolIdx,
          id: evt.content_block.id || makeId('call'),
          type: 'function',
          function: { name: evt.content_block.name || 'tool', arguments: '' },
        }],
      });
    } else if (evt.type === 'content_block_delta') {
      if (evt.delta?.type === 'text_delta' && evt.delta.text) {
        generatedText += evt.delta.text;
        writeChunk({ content: evt.delta.text });
      } else if (evt.delta?.type === 'input_json_delta' && evt.delta.partial_json !== undefined) {
        writeChunk({
          tool_calls: [{
            index: Math.max(0, toolIdx),
            function: { arguments: evt.delta.partial_json },
          }],
        });
      }
    } else if (evt.type === 'message_delta') {
      if (evt.usage?.output_tokens !== undefined) completionTokens = evt.usage.output_tokens;
      const stopMap = { end_turn: 'stop', stop_sequence: 'stop', max_tokens: 'length', tool_use: 'tool_calls' };
      const reason = stopMap[evt.delta?.stop_reason] || 'stop';
      writeChunk({}, reason, {
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens || estimateTokens(generatedText),
        total_tokens: promptTokens + (completionTokens || estimateTokens(generatedText)),
      });
      emittedFinish = true;
    }
  }

  if (!emittedFinish) {
    const finalCompletion = completionTokens || estimateTokens(generatedText);
    writeChunk({}, 'stop', {
      prompt_tokens: promptTokens,
      completion_tokens: finalCompletion,
      total_tokens: promptTokens + finalCompletion,
    });
  }
  res.write('data: [DONE]\n\n');
  res.end();
  return { promptTokens, completionTokens: completionTokens || estimateTokens(generatedText) };
}

/**
 * Stream OpenAI SSE upstream -> Anthropic Messages SSE downstream (for Claude Code).
 */
export async function streamOpenAiAsAnthropic(upstreamBody, res, requestedModel, estPromptTokens = 0) {
  const msgId = makeId('msg');
  let promptTokens = estPromptTokens;
  let completionTokens = 0;
  let generatedText = '';
  let textBlockOpen = false;
  let nextBlockIdx = 0;
  const openToolBlocks = new Map();
  let stopReason = 'end_turn';

  const sendEvent = (event, payload) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  };

  sendEvent('message_start', {
    type: 'message_start',
    message: {
      id: msgId,
      type: 'message',
      role: 'assistant',
      model: requestedModel,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: promptTokens, output_tokens: 0 },
    },
  });

  const ensureTextBlock = () => {
    if (!textBlockOpen) {
      sendEvent('content_block_start', {
        type: 'content_block_start',
        index: nextBlockIdx,
        content_block: { type: 'text', text: '' },
      });
      textBlockOpen = { index: nextBlockIdx };
      nextBlockIdx += 1;
    }
  };

  for await (const frame of parseSseStream(upstreamBody)) {
    if (!frame.data || frame.data === '[DONE]') continue;
    let chunk;
    try {
      chunk = JSON.parse(frame.data);
    } catch {
      continue;
    }
    if (chunk.usage) {
      promptTokens = chunk.usage.prompt_tokens ?? promptTokens;
      completionTokens = chunk.usage.completion_tokens ?? completionTokens;
    }
    const choice = chunk.choices?.[0];
    if (!choice) continue;
    const delta = choice.delta || {};
    if (delta.content) {
      ensureTextBlock();
      generatedText += delta.content;
      sendEvent('content_block_delta', {
        type: 'content_block_delta',
        index: textBlockOpen.index,
        delta: { type: 'text_delta', text: delta.content },
      });
    }
    if (Array.isArray(delta.tool_calls)) {
      if (textBlockOpen) {
        sendEvent('content_block_stop', { type: 'content_block_stop', index: textBlockOpen.index });
        textBlockOpen = false;
      }
      for (const tc of delta.tool_calls) {
        const key = tc.index ?? 0;
        if (!openToolBlocks.has(key)) {
          const blkIdx = nextBlockIdx++;
          openToolBlocks.set(key, blkIdx);
          sendEvent('content_block_start', {
            type: 'content_block_start',
            index: blkIdx,
            content_block: {
              type: 'tool_use',
              id: tc.id || makeId('toolu'),
              name: tc.function?.name || 'tool',
              input: {},
            },
          });
        }
        if (tc.function?.arguments) {
          sendEvent('content_block_delta', {
            type: 'content_block_delta',
            index: openToolBlocks.get(key),
            delta: { type: 'input_json_delta', partial_json: tc.function.arguments },
          });
        }
      }
    }
    if (choice.finish_reason === 'tool_calls') stopReason = 'tool_use';
    else if (choice.finish_reason === 'length') stopReason = 'max_tokens';
  }

  if (textBlockOpen) {
    sendEvent('content_block_stop', { type: 'content_block_stop', index: textBlockOpen.index });
  }
  for (const blkIdx of openToolBlocks.values()) {
    sendEvent('content_block_stop', { type: 'content_block_stop', index: blkIdx });
  }

  const finalCompletion = completionTokens || estimateTokens(generatedText);
  sendEvent('message_delta', {
    type: 'message_delta',
    delta: { stop_reason: stopReason, stop_sequence: null },
    usage: { output_tokens: finalCompletion },
  });
  sendEvent('message_stop', { type: 'message_stop' });
  res.end();
  return { promptTokens, completionTokens: finalCompletion };
}

// =============================================================================
// 2. OpenAI Responses API (/v1/responses for Codex CLI) <--> Chat Completions
// =============================================================================

export function responsesToChatRequest(body) {
  const messages = [];
  if (body.instructions) {
    messages.push({ role: 'system', content: String(body.instructions) });
  }

  if (typeof body.input === 'string') {
    messages.push({ role: 'user', content: body.input });
  } else if (Array.isArray(body.input)) {
    for (const item of body.input) {
      if (typeof item === 'string') {
        messages.push({ role: 'user', content: item });
      } else if (item?.type === 'function_call_output') {
        messages.push({
          role: 'tool',
          tool_call_id: item.call_id || 'call',
          content: typeof item.output === 'string' ? item.output : JSON.stringify(item.output ?? ''),
        });
      } else if (item?.type === 'function_call') {
        messages.push({
          role: 'assistant',
          content: null,
          tool_calls: [{
            id: item.call_id || item.id || makeId('call'),
            type: 'function',
            function: {
              name: item.name,
              arguments: typeof item.arguments === 'string' ? item.arguments : JSON.stringify(item.arguments || {}),
            },
          }],
        });
      } else if (item?.role) {
        messages.push({
          role: item.role === 'developer' ? 'system' : item.role,
          content: extractTextContent(item.content),
        });
      }
    }
  }

  const out = {
    model: body.model || 'codex-code',
    messages: messages.length ? messages : [{ role: 'user', content: '' }],
    stream: Boolean(body.stream),
  };
  if (body.max_output_tokens !== undefined) out.max_tokens = body.max_output_tokens;
  if (body.temperature !== undefined) out.temperature = body.temperature;
  if (body.top_p !== undefined) out.top_p = body.top_p;
  if (Array.isArray(body.tools) && body.tools.length > 0) {
    out.tools = body.tools
      .filter((t) => t?.type === 'function' && (t.name || t.function?.name))
      .map((t) => ({
        type: 'function',
        function: {
          name: t.name || t.function.name,
          description: t.description || t.function?.description || '',
          parameters: t.parameters || t.function?.parameters || { type: 'object', properties: {} },
        },
      }));
  }
  return out;
}

export function chatToResponsesObject(chatData, requestedModel) {
  const choice = chatData.choices?.[0] || {};
  const msg = choice.message || {};
  const output = [];
  const text = msg.content || '';
  if (text || !Array.isArray(msg.tool_calls) || msg.tool_calls.length === 0) {
    output.push({
      id: makeId('msg'),
      type: 'message',
      role: 'assistant',
      status: 'completed',
      content: [{ type: 'output_text', text, annotations: [] }],
    });
  }
  if (Array.isArray(msg.tool_calls)) {
    for (const tc of msg.tool_calls) {
      output.push({
        id: makeId('fc'),
        type: 'function_call',
        call_id: tc.id || makeId('call'),
        name: tc.function?.name || 'tool',
        arguments: tc.function?.arguments || '{}',
        status: 'completed',
      });
    }
  }
  const inputTokens = chatData.usage?.prompt_tokens ?? 0;
  const outputTokens = chatData.usage?.completion_tokens ?? 0;
  return {
    id: makeId('resp'),
    object: 'response',
    created_at: Math.floor(Date.now() / 1000),
    status: 'completed',
    model: requestedModel || chatData.model,
    output,
    output_text: text,
    usage: {
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      total_tokens: inputTokens + outputTokens,
    },
  };
}

export function emitResponsesSseFromObject(respObj, res) {
  const send = (type, data) => {
    res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  };
  send('response.created', { response: { ...respObj, status: 'in_progress', output: [] } });
  for (let i = 0; i < respObj.output.length; i += 1) {
    const item = respObj.output[i];
    send('response.output_item.added', { output_index: i, item });
    if (item.type === 'message') {
      const part = item.content[0];
      send('response.content_part.added', { item_id: item.id, output_index: i, content_index: 0, part: { type: 'output_text', text: '', annotations: [] } });
      if (part.text) {
        send('response.output_text.delta', { item_id: item.id, output_index: i, content_index: 0, delta: part.text });
      }
      send('response.output_text.done', { item_id: item.id, output_index: i, content_index: 0, text: part.text });
      send('response.content_part.done', { item_id: item.id, output_index: i, content_index: 0, part });
    } else if (item.type === 'function_call') {
      send('response.function_call_arguments.delta', { item_id: item.id, output_index: i, delta: item.arguments });
      send('response.function_call_arguments.done', { item_id: item.id, output_index: i, arguments: item.arguments });
    }
    send('response.output_item.done', { output_index: i, item });
  }
  send('response.completed', { response: respObj });
  res.end();
}
