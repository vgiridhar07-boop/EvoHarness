import { randomUUID } from 'node:crypto';
import { formatProviderHttpError, resolveChatEndpoint } from './provider-catalog.js';
import { LLM_PROVIDERS } from './secrets-vault.js';
import { redactSecrets } from './security.js';

export const DEFAULT_ADAPTER_CAPABILITIES = Object.freeze({
  streaming: true,
  tools: true,
  vision: false,
  audioInput: false,
  jsonMode: true,
});

export class LLMRouterError extends Error {
  constructor(message, { code = 'LLM_ERROR', status = null, providerId = null, recoverable = true, cause = null } = {}) {
    super(redactSecrets(String(message || 'LLM request failed')));
    this.name = 'LLMRouterError';
    this.code = code;
    this.status = status;
    this.providerId = providerId;
    this.recoverable = recoverable;
    if (cause) this.cause = cause;
  }
}

export function getProviderCapabilities(providerId, override = {}) {
  const base = (() => {
    switch (providerId) {
      case 'google_gemini':
        return { streaming: true, tools: true, vision: true, audioInput: true, jsonMode: true };
      case 'anthropic':
        return { streaming: true, tools: true, vision: true, audioInput: false, jsonMode: false };
      case 'xai':
        return { streaming: true, tools: true, vision: true, audioInput: false, jsonMode: true };
      case 'groq':
        return { streaming: true, tools: true, vision: false, audioInput: false, jsonMode: true };
      case 'openai':
        return { streaming: true, tools: true, vision: true, audioInput: false, jsonMode: true };
      case 'custom_openai':
      case 'ollama':
      case 'lmstudio':
      case 'vllm':
        return { streaming: true, tools: true, vision: false, audioInput: false, jsonMode: true };
      default:
        return { ...DEFAULT_ADAPTER_CAPABILITIES };
    }
  })();
  return { ...base, ...override };
}

/**
 * Normalizes canonical messages into { systemPrompt, messages } where every message has
 * a canonical role: 'user' | 'assistant' | 'tool'.
 */
export function normalizeMessages(rawMessages = [], extraSystemPrompt = '') {
  const systemParts = [];
  if (extraSystemPrompt && String(extraSystemPrompt).trim()) {
    systemParts.push(String(extraSystemPrompt).trim());
  }
  const normalized = [];

  for (const msg of Array.isArray(rawMessages) ? rawMessages : []) {
    if (!msg) continue;
    const role = String(msg.role || 'user').toLowerCase();
    const content = typeof msg.content === 'string' ? msg.content : msg.content == null ? '' : JSON.stringify(msg.content);

    if (role === 'system') {
      if (content.trim()) systemParts.push(content.trim());
      continue;
    }

    if (role === 'model') {
      normalized.push({
        role: 'assistant',
        content,
        ...(Array.isArray(msg.toolCalls) && msg.toolCalls.length > 0 ? { toolCalls: msg.toolCalls } : {}),
      });
      continue;
    }

    if (role === 'tool') {
      normalized.push({
        role: 'tool',
        name: msg.name || 'tool',
        toolCallId: msg.toolCallId || msg.tool_call_id || `call_${randomUUID().slice(0, 8)}`,
        content,
      });
      continue;
    }

    if (role === 'assistant') {
      normalized.push({
        role: 'assistant',
        content,
        ...(Array.isArray(msg.toolCalls) && msg.toolCalls.length > 0 ? { toolCalls: msg.toolCalls } : {}),
      });
      continue;
    }

    normalized.push({
      role: 'user',
      content,
    });
  }

  return {
    systemPrompt: systemParts.join('\n\n'),
    messages: normalized,
  };
}

/**
 * Normalizes canonical tool definitions into { name, description, parameters }.
 */
export function normalizeTools(tools = []) {
  if (!Array.isArray(tools)) return [];
  const out = [];
  for (const t of tools) {
    if (!t) continue;
    if (t.type === 'function' && t.function?.name) {
      out.push({
        name: String(t.function.name),
        description: String(t.function.description || ''),
        parameters: t.function.parameters || { type: 'object', properties: {} },
      });
      continue;
    }
    const name = t.name || t.toolName;
    if (!name) continue;
    out.push({
      name: String(name),
      description: String(t.description || ''),
      parameters: t.parameters || t.inputSchema || t.input_schema || { type: 'object', properties: {} },
    });
  }
  return out;
}

/**
 * Builds system prompt addendum for models/adapters with capabilities.tools === false.
 */
function buildJsonToolFallbackPrompt(tools) {
  const specs = tools.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: t.parameters,
  }));
  return [
    '## Tool Invocation (Structured JSON Fallback)',
    'Native tool calling is disabled for this model. If you need to invoke a tool, respond ONLY with valid JSON:',
    '{"tool_calls":[{"name":"<tool_name>","arguments":{...}}]}',
    'Otherwise reply normally in plain text.',
    `Available tools:\n${JSON.stringify(specs)}`,
  ].join('\n');
}

/**
 * Extracts structured JSON tool calls emitted by a model without native tool calling.
 */
