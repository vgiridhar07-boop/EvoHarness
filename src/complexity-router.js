import { classifyIntent, INTENT_TYPES } from './intent-gate.js';

export const COMPLEXITY_TIERS = Object.freeze({
  TIER_1_SIMPLE: 'tier_1_simple',
  TIER_2_MODERATE: 'tier_2_moderate',
  TIER_3_COMPLEX: 'tier_3_complex',
});

const DOMAIN_GROUPS = Object.freeze({
  research: /\b(research|investigate|search|benchmark|paper|papers|compare|sources?|opportunities|internships)\b/i,
  browser: /\b(browser|playwright|cdp|scrape|crawl|webpage|dom|navigate|screenshot|url|https?:\/\/)\b/i,
  memory: /\b(obsidian|vault|memory|notes?|persist|remember|lesson)\b/i,
  evolution: /\b(evolve|evolution|mutate|mutation|refactor|optimize|improve|worktree|rollback)\b/i,
  security_audit: /\b(audit|security|verify|compliance|review|validate|red[- ]?team)\b/i,
  database_or_ext: /\b(postgres|sqlite|mysql|sql|database|slack|notion|github|jira|linear|email|gmail)\b/i,
});

/**
 * Classifies incoming request complexity BEFORE spawning a multi-level agent hierarchy.
 *
 * - Tier 1 (Simple): Greetings, chitchat, single-step Q&A, or trivial single-domain requests.
 * - Tier 2 (Moderate): Tasks spanning 2 distinct specialist domains or explicit multi-worker tasks.
 * - Tier 3 (Complex): Tasks spanning 3+ domains / multi-workstream compound objectives.
 */
export function classifyComplexityTier(objective, options = {}) {
  const text = String(objective || '').trim();
  const intentResult = options.intentResult || classifyIntent(text, { hasLlmKey: options.hasLlmKey });

  if (options.explicitTier && Object.values(COMPLEXITY_TIERS).includes(options.explicitTier)) {
    return {
      tier: options.explicitTier,
      levelDepth: options.explicitTier === COMPLEXITY_TIERS.TIER_3_COMPLEX ? 3 : options.explicitTier === COMPLEXITY_TIERS.TIER_2_MODERATE ? 2 : 1,
      spawnSupervisors: options.explicitTier === COMPLEXITY_TIERS.TIER_3_COMPLEX,
      domains: [],
      intentResult,
      reason: `Explicit tier override: ${options.explicitTier}`,
    };
  }

  if (
    intentResult.intent === INTENT_TYPES.CONVERSATIONAL ||
    intentResult.intent === INTENT_TYPES.GENERAL_QA
  ) {
    return {
      tier: COMPLEXITY_TIERS.TIER_1_SIMPLE,
      levelDepth: 1,
      spawnSupervisors: false,
      domains: [],
      intentResult,
      reason: `Intent "${intentResult.intent}" runs on Level 1 fast-path without spawning supervisors or multi-wave DAGs.`,
    };
  }

  if (options.enableComplexityRouting === false) {
    return {
      tier: COMPLEXITY_TIERS.TIER_3_COMPLEX,
      levelDepth: 3,
      spawnSupervisors: true,
      domains: Object.keys(DOMAIN_GROUPS).filter((k) => DOMAIN_GROUPS[k].test(text)),
      intentResult,
      reason: 'Complexity routing disabled; defaulting to full hierarchical execution.',
    };
  }

  const matchedDomains = Object.entries(DOMAIN_GROUPS)
    .filter(([, re]) => re.test(text))
    .map(([name]) => name);

  const hasSubtasks = Array.isArray(options.subtasks) && options.subtasks.length >= 4;
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  const hasCompoundConj = /\b(and then|as well as|additionally|simultaneously|in parallel|while also)\b/i.test(text) ||
    (text.match(/,|;|\band\b/gi) || []).length >= 2;

  if (matchedDomains.length >= 3 || (matchedDomains.length >= 2 && (hasCompoundConj || hasSubtasks || wordCount >= 18))) {
    return {
      tier: COMPLEXITY_TIERS.TIER_3_COMPLEX,
      levelDepth: 3,
      spawnSupervisors: true,
      domains: matchedDomains,
      intentResult,
      reason: `Multi-workstream objective across ${matchedDomains.length} domains (${matchedDomains.join(', ')}) warrants Level 2 supervisors and parallel Level 3 workers.`,
    };
  }

  if (matchedDomains.length >= 2 || hasSubtasks || intentResult.intent === INTENT_TYPES.EXPLICIT_MARKETPLACE_SEARCH) {
    return {
      tier: COMPLEXITY_TIERS.TIER_2_MODERATE,
      levelDepth: 2,
      spawnSupervisors: false,
      domains: matchedDomains,
      intentResult,
      reason: `Moderate task spanning ${matchedDomains.length || 1} domain(s) executes Level 1 Master -> parallel Level 3 workers.`,
    };
  }

  return {
    tier: COMPLEXITY_TIERS.TIER_1_SIMPLE,
    levelDepth: 1,
    spawnSupervisors: false,
    domains: matchedDomains,
    intentResult,
    reason: 'Single-step or single-domain task runs fast-path with minimal agent overhead.',
  };
}
