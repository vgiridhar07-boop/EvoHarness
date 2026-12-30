import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createUiServer } from '../src/ui-server.js';
import { HarnessOrchestrator } from '../src/orchestrator.js';
import { ModelManager } from '../src/model-manager.js';
import { PluginStore } from '../src/plugin-store.js';
import { createSecretsVault } from '../src/secrets-vault.js';
import { createMarketplaceManager } from '../src/marketplace-manager.js';
import {
  clearGeminiSttModelCache,
  getPendingApprovalCount,
  invalidateVaultIndex,
} from '../src/voice-bridge.js';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function parseSseEvents(raw) {
  const events = [];
  const blocks = raw.split(/\r?\n\r?\n/);
  for (const block of blocks) {
    if (!block.trim()) continue;
    let event = 'message';
    const dataLines = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length > 0) {
      events.push({ event, data: JSON.parse(dataLines.join('\n')) });
    }
  }
  return events;
}

async function readSseUntil(response, predicate, timeoutMs = 4000) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf8');
  let buffer = '';
  const events = [];
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf('\n\n')) !== -1) {
      const chunk = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const parsed = parseSseEvents(chunk);
      for (const evt of parsed) {
        events.push(evt);
        if (predicate && predicate(evt, events)) {
          return { events, reader };
        }
      }
    }
  }
  return { events, reader };
}

async function setupServer(options = {}) {
  const tmp = makeTempDir('harness-voice-bridge-');
  const vaultPath = path.join(tmp, 'vault');
  const auditLogPath = path.join(tmp, 'logs', 'audit.jsonl');
  const secretsVault = createSecretsVault({
    vaultPath: path.join(tmp, 'secrets.vault.enc.json'),
    masterKeyPath: path.join(tmp, '.vault-master.key'),
    auditLogPath,
  });
  const orchestrator = new HarnessOrchestrator({
    vaultPath,
    auditLogPath,
    candidatesRoot: path.join(tmp, 'candidates'),
    approvalPolicy: 'deny',
  });
  const modelManager = new ModelManager({
    configPath: path.join(tmp, 'models.config.json'),
    usageLogPath: path.join(tmp, 'logs', 'usage.jsonl'),
    auditLogPath,
    secretsVault,
    fetchImpl: async () => {
      throw new Error('offline');
    },
  });
  const pluginStore = new PluginStore({
    configPath: path.join(tmp, 'plugins.config.json'),
    installedDir: path.join(tmp, 'skills', 'installed'),
    auditLogPath,
    githubDiscovery: orchestrator.githubDiscovery,
  });
  const marketplaceManager = createMarketplaceManager({
    installedPath: path.join(tmp, 'marketplace.installed.json'),
    skillsDir: path.join(tmp, 'skills', 'installed'),
    secretsVault,
    auditLogPath,
  });

  const ui = createUiServer({
    port: 0,
    orchestrator,
    modelManager,
    pluginStore,
    secretsVault,
    marketplaceManager,
    auditLogPath,
    candidatesRoot: path.join(tmp, 'candidates'),
    approvalTimeoutMs: options.approvalTimeoutMs ?? 5000,
    voiceFetchImpl: options.voiceFetchImpl,
  });

  const { host, port } = await ui.start();
  return {
    tmp,
    vaultPath,
    auditLogPath,
    secretsVault,
    orchestrator,
    ui,
    baseUrl: `http://${host}:${port}`,
    port,
    async cleanup() {
      invalidateVaultIndex(vaultPath);
      await ui.stop();
      fs.rmSync(tmp, { recursive: true, force: true });
    },
  };
}

