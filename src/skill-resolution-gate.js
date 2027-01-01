import { z } from 'zod';
import { classifyIntent, INTENT_TYPES, isValidSearchQuery } from './intent-gate.js';
import { logAuditEvent, redactSecrets } from './security.js';

export const RESOLUTION_TYPES = Object.freeze({
  INBUILT_SUFFICIENT: 'INBUILT_SUFFICIENT',
  PARTIAL_GAP: 'PARTIAL_GAP',
  FULL_GAP: 'FULL_GAP',
  CONFIG_REQUIRED: 'CONFIG_REQUIRED',
  NATIVE_LLM_SUFFICIENT: 'NATIVE_LLM_SUFFICIENT',
  EXPLICIT_USER_SEARCH_REQUEST: 'EXPLICIT_USER_SEARCH_REQUEST',
});

export const MatchedLocalSkillSchema = z.object({
  skillId: z.string().min(1),
  source: z.enum(['inbuilt', 'installed', 'mcp']),
  coversSubtasks: z.array(z.string()).default([]),
  status: z.enum(['ready', 'needs_config']),
});

export const MissingCapabilitySchema = z.object({
  subtask: z.string().min(1),
  requiredCapability: z.string().min(1),
  reasonLocalInsufficient: z.string().min(1),
  searchQuery: z.string().min(1),
});

export const MissingConfigSkillSchema = z.object({
  skillId: z.string().min(1),
  missingKeys: z.array(z.string()).default([]),
});

export const SkillResolutionDecisionSchema = z.object({
  resolution: z.enum([
    RESOLUTION_TYPES.INBUILT_SUFFICIENT,
    RESOLUTION_TYPES.PARTIAL_GAP,
    RESOLUTION_TYPES.FULL_GAP,
    RESOLUTION_TYPES.CONFIG_REQUIRED,
    RESOLUTION_TYPES.NATIVE_LLM_SUFFICIENT,
    RESOLUTION_TYPES.EXPLICIT_USER_SEARCH_REQUEST,
  ]),
  canCompleteWithLocalSkills: z.boolean(),
  shouldSearchExternalSkills: z.boolean(),
  matchedLocalSkills: z.array(MatchedLocalSkillSchema).default([]),
  missingCapabilities: z.array(MissingCapabilitySchema).default([]),
  missingConfigSkills: z.array(MissingConfigSkillSchema).default([]),
  reasoning: z.string().min(1),
});

/**
 * Known external capability domains used for deterministic matching and gap detection.
 * Actual coverage is ALWAYS evaluated against the live Unified Local Skill Inventory.
 */
