import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { LlmProviderIdSchema } from './marketplace-schemas.js';
import { logAuditEvent, redactSecrets } from './security.js';

export const DEFAULT_VAULT_PATH = 'secrets.vault.enc.json';
export const DEFAULT_MASTER_KEY_PATH = '.vault-master.key';

export const LLM_PROVIDERS = Object.freeze({
  google_gemini: {
    name: 'Google Gemini',
    category: 'google',
    adapter: 'gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-3.5-flash-lite',
    apiKeyEnv: 'GEMINI_API_KEY',
  },
  xai: {
    name: 'xAI (Grok)',
    category: 'xai',
    adapter: 'openai-compatible',
    defaultBaseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-4.7',
    apiKeyEnv: 'XAI_API_KEY',
  },
  openai: {
    name: 'OpenAI (ChatGPT)',
    category: 'openai',
    adapter: 'openai-compatible',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-6.2-sol',
    apiKeyEnv: 'OPENAI_API_KEY',
  },
  anthropic: {
    name: 'Anthropic (Claude)',
    category: 'anthropic',
    adapter: 'anthropic',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-5-6',
    apiKeyEnv: 'ANTHROPIC_API_KEY',
  },
  openrouter: {
    name: 'OpenRouter',
    category: 'opensource',
    adapter: 'openai-compatible',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openrouter/auto',
    apiKeyEnv: 'OPENROUTER_API_KEY',
  },
  groq: {
    name: 'Groq',
    category: 'opensource',
    adapter: 'openai-compatible',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'meta-llama/llama-4-maverick-17b-128e-instruct',
    apiKeyEnv: 'GROQ_API_KEY',
  },
  together: {
    name: 'Together AI',
    category: 'opensource',
    adapter: 'openai-compatible',
    defaultBaseUrl: 'https://api.together.xyz/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V4-Pro',
    apiKeyEnv: 'TOGETHER_API_KEY',
  },
  fireworks: {
    name: 'Fireworks AI',
    category: 'opensource',
    adapter: 'openai-compatible',
    defaultBaseUrl: 'https://api.fireworks.ai/inference/v1',
    defaultModel: 'accounts/fireworks/models/deepseek-v4-pro',
    apiKeyEnv: 'FIREWORKS_API_KEY',
  },
  deepinfra: {
    name: 'DeepInfra',
    category: 'opensource',
    adapter: 'openai-compatible',
    defaultBaseUrl: 'https://api.deepinfra.com/v1/openai',
    defaultModel: 'deepseek-ai/DeepSeek-V4-Pro',
    apiKeyEnv: 'DEEPINFRA_API_KEY',
  },
  huggingface: {
    name: 'Hugging Face',
    category: 'opensource',
    adapter: 'openai-compatible',
    defaultBaseUrl: 'https://router.huggingface.co/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V4-Pro',
    apiKeyEnv: 'HF_TOKEN',
  },
  mistral: {
    name: 'Mistral',
    category: 'opensource',
    adapter: 'openai-compatible',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'mistral-large-latest',
    apiKeyEnv: 'MISTRAL_API_KEY',
  },
  azure_openai: {
    name: 'Azure OpenAI',
    category: 'opensource',
    adapter: 'openai-compatible',
    defaultBaseUrl: '',
    defaultModel: 'gpt-6.2-sol',
    apiKeyEnv: 'AZURE_OPENAI_API_KEY',
  },
  custom_openai: {
    name: 'Custom OpenAI-Compatible',
    category: 'opensource',
    adapter: 'openai-compatible',
    defaultBaseUrl: '',
    defaultModel: '',
    apiKeyEnv: '',
  },
});

export const API_KEY_PRESETS = Object.freeze([
  { keyName: 'GITHUB_TOKEN', description: 'GitHub REST/Search API token for higher rate limits' },
  { keyName: 'TAVILY_API_KEY', description: 'Tavily web search API key' },
  { keyName: 'BRAVE_API_KEY', description: 'Brave Search API key' },
  { keyName: 'NOTION_API_KEY', description: 'Notion integration API token' },
  { keyName: 'SLACK_BOT_TOKEN', description: 'Slack bot OAuth token' },
  { keyName: 'FIRECRAWL_API_KEY', description: 'Firecrawl scraping/research API key' },
]);