test('voice-bridge serves HTML asset injections, CORS headers, and safe /api/voice/config without leaking secrets', async () => {
  const prevOpenai = process.env.OPENAI_API_KEY;
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevGroq = process.env.GROQ_API_KEY;
  const prevAnthropic = process.env.ANTHROPIC_API_KEY;
  const prevOpenrouter = process.env.OPENROUTER_API_KEY;
  const prevXai = process.env.XAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GROQ_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  delete process.env.XAI_API_KEY;

  const env = await setupServer();
  try {
    // 1. HTML injects voice CSS & ESM script
    const html = await (await fetch(`${env.baseUrl}/`)).text();
    assert.match(html, /href="\/voice-styles\.css"/);
    assert.match(html, /<script type="module" src="\/ui-voice\.js"><\/script>/);

    // 2. CORS preflight for localhost:8001
    const preflight = await fetch(`${env.baseUrl}/api/memory/recall`, {
      method: 'OPTIONS',
      headers: { Origin: 'http://127.0.0.1:8001' },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'http://127.0.0.1:8001');

    // 3. Static routes return JS/CSS Content-Type when file exists
    for (const [route, expectedMime] of [
      ['/ui-voice.js', 'text/javascript'],
      ['/voice-worklet.js', 'text/javascript'],
      ['/voice-styles.css', 'text/css'],
    ]) {
      const full = path.join(process.cwd(), 'src', route.slice(1));
      const res = await fetch(`${env.baseUrl}${route}`);
      if (fs.existsSync(full)) {
        assert.equal(res.status, 200);
        assert.match(res.headers.get('content-type') || '', new RegExp(expectedMime));
      } else {
        assert.equal(res.status, 404);
      }
    }

    // 4. /api/voice/config with no LLM key auto-resolves STT to browser (zero extra key!)
    const emptyCfg = await (await fetch(`${env.baseUrl}/api/voice/config`)).json();
    assert.equal(emptyCfg.has_llm_key, false);
    assert.equal(emptyCfg.tone_presets_default, 'calm_studio');
    assert.equal(emptyCfg.harness_port, env.port);
    assert.match(emptyCfg.ws_url, /^wss?:\/\/.+\/ws\/voice$/);
    assert.equal(emptyCfg.stt.provider, 'auto');
    assert.equal(emptyCfg.stt.resolvedProvider, 'browser');
    assert.equal(emptyCfg.stt.hasGeminiKey, false);
    assert.equal(emptyCfg.stt.requiresExtraKey, false);
    assert.equal(emptyCfg.tts.provider, 'edge_tts');
    assert.equal(emptyCfg.tts.zeroKeyDefault, true);

    // 5. /api/voice/config with Gemini key auto-resolves STT to gemini (still zero extra key!)
    const rawGemKey = 'AIzaVoiceConfigSecretGeminiKey123456';
    env.secretsVault.setLlmKey({ providerId: 'google_gemini', apiKey: rawGemKey });
    const gemCfgText = await (await fetch(`${env.baseUrl}/api/voice/config`)).text();
    assert.equal(gemCfgText.includes(rawGemKey), false);
    const gemCfg = JSON.parse(gemCfgText);
    assert.equal(gemCfg.stt.hasGeminiKey, true);
    assert.equal(gemCfg.stt.resolvedProvider, 'gemini');
    assert.equal(gemCfg.stt.requiresExtraKey, false);

    // 6. POST /api/voice/config updates STT/TTS independently
    const updCfg = await (
      await fetch(`${env.baseUrl}/api/voice/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sttProvider: 'browser',
          sttLanguage: 'en-GB',
          ttsProvider: 'edge_tts',
          ttsVoice: 'en-GB-SoniaNeural',
        }),
      })
    ).json();
    assert.equal(updCfg.stt.provider, 'browser');
    assert.equal(updCfg.stt.resolvedProvider, 'browser');
    assert.equal(updCfg.stt.sttLanguage, 'en-GB');
    assert.equal(updCfg.tts.ttsVoice, 'en-GB-SoniaNeural');

    // 7. /api/voice/config with OpenAI default exposes status only, NEVER raw key
    const rawKey = 'sk-proj-supersecret-voice-test-1234567890';
    env.secretsVault.setLlmKey({ providerId: 'openai', apiKey: rawKey, isDefault: true });
    const rawCfgText = await (await fetch(`${env.baseUrl}/api/voice/config`)).text();
    assert.equal(rawCfgText.includes(rawKey), false);
    const cfg = JSON.parse(rawCfgText);
    assert.equal(cfg.has_llm_key, true);
    assert.equal(cfg.active_provider, 'openai');
    assert.equal(cfg.llm.provider, 'openai');
    assert.equal(cfg.llm.capabilities.streaming, true);
    assert.ok(cfg.active_model);
  } finally {
    await env.cleanup();
    if (prevOpenai !== undefined) process.env.OPENAI_API_KEY = prevOpenai;
    if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
    if (prevGroq !== undefined) process.env.GROQ_API_KEY = prevGroq;
    if (prevAnthropic !== undefined) process.env.ANTHROPIC_API_KEY = prevAnthropic;
    if (prevOpenrouter !== undefined) process.env.OPENROUTER_API_KEY = prevOpenrouter;
    if (prevXai !== undefined) process.env.XAI_API_KEY = prevXai;
  }
});

test('memory flush writes redacted timestamped Obsidian note and recall retrieves it under 200ms', async () => {
  const env = await setupServer();
  try {
    await env.orchestrator.memory.writeNote('01-Tasks/launch.md', {
      title: 'Voice Agent Launch Plan',
      body: 'Codename Phoenix launches with sub-second audio streaming and barge-in.',
      tags: ['launch', 'voice'],
    });
    await env.orchestrator.memory.writeNote('06-Lessons/bad.md', {
      title: 'Rejected Note',
      status: 'rejected',
      body: 'Codename Phoenix old rejected draft.',
    });

    const rawSecret = 'sk-proj-flush-secret-abcdef1234567890';
    const flushRes = await fetch(`${env.baseUrl}/api/memory/flush`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session_id: '../../evil session/01',
        summary: `Discussed migration using key ${rawSecret}`,
        facts: ['User prefers calm_studio tone', 'Target deadline is Friday'],
        decisions: ['Ship voice gateway on port 8001'],
        turns: [{ role: 'user', content: 'Remember codename Phoenix' }],
      }),
    });
    assert.equal(flushRes.status, 200);
    const flushJson = await flushRes.json();
    assert.equal(flushJson.ok, true);
    assert.equal(flushJson.status, 'unverified');
    assert.equal(flushJson.redacted, true);
    assert.match(flushJson.path, /^04-Telemetry\/voice-sessions\/.+\.md$/);
    assert.equal(flushJson.path.includes('..'), false);

    const writtenPath = path.join(env.vaultPath, flushJson.path);
    const diskContent = fs.readFileSync(writtenPath, 'utf8');
    assert.equal(diskContent.includes(rawSecret), false);
    assert.match(diskContent, /\[REDACTED\]/);

    // Recall by keyword
    const recallRes = await fetch(`${env.baseUrl}/api/memory/recall`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'Codename Phoenix', session_id: 's1', top_k: 5 }),
    });
    assert.equal(recallRes.status, 200);
    const recallJson = await recallRes.json();
    assert.equal(recallJson.source, 'obsidian_vault');
    assert.ok(recallJson.latency_ms < 200, `Expected <200ms, got ${recallJson.latency_ms}ms`);
    assert.ok(recallJson.items.length >= 2);
    assert.equal(recallJson.items.some((i) => i.status === 'rejected'), false);
    assert.ok(recallJson.items.some((i) => i.path === '01-Tasks/launch.md'));
    assert.ok(recallJson.items.some((i) => i.path === flushJson.path));
  } finally {
    await env.cleanup();
  }
});

test('harness stream routes Obsidian and skill-registry queries dynamically over SSE', async () => {
  const prevKeys = {
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    XAI_API_KEY: process.env.XAI_API_KEY,
  };
  for (const k of Object.keys(prevKeys)) delete process.env[k];

  const env = await setupServer();
  try {
    await env.orchestrator.memory.writeNote('01-Tasks/architecture.md', {
      title: 'Voice Architecture',
      body: 'Full duplex WebSocket audio with turn_id barge-in.',
    });

    // 1. Generic "Check my Obsidian notes" still returns vault notes (stop-word safe)
    const obsRes = await fetch(`${env.baseUrl}/api/harness/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session_id: 'sess-obs',
        utterance: 'Check my Obsidian notes',
        channel: 'voice',
        voice_tone: 'crisp_assistant',
      }),
    });
    assert.equal(obsRes.status, 200);
    assert.match(obsRes.headers.get('content-type') || '', /text\/event-stream/);
    const obsEvents = parseSseEvents(await obsRes.text());
    assert.ok(obsEvents.some((e) => e.event === 'tool_call_start' && e.data.tool_name === 'obsidian-memory'));
    assert.ok(obsEvents.some((e) => e.event === 'tool_call_end' && e.data.status === 'done'));
    assert.ok(obsEvents.some((e) => e.event === 'rich_card' && e.data.card_type === 'table'));
    assert.ok(obsEvents.some((e) => e.event === 'token' && e.data.text.length > 0));
    const obsDone = obsEvents.find((e) => e.event === 'done');
    assert.ok(obsDone);
    assert.deepEqual(obsDone.data.tools_used, ['obsidian-memory']);
    assert.match(obsDone.data.final_text, /Voice Architecture/);

    // 2. Skills & MCP query
    const skillRes = await fetch(`${env.baseUrl}/api/harness/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session_id: 'sess-skills',
        utterance: 'What Ponytail skills and MCP servers are active?',
        channel: 'voice',
      }),
    });
    const skillEvents = parseSseEvents(await skillRes.text());
    assert.ok(skillEvents.some((e) => e.event === 'tool_call_start' && e.data.tool_name === 'skill-registry'));
    assert.ok(skillEvents.some((e) => e.event === 'tool_call_end' && e.data.status === 'done'));
    assert.ok(skillEvents.some((e) => e.event === 'rich_card' && e.data.card_type === 'table'));
    const skillDone = skillEvents.find((e) => e.event === 'done');
    assert.ok(skillDone);
    assert.ok(skillDone.data.tools_used.includes('skill-registry'));
  } finally {
    await env.cleanup();
    for (const [k, v] of Object.entries(prevKeys)) {
      if (v !== undefined) process.env[k] = v;
    }
  }
});

test('high-risk action pauses for tool_approval_req and resumes on confirm/cancel and cleans up on disconnect', async () => {
  const env = await setupServer({ approvalTimeoutMs: 5000 });
  try {
    // 1. Unknown approval ID -> 404
    const missing = await fetch(`${env.baseUrl}/api/harness/approval`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approval_id: 'apr-does-not-exist', approved: true }),
    });
    assert.equal(missing.status, 404);

    // 2. Approve path
    const approveReqPromise = fetch(`${env.baseUrl}/api/harness/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session_id: 'sess-approve',
        utterance: 'Send an email to the team about launch',
        channel: 'voice',
      }),
    });
    const approveRes = await approveReqPromise;
    const { events: preApprove, reader: approveReader } = await readSseUntil(
      approveRes,
      (e) => e.event === 'tool_approval_req'
    );
    const reqEvt = preApprove.find((e) => e.event === 'tool_approval_req');
    assert.ok(reqEvt, 'Expected tool_approval_req event');
    assert.equal(reqEvt.data.risk_level, 'high');
    assert.equal(reqEvt.data.tool_name, 'email_send');

    const resolveRes = await fetch(`${env.baseUrl}/api/harness/approval`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approval_id: reqEvt.data.approval_id, approved: true }),
    });
    assert.equal(resolveRes.status, 200);
    assert.equal((await resolveRes.json()).status, 'resolved');

    let rest = '';
    const dec = new TextDecoder('utf8');
    while (true) {
      const { value, done } = await approveReader.read();
      if (done) break;
      rest += dec.decode(value, { stream: true });
    }
    const postApprove = parseSseEvents(rest);
    assert.ok(postApprove.some((e) => e.event === 'tool_call_end' && e.data.status === 'done'));
    assert.ok(postApprove.some((e) => e.event === 'done'));

    // 3. Deny path
    const denyRes = await fetch(`${env.baseUrl}/api/harness/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session_id: 'sess-deny',
        utterance: 'Delete all files in src',
        channel: 'voice',
      }),
    });
    const { events: preDeny, reader: denyReader } = await readSseUntil(
      denyRes,
      (e) => e.event === 'tool_approval_req'
    );
    const denyEvt = preDeny.find((e) => e.event === 'tool_approval_req');
    assert.ok(denyEvt);
    assert.equal(denyEvt.data.tool_name, 'file_mutate');

    await fetch(`${env.baseUrl}/api/harness/approval`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approval_id: denyEvt.data.approval_id, approved: false }),
    });

    let denyRest = '';
    while (true) {
      const { value, done } = await denyReader.read();
      if (done) break;
      denyRest += dec.decode(value, { stream: true });
    }
    const postDeny = parseSseEvents(denyRest);
    assert.ok(postDeny.some((e) => e.event === 'tool_call_end' && e.data.status === 'error'));
    assert.ok(postDeny.some((e) => e.event === 'done' && /cancelled/i.test(e.data.final_text)));

    // 4. Client disconnect cleans up pending approval
    const abortCtrl = new AbortController();
    const discRes = await fetch(`${env.baseUrl}/api/harness/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session_id: 'sess-disc',
        utterance: 'Install mcp server postgres',
        channel: 'voice',
      }),
      signal: abortCtrl.signal,
    });
    const { events: preDisc, reader: discReader } = await readSseUntil(
      discRes,
      (e) => e.event === 'tool_approval_req'
    );
    assert.ok(preDisc.some((e) => e.event === 'tool_approval_req'));
    assert.ok(getPendingApprovalCount() >= 1);
    abortCtrl.abort();
    discReader.cancel().catch(() => {});
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(getPendingApprovalCount(), 0);
  } finally {
    await env.cleanup();
  }
});

