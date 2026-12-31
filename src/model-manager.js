import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { LLM_PROVIDERS } from './secrets-vault.js';
import {
  DEFAULT_VOICE_CONFIG,
  formatProviderHttpError,
  ModelOverrideSchema,
  ModelProfileInputSchema,
  ModelProfileParametersSchema,
  PROVIDER_CATEGORIES,
  resolveChatEndpoint,
  STARTER_MODEL_CATALOG,
  VoiceConfigSchema,
} from './provider-catalog.js';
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
  providerId: z.string().trim().min(1).optional(),
  name: z.string().min(1).max(100),
  modelId: z.string().min(1).max(200),
  providerType: z.enum(['local', 'cloud', 'openai-compatible', 'ollama', 'anthropic', 'gemini']),
  baseUrl: SafeHttpUrlSchema,
  apiKeyEnv: z
    .string()
    .regex(/^[A-Z][A-Z0-9_]{1,63}$/, 'apiKeyEnv must be an environment variable name (e.g. OPENAI_API_KEY), never a raw key')
    .optional()
    .or(z.literal('')),
  contextWindow: z.number().int().positive().max(2_000_000).default(128000),
  favorite: z.boolean().optional().default(false),
  hidden: z.boolean().optional().default(false),
  tags: z.array(z.string()).optional().default([]),
});

export const UsageLimitsSchema = z.object({
  dailyRequests: z.number().int().positive().default(500),
  dailyTokens: z.number().int().positive().default(1_000_000),
});