export function parseFallbackToolCalls(text) {
  const raw = String(text || '').trim();
  if (!raw) return { text: '', toolCalls: [] };

  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : raw;
  if (!candidate.startsWith('{') && !candidate.startsWith('[')) {
    return { text: raw, toolCalls: [] };
  }

  try {
    const parsed = JSON.parse(candidate);
    const list = Array.isArray(parsed?.tool_calls)
      ? parsed.tool_calls
      : parsed?.tool_call
        ? [parsed.tool_call]
        : parsed?.name && parsed?.arguments !== undefined
          ? [parsed]
          : [];
    if (list.length === 0) return { text: raw, toolCalls: [] };
    const toolCalls = list
      .filter((tc) => tc && typeof tc.name === 'string')
      .map((tc) => ({
        id: tc.id || `call_${randomUUID().slice(0, 8)}`,
        name: tc.name,
        arguments: tc.arguments && typeof tc.arguments === 'object' ? tc.arguments : safeJsonParse(tc.arguments, {}),
      }));
    if (toolCalls.length === 0) return { text: raw, toolCalls: [] };
    return { text: '', toolCalls };
  } catch {
    return { text: raw, toolCalls: [] };
  }
}

function safeJsonParse(str, fallback = {}) {
  if (str && typeof str === 'object') return str;
  try {
    return JSON.parse(String(str || '{}'));
  } catch {
    return fallback;
  }
}

function sanitizeGeminiSchema(schema) {
  if (!schema || typeof schema !== 'object') return { type: 'OBJECT', properties: {} };
  const mapType = (t) => {
    const upper = String(t || 'object').toUpperCase();
    return ['STRING', 'NUMBER', 'INTEGER', 'BOOLEAN', 'ARRAY', 'OBJECT'].includes(upper) ? upper : 'STRING';
  };
  const out = { ...schema };
  if (typeof out.type === 'string') out.type = mapType(out.type);
  if (out.properties && typeof out.properties === 'object') {
    const props = {};
    for (const [k, v] of Object.entries(out.properties)) {
      props[k] = sanitizeGeminiSchema(v);
    }
    out.properties = props;
  }
  if (out.items && typeof out.items === 'object') {
    out.items = sanitizeGeminiSchema(out.items);
  }
  delete out.additionalProperties;
  delete out.$schema;
  if (Array.isArray(out.required) && out.required.length === 0) {
    delete out.required;
  }
  return out;
}

function normalizeFetchError(err, providerId, providerName) {
  if (err instanceof LLMRouterError) return err;
  if (err?.name === 'AbortError') {
    return new LLMRouterError(`${providerName} request aborted.`, {
      code: 'ABORTED',
      providerId,
      recoverable: true,
      cause: err,
    });
  }
  return new LLMRouterError(err?.message || `${providerName} network error`, {
    code: 'NETWORK_ERROR',
    providerId,
    recoverable: true,
    cause: err,
  });
}

async function readHttpError(res, providerId, providerName) {
  let detail = '';
  try {
    const text = await res.text();
    try {
      const json = JSON.parse(text);
      detail = json?.error?.message || json?.message || text.slice(0, 180);
    } catch {
      detail = text.slice(0, 180);
    }
  } catch {
    detail = '';
  }
  const code =
    res.status === 401 || res.status === 403
      ? 'AUTH_ERROR'
      : res.status === 429
        ? 'RATE_LIMITED'
        : res.status === 404
          ? 'NOT_FOUND'
          : res.status >= 500
            ? 'UPSTREAM_ERROR'
            : 'HTTP_ERROR';
  return new LLMRouterError(formatProviderHttpError(providerName, res.status, detail), {
    code,
    status: res.status,
    providerId,
    recoverable: res.status === 429 || res.status >= 500,
  });
}

async function* readSseDataLines(body, signal) {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf8');
  let buffer = '';
  try {
    while (true) {
      if (signal?.aborted) break;
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload) continue;
        if (payload === '[DONE]') return;
        yield payload;
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }
}

/**
 * Validates ONLY the active provider's key (scoped validation).
 * Keyless open-source/custom endpoints are allowed without an API key.
 */
function assertProviderKey(config) {
  const isKeylessAllowed =
    config.allowKeyless === true ||
    config.providerId === 'custom_openai' ||
    config.providerId === 'ollama' ||
    config.providerId === 'lmstudio' ||
    config.providerId === 'vllm';
  if (!config.apiKey && !isKeylessAllowed) {
    throw new LLMRouterError(
      `Missing API key for ${config.name || config.providerId}. Configure it in API & LLM Keys or environment.`,
      {
        code: 'MISSING_LLM_KEY',
        providerId: config.providerId,
        recoverable: true,
      }
    );
  }
}

// ---------------------------------------------------------------------------
// Adapter 1: Google Gemini (BYOK — first-class, never mandatory)
// ---------------------------------------------------------------------------