test('/api/voice/chat-stream reports missing key cleanly and streams tokens when BYOK key is configured', async () => {
  const prevKeys = {
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    XAI_API_KEY: process.env.XAI_API_KEY,
  };
  for (const k of Object.keys(prevKeys)) delete process.env[k];

  const mockKey = 'sk-proj-mock-stream-secret-9876543210';
  const mockFetch = async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n'));
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"from vault!"}}]}\n\n'));
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    });
  };

  const env = await setupServer({ voiceFetchImpl: mockFetch });
  try {
    // Missing key -> structured SSE error
    const noKeyRes = await fetch(`${env.baseUrl}/api/voice/chat-stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Hi' }] }),
    });
    assert.equal(noKeyRes.status, 200);
    const noKeyEvents = parseSseEvents(await noKeyRes.text());
    assert.ok(noKeyEvents.some((e) => e.event === 'error' && e.data.code === 'MISSING_LLM_KEY'));

    // With vault key -> streams real SSE tokens
    env.secretsVault.setLlmKey({ providerId: 'openai', apiKey: mockKey, isDefault: true });
    const okRes = await fetch(`${env.baseUrl}/api/voice/chat-stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [{ role: 'user', content: 'Say hi' }],
        voice_tone: 'energetic_partner',
      }),
    });
    assert.equal(okRes.status, 200);
    const rawOk = await okRes.text();
    assert.equal(rawOk.includes(mockKey), false);
    const okEvents = parseSseEvents(rawOk);
    const tokens = okEvents.filter((e) => e.event === 'token').map((e) => e.data.text).join('');
    assert.equal(tokens, 'Hello from vault!');
    const doneEvt = okEvents.find((e) => e.event === 'done');
    assert.ok(doneEvt);
    assert.equal(doneEvt.data.provider, 'openai');
  } finally {
    await env.cleanup();
    for (const [k, v] of Object.entries(prevKeys)) {
      if (v !== undefined) process.env[k] = v;
    }
  }
});

