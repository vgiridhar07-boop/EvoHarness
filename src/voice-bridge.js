import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { classifyIntent } from './intent-gate.js';
import { createLLMProvider, getProviderCapabilities } from './llm-router.js';
import { parseFrontmatter } from './obsidian-memory.js';
import { DEFAULT_VOICE_CONFIG, STT_PROVIDERS, TTS_PROVIDERS } from './provider-catalog.js';
import { LLM_PROVIDERS } from './secrets-vault.js';
import { logAuditEvent, readAuditLog, redactSecrets } from './security.js';
import { evaluateSkillResolutionGate } from './skill-resolution-gate.js';

const DEFAULT_VOICE_GATEWAY_URL = 'http://127.0.0.1:8001';
const DEFAULT_TONE_PRESET = 'calm_studio';
const DEFAULT_APPROVAL_TIMEOUT_MS = 120_000;
const VAULT_INDEX_TTL_MS = 3_000;
const MAX_BODY_BYTES = 262_144;
const MAX_AUDIO_BODY_BYTES = 10_485_760;

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'so', 'of', 'to', 'in', 'on', 'at', 'by',
  'for', 'with', 'about', 'from', 'into', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'do', 'does', 'did', 'have', 'has', 'had', 'can', 'could', 'will', 'would', 'should',
  'i', 'you', 'we', 'they', 'my', 'your', 'our', 'me', 'us', 'this', 'that', 'what', 'which',
  'who', 'where', 'when', 'why', 'how', 'please', 'just', 'check', 'show', 'list', 'find',
  'get', 'tell', 'look', 'up', 'any', 'all', 'some', 'notes', 'note', 'obsidian', 'vault',
]);

const HarnessStreamSchema = z.object({
  session_id: z.string().trim().min(1).default('default'),
  user_id: z.string().trim().optional(),
  utterance: z.string().trim().min(1, 'utterance is required'),
  channel: z.string().trim().default('voice'),
  voice_tone: z.string().trim().optional(),
  memory_context: z
    .object({
      rolling_summary: z.string().optional(),
      obsidian_recall: z.union([z.string(), z.array(z.any())]).optional(),
      hot_window: z.array(z.any()).optional(),
    })
    .optional(),
});

const ApprovalSchema = z.object({
  approval_id: z.string().trim().min(1, 'approval_id is required'),
  approved: z.boolean(),
});

const RecallSchema = z.object({
  query: z.string().default(''),
  session_id: z.string().optional(),
  top_k: z.number().int().min(1).max(20).default(5),
});

const FlushSchema = z.object({
  session_id: z.string().trim().min(1).default('voice-session'),
  summary: z.string().optional().default(''),
  facts: z.array(z.any()).optional().default([]),
  decisions: z.array(z.any()).optional().default([]),
  turns: z.array(z.any()).optional().default([]),
});

const VoiceChatStreamSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['system', 'user', 'assistant', 'model', 'tool']),
        content: z.string(),
        name: z.string().optional(),
        toolCallId: z.string().optional(),
      })
    )
    .min(1, 'messages is required'),
  system_prompt: z.string().optional(),
  provider_id: z.string().optional(),
  model_id: z.string().optional(),
  profile_id: z.string().optional(),
  base_url: z.string().optional(),
  voice_tone: z.string().optional(),
  temperature: z.number().min(0).max(2).optional(),
  max_tokens: z.number().int().positive().max(16384).optional(),
  tools: z.array(z.any()).optional(),
});

const VoiceConfigPatchSchema = z.object({
  sttProvider: z.enum(STT_PROVIDERS).optional(),
  stt_provider: z.enum(STT_PROVIDERS).optional(),
  sttBaseUrl: z.string().trim().max(300).optional(),
  stt_base_url: z.string().trim().max(300).optional(),
  sttModel: z.string().trim().max(160).optional(),
  stt_model: z.string().trim().max(160).optional(),
  sttLanguage: z.string().trim().min(1).max(20).optional(),
  stt_language: z.string().trim().min(1).max(20).optional(),
  ttsProvider: z.enum(TTS_PROVIDERS).optional(),
  tts_provider: z.enum(TTS_PROVIDERS).optional(),
  ttsVoice: z.string().trim().max(160).optional(),
  tts_voice: z.string().trim().max(160).optional(),
});

const SttTranscribeSchema = z.object({
  audio_base64: z.string().min(1, 'audio_base64 is required'),
  mime_type: z.string().trim().default('audio/wav'),
  language: z.string().trim().optional(),
  provider: z.enum(['auto', 'gemini', 'groq', 'openai', 'custom']).optional(),
});

// Pending tool approvals waiting on POST /api/harness/approval
const pendingApprovals = new Map();

// Fast in-memory Obsidian vault index keyed by resolved vaultPath
const vaultIndexCache = new Map();

// Fallback in-process voiceConfig when modelManager isn't passed (e.g. standalone tests)
let fallbackVoiceConfig = { ...DEFAULT_VOICE_CONFIG };

// Cache winning Gemini STT model per baseUrl so 404 fallback only happens once
const geminiSttModelCache = new Map();

export function clearGeminiSttModelCache() {
  geminiSttModelCache.clear();
}

async function readSanitizedErrorDetail(resp, secretsVault) {
  try {
    const rawText = await resp.text();
    if (!rawText) return '';
    let detail = rawText;
    try {
      const json = JSON.parse(rawText);
      detail = json?.error?.message || json?.message || rawText;
    } catch {
      // keep raw text
    }
    return String(sanitize(String(detail).replace(/\s+/g, ' ').trim().slice(0, 220), secretsVault));
  } catch {
    return '';
  }
}

const HIGH_RISK_PATTERNS = [
  {
    tool_name: 'email_send',
    regex: /\b(?:send|compose\s+and\s+send|dispatch|forward)\s+(?:an?\s+|the\s+|this\s+)?e-?mails?\b|\bemail\s+(?:my|the|our|to)\b/i,
    label: 'Send email',
  },
  {
    tool_name: 'file_mutate',
    regex: /\b(?:delete|remove|erase|wipe|unlink|overwrite|modify|truncate|rename)\s+(?:the\s+|my\s+|this\s+|all\s+)?(?:file|files|folder|directory|repo|config|code|src)\b|\brm\s+-rf\b/i,
    label: 'Modify or delete files',
  },
  {
    tool_name: 'capability_install',
    regex: /\b(?:install|uninstall|remove|add|connect)\s+(?:an?\s+|the\s+|new\s+)?(?:skill|skills|mcp|mcp\s+server|plugin|package|npm\s+package|dependency)\b|\b(?:npm|pip|uv)\s+install\b/i,
    label: 'Install or modify skill/MCP/package',
  },
  {
    tool_name: 'shell_mutate',
    regex: /\b(?:run|execute)\s+(?:a\s+|the\s+)?(?:shell|bash|powershell|terminal|cmd)\s+(?:command|script)\b|\bgit\s+(?:push|reset\s+--hard|clean\s+-fd)\b|\bdrop\s+table\b|\bdeploy\s+to\s+prod(?:uction)?\b/i,
    label: 'Execute mutating shell command',
  },
];