function buildGeminiBody(request, capabilities) {
  const { systemPrompt, messages } = normalizeMessages(request.messages, request.systemPrompt);
  const tools = normalizeTools(request.tools);
  const useFallbackTools = tools.length > 0 && capabilities.tools === false;
  const fullSystem = useFallbackTools
    ? [systemPrompt, buildJsonToolFallbackPrompt(tools)].filter(Boolean).join('\n\n')
    : systemPrompt;

  const contents = [];
  for (const m of messages) {
    if (m.role === 'assistant') {
      const parts = [];
      if (m.content) parts.push({ text: m.content });
      for (const tc of m.toolCalls || []) {
        const part = {
          functionCall: {
            name: tc.name,
            args: tc.arguments && typeof tc.arguments === 'object' ? tc.arguments : safeJsonParse(tc.arguments, {}),
          },
        };
        if (tc.thoughtSignature) {
          part.thoughtSignature = tc.thoughtSignature;
        }
        parts.push(part);
      }
      if (parts.length > 0) contents.push({ role: 'model', parts });
    } else if (m.role === 'tool') {
      const responsePart = {
        functionResponse: {
          name: m.name || 'tool',
          response: { result: safeJsonParse(m.content, { output: m.content }) },
        },
      };
      const prev = contents[contents.length - 1];
      if (prev && prev.role === 'user' && Array.isArray(prev.parts) && prev.parts.every((p) => p.functionResponse)) {
        prev.parts.push(responsePart);
      } else {
        contents.push({ role: 'user', parts: [responsePart] });
      }
    } else {
      contents.push({ role: 'user', parts: [{ text: m.content }] });
    }
  }

  const body = { contents };
  if (fullSystem) {
    body.systemInstruction = { parts: [{ text: fullSystem }] };
  }

  const generationConfig = {};
  if (typeof request.temperature === 'number') generationConfig.temperature = request.temperature;
  if (request.maxTokens) generationConfig.maxOutputTokens = Number(request.maxTokens);
  if (request.jsonMode && capabilities.jsonMode) generationConfig.responseMimeType = 'application/json';
  if (Object.keys(generationConfig).length > 0) body.generationConfig = generationConfig;

  if (tools.length > 0 && capabilities.tools) {
    body.tools = [
      {
        functionDeclarations: tools.map((t) => ({
          name: t.name,
          description: t.description,
          parameters: sanitizeGeminiSchema(t.parameters),
        })),
      },
    ];
  }

  return { body, useFallbackTools };
}

export const GEMINI_FALLBACK_MODELS = Object.freeze([
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash',
]);

const GEMINI_RETRYABLE_STATUSES = new Set([404, 429, 500, 502, 503, 504]);
const GEMINI_ATTEMPT_TIMEOUT_MS = 15_000;

function getGeminiModelCandidates(requestedModel) {
  return Array.from(new Set([requestedModel, ...GEMINI_FALLBACK_MODELS].map((m) => String(m || '').trim()).filter(Boolean)));
}

