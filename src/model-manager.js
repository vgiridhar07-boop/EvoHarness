import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { logAuditEvent, redactSecrets } from './security.js';

export const DEFAULT_MODELS_CONFIG_PATH = 'models.config.json';
export const DEFAULT_USAGE_LOG_PATH = 'logs/usage.jsonl';
export const DEFAULT_PROBE_TIMEOUT_MS = 800;

const SafeHttpUrlSchema = z
  .string()
  .url()
  .refine((val) => {
    const proto = new URL(val).protocol;
    return proto === 'http:' || proto === 'https:';
  }, 'Only http: and https: URLs are allowed');

export const CustomModelInputSchema = z.object({
  id: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-_]{1,63}$/)
    .optional(),
  name: z.string().min(1).max(100),
  modelId: z.string().min(1).max(160),
  providerType: z.enum(['local', 'cloud', 'openai-compatible', 'ollama', 'anthropic', 'gemini']),
  baseUrl: SafeHttpUrlSchema,
  apiKeyEnv: z
    .string()
    .regex(/^[A-Z][A-Z0-9_]{1,63}$/, 'apiKeyEnv must be an environment variable name (e.g. OPENAI_API_KEY), never a raw key')
    .optional()
    .or(z.literal('')),
  contextWindow: z.number().int().positive().max(2_000_000).default(128000),
});

export const UsageLimitsSchema = z.object({
  dailyRequests: z.number().int().positive().default(500),
  dailyTokens: z.number().int().positive().default(1_000_000),
});

const CLOUD_MODEL_PRESETS = [
  {
    id: 'anthropic:claude-sonnet-4-20250514',
    name: 'Claude Sonnet 4',
    modelId: 'claude-sonnet-4-20250514',
    providerType: 'anthropic',
    source: 'cloud',
    baseUrl: 'https://api.anthropic.com/v1/messages',
    apiKeyEnv: 'ANTHROPIC_API_KEY',
    contextWindow: 200000,
  },
  {
    id: 'openai:gpt-4o',
    name: 'GPT-4o',
    modelId: 'gpt-4o',
    providerType: 'openai-compatible',
    source: 'cloud',
    baseUrl: 'https://api.openai.com/v1/chat/completions',
    apiKeyEnv: 'OPENAI_API_KEY',
    contextWindow: 128000,
  },
  {
    id: 'gemini:gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash-Lite',
    modelId: 'gemini-3.5-flash-lite',
    providerType: 'gemini',
    source: 'cloud',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    apiKeyEnv: 'GEMINI_API_KEY',
    contextWindow: 1000000,
  },
  {
    id: 'openrouter:auto',
    name: 'OpenRouter Auto',
    modelId: 'openrouter/auto',
    providerType: 'openai-compatible',
    source: 'cloud',
    baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
    apiKeyEnv: 'OPENROUTER_API_KEY',
    contextWindow: 128000,
  },
];

function slugifyModelId(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || `custom-${Date.now()}`;
}

export class ModelManager {
  constructor(options = {}) {
    this.configPath = path.resolve(options.configPath ?? DEFAULT_MODELS_CONFIG_PATH);
    this.usageLogPath = path.resolve(options.usageLogPath ?? DEFAULT_USAGE_LOG_PATH);
    this.auditLogPath = options.auditLogPath ?? 'logs/audit.jsonl';
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.probeTimeoutMs = options.probeTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
    this.ollamaUrl = options.ollamaUrl ?? 'http://127.0.0.1:11434';
    this.lmStudioUrl = options.lmStudioUrl ?? 'http://127.0.0.1:1234';
    this.secretsVault = options.secretsVault ?? null;
  }