export const RESOLUTION_CAPABILITY_DOMAINS = Object.freeze([
  {
    domain: 'web_search',
    preferredType: 'mcp_server',
    searchQuery: 'web search mcp server',
    whyNeeded: 'Perform live web searches and retrieve grounded external results.',
    keywords: ['web search', 'search the web', 'tavily', 'brave search', 'serp', 'google search'],
    skillMatchTerms: ['web_search', 'firecrawl', 'tavily', 'brave search', 'research-engine'],
  },
  {
    domain: 'github',
    preferredType: 'mcp_server',
    searchQuery: 'github mcp server',
    whyNeeded: 'Query repositories, issues, pull requests, and code on GitHub.',
    keywords: ['github', 'repo', 'repository', 'repositories', 'pull request', 'pull requests', 'pr', 'prs', 'commit', 'issue', 'issues'],
    skillMatchTerms: ['github-mcp', 'github mcp', 'pull request', 'github'],
    excludeIds: ['github-discovery'],
  },
  {
    domain: 'database_sql',
    preferredType: 'mcp_server',
    searchQuery: 'postgres sqlite sql mcp server',
    whyNeeded: 'Query and inspect structured SQL databases safely.',
    keywords: ['sql', 'postgres', 'postgresql', 'sqlite', 'mysql', 'database', 'db', 'schema'],
    skillMatchTerms: ['sql', 'postgres', 'postgresql', 'sqlite', 'mysql', 'database', 'database_sql'],
  },
  {
    domain: 'filesystem',
    preferredType: 'local_tool',
    searchQuery: 'filesystem mcp server',
    whyNeeded: 'Read, search, edit, create, organize, and manage files inside mounted local or browser workspaces.',
    keywords: [
      'filesystem',
      'file system',
      'read files',
      'local files',
      'mounted folder',
      'project folder',
      'this folder',
      'my folder',
      'in the folder',
      'folder',
      'directory',
      'workspace',
      'create a readme',
      'create readme',
      'notes.md',
      'edit file',
      'write file',
      'create file',
      'rename file',
      'move file',
      'delete file',
      'organize the files',
      'organize files',
      'downloads/',
      'refactor files',
    ],
    skillMatchTerms: ['local-workspace-fs', 'local_workspace_fs', 'workspace', 'filesystem', 'file system', 'read_file', 'write_file', 'edit_file'],
  },
  {
    domain: 'browser_automation',
    preferredType: 'mcp_server',
    searchQuery: 'playwright browser mcp server',
    whyNeeded: 'Automate browser navigation, DOM extraction, and screenshots.',
    keywords: ['browser', 'playwright', 'puppeteer', 'scrape', 'scraping', 'crawl', 'webpage', 'dom', 'cdp', 'browse'],
    skillMatchTerms: ['browser_automation', 'browser-agent', 'playwright', 'puppeteer', 'cdp', 'scrape'],
  },
  {
    domain: 'slack',
    preferredType: 'mcp_server',
    searchQuery: 'slack mcp server',
    whyNeeded: 'Read or send messages in Slack channels.',
    keywords: ['slack', 'slack channel', 'slack message', 'post to slack'],
    skillMatchTerms: ['slack'],
  },
  {
    domain: 'notion',
    preferredType: 'mcp_server',
    searchQuery: 'notion mcp server',
    whyNeeded: 'Search and update Notion pages and databases.',
    keywords: ['notion', 'notion page', 'notion pages', 'notion database'],
    skillMatchTerms: ['notion'],
  },
  {
    domain: 'discord',
    preferredType: 'mcp_server',
    searchQuery: 'discord mcp server',
    whyNeeded: 'Read or send messages in Discord channels.',
    keywords: ['discord'],
    skillMatchTerms: ['discord'],
  },
  {
    domain: 'jira',
    preferredType: 'mcp_server',
    searchQuery: 'jira mcp server',
    whyNeeded: 'Create, search, and update Jira issues.',
    keywords: ['jira', 'jira ticket', 'jira issue'],
    skillMatchTerms: ['jira'],
  },
  {
    domain: 'linear',
    preferredType: 'mcp_server',
    searchQuery: 'linear mcp server',
    whyNeeded: 'Manage issues and projects in Linear.',
    keywords: ['linear issue', 'linear ticket', 'linear project'],
    skillMatchTerms: ['linear'],
  },
  {
    domain: 'email',
    preferredType: 'mcp_server',
    searchQuery: 'email gmail mcp server',
    whyNeeded: 'Read, search, or send emails through an email provider.',
    keywords: ['gmail', 'send email', 'send an email', 'outlook', 'imap', 'smtp', 'inbox'],
    skillMatchTerms: ['gmail', 'email', 'smtp', 'imap', 'outlook'],
  },
  {
    domain: 'calendar',
    preferredType: 'mcp_server',
    searchQuery: 'google calendar mcp server',
    whyNeeded: 'Read availability and manage calendar events.',
    keywords: ['google calendar', 'gcal', 'calendar event', 'schedule a meeting'],
    skillMatchTerms: ['calendar', 'gcal'],
  },
  {
    domain: 'pdf_processing',
    preferredType: 'agent_skill',
    searchQuery: 'pdf skill mcp server',
    whyNeeded: 'Parse, convert, merge, or extract structured data from PDF files.',
    keywords: ['pdf', 'convert pdf', 'merge pdf', 'extract pdf', 'parse pdf'],
    skillMatchTerms: ['pdf'],
  },
  {
    domain: 'http_fetch',
    preferredType: 'mcp_server',
    searchQuery: 'fetch http mcp server',
    whyNeeded: 'Fetch web pages and APIs over HTTP.',
    keywords: ['http fetch', 'rest api', 'webhook', 'endpoint'],
    skillMatchTerms: ['http_fetch', 'fetch', 'http'],
  },
  {
    domain: 'memory_notes',
    preferredType: 'agent_skill',
    searchQuery: 'obsidian memory notes skill',
    whyNeeded: 'Persist and query structured markdown notes and knowledge.',
    keywords: ['obsidian', 'memory', 'vault', 'wikilink', 'notes', 'knowledge base'],
    skillMatchTerms: ['memory_notes', 'obsidian-memory', 'obsidian', 'vault'],
  },
  {
    domain: 'code_review',
    preferredType: 'agent_skill',
    searchQuery: 'code review skill',
    whyNeeded: 'Apply structured code review, security, and quality checklists.',
    keywords: ['code review', 'review my code', 'review code', 'pr review', 'audit code', 'audit this', 'security audit', 'refactor', 'ponytail'],
    skillMatchTerms: ['code_review', 'ponytail-review', 'ponytail-audit', 'ponytail', 'requesting-code-review', 'untangle-codebase'],
  },
  {
    domain: 'data_analysis',
    preferredType: 'plugin',
    searchQuery: 'data analysis csv json',
    whyNeeded: 'Analyze tabular datasets, metrics, and statistics.',
    keywords: ['data analysis', 'csv', 'statistics', 'chart'],
    skillMatchTerms: ['data_analysis', 'csv', 'statistics', 'analytics'],
  },
  {
    domain: 'research',
    preferredType: 'mcp_server',
    searchQuery: 'web research mcp server',
    whyNeeded: 'Gather and cross-verify external evidence from multiple sources.',
    keywords: ['research', 'investigate', 'shortlist', 'internships'],
    skillMatchTerms: ['research', 'research-engine', 'browser-agent'],
  },
]);