function createGeminiAdapter(config) {
  const fetchImpl = config.fetchImpl || globalThis.fetch;
  const capabilities = getProviderCapabilities('google_gemini', config.capabilities);
  const baseUrl = String(config.baseUrl || LLM_PROVIDERS.google_gemini.defaultBaseUrl).replace(/\/+$/, '');
  const model = config.model || LLM_PROVIDERS.google_gemini.defaultModel;
  const name = config.name || 'Google Gemini';

  async function postWithFallback(actionPath, body, signal) {
    const candidates = getGeminiModelCandidates(body._requestedModel || model);
    const payload = { ...body };
    delete payload._requestedModel;
    let lastErr = null;
    for (let i = 0; i < candidates.length; i += 1) {
      const candidate = candidates[i];
      const sep = actionPath.includes('?') ? '&' : '?';
      const endpoint = `${baseUrl}/models/${encodeURIComponent(candidate)}:${actionPath}${sep}key=${encodeURIComponent(config.apiKey)}`;
      const attemptCtrl = new AbortController();
      const timer = setTimeout(() => attemptCtrl.abort(new DOMException('TimeoutError', 'TimeoutError')), GEMINI_ATTEMPT_TIMEOUT_MS);
      const combinedSignal = signal
        ? (typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, attemptCtrl.signal]) : signal)
        : attemptCtrl.signal;
      let res;
      try {
        res = await fetchImpl(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(config.headers || {}) },
          body: JSON.stringify(payload),
          signal: combinedSignal,
        });
      } catch (err) {
        clearTimeout(timer);
        if (signal?.aborted) {
          throw normalizeFetchError(err, 'google_gemini', name);
        }
        lastErr = normalizeFetchError(err, 'google_gemini', name);
        if (i < candidates.length - 1) {
          continue;
        }
        throw lastErr;
      }
      clearTimeout(timer);
      if (res.ok) return { res, model: candidate };
      const err = await readHttpError(res, 'google_gemini', name);
      lastErr = err;
      if (GEMINI_RETRYABLE_STATUSES.has(res.status) && i < candidates.length - 1) {
        continue;
      }
      throw err;
    }
    throw lastErr;
  }

  return {
    providerId: 'google_gemini',
    adapter: 'gemini',
    name,
    model,
    baseUrl,
    capabilities,

    async generate(request, { signal } = {}) {
      assertProviderKey(config);
      const { body, useFallbackTools } = buildGeminiBody(request, capabilities);
      const { res } = await postWithFallback('generateContent', { ...body, _requestedModel: request.model || model }, signal);

      const raw = await res.json();
      const candidate = raw?.candidates?.[0];
      const parts = candidate?.content?.parts || [];
      let text = '';
      const toolCalls = [];
      for (const p of parts) {
        if (typeof p.text === 'string') text += p.text;
        if (p.functionCall?.name) {
          toolCalls.push({
            id: `call_${randomUUID().slice(0, 8)}`,
            name: p.functionCall.name,
            arguments: p.functionCall.args || {},
            ...(p.thoughtSignature ? { thoughtSignature: p.thoughtSignature } : {}),
          });
        }
      }

      if (useFallbackTools && toolCalls.length === 0) {
        const fb = parseFallbackToolCalls(text);
        if (fb.toolCalls.length > 0) {
          return {
            text: fb.text,
            toolCalls: fb.toolCalls,
            usage: {
              promptTokens: Number(raw?.usageMetadata?.promptTokenCount) || 0,
              completionTokens: Number(raw?.usageMetadata?.candidatesTokenCount) || 0,
            },
            finishReason: 'tool_calls',
            raw,
          };
        }
      }

      return {
        text,
        toolCalls,
        usage: {
          promptTokens: Number(raw?.usageMetadata?.promptTokenCount) || 0,
          completionTokens: Number(raw?.usageMetadata?.candidatesTokenCount) || 0,
        },
        finishReason: toolCalls.length > 0 ? 'tool_calls' : (candidate?.finishReason || 'stop').toLowerCase(),
        raw,
      };
    },

    async *stream(request, { signal } = {}) {
      assertProviderKey(config);
      const { body, useFallbackTools } = buildGeminiBody(request, capabilities);
      let res;
      try {
        ({ res } = await postWithFallback('streamGenerateContent?alt=sse', { ...body, _requestedModel: request.model || model }, signal));
      } catch (norm) {
        yield {
          type: 'error',
          code: norm.code,
          message: norm.message,
          ...(norm.status ? { status: norm.status } : {}),
          providerId: 'google_gemini',
        };
        return;
      }

      let fullText = '';
      const toolCalls = [];
      const ctype = res.headers?.get?.('content-type') || '';

      try {
        if (ctype.includes('text/event-stream') && res.body) {
          for await (const rawLine of readSseDataLines(res.body, signal)) {
            let chunk;
            try {
              chunk = JSON.parse(rawLine);
            } catch {
              continue;
            }
            const parts = chunk?.candidates?.[0]?.content?.parts || [];
            for (const p of parts) {
              if (typeof p.text === 'string' && p.text) {
                fullText += p.text;
                yield { type: 'text_delta', text: p.text };
              }
              if (p.functionCall?.name) {
                const tc = {
                  id: `call_${randomUUID().slice(0, 8)}`,
                  name: p.functionCall.name,
                  arguments: p.functionCall.args || {},
                  ...(p.thoughtSignature ? { thoughtSignature: p.thoughtSignature } : {}),
                };
                toolCalls.push(tc);
                yield { type: 'tool_call_delta', toolCall: tc };
              }
            }
          }
        } else {
          const data = await res.json();
          const parts = data?.candidates?.[0]?.content?.parts || [];
          for (const p of parts) {
            if (typeof p.text === 'string' && p.text) {
              fullText += p.text;
              yield { type: 'text_delta', text: p.text };
            }
            if (p.functionCall?.name) {
              const tc = {
                id: `call_${randomUUID().slice(0, 8)}`,
                name: p.functionCall.name,
                arguments: p.functionCall.args || {},
                ...(p.thoughtSignature ? { thoughtSignature: p.thoughtSignature } : {}),
              };
              toolCalls.push(tc);
              yield { type: 'tool_call_delta', toolCall: tc };
            }
          }
        }
      } catch (err) {
        const norm = normalizeFetchError(err, 'google_gemini', name);
        yield { type: 'error', code: norm.code, message: norm.message, providerId: 'google_gemini' };
        return;
      }

      if (useFallbackTools && toolCalls.length === 0) {
        const fb = parseFallbackToolCalls(fullText);
        if (fb.toolCalls.length > 0) {
          for (const tc of fb.toolCalls) yield { type: 'tool_call_delta', toolCall: tc };
          yield { type: 'done', text: fb.text, toolCalls: fb.toolCalls, finishReason: 'tool_calls' };
          return;
        }
      }

      yield {
        type: 'done',
        text: fullText,
        toolCalls,
        finishReason: signal?.aborted ? 'aborted' : toolCalls.length > 0 ? 'tool_calls' : 'stop',
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Adapter 2: Anthropic (Claude) — native /v1/messages with alternating turns
// ---------------------------------------------------------------------------

function buildAnthropicBody(request, capabilities, defaultModel) {
  const { systemPrompt, messages } = normalizeMessages(request.messages, request.systemPrompt);
  const tools = normalizeTools(request.tools);
  const useFallbackTools = tools.length > 0 && capabilities.tools === false;
  const fullSystem = useFallbackTools
    ? [systemPrompt, buildJsonToolFallbackPrompt(tools)].filter(Boolean).join('\n\n')
    : systemPrompt;

  // Convert canonical roles to Anthropic blocks and merge consecutive same-role messages
  const rawAnthropic = [];
  for (const m of messages) {
    if (m.role === 'assistant') {
      const blocks = [];
      if (m.content) blocks.push({ type: 'text', text: m.content });
      for (const tc of m.toolCalls || []) {
        blocks.push({
          type: 'tool_use',
          id: tc.id || `toolu_${randomUUID().slice(0, 8)}`,
          name: tc.name,
          input: tc.arguments && typeof tc.arguments === 'object' ? tc.arguments : safeJsonParse(tc.arguments, {}),
        });
      }
      if (blocks.length > 0) rawAnthropic.push({ role: 'assistant', content: blocks });
    } else if (m.role === 'tool') {
      rawAnthropic.push({
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: m.toolCallId,
            content: m.content,
          },
        ],
      });
    } else {
      rawAnthropic.push({
        role: 'user',
        content: [{ type: 'text', text: m.content }],
      });
    }
  }

  // Merge consecutive same-role messages to satisfy Anthropic's strict alternating-turn constraint
  const merged = [];
  for (const msg of rawAnthropic) {
    const prev = merged[merged.length - 1];
    if (prev && prev.role === msg.role) {
      prev.content.push(...msg.content);
    } else {
      merged.push({ role: msg.role, content: [...msg.content] });
    }
  }

  // Anthropic requires the first message to be 'user'
  if (merged.length > 0 && merged[0].role !== 'user') {
    merged.unshift({ role: 'user', content: [{ type: 'text', text: 'Continue.' }] });
  }

  const body = {
    model: request.model || defaultModel,
    max_tokens: Number(request.maxTokens) || 2048,
    messages: merged,
  };
  if (fullSystem) body.system = fullSystem;
  if (typeof request.temperature === 'number') body.temperature = request.temperature;

  if (tools.length > 0 && capabilities.tools) {
    body.tools = tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.parameters || { type: 'object', properties: {} },
    }));
  }

  return { body, useFallbackTools };
}

