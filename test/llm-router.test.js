import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createLLMProvider,
  createLLMRouter,
  LLMRouterError,
  normalizeMessages,
  parseFallbackToolCalls,
} from '../src/llm-router.js';

function sseResponse(lines) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const line of lines) {
        controller.enqueue(encoder.encode(`${line}\n\n`));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

const SAMPLE_TOOLS = [
  {
    name: 'search_vault',
    description: 'Search Obsidian notes',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query'],
    },
  },
];

test('normalizeMessages converts model->assistant, extracts system, and preserves tool calls', () => {
  const out = normalizeMessages(
    [
      { role: 'system', content: 'Rule 1' },
      { role: 'user', content: 'Hi' },
      { role: 'model', content: 'Hello!', toolCalls: [{ id: 'c1', name: 'search_vault', arguments: { query: 'x' } }] },
      { role: 'tool', name: 'search_vault', toolCallId: 'c1', content: '{"hits":1}' },
      { role: 'system', content: 'Rule 2' },
    ],
    'Base rule'
  );
  assert.equal(out.systemPrompt, 'Base rule\n\nRule 1\n\nRule 2');
  assert.equal(out.messages.length, 3);
  assert.equal(out.messages[0].role, 'user');
  assert.equal(out.messages[1].role, 'assistant');
  assert.equal(out.messages[1].toolCalls[0].name, 'search_vault');
  assert.equal(out.messages[2].role, 'tool');
  assert.equal(out.messages[2].toolCallId, 'c1');
});