const OBSIDIAN_INTENT_RE = /\b(?:obsidian|vault|notes?|memory|memories|remember|recall|lessons?|past\s+tasks?|journal|saved\s+info)\b/i;
const OBSIDIAN_SAVE_RE = /^(?:please\s+)?(?:remember\s+(?:that|this)?|save\s+(?:a\s+)?note(?:\s+that|\s+about|:)?|note\s+down|write\s+to\s+(?:obsidian|vault|memory))\s+(.+)/i;
const SKILLS_MCP_INTENT_RE = /\b(?:skills?|ponytail|mcp|tools?|capabilit(?:y|ies)|plugins?|inventory|what\s+can\s+you\s+do|connected\s+servers?)\b/i;
const REPOS_INTENT_RE = /\b(?:repositor(?:y|ies)|repos|reference\s+repos|awesome\s+skills|aas\s+skills|community\s+skills|all\s+skills\s+catalog|bundled\s+repos)\b/i;
const BROWSER_INTENT_RE = /\b(?:browse|open\s+url|open\s+https?:|visit|fetch\s+(?:url|page|site|website)|read\s+(?:the\s+)?(?:page|url|website|webpage|article)|scrape|webpage|website|browser\s+tool)\b/i;
const WEB_SEARCH_INTENT_RE = /\b(?:search\s+(?:the\s+)?(?:web|online|internet|browser)|browse\s+(?:the\s+)?(?:web|online|internet)\s+for|google|look\s+up|find\s+online|find\s+out|live\s+(?:data|info|news|search|price|score|weather|update|rate)|latest\s+(?:\w+\s+){0,2}(?:news|headlines?|updates?|info|version|release|price|score)|breaking\s+news|news\s+(?:today|about|on|for)|(?:the|any|some)\s+news\b|headlines?|current\s+(?:weather|temperature|price|rate|score|time|news|events?|status|version|ceo|president|prime\s+minister)|right\s+now|today'?s\s+(?:\w+\s+){0,2}(?:news|weather|price|rate|score|headlines?)|weather\s+(?:in|at|for|of|today|tomorrow)|temperature\s+(?:in|at|for|of)|forecast\s+(?:in|at|for|of)|(?:bitcoin|btc|ethereum|eth|solana|sol|dogecoin|doge|xrp|ripple|cardano|bnb|litecoin|crypto)\s*(?:price|rate|value|worth|today)?|stock\s+price|share\s+price|exchange\s+rate|\b(?:usd|eur|gbp|inr|jpy|cny|cad|aud|chf|sgd|aed|dollars?|euros?|pounds?|rupees?)\s+(?:to|in|into|vs\.?)\s+(?:usd|eur|gbp|inr|jpy|cny|cad|aud|chf|sgd|aed|dollars?|euros?|pounds?|rupees?)|who\s+won|match\s+score|what\s+happened)\b/i;
const URL_EXTRACT_RE = /https?:\/\/[^\s<>"')]+/gi;
const HARNESS_TOOL_TIMEOUT_MS = 12_000;
const BROWSER_SEARCH_TIMEOUT_MS = 9_000;
const ORCHESTRATOR_TIMEOUT_MS = 20_000;
const LLM_STREAM_IDLE_TIMEOUT_MS = 18_000;

function extractSearchQuery(utterance = '') {
  const cleaned = String(utterance || '')
    .replace(/^(?:please\s+|can\s+you\s+|could\s+you\s+|hey\s+|hi\s+)?(?:(?:search\s+(?:the\s+)?(?:web|online|internet|browser)\s+(?:for|about)?|google|look\s+up|find\s+(?:online|out)|check\s+(?:online|the\s+web|live)?|get\s+(?:me\s+)?(?:the\s+)?|give\s+me\s+(?:the\s+)?|tell\s+me\s+(?:the\s+)?|show\s+me\s+(?:the\s+)?|what(?:'s|\s+is|\s+are)\s+(?:the\s+)?)\s*)+/i, '')
    .replace(/[?!.]+$/g, '')
    .trim();
  return cleaned.length >= 2 ? cleaned : String(utterance || '').trim();
}
const BRIDGE_TIER1_MAX_TURNS = 10;
const BRIDGE_TIER2_MAX_CHARS = 2_200; // ~600 tokens max
const BRIDGE_TIER3_MAX_ITEMS = 3;
const BRIDGE_MAX_INPUT_TOKENS = 6_000;

function estimateTokensSimple(text) {
  const s = String(text || '');
  return s ? Math.max(1, Math.ceil(s.length / 3.8)) : 0;
}

function truncateChars(text, maxChars) {
  const s = String(text || '');
  if (s.length <= maxChars) return s;
  return s.slice(0, maxChars).replace(/\s+\S*$/, '') + '...';
}

function withTimeout(promise, ms, label = 'tool') {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${label} timed out after ${Math.round(ms / 1000)}s`);
      err.code = 'TOOL_TIMEOUT';
      reject(err);
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}
const MARKETPLACE_INTENT_RE = /\b(?:marketplace|installed\s+(?:capabilities|plugins|mcp|skills)|catalog)\b/i;
const STATUS_INTENT_RE = /\b(?:dashboard|system\s+status|health|audit\s+logs?|recent\s+activity|usage|token\s+usage|how\s+is\s+the\s+system|browser\s+status|env\s+readiness|active\s+agents?)\b/i;
const RESEARCH_INTENT_RE = /\b(?:research|investigate|shortlist|search\s+github|github\s+repos?|internships?|scrape|crawl|browse\s+https?)\b/i;
const UI_NAV_RULES = [
  { view: 'dashboard', regex: /\b(?:open|go\s+to|show|switch\s+to)\s+(?:the\s+)?dashboard\b/i },
  { view: 'chat', regex: /\b(?:open|go\s+to|show|switch\s+to)\s+(?:the\s+)?chat\b/i },
  { view: 'agents', regex: /\b(?:open|go\s+to|show|switch\s+to)\s+(?:the\s+)?agents?\b/i },
  { view: 'browser', regex: /\b(?:open|go\s+to|show|switch\s+to)\s+(?:the\s+)?browser\b/i },
  { view: 'skills', regex: /\b(?:open|go\s+to|show|switch\s+to)\s+(?:the\s+)?skills?\b/i },
  { view: 'marketplace', regex: /\b(?:open|go\s+to|show|switch\s+to)\s+(?:the\s+)?marketplace\b/i },
  { view: 'vault', regex: /\b(?:open|go\s+to|show|switch\s+to)\s+(?:the\s+)?(?:vault|memory|obsidian)\b/i },
  { view: 'audit', regex: /\b(?:open|go\s+to|show|switch\s+to)\s+(?:the\s+)?audit(?:\s+logs?)?\b/i },
  { view: 'settings', regex: /\b(?:open|go\s+to|show|switch\s+to)\s+(?:the\s+)?(?:settings|keys|api\s+keys)\b/i },
  { view: 'status', regex: /\b(?:open|go\s+to|show|switch\s+to)\s+(?:the\s+)?(?:system\s+)?status\b/i },
];

export const VOICE_INTERNAL_FEATURES = Object.freeze([
  'browser-agent',
  'obsidian-memory',
  'skill-registry',
  'repositories-catalog',
  'marketplace',
  'dashboard-status',
  'harness-orchestrator',
  'ui-navigator',
  'approval-gate',
]);

function sanitize(value, secretsVault) {
  const first = redactSecrets(value);
  return secretsVault ? secretsVault.redactVaultSecrets(first) : first;
}

function sendJson(res, statusCode, payload, secretsVault) {
  const body = JSON.stringify(sanitize(payload, secretsVault), null, 2);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function startSse(res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }
}

function emitSse(res, event, data, secretsVault) {
  if (res.writableEnded || res.destroyed) return false;
  const safe = sanitize(data, secretsVault);
  res.write(`event: ${event}\ndata: ${JSON.stringify(safe)}\n\n`);
  return true;
}

async function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      const trimmed = req.body.trim();
      if (!trimmed) return {};
      try {
        return JSON.parse(trimmed);
      } catch {
        const err = new Error('Invalid JSON body');
        err.statusCode = 400;
        throw err;
      }
    }
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      return req.body;
    }
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      const err = new Error('Request body too large');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('Invalid JSON body');
    err.statusCode = 400;
    throw err;
  }
}

function toWsUrl(httpUrl) {
  const clean = String(httpUrl || DEFAULT_VOICE_GATEWAY_URL).trim().replace(/\/+$/, '');
  if (clean.startsWith('https://')) return `wss://${clean.slice('https://'.length)}/ws/voice`;
  if (clean.startsWith('http://')) return `ws://${clean.slice('http://'.length)}/ws/voice`;
  return `ws://127.0.0.1:8001/ws/voice`;
}

function safeSessionSlug(raw) {
  const cleaned = String(raw || 'voice-session')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || 'voice-session';
}

function detectHighRiskAction(utterance) {
  const text = String(utterance || '').trim();
  for (const rule of HIGH_RISK_PATTERNS) {
    if (rule.regex.test(text)) {
      return {
        tool_name: rule.tool_name,
        summary: `${rule.label}: "${text.slice(0, 140)}"`,
        risk_level: 'high',
      };
    }
  }
  return null;
}

function extractQueryTerms(query) {
  const raw = String(query || '').toLowerCase().trim();
  if (!raw) return [];
  const words = raw
    .replace(/[^\p{L}\p{N}_-]+/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  return words.filter((t) => !STOP_WORDS.has(t));
}

function buildSnippet(body, terms, maxLen = 220) {
  const clean = String(body || '')
    .replace(/^#+\s*/gm, '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  const lower = clean.toLowerCase();
  let matchIdx = -1;
  for (const term of terms) {
    const idx = lower.indexOf(term);
    if (idx !== -1 && (matchIdx === -1 || idx < matchIdx)) {
      matchIdx = idx;
    }
  }
  if (matchIdx <= 40) return clean.slice(0, maxLen);
  const start = Math.max(0, matchIdx - 60);
  return `${start > 0 ? '...' : ''}${clean.slice(start, start + maxLen)}`;
}

function invalidateVaultIndex(vaultPath) {
  if (!vaultPath) {
    vaultIndexCache.clear();
    return;
  }
  vaultIndexCache.delete(path.resolve(vaultPath));
}

function getVaultIndex(vaultPath) {
  const root = path.resolve(vaultPath);
  const now = Date.now();
  const cached = vaultIndexCache.get(root);
  if (cached && now - cached.builtAt < VAULT_INDEX_TTL_MS) {
    return cached.entries;
  }

  const entries = [];
  if (fs.existsSync(root)) {
    const walk = (dir) => {
      for (const dirent of fs.readdirSync(dir, { withFileTypes: true })) {
        if (dirent.name.startsWith('.')) continue;
        const full = path.join(dir, dirent.name);
        if (dirent.isDirectory()) {
          walk(full);
        } else if (dirent.name.endsWith('.md')) {
          try {
            const stat = fs.statSync(full);
            const raw = fs.readFileSync(full, 'utf8');
            const { frontmatter, body } = parseFrontmatter(raw);
            const relPath = path.relative(root, full).replace(/\\/g, '/');
            const title = String(frontmatter.title || path.basename(relPath, '.md'));
            const tags = Array.isArray(frontmatter.tags) ? frontmatter.tags.map(String) : [];
            const updated = String(frontmatter.updated || stat.mtime.toISOString());
            const status = String(frontmatter.status || 'unverified');
            entries.push({
              path: relPath,
              title,
              status,
              tags,
              updated,
              mtimeMs: stat.mtimeMs,
              body,
              titleLower: `${title} ${relPath}`.toLowerCase(),
              tagsLower: tags.join(' ').toLowerCase(),
              bodyLower: body.toLowerCase(),
            });
          } catch {
            // Skip unreadable note without failing recall
          }
        }
      }
    };
    walk(root);
  }

  vaultIndexCache.set(root, { builtAt: now, entries });
  return entries;
}

export function recallFromVault(vaultPath, query, topK = 5, secretsVault = null) {
  const started = performance.now();
  const entries = getVaultIndex(vaultPath);
  const terms = extractQueryTerms(query);
  const phrase = String(query || '').toLowerCase().trim();

  const scored = [];
  for (const entry of entries) {
    if (entry.status === 'rejected') continue;
    let score = 0;

    if (terms.length === 0) {
      score = 1;
    } else {
      if (phrase.length >= 3 && (entry.titleLower.includes(phrase) || entry.bodyLower.includes(phrase))) {
        score += 10;
      }
      for (const term of terms) {
        if (entry.titleLower.includes(term)) score += 5;
        if (entry.tagsLower.includes(term)) score += 3;
        if (entry.bodyLower.includes(term)) {
          score += 1.5;
        }
      }
      if (score === 0) continue;
    }

    if (entry.status === 'verified') score += 0.5;
    const ageDays = Math.max(0, (Date.now() - entry.mtimeMs) / 86_400_000);
    score += Math.max(0, 0.5 - ageDays * 0.01);

    scored.push({
      path: entry.path,
      title: sanitize(entry.title, secretsVault),
      snippet: sanitize(buildSnippet(entry.body, terms), secretsVault),
      score: Number(score.toFixed(2)),
      status: entry.status,
      tags: entry.tags,
      updated: entry.updated,
    });
  }

  scored.sort((a, b) => b.score - a.score || b.updated.localeCompare(a.updated));
  const items = scored.slice(0, Math.max(1, Math.min(20, Number(topK) || 5)));
  const latency_ms = Math.max(1, Math.round(performance.now() - started));

  return {
    items,
    source: 'obsidian_vault',
    latency_ms,
  };
}

function getProviderSecret(secretsVault, providerId) {
  const preset = LLM_PROVIDERS[providerId];
  if (!preset) return null;
  const vaultCfg =
    secretsVault && typeof secretsVault.getLlmRuntimeConfig === 'function'
      ? secretsVault.getLlmRuntimeConfig(providerId)
      : null;
  if (vaultCfg?.apiKey) {
    return {
      apiKey: vaultCfg.apiKey,
      baseUrl: vaultCfg.baseUrl || preset.defaultBaseUrl,
      modelId: vaultCfg.modelId || preset.defaultModel,
      customHeaders: vaultCfg.customHeaders || {},
      keySource: 'vault',
    };
  }
  const envKey = preset.apiKeyEnv ? process.env[preset.apiKeyEnv] : '';
  if (envKey) {
    return {
      apiKey: envKey,
      baseUrl: preset.defaultBaseUrl,
      modelId: preset.defaultModel,
      customHeaders: {},
      keySource: 'env',
    };
  }
  return null;
}

function hasKeyForProvider(secretsVault, providerId) {
  return Boolean(getProviderSecret(secretsVault, providerId)?.apiKey);
}

const PROVIDER_PREFIX_MAP = Object.freeze({
  gemini: 'google_gemini',
  google_gemini: 'google_gemini',
  claude: 'anthropic',
  anthropic: 'anthropic',
  grok: 'xai',
  xai: 'xai',
  groq: 'groq',
  openai: 'openai',
  openrouter: 'openrouter',
  mistral: 'mistral',
  together: 'together',
  fireworks: 'fireworks',
  deepinfra: 'deepinfra',
  huggingface: 'huggingface',
  azure_openai: 'azure_openai',
  custom_openai: 'custom_openai',
  ollama: 'custom_openai',
  lmstudio: 'custom_openai',
  vllm: 'custom_openai',
});

/**
 * Resolves active LLM provider runtime config (NEVER returned raw over HTTP).
 */
export function resolveActiveLlmRuntime({
  secretsVault,
  modelManager,
  providerId,
  modelId,
  profileId,
  baseUrl,
} = {}) {
  // 0. Explicit providerId override (with optional baseUrl for keyless open-source backends)
  if (providerId) {
    const pid = PROVIDER_PREFIX_MAP[providerId] || providerId;
    const preset = LLM_PROVIDERS[pid] || {};
    const sec = LLM_PROVIDERS[pid] ? getProviderSecret(secretsVault, pid) : null;
    const resolvedBase = baseUrl || sec?.baseUrl || preset.defaultBaseUrl || '';
    const isKeyless = ['custom_openai', 'ollama', 'lmstudio', 'vllm'].includes(pid);
    if (sec?.apiKey || (isKeyless && resolvedBase)) {
      return {
        providerId: pid,
        adapter: preset.adapter || 'openai-compatible',
        modelId: modelId || sec?.modelId || preset.defaultModel || '',
        baseUrl: resolvedBase,
        apiKey: sec?.apiKey || '',
        customHeaders: sec?.customHeaders || {},
        keySource: sec?.keySource || (isKeyless ? 'keyless' : 'none'),
        allowKeyless: isKeyless,
      };
    }
    return null;
  }

  // 1. Explicit profile or active profile from modelManager
  if (modelManager && typeof modelManager.resolveProfile === 'function') {
    const profile = modelManager.resolveProfile({ profileId: profileId || null });
    if (profile && (LLM_PROVIDERS[profile.providerId] || profile.baseUrlOverride)) {
      const pid = profile.providerId;
      const preset = LLM_PROVIDERS[pid] || {};
      const dedicatedKey =
        profile.apiKeySource === 'dedicated' && secretsVault?.getProfileKey
          ? secretsVault.getProfileKey(profile.id)
          : null;
      const sec = LLM_PROVIDERS[pid] ? getProviderSecret(secretsVault, pid) : null;
      const apiKey = dedicatedKey || sec?.apiKey || '';
      const resolvedBase = baseUrl || profile.baseUrlOverride || sec?.baseUrl || preset.defaultBaseUrl || '';
      const isKeyless = pid === 'custom_openai' || pid === 'ollama' || pid === 'lmstudio' || pid === 'vllm';
      if (apiKey || (isKeyless && resolvedBase)) {
        return {
          providerId: pid,
          adapter: preset.adapter || 'openai-compatible',
          modelId: modelId || profile.modelId || sec?.modelId || preset.defaultModel,
          baseUrl: resolvedBase,
          apiKey,
          customHeaders: sec?.customHeaders || {},
          keySource: dedicatedKey ? 'profile_vault' : sec?.keySource || (isKeyless ? 'keyless' : 'none'),
          allowKeyless: isKeyless,
        };
      }
    }
  }

  // 2. Explicit modelId matching provider prefix (e.g. "anthropic:claude-sonnet-5-6")
  if (modelId && typeof modelId === 'string' && modelId.includes(':')) {
    const prefix = modelId.split(':')[0];
    const pid = PROVIDER_PREFIX_MAP[prefix];
    if (pid && LLM_PROVIDERS[pid]) {
      const preset = LLM_PROVIDERS[pid];
      const sec = getProviderSecret(secretsVault, pid);
      const isKeyless = pid === 'custom_openai' || prefix === 'ollama' || prefix === 'lmstudio';
      const resolvedBase =
        baseUrl ||
        sec?.baseUrl ||
        (prefix === 'ollama' ? 'http://127.0.0.1:11434/v1' : prefix === 'lmstudio' ? 'http://127.0.0.1:1234/v1' : preset.defaultBaseUrl);
      if (sec?.apiKey || (isKeyless && resolvedBase)) {
        return {
          providerId: pid,
          adapter: preset.adapter,
          modelId: modelId.slice(prefix.length + 1) || sec?.modelId || preset.defaultModel,
          baseUrl: resolvedBase,
          apiKey: sec?.apiKey || '',
          customHeaders: sec?.customHeaders || {},
          keySource: sec?.keySource || (isKeyless ? 'keyless' : 'none'),
          allowKeyless: isKeyless,
        };
      }
    }
  }

  // 3. Vault default / fallback / first configured LLM provider
  if (secretsVault && typeof secretsVault.getVaultBadgeSummary === 'function') {
    const badge = secretsVault.getVaultBadgeSummary();
    const candidates = [badge.defaultProvider, badge.fallbackProvider].filter(Boolean);
    if (typeof secretsVault.listLlmProviders === 'function') {
      for (const p of secretsVault.listLlmProviders()) {
        if (p.configured && !candidates.includes(p.providerId)) {
          candidates.push(p.providerId);
        }
      }
    }
    for (const pid of candidates) {
      if (!LLM_PROVIDERS[pid]) continue;
      const preset = LLM_PROVIDERS[pid];
      const sec = getProviderSecret(secretsVault, pid);
      if (sec?.apiKey) {
        return {
          providerId: pid,
          adapter: preset.adapter,
          modelId: sec.modelId,
          baseUrl: sec.baseUrl,
          apiKey: sec.apiKey,
          customHeaders: sec.customHeaders,
          keySource: sec.keySource,
          allowKeyless: pid === 'custom_openai',
        };
      }
    }
  }

  // 4. Environment fallback (provider-agnostic order; Gemini is NOT mandatory)
  const envPriority = [
    'groq',
    'anthropic',
    'xai',
    'openai',
    'google_gemini',
    'openrouter',
    'mistral',
    'together',
    'fireworks',
    'deepinfra',
    'huggingface',
  ];
  for (const pid of envPriority) {
    const sec = getProviderSecret(secretsVault, pid);
    if (sec?.apiKey) {
      const preset = LLM_PROVIDERS[pid];
      return {
        providerId: pid,
        adapter: preset.adapter,
        modelId: sec.modelId,
        baseUrl: sec.baseUrl,
        apiKey: sec.apiKey,
        customHeaders: sec.customHeaders,
        keySource: 'env',
        allowKeyless: false,
      };
    }
  }

  return null;
}

function getEffectiveVoiceConfig(modelManager) {
  if (modelManager && typeof modelManager.getVoiceConfig === 'function') {
    return modelManager.getVoiceConfig();
  }
  return { ...fallbackVoiceConfig };
}

function buildVoiceConfigPayload({ secretsVault, modelManager, port = 3456 } = {}) {
  const configuredGatewayUrl = String(process.env.VOICE_GATEWAY_URL || '').trim().replace(/\/+$/, '');
  const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
  const gatewayUrl = configuredGatewayUrl || (isServerless ? '' : DEFAULT_VOICE_GATEWAY_URL);
  const wsUrl = gatewayUrl ? toWsUrl(gatewayUrl) : '';
  const mode = gatewayUrl ? 'gateway_ws' : 'serverless_direct';
  const runtime = resolveActiveLlmRuntime({ secretsVault, modelManager });
  const voiceCfg = getEffectiveVoiceConfig(modelManager);
  const hasGeminiKey = hasKeyForProvider(secretsVault, 'google_gemini');
  const hasGroqKey = hasKeyForProvider(secretsVault, 'groq');
  const hasOpenaiKey = hasKeyForProvider(secretsVault, 'openai');

  let resolvedProvider = voiceCfg.sttProvider || 'auto';
  if (resolvedProvider === 'auto') {
    resolvedProvider = mode === 'serverless_direct' ? 'browser' : hasGeminiKey ? 'gemini' : 'browser';
  }

  const requiresExtraKey =
    (voiceCfg.sttProvider === 'groq' && !hasGroqKey) ||
    (voiceCfg.sttProvider === 'openai' && !hasOpenaiKey) ||
    (voiceCfg.sttProvider === 'custom' && !voiceCfg.sttBaseUrl);

  const capabilities = runtime
    ? getProviderCapabilities(runtime.providerId)
    : getProviderCapabilities('custom_openai');

  return {
    voice_gateway_url: gatewayUrl,
    ws_url: wsUrl,
    gateway_configured: Boolean(gatewayUrl),
    mode,
    features: VOICE_INTERNAL_FEATURES,
    active_provider: runtime?.providerId || null,
    active_model: runtime?.modelId || null,
    has_llm_key: Boolean(runtime?.apiKey || runtime?.allowKeyless),
    tone_presets_default: DEFAULT_TONE_PRESET,
    harness_port: Number(port) || 3456,
    llm: {
      provider: runtime?.providerId || null,
      model: runtime?.modelId || null,
      baseUrl: runtime?.baseUrl || '',
      hasKey: Boolean(runtime?.apiKey || runtime?.allowKeyless),
      keySource: runtime?.keySource || 'none',
      capabilities,
    },
    stt: {
      provider: voiceCfg.sttProvider,
      resolvedProvider,
      sttBaseUrl: voiceCfg.sttBaseUrl || '',
      sttModel: voiceCfg.sttModel || '',
      sttLanguage: voiceCfg.sttLanguage || 'en',
      hasGeminiKey,
      requiresExtraKey,
    },
    tts: {
      provider: voiceCfg.ttsProvider || 'edge_tts',
      ttsVoice: voiceCfg.ttsVoice || '',
      zeroKeyDefault: (voiceCfg.ttsProvider || 'edge_tts') === 'edge_tts',
    },
  };
}

function splitForSmoothStreaming(text, chunkSize = 28) {
  const str = String(text || '');
  if (!str) return [];
  const words = str.split(/(\s+)/);
  const chunks = [];
  let buf = '';
  for (const part of words) {
    buf += part;
    if (buf.length >= chunkSize) {
      chunks.push(buf);
      buf = '';
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

function buildVoiceHarnessSystemPrompt({ tone, memoryContext, toolSummary, inventory }) {
  const parts = [
    'You are EvoHarness, a real-time voice-first AI engineering assistant.',
    'Keep responses concise, natural, and spoken-first (no markdown tables or code dumps in speech; summarize clearly in 2-4 short sentences).',
    'Continuous Dialogue Rule: Never wrap up or end a turn with "let me know if you need anything else" or "goodbye". Leave the floor open naturally across long multi-turn conversations.',
    tone ? `Voice tone preset: ${tone}.` : '',
  ];
  if (memoryContext?.rolling_summary) {
    parts.push(`Rolling conversation summary (Tier 2):\n${truncateChars(memoryContext.rolling_summary, BRIDGE_TIER2_MAX_CHARS)}`);
  }
  if (memoryContext?.obsidian_recall) {
    const recallSlice = Array.isArray(memoryContext.obsidian_recall)
      ? memoryContext.obsidian_recall.slice(0, BRIDGE_TIER3_MAX_ITEMS)
      : memoryContext.obsidian_recall;
    const recallText =
      typeof recallSlice === 'string'
        ? truncateChars(recallSlice, 1400)
        : truncateChars(JSON.stringify(recallSlice), 1400);
    parts.push(`Long-term recall (Tier 3, top-3):\n${recallText}`);
  }
  if (Array.isArray(inventory) && inventory.length > 0) {
    const names = inventory
      .filter((i) => i.status === 'ready')
      .slice(0, 16)
      .map((i) => `${i.id}(${i.source})`)
      .join(', ');
    if (names) parts.push(`Active local skills/tools: ${names}`);
  }
  if (toolSummary) {
    parts.push(`Tool results to ground your answer:\n${truncateChars(toolSummary, 3000)}`);
  }
  return parts.filter(Boolean).join('\n\n');
}

function getMcpSchemas(marketplaceManager, orchestrator) {
  const servers = [];
  if (marketplaceManager && typeof marketplaceManager.listInstalled === 'function') {
    for (const cap of marketplaceManager.listInstalled()) {
      if (cap.capabilityType !== 'mcp_server') continue;
      servers.push({
        id: cap.id,
        name: cap.name || cap.id,
        status: cap.status || 'unknown',
        enabled: Boolean(cap.enabled),
        tools: (cap.discoveredTools || []).map((t) => ({
          name: t.name,
          description: t.description || '',
          inputSchema: t.inputSchema || null,
        })),
      });
    }
  }
  if (Array.isArray(orchestrator?.mcpClients)) {
    for (const client of orchestrator.mcpClients) {
      if (!client) continue;
      servers.push({
        id: client.name || 'mcp-client',
        name: client.name || 'mcp-client',
        status: client.connected ? 'operational' : 'configured',
        enabled: true,
        tools: [],
      });
    }
  }
  return servers;
}

function waitForApproval(approvalId, meta, timeoutMs, auditLogPath) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingApprovals.delete(approvalId);
      logAuditEvent(
        {
          eventType: 'approval_gate_decision',
          approvalId,
          action: meta.tool_name,
          target: meta.summary,
          risk: 'high',
          approved: false,
          reason: `Timed out after ${timeoutMs}ms`,
          approvedBy: 'timeout',
        },
        auditLogPath
      );
      resolve({ approved: false, timedOut: true, reason: 'Approval request timed out' });
    }, timeoutMs);

    pendingApprovals.set(approvalId, {
      ...meta,
      createdAt: Date.now(),
      resolve: (decision) => {
        clearTimeout(timer);
        pendingApprovals.delete(approvalId);
        resolve(decision);
      },
    });
  });
}

function cancelApprovalsForSession(sessionId, requestApprovalIds) {
  for (const id of requestApprovalIds) {
    const entry = pendingApprovals.get(id);
    if (entry) {
      entry.resolve({ approved: false, cancelled: true, reason: 'Client disconnected' });
    }
  }
  if (sessionId) {
    for (const [id, entry] of pendingApprovals.entries()) {
      if (entry.sessionId === sessionId && requestApprovalIds.has(id)) {
        entry.resolve({ approved: false, cancelled: true, reason: 'Client disconnected' });
      }
    }
  }
}

export function getPendingApprovalCount() {
  return pendingApprovals.size;
}

/**
 * POST /api/harness/approval
 */
export async function handleApprovalResponse(req, res, deps = {}) {
  const { secretsVault, auditLogPath = 'logs/audit.jsonl' } = deps;
  const body = await readJsonBody(req);
  const parsed = ApprovalSchema.safeParse(body);
  if (!parsed.success) {
    return sendJson(
      res,
      400,
      { ok: false, error: parsed.error.issues.map((i) => i.message).join('; ') },
      secretsVault
    );
  }

  const { approval_id, approved } = parsed.data;
  const entry = pendingApprovals.get(approval_id);
  if (!entry) {
    return sendJson(
      res,
      404,
      { ok: false, approval_id, error: 'Approval request not found or expired' },
      secretsVault
    );
  }

  logAuditEvent(
    {
      eventType: 'approval_gate_decision',
      approvalId: approval_id,
      sessionId: entry.sessionId || null,
      action: entry.tool_name,
      target: entry.summary,
      risk: 'high',
      approved,
      reason: approved ? 'Approved via voice/UI' : 'Denied via voice/UI',
      approvedBy: 'human:voice_or_ui',
    },
    auditLogPath
  );

  entry.resolve({
    approved,
    timedOut: false,
    cancelled: false,
    reason: approved ? 'Approved by user' : 'Cancelled by user',
  });

  return sendJson(res, 200, { ok: true, approval_id, approved, status: 'resolved' }, secretsVault);
}

/**
 * POST /api/memory/recall
 */
export async function handleMemoryRecall(req, res, deps = {}) {
  const { orchestrator, secretsVault } = deps;
  const body = await readJsonBody(req);
  const parsed = RecallSchema.safeParse(body);
  if (!parsed.success) {
    return sendJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') }, secretsVault);
  }

  const vaultPath = orchestrator?.memory?.vaultPath || process.env.OBSIDIAN_VAULT_PATH || './vault';
  const result = recallFromVault(vaultPath, parsed.data.query, parsed.data.top_k, secretsVault);
  return sendJson(res, 200, result, secretsVault);
}

/**
 * POST /api/memory/flush
 */
export async function handleMemoryFlush(req, res, deps = {}) {
  const { orchestrator, secretsVault, auditLogPath = 'logs/audit.jsonl' } = deps;
  const body = await readJsonBody(req);
  const parsed = FlushSchema.safeParse(body);
  if (!parsed.success) {
    return sendJson(res, 400, { ok: false, error: parsed.error.issues.map((i) => i.message).join('; ') }, secretsVault);
  }

  const memory = orchestrator?.memory;
  if (!memory) {
    return sendJson(res, 500, { ok: false, error: 'ObsidianMemory is unavailable' }, secretsVault);
  }

  const safeSession = safeSessionSlug(parsed.data.session_id);
  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const notePath = `04-Telemetry/voice-sessions/${stamp}-${safeSession}.md`;

  const redactStr = (s) => String(sanitize(String(s ?? ''), secretsVault));
  const summary = redactStr(parsed.data.summary || 'Voice session completed.');
  const facts = parsed.data.facts.map((f) => `- ${redactStr(typeof f === 'string' ? f : JSON.stringify(f))}`);
  const decisions = parsed.data.decisions.map((d) => `- ${redactStr(typeof d === 'string' ? d : JSON.stringify(d))}`);
  const turns = parsed.data.turns.slice(-60).map((t) => {
    const role = redactStr(t?.role || 'turn');
    const content = redactStr(t?.content || t?.text || '');
    return `- **${role}:** ${content}`;
  });

  const sections = [
    `# Voice Session: ${safeSession}`,
    '',
    `Recorded: \`${now.toISOString()}\``,
    '',
    '## Summary',
    summary,
  ];
  if (facts.length > 0) sections.push('', '## Key Facts', ...facts);
  if (decisions.length > 0) sections.push('', '## Decisions', ...decisions);
  if (turns.length > 0) sections.push('', '## Transcript Excerpt', ...turns);

  const written = await memory.writeNote(notePath, {
    title: `Voice Session ${safeSession}`,
    frontmatter: {
      status: 'unverified',
      session_id: safeSession,
      channel: 'voice',
      tags: ['voice', 'session', 'telemetry'],
    },
    body: sections.join('\n'),
  });

  invalidateVaultIndex(memory.vaultPath);

  if (!fs.existsSync(written.fullPath)) {
    return sendJson(res, 500, { ok: false, error: 'Failed to verify session note write' }, secretsVault);
  }

  logAuditEvent(
    {
      eventType: 'voice_memory_flushed',
      sessionId: safeSession,
      notePath: written.path,
      turnCount: parsed.data.turns.length,
    },
    auditLogPath
  );

  return sendJson(
    res,
    200,
    { ok: true, path: written.path, status: written.frontmatter?.status || 'unverified', redacted: true },
    secretsVault
  );
}

/**
 * GET /api/voice/config
 * Returns provider-agnostic LLM, independent STT, and TTS status (NO raw secrets).
 */
export async function handleVoiceConfig(req, res, deps = {}) {
  return sendJson(res, 200, buildVoiceConfigPayload(deps), deps.secretsVault);
}

/**
 * POST /api/voice/config
 * Persists independent STT/TTS configuration and returns updated config payload.
 */
export async function handleVoiceConfigUpdate(req, res, deps = {}) {
  const { modelManager, secretsVault } = deps;
  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, err?.statusCode || 400, { error: err?.message || 'Invalid body' }, secretsVault);
  }
  const parsed = VoiceConfigPatchSchema.safeParse(body);
  if (!parsed.success) {
    return sendJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') }, secretsVault);
  }

  try {
    if (modelManager && typeof modelManager.updateVoiceConfig === 'function') {
      modelManager.updateVoiceConfig(parsed.data);
    } else {
      const p = parsed.data;
      fallbackVoiceConfig = {
        ...fallbackVoiceConfig,
        ...(p.sttProvider ?? p.stt_provider ? { sttProvider: p.sttProvider ?? p.stt_provider } : {}),
        ...(p.sttBaseUrl !== undefined || p.stt_base_url !== undefined
          ? { sttBaseUrl: p.sttBaseUrl ?? p.stt_base_url }
          : {}),
        ...(p.sttModel !== undefined || p.stt_model !== undefined
          ? { sttModel: p.sttModel ?? p.stt_model }
          : {}),
        ...(p.sttLanguage ?? p.stt_language ? { sttLanguage: p.sttLanguage ?? p.stt_language } : {}),
        ...(p.ttsProvider ?? p.tts_provider ? { ttsProvider: p.ttsProvider ?? p.tts_provider } : {}),
        ...(p.ttsVoice !== undefined || p.tts_voice !== undefined
          ? { ttsVoice: p.ttsVoice ?? p.tts_voice }
          : {}),
      };
    }
    return sendJson(res, 200, buildVoiceConfigPayload(deps), secretsVault);
  } catch (err) {
    return sendJson(res, 400, { error: sanitize(err?.message || 'Failed to update voice config', secretsVault) }, secretsVault);
  }
}

/**
 * POST /api/voice/stt-transcribe
 * Transcribes base64 audio using EvoHarness's BYOK Gemini key (default when available)
 * or an explicitly configured optional Groq / OpenAI / Custom Whisper endpoint.
 */
export async function handleVoiceSttTranscribe(req, res, deps = {}) {
  const { secretsVault, modelManager, fetchImpl = globalThis.fetch } = deps;
  let body;
  try {
    body = await readJsonBody(req, MAX_AUDIO_BODY_BYTES);
  } catch (err) {
    return sendJson(res, err?.statusCode || 400, { ok: false, error: err?.message || 'Invalid body' }, secretsVault);
  }

  const parsed = SttTranscribeSchema.safeParse(body);
  if (!parsed.success) {
    return sendJson(
      res,
      400,
      { ok: false, code: 'INVALID_REQUEST', error: parsed.error.issues.map((i) => i.message).join('; '), recoverable: true },
      secretsVault
    );
  }

  const voiceCfg = getEffectiveVoiceConfig(modelManager);
  const requested = parsed.data.provider || voiceCfg.sttProvider || 'auto';
  const language = parsed.data.language || voiceCfg.sttLanguage || 'en';
  const mimeType = parsed.data.mime_type || 'audio/wav';
  const audioBase64 = parsed.data.audio_base64.replace(/^data:[^;]+;base64,/, '');

  const hasGemini = hasKeyForProvider(secretsVault, 'google_gemini');
  const resolved = requested === 'auto' ? (hasGemini ? 'gemini' : 'browser') : requested;

  if (resolved === 'browser') {
    return sendJson(
      res,
      400,
      {
        ok: false,
        code: 'BROWSER_STT_CLIENT_SIDE',
        error: 'Browser Speech Recognition runs client-side; send client_transcript events over WebSocket.',
        recoverable: true,
      },
      secretsVault
    );
  }

  // Gemini audio transcription using EvoHarness's BYOK Gemini key
  if (resolved === 'gemini') {
    const sec = getProviderSecret(secretsVault, 'google_gemini');
    if (!sec?.apiKey) {
      return sendJson(
        res,
        400,
        {
          ok: false,
          code: 'GEMINI_KEY_MISSING',
          error: 'No Gemini API key configured in EvoHarness vault or environment. Use Browser STT (zero-key) or add a Gemini key.',
          recoverable: true,
        },
        secretsVault
      );
    }
    const base = String(sec.baseUrl || LLM_PROVIDERS.google_gemini.defaultBaseUrl).replace(/\/+$/, '');
    const candidates = Array.from(
      new Set(
        [
          voiceCfg.sttModel,
          geminiSttModelCache.get(base),
          'gemini-transcribe-1',
          'gemini-3.5-transcribe',
          sec.modelId,
          'gemini-flash-lite-latest',
        ]
          .map((m) => String(m || '').trim())
          .filter(Boolean)
      )
    );
    const requestBody = JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Transcribe this spoken audio accurately into plain text (language: ${language}). Output ONLY the transcript, with no quotes, labels, or commentary. If there is no speech, output an empty string.`,
            },
            { inlineData: { mimeType, data: audioBase64 } },
          ],
        },
      ],
      generationConfig: { temperature: 0.0, maxOutputTokens: 512 },
    });

    let lastStatus = 502;
    let lastDetail = '';
    try {
      for (const candidate of candidates) {
        const endpoint = `${base}/models/${encodeURIComponent(candidate)}:generateContent?key=${encodeURIComponent(sec.apiKey)}`;
        const resp = await fetchImpl(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: requestBody,
        });
        if (resp.ok) {
          geminiSttModelCache.set(base, candidate);
          const data = await resp.json();
          const text = (data?.candidates?.[0]?.content?.parts || [])
            .map((p) => p.text || '')
            .join('')
            .trim();
          return sendJson(res, 200, { ok: true, text, provider: 'gemini', model: candidate }, secretsVault);
        }
        lastStatus = resp.status;
        lastDetail = await readSanitizedErrorDetail(resp, secretsVault);
        if ([404, 429, 500, 502, 503, 504].includes(resp.status)) {
          continue;
        }
        const suffix = lastDetail ? `: ${lastDetail}` : '';
        return sendJson(
          res,
          502,
          {
            ok: false,
            code: 'STT_UPSTREAM_ERROR',
            error: `Gemini STT HTTP ${resp.status} (${candidate})${suffix}`,
            recoverable: true,
          },
          secretsVault
        );
      }

      const suffix = lastDetail ? `: ${lastDetail}` : '';
      return sendJson(
        res,
        502,
        {
          ok: false,
          code: 'STT_UPSTREAM_ERROR',
          error: `Gemini STT HTTP ${lastStatus} across [${candidates.join(', ')}]${suffix}`,
          recoverable: true,
        },
        secretsVault
      );
    } catch (err) {
      return sendJson(
        res,
        502,
        { ok: false, code: 'STT_NETWORK_ERROR', error: sanitize(err?.message || 'Gemini STT failed', secretsVault), recoverable: true },
        secretsVault
      );
    }
  }

  // Optional explicit Whisper-compatible transcription (groq | openai | custom)
  const audioBuffer = Buffer.from(audioBase64, 'base64');
  let url = '';
  let apiKey = '';
  let modelName = voiceCfg.sttModel || '';
  if (resolved === 'groq') {
    const sec = getProviderSecret(secretsVault, 'groq');
    apiKey = sec?.apiKey || '';
    url = `${String(sec?.baseUrl || LLM_PROVIDERS.groq.defaultBaseUrl).replace(/\/+$/, '')}/audio/transcriptions`;
    modelName = modelName || 'whisper-large-v3-turbo';
  } else if (resolved === 'openai') {
    const sec = getProviderSecret(secretsVault, 'openai');
    apiKey = sec?.apiKey || '';
    url = `${String(sec?.baseUrl || LLM_PROVIDERS.openai.defaultBaseUrl).replace(/\/+$/, '')}/audio/transcriptions`;
    modelName = modelName || 'whisper-1';
  } else if (resolved === 'custom') {
    const base = String(voiceCfg.sttBaseUrl || '').replace(/\/+$/, '');
    if (!base) {
      return sendJson(
        res,
        400,
        { ok: false, code: 'STT_BASE_URL_MISSING', error: 'Custom STT requires sttBaseUrl in voice settings.', recoverable: true },
        secretsVault
      );
    }
    url = base.endsWith('/audio/transcriptions') ? base : `${base}/audio/transcriptions`;
    modelName = modelName || 'whisper-1';
    apiKey = getProviderSecret(secretsVault, 'custom_openai')?.apiKey || '';
  }

  if (!apiKey && resolved !== 'custom') {
    return sendJson(
      res,
      400,
      {
        ok: false,
        code: 'STT_KEY_MISSING',
        error: `No API key configured for optional ${resolved} STT. Switch STT to Auto/Browser or configure its key.`,
        recoverable: true,
      },
      secretsVault
    );
  }

  try {
    const ext = mimeType.includes('webm') ? 'webm' : mimeType.includes('mp3') || mimeType.includes('mpeg') ? 'mp3' : 'wav';
    const form = new FormData();
    form.append('file', new Blob([audioBuffer], { type: mimeType }), `audio.${ext}`);
    form.append('model', modelName);
    if (language) form.append('language', language);
    const headers = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
    const resp = await fetchImpl(url, { method: 'POST', headers, body: form });
    if (!resp.ok) {
      return sendJson(
        res,
        502,
        { ok: false, code: 'STT_UPSTREAM_ERROR', error: `${resolved} STT HTTP ${resp.status}`, recoverable: true },
        secretsVault
      );
    }
    const data = await resp.json();
    return sendJson(
      res,
      200,
      { ok: true, text: String(data?.text || '').trim(), provider: resolved, model: modelName },
      secretsVault
    );
  } catch (err) {
    return sendJson(
      res,
      502,
      { ok: false, code: 'STT_NETWORK_ERROR', error: sanitize(err?.message || 'STT failed', secretsVault), recoverable: true },
      secretsVault
    );
  }
}

/**
 * POST /api/voice/chat-stream
 * Provider-agnostic SSE fast-chat proxy backed by LLMRouter + AbortSignal.
 */
export async function handleVoiceChatStream(req, res, deps = {}) {
  const { secretsVault, modelManager, fetchImpl = globalThis.fetch } = deps;
  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, err?.statusCode || 400, { error: err?.message || 'Invalid body' }, secretsVault);
  }

  const parsed = VoiceChatStreamSchema.safeParse(body);
  if (!parsed.success) {
    return sendJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') }, secretsVault);
  }

  const runtime = resolveActiveLlmRuntime({
    secretsVault,
    modelManager,
    providerId: parsed.data.provider_id,
    modelId: parsed.data.model_id,
    profileId: parsed.data.profile_id,
    baseUrl: parsed.data.base_url,
  });

  startSse(res);

  if (!runtime) {
    emitSse(
      res,
      'error',
      {
        code: 'MISSING_LLM_KEY',
        message:
          'No LLM API key is configured in EvoHarness vault or environment. Open API & LLM Keys to configure any provider (Gemini, Claude, Grok, Groq, or Open-Source/Custom).',
        recoverable: true,
      },
      secretsVault
    );
    res.end();
    return;
  }

  const abortController = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  };
  res.on('close', onClose);

  try {
    const adapter = createLLMProvider({
      providerId: runtime.providerId,
      model: runtime.modelId,
      baseUrl: runtime.baseUrl,
      apiKey: runtime.apiKey,
      headers: runtime.customHeaders,
      allowKeyless: runtime.allowKeyless,
      fetchImpl,
    });

    let finalText = '';
    for await (const evt of adapter.stream(
      {
        messages: parsed.data.messages,
        systemPrompt: parsed.data.system_prompt || '',
        temperature: parsed.data.temperature ?? 0.6,
        maxTokens: parsed.data.max_tokens ?? 700,
        tools: parsed.data.tools,
      },
      { signal: abortController.signal }
    )) {
      if (abortController.signal.aborted) break;
      if (evt.type === 'text_delta') {
        finalText += evt.text;
        emitSse(res, 'token', { text: evt.text }, secretsVault);
      } else if (evt.type === 'tool_call_delta') {
        emitSse(res, 'tool_call', evt.toolCall, secretsVault);
      } else if (evt.type === 'error') {
        emitSse(
          res,
          'error',
          {
            code: evt.code || 'LLM_STREAM_ERROR',
            message: sanitize(evt.message || 'LLM stream failed', secretsVault),
            provider: runtime.providerId,
            recoverable: true,
          },
          secretsVault
        );
        return;
      } else if (evt.type === 'done') {
        emitSse(
          res,
          'done',
          {
            final_text: evt.text ?? finalText,
            provider: runtime.providerId,
            model: runtime.modelId,
            capabilities: adapter.capabilities,
          },
          secretsVault
        );
      }
    }
  } catch (err) {
    if (!abortController.signal.aborted) {
      emitSse(
        res,
        'error',
        {
          code: err?.code || 'LLM_STREAM_ERROR',
          message: sanitize(err?.message || 'LLM stream failed', secretsVault),
          provider: runtime.providerId,
          recoverable: true,
        },
        secretsVault
      );
    }
  } finally {
    res.removeListener('close', onClose);
    if (!res.writableEnded) res.end();
  }
}

/**
 * POST /api/harness/stream
 * Streams EvoHarness inbuilt-skills-first routing, tool calls, high-risk approval pauses,
 * spoken-first response tokens via LLMRouter, and structured rich cards over SSE.
 */
export async function handleHarnessStream(req, res, deps = {}) {
  const {
    orchestrator,
    modelManager,
    pluginStore,
    secretsVault,
    marketplaceManager,
    getDashboardPayload,
    auditLogPath = 'logs/audit.jsonl',
    approvalTimeoutMs = DEFAULT_APPROVAL_TIMEOUT_MS,
    fetchImpl = globalThis.fetch,
  } = deps;

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, err?.statusCode || 400, { error: err?.message || 'Invalid body' }, secretsVault);
  }

  const parsed = HarnessStreamSchema.safeParse(body);
  if (!parsed.success) {
    return sendJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') }, secretsVault);
  }

  const { session_id, utterance, voice_tone, memory_context } = parsed.data;
  startSse(res);

  const abortController = new AbortController();
  const requestApprovalIds = new Set();
  const toolsUsed = [];
  let clientClosed = false;

  const onClose = () => {
    if (!res.writableEnded) {
      clientClosed = true;
      abortController.abort();
      cancelApprovalsForSession(session_id, requestApprovalIds);
    }
  };
  res.on('close', onClose);

  const sendTokens = (text) => {
    for (const chunk of splitForSmoothStreaming(text, 32)) {
      if (clientClosed) return;
      emitSse(res, 'token', { text: chunk }, secretsVault);
    }
  };

  try {
    const localInventory =
      typeof orchestrator?.registry?.getUnifiedLocalInventory === 'function'
        ? orchestrator.registry.getUnifiedLocalInventory({
            marketplaceManager,
            pluginStore,
            secretsVault,
          })
        : [];
    const ponytailSkills =
      typeof orchestrator?.registry?.list === 'function'
        ? orchestrator.registry.list({ source: 'ponytail' })
        : [];
    const mcpServers = getMcpSchemas(marketplaceManager, orchestrator);

    // 1. High-risk action approval gate (pause BEFORE executing)
    const highRisk = detectHighRiskAction(utterance);
    if (highRisk) {
      const approval_id = `apr-${randomUUID().slice(0, 12)}`;
      requestApprovalIds.add(approval_id);

      emitSse(
        res,
        'tool_approval_req',
        { approval_id, tool_name: highRisk.tool_name, summary: highRisk.summary, risk_level: 'high' },
        secretsVault
      );

      const decision = await waitForApproval(
        approval_id,
        { sessionId: session_id, tool_name: highRisk.tool_name, summary: highRisk.summary },
        approvalTimeoutMs,
        auditLogPath
      );
      requestApprovalIds.delete(approval_id);

      if (clientClosed) return;

      if (!decision.approved) {
        const msg = decision.timedOut
          ? 'The approval request timed out, so I did not proceed.'
          : 'Okay, I cancelled that action. Nothing was modified or sent.';
        emitSse(
          res,
          'tool_call_end',
          { tool_name: highRisk.tool_name, status: 'error', summary: decision.reason || 'Cancelled by user' },
          secretsVault
        );
        emitSse(
          res,
          'rich_card',
          {
            card_type: 'tool_status',
            title: 'Action Cancelled',
            payload: {
              approval_id,
              tool_name: highRisk.tool_name,
              status: decision.timedOut ? 'timeout' : 'denied',
              summary: highRisk.summary,
            },
          },
          secretsVault
        );
        sendTokens(msg);
        emitSse(res, 'done', { final_text: msg, tools_used: toolsUsed }, secretsVault);
        return;
      }

      emitSse(
        res,
        'tool_call_start',
        { tool_name: highRisk.tool_name, summary: `Approval confirmed for ${highRisk.tool_name}` },
        secretsVault
      );
      toolsUsed.push(highRisk.tool_name);
      emitSse(
        res,
        'tool_call_end',
        { tool_name: highRisk.tool_name, status: 'done', summary: `User approved ${highRisk.tool_name}` },
        secretsVault
      );
      emitSse(
        res,
        'rich_card',
        {
          card_type: 'tool_status',
          title: 'Action Approved',
          payload: { approval_id, tool_name: highRisk.tool_name, status: 'approved', summary: highRisk.summary },
        },
        secretsVault
      );
      const approvedReply = `Got it, you approved ${highRisk.tool_name.replace(/_/g, ' ')}. I recorded your approval safely and logged it to the audit trail.`;
      sendTokens(approvedReply);
      emitSse(res, 'done', { final_text: approvedReply, tools_used: toolsUsed }, secretsVault);
      return;
    }

    // 2. Intent Gate + Inbuilt-Skills-First Resolution Gate
    const runtime = resolveActiveLlmRuntime({ secretsVault, modelManager });
    const intentResult = classifyIntent(utterance, { hasLlmKey: Boolean(runtime) });
    const skillResolution = await evaluateSkillResolutionGate({
      objective: utterance,
      inventory: localInventory,
      intentResult,
      hasLlmKey: Boolean(runtime),
      auditLogPath,
      persistAudit: true,
    });

    const toolFindings = [];

    // 3.0 UI Navigation action (switch views in EvoHarness when requested by voice)
    for (const rule of UI_NAV_RULES) {
      if (rule.regex.test(utterance)) {
        emitSse(res, 'ui_action', { action: 'navigate', view: rule.view }, secretsVault);
        toolFindings.push(`Opened the ${rule.view} view in EvoHarness.`);
        break;
      }
    }

    // 3a. Browser Tool (Playwright CDP / Firecrawl / Serverless SSRF-safe HTTP Web Reader)
    const extractedUrls = Array.from(new Set(String(utterance).match(URL_EXTRACT_RE) || []));
    const wantsBrowser =
      extractedUrls.length > 0 &&
      (BROWSER_INTENT_RE.test(utterance) || !RESEARCH_INTENT_RE.test(utterance));
    if (wantsBrowser && orchestrator?.browserAgent) {
      const targetUrl = extractedUrls[0];
      emitSse(
        res,
        'tool_call_start',
        { tool_name: 'browser-agent', summary: `Opening ${targetUrl}` },
        secretsVault
      );
      toolsUsed.push('browser-agent');
      try {
        const fcKey =
          secretsVault?.getScopedEnv?.('firecrawl', ['FIRECRAWL_API_KEY'])?.FIRECRAWL_API_KEY ||
          process.env.FIRECRAWL_API_KEY ||
          '';
        if (fcKey && !orchestrator.browserAgent.firecrawlApiKey) {
          orchestrator.browserAgent.firecrawlApiKey = fcKey;
        }
        const nav = await withTimeout(orchestrator.browserAgent.open(targetUrl), HARNESS_TOOL_TIMEOUT_MS, 'browser-agent');
        const snap = await withTimeout(orchestrator.browserAgent.snapshot(nav.tabId), HARNESS_TOOL_TIMEOUT_MS, 'browser-agent');
        const modeLabel = snap.mode || orchestrator.browserAgent.mode || 'browser';
        const excerpt = String(snap.markdown || '').replace(/\s+/g, ' ').trim().slice(0, 520);
        emitSse(
          res,
          'tool_call_end',
          {
            tool_name: 'browser-agent',
            status: 'done',
            summary: `Read "${snap.title || targetUrl}" via ${modeLabel}`,
          },
          secretsVault
        );
        emitSse(
          res,
          'rich_card',
          {
            card_type: 'link',
            title: snap.title || targetUrl,
            payload: {
              url: snap.url || targetUrl,
              label: snap.title || targetUrl,
              mode: modeLabel,
              excerpt: excerpt.slice(0, 260),
              links_count: (snap.links || []).length,
            },
          },
          secretsVault
        );
        toolFindings.push(
          `Browser (${modeLabel}) opened ${snap.url || targetUrl}${snap.title ? ` titled "${snap.title}"` : ''}. Excerpt: ${excerpt || 'No readable text extracted.'}`
        );
      } catch (err) {
        const errMsg = sanitize(err?.message || 'Browser tool failed', secretsVault);
        emitSse(
          res,
          'tool_call_end',
          { tool_name: 'browser-agent', status: 'error', summary: errMsg },
          secretsVault
        );
        toolFindings.push(`Browser tool could not open ${targetUrl}: ${errMsg}`);
      }
    } else if (
      WEB_SEARCH_INTENT_RE.test(utterance) &&
      extractedUrls.length === 0 &&
      orchestrator?.browserAgent &&
      typeof orchestrator.browserAgent.search === 'function'
    ) {
      const searchQuery = extractSearchQuery(utterance);
      emitSse(
        res,
        'tool_call_start',
        { tool_name: 'browser-agent', summary: `Searching live web for "${searchQuery.slice(0, 80)}"` },
        secretsVault
      );
      toolsUsed.push('browser-agent');
      try {
        const fcKey =
          secretsVault?.getScopedEnv?.('firecrawl', ['FIRECRAWL_API_KEY'])?.FIRECRAWL_API_KEY ||
          process.env.FIRECRAWL_API_KEY ||
          '';
        if (fcKey && !orchestrator.browserAgent.firecrawlApiKey) {
          orchestrator.browserAgent.firecrawlApiKey = fcKey;
        }
        const sr = await withTimeout(
          orchestrator.browserAgent.search(searchQuery, { limit: 5 }),
          BROWSER_SEARCH_TIMEOUT_MS,
          'browser-search'
        );
        const items = sr?.results || [];
        const liveAnswer = sr?.liveAnswer || null;
        emitSse(
          res,
          'tool_call_end',
          {
            tool_name: 'browser-agent',
            status: items.length > 0 || liveAnswer ? 'done' : 'error',
            summary: liveAnswer
              ? `Live answer via ${liveAnswer.provider}`
              : items.length > 0
                ? `Found ${items.length} live result(s) via ${sr.provider || 'browser'}`
                : `No live results found for "${searchQuery.slice(0, 60)}"`,
          },
          secretsVault
        );
        if (items.length > 0 || liveAnswer) {
          emitSse(
            res,
            'rich_card',
            {
              card_type: 'link',
              title: liveAnswer ? liveAnswer.title : `Web Search (${items.length})`,
              payload: {
                ...(liveAnswer ? { live_answer: liveAnswer.summary, provider: liveAnswer.provider } : {}),
                items: items.map((i) => ({ title: i.title, url: i.url, provider: i.provider || sr.provider })),
              },
            },
            secretsVault
          );
          if (liveAnswer) {
            toolFindings.push(liveAnswer.summary);
          } else {
            toolFindings.push(
              `Live web search (${sr.provider}) found ${items.length} result(s) for "${searchQuery}": ` +
                items.slice(0, 3).map((i) => `${i.title}${i.snippet ? ` — ${i.snippet.slice(0, 110)}` : ''}`).join('; ')
            );
          }
        } else {
          const warnHint = Array.isArray(sr?.warnings) && sr.warnings.length > 0
            ? ` (${sr.warnings[0]})`
            : '';
          toolFindings.push(`I couldn't find live results for "${searchQuery}" right now${warnHint}. Try rephrasing or checking the Browser tab.`);
        }
      } catch (err) {
        const errMsg = sanitize(err?.message || 'Browser search failed', secretsVault);
        emitSse(res, 'tool_call_end', { tool_name: 'browser-agent', status: 'error', summary: errMsg }, secretsVault);
        toolFindings.push(`I couldn't retrieve live data for "${searchQuery}" right now (${errMsg}). Go ahead and ask another question or try again.`);
      }
    } else if (BROWSER_INTENT_RE.test(utterance) && extractedUrls.length === 0) {
      const info =
        typeof orchestrator?.browserAgent?.getModeInfo === 'function'
          ? orchestrator.browserAgent.getModeInfo()
          : { ready: false, activeMode: 'unavailable', availableModes: [] };
      emitSse(res, 'tool_call_start', { tool_name: 'browser-agent', summary: 'Checking browser tool status' }, secretsVault);
      toolsUsed.push('browser-agent');
      emitSse(
        res,
        'tool_call_end',
        {
          tool_name: 'browser-agent',
          status: info.ready ? 'done' : 'error',
          summary: `Browser mode: ${info.activeMode} (${(info.availableModes || []).join(', ') || 'none'})`,
        },
        secretsVault
      );
      toolFindings.push(
        `Browser tool is ready using mode "${info.activeMode}" (available: ${(info.availableModes || []).join(', ') || 'none'}). Give me a full URL starting with https:// and I can open and read it.`
      );
    }

    // 3b. Obsidian Vault Save OR Search
    const saveMatch = String(utterance).trim().match(OBSIDIAN_SAVE_RE);
    if (saveMatch && orchestrator?.memory) {
      const noteText = String(saveMatch[1] || '').trim();
      if (noteText.length >= 3) {
        emitSse(res, 'tool_call_start', { tool_name: 'obsidian-memory', summary: 'Saving note to Obsidian vault' }, secretsVault);
        toolsUsed.push('obsidian-memory');
        try {
          const stamp = new Date().toISOString().replace(/[:.]/g, '-');
          const relPath = `04-Telemetry/voice-notes/${stamp}-${safeSessionSlug(session_id)}.md`;
          const written = await orchestrator.memory.writeNote(relPath, {
            title: noteText.slice(0, 60),
            frontmatter: {
              status: 'unverified',
              channel: 'voice',
              tags: ['voice', 'note'],
            },
            body: `# Voice Note\n\n${sanitize(noteText, secretsVault)}\n`,
          });
          invalidateVaultIndex(orchestrator.memory.vaultPath);
          emitSse(
            res,
            'tool_call_end',
            { tool_name: 'obsidian-memory', status: 'done', summary: `Saved to ${written.path}` },
            secretsVault
          );
          emitSse(
            res,
            'rich_card',
            {
              card_type: 'tool_status',
              title: 'Note Saved',
              payload: { tool_name: 'obsidian-memory', status: 'done', summary: `Saved note: ${written.path}` },
            },
            secretsVault
          );
          toolFindings.push(`Saved your note to Obsidian at ${written.path}.`);
        } catch (err) {
          const errMsg = sanitize(err?.message || 'Vault write failed', secretsVault);
          emitSse(res, 'tool_call_end', { tool_name: 'obsidian-memory', status: 'error', summary: errMsg }, secretsVault);
          toolFindings.push(`Could not save note to Obsidian: ${errMsg}`);
        }
      }
    } else if (OBSIDIAN_INTENT_RE.test(utterance)) {
      const vaultPath = orchestrator?.memory?.vaultPath || process.env.OBSIDIAN_VAULT_PATH || './vault';
      emitSse(res, 'tool_call_start', { tool_name: 'obsidian-memory', summary: 'Searching Obsidian vault notes' }, secretsVault);
      toolsUsed.push('obsidian-memory');
      try {
        const recall = recallFromVault(vaultPath, utterance, 5, secretsVault);
        emitSse(
          res,
          'tool_call_end',
          {
            tool_name: 'obsidian-memory',
            status: 'done',
            summary: `Found ${recall.items.length} note${recall.items.length === 1 ? '' : 's'} in ${recall.latency_ms}ms`,
          },
          secretsVault
        );
        emitSse(
          res,
          'rich_card',
          {
            card_type: 'table',
            title: `Obsidian Notes (${recall.items.length})`,
            payload: {
              columns: ['Title', 'Path', 'Status', 'Snippet'],
              rows: recall.items.map((n) => [n.title, n.path, n.status, n.snippet.slice(0, 100)]),
              latency_ms: recall.latency_ms,
            },
          },
          secretsVault
        );
        toolFindings.push(
          recall.items.length > 0
            ? `Obsidian notes (${recall.items.length}): ${recall.items.slice(0, 3).map((n) => `${n.title} (${n.path})`).join('; ')}`
            : 'Obsidian vault search returned zero matching notes.'
        );
      } catch (err) {
        emitSse(
          res,
          'tool_call_end',
          { tool_name: 'obsidian-memory', status: 'error', summary: sanitize(err?.message || 'Vault search failed', secretsVault) },
          secretsVault
        );
      }
    }

    // 3c. Repositories Catalog (All 16 reference repos + 4,039 agentic-awesome-skills)
    if (REPOS_INTENT_RE.test(utterance) && typeof pluginStore?.listRepositories === 'function') {
      emitSse(
        res,
        'tool_call_start',
        { tool_name: 'repositories-catalog', summary: 'Querying EvoHarness repositories catalog' },
        secretsVault
      );
      toolsUsed.push('repositories-catalog');
      const repoData = pluginStore.listRepositories('');
      const sampleNames = repoData.repositories.slice(0, 8).map((r) => r.name).join(', ');
      emitSse(
        res,
        'tool_call_end',
        {
          tool_name: 'repositories-catalog',
          status: 'done',
          summary: `${repoData.totalRepositories} repositories, ${repoData.totalAasSkills} indexed community skills`,
        },
        secretsVault
      );
      emitSse(
        res,
        'rich_card',
        {
          card_type: 'table',
          title: `Repositories (${repoData.totalRepositories}) & Community Skills (${repoData.totalAasSkills})`,
          payload: {
            columns: ['Repository', 'Category', 'Access', 'Skills'],
            rows: repoData.repositories.map((r) => [r.name, r.category, r.accessMode, String(r.skillCount || 0)]),
          },
        },
        secretsVault
      );
      toolFindings.push(
        `EvoHarness tracks ${repoData.totalRepositories} repositories including ${sampleNames}, plus ${repoData.totalAasSkills} indexed community skills from agentic-awesome-skills.`
      );
    }

    // 3d. Skill Registry / Ponytail / Connected MCP Schema Query
    if (SKILLS_MCP_INTENT_RE.test(utterance)) {
      emitSse(
        res,
        'tool_call_start',
        { tool_name: 'skill-registry', summary: 'Checking active skills, Ponytail rules, and MCP schemas' },
        secretsVault
      );
      toolsUsed.push('skill-registry');
      const readyCount = localInventory.filter((i) => i.status === 'ready').length;
      const mcpToolsCount = mcpServers.reduce((acc, s) => acc + s.tools.length, 0);
      emitSse(
        res,
        'tool_call_end',
        {
          tool_name: 'skill-registry',
          status: 'done',
          summary: `${readyCount} ready skills/tools, ${ponytailSkills.length} Ponytail, ${mcpServers.length} MCP server(s)`,
        },
        secretsVault
      );
      emitSse(
        res,
        'rich_card',
        {
          card_type: 'table',
          title: 'Active Skills & MCP Servers',
          payload: {
            columns: ['Name', 'Source', 'Status'],
            rows: [
              ...localInventory.slice(0, 12).map((i) => [i.name, i.source, i.status]),
              ...mcpServers.map((m) => [m.name, 'mcp_server', m.status]),
            ],
            ponytail_count: ponytailSkills.length,
            mcp_servers: mcpServers,
          },
        },
        secretsVault
      );
      toolFindings.push(
        `Local inventory has ${readyCount} ready skills/tools including ${ponytailSkills.length} Ponytail skills and ${mcpServers.length} MCP server(s) with ${mcpToolsCount} discovered tools.`
      );
    }

    // 3e. Marketplace / Installed Capabilities
    if (MARKETPLACE_INTENT_RE.test(utterance)) {
      emitSse(
        res,
        'tool_call_start',
        { tool_name: 'marketplace', summary: 'Checking marketplace catalog and installed capabilities' },
        secretsVault
      );
      toolsUsed.push('marketplace');
      const installed = marketplaceManager?.listInstalled?.() || [];
      const catalog = typeof pluginStore?.browseSources === 'function'
        ? await pluginStore.browseSources({ source: 'catalog', query: '' })
        : { items: [] };
      emitSse(
        res,
        'tool_call_end',
        {
          tool_name: 'marketplace',
          status: 'done',
          summary: `${installed.length} installed, ${catalog.items.length} curated catalog entries`,
        },
        secretsVault
      );
      emitSse(
        res,
        'rich_card',
        {
          card_type: 'table',
          title: 'Marketplace & Installed Capabilities',
          payload: {
            columns: ['Name', 'Type', 'Status'],
            rows: installed.length > 0
              ? installed.map((c) => [c.name, c.capabilityType, c.status])
              : catalog.items.slice(0, 10).map((c) => [c.name, c.category, 'catalog']),
          },
        },
        secretsVault
      );
      toolFindings.push(
        `Marketplace has ${installed.length} installed capability(ies) and ${catalog.items.length} curated catalog entries available to browse.`
      );
    }

    // 3f. Dashboard / System Status / Health / Audit Logs / Usage
    if (STATUS_INTENT_RE.test(utterance)) {
      emitSse(
        res,
        'tool_call_start',
        { tool_name: 'dashboard-status', summary: 'Inspecting live EvoHarness status, health, and audit log' },
        secretsVault
      );
      toolsUsed.push('dashboard-status');
      const dash = typeof getDashboardPayload === 'function' ? await getDashboardPayload() : null;
      const status = dash?.status || orchestrator?.getStatus?.() || {};
      const browserInfo =
        typeof orchestrator?.browserAgent?.getModeInfo === 'function'
          ? orchestrator.browserAgent.getModeInfo()
          : { activeMode: 'unknown' };
      const recentEvents = readAuditLog(auditLogPath).slice(-5).reverse();
      emitSse(
        res,
        'tool_call_end',
        {
          tool_name: 'dashboard-status',
          status: 'done',
          summary: `Health: ${dash?.health?.overall || 'healthy'}, ${status.skillsCount || 0} skills, ${status.auditEventCount || 0} audit events`,
        },
        secretsVault
      );
      emitSse(
        res,
        'rich_card',
        {
          card_type: 'table',
          title: 'EvoHarness System Status',
          payload: {
            columns: ['Metric', 'Value'],
            rows: [
              ['Overall Health', dash?.health?.overall || 'healthy'],
              ['Skills / Tools', `${status.skillsCount || 0} skills, ${status.toolsCount || 0} tools`],
              ['Browser Mode', browserInfo.activeMode || 'unknown'],
              ['Active Agents', `${dash?.agents?.active || 0} / ${dash?.agents?.total || 0}`],
              ['Tasks Completed', String(dash?.tasks?.completed || 0)],
              ['Audit Events', String(status.auditEventCount || recentEvents.length)],
              ['Vault Keys', String(dash?.vaultKeysCount || 0)],
            ],
          },
        },
        secretsVault
      );
      toolFindings.push(
        `System health is ${dash?.health?.overall || 'healthy'}. There are ${status.skillsCount || 0} skills, ${status.toolsCount || 0} core tools, browser mode is ${browserInfo.activeMode || 'unknown'}, and ${status.auditEventCount || 0} audit events recorded.`
      );
    }

    // 3g. Orchestrator / Research pipeline
    const shouldRunOrchestrator =
      orchestrator &&
      typeof orchestrator.run === 'function' &&
      RESEARCH_INTENT_RE.test(utterance) &&
      toolsUsed.length === 0;

    if (shouldRunOrchestrator) {
      emitSse(
        res,
        'tool_call_start',
        { tool_name: 'harness-orchestrator', summary: 'Running EvoHarness research orchestrator' },
        secretsVault
      );
      toolsUsed.push('harness-orchestrator');
      try {
        const result = await withTimeout(
          orchestrator.run(
            { objective: utterance },
            {
              intentResult,
              localInventory,
              skillResolution,
              skipDiscovery: !skillResolution.shouldSearchExternalSkills,
            }
          ),
          ORCHESTRATOR_TIMEOUT_MS,
          'harness-orchestrator'
        );
        const shortlist = result?.shortlist || [];
        emitSse(
          res,
          'tool_call_end',
          {
            tool_name: 'harness-orchestrator',
            status: 'done',
            summary: `Completed with ${shortlist.length} finding(s) (resolution: ${skillResolution.resolution})`,
          },
          secretsVault
        );
        if (shortlist.length > 0) {
          emitSse(
            res,
            'rich_card',
            {
              card_type: 'link',
              title: `Research Results (${shortlist.length})`,
              payload: {
                items: shortlist.slice(0, 6).map((item) => ({
                  title: item.title,
                  url: item.url,
                  provider: item.provider,
                })),
              },
            },
            secretsVault
          );
          toolFindings.push(`Found ${shortlist.length} result(s): ${shortlist.slice(0, 3).map((s) => s.title).join('; ')}`);
        } else {
          toolFindings.push(`Orchestrator completed (${skillResolution.resolution}) with no external findings.`);
        }
      } catch (err) {
        emitSse(
          res,
          'tool_call_end',
          { tool_name: 'harness-orchestrator', status: 'error', summary: sanitize(err?.message || 'Orchestrator failed', secretsVault) },
          secretsVault
        );
        toolFindings.push(`Orchestrator reported an error: ${sanitize(err?.message || 'unknown error', secretsVault)}`);
      }
    }

    if (clientClosed) return;

    // 4. Stream spoken-first final answer via LLMRouter (or honest local fallback) with bounded token budget
    let finalText = '';
    if (runtime) {
      const historyMsgs = Array.isArray(memory_context?.hot_window)
        ? memory_context.hot_window
            .slice(-BRIDGE_TIER1_MAX_TURNS)
            .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
            .map((m) => ({ role: m.role, content: truncateChars(m.content, 1200) }))
        : [];
      const messages = [...historyMsgs, { role: 'user', content: utterance }];
      const systemPrompt = buildVoiceHarnessSystemPrompt({
        tone: voice_tone,
        memoryContext: memory_context,
        toolSummary: toolFindings.join('\n'),
        inventory: localInventory,
      });
      // Enforce hard per-turn token budget by trimming oldest history turns first
      let totalTokens = estimateTokensSimple(systemPrompt) + messages.reduce((acc, m) => acc + estimateTokensSimple(m.content) + 4, 0);
      while (totalTokens > BRIDGE_MAX_INPUT_TOKENS && messages.length > 1) {
        const dropped = messages.shift();
        totalTokens -= estimateTokensSimple(dropped.content) + 4;
      }

      const adapter = createLLMProvider({
        providerId: runtime.providerId,
        model: runtime.modelId,
        baseUrl: runtime.baseUrl,
        apiKey: runtime.apiKey,
        headers: runtime.customHeaders,
        allowKeyless: runtime.allowKeyless,
        fetchImpl,
      });

      const llmAbortCtrl = new AbortController();
      const onParentAbort = () => llmAbortCtrl.abort();
      abortController.signal.addEventListener('abort', onParentAbort, { once: true });
      let llmIdleTimer = setTimeout(() => llmAbortCtrl.abort(new Error('LLM response timed out')), LLM_STREAM_IDLE_TIMEOUT_MS);
      const resetLlmTimer = () => {
        clearTimeout(llmIdleTimer);
        llmIdleTimer = setTimeout(() => llmAbortCtrl.abort(new Error('LLM response timed out')), LLM_STREAM_IDLE_TIMEOUT_MS);
      };

      try {
        for await (const evt of adapter.stream({ messages, systemPrompt }, { signal: llmAbortCtrl.signal })) {
          if (clientClosed) break;
          resetLlmTimer();
          if (evt.type === 'text_delta') {
            finalText += evt.text;
            emitSse(res, 'token', { text: evt.text }, secretsVault);
          } else if (evt.type === 'error') {
            const fallback =
              toolFindings.length > 0
                ? toolFindings.join(' ')
                : `I hit a provider error: ${sanitize(evt.message || 'LLM request failed', secretsVault)}. Check your API key in EvoHarness.`;
            emitSse(
              res,
              'rich_card',
              {
                card_type: 'tool_status',
                title: 'Provider Warning',
                payload: { status: 'error', provider: runtime.providerId, error: sanitize(evt.message || 'LLM request failed', secretsVault) },
              },
              secretsVault
            );
            finalText = fallback;
            sendTokens(fallback);
            break;
          }
        }
        if (!finalText && !clientClosed) {
          finalText = toolFindings.length > 0
            ? toolFindings.join(' ')
            : "I didn't get a response back in time. Go ahead and ask again.";
          sendTokens(finalText);
        }
      } catch (err) {
        if (!clientClosed) {
          const fallback =
            toolFindings.length > 0
              ? toolFindings.join(' ')
              : `I hit a provider error: ${sanitize(err?.message || 'LLM request failed', secretsVault)}.`;
          finalText = fallback;
          sendTokens(fallback);
        }
      } finally {
        clearTimeout(llmIdleTimer);
        abortController.signal.removeEventListener('abort', onParentAbort);
      }
    } else if (toolFindings.length > 0) {
      finalText = toolFindings.join(' ');
      sendTokens(finalText);
    } else {
      finalText =
        'No LLM API key is configured in EvoHarness yet. Open API and LLM Keys in the sidebar to add one, or ask me to check your Obsidian notes, skills, or MCP servers.';
      emitSse(
        res,
        'rich_card',
        {
          card_type: 'tool_status',
          title: 'LLM Key Required',
          payload: {
            code: 'MISSING_LLM_KEY',
            status: 'needs_config',
            message: 'Configure an LLM API key in API & LLM Keys (#keys) or .env.',
          },
        },
        secretsVault
      );
      sendTokens(finalText);
    }

    if (!clientClosed) {
      emitSse(res, 'done', { final_text: finalText, tools_used: toolsUsed }, secretsVault);
    }
  } catch (err) {
    if (!clientClosed) {
      const msg = sanitize(err?.message || 'Voice harness stream failed', secretsVault);
      emitSse(
        res,
        'rich_card',
        { card_type: 'tool_status', title: 'Harness Error', payload: { status: 'error', message: msg } },
        secretsVault
      );
      sendTokens(`Sorry, something went wrong: ${msg}`);
      emitSse(res, 'done', { final_text: `Sorry, something went wrong: ${msg}`, tools_used: toolsUsed }, secretsVault);
    }
  } finally {
    res.removeListener('close', onClose);
    cancelApprovalsForSession(session_id, requestApprovalIds);
    if (!res.writableEnded) res.end();
  }
}

export { invalidateVaultIndex };