function createAnthropicAdapter(config) {
  const fetchImpl = config.fetchImpl || globalThis.fetch;
  const capabilities = getProviderCapabilities('anthropic', config.capabilities);
  const baseUrl = String(config.baseUrl || LLM_PROVIDERS.anthropic.defaultBaseUrl).replace(/\/+$/, '');
  const endpoint = resolveChatEndpoint('anthropic', baseUrl);
  const model = config.model || LLM_PROVIDERS.anthropic.defaultModel;
  const name = config.name || 'Anthropic (Claude)';

  const makeHeaders = () => ({
    'Content-Type': 'application/json',
    'x-api-key': config.apiKey,
    'anthropic-version': '2023-06-01',
    ...(config.headers || {}),
  });

  return {
    providerId: 'anthropic',
    adapter: 'anthropic',
    name,
    model,
    baseUrl,
    capabilities,

    async generate(request, { signal } = {}) {
      assertProviderKey(config);
      const { body, useFallbackTools } = buildAnthropicBody(request, capabilities, model);
      let res;
      try {
        res = await fetchImpl(endpoint, {
          method: 'POST',
          headers: makeHeaders(),
          body: JSON.stringify(body),
          signal,
        });
      } catch (err) {
        throw normalizeFetchError(err, 'anthropic', name);
      }
      if (!res.ok) throw await readHttpError(res, 'anthropic', name);

      const raw = await res.json();
      let text = '';
      const toolCalls = [];
      for (const block of Array.isArray(raw?.content) ? raw.content : []) {
        if (block.type === 'text' && typeof block.text === 'string') {
          text += block.text;
        } else if (block.type === 'tool_use' && block.name) {
          toolCalls.push({
            id: block.id || `toolu_${randomUUID().slice(0, 8)}`,
            name: block.name,
            arguments: block.input || {},
          });
        }
      }

      if (useFallbackTools && toolCalls.length === 0) {
        const fb = parseFallbackToolCalls(text);
        if (fb.toolCalls.length > 0) {
          return {
            text: fb.text,
            toolCalls: fb.toolCalls,
            usage: {
              promptTokens: Number(raw?.usage?.input_tokens) || 0,
              completionTokens: Number(raw?.usage?.output_tokens) || 0,
            },
            finishReason: 'tool_calls',
            raw,
          };
        }
      }

      return {
        text,
        toolCalls,
        usage: {
          promptTokens: Number(raw?.usage?.input_tokens) || 0,
          completionTokens: Number(raw?.usage?.output_tokens) || 0,
        },
        finishReason: raw?.stop_reason === 'tool_use' ? 'tool_calls' : (raw?.stop_reason || 'stop'),
        raw,
      };
    },

    async *stream(request, { signal } = {}) {
      assertProviderKey(config);
      const { body, useFallbackTools } = buildAnthropicBody(request, capabilities, model);
      body.stream = true;

      let res;
      try {
        res = await fetchImpl(endpoint, {
          method: 'POST',
          headers: makeHeaders(),
          body: JSON.stringify(body),
          signal,
        });
      } catch (err) {
        const norm = normalizeFetchError(err, 'anthropic', name);
        yield { type: 'error', code: norm.code, message: norm.message, providerId: 'anthropic' };
        return;
      }
      if (!res.ok) {
        const norm = await readHttpError(res, 'anthropic', name);
        yield { type: 'error', code: norm.code, message: norm.message, status: norm.status, providerId: 'anthropic' };
        return;
      }

      let fullText = '';
      const toolCalls = [];
      const activeToolBlocks = new Map();
      const ctype = res.headers?.get?.('content-type') || '';

      try {
        if (ctype.includes('text/event-stream') && res.body) {
          for await (const rawLine of readSseDataLines(res.body, signal)) {
            let evt;
            try {
              evt = JSON.parse(rawLine);
            } catch {
              continue;
            }
            if (evt.type === 'content_block_start' && evt.content_block?.type === 'tool_use') {
              activeToolBlocks.set(evt.index, {
                id: evt.content_block.id || `toolu_${randomUUID().slice(0, 8)}`,
                name: evt.content_block.name,
                inputJson: '',
              });
            } else if (evt.type === 'content_block_delta') {
              if (evt.delta?.type === 'text_delta' && evt.delta.text) {
                fullText += evt.delta.text;
                yield { type: 'text_delta', text: evt.delta.text };
              } else if (evt.delta?.type === 'input_json_delta' && activeToolBlocks.has(evt.index)) {
                activeToolBlocks.get(evt.index).inputJson += evt.delta.partial_json || '';
              }
            } else if (evt.type === 'content_block_stop' && activeToolBlocks.has(evt.index)) {
              const b = activeToolBlocks.get(evt.index);
              activeToolBlocks.delete(evt.index);
              const tc = { id: b.id, name: b.name, arguments: safeJsonParse(b.inputJson, {}) };
              toolCalls.push(tc);
              yield { type: 'tool_call_delta', toolCall: tc };
            }
          }
        } else {
          const data = await res.json();
          for (const block of Array.isArray(data?.content) ? data.content : []) {
            if (block.type === 'text' && block.text) {
              fullText += block.text;
              yield { type: 'text_delta', text: block.text };
            } else if (block.type === 'tool_use' && block.name) {
              const tc = { id: block.id || `toolu_${randomUUID().slice(0, 8)}`, name: block.name, arguments: block.input || {} };
              toolCalls.push(tc);
              yield { type: 'tool_call_delta', toolCall: tc };
            }
          }
        }
      } catch (err) {
        const norm = normalizeFetchError(err, 'anthropic', name);
        yield { type: 'error', code: norm.code, message: norm.message, providerId: 'anthropic' };
        return;
      }

      if (useFallbackTools && toolCalls.length === 0) {
        const fb = parseFallbackToolCalls(fullText);
        if (fb.toolCalls.length > 0) {
          for (const tc of fb.toolCalls) yield { type: 'tool_call_delta', toolCall: tc };
          yield { type: 'done', text: fb.text, toolCalls: fb.toolCalls, finishReason: 'tool_calls' };
          return;
        }
      }

      yield {
        type: 'done',
        text: fullText,
        toolCalls,
        finishReason: signal?.aborted ? 'aborted' : toolCalls.length > 0 ? 'tool_calls' : 'stop',
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Adapters 3, 4 & 5: xAI (Grok), Groq, and Open-Source / Custom OpenAI-Compat
// ---------------------------------------------------------------------------

function buildOpenAIBody(request, capabilities, defaultModel) {
  const { systemPrompt, messages } = normalizeMessages(request.messages, request.systemPrompt);
  const tools = normalizeTools(request.tools);
  const useFallbackTools = tools.length > 0 && capabilities.tools === false;
  const fullSystem = useFallbackTools
    ? [systemPrompt, buildJsonToolFallbackPrompt(tools)].filter(Boolean).join('\n\n')
    : systemPrompt;

  const wireMessages = [];
  if (fullSystem) wireMessages.push({ role: 'system', content: fullSystem });

  for (const m of messages) {
    if (m.role === 'assistant') {
      const entry = { role: 'assistant', content: m.content || (m.toolCalls?.length ? null : '') };
      if (Array.isArray(m.toolCalls) && m.toolCalls.length > 0) {
        entry.tool_calls = m.toolCalls.map((tc) => ({
          id: tc.id || `call_${randomUUID().slice(0, 8)}`,
          type: 'function',
          function: {
            name: tc.name,
            arguments: typeof tc.arguments === 'string' ? tc.arguments : JSON.stringify(tc.arguments || {}),
          },
        }));
      }
      wireMessages.push(entry);
    } else if (m.role === 'tool') {
      wireMessages.push({
        role: 'tool',
        tool_call_id: m.toolCallId,
        content: m.content,
      });
    } else {
      wireMessages.push({ role: 'user', content: m.content });
    }
  }

  const body = {
    model: request.model || defaultModel,
    messages: wireMessages,
  };
  if (typeof request.temperature === 'number') body.temperature = request.temperature;
  if (request.maxTokens) body.max_tokens = Number(request.maxTokens);
  if (request.jsonMode && capabilities.jsonMode) body.response_format = { type: 'json_object' };
  if (tools.length > 0 && capabilities.tools) {
    body.tools = tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters || { type: 'object', properties: {} },
      },
    }));
  }

  return { body, useFallbackTools };
}