const CLOUD_MODEL_PRESETS = [
  {
    id: 'anthropic:claude-sonnet-5-6',
    name: 'Claude Sonnet 5.6',
    modelId: 'claude-sonnet-5-6',
    providerId: 'anthropic',
    providerType: 'anthropic',
    source: 'cloud',
    baseUrl: 'https://api.anthropic.com/v1/messages',
    apiKeyEnv: 'ANTHROPIC_API_KEY',
    contextWindow: 200000,
  },
  {
    id: 'openai:gpt-6.2-sol',
    name: 'GPT-6.2 Sol',
    modelId: 'gpt-6.2-sol',
    providerId: 'openai',
    providerType: 'openai-compatible',
    source: 'cloud',
    baseUrl: 'https://api.openai.com/v1/chat/completions',
    apiKeyEnv: 'OPENAI_API_KEY',
    contextWindow: 1000000,
  },
  {
    id: 'gemini:gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash-Lite',
    modelId: 'gemini-3.5-flash-lite',
    providerId: 'google_gemini',
    providerType: 'gemini',
    source: 'cloud',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    apiKeyEnv: 'GEMINI_API_KEY',
    contextWindow: 1000000,
  },
  {
    id: 'gemini:gemini-4-neon',
    name: 'Gemini 4 Neon',
    modelId: 'gemini-4-neon',
    providerId: 'google_gemini',
    providerType: 'gemini',
    source: 'cloud',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    apiKeyEnv: 'GEMINI_API_KEY',
    contextWindow: 1000000,
  },
  {
    id: 'xai:grok-4.7',
    name: 'Grok 4.7 (Build)',
    modelId: 'grok-4.7',
    providerId: 'xai',
    providerType: 'openai-compatible',
    source: 'cloud',
    baseUrl: 'https://api.x.ai/v1/chat/completions',
    apiKeyEnv: 'XAI_API_KEY',
    contextWindow: 256000,
  },
  {
    id: 'openrouter:auto',
    name: 'OpenRouter Auto',
    modelId: 'openrouter/auto',
    providerId: 'openrouter',
    providerType: 'openai-compatible',
    source: 'cloud',
    baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
    apiKeyEnv: 'OPENROUTER_API_KEY',
    contextWindow: 200000,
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
    if (model.providerId && LLM_PROVIDERS[model.providerId]) {
      try {
        return this.secretsVault.getLlmRuntimeConfig(model.providerId);
      } catch {
        return null;
      }
    }
    const map = {
      anthropic: 'anthropic',
      openai: 'openai',
      gemini: 'google_gemini',
      openrouter: 'openrouter',
      groq: 'groq',
      mistral: 'mistral',
      azure_openai: 'azure_openai',
      custom_openai: 'custom_openai',
      xai: 'xai',
    };
    const key = model.apiKeyEnv === 'OPENROUTER_API_KEY'
      ? 'openrouter'
      : model.apiKeyEnv === 'XAI_API_KEY'
        ? 'xai'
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
        fetchedModels: {},
        modelOverrides: {},
        profiles: [],
        activeProfileId: null,
        voiceConfig: { ...DEFAULT_VOICE_CONFIG },
      };
    }
    const raw = JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
    const parsedVoice = VoiceConfigSchema.safeParse(raw.voiceConfig || {});
    return {
      limits: UsageLimitsSchema.parse(raw.limits ?? {}),
      customModels: Array.isArray(raw.customModels) ? raw.customModels : [],
      fetchedModels: raw.fetchedModels && typeof raw.fetchedModels === 'object' ? raw.fetchedModels : {},
      modelOverrides: raw.modelOverrides && typeof raw.modelOverrides === 'object' ? raw.modelOverrides : {},
      profiles: Array.isArray(raw.profiles) ? raw.profiles : [],
      activeProfileId: typeof raw.activeProfileId === 'string' ? raw.activeProfileId : null,
      voiceConfig: parsedVoice.success ? parsedVoice.data : { ...DEFAULT_VOICE_CONFIG },
    };
  }

  getVoiceConfig() {
    return this.#readConfig().voiceConfig;
  }

  updateVoiceConfig(patch = {}) {
    const config = this.#readConfig();
    const normalized = {
      ...config.voiceConfig,
      ...(patch.sttProvider !== undefined || patch.stt_provider !== undefined
        ? { sttProvider: patch.sttProvider ?? patch.stt_provider }
        : {}),
      ...(patch.sttBaseUrl !== undefined || patch.stt_base_url !== undefined
        ? { sttBaseUrl: patch.sttBaseUrl ?? patch.stt_base_url }
        : {}),
      ...(patch.sttModel !== undefined || patch.stt_model !== undefined
        ? { sttModel: patch.sttModel ?? patch.stt_model }
        : {}),
      ...(patch.sttLanguage !== undefined || patch.stt_language !== undefined
        ? { sttLanguage: patch.sttLanguage ?? patch.stt_language }
        : {}),
      ...(patch.ttsProvider !== undefined || patch.tts_provider !== undefined
        ? { ttsProvider: patch.ttsProvider ?? patch.tts_provider }
        : {}),
      ...(patch.ttsVoice !== undefined || patch.tts_voice !== undefined
        ? { ttsVoice: patch.ttsVoice ?? patch.tts_voice }
        : {}),
    };
    config.voiceConfig = VoiceConfigSchema.parse(normalized);
    this.#writeConfig(config);
    logAuditEvent(
      {
        eventType: 'voice_config_updated',
        sttProvider: config.voiceConfig.sttProvider,
        ttsProvider: config.voiceConfig.ttsProvider,
      },
      this.auditLogPath
    );
    return config.voiceConfig;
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
      providerId: parsed.providerId || (parsed.providerType === 'anthropic' ? 'anthropic' : parsed.providerType === 'gemini' ? 'google_gemini' : 'custom_openai'),
      name: parsed.name,
      modelId: parsed.modelId,
      providerType: parsed.providerType,
      baseUrl: parsed.baseUrl,
      apiKeyEnv: parsed.apiKeyEnv || null,
      contextWindow: parsed.contextWindow,
      favorite: Boolean(parsed.favorite),
      hidden: Boolean(parsed.hidden),
      tags: Array.isArray(parsed.tags) ? parsed.tags : [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    config.customModels.push(entry);
    this.#writeConfig(config);

    logAuditEvent(
      {
        eventType: 'model_added',
        modelId: entry.id,
        providerId: entry.providerId,
        providerType: entry.providerType,
        apiKeyEnv: entry.apiKeyEnv,
      },
      this.auditLogPath
    );

    return entry;
  }

  updateCustomModel(id, patch = {}) {
    if (patch && ('apiKey' in patch || 'token' in patch || 'secret' in patch)) {
      throw new Error('Raw API keys must never be stored in models.config.json.');
    }
    const config = this.#readConfig();
    const idx = config.customModels.findIndex((m) => m.id === id);
    if (idx === -1) {
      return { ok: false, error: `Custom model "${id}" not found.` };
    }
    const cur = config.customModels[idx];
    const next = {
      ...cur,
      ...(typeof patch.name === 'string' && patch.name.trim() ? { name: patch.name.trim() } : {}),
      ...(typeof patch.modelId === 'string' && patch.modelId.trim() ? { modelId: patch.modelId.trim() } : {}),
      ...(typeof patch.baseUrl === 'string' && patch.baseUrl.trim() ? { baseUrl: patch.baseUrl.trim() } : {}),
      ...(typeof patch.providerId === 'string' && patch.providerId.trim() ? { providerId: patch.providerId.trim() } : {}),
      ...(patch.contextWindow ? { contextWindow: Number(patch.contextWindow) } : {}),
      ...(typeof patch.favorite === 'boolean' ? { favorite: patch.favorite } : {}),
      ...(typeof patch.hidden === 'boolean' ? { hidden: patch.hidden } : {}),
      ...(Array.isArray(patch.tags) ? { tags: patch.tags } : {}),
      updatedAt: new Date().toISOString(),
    };
    config.customModels[idx] = next;
    this.#writeConfig(config);
    logAuditEvent({ eventType: 'model_updated', modelId: id }, this.auditLogPath);
    return { ok: true, model: next };
  }

  overrideModelDisplay(spec) {
    const parsed = ModelOverrideSchema.parse(spec);
    const config = this.#readConfig();
    const key = `${parsed.providerId}::${parsed.modelId}`;
    const existing = config.modelOverrides[key] || {};
    config.modelOverrides[key] = {
      ...existing,
      ...(parsed.displayName !== undefined ? { displayName: parsed.displayName } : {}),
      ...(parsed.favorite !== undefined ? { favorite: parsed.favorite } : {}),
      ...(parsed.hidden !== undefined ? { hidden: parsed.hidden } : {}),
      updatedAt: new Date().toISOString(),
    };
    this.#writeConfig(config);
    return { ok: true, key, override: config.modelOverrides[key] };
  }

  /**
   * Builds the full grouped Providers & Models overview merging starter catalog,
   * live-fetched models, custom models, and user display overrides.
   */
  getProvidersOverview() {
    const config = this.#readConfig();
    const vaultProviders =
      this.secretsVault && typeof this.secretsVault.listLlmProviders === 'function'
        ? this.secretsVault.listLlmProviders()
        : Object.entries(LLM_PROVIDERS).map(([id, p]) => ({
            providerId: id,
            name: p.name,
            category: p.category,
            adapter: p.adapter,
            apiKeyEnv: p.apiKeyEnv || null,
            configured: Boolean(p.apiKeyEnv && process.env[p.apiKeyEnv]),
            maskedPreview: null,
            baseUrl: p.defaultBaseUrl,
            defaultBaseUrl: p.defaultBaseUrl,
            modelId: p.defaultModel,
            status: 'untested',
            lastLatencyMs: null,
            lastError: null,
            lastVerifiedAt: null,
          }));

    const providers = vaultProviders.map((vp) => {
      const id = vp.providerId;
      const preset = LLM_PROVIDERS[id] || {};
      const starter = STARTER_MODEL_CATALOG[id] || [];
      const fetched = config.fetchedModels[id]?.models || [];
      const customs = config.customModels.filter((m) => m.providerId === id);

      const mergedMap = new Map();
      const applyOverride = (modelId, item) => {
        const ov = config.modelOverrides[`${id}::${modelId}`] || {};
        return {
          ...item,
          name: ov.displayName || item.name,
          displayName: ov.displayName || item.name,
          favorite: ov.favorite ?? Boolean(item.favorite),
          hidden: ov.hidden ?? Boolean(item.hidden),
        };
      };

      for (const s of starter) {
        mergedMap.set(
          s.modelId,
          applyOverride(s.modelId, {
            id: `${id}:${s.modelId}`,
            providerId: id,
            modelId: s.modelId,
            name: s.name,
            contextWindow: s.contextWindow || 128000,
            tags: s.tags || [],
            origin: 'starter',
            custom: false,
            baseUrl: vp.baseUrl || preset.defaultBaseUrl || '',
          })
        );
      }

      for (const f of fetched) {
        const existing = mergedMap.get(f.modelId);
        mergedMap.set(
          f.modelId,
          applyOverride(f.modelId, {
            id: `${id}:${f.modelId}`,
            providerId: id,
            modelId: f.modelId,
            name: existing?.name || f.name || f.modelId,
            contextWindow: f.contextWindow || existing?.contextWindow || 128000,
            tags: Array.from(new Set([...(existing?.tags || []), 'live'])),
            origin: 'live',
            custom: false,
            baseUrl: vp.baseUrl || preset.defaultBaseUrl || '',
          })
        );
      }

      for (const c of customs) {
        mergedMap.set(
          `custom::${c.id}`,
          {
            id: c.id,
            providerId: id,
            modelId: c.modelId,
            name: c.name,
            displayName: c.name,
            contextWindow: c.contextWindow || 128000,
            tags: Array.from(new Set([...(c.tags || []), 'custom'])),
            origin: 'custom',
            custom: true,
            favorite: Boolean(c.favorite),
            hidden: Boolean(c.hidden),
            baseUrl: c.baseUrl || vp.baseUrl || preset.defaultBaseUrl || '',
          }
        );
      }

      const envConfigured = Boolean(preset.apiKeyEnv && process.env[preset.apiKeyEnv]);
      const connected = Boolean(vp.configured || envConfigured);
      const connectionState = !connected
        ? 'key_needed'
        : vp.status === 'invalid'
          ? 'error'
          : vp.status === 'valid'
            ? 'connected'
            : vp.status === 'rate_limited'
              ? 'error'
              : 'configured';

      const models = Array.from(mergedMap.values());
      return {
        ...vp,
        envConfigured,
        connected,
        connectionState,
        fetchedAt: config.fetchedModels[id]?.fetchedAt || null,
        models,
        modelCount: models.filter((m) => !m.hidden).length,
      };
    });

    return {
      categories: PROVIDER_CATEGORIES,
      providers,
    };
  }

  /**
   * Fetches live chat/generation-capable models directly from a provider's official /models endpoint.
   */
  async fetchLiveModels(providerId) {
    const preset = LLM_PROVIDERS[providerId];
    if (!preset) {
      return { ok: false, error: `Unknown provider "${providerId}".` };
    }
    const vaultCfg =
      this.secretsVault && typeof this.secretsVault.getLlmRuntimeConfig === 'function'
        ? this.secretsVault.getLlmRuntimeConfig(providerId)
        : null;
    const apiKey = vaultCfg?.apiKey || (preset.apiKeyEnv ? process.env[preset.apiKeyEnv] : '');
    const base = String(vaultCfg?.baseUrl || preset.defaultBaseUrl || '').trim().replace(/\/$/, '');

    if (!base) {
      return { ok: false, error: `Base URL is required for ${preset.name}.` };
    }
    if (!apiKey && providerId !== 'custom_openai') {
      return { ok: false, error: `API key required for ${preset.name}. Save a key first.` };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(this.probeTimeoutMs, 6000));
    const started = Date.now();
    try {
      let url = `${base}/models`;
      let headers = { ...(vaultCfg?.customHeaders || {}) };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

      if (providerId === 'anthropic') {
        url = `${base}/models`;
        headers = {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          ...(vaultCfg?.customHeaders || {}),
        };
      } else if (providerId === 'google_gemini') {
        url = `${base}/models?key=${encodeURIComponent(apiKey)}`;
        headers = { ...(vaultCfg?.customHeaders || {}) };
      }

      const res = await this.fetchImpl(url, { method: 'GET', headers, signal: controller.signal });
      const latencyMs = Date.now() - started;
      if (!res.ok) {
        let detail = '';
        try {
          const ej = await res.json();
          detail = ej?.error?.message || ej?.message || '';
        } catch {}
        return {
          ok: false,
          providerId,
          httpStatus: res.status,
          latencyMs,
          error: formatProviderHttpError(preset.name, res.status, detail),
        };
      }

      const data = await res.json();
      let liveModels = [];
      if (providerId === 'google_gemini') {
        liveModels = (data?.models || [])
          .filter((m) =>
            !Array.isArray(m.supportedGenerationMethods) ||
            m.supportedGenerationMethods.includes('generateContent')
          )
          .map((m) => {
            const id = String(m.name || '').replace(/^models\//, '');
            return {
              modelId: id,
              name: m.displayName || id,
              contextWindow: Number(m.inputTokenLimit) || 128000,
            };
          })
          .filter((m) => m.modelId);
      } else {
        const rawList = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
        liveModels = rawList
          .map((m) => ({
            modelId: String(m.id || m.name || '').trim(),
            name: String(m.display_name || m.name || m.id || '').trim(),
            contextWindow: Number(m.context_length || m.context_window) || 128000,
          }))
          .filter((m) => m.modelId)
          .filter((m) => !/^(text-embedding|whisper|tts-|dall-e|moderation|babbage|davinci|omni-moderation)/i.test(m.modelId));
      }

      const config = this.#readConfig();
      const fetchedAt = new Date().toISOString();
      config.fetchedModels[providerId] = { fetchedAt, models: liveModels.slice(0, 200) };
      this.#writeConfig(config);
      logAuditEvent(
        { eventType: 'provider_models_fetched', providerId, count: liveModels.length, latencyMs },
        this.auditLogPath
      );

      return {
        ok: true,
        providerId,
        count: liveModels.length,
        latencyMs,
        fetchedAt,
        models: liveModels.slice(0, 200),
      };
    } catch (err) {
      return {
        ok: false,
        providerId,
        latencyMs: Date.now() - started,
        error: redactSecrets(String(err?.message || err)),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  // --- Multi-Model Sub-Configurations (Profiles) ---

  #decorateProfile(p, activeProfileId) {
    const keyMeta =
      this.secretsVault && typeof this.secretsVault.getProfileKeyMeta === 'function'
        ? this.secretsVault.getProfileKeyMeta(p.id)
        : { configured: false, maskedPreview: null };
    return {
      ...p,
      isDefault: Boolean(p.isDefault || p.id === activeProfileId),
      dedicatedKeyConfigured: keyMeta.configured,
      dedicatedKeyMasked: keyMeta.maskedPreview,
    };
  }

  listProfiles() {
    const config = this.#readConfig();
    return {
      activeProfileId: config.activeProfileId,
      profiles: config.profiles.map((p) => this.#decorateProfile(p, config.activeProfileId)),
    };
  }

  createProfile(spec = {}) {
    const dedicatedApiKey = typeof spec.dedicatedApiKey === 'string' ? spec.dedicatedApiKey.trim() : '';
    const parsed = ModelProfileInputSchema.parse(spec);
    const config = this.#readConfig();
    const id = parsed.id || `prof-${slugifyModelId(parsed.name)}-${randomUUID().slice(0, 6)}`;
    if (config.profiles.some((p) => p.id === id)) {
      throw new Error(`Profile "${id}" already exists.`);
    }

    const now = new Date().toISOString();
    const entry = {
      id,
      name: parsed.name,
      providerId: parsed.providerId,
      modelId: parsed.modelId,
      displayName: parsed.displayName || parsed.modelId,
      apiKeySource: parsed.apiKeySource,
      baseUrlOverride: parsed.baseUrlOverride || '',
      parameters: ModelProfileParametersSchema.parse(parsed.parameters || {}),
      fallbackProfileId: parsed.fallbackProfileId || null,
      assignedRole: parsed.assignedRole || 'default',
      isDefault: Boolean(parsed.isDefault || config.profiles.length === 0),
      createdAt: now,
      updatedAt: now,
    };

    if (entry.isDefault) {
      for (const p of config.profiles) p.isDefault = false;
      config.activeProfileId = entry.id;
    }

    config.profiles.push(entry);
    this.#writeConfig(config);

    if (dedicatedApiKey && this.secretsVault && typeof this.secretsVault.setProfileKey === 'function') {
      this.secretsVault.setProfileKey(entry.id, dedicatedApiKey);
      entry.apiKeySource = 'dedicated';
      this.#writeConfig(config);
    }

    logAuditEvent(
      { eventType: 'profile_created', profileId: entry.id, providerId: entry.providerId, assignedRole: entry.assignedRole },
      this.auditLogPath
    );
    return this.#decorateProfile(entry, config.activeProfileId);
  }

  updateProfile(id, patch = {}) {
    const config = this.#readConfig();
    const idx = config.profiles.findIndex((p) => p.id === id);
    if (idx === -1) {
      return { ok: false, error: `Profile "${id}" not found.` };
    }
    const cur = config.profiles[idx];
    const next = {
      ...cur,
      ...(typeof patch.name === 'string' && patch.name.trim() ? { name: patch.name.trim() } : {}),
      ...(typeof patch.providerId === 'string' && patch.providerId.trim() ? { providerId: patch.providerId.trim() } : {}),
      ...(typeof patch.modelId === 'string' && patch.modelId.trim() ? { modelId: patch.modelId.trim() } : {}),
      ...(patch.displayName !== undefined ? { displayName: String(patch.displayName || '').trim() } : {}),
      ...(patch.apiKeySource === 'provider' || patch.apiKeySource === 'dedicated' ? { apiKeySource: patch.apiKeySource } : {}),
      ...(patch.baseUrlOverride !== undefined ? { baseUrlOverride: String(patch.baseUrlOverride || '').trim() } : {}),
      ...(patch.parameters ? { parameters: ModelProfileParametersSchema.parse({ ...cur.parameters, ...patch.parameters }) } : {}),
      ...(patch.fallbackProfileId !== undefined ? { fallbackProfileId: patch.fallbackProfileId || null } : {}),
      ...(typeof patch.assignedRole === 'string' ? { assignedRole: patch.assignedRole } : {}),
      updatedAt: new Date().toISOString(),
    };

    if (patch.isDefault === true) {
      for (const p of config.profiles) p.isDefault = false;
      next.isDefault = true;
      config.activeProfileId = next.id;
    }

    config.profiles[idx] = next;
    this.#writeConfig(config);

    if (patch.clearDedicatedKey === true && this.secretsVault?.deleteProfileKey) {
      this.secretsVault.deleteProfileKey(id);
    } else if (typeof patch.dedicatedApiKey === 'string' && patch.dedicatedApiKey.trim() && this.secretsVault?.setProfileKey) {
      this.secretsVault.setProfileKey(id, patch.dedicatedApiKey.trim());
    }

    logAuditEvent({ eventType: 'profile_updated', profileId: id }, this.auditLogPath);
    return { ok: true, profile: this.#decorateProfile(next, config.activeProfileId) };
  }

  duplicateProfile(id) {
    const config = this.#readConfig();
    const src = config.profiles.find((p) => p.id === id);
    if (!src) {
      return { ok: false, error: `Profile "${id}" not found.` };
    }
    const copy = this.createProfile({
      name: `${src.name} (Copy)`,
      providerId: src.providerId,
      modelId: src.modelId,
      displayName: src.displayName,
      apiKeySource: 'provider', // never silently copy dedicated secrets
      baseUrlOverride: src.baseUrlOverride,
      parameters: src.parameters,
      fallbackProfileId: src.fallbackProfileId,
      assignedRole: src.assignedRole,
      isDefault: false,
    });
    return { ok: true, profile: copy };
  }

  deleteProfile(id) {
    const config = this.#readConfig();
    const idx = config.profiles.findIndex((p) => p.id === id);
    if (idx === -1) {
      return { deleted: false, id };
    }
    config.profiles.splice(idx, 1);
    if (config.activeProfileId === id) {
      config.activeProfileId = config.profiles[0]?.id || null;
      if (config.profiles[0]) config.profiles[0].isDefault = true;
    }
    for (const p of config.profiles) {
      if (p.fallbackProfileId === id) p.fallbackProfileId = null;
    }
    this.#writeConfig(config);
    if (this.secretsVault?.deleteProfileKey) {
      this.secretsVault.deleteProfileKey(id);
    }
    logAuditEvent({ eventType: 'profile_deleted', profileId: id }, this.auditLogPath);
    return { deleted: true, id, activeProfileId: config.activeProfileId };
  }

  setActiveProfile(id) {
    const config = this.#readConfig();
    const target = config.profiles.find((p) => p.id === id);
    if (!target) {
      return { ok: false, error: `Profile "${id}" not found.` };
    }
    for (const p of config.profiles) p.isDefault = p.id === id;
    config.activeProfileId = id;
    this.#writeConfig(config);
    logAuditEvent({ eventType: 'profile_activated', profileId: id }, this.auditLogPath);
    return { ok: true, activeProfileId: id, profile: this.#decorateProfile(target, id) };
  }

  resolveProfile({ profileId = null, role = null } = {}) {
    const config = this.#readConfig();
    if (profileId) {
      const exact = config.profiles.find((p) => p.id === profileId);
      if (exact) return exact;
    }
    if (role) {
      const roleMatch = config.profiles.find((p) => p.assignedRole === role);
      if (roleMatch) return roleMatch;
    }
    if (config.activeProfileId) {
      const active = config.profiles.find((p) => p.id === config.activeProfileId);
      if (active) return active;
    }
    return config.profiles.find((p) => p.isDefault) || null;
  }

  /**
   * Routes an LLM chat call through a named Sub-Configuration (profile), honoring
   * baseUrlOverride, dedicated/provider BYOK key, parameters, and automatic fallbackProfileId.
   */
  async chatWithProfile({ profileId = null, role = null, messages, systemPrompt = '', skills = [], _visited = new Set() }) {
    const profile = this.resolveProfile({ profileId, role });
    if (!profile) {
      return { ok: false, error: 'No matching model sub-configuration found.' };
    }
    if (_visited.has(profile.id)) {
      return { ok: false, error: 'Fallback profile loop detected.' };
    }
    _visited.add(profile.id);

    const preset = LLM_PROVIDERS[profile.providerId] || {
      name: profile.providerId,
      adapter: 'openai-compatible',
      defaultBaseUrl: '',
      apiKeyEnv: '',
    };
    const vaultCfg =
      this.secretsVault && typeof this.secretsVault.getLlmRuntimeConfig === 'function' && LLM_PROVIDERS[profile.providerId]
        ? this.secretsVault.getLlmRuntimeConfig(profile.providerId)
        : null;
    const dedicatedKey =
      profile.apiKeySource === 'dedicated' && this.secretsVault?.getProfileKey
        ? this.secretsVault.getProfileKey(profile.id)
        : null;
    const apiKey = dedicatedKey || vaultCfg?.apiKey || (preset.apiKeyEnv ? process.env[preset.apiKeyEnv] : '') || '';
    const baseUrl = resolveChatEndpoint(
      preset.adapter || 'openai-compatible',
      profile.baseUrlOverride || vaultCfg?.baseUrl || preset.defaultBaseUrl
    );

    if (!apiKey && profile.providerId !== 'custom_openai') {
      return {
        ok: false,
        profileId: profile.id,
        error: `Missing API key for ${preset.name} (profile "${profile.name}").`,
      };
    }
    if (!baseUrl) {
      return {
        ok: false,
        profileId: profile.id,
        error: `Missing Base URL for ${preset.name} (profile "${profile.name}").`,
      };
    }

    const prefix = profile.parameters?.systemPromptPrefix || '';
    const skillBlock = Array.isArray(skills) && skills.length
      ? `\n\nActive skills: ${skills.map((s) => (typeof s === 'string' ? s : s.id || s.name)).join(', ')}`
      : '';
    const fullSystem = [prefix, systemPrompt, skillBlock].filter(Boolean).join('\n\n').trim();

    const modelObj = {
      id: `${profile.providerId}:${profile.modelId}`,
      name: profile.displayName || profile.name,
      modelId: profile.modelId,
      providerType: preset.adapter || 'openai-compatible',
      baseUrl,
      customHeaders: vaultCfg?.customHeaders || {},
      parameters: profile.parameters || {},
    };

    const started = Date.now();
    try {
      let result;
      if (modelObj.providerType === 'ollama') {
        result = await this.#callOllama(modelObj, messages, fullSystem);
      } else if (modelObj.providerType === 'anthropic') {
        result = await this.#callAnthropic(modelObj, messages, fullSystem, apiKey);
      } else if (modelObj.providerType === 'gemini') {
        result = await this.#callGemini(modelObj, messages, fullSystem, apiKey);
      } else {
        result = await this.#callOpenAICompatible(modelObj, messages, fullSystem, apiKey);
      }

      const latencyMs = Date.now() - started;
      this.#recordUsage({
        modelId: modelObj.id,
        profileId: profile.id,
        providerType: modelObj.providerType,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        latencyMs,
        ok: true,
        error: null,
      });

      return {
        ok: true,
        profileId: profile.id,
        profileName: profile.name,
        modelId: modelObj.id,
        providerType: modelObj.providerType,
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
        modelId: modelObj.id,
        profileId: profile.id,
        providerType: modelObj.providerType,
        promptTokens: 0,
        completionTokens: 0,
        latencyMs,
        ok: false,
        error: safeError,
      });

      // Fallback on rate-limit / timeout / 5xx if configured
      if (
        profile.fallbackProfileId &&
        /(429|timeout|abort|500|502|503|504)/i.test(safeError)
      ) {
        const fbRes = await this.chatWithProfile({
          profileId: profile.fallbackProfileId,
          messages,
          systemPrompt,
          skills,
          _visited,
        });
        if (fbRes.ok) {
          return { ...fbRes, usedFallbackFrom: profile.id };
        }
      }
      return { ok: false, profileId: profile.id, modelId: modelObj.id, error: safeError };
    }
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
    if (vaultCfg?.modelId && !model.modelId && model.source !== 'custom') {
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
    const headers = { 'Content-Type': 'application/json', ...(model.customHeaders || {}) };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const body = { model: model.modelId, messages: payloadMessages };
    if (typeof model.parameters?.temperature === 'number') body.temperature = model.parameters.temperature;
    if (model.parameters?.maxTokens) body.max_tokens = Number(model.parameters.maxTokens);
    if (model.parameters?.reasoningEffort) body.reasoning_effort = model.parameters.reasoningEffort;

    const res = await this.fetchImpl(model.baseUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      let detail = '';
      try {
        const ej = await res.json();
        detail = ej?.error?.message || ej?.message || '';
      } catch {}
      throw new Error(formatProviderHttpError(model.name || 'OpenAI-compatible', res.status, detail));
    }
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
      max_tokens: Number(model.parameters?.maxTokens) || 2048,
      messages: messages.filter((m) => m.role !== 'system'),
    };
    if (typeof model.parameters?.temperature === 'number') body.temperature = model.parameters.temperature;
    if (systemPrompt) body.system = systemPrompt;

    const res = await this.fetchImpl(model.baseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        ...(model.customHeaders || {}),
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      let detail = '';
      try {
        const ej = await res.json();
        detail = ej?.error?.message || ej?.message || '';
      } catch {}
      throw new Error(formatProviderHttpError('Anthropic', res.status, detail));
    }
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
    const generationConfig = {};
    if (typeof model.parameters?.temperature === 'number') generationConfig.temperature = model.parameters.temperature;
    if (model.parameters?.maxTokens) generationConfig.maxOutputTokens = Number(model.parameters.maxTokens);
    if (Object.keys(generationConfig).length > 0) body.generationConfig = generationConfig;

    const base = model.baseUrl.replace(/\/$/, '');
    const candidates = Array.from(
      new Set(
        [model.modelId, 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.1-flash-lite', 'gemini-3.5-flash']
          .map((m) => String(m || '').trim())
          .filter(Boolean)
      )
    );
    const retryableStatuses = new Set([404, 429, 500, 502, 503, 504]);

    let lastStatus = 500;
    let lastDetail = '';
    for (let i = 0; i < candidates.length; i += 1) {
      const candidate = candidates[i];
      const endpoint = `${base}/models/${encodeURIComponent(candidate)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(new Error(`Gemini timeout (${candidate})`)), 15_000);
      let res;
      try {
        res = await this.fetchImpl(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: ctrl.signal,
        });
      } catch (err) {
        clearTimeout(timer);
        lastStatus = 504;
        lastDetail = String(err?.message || err).slice(0, 180);
        if (i < candidates.length - 1) {
          continue;
        }
        throw new Error(formatProviderHttpError('Google Gemini', lastStatus, lastDetail));
      }
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') ?? '';
        return {
          reply: text,
          promptTokens: Number(data?.usageMetadata?.promptTokenCount) || 0,
          completionTokens: Number(data?.usageMetadata?.candidatesTokenCount) || 0,
        };
      }
      lastStatus = res.status;
      lastDetail = '';
      try {
        const errJson = await res.json();
        lastDetail = errJson?.error?.message ? String(errJson.error.message).slice(0, 180) : '';
      } catch {
        lastDetail = '';
      }
      if (retryableStatuses.has(res.status) && i < candidates.length - 1) {
        continue;
      }
      throw new Error(formatProviderHttpError('Google Gemini', res.status, lastDetail));
    }
    throw new Error(formatProviderHttpError('Google Gemini', lastStatus, lastDetail));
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
