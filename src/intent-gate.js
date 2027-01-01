const GREETINGS_AND_ACKNOWLEDGMENTS = new Set([
  // English greetings / farewells / acknowledgments / fillers
  'hi',
  'hello',
  'hey',
  'hiya',
  'heya',
  'yo',
  'sup',
  'howdy',
  'greetings',
  'good morning',
  'good afternoon',
  'good evening',
  'good night',
  'morning',
  'afternoon',
  'evening',
  'bye',
  'goodbye',
  'good bye',
  'see you',
  'see ya',
  'cya',
  'later',
  'take care',
  'ok',
  'okay',
  'k',
  'kk',
  'okey',
  'alright',
  'all right',
  'sure',
  'yes',
  'yep',
  'yup',
  'yeah',
  'no',
  'nope',
  'nah',
  'thanks',
  'thank you',
  'thanks a lot',
  'thank you so much',
  'thx',
  'ty',
  'cheers',
  'appreciate it',
  'cool',
  'nice',
  'great',
  'awesome',
  'sweet',
  'perfect',
  'got it',
  'understood',
  'makes sense',
  'sounds good',
  'fair enough',
  'fine',
  'hmm',
  'hm',
  'uh',
  'oh',
  'ah',
  'wow',
  'lol',
  'haha',
  'hehe',
  'welcome',
  'no problem',
  'np',
  'never mind',
  'nevermind',
  'how are you',
  'hi how are you',
  'hello how are you',
  'hey how are you',
  'whats up',
  'what is up',
  'who are you',
  'what can you do',
  'hello there',
  'hey there',
  'hi there',
  'help',
  'test',
  'ping',
  // Common non-English greetings / acknowledgments
  'hola',
  'gracias',
  'adios',
  'bonjour',
  'salut',
  'merci',
  'hallo',
  'danke',
  'tschuess',
  'ciao',
  'grazie',
  'ola',
  'obrigado',
  'obrigada',
  'namaste',
  'dhanyavad',
  'shukriya',
  'konnichiwa',
  'arigato',
  'ni hao',
  'nihao',
  'xie xie',
  'annyeong',
  'salam',
  'assalamu alaikum',
]);

export const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'so', 'of', 'to', 'in', 'on', 'at', 'by',
  'for', 'with', 'about', 'from', 'into', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'do', 'does', 'did', 'have', 'has', 'had', 'can', 'could', 'will', 'would', 'shall', 'should',
  'may', 'might', 'must', 'i', 'you', 'we', 'they', 'he', 'she', 'it', 'my', 'your', 'our',
  'their', 'me', 'us', 'them', 'this', 'that', 'these', 'those', 'what', 'which', 'who', 'whom',
  'where', 'when', 'why', 'how', 'please', 'pls', 'just', 'very', 'really', 'some', 'any', 'all',
  'also', 'too', 'now', 'here', 'there', 'still', 'like', 'want', 'need', 'give', 'tell', 'show',
  'help', 'make', 'let', 'get', 'use', 'hi', 'hello', 'hey', 'thanks', 'thank', 'ok', 'okay',
  'sure', 'yes', 'no', 'bye', 'yo', 'skill', 'skills',
]);

const ACTION_VERBS_RE = /\b(search|find|browse|discover|install|connect|add|enable|disable|uninstall|query|run|execute|fetch|scrape|crawl|read|list|open|navigate|inspect|check|audit|review|summarize|send|post|create|update|delete|edit|modify|write|rename|move|organize|refactor|sync|deploy|analyze|clone|download|upload|export|import|compare|pull|push|commit|research|investigate)\b/i;

const INTEGRATION_TARGETS_RE = /\b(mcp|skill|skills|plugin|plugins|agent|agents|registry|marketplace|connector|github|gitlab|jira|linear|slack|notion|discord|postgres|postgresql|sqlite|mysql|mongodb|redis|supabase|database|db|sql|playwright|puppeteer|browser|selenium|cdp|filesystem|file system|folder|directory|workspace|mounted|readme|downloads|tavily|brave|firecrawl|obsidian|vault|docker|kubernetes|aws|gcp|azure|stripe|twilio|webhook|pull request|pull requests|pr|prs|repository|repositories|repo|repos|issue|issues|endpoint|rest api|graphql)\b/i;

const EXPLICIT_MARKETPLACE_VERB_RE = /\b(find|search|browse|discover|compare|install|add|connect|recommend|suggest|list|show|get|look for|looking for)\b/i;
const MARKETPLACE_NOUN_RE = /\b(mcp|mcp server|mcp servers|skill|skills|plugin|plugins|agent framework|agent frameworks|connector|connectors|registry|marketplace|integration|integrations)\b/i;