test('Anthropic adapter extracts system, merges consecutive user/tool turns, and translates tools', async () => {
  let capturedBody = null;
  let capturedHeaders = null;
  const adapter = createLLMProvider({
    providerId: 'anthropic',
    apiKey: 'sk-ant-test-key-123456',
    model: 'claude-sonnet-5-6',
    fetchImpl: async (url, init) => {
      assert.match(url, /api\.anthropic\.com\/v1\/messages$/);
      capturedHeaders = init.headers;
      capturedBody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          content: [
            { type: 'text', text: 'Let me check. ' },
            { type: 'tool_use', id: 'toolu_abc', name: 'search_vault', input: { query: 'phoenix' } },
          ],
          usage: { input_tokens: 20, output_tokens: 15 },
          stop_reason: 'tool_use',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  const res = await adapter.generate({
    systemPrompt: 'System top',
    messages: [
      { role: 'user', content: 'First' },
      { role: 'user', content: 'Second' },
      { role: 'assistant', content: 'Thinking', toolCalls: [{ id: 'toolu_1', name: 'search_vault', arguments: { query: 'old' } }] },
      { role: 'tool', name: 'search_vault', toolCallId: 'toolu_1', content: 'ok' },
      { role: 'user', content: 'Follow up' },
    ],
    tools: SAMPLE_TOOLS,
  });

  assert.equal(capturedHeaders['anthropic-version'], '2023-06-01');
  assert.equal(capturedHeaders['x-api-key'], 'sk-ant-test-key-123456');
  assert.equal(capturedBody.system, 'System top');
  // Strict alternating roles: user (merged First+Second), assistant, user (tool_result + Follow up)
  assert.deepEqual(
    capturedBody.messages.map((m) => m.role),
    ['user', 'assistant', 'user']
  );
  assert.equal(capturedBody.messages[0].content.length, 2);
  assert.equal(capturedBody.messages[1].content[1].type, 'tool_use');
  assert.equal(capturedBody.messages[2].content[0].type, 'tool_result');
  assert.equal(capturedBody.tools[0].input_schema.type, 'object');
  assert.equal(res.text, 'Let me check. ');
  assert.equal(res.toolCalls[0].name, 'search_vault');
  assert.deepEqual(res.toolCalls[0].arguments, { query: 'phoenix' });
  assert.equal(res.finishReason, 'tool_calls');
});

test('Gemini BYOK adapter translates schemas to functionDeclarations and handles tool responses', async () => {
  let capturedBody = null;
  let capturedUrl = '';
  const adapter = createLLMProvider({
    providerId: 'google_gemini',
    apiKey: 'AIzaTestGeminiKey1234567890',
    model: 'gemini-3.5-flash-lite',
    fetchImpl: async (url, init) => {
      capturedUrl = url;
      capturedBody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ functionCall: { name: 'search_vault', args: { query: 'roadmap' } } }],
              },
              finishReason: 'STOP',
            },
          ],
          usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 6 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  const res = await adapter.generate({
    systemPrompt: 'Voice mode',
    messages: [{ role: 'user', content: 'Find roadmap' }],
    tools: SAMPLE_TOOLS,
  });

  assert.match(capturedUrl, /gemini-3\.5-flash-lite:generateContent/);
  assert.equal(capturedBody.systemInstruction.parts[0].text, 'Voice mode');
  assert.equal(capturedBody.tools[0].functionDeclarations[0].parameters.type, 'OBJECT');
  assert.equal(capturedBody.tools[0].functionDeclarations[0].parameters.properties.query.type, 'STRING');
  assert.equal(res.toolCalls[0].name, 'search_vault');
  assert.equal(adapter.capabilities.audioInput, true);
});

test('capabilities.tools === false falls back gracefully to structured JSON tool invocation', async () => {
  let capturedBody = null;
  const adapter = createLLMProvider({
    providerId: 'custom_openai',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'llama3.2',
    capabilities: { tools: false },
    fetchImpl: async (_url, init) => {
      capturedBody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '```json\n{"tool_calls":[{"name":"search_vault","arguments":{"query":"fallback"}}]}\n```',
              },
              finish_reason: 'stop',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  const res = await adapter.generate({
    messages: [{ role: 'user', content: 'Search vault for fallback' }],
    tools: SAMPLE_TOOLS,
  });

  assert.equal(capturedBody.tools, undefined);
  assert.match(capturedBody.messages[0].content, /Structured JSON Fallback/);
  assert.equal(res.toolCalls.length, 1);
  assert.equal(res.toolCalls[0].name, 'search_vault');
  assert.deepEqual(res.toolCalls[0].arguments, { query: 'fallback' });
  assert.equal(res.finishReason, 'tool_calls');

  const plain = parseFallbackToolCalls('Just a normal answer.');
  assert.equal(plain.toolCalls.length, 0);
  assert.equal(plain.text, 'Just a normal answer.');
});

test('Hot-switching Gemini -> Claude -> Grok -> Groq -> Keyless Open-Source/Custom on identical history', async () => {
  const prevGemini = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    const calls = [];
    const mockFetch = async (url, init) => {
      calls.push({ url, auth: init.headers?.Authorization || null, xApiKey: init.headers?.['x-api-key'] || null });
      if (url.includes('generativelanguage.googleapis.com')) {
        return sseResponse([
          'data: {"candidates":[{"content":{"parts":[{"text":"From Gemini"}]}}]}',
        ]);
      }
      if (url.includes('api.anthropic.com')) {
        return sseResponse([
          'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"From Claude"}}',
          'data: {"type":"message_stop"}',
        ]);
      }
      if (url.includes('api.x.ai')) {
        return sseResponse([
          'data: {"choices":[{"delta":{"content":"From Grok"}}]}',
          'data: [DONE]',
        ]);
      }
      if (url.includes('api.groq.com')) {
        return sseResponse([
          'data: {"choices":[{"delta":{"content":"From Groq"}}]}',
          'data: [DONE]',
        ]);
      }
      if (url.includes('127.0.0.1:11434')) {
        return sseResponse([
          'data: {"choices":[{"delta":{"content":"From Local Ollama"}}]}',
          'data: [DONE]',
        ]);
      }
      throw new Error(`Unexpected ${url}`);
    };

    const router = createLLMRouter({ fetchImpl: mockFetch });
    const history = [
      { role: 'system', content: 'Be brief.' },
      { role: 'user', content: 'Hello' },
      { role: 'model', content: 'Hi!' },
      { role: 'user', content: 'Who are you?' },
    ];

    const targets = [
      { providerId: 'google_gemini', apiKey: 'AIzaG', model: 'gemini-3.5-flash-lite', expect: 'From Gemini' },
      { providerId: 'anthropic', apiKey: 'sk-ant-1', model: 'claude-sonnet-5-6', expect: 'From Claude' },
      { providerId: 'xai', apiKey: 'xai-1', model: 'grok-4.7', expect: 'From Grok' },
      { providerId: 'groq', apiKey: 'gsk-1', model: 'qwen3-32b', expect: 'From Groq' },
      {
        providerId: 'custom_openai',
        baseUrl: 'http://127.0.0.1:11434/v1',
        model: 'qwen2.5:7b',
        apiKey: '',
        expect: 'From Local Ollama',
      },
    ];

    for (const t of targets) {
      let text = '';
      let done = false;
      for await (const evt of router.stream(t, { messages: history })) {
        if (evt.type === 'text_delta') text += evt.text;
        if (evt.type === 'done') done = true;
      }
      assert.equal(text, t.expect);
      assert.equal(done, true);
    }

    // Verify keyless local Ollama did NOT send an Authorization header
    const ollamaCall = calls.find((c) => c.url.includes('127.0.0.1:11434'));
    assert.equal(ollamaCall.auth, null);
  } finally {
    if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
  }
});

test('Error normalization, scoped key validation, and AbortSignal cancellation work cleanly', async () => {
  // Missing key on Groq throws MISSING_LLM_KEY (never mentions GEMINI_API_KEY)
  const groqMissing = createLLMProvider({ providerId: 'groq', apiKey: '' });
  await assert.rejects(
    () => groqMissing.generate({ messages: [{ role: 'user', content: 'hi' }] }),
    (err) => {
      assert.ok(err instanceof LLMRouterError);
      assert.equal(err.code, 'MISSING_LLM_KEY');
      assert.equal(err.message.includes('GEMINI'), false);
      return true;
    }
  );

  // HTTP 401 -> AUTH_ERROR, HTTP 429 -> RATE_LIMITED
  const authErrAdapter = createLLMProvider({
    providerId: 'xai',
    apiKey: 'bad-key',
    fetchImpl: async () => new Response(JSON.stringify({ error: { message: 'nope' } }), { status: 401 }),
  });
  await assert.rejects(
    () => authErrAdapter.generate({ messages: [{ role: 'user', content: 'hi' }] }),
    (err) => err.code === 'AUTH_ERROR' && err.status === 401
  );

  const rlAdapter = createLLMProvider({
    providerId: 'groq',
    apiKey: 'gsk-key',
    fetchImpl: async () => new Response(JSON.stringify({ error: { message: 'slow down' } }), { status: 429 }),
  });
  await assert.rejects(
    () => rlAdapter.generate({ messages: [{ role: 'user', content: 'hi' }] }),
    (err) => err.code === 'RATE_LIMITED' && err.recoverable === true
  );

  // AbortSignal propagation
  let sawAbort = false;
  const abortAdapter = createLLMProvider({
    providerId: 'anthropic',
    apiKey: 'sk-ant-ok',
    fetchImpl: async (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          sawAbort = true;
          const e = new Error('aborted');
          e.name = 'AbortError';
          reject(e);
        });
      }),
  });
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 20);
  const events = [];
  for await (const evt of abortAdapter.stream({ messages: [{ role: 'user', content: 'hi' }] }, { signal: ac.signal })) {
    events.push(evt);
  }
  assert.equal(sawAbort, true);
  assert.equal(events[0].type, 'error');
  assert.equal(events[0].code, 'ABORTED');
});