export function maskSecret(value) {
  const s = String(value || '');
  if (!s) return '';
  if (s.length <= 8) return `${s.slice(0, 2)}...${s.slice(-2)}`;
  const prefixLen = Math.min(8, Math.max(4, Math.floor(s.length / 4)));
  return `${s.slice(0, prefixLen)}...${s.slice(-4)}`;
}

function normalizeMasterKey(rawKey) {
  const trimmed = String(rawKey || '').trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  const b64 = Buffer.from(trimmed, 'base64');
  if (b64.length === 32) return b64;
  return crypto.createHash('sha256').update(trimmed, 'utf8').digest();
}

export class SecretsVault {
  constructor(options = {}) {
    this.vaultPath = path.resolve(options.vaultPath ?? DEFAULT_VAULT_PATH);
    this.masterKeyPath = path.resolve(options.masterKeyPath ?? DEFAULT_MASTER_KEY_PATH);
    this.auditLogPath = options.auditLogPath ?? 'logs/audit.jsonl';
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.testTimeoutMs = options.testTimeoutMs ?? 4000;
    this.explicitMasterKey = options.masterKey ?? null;
  }

  #getMasterKey() {
    if (this.explicitMasterKey) {
      return normalizeMasterKey(this.explicitMasterKey);
    }
    if (process.env.HARNESS_VAULT_MASTER_KEY) {
      return normalizeMasterKey(process.env.HARNESS_VAULT_MASTER_KEY);
    }
    if (fs.existsSync(this.masterKeyPath)) {
      return normalizeMasterKey(fs.readFileSync(this.masterKeyPath, 'utf8'));
    }
    const key = crypto.randomBytes(32);
    fs.mkdirSync(path.dirname(this.masterKeyPath), { recursive: true });
    fs.writeFileSync(this.masterKeyPath, key.toString('hex'), { encoding: 'utf8', mode: 0o600 });
    return key;
  }

  #emptyState() {
    return {
      version: 1,
      llmProviders: {},
      apiKeys: {},
      profileKeys: {},
    };
  }

  #readState() {
    if (!fs.existsSync(this.vaultPath)) {
      return this.#emptyState();
    }
    const envelope = JSON.parse(fs.readFileSync(this.vaultPath, 'utf8'));
    if (!envelope?.iv || !envelope?.tag || !envelope?.ciphertext) {
      throw new Error('Corrupt encrypted vault file');
    }
    const key = this.#getMasterKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(envelope.iv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
    const state = JSON.parse(decrypted);
    return {
      version: state.version ?? 1,
      llmProviders: state.llmProviders ?? {},
      apiKeys: state.apiKeys ?? {},
      profileKeys: state.profileKeys ?? {},
    };
  }

  #writeState(state) {
    const key = this.#getMasterKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const plaintext = JSON.stringify(state);
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();

    fs.mkdirSync(path.dirname(this.vaultPath), { recursive: true });
    fs.writeFileSync(
      this.vaultPath,
      JSON.stringify(
        {
          alg: 'aes-256-gcm',
          iv: iv.toString('base64'),
          tag: tag.toString('base64'),
          ciphertext: ciphertext.toString('base64'),
          updatedAt: new Date().toISOString(),
        },
        null,
        2
      ),
      { encoding: 'utf8', mode: 0o600 }
    );
  }

  #collectAllSecretValues(state) {
    const secrets = [];
    for (const entry of Object.values(state.llmProviders)) {
      if (entry?.apiKey) secrets.push(entry.apiKey);
    }
    for (const entry of Object.values(state.apiKeys)) {
      if (entry?.value) secrets.push(entry.value);
    }
    for (const entry of Object.values(state.profileKeys || {})) {
      if (entry?.apiKey) secrets.push(entry.apiKey);
    }
    return secrets;
  }

  redactVaultSecrets(input) {
    let secrets = [];
    try {
      if (fs.existsSync(this.vaultPath)) {
        secrets = this.#collectAllSecretValues(this.#readState());
      }
    } catch {
      // Fallback to standard pattern redaction
    }
    return redactSecrets(input, secrets);
  }

  #audit(event) {
    const safeEvent = this.redactVaultSecrets(event);
    logAuditEvent(safeEvent, this.auditLogPath);
  }

  // --- Tab A: LLM Provider Keys ---

  setLlmKey({
    providerId,
    apiKey,
    baseUrl,
    modelId,
    label,
    customHeaders,
    isDefault = false,
    isFallback = false,
    agentOverrides = {},
  }) {
    const id = LlmProviderIdSchema.parse(providerId);
    const state = this.#readState();
    const existing = state.llmProviders[id];
    const resolvedKey = typeof apiKey === 'string' && apiKey.trim()
      ? apiKey.trim()
      : existing?.apiKey || '';
    if (!resolvedKey) {
      throw new Error('apiKey is required');
    }
    const now = new Date().toISOString();
    const preset = LLM_PROVIDERS[id];

    if (isDefault) {
      for (const p of Object.values(state.llmProviders)) p.isDefault = false;
    }
    if (isFallback) {
      for (const p of Object.values(state.llmProviders)) p.isFallback = false;
    }

    state.llmProviders[id] = {
      providerId: id,
      name: (typeof label === 'string' && label.trim()) ? label.trim() : (existing?.name || preset.name),
      apiKey: resolvedKey,
      maskedPreview: maskSecret(resolvedKey),
      baseUrl: baseUrl !== undefined ? baseUrl : (existing?.baseUrl ?? preset.defaultBaseUrl),
      modelId: modelId !== undefined ? modelId : (existing?.modelId ?? preset.defaultModel),
      customHeaders: customHeaders && typeof customHeaders === 'object' ? customHeaders : (existing?.customHeaders ?? {}),
      isDefault: Boolean(isDefault || existing?.isDefault),
      isFallback: Boolean(isFallback || existing?.isFallback),
      agentOverrides: { ...(existing?.agentOverrides ?? {}), ...agentOverrides },
      status: apiKey && apiKey.trim() ? 'untested' : (existing?.status ?? 'untested'),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      lastVerifiedAt: existing?.lastVerifiedAt ?? null,
      lastLatencyMs: existing?.lastLatencyMs ?? null,
      lastError: existing?.lastError ?? null,
    };

    this.#writeState(state);
    this.#audit({ eventType: 'vault_llm_key_set', providerId: id, isDefault, isFallback });
    return this.listLlmProviders().find((p) => p.providerId === id);
  }

  getLlmRuntimeConfig(providerId) {
    const id = LlmProviderIdSchema.parse(providerId);
    const state = this.#readState();
    const saved = state.llmProviders[id];
    if (!saved?.apiKey) return null;
    const preset = LLM_PROVIDERS[id];
    return {
      providerId: id,
      apiKey: saved.apiKey,
      baseUrl: saved.baseUrl || preset.defaultBaseUrl,
      modelId: saved.modelId || preset.defaultModel,
      customHeaders: saved.customHeaders || {},
    };
  }

  // --- Dedicated Per-Profile Encrypted API Keys ---

  setProfileKey(profileId, apiKey) {
    const cleanId = String(profileId || '').trim();
    if (!cleanId) throw new Error('profileId is required');
    if (!apiKey || typeof apiKey !== 'string' || !apiKey.trim()) {
      throw new Error('apiKey is required');
    }
    const state = this.#readState();
    state.profileKeys[cleanId] = {
      profileId: cleanId,
      apiKey: apiKey.trim(),
      maskedPreview: maskSecret(apiKey.trim()),
      updatedAt: new Date().toISOString(),
    };
    this.#writeState(state);
    this.#audit({ eventType: 'vault_profile_key_set', profileId: cleanId });
    return { profileId: cleanId, configured: true, maskedPreview: state.profileKeys[cleanId].maskedPreview };
  }

  getProfileKey(profileId) {
    const cleanId = String(profileId || '').trim();
    if (!cleanId) return null;
    const state = this.#readState();
    return state.profileKeys[cleanId]?.apiKey || null;
  }

  getProfileKeyMeta(profileId) {
    const cleanId = String(profileId || '').trim();
    if (!cleanId) return { configured: false, maskedPreview: null };
    const state = this.#readState();
    const entry = state.profileKeys[cleanId];
    return {
      configured: Boolean(entry?.apiKey),
      maskedPreview: entry?.maskedPreview || null,
    };
  }

  deleteProfileKey(profileId) {
    const cleanId = String(profileId || '').trim();
    const state = this.#readState();
    if (!state.profileKeys[cleanId]) return { deleted: false, profileId: cleanId };
    delete state.profileKeys[cleanId];
    this.#writeState(state);
    this.#audit({ eventType: 'vault_profile_key_deleted', profileId: cleanId });
    return { deleted: true, profileId: cleanId };
  }

  deleteLlmKey(providerId) {
    const id = LlmProviderIdSchema.parse(providerId);
    const state = this.#readState();
    if (!state.llmProviders[id]) return { deleted: false, providerId: id };
    delete state.llmProviders[id];
    this.#writeState(state);
    this.#audit({ eventType: 'vault_llm_key_deleted', providerId: id });
    return { deleted: true, providerId: id };
  }

  setDefaultLlmProvider(providerId) {
    const id = LlmProviderIdSchema.parse(providerId);
    const state = this.#readState();
    if (!state.llmProviders[id]) {
      throw new Error(`LLM provider "${id}" is not configured in vault`);
    }
    for (const p of Object.values(state.llmProviders)) p.isDefault = false;
    state.llmProviders[id].isDefault = true;
    state.llmProviders[id].updatedAt = new Date().toISOString();
    this.#writeState(state);
    this.#audit({ eventType: 'vault_llm_default_set', providerId: id });
    return { ok: true, providerId: id };
  }

  setFallbackLlmProvider(providerId) {
    const id = LlmProviderIdSchema.parse(providerId);
    const state = this.#readState();
    if (!state.llmProviders[id]) {
      throw new Error(`LLM provider "${id}" is not configured in vault`);
    }
    for (const p of Object.values(state.llmProviders)) p.isFallback = false;
    state.llmProviders[id].isFallback = true;
    state.llmProviders[id].updatedAt = new Date().toISOString();
    this.#writeState(state);
    this.#audit({ eventType: 'vault_llm_fallback_set', providerId: id });
    return { ok: true, providerId: id };
  }

  listLlmProviders() {
    const state = this.#readState();
    return Object.entries(LLM_PROVIDERS).map(([id, preset]) => {
      const saved = state.llmProviders[id];
      return {
        providerId: id,
        name: saved?.name || preset.name,
        category: preset.category || 'opensource',
        adapter: preset.adapter || 'openai-compatible',
        apiKeyEnv: preset.apiKeyEnv || null,
        configured: Boolean(saved),
        maskedPreview: saved ? saved.maskedPreview : null,
        baseUrl: saved?.baseUrl ?? preset.defaultBaseUrl,
        defaultBaseUrl: preset.defaultBaseUrl,
        modelId: saved?.modelId ?? preset.defaultModel,
        customHeaders: saved?.customHeaders ?? {},
        isDefault: Boolean(saved?.isDefault),
        isFallback: Boolean(saved?.isFallback),
        agentOverrides: saved?.agentOverrides ?? {},
        status: saved?.status ?? 'untested',
        createdAt: saved?.createdAt ?? null,
        updatedAt: saved?.updatedAt ?? null,
        lastVerifiedAt: saved?.lastVerifiedAt ?? null,
        lastLatencyMs: saved?.lastLatencyMs ?? null,
        lastError: saved?.lastError ?? null,
      };
    });
  }

  async testLlmKey(providerId) {
    const id = LlmProviderIdSchema.parse(providerId);
    const state = this.#readState();
    const entry = state.llmProviders[id];
    if (!entry) {
      return { providerId: id, status: 'untested', latencyMs: null, error: 'Not configured' };
    }
    if (typeof this.fetchImpl !== 'function') {
      return { providerId: id, status: 'untested', latencyMs: null, error: 'fetch unavailable' };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.testTimeoutMs);
    const started = Date.now();
    let status = 'invalid';
    let httpStatus = null;
    let error = null;

    try {
      const base = (entry.baseUrl || LLM_PROVIDERS[id].defaultBaseUrl).replace(/\/$/, '');
      if (!base) {
        return { providerId: id, status: 'invalid', latencyMs: 0, error: 'Base URL is required for this provider.' };
      }
      let url = `${base}/models`;
      let headers = { Authorization: `Bearer ${entry.apiKey}`, ...(entry.customHeaders || {}) };

      if (id === 'anthropic') {
        url = `${base}/models`;
        headers = { 'x-api-key': entry.apiKey, 'anthropic-version': '2023-06-01', ...(entry.customHeaders || {}) };
      } else if (id === 'google_gemini') {
        url = `${base}/models?key=${encodeURIComponent(entry.apiKey)}`;
        headers = { ...(entry.customHeaders || {}) };
      }

      const res = await this.fetchImpl(url, { method: 'GET', headers, signal: controller.signal });
      httpStatus = res.status;
      if (res.ok) {
        status = 'valid';
      } else if (res.status === 429) {
        status = 'rate_limited';
        error = 'Rate limited (HTTP 429)';
      } else if (res.status === 401 || res.status === 403) {
        status = 'invalid';
        error = `Invalid API key or forbidden (HTTP ${res.status})`;
      } else {
        status = 'invalid';
        error = `HTTP ${res.status}`;
      }
    } catch (err) {
      status = 'untested';
      error = this.redactVaultSecrets(String(err?.message || err));
    } finally {
      clearTimeout(timer);
    }

    const latencyMs = Date.now() - started;
    const now = new Date().toISOString();
    entry.status = status;
    entry.lastVerifiedAt = now;
    entry.lastLatencyMs = latencyMs;
    entry.lastError = error;
    entry.updatedAt = now;
    this.#writeState(state);
    this.#audit({ eventType: 'vault_llm_key_tested', providerId: id, status, httpStatus, latencyMs });

    return {
      providerId: id,
      status,
      latencyMs,
      httpStatus,
      lastVerifiedAt: now,
      error,
    };
  }

  // --- Tab B: Tool / MCP / Integration API Keys ---

  setApiKey({ keyName, value, description = '', capabilityId = null, approved = false }) {
    const cleanName = String(keyName || '').trim();
    if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(cleanName)) {
      throw new Error(`Invalid keyName "${keyName}": must match ^[A-Z][A-Z0-9_]{1,63}$`);
    }
    if (!value || typeof value !== 'string' || !value.trim()) {
      throw new Error('Secret value is required');
    }
    if (capabilityId && approved !== true) {
      throw new Error('Explicit human approval (approved: true) is required to bind a key to a capability');
    }

    const state = this.#readState();
    const now = new Date().toISOString();
    const existing = state.apiKeys[cleanName];
    const boundCapabilities = new Set(existing?.boundCapabilities ?? []);
    if (capabilityId && approved === true) {
      boundCapabilities.add(capabilityId);
    }

    state.apiKeys[cleanName] = {
      keyName: cleanName,
      value: value.trim(),
      maskedPreview: maskSecret(value.trim()),
      description: description || existing?.description || '',
      boundCapabilities: Array.from(boundCapabilities),
      status: 'untested',
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      lastVerifiedAt: existing?.lastVerifiedAt ?? null,
    };

    this.#writeState(state);
    this.#audit({
      eventType: 'vault_api_key_set',
      keyName: cleanName,
      boundCapabilities: state.apiKeys[cleanName].boundCapabilities,
    });

    return this.listApiKeys().find((k) => k.keyName === cleanName);
  }

  deleteApiKey(keyName) {
    const state = this.#readState();
    if (!state.apiKeys[keyName]) return { deleted: false, keyName };
    delete state.apiKeys[keyName];
    this.#writeState(state);
    this.#audit({ eventType: 'vault_api_key_deleted', keyName });
    return { deleted: true, keyName };
  }

  listApiKeys() {
    const state = this.#readState();
    return Object.values(state.apiKeys).map((k) => ({
      keyName: k.keyName,
      maskedPreview: k.maskedPreview,
      description: k.description || '',
      boundCapabilities: k.boundCapabilities || [],
      status: k.status || 'untested',
      createdAt: k.createdAt,
      updatedAt: k.updatedAt,
      lastVerifiedAt: k.lastVerifiedAt ?? null,
    }));
  }

  getKeyStatus(keyNames = []) {
    const state = this.#readState();
    const out = {};
    for (const name of keyNames) {
      const saved = state.apiKeys[name];
      out[name] = {
        configured: Boolean(saved),
        maskedPreview: saved ? saved.maskedPreview : null,
        boundCapabilities: saved?.boundCapabilities ?? [],
      };
    }
    return out;
  }

  bindKeyToCapability({ keyName, capabilityId, approved = false }) {
    if (approved !== true) {
      throw new Error('Explicit human approval (approved: true) is required to bind a key to a capability');
    }
    if (!capabilityId) throw new Error('capabilityId is required');
    const state = this.#readState();
    const entry = state.apiKeys[keyName];
    if (!entry) {
      throw new Error(`API key "${keyName}" is not configured in vault`);
    }
    const set = new Set(entry.boundCapabilities ?? []);
    set.add(capabilityId);
    entry.boundCapabilities = Array.from(set);
    entry.updatedAt = new Date().toISOString();
    this.#writeState(state);
    this.#audit({ eventType: 'vault_key_bound', keyName, capabilityId });
    return { ok: true, keyName, boundCapabilities: entry.boundCapabilities };
  }

  unbindCapability(capabilityId) {
    const state = this.#readState();
    let changed = 0;
    for (const entry of Object.values(state.apiKeys)) {
      const before = entry.boundCapabilities?.length ?? 0;
      entry.boundCapabilities = (entry.boundCapabilities ?? []).filter((id) => id !== capabilityId);
      if (entry.boundCapabilities.length !== before) {
        entry.updatedAt = new Date().toISOString();
        changed += 1;
      }
    }
    if (changed > 0) {
      this.#writeState(state);
      this.#audit({ eventType: 'vault_capability_unbound', capabilityId, unboundKeys: changed });
    }
    return { ok: true, capabilityId, unboundKeys: changed };
  }

  getScopedEnv(capabilityId, allowedKeyNames = []) {
    if (!capabilityId) return {};
    const state = this.#readState();
    const allowedSet = new Set(allowedKeyNames);
    const scoped = {};
    for (const [keyName, entry] of Object.entries(state.apiKeys)) {
      const isBound = Array.isArray(entry.boundCapabilities) && entry.boundCapabilities.includes(capabilityId);
      const isAllowed = allowedSet.size === 0 || allowedSet.has(keyName);
      if (isBound && isAllowed) {
        scoped[keyName] = entry.value;
      }
    }
    return scoped;
  }

  getVaultBadgeSummary() {
    const state = this.#readState();
    const llms = Object.values(state.llmProviders);
    const apis = Object.values(state.apiKeys);
    const defaultProvider = llms.find((p) => p.isDefault)?.providerId ?? null;
    const fallbackProvider = llms.find((p) => p.isFallback)?.providerId ?? null;
    return {
      configuredLlmCount: llms.length,
      configuredApiCount: apis.length,
      totalConfigured: llms.length + apis.length,
      defaultProvider,
      fallbackProvider,
    };
  }
}

export function createSecretsVault(options = {}) {
  return new SecretsVault(options);
}