const GENERAL_QA_RE = /^(what is|what are|what's|whats|explain|define|why does|why do|why is|how does|how do|how is|difference between|compare|tell me about|can you explain|help me understand|write a|write me a|show me an example of|give me an example of)\b/i;

const URL_OR_PATH_OR_REPO_RE = /(https?:\/\/\S+|www\.\S+|\b[a-z0-9_.-]+\/[a-z0-9_.-]+\b|[a-z]:\\|\.(?:js|ts|py|md|json|yaml|yml|sql|csv|sh|ps1)\b)/i;

const ACTIONABLE_EXTERNAL_RE = /\b(my github|our github|my repo|our repo|my repos|our repos|open prs|open pull requests|pull requests|my database|our database|my db|our db|postgres db|postgresql db|sqlite db|query (?:the |my |our )?(?:postgres|postgresql|sqlite|mysql|database|db|sql)|send (?:a )?slack|slack message|slack channel|notion page|notion pages|notion database|search the web|web search|browse https?|scrape https?|crawl https?|inspect repo|read files|local files|filesystem|playwright|puppeteer|install\b|connect\b)\b/i;

export const INTENT_TYPES = Object.freeze({
  CONVERSATIONAL: 'conversational',
  GENERAL_QA: 'general_qa',
  ACTIONABLE_TASK: 'actionable_task',
  EXPLICIT_MARKETPLACE_SEARCH: 'explicit_marketplace_search',
});

/**
 * Normalizes raw user input for deterministic Stage 1 intent matching.
 * Strips emojis, symbols, and trailing/leading punctuation.
 */
export function normalizeIntentInput(input) {
  return String(input || '')
    .toLowerCase()
    .replace(/\p{Extended_Pictographic}/gu, ' ')
    .replace(/[\uFE0F\u200D]/g, '')
    .replace(/[^\p{L}\p{N}\s/:._\\-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,!?-]+|[\s.,!?-]+$/g, '')
    .trim();
}

/**
 * Validates that a search query is clean, domain-specific, and safe to send
 * to external registries (GitHub / Official MCP Registry).
 */
export function isValidSearchQuery(query) {
  const cleaned = normalizeIntentInput(query);
  if (!cleaned || cleaned.length < 3) return false;
  if (GREETINGS_AND_ACKNOWLEDGMENTS.has(cleaned)) return false;

  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ''))
    .filter(Boolean);
  if (tokens.length === 0) return false;

  const meaningful = tokens.filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  return meaningful.length > 0 && meaningful.join(' ').length >= 3;
}

/**
 * Stage 1: Zero-latency deterministic pre-filter.
 * Returns a classification object when trivially conversational, or null to proceed to Stage 2.
 */
export function stage1DeterministicFilter(rawInput) {
  const raw = String(rawInput || '').trim();
  const normalized = normalizeIntentInput(raw);

  // Empty or emoji/punctuation-only message
  if (!normalized) {
    return {
      intent: INTENT_TYPES.CONVERSATIONAL,
      stage: 1,
      confidence: 1.0,
      reason: 'Empty, punctuation-only, or emoji-only message.',
      shouldCheckInventory: false,
      shouldDiscover: false,
      shouldResearch: false,
    };
  }

  // Exact greeting / farewell / acknowledgment / light follow-up match
  if (GREETINGS_AND_ACKNOWLEDGMENTS.has(normalized)) {
    return {
      intent: INTENT_TYPES.CONVERSATIONAL,
      stage: 1,
      confidence: 0.99,
      reason: 'Greeting, farewell, acknowledgment, or casual reaction.',
      shouldCheckInventory: false,
      shouldDiscover: false,
      shouldResearch: false,
    };
  }

  // Prefix greeting with only casual follow-up words (e.g. "hi how are you today", "hey friend")
  const words = normalized.split(/\s+/);
  const hasAction = ACTION_VERBS_RE.test(normalized);
  const hasIntegration = INTEGRATION_TARGETS_RE.test(normalized);
  const hasRef = URL_OR_PATH_OR_REPO_RE.test(raw);

  if (
    !hasAction &&
    !hasIntegration &&
    !hasRef &&
    /^(hi|hello|hey|yo|hiya|hola|bonjour|hallo|ciao|namaste)\b/.test(normalized) &&
    words.length <= 6
  ) {
    return {
      intent: INTENT_TYPES.CONVERSATIONAL,
      stage: 1,
      confidence: 0.95,
      reason: 'Greeting with casual follow-up and no tool/task intent.',
      shouldCheckInventory: false,
      shouldDiscover: false,
      shouldResearch: false,
    };
  }

  // Short message (<= 3 words) with no action verb, URL/file/repo ref, or tool/integration keyword
  if (words.length <= 3 && !hasAction && !hasIntegration && !hasRef) {
    return {
      intent: INTENT_TYPES.CONVERSATIONAL,
      stage: 1,
      confidence: 0.9,
      reason: 'Short message without action verb, reference, or tool keyword.',
      shouldCheckInventory: false,
      shouldDiscover: false,
      shouldResearch: false,
    };
  }

  return null;
}