test('Gemini adapter falls back cleanly on HTTP 429 and 404 across generate and stream', async () => {
  const seenUrls = [];
  const adapter = createLLMProvider({
    providerId: 'google_gemini',
    apiKey: 'AIza-test-key',
    model: 'gemini-4-neon',
    fetchImpl: async (url) => {
      seenUrls.push(String(url));
      if (String(url).includes('gemini-4-neon')) {
        return new Response(JSON.stringify({ error: { message: 'Quota exceeded' } }), { status: 429 });
      }
      if (String(url).includes('streamGenerateContent')) {
        return new Response('data: {"candidates":[{"content":{"parts":[{"text":"Stream OK"}]}}]}\n\n', {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        });
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Fallback OK' }] }, finishReason: 'STOP' }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    },
  });

  const gen = await adapter.generate({ messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(gen.text, 'Fallback OK');
  assert.match(seenUrls[0], /gemini-4-neon/);
  assert.match(seenUrls[1], /gemini-3\.5-flash-lite/);

  const streamEvents = [];
  for await (const evt of adapter.stream({ messages: [{ role: 'user', content: 'hi' }] })) {
    streamEvents.push(evt);
  }
  assert.equal(streamEvents.some((e) => e.type === 'text_delta' && e.text === 'Stream OK'), true);
});

test('Gemini adapter falls back cleanly on transient HTTP 503 overload and per-attempt timeouts', async () => {
  const seenUrls = [];
  const adapter = createLLMProvider({
    providerId: 'google_gemini',
    apiKey: 'AIza-test-key',
    model: 'gemini-3.5-flash-lite',
    fetchImpl: async (url) => {
      seenUrls.push(String(url));
      if (seenUrls.length === 1) {
        return new Response(
          JSON.stringify({ error: { message: 'This model is currently experiencing high demand.' } }),
          { status: 503 }
        );
      }
      if (seenUrls.length === 2) {
        throw new Error('upstream timeout');
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Recovered 503' }] }, finishReason: 'STOP' }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    },
  });

  const gen = await adapter.generate({ messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(gen.text, 'Recovered 503');
  assert.equal(seenUrls.length, 3);
  assert.match(seenUrls[0], /gemini-3\.5-flash-lite/);
  assert.match(seenUrls[1], /gemini-flash-lite-latest/);
  assert.match(seenUrls[2], /gemini-3\.1-flash-lite/);
});