  #resolveVaultProvider(model) {
    if (!this.secretsVault || typeof this.secretsVault.getLlmRuntimeConfig !== 'function') return null;
    const map = {
      anthropic: 'anthropic',
      openai: 'openai',
      gemini: 'google_gemini',
      openrouter: 'openrouter',
      groq: 'groq',
      mistral: 'mistral',
      azure_openai: 'azure_openai',
      custom_openai: 'custom_openai',
    };
    const key = model.apiKeyEnv === 'OPENROUTER_API_KEY'
      ? 'openrouter'
      : map[model.providerType] || (model.id?.startsWith('google_gemini') ? 'google_gemini' : null);
    if (!key) return null;
    try {
      return this.secretsVault.getLlmRuntimeConfig(key);
    } catch {
      return null;
    }
  }

  #readConfig() {
    if (!fs.existsSync(this.configPath)) {
      return {
        limits: UsageLimitsSchema.parse({}),
        customModels: [],
      };
    }
    const raw = JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
    return {
      limits: UsageLimitsSchema.parse(raw.limits ?? {}),
      customModels: Array.isArray(raw.customModels) ? raw.customModels : [],
    };
  }

  #writeConfig(config) {
    fs.mkdirSync(path.dirname(this.configPath), { recursive: true });
    fs.writeFileSync(this.configPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
    return config;
  }

  async #probeJson(url) {
    if (typeof this.fetchImpl !== 'function') {
      return { reachable: false, error: 'fetch unavailable', data: null };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.probeTimeoutMs);
    try {
      const res = await this.fetchImpl(url, { signal: controller.signal });
      if (!res.ok) {
        return { reachable: false, error: `HTTP ${res.status}`, data: null };
      }
      const data = await res.json();
      return { reachable: true, data };
    } catch (err) {
      return {
        reachable: false,
        error: err?.name === 'AbortError' ? `Timeout after ${this.probeTimeoutMs}ms` : String(err?.message || err),
        data: null,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async listModels({ probeLocal = true } = {}) {
    const config = this.#readConfig();
    const models = [
      {
        id: 'harness-local',
        name: 'EvoHarness Local (Orchestrator)',
        modelId: 'harness-local',
        providerType: 'harness',
        source: 'builtin',
        baseUrl: null,
        apiKeyEnv: null,
        ready: true,
        reachable: true,
        contextWindow: 128000,
        custom: false,
      },
    ];

    const localStatus = {
      ollama: { reachable: false, url: this.ollamaUrl, count: 0 },
      lmStudio: { reachable: false, url: this.lmStudioUrl, count: 0 },
    };

    if (probeLocal) {
      const [ollamaProbe, lmProbe] = await Promise.all([
        this.#probeJson(`${this.ollamaUrl}/api/tags`),
        this.#probeJson(`${this.lmStudioUrl}/v1/models`),
      ]);

      localStatus.ollama.reachable = ollamaProbe.reachable;
      if (!ollamaProbe.reachable) localStatus.ollama.error = ollamaProbe.error;
      if (ollamaProbe.reachable && Array.isArray(ollamaProbe.data?.models)) {
        localStatus.ollama.count = ollamaProbe.data.models.length;
        for (const m of ollamaProbe.data.models) {
          const name = m.name || m.model;
          if (!name) continue;
          models.push({
            id: `ollama:${name}`,
            name: `${name} (Ollama)`,
            modelId: name,
            providerType: 'ollama',
            source: 'local',
            baseUrl: `${this.ollamaUrl}/api/chat`,
            apiKeyEnv: null,
            ready: true,
            reachable: true,
            contextWindow: 32768,
            custom: false,
          });
        }
      }

      localStatus.lmStudio.reachable = lmProbe.reachable;
      if (!lmProbe.reachable) localStatus.lmStudio.error = lmProbe.error;
      if (lmProbe.reachable && Array.isArray(lmProbe.data?.data)) {
        localStatus.lmStudio.count = lmProbe.data.data.length;
        for (const m of lmProbe.data.data) {
          if (!m.id) continue;
          models.push({
            id: `lmstudio:${m.id}`,
            name: `${m.id} (LM Studio)`,
            modelId: m.id,
            providerType: 'openai-compatible',
            source: 'local',
            baseUrl: `${this.lmStudioUrl}/v1/chat/completions`,
            apiKeyEnv: null,
            ready: true,
            reachable: true,
            contextWindow: 32768,
            custom: false,
          });
        }
      }
    }

    for (const preset of CLOUD_MODEL_PRESETS) {
      const vaultCfg = this.#resolveVaultProvider(preset);
      const ready = Boolean(vaultCfg?.apiKey || process.env[preset.apiKeyEnv]);
      models.push({
        ...preset,
        modelId: vaultCfg?.modelId || preset.modelId,
        ready,
        reachable: ready,
        keySource: vaultCfg?.apiKey ? 'vault' : process.env[preset.apiKeyEnv] ? 'env' : null,
        custom: false,
      });
    }

    for (const custom of config.customModels) {
      const envName = custom.apiKeyEnv || null;
      const ready = envName ? Boolean(process.env[envName]) : true;
      models.push({
        ...custom,
        source: 'custom',
        ready,
        reachable: ready,
        custom: true,
      });
    }

    return { models, localStatus };
  }

  addCustomModel(spec) {
    if (spec && ('apiKey' in spec || 'token' in spec || 'secret' in spec)) {
      throw new Error('Raw API keys must never be stored in models.config.json; pass apiKeyEnv instead');
    }
    const parsed = CustomModelInputSchema.parse(spec);
    const config = this.#readConfig();
    const id = parsed.id || `custom:${slugifyModelId(parsed.name)}`;
    if (config.customModels.some((m) => m.id === id)) {
      throw new Error(`Custom model with id "${id}" already exists`);
    }

    const entry = {
      id,
      name: parsed.name,
      modelId: parsed.modelId,
      providerType: parsed.providerType,
      baseUrl: parsed.baseUrl,
      apiKeyEnv: parsed.apiKeyEnv || null,
      contextWindow: parsed.contextWindow,
      createdAt: new Date().toISOString(),
    };

    config.customModels.push(entry);
    this.#writeConfig(config);

    logAuditEvent(
      {
        eventType: 'model_added',
        modelId: entry.id,
        providerType: entry.providerType,
        apiKeyEnv: entry.apiKeyEnv,
      },
      this.auditLogPath
    );

    return entry;
  }

  removeCustomModel(id) {
    const config = this.#readConfig();
    const idx = config.customModels.findIndex((m) => m.id === id);
    if (idx === -1) {
      return { removed: false, id };
    }
    const [removed] = config.customModels.splice(idx, 1);
    this.#writeConfig(config);

    logAuditEvent(
      {
        eventType: 'model_removed',
        modelId: removed.id,
      },
      this.auditLogPath
    );

    return { removed: true, id: removed.id };
  }

  updateUsageLimits(limits) {
    const config = this.#readConfig();
    config.limits = UsageLimitsSchema.parse({
      ...config.limits,
      ...limits,
    });
    this.#writeConfig(config);
    return config.limits;
  }

  #readUsageRecords() {
    if (!fs.existsSync(this.usageLogPath)) return [];
    const raw = fs.readFileSync(this.usageLogPath, 'utf8').trim();
    if (!raw) return [];
    return raw
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  }

  #recordUsage(record) {
    fs.mkdirSync(path.dirname(this.usageLogPath), { recursive: true });
    const entry = redactSecrets({
      timestamp: new Date().toISOString(),
      ...record,
    });
    fs.appendFileSync(this.usageLogPath, `${JSON.stringify(entry)}\n`, 'utf8');
    return entry;
  }

  getUsageSummary() {
    const config = this.#readConfig();
    const records = this.#readUsageRecords();
    const todayPrefix = new Date().toISOString().slice(0, 10);

    const summary = {
      limits: config.limits,
      today: { requests: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0, errors: 0 },
      total: { requests: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0, errors: 0 },
      byModel: {},
      byDate: [],
      avgLatencyMs: null,
      quotaNote:
        'Soft limits track local harness usage only. Provider-side billing quotas and rate limits are enforced separately by each provider.',
    };

    const byDateMap = new Map();
    let latencySum = 0;
    let latencyCount = 0;

    for (const r of records) {
      const prompt = Number(r.promptTokens) || 0;
      const completion = Number(r.completionTokens) || 0;
      const total = prompt + completion;
      const dateKey = typeof r.timestamp === 'string' && r.timestamp.length >= 10
        ? r.timestamp.slice(0, 10)
        : null;
      const isToday = dateKey === todayPrefix;
      const lat = Number(r.latencyMs);
      if (Number.isFinite(lat) && lat >= 0) {
        latencySum += lat;
        latencyCount += 1;
      }

      summary.total.requests += 1;
      summary.total.promptTokens += prompt;
      summary.total.completionTokens += completion;
      summary.total.totalTokens += total;
      if (!r.ok) summary.total.errors += 1;

      if (dateKey) {
        if (!byDateMap.has(dateKey)) {
          byDateMap.set(dateKey, { date: dateKey, requests: 0, tokens: 0, errors: 0 });
        }
        const bucket = byDateMap.get(dateKey);
        bucket.requests += 1;
        bucket.tokens += total;
        if (!r.ok) bucket.errors += 1;
      }

      if (isToday) {
        summary.today.requests += 1;
        summary.today.promptTokens += prompt;
        summary.today.completionTokens += completion;
        summary.today.totalTokens += total;
        if (!r.ok) summary.today.errors += 1;
      }

      const key = r.modelId || 'unknown';
      if (!summary.byModel[key]) {
        summary.byModel[key] = {
          modelId: key,
          providerType: r.providerType || 'unknown',
          requests: 0,
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          errors: 0,
        };
      }
      summary.byModel[key].requests += 1;
      summary.byModel[key].promptTokens += prompt;
      summary.byModel[key].completionTokens += completion;
      summary.byModel[key].totalTokens += total;
      if (!r.ok) summary.byModel[key].errors += 1;
    }

    summary.byDate = Array.from(byDateMap.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-14);
    summary.avgLatencyMs = latencyCount > 0 ? Math.round(latencySum / latencyCount) : null;

    return summary;
  }

  async chatWithModel({ modelId, messages, systemPrompt = '', skills = [] }) {
    if (modelId === 'harness-local') {
      return { delegateToOrchestrator: true };
    }

    const { models } = await this.listModels({ probeLocal: false });
    let model = models.find((m) => m.id === modelId || m.modelId === modelId);

    if (!model && modelId?.startsWith('ollama:')) {
      model = {
        id: modelId,
        modelId: modelId.slice('ollama:'.length),
        providerType: 'ollama',
        baseUrl: `${this.ollamaUrl}/api/chat`,
        apiKeyEnv: null,
      };
    } else if (!model && modelId?.startsWith('lmstudio:')) {
      model = {
        id: modelId,
        modelId: modelId.slice('lmstudio:'.length),
        providerType: 'openai-compatible',
        baseUrl: `${this.lmStudioUrl}/v1/chat/completions`,
        apiKeyEnv: null,
      };
    }

    if (!model) {
      return { ok: false, error: `Unknown model "${modelId}"` };
    }

    const vaultCfg = this.#resolveVaultProvider(model);
    const apiKey = vaultCfg?.apiKey || (model.apiKeyEnv ? process.env[model.apiKeyEnv] : '');
    if (vaultCfg?.modelId && model.source !== 'custom') {
      model = { ...model, modelId: vaultCfg.modelId };
    }
    if (model.apiKeyEnv && !apiKey) {
      const error = `Missing environment variable ${model.apiKeyEnv} for model ${model.name || model.id}`;
      this.#recordUsage({
        modelId: model.id,
        providerType: model.providerType,
        promptTokens: 0,
        completionTokens: 0,
        latencyMs: 0,
        ok: false,
        error,
      });
      return { ok: false, error };
    }

    const skillBlock = Array.isArray(skills) && skills.length
      ? `\n\nActive skills: ${skills.map((s) => (typeof s === 'string' ? s : s.id || s.name)).join(', ')}`
      : '';
    const fullSystem = `${systemPrompt || ''}${skillBlock}`.trim();

    const started = Date.now();
    try {
      let result;
      if (model.providerType === 'ollama') {
        result = await this.#callOllama(model, messages, fullSystem);
      } else if (model.providerType === 'anthropic') {
        result = await this.#callAnthropic(model, messages, fullSystem, apiKey);
      } else if (model.providerType === 'gemini') {
        result = await this.#callGemini(model, messages, fullSystem, apiKey);
      } else {
        result = await this.#callOpenAICompatible(model, messages, fullSystem, apiKey);
      }

      const latencyMs = Date.now() - started;
      this.#recordUsage({
        modelId: model.id,
        providerType: model.providerType,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        latencyMs,
        ok: true,
        error: null,
      });

      return {
        ok: true,
        modelId: model.id,
        providerType: model.providerType,
        reply: result.reply,
        usage: {
          promptTokens: result.promptTokens,
          completionTokens: result.completionTokens,
          latencyMs,
        },
      };
    } catch (err) {
      const latencyMs = Date.now() - started;
      const safeError = redactSecrets(String(err?.message || err));
      this.#recordUsage({
        modelId: model.id,
        providerType: model.providerType,
        promptTokens: 0,
        completionTokens: 0,
        latencyMs,
        ok: false,
        error: safeError,
      });
      return { ok: false, modelId: model.id, error: safeError };
    }
  }

  async #callOllama(model, messages, systemPrompt) {
    const payloadMessages = systemPrompt
      ? [{ role: 'system', content: systemPrompt }, ...messages]
      : messages;
    const res = await this.fetchImpl(model.baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: model.modelId, messages: payloadMessages, stream: false }),
    });
    if (!res.ok) throw new Error(`Ollama error HTTP ${res.status}`);
    const data = await res.json();
    return {
      reply: data?.message?.content ?? '',
      promptTokens: Number(data?.prompt_eval_count) || 0,
      completionTokens: Number(data?.eval_count) || 0,
    };
  }

  async #callOpenAICompatible(model, messages, systemPrompt, apiKey) {
    const payloadMessages = systemPrompt
      ? [{ role: 'system', content: systemPrompt }, ...messages]
      : messages;
    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const res = await this.fetchImpl(model.baseUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: model.modelId, messages: payloadMessages }),
    });
    if (!res.ok) throw new Error(`OpenAI-compatible error HTTP ${res.status}`);
    const data = await res.json();
    return {
      reply: data?.choices?.[0]?.message?.content ?? '',
      promptTokens: Number(data?.usage?.prompt_tokens) || 0,
      completionTokens: Number(data?.usage?.completion_tokens) || 0,
    };
  }

  async #callAnthropic(model, messages, systemPrompt, apiKey) {
    const body = {
      model: model.modelId,
      max_tokens: 2048,
      messages: messages.filter((m) => m.role !== 'system'),
    };
    if (systemPrompt) body.system = systemPrompt;

    const res = await this.fetchImpl(model.baseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Anthropic error HTTP ${res.status}`);
    const data = await res.json();
    const text = Array.isArray(data?.content)
      ? data.content.map((c) => c.text || '').join('')
      : '';
    return {
      reply: text,
      promptTokens: Number(data?.usage?.input_tokens) || 0,
      completionTokens: Number(data?.usage?.output_tokens) || 0,
    };
  }

  async #callGemini(model, messages, systemPrompt, apiKey) {
    const endpoint = `${model.baseUrl.replace(/\/$/, '')}/models/${encodeURIComponent(model.modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const contents = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));
    const body = { contents };
    if (systemPrompt) {
      body.systemInstruction = { parts: [{ text: systemPrompt }] };
    }

    const res = await this.fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      let detail = '';
      try {
        const errJson = await res.json();
        detail = errJson?.error?.message ? `: ${String(errJson.error.message).slice(0, 180)}` : '';
      } catch {
        detail = '';
      }
      throw new Error(`Gemini error HTTP ${res.status}${detail}`);
    }
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') ?? '';
    return {
      reply: text,
      promptTokens: Number(data?.usageMetadata?.promptTokenCount) || 0,
      completionTokens: Number(data?.usageMetadata?.candidatesTokenCount) || 0,
    };
  }
}

export function createModelManager(options = {}) {
  return new ModelManager(options);
}

const defaultManager = new ModelManager();
export const listModels = (opts) => defaultManager.listModels(opts);
export const addCustomModel = (spec) => defaultManager.addCustomModel(spec);
export const removeCustomModel = (id) => defaultManager.removeCustomModel(id);
export const getUsageSummary = () => defaultManager.getUsageSummary();
export const updateUsageLimits = (limits) => defaultManager.updateUsageLimits(limits);
export const chatWithModel = (opts) => defaultManager.chatWithModel(opts);
