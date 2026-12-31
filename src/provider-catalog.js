import { z } from 'zod';

export const PROVIDER_CATEGORIES = Object.freeze([
  { id: 'google', label: 'Google (Gemini)', providerIds: ['google_gemini'] },
  { id: 'xai', label: 'xAI (Grok)', providerIds: ['xai'] },
  { id: 'openai', label: 'OpenAI (ChatGPT)', providerIds: ['openai'] },
  { id: 'anthropic', label: 'Anthropic (Claude)', providerIds: ['anthropic'] },
  {
    id: 'opensource',
    label: 'Open-Source & Custom',
    providerIds: ['openrouter', 'groq', 'together', 'fireworks', 'deepinfra', 'huggingface', 'mistral', 'azure_openai', 'custom_openai'],
  },
]);

export const ASSIGNABLE_ROLES = Object.freeze([
  'default',
  'orchestrator',
  'supervisor',
  'planner',
  'researcher',
  'browser',
  'memory',
  'evolution',
  'auditor',
]);

/**
 * Up-to-date starter catalog per provider so lists are immediately usable before a key is entered.
 * Live model discovery merges on top of these without overwriting user renames/custom entries.
 */
export const STARTER_MODEL_CATALOG = Object.freeze({
  google_gemini: [
    { modelId: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite', contextWindow: 1000000, tags: ['fast', 'default'] },
    { modelId: 'gemini-3.5-flash', name: 'Gemini 3.5 Flash', contextWindow: 1000000, tags: ['fast'] },
    { modelId: 'gemini-4-carbon', name: 'Gemini 4 Carbon', contextWindow: 1000000, tags: ['flagship', 'reasoning'] },
    { modelId: 'gemini-4-neon', name: 'Gemini 4 Neon', contextWindow: 1000000, tags: ['frontier', 'agentic'] },
    { modelId: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', contextWindow: 1000000, tags: ['efficient'] },
    { modelId: 'gemini-4-helium', name: 'Gemini 4 Helium', contextWindow: 1000000, tags: ['efficient'] },
    { modelId: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash', contextWindow: 1000000, tags: ['fast'] },
  ],
  xai: [
    { modelId: 'grok-4.7', name: 'Grok 4.7 (Build)', contextWindow: 256000, tags: ['flagship', 'coding'] },
    { modelId: 'grok-4.6', name: 'Grok 4.6', contextWindow: 256000, tags: ['agentic'] },
    { modelId: 'grok-4.5', name: 'Grok 4.5', contextWindow: 256000, tags: ['coding', 'reasoning'] },
    { modelId: 'grok-4.3', name: 'Grok 4.3', contextWindow: 256000, tags: ['budget'] },
    { modelId: 'grok-4.20', name: 'Grok 4.20', contextWindow: 256000, tags: ['reasoning', 'fast'] },
  ],
  openai: [
    { modelId: 'gpt-6.3-astra', name: 'GPT-6.3 Astra', contextWindow: 1000000, tags: ['flagship', 'multimodal'] },
    { modelId: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', contextWindow: 1000000, tags: ['balanced', 'coding'] },
    { modelId: 'gpt-6.2-cyber', name: 'GPT-6.2 Cyber', contextWindow: 1000000, tags: ['security'] },
    { modelId: 'gpt-6-luna', name: 'GPT-6 Luna', contextWindow: 512000, tags: ['fast', 'budget'] },
    { modelId: 'gpt-6.1-sol', name: 'GPT-6.1 Sol', contextWindow: 512000, tags: ['balanced'] },
    { modelId: 'gpt-6.1-terra', name: 'GPT-6.1 Terra', contextWindow: 512000, tags: [] },
    { modelId: 'gpt-5-mini', name: 'GPT-5 Mini', contextWindow: 256000, tags: ['legacy'] },
  ],
  anthropic: [
    { modelId: 'claude-fable-5-2', name: 'Claude Fable 5.2', contextWindow: 200000, tags: ['flagship', 'reasoning'] },
    { modelId: 'claude-opus-5-6', name: 'Claude Opus 5.6', contextWindow: 200000, tags: ['agentic', 'coding'] },
    { modelId: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6', contextWindow: 200000, tags: ['balanced'] },
    { modelId: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', contextWindow: 200000, tags: ['fast', 'budget'] },
  ],
  openrouter: [
    { modelId: 'openrouter/auto', name: 'OpenRouter Auto', contextWindow: 200000, tags: ['open-source', 'router'] },
    { modelId: 'deepseek/deepseek-v4-pro', name: 'DeepSeek V4 Pro', contextWindow: 128000, tags: ['open-source', 'reasoning'] },
    { modelId: 'deepseek/deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash', contextWindow: 128000, tags: ['open-source', 'fast'] },
    { modelId: 'qwen/qwen3-coder-plus', name: 'Qwen3 Coder Plus', contextWindow: 128000, tags: ['open-source', 'coding'] },
    { modelId: 'qwen/qwen3.6-plus', name: 'Qwen3.6 Plus', contextWindow: 128000, tags: ['open-source'] },
    { modelId: 'meta-llama/llama-4-maverick', name: 'Llama 4 Maverick', contextWindow: 1000000, tags: ['open-source'] },
    { modelId: 'mistralai/devstral-medium', name: 'Devstral Medium', contextWindow: 128000, tags: ['open-source', 'coding'] },
    { modelId: 'mistralai/devstral-small-1.1', name: 'Devstral Small 1.1', contextWindow: 128000, tags: ['open-source', 'fast'] },
    { modelId: 'moonshotai/kimi-k3', name: 'Kimi K3', contextWindow: 256000, tags: ['open-source', 'reasoning'] },
    { modelId: 'moonshotai/kimi-k3.2-flash', name: 'Kimi K3.2 Flash', contextWindow: 256000, tags: ['open-source', 'fast'] },
  ],
  groq: [
    { modelId: 'meta-llama/llama-4-maverick-17b-128e-instruct', name: 'Llama 4 Maverick 17B', contextWindow: 131072, tags: ['open-source', 'fast'] },
    { modelId: 'qwen3-32b', name: 'Qwen3 32B', contextWindow: 131072, tags: ['open-source', 'fast'] },
    { modelId: 'moonshotai/kimi-k2-instruct', name: 'Kimi K2 Instruct', contextWindow: 131072, tags: ['open-source'] },
    { modelId: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B Versatile', contextWindow: 128000, tags: ['open-source', 'legacy'] },
  ],
  together: [
    { modelId: 'deepseek-ai/DeepSeek-V4-Pro', name: 'DeepSeek V4 Pro', contextWindow: 128000, tags: ['open-source', 'reasoning'] },
    { modelId: 'Qwen/Qwen3-235B-A22B', name: 'Qwen3 235B A22B', contextWindow: 131072, tags: ['open-source', 'reasoning'] },
    { modelId: 'Qwen/Qwen3-32B', name: 'Qwen3 32B', contextWindow: 131072, tags: ['open-source'] },
    { modelId: 'meta-llama/Llama-4-Maverick-17B-128E-Instruct-FP8', name: 'Llama 4 Maverick FP8', contextWindow: 1000000, tags: ['open-source'] },
  ],
  fireworks: [
    { modelId: 'accounts/fireworks/models/deepseek-v4-pro', name: 'DeepSeek V4 Pro', contextWindow: 128000, tags: ['open-source', 'reasoning'] },
    { modelId: 'accounts/fireworks/models/deepseek-v4.1-flash-1214', name: 'DeepSeek V4.1 Flash', contextWindow: 128000, tags: ['open-source', 'fast'] },
    { modelId: 'accounts/fireworks/models/qwen3-vl-8b-instruct', name: 'Qwen3 VL 8B Instruct', contextWindow: 131072, tags: ['open-source', 'vision'] },
  ],
  deepinfra: [
    { modelId: 'deepseek-ai/DeepSeek-V4-Pro', name: 'DeepSeek V4 Pro', contextWindow: 128000, tags: ['open-source', 'reasoning'] },
    { modelId: 'deepseek-ai/DeepSeek-V4.1-Flash-1214', name: 'DeepSeek V4.1 Flash', contextWindow: 128000, tags: ['open-source', 'fast'] },
    { modelId: 'mistralai/Mistral-Small-3.2-24B-Instruct-2506', name: 'Mistral Small 3.2 24B', contextWindow: 128000, tags: ['open-source'] },
  ],
  huggingface: [
    { modelId: 'deepseek-ai/DeepSeek-V4-Pro', name: 'DeepSeek V4 Pro', contextWindow: 128000, tags: ['open-source', 'reasoning'] },
    { modelId: 'Qwen/Qwen3-32B', name: 'Qwen3 32B', contextWindow: 131072, tags: ['open-source'] },
    { modelId: 'meta-llama/Llama-4-Maverick-17B-128E-Instruct', name: 'Llama 4 Maverick 17B', contextWindow: 1000000, tags: ['open-source'] },
  ],
  mistral: [
    { modelId: 'mistral-large-latest', name: 'Mistral Large', contextWindow: 128000, tags: ['open-source'] },
    { modelId: 'devstral-medium-latest', name: 'Devstral Medium', contextWindow: 128000, tags: ['open-source', 'coding'] },
    { modelId: 'mistral-small-latest', name: 'Mistral Small', contextWindow: 128000, tags: ['open-source', 'fast'] },
    { modelId: 'codestral-latest', name: 'Codestral', contextWindow: 256000, tags: ['open-source', 'coding'] },
  ],
  azure_openai: [
    { modelId: 'gpt-6.3-astra', name: 'Azure GPT-6.3 Astra', contextWindow: 1000000, tags: ['flagship'] },
    { modelId: 'gpt-6.2-sol', name: 'Azure GPT-6.2 Sol', contextWindow: 1000000, tags: ['balanced'] },
  ],
  custom_openai: [],
});

export const ModelProfileParametersSchema = z.object({
  temperature: z.number().min(0).max(2).default(0.7),
  maxTokens: z.number().int().positive().max(200000).default(2048),
  systemPromptPrefix: z.string().max(4000).default(''),
  reasoningEffort: z.enum(['', 'low', 'medium', 'high']).default(''),
});

export const ModelProfileInputSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-_]{1,63}$/).optional(),
  name: z.string().trim().min(1).max(100),
  providerId: z.string().trim().min(1),
  modelId: z.string().trim().min(1).max(200),
  displayName: z.string().trim().max(120).optional().default(''),
  apiKeySource: z.enum(['provider', 'dedicated']).default('provider'),
  baseUrlOverride: z.string().trim().optional().default(''),
  parameters: ModelProfileParametersSchema.optional().default({}),
  fallbackProfileId: z.string().nullable().optional().default(null),
  assignedRole: z.enum(ASSIGNABLE_ROLES).default('default'),
  isDefault: z.boolean().optional().default(false),
});

export const ModelOverrideSchema = z.object({
  providerId: z.string().trim().min(1),
  modelId: z.string().trim().min(1).max(200),
  displayName: z.string().trim().max(120).optional(),
  favorite: z.boolean().optional(),
  hidden: z.boolean().optional(),
});

export const STT_PROVIDERS = Object.freeze(['auto', 'gemini', 'browser', 'groq', 'openai', 'custom']);
export const TTS_PROVIDERS = Object.freeze(['edge_tts', 'openai', 'cartesia', 'elevenlabs', 'deepgram']);

export const VoiceConfigSchema = z.object({
  sttProvider: z.enum(STT_PROVIDERS).default('auto'),
  sttBaseUrl: z.string().trim().max(300).default(''),
  sttModel: z.string().trim().max(160).default(''),
  sttLanguage: z.string().trim().min(1).max(20).default('en'),
  ttsProvider: z.enum(TTS_PROVIDERS).default('edge_tts'),
  ttsVoice: z.string().trim().max(160).default(''),
});

export const DEFAULT_VOICE_CONFIG = Object.freeze({
  sttProvider: 'auto',
  sttBaseUrl: '',
  sttModel: '',
  sttLanguage: 'en',
  ttsProvider: 'edge_tts',
  ttsVoice: '',
});

/**
 * Normalizes a chat completions URL from a provider base URL.
 */
export function resolveChatEndpoint(providerAdapter, rawBaseUrl) {
  const base = String(rawBaseUrl || '').trim().replace(/\/$/, '');
  if (!base) return '';
  if (providerAdapter === 'anthropic') {
    return base.endsWith('/messages') ? base : `${base}/messages`;
  }
  if (providerAdapter === 'gemini') {
    return base;
  }
  if (providerAdapter === 'ollama') {
    return base.endsWith('/api/chat') ? base : `${base}/api/chat`;
  }
  return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
}

/**
 * Maps HTTP status codes to clear, actionable BYOK error messages.
 */
export function formatProviderHttpError(providerName, status, detail = '') {
  const suffix = detail ? `: ${String(detail).slice(0, 180)}` : '';
  if (status === 401 || status === 403) {
    return `${providerName} rejected the API key (HTTP ${status}). Verify your key in Models & Providers${suffix}`;
  }
  if (status === 429) {
    return `${providerName} rate limit exceeded (HTTP 429). Retry later or configure a fallback profile${suffix}`;
  }
  if (status === 404) {
    return `${providerName} model or endpoint not found (HTTP 404). Verify the exact model ID and Base URL${suffix}`;
  }
  return `${providerName} error HTTP ${status}${suffix}`;
}