function createOpenAICompatibleAdapter(config) {
  const fetchImpl = config.fetchImpl || globalThis.fetch;
  const providerId = config.providerId || 'custom_openai';
  const preset = LLM_PROVIDERS[providerId] || {};
  const capabilities = getProviderCapabilities(providerId, config.capabilities);
  const rawBase = String(config.baseUrl || preset.defaultBaseUrl || '').trim().replace(/\/+$/, '');
  const endpoint = resolveChatEndpoint('openai-compatible', rawBase);
  const model = config.model || preset.defaultModel || '';
  const name = config.name || preset.name || providerId;

  const makeHeaders = () => {
    const headers = { 'Content-Type': 'application/json', ...(config.headers || {}) };
    if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
    return headers;
  };

  return {
    providerId,
    adapter: 'openai-compatible',
    name,
    model,
    baseUrl: rawBase,
    capabilities,

    async generate(request, { signal } = {}) {
      assertProviderKey({ ...config, providerId, name });
      if (!endpoint) {
        throw new LLMRouterError(`Missing baseUrl for ${name}.`, {
          code: 'MISSING_BASE_URL',
          providerId,
          recoverable: true,
        });
      }
      const { body, useFallbackTools } = buildOpenAIBody(request, capabilities, model);
      let res;
      try {
        res = await fetchImpl(endpoint, {
          method: 'POST',
          headers: makeHeaders(),
          body: JSON.stringify(body),
          signal,
        });
      } catch (err) {
        throw normalizeFetchError(err, providerId, name);
      }
      if (!res.ok) throw await readHttpError(res, providerId, name);

      const raw = await res.json();
      const msg = raw?.choices?.[0]?.message || {};
      const text = typeof msg.content === 'string' ? msg.content : '';
      const toolCalls = (Array.isArray(msg.tool_calls) ? msg.tool_calls : [])
        .filter((tc) => tc?.function?.name)
        .map((tc) => ({
          id: tc.id || `call_${randomUUID().slice(0, 8)}`,
          name: tc.function.name,
          arguments: safeJsonParse(tc.function.arguments, {}),
        }));

      if (useFallbackTools && toolCalls.length === 0) {
        const fb = parseFallbackToolCalls(text);
        if (fb.toolCalls.length > 0) {
          return {
            text: fb.text,
            toolCalls: fb.toolCalls,
            usage: {
              promptTokens: Number(raw?.usage?.prompt_tokens) || 0,
              completionTokens: Number(raw?.usage?.completion_tokens) || 0,
            },
            finishReason: 'tool_calls',
            raw,
          };
        }
      }

      return {
        text,
        toolCalls,
        usage: {
          promptTokens: Number(raw?.usage?.prompt_tokens) || 0,
          completionTokens: Number(raw?.usage?.completion_tokens) || 0,
        },
        finishReason: toolCalls.length > 0 ? 'tool_calls' : (raw?.choices?.[0]?.finish_reason || 'stop'),
        raw,
      };
    },

    async *stream(request, { signal } = {}) {
      assertProviderKey({ ...config, providerId, name });
      if (!endpoint) {
        yield { type: 'error', code: 'MISSING_BASE_URL', message: `Missing baseUrl for ${name}.`, providerId };
        return;
      }
      const { body, useFallbackTools } = buildOpenAIBody(request, capabilities, model);
      body.stream = true;

      let res;
      try {
        res = await fetchImpl(endpoint, {
          method: 'POST',
          headers: makeHeaders(),
          body: JSON.stringify(body),
          signal,
        });
      } catch (err) {
        const norm = normalizeFetchError(err, providerId, name);
        yield { type: 'error', code: norm.code, message: norm.message, providerId };
        return;
      }
      if (!res.ok) {
        const norm = await readHttpError(res, providerId, name);
        yield { type: 'error', code: norm.code, message: norm.message, status: norm.status, providerId };
        return;
      }

      let fullText = '';
      const partialCalls = new Map();
      const ctype = res.headers?.get?.('content-type') || '';

      try {
        if (ctype.includes('text/event-stream') && res.body) {
          for await (const rawLine of readSseDataLines(res.body, signal)) {
            let chunk;
            try {
              chunk = JSON.parse(rawLine);
            } catch {
              continue;
            }
            const delta = chunk?.choices?.[0]?.delta;
            if (!delta) continue;
            if (typeof delta.content === 'string' && delta.content) {
              fullText += delta.content;
              yield { type: 'text_delta', text: delta.content };
            }
            if (Array.isArray(delta.tool_calls)) {
              for (const tc of delta.tool_calls) {
                const idx = tc.index ?? 0;
                const entry = partialCalls.get(idx) || {
                  id: tc.id || `call_${randomUUID().slice(0, 8)}`,
                  name: '',
                  argsJson: '',
                };
                if (tc.id) entry.id = tc.id;
                if (tc.function?.name) entry.name += tc.function.name;
                if (tc.function?.arguments) entry.argsJson += tc.function.arguments;
                partialCalls.set(idx, entry);
              }
            }
          }
        } else {
          const data = await res.json();
          const msg = data?.choices?.[0]?.message || {};
          if (typeof msg.content === 'string' && msg.content) {
            fullText += msg.content;
            yield { type: 'text_delta', text: msg.content };
          }
          for (const [idx, tc] of (msg.tool_calls || []).entries()) {
            if (tc?.function?.name) {
              partialCalls.set(idx, {
                id: tc.id || `call_${randomUUID().slice(0, 8)}`,
                name: tc.function.name,
                argsJson: typeof tc.function.arguments === 'string' ? tc.function.arguments : JSON.stringify(tc.function.arguments || {}),
              });
            }
          }
        }
      } catch (err) {
        const norm = normalizeFetchError(err, providerId, name);
        yield { type: 'error', code: norm.code, message: norm.message, providerId };
        return;
      }

      const toolCalls = Array.from(partialCalls.values())
        .filter((tc) => tc.name)
        .map((tc) => ({
          id: tc.id,
          name: tc.name,
          arguments: safeJsonParse(tc.argsJson, {}),
        }));

      for (const tc of toolCalls) {
        yield { type: 'tool_call_delta', toolCall: tc };
      }

      if (useFallbackTools && toolCalls.length === 0) {
        const fb = parseFallbackToolCalls(fullText);
        if (fb.toolCalls.length > 0) {
          for (const tc of fb.toolCalls) yield { type: 'tool_call_delta', toolCall: tc };
          yield { type: 'done', text: fb.text, toolCalls: fb.toolCalls, finishReason: 'tool_calls' };
          return;
        }
      }

      yield {
        type: 'done',
        text: fullText,
        toolCalls,
        finishReason: signal?.aborted ? 'aborted' : toolCalls.length > 0 ? 'tool_calls' : 'stop',
      };
    },
  };
}