/**
 * Two-stage IntentGate executed BEFORE capability gap analysis, orchestrator research,
 * or any external GitHub / MCP Registry connector call.
 */
export function classifyIntent(rawInput, options = {}) {
  const stage1 = stage1DeterministicFilter(rawInput);
  if (stage1) return stage1;

  const raw = String(rawInput || '').trim();
  const normalized = normalizeIntentInput(raw);
  const hasUrlOrRepo = URL_OR_PATH_OR_REPO_RE.test(raw);
  const hasAction = ACTION_VERBS_RE.test(normalized);
  const hasIntegration = INTEGRATION_TARGETS_RE.test(normalized);
  const hasExplicitMarketplaceVerb = EXPLICIT_MARKETPLACE_VERB_RE.test(normalized);
  const hasMarketplaceNoun = MARKETPLACE_NOUN_RE.test(normalized);
  const hasExternalAction = ACTIONABLE_EXTERNAL_RE.test(normalized);
  const isQuestionForm = GENERAL_QA_RE.test(normalized) || /\?$/.test(raw);

  // Explicit marketplace search (e.g., "find an MCP server for Postgres", "install playwright")
  if (
    (hasExplicitMarketplaceVerb && hasMarketplaceNoun) ||
    /^(install|add|connect|enable|find|browse|discover)\s+(?:an?\s+)?(?:mcp|skill|plugin|agent|playwright|puppeteer|slack|notion|github|postgres|sqlite|tavily|brave|firecrawl)\b/i.test(normalized)
  ) {
    return {
      intent: INTENT_TYPES.EXPLICIT_MARKETPLACE_SEARCH,
      stage: 2,
      confidence: 0.95,
      reason: 'User explicitly requested discovering, browsing, comparing, or installing a capability.',
      shouldCheckInventory: true,
      shouldDiscover: true,
      shouldResearch: false,
    };
  }

  // General Q&A check BEFORE broad keyword matching so "What is an API?" or
  // "What is the difference between TCP and UDP?" or "Explain GitHub Actions" never triggers discovery
  if (
    GENERAL_QA_RE.test(normalized) &&
    !hasExternalAction &&
    !/\b(my|our)\b/.test(normalized) &&
    !hasUrlOrRepo
  ) {
    return {
      intent: INTENT_TYPES.GENERAL_QA,
      stage: 2,
      confidence: 0.92,
      reason: 'Conceptual or coding question answerable directly without external tools.',
      shouldCheckInventory: false,
      shouldDiscover: false,
      shouldResearch: false,
    };
  }

  // Concrete actionable task requiring external systems, URLs, repos, DBs, research, or tools
  const isResearchTask = /\b(research|investigate|shortlist|internships|jobs|opportunities|papers|benchmarks|news|compare)\b/i.test(normalized);
  if (hasExternalAction || (hasAction && (hasIntegration || hasUrlOrRepo || isResearchTask))) {
    return {
      intent: INTENT_TYPES.ACTIONABLE_TASK,
      stage: 2,
      confidence: 0.88,
      reason: 'Concrete external or multi-step task referencing actionable tools or targets.',
      shouldCheckInventory: true,
      shouldDiscover: true,
      shouldResearch: true,
    };
  }

  // Pure question with no external action target -> general_qa
  if (isQuestionForm && !hasExternalAction) {
    return {
      intent: INTENT_TYPES.GENERAL_QA,
      stage: 2,
      confidence: 0.8,
      reason: 'General question with no concrete external tool action.',
      shouldCheckInventory: false,
      shouldDiscover: false,
      shouldResearch: false,
    };
  }

  // Conservative fallback: NEVER trigger external registry discovery on ambiguous / low-confidence input
  // (especially when no LLM key is configured in the vault).
  const hasLlmKey = Boolean(options.hasLlmKey);
  return {
    intent: hasAction ? INTENT_TYPES.GENERAL_QA : INTENT_TYPES.CONVERSATIONAL,
    stage: 2,
    confidence: 0.55,
    reason: hasLlmKey
      ? 'Ambiguous intent; defaulting conservatively without external discovery.'
      : 'No LLM key configured and no explicit tool intent; skipping external discovery.',
    shouldCheckInventory: false,
    shouldDiscover: false,
    shouldResearch: false,
  };
}