test('/api/voice/stt-transcribe supports Gemini BYOK, browser guidance, and optional Whisper without leaking keys', async () => {
  const prevGem = process.env.GEMINI_API_KEY;
  const prevGroq = process.env.GROQ_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GROQ_API_KEY;

  const gemKey = 'AIzaSttVaultSecret1234567890abcdef';
  const groqKey = 'gsk_stt_vault_secret_1234567890';
  const mockFetch = async (url, init) => {
    if (url.includes('generativelanguage.googleapis.com')) {
      const body = JSON.parse(init.body);
      assert.equal(body.contents[0].parts[1].inlineData.mimeType, 'audio/wav');
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'hello from gemini audio' }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('api.groq.com')) {
      assert.equal(init.headers.Authorization, `Bearer ${groqKey}`);
      return new Response(JSON.stringify({ text: 'hello from groq whisper' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected ${url}`);
  };

  const env = await setupServer({ voiceFetchImpl: mockFetch });
  try {
    // 1. auto with no Gemini key -> browser client-side notice (NOT external STT key nag)
    const noGem = await fetch(`${env.baseUrl}/api/voice/stt-transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audio_base64: Buffer.from('RIFFtest').toString('base64') }),
    });
    assert.equal(noGem.status, 400);
    assert.equal((await noGem.json()).code, 'BROWSER_STT_CLIENT_SIDE');

    // 2. explicit gemini with no key -> GEMINI_KEY_MISSING
    const expGemMissing = await fetch(`${env.baseUrl}/api/voice/stt-transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'gemini', audio_base64: Buffer.from('RIFFtest').toString('base64') }),
    });
    assert.equal(expGemMissing.status, 400);
    assert.equal((await expGemMissing.json()).code, 'GEMINI_KEY_MISSING');

    // 3. Gemini BYOK key in vault -> transcribes audio with zero key leakage
    env.secretsVault.setLlmKey({ providerId: 'google_gemini', apiKey: gemKey });
    const gemOkRes = await fetch(`${env.baseUrl}/api/voice/stt-transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'gemini', audio_base64: Buffer.from('RIFFtest').toString('base64') }),
    });
    assert.equal(gemOkRes.status, 200);
    const gemOkText = await gemOkRes.text();
    assert.equal(gemOkText.includes(gemKey), false);
    const gemOk = JSON.parse(gemOkText);
    assert.equal(gemOk.text, 'hello from gemini audio');
    assert.equal(gemOk.provider, 'gemini');

    // 4. Optional explicit groq Whisper
    env.secretsVault.setLlmKey({ providerId: 'groq', apiKey: groqKey });
    const groqOkRes = await fetch(`${env.baseUrl}/api/voice/stt-transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'groq', audio_base64: Buffer.from('RIFFtest').toString('base64') }),
    });
    assert.equal(groqOkRes.status, 200);
    const groqOkText = await groqOkRes.text();
    assert.equal(groqOkText.includes(groqKey), false);
    const groqOk = JSON.parse(groqOkText);
    assert.equal(groqOk.text, 'hello from groq whisper');
    assert.equal(groqOk.provider, 'groq');
  } finally {
    clearGeminiSttModelCache();
    await env.cleanup();
    if (prevGem !== undefined) process.env.GEMINI_API_KEY = prevGem;
    if (prevGroq !== undefined) process.env.GROQ_API_KEY = prevGroq;
  }
});

test('Gemini STT falls back on HTTP 404, caches winning model, surfaces sanitized upstream error, and avoids hardcoded deprecated models', async () => {
  const prevGem = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  clearGeminiSttModelCache();

  // Regression guard: no hardcoded deprecated Gemini 2.x models in src/voice-bridge.js
  const bridgeSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'voice-bridge.js'), 'utf8');
  assert.equal(bridgeSrc.includes("'gemini-2.0-flash'"), false);
  assert.equal(bridgeSrc.includes("'gemini-2.5-flash'"), false);
  assert.equal(bridgeSrc.includes('"gemini-2.0-flash"'), false);
  assert.equal(bridgeSrc.includes('"gemini-2.5-flash"'), false);

  const gemKey = 'AIzaFallbackTestSecret1234567890abcd';
  const calls = [];
  let mode = 'fallback_404';
  const mockFetch = async (url) => {
    const modelMatch = url.match(/\/models\/([^:]+):generateContent/);
    const model = modelMatch ? decodeURIComponent(modelMatch[1]) : 'unknown';
    calls.push(model);

    if (mode === 'fallback_404') {
      if (model === 'gemini-transcribe-1') {
        return new Response(
          JSON.stringify({ error: { message: 'This model is no longer available.' } }),
          { status: 404, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (model === 'gemini-3.5-transcribe') {
        return new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: 'fallback ok' }] } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    if (mode === 'all_404') {
      return new Response(
        JSON.stringify({ error: { message: `model ${model} missing for key ${gemKey}` } }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(JSON.stringify({ error: { message: 'boom' } }), { status: 500 });
  };

  const env = await setupServer({ voiceFetchImpl: mockFetch });
  try {
    env.secretsVault.setLlmKey({ providerId: 'google_gemini', apiKey: gemKey });

    // 1. First call: gemini-transcribe-1 -> 404 -> falls back to gemini-3.5-transcribe -> 200
    const r1 = await (
      await fetch(`${env.baseUrl}/api/voice/stt-transcribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'gemini', audio_base64: Buffer.from('RIFFtest').toString('base64') }),
      })
    ).json();
    assert.equal(r1.ok, true);
    assert.equal(r1.model, 'gemini-3.5-transcribe');
    assert.equal(r1.text, 'fallback ok');
    assert.deepEqual(calls, ['gemini-transcribe-1', 'gemini-3.5-transcribe']);

    // 2. Second call uses cached winning model in 1 request
    calls.length = 0;
    const r2 = await (
      await fetch(`${env.baseUrl}/api/voice/stt-transcribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'gemini', audio_base64: Buffer.from('RIFFtest').toString('base64') }),
      })
    ).json();
    assert.equal(r2.ok, true);
    assert.equal(r2.model, 'gemini-3.5-transcribe');
    assert.deepEqual(calls, ['gemini-3.5-transcribe']);

    // 3. Exhausted 404 returns sanitized upstream error message without leaking key
    clearGeminiSttModelCache();
    mode = 'all_404';
    const r3Res = await fetch(`${env.baseUrl}/api/voice/stt-transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'gemini', audio_base64: Buffer.from('RIFFtest').toString('base64') }),
    });
    assert.equal(r3Res.status, 502);
    const r3Text = await r3Res.text();
    assert.equal(r3Text.includes(gemKey), false);
    const r3 = JSON.parse(r3Text);
    assert.match(r3.error, /404/);
    assert.match(r3.error, /missing for key/);
  } finally {
    clearGeminiSttModelCache();
    await env.cleanup();
    if (prevGem !== undefined) process.env.GEMINI_API_KEY = prevGem;
  }
});