/**
 * Factory creating a canonical LLMProvider adapter for any supported provider ID.
 */
export function createLLMProvider(config = {}) {
  const providerId = config.providerId || 'custom_openai';
  if (providerId === 'google_gemini' || providerId === 'gemini') {
    return createGeminiAdapter({ ...config, providerId: 'google_gemini' });
  }
  if (providerId === 'anthropic' || providerId === 'claude') {
    return createAnthropicAdapter({ ...config, providerId: 'anthropic' });
  }
  if (providerId === 'xai' || providerId === 'grok') {
    return createOpenAICompatibleAdapter({
      ...config,
      providerId: 'xai',
      baseUrl: config.baseUrl || LLM_PROVIDERS.xai.defaultBaseUrl,
      model: config.model || LLM_PROVIDERS.xai.defaultModel,
      name: config.name || 'xAI (Grok)',
    });
  }
  if (providerId === 'groq') {
    return createOpenAICompatibleAdapter({
      ...config,
      providerId: 'groq',
      baseUrl: config.baseUrl || LLM_PROVIDERS.groq.defaultBaseUrl,
      model: config.model || LLM_PROVIDERS.groq.defaultModel,
      name: config.name || 'Groq',
    });
  }
  return createOpenAICompatibleAdapter({
    ...config,
    providerId,
    allowKeyless:
      config.allowKeyless ??
      ['custom_openai', 'ollama', 'lmstudio', 'vllm'].includes(providerId),
  });
}