export const SKILL_RESOLUTION_POLICY_PROMPT = [
  '## Skill Resolution Policy (Inbuilt-Skills-First)',
  '1. Always inspect the provided `INBUILT_AND_INSTALLED_SKILLS` list before proposing any tool discovery.',
  '2. Never request or invoke external skill discovery, GitHub search, or marketplace lookup when existing inbuilt/installed skills or native LLM reasoning can complete the task.',
  '3. Only emit a `capability_gap` discovery request when a concrete, non-trivial execution requirement cannot be satisfied by any local skill, and specify the exact missing capability.',
  '4. Never trigger external skill search for greetings, chitchat, conceptual Q&A, or tasks blocked solely by missing API keys/credentials on an existing skill (report CONFIG_REQUIRED instead).',
].join('\n');

const EXPLICIT_SEARCH_OVERRIDE_RE = /\b(search|find|browse|discover|look for|looking for)\b[\s\S]{0,60}\b(github|marketplace|registry|skills\.sh|new|better|another|more)?\s*(skill|skills|mcp|mcp server|mcp servers|plugin|plugins|connector|connectors)\b/i;

function matchesKeyword(text, kw) {
  const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${escaped}\\b`, 'i').test(text);
}

function extractExplicitSearchQuery(rawObjective) {
  const cleaned = String(rawObjective || '')
    .replace(/\b(please|can you|could you|help me|search|find|browse|discover|for|me|a|an|the|better|new|another|on|in|github|marketplace|registry|skills\.sh|install|add|connect)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (isValidSearchQuery(cleaned)) return cleaned;
  if (isValidSearchQuery(rawObjective)) return String(rawObjective).trim();
  return 'agent skill mcp server';
}

function inventoryItemMatchesDomain(item, spec) {
  if (!item) return false;
  if (Array.isArray(spec.excludeIds) && spec.excludeIds.includes(item.id)) return false;

  const caps = new Set((item.capabilities || []).map((c) => String(c).toLowerCase()));
  // Match structured identity/capabilities by default so prose mentions in unrelated SKILL.md
  // descriptions (e.g. "database-like views" or "Notion exports") never masquerade as executable tools.
  const structuredHaystack = `${item.id} ${item.name}`.toLowerCase();
  const haystack =
    item.source === 'mcp'
      ? `${item.id} ${item.name} ${item.description || ''}`.toLowerCase()
      : structuredHaystack;

  if (caps.has(spec.domain.toLowerCase())) return true;
  if (Array.isArray(spec.skillMatchTerms)) {
    return spec.skillMatchTerms.some((term) => {
      const t = term.toLowerCase();
      if (caps.has(t)) return true;
      return matchesKeyword(haystack, t);
    });
  }
  return spec.keywords.some((kw) => matchesKeyword(haystack, kw));
}

function isDomainCoveredByMatched(cap, matchedLocalSkills, domainSpecByName) {
  const needle = String(cap || '').toLowerCase();
  return matchedLocalSkills.some((m) => {
    if (m.status !== 'ready') return false;
    const spec = domainSpecByName.get(needle);
    if (!spec) return false;
    return m.coversSubtasks.some((s) => s.toLowerCase().includes(needle.replace(/_/g, ' ')) || s === needle);
  });
}

/**
 * Hard runtime rule enforcer — guarantees invariants regardless of whether a decision
 * came from deterministic evaluation or an LLM evaluator callback.
 */
export function enforceGateInvariants(decision) {
  const parsed = SkillResolutionDecisionSchema.parse(decision);
  const domainSpecByName = new Map(RESOLUTION_CAPABILITY_DOMAINS.map((d) => [d.domain, d]));

  let matchedLocalSkills = [...parsed.matchedLocalSkills];
  let missingCapabilities = [...parsed.missingCapabilities];
  let missingConfigSkills = [...parsed.missingConfigSkills];
  let resolution = parsed.resolution;
  let canCompleteWithLocalSkills = parsed.canCompleteWithLocalSkills;
  let shouldSearchExternalSkills = parsed.shouldSearchExternalSkills;

  // Scoped Gap Search Rule: never search for capabilities already covered by ready local skills
  if (resolution === RESOLUTION_TYPES.PARTIAL_GAP) {
    missingCapabilities = missingCapabilities.filter(
      (mc) => !isDomainCoveredByMatched(mc.requiredCapability, matchedLocalSkills, domainSpecByName)
    );
  }

  // Config-Gap vs. Skill-Gap Rule: never search externally for a skill that exists locally but lacks keys
  if (resolution === RESOLUTION_TYPES.CONFIG_REQUIRED) {
    shouldSearchExternalSkills = false;
    canCompleteWithLocalSkills = false;
    missingCapabilities = [];
  }

  // Short-Circuit Rule: if local skills suffice OR no missing capabilities exist (unless explicit override)
  if (resolution !== RESOLUTION_TYPES.EXPLICIT_USER_SEARCH_REQUEST) {
    if (canCompleteWithLocalSkills === true || missingCapabilities.length === 0) {
      shouldSearchExternalSkills = false;
    }
    if (
      missingCapabilities.length === 0 &&
      resolution !== RESOLUTION_TYPES.CONFIG_REQUIRED &&
      resolution !== RESOLUTION_TYPES.NATIVE_LLM_SUFFICIENT
    ) {
      resolution = matchedLocalSkills.some((m) => m.status === 'needs_config')
        ? RESOLUTION_TYPES.CONFIG_REQUIRED
        : matchedLocalSkills.length > 0
          ? RESOLUTION_TYPES.INBUILT_SUFFICIENT
          : RESOLUTION_TYPES.NATIVE_LLM_SUFFICIENT;
      canCompleteWithLocalSkills = resolution !== RESOLUTION_TYPES.CONFIG_REQUIRED;
    }
  }

  return SkillResolutionDecisionSchema.parse({
    resolution,
    canCompleteWithLocalSkills,
    shouldSearchExternalSkills,
    matchedLocalSkills,
    missingCapabilities,
    missingConfigSkills,
    reasoning: parsed.reasoning,
  });
}

/**
 * Defensive guardrail placed at external discovery entry points.
 * Throws SKILL_GATE_BLOCKED unless authorized by a verified missing-capabilities gate decision
 * or an explicit user search override.
 */
export function assertExternalSearchAuthorized({
  resolutionDecision = null,
  explicitUserSearch = false,
  source = 'external_discovery',
} = {}) {
  if (explicitUserSearch === true) return true;

  if (
    resolutionDecision &&
    resolutionDecision.shouldSearchExternalSkills === true &&
    (resolutionDecision.resolution === RESOLUTION_TYPES.EXPLICIT_USER_SEARCH_REQUEST ||
      (Array.isArray(resolutionDecision.missingCapabilities) &&
        resolutionDecision.missingCapabilities.length > 0))
  ) {
    return true;
  }

  const err = new Error(
    `External skill discovery blocked by SkillResolutionGate at "${source}": requires verified missingCapabilities or explicit user search override.`
  );
  err.code = 'SKILL_GATE_BLOCKED';
  throw err;
}

/**
 * Builds the Layer 3 prompt block containing live INBUILT_AND_INSTALLED_SKILLS
 * and the explicit Skill Resolution Policy instructions.
 */
export function buildSkillResolutionPromptBlock(inventory = [], options = {}) {
  const maxItems = options.maxItems ?? 40;
  const readyTools = inventory.filter((i) => i.status === 'ready');
  const configTools = inventory.filter((i) => i.status === 'needs_config');
  const prioritized = [
    ...readyTools.filter((i) => i.source === 'mcp' || i.source === 'installed'),
    ...configTools,
    ...readyTools.filter((i) => i.source === 'inbuilt' && i.origin === 'local'),
    ...readyTools.filter(
      (i) => i.source === 'inbuilt' && i.origin !== 'local' && !String(i.origin).includes('lifeos')
    ),
    ...readyTools.filter((i) => i.source === 'inbuilt' && String(i.origin).includes('lifeos')),
  ].slice(0, maxItems);

  const lines = prioritized.map((item) => {
    const caps = (item.capabilities || []).slice(0, 6).join(', ');
    const cfg =
      item.status === 'needs_config' && item.missingConfigKeys?.length
        ? ` missing=[${item.missingConfigKeys.join(', ')}]`
        : '';
    return `- [${item.source}:${item.status}] ${item.id}${caps ? ` (${caps})` : ''}${cfg}`;
  });

  const omitted = Math.max(0, inventory.length - prioritized.length);
  if (omitted > 0) {
    lines.push(`- (+${omitted} additional inbuilt skills loaded in registry)`);
  }

  return [
    '## INBUILT_AND_INSTALLED_SKILLS',
    lines.length > 0 ? lines.join('\n') : '- (none registered)',
    '',
    SKILL_RESOLUTION_POLICY_PROMPT,
  ].join('\n');
}

function emitGateEvents(decision, { auditLogPath, eventEmitter, persistAudit = true, objective = '' }) {
  const basePayload = {
    resolution: decision.resolution,
    shouldSearchExternalSkills: decision.shouldSearchExternalSkills,
    canCompleteWithLocalSkills: decision.canCompleteWithLocalSkills,
    matchedLocalSkills: decision.matchedLocalSkills,
    missingCapabilities: decision.missingCapabilities,
    missingConfigSkills: decision.missingConfigSkills,
    objective: redactSecrets(String(objective || '').slice(0, 200)),
  };

  const traceEvents = [
    { eventType: 'skill_gate:evaluated', timestamp: new Date().toISOString(), ...basePayload },
    decision.shouldSearchExternalSkills
      ? {
          eventType: 'skill_gate:gap_search_triggered',
          timestamp: new Date().toISOString(),
          resolution: decision.resolution,
          missingCapabilities: decision.missingCapabilities,
        }
      : {
          eventType: 'skill_gate:external_search_skipped',
          timestamp: new Date().toISOString(),
          resolution: decision.resolution,
          reason: decision.reasoning,
          missingConfigSkills: decision.missingConfigSkills,
        },
  ];

  for (const evt of traceEvents) {
    if (typeof eventEmitter === 'function') {
      try {
        eventEmitter(evt);
      } catch {
        // Non-fatal telemetry listener error
      }
    }
    if (persistAudit && auditLogPath) {
      logAuditEvent(evt, auditLogPath);
    }
  }

  return traceEvents;
}

function evaluateDeterministically({ objective, subtasks = [], inventory = [] }) {
  const lower = String(objective || '').toLowerCase();
  const requiredSpecs = [];

  for (const spec of RESOLUTION_CAPABILITY_DOMAINS) {
    const matchesObjective = spec.keywords.some((kw) => matchesKeyword(lower, kw));
    const matchesSubtask = subtasks.some((st) => {
      const stText = `${st.title || ''} ${st.description || ''} ${(st.requiredCapabilities || []).join(' ')}`.toLowerCase();
      return spec.keywords.some((kw) => matchesKeyword(stText, kw));
    });
    if (matchesObjective || matchesSubtask) {
      requiredSpecs.push(spec);
    }
  }

  // Filter redundant generic 'research' when specific 'web_search' or 'browser_automation' already matches
  const matchedDomainNames = new Set(requiredSpecs.map((s) => s.domain));
  const filteredSpecs = requiredSpecs.filter((spec) => {
    if (spec.domain === 'research' && (matchedDomainNames.has('web_search') || matchedDomainNames.has('browser_automation'))) {
      return false;
    }
    return true;
  });

  // No specialized external capability domains required -> native LLM reasoning suffices
  if (filteredSpecs.length === 0) {
    return {
      resolution: RESOLUTION_TYPES.NATIVE_LLM_SUFFICIENT,
      canCompleteWithLocalSkills: true,
      shouldSearchExternalSkills: false,
      matchedLocalSkills: [],
      missingCapabilities: [],
      missingConfigSkills: [],
      reasoning: 'Task requires only native LLM reasoning; no external tool or skill gap detected.',
    };
  }

  const matchedById = new Map();
  const missingCapabilities = [];
  const missingConfigById = new Map();
  let coveredReadyCount = 0;
  let coveredConfigCount = 0;

  for (const spec of filteredSpecs) {
    const matchingItems = inventory.filter((item) => inventoryItemMatchesDomain(item, spec));
    const readyItems = matchingItems.filter((item) => item.status === 'ready');
    const configItems = matchingItems.filter((item) => item.status === 'needs_config');
    const disabledItems = matchingItems.filter((item) => item.status === 'disabled');

    if (readyItems.length > 0) {
      coveredReadyCount += 1;
      for (const item of readyItems) {
        const existing = matchedById.get(item.id);
        if (existing) {
          if (!existing.coversSubtasks.includes(spec.domain)) existing.coversSubtasks.push(spec.domain);
        } else {
          matchedById.set(item.id, {
            skillId: item.id,
            source: item.source,
            coversSubtasks: [spec.domain],
            status: 'ready',
          });
        }
      }
      continue;
    }

    if (configItems.length > 0) {
      coveredConfigCount += 1;
      for (const item of configItems) {
        const existing = matchedById.get(item.id);
        if (existing) {
          if (!existing.coversSubtasks.includes(spec.domain)) existing.coversSubtasks.push(spec.domain);
        } else {
          matchedById.set(item.id, {
            skillId: item.id,
            source: item.source,
            coversSubtasks: [spec.domain],
            status: 'needs_config',
          });
        }
        missingConfigById.set(item.id, {
          skillId: item.id,
          missingKeys: Array.from(new Set(item.missingConfigKeys || [])),
        });
      }
      continue;
    }

    const reasonLocalInsufficient =
      disabledItems.length > 0
        ? `Local capability "${disabledItems[0].id}" is disabled or unauthorized for this role.`
        : `No inbuilt, installed, or MCP capability in the local inventory covers "${spec.domain}".`;

    missingCapabilities.push({
      subtask: spec.domain,
      requiredCapability: spec.domain,
      reasonLocalInsufficient,
      searchQuery: spec.searchQuery,
    });
  }

  const matchedLocalSkills = Array.from(matchedById.values());
  const missingConfigSkills = Array.from(missingConfigById.values());

  // All required capabilities covered by ready local skills
  if (missingCapabilities.length === 0 && coveredConfigCount === 0) {
    return {
      resolution: RESOLUTION_TYPES.INBUILT_SUFFICIENT,
      canCompleteWithLocalSkills: true,
      shouldSearchExternalSkills: false,
      matchedLocalSkills,
      missingCapabilities: [],
      missingConfigSkills: [],
      reasoning: `All required capabilities (${filteredSpecs.map((s) => s.domain).join(', ')}) are covered by ready local skills; skipping external search.`,
    };
  }

  // No truly missing external skill, only unconfigured existing local skill(s)
  if (missingCapabilities.length === 0 && coveredConfigCount > 0) {
    const keyList = missingConfigSkills
      .flatMap((s) => s.missingKeys)
      .filter(Boolean);
    return {
      resolution: RESOLUTION_TYPES.CONFIG_REQUIRED,
      canCompleteWithLocalSkills: false,
      shouldSearchExternalSkills: false,
      matchedLocalSkills,
      missingCapabilities: [],
      missingConfigSkills,
      reasoning: `Existing local skill(s) cover this task (${missingConfigSkills.map((s) => s.skillId).join(', ')}), but require configuration${keyList.length ? `: ${Array.from(new Set(keyList)).join(', ')}` : ''}. External skill search skipped.`,
    };
  }

  // Some local coverage (ready or config) AND some genuine missing capability
  if (coveredReadyCount > 0 || coveredConfigCount > 0) {
    return {
      resolution: RESOLUTION_TYPES.PARTIAL_GAP,
      canCompleteWithLocalSkills: false,
      shouldSearchExternalSkills: true,
      matchedLocalSkills,
      missingCapabilities,
      missingConfigSkills,
      reasoning: `Local skills cover part of the task; searching external registries only for missing capability gap(s): ${missingCapabilities.map((m) => m.requiredCapability).join(', ')}.`,
    };
  }

  // Zero local coverage
  return {
    resolution: RESOLUTION_TYPES.FULL_GAP,
    canCompleteWithLocalSkills: false,
    shouldSearchExternalSkills: true,
    matchedLocalSkills: [],
    missingCapabilities,
    missingConfigSkills: [],
    reasoning: `No local skill covers required capability gap(s): ${missingCapabilities.map((m) => m.requiredCapability).join(', ')}.`,
  };
}

/**
 * Layer 2: Inbuilt-First Capability Resolution Gate.
 * Executes strictly after intent classification and before external discovery.
 */
export async function evaluateSkillResolutionGate({
  objective = '',
  subtasks = [],
  inventory = [],
  intentResult = null,
  hasLlmKey = false,
  explicitUserSearch = false,
  llmEvaluator = null,
  auditLogPath = null,
  eventEmitter = null,
  persistAudit = true,
} = {}) {
  const raw = String(objective || '').trim();
  const intent = intentResult || classifyIntent(raw, { hasLlmKey });

  // 1. Explicit Discovery Override Check
  const isExplicitOverride =
    explicitUserSearch === true ||
    intent.intent === INTENT_TYPES.EXPLICIT_MARKETPLACE_SEARCH ||
    EXPLICIT_SEARCH_OVERRIDE_RE.test(raw);

  if (isExplicitOverride) {
    const query = extractExplicitSearchQuery(raw);
    const subjectOnly = raw
      .replace(/\b(search|browse|discover)\s+(on\s+|in\s+)?(github|marketplace|registry|skills\.sh)\s+(for|to\s+find)?\b/gi, ' ')
      .replace(/\b(on|in|from)\s+(github|marketplace|registry|skills\.sh)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const matchTarget = (subjectOnly || raw).toLowerCase();
    const matchedDomainSpecs = RESOLUTION_CAPABILITY_DOMAINS.filter((spec) =>
      spec.keywords.some((kw) => matchesKeyword(matchTarget, kw))
    );
    const missingCapabilities =
      matchedDomainSpecs.length > 0
        ? matchedDomainSpecs.map((spec) => ({
            subtask: spec.domain,
            requiredCapability: spec.domain,
            reasonLocalInsufficient: 'Explicit user search request overrides local short-circuit.',
            searchQuery: spec.searchQuery,
          }))
        : [
            {
              subtask: 'explicit_search',
              requiredCapability: query,
              reasonLocalInsufficient: 'Explicit user search request overrides local short-circuit.',
              searchQuery: query,
            },
          ];

    const decision = enforceGateInvariants({
      resolution: RESOLUTION_TYPES.EXPLICIT_USER_SEARCH_REQUEST,
      canCompleteWithLocalSkills: false,
      shouldSearchExternalSkills: true,
      matchedLocalSkills: [],
      missingCapabilities,
      missingConfigSkills: [],
      reasoning: 'EXPLICIT_USER_SEARCH_REQUEST: User explicitly asked to search, browse, or install an external skill/tool.',
    });

    const traceEvents = emitGateEvents(decision, {
      auditLogPath,
      eventEmitter,
      persistAudit,
      objective: raw,
    });
    return { ...decision, reasonCode: 'EXPLICIT_USER_SEARCH_REQUEST', traceEvents };
  }

  // 2. Native Reasoning / No-Skill Check (greetings, chitchat, general Q&A)
  if (
    intent.intent === INTENT_TYPES.CONVERSATIONAL ||
    intent.intent === INTENT_TYPES.GENERAL_QA
  ) {
    const decision = enforceGateInvariants({
      resolution: RESOLUTION_TYPES.NATIVE_LLM_SUFFICIENT,
      canCompleteWithLocalSkills: true,
      shouldSearchExternalSkills: false,
      matchedLocalSkills: [],
      missingCapabilities: [],
      missingConfigSkills: [],
      reasoning: `Task classified as ${intent.intent}; native LLM response suffices and external skill search is skipped.`,
    });

    const traceEvents = emitGateEvents(decision, {
      auditLogPath,
      eventEmitter,
      persistAudit: false, // Keep chitchat/Q&A audit log clean
      objective: raw,
    });
    return { ...decision, reasonCode: 'NATIVE_LLM_SUFFICIENT', traceEvents };
  }

  // 3. Optional LLM Evaluator with safe deterministic fallback
  let candidateDecision = null;
  if (typeof llmEvaluator === 'function') {
    try {
      const llmRaw = await llmEvaluator({ objective: raw, subtasks, inventory });
      const parsedObj = typeof llmRaw === 'string' ? JSON.parse(llmRaw) : llmRaw;
      candidateDecision = enforceGateInvariants(parsedObj);
    } catch {
      // Safe fallback: run deterministic local inventory match instead of spamming registries
      candidateDecision = null;
    }
  }

  const decision =
    candidateDecision ||
    enforceGateInvariants(evaluateDeterministically({ objective: raw, subtasks, inventory }));

  const traceEvents = emitGateEvents(decision, {
    auditLogPath,
    eventEmitter,
    persistAudit,
    objective: raw,
  });

  return { ...decision, reasonCode: decision.resolution, traceEvents };
}