/**
 * Provider-agnostic router enabling instant hot-switching across Gemini, Claude, Grok,
 * Groq, and Open-Source / Custom OpenAI-compatible backends with zero global key lock-in.
 */
export class LLMRouter {
  constructor(options = {}) {
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
    this.secretsVault = options.secretsVault || null;
    this.modelManager = options.modelManager || null;
    this.adapters = new Map();
    if (options.providers && typeof options.providers === 'object') {
      for (const [id, cfg] of Object.entries(options.providers)) {
        this.registerProvider(id, cfg);
      }
    }
  }

  registerProvider(providerId, config = {}) {
    const adapter =
      config && typeof config.generate === 'function' && typeof config.stream === 'function'
        ? config
        : createLLMProvider({ ...config, providerId, fetchImpl: config.fetchImpl || this.fetchImpl });
    this.adapters.set(providerId, adapter);
    return adapter;
  }

  getAdapter(target = {}) {
    if (typeof target === 'string') {
      const existing = this.adapters.get(target);
      if (existing) return existing;
      return createLLMProvider({ providerId: target, fetchImpl: this.fetchImpl });
    }
    if (target.providerId && this.adapters.has(target.providerId) && !target.baseUrl && !target.apiKey) {
      return this.adapters.get(target.providerId);
    }
    return createLLMProvider({ ...target, fetchImpl: target.fetchImpl || this.fetchImpl });
  }

  async generate(target, request, opts = {}) {
    const adapter = this.getAdapter(target);
    return adapter.generate(request, opts);
  }

  async *stream(target, request, opts = {}) {
    const adapter = this.getAdapter(target);
    yield* adapter.stream(request, opts);
  }
}

export function createLLMRouter(options = {}) {
  return new LLMRouter(options);
}
