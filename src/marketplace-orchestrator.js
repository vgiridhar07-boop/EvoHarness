import fs from 'node:fs';
import { validateWithSchema } from './schemas.js';
import {
  CapabilityGapSchema,
  CapabilityGapRecommendationSchema,
} from './marketplace-schemas.js';
import { scanCapabilitySecurity } from './marketplace-scanner.js';
import { McpClientWrapper } from './mcp-client.js';
import { classifyIntent, INTENT_TYPES, isValidSearchQuery } from './intent-gate.js';
import {
  assertExternalSearchAuthorized,
  evaluateSkillResolutionGate,
  RESOLUTION_TYPES,
} from './skill-resolution-gate.js';
import { logAuditEvent, redactSecrets } from './security.js';

export const MIN_GAP_CONFIDENCE = 0.65;
export const MIN_CANDIDATE_RELEVANCE = 0.45;

export const CAPABILITY_DOMAINS = Object.freeze([
  {
    domain: 'web_search',
    preferredType: 'mcp_server',
    searchQuery: 'web search mcp server',
    whyNeeded: 'Perform live web searches and retrieve grounded external results.',
    keywords: ['web search', 'search the web', 'tavily', 'brave search', 'serp', 'google search', 'research'],
  },
  {
    domain: 'github',
    preferredType: 'mcp_server',
    searchQuery: 'github mcp server',
    whyNeeded: 'Query repositories, issues, pull requests, and code on GitHub.',
    keywords: ['github', 'repo', 'repository', 'pull request', 'commit', 'issue'],
  },
  {
    domain: 'database_sql',
    preferredType: 'mcp_server',
    searchQuery: 'postgres sqlite sql mcp server',
    whyNeeded: 'Query and inspect structured SQL databases safely.',
    keywords: ['sql', 'postgres', 'postgresql', 'sqlite', 'mysql', 'database', 'schema'],
  },
  {
    domain: 'filesystem',
    preferredType: 'mcp_server',
    searchQuery: 'filesystem mcp server',
    whyNeeded: 'Read and inspect local workspace files within allowed paths.',
    keywords: ['filesystem', 'file system', 'read files', 'directory', 'local files'],
  },
  {
    domain: 'browser_automation',
    preferredType: 'mcp_server',
    searchQuery: 'playwright browser mcp server',
    whyNeeded: 'Automate browser navigation, DOM extraction, and screenshots.',
    keywords: ['browser', 'playwright', 'puppeteer', 'scrape', 'webpage', 'dom'],
  },
  {
    domain: 'slack',
    preferredType: 'mcp_server',
    searchQuery: 'slack mcp server',
    whyNeeded: 'Read or send messages in Slack channels.',
    keywords: ['slack', 'channel', 'workspace message'],
  },
  {
    domain: 'notion',
    preferredType: 'mcp_server',
    searchQuery: 'notion mcp server',
    whyNeeded: 'Search and update Notion pages and databases.',
    keywords: ['notion', 'notion page', 'notion database'],
  },
  {
    domain: 'http_fetch',
    preferredType: 'mcp_server',
    searchQuery: 'fetch http mcp server',
    whyNeeded: 'Fetch web pages and APIs over HTTP.',
    keywords: ['fetch', 'http', 'rest api', 'endpoint', 'webhook'],
  },
  {
    domain: 'memory_notes',
    preferredType: 'agent_skill',
    searchQuery: 'obsidian memory notes skill',
    whyNeeded: 'Persist and query structured markdown notes and knowledge.',
    keywords: ['obsidian', 'memory', 'notes', 'knowledge base', 'vault'],
  },
  {
    domain: 'code_review',
    preferredType: 'agent_skill',
    searchQuery: 'code review skill',
    whyNeeded: 'Apply structured code review, security, and quality checklists.',
    keywords: ['code review', 'audit', 'refactor', 'lint', 'pr review'],
  },
  {
    domain: 'data_analysis',
    preferredType: 'plugin',
    searchQuery: 'data analysis csv json',
    whyNeeded: 'Analyze tabular datasets, metrics, and statistics.',
    keywords: ['data analysis', 'csv', 'json', 'metrics', 'chart', 'statistics'],
  },
]);

const MAINTENANCE_SCORES = { active: 1.0, maintained: 0.75, stale: 0.35, archived: 0.0 };
const LICENSE_SCORES = { permissive: 1.0, unknown: 0.5, copyleft: 0.35, commercial_restricted: 0.15 };
const SECURITY_SCORES = { low: 1.0, medium: 0.65, high: 0.25, critical: 0.0 };

function matchesCapabilityDomain(cap, domainSpec) {
  const haystack = [
    cap.id,
    cap.name,
    cap.description,
    cap.sourceUrl,
    ...(cap.tags || []),
    ...(cap.discoveredTools || []).map((t) => `${t.name || ''} ${t.description || ''}`),
  ]
    .join(' ')
    .toLowerCase();

  if (haystack.includes(domainSpec.domain.replace(/_/g, ' ')) || haystack.includes(domainSpec.domain)) {
    return true;
  }
  return domainSpec.keywords.some((kw) => haystack.includes(kw));
}

function isCapabilityAuthorizedAndOperational(cap, agentRole) {
  if (!cap || !cap.enabled || cap.status !== 'operational') return false;
  const allowedAgents = cap.permissions?.allowedAgents || [];
  return allowedAgents.includes(agentRole) || allowedAgents.includes('*');
}

function matchesKeyword(text, kw) {
  const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${escaped}\\b`, 'i').test(text);
}

export function analyzeCapabilityGaps(
  objective,
  installedCapabilities = [],
  agentRole = 'execution',
  options = {}
) {
  const intentResult =
    options.intentResult || classifyIntent(objective, { hasLlmKey: options.hasLlmKey });

  if (
    !options.bypassIntentGate &&
    (intentResult.intent === INTENT_TYPES.CONVERSATIONAL ||
      intentResult.intent === INTENT_TYPES.GENERAL_QA)
  ) {
    return {
      required: [],
      covered: [],
      missing: [],
      intent: intentResult.intent,
      intentResult,
      skipped: true,
    };
  }

  const lower = String(objective || '').toLowerCase();
  const builtinDomains = new Set(
    options.includeBuiltin === false ? [] : options.builtinDomains || ['memory_notes']
  );
  const required = [];
  const covered = [];
  const missing = [];

  for (const spec of CAPABILITY_DOMAINS) {
    const matchedKeywords = spec.keywords.filter((kw) => matchesKeyword(lower, kw));
    if (matchedKeywords.length === 0) continue;

    const coveringCap = installedCapabilities.find(
      (cap) => isCapabilityAuthorizedAndOperational(cap, agentRole) && matchesCapabilityDomain(cap, spec)
    );
    const coveredBy = coveringCap
      ? coveringCap.id
      : builtinDomains.has(spec.domain)
        ? `builtin:${spec.domain}`
        : null;

    const confidence = Number(
      Math.min(0.98, 0.72 + (matchedKeywords.length - 1) * 0.1 + (intentResult.intent === INTENT_TYPES.EXPLICIT_MARKETPLACE_SEARCH ? 0.08 : 0)).toFixed(2)
    );

    const validatedGap = validateWithSchema(CapabilityGapSchema, {
      gapId: `gap-${spec.domain}`,
      domain: spec.domain,
      preferredType: spec.preferredType,
      whyNeeded: spec.whyNeeded,
      requiredBy: 'objective',
      coveredBy,
    });

    const gap = {
      ...validatedGap,
      capabilityName: spec.domain,
      capabilityType: spec.preferredType,
      searchQuery: spec.searchQuery,
      reason: spec.whyNeeded,
      confidence,
    };

    required.push(gap);
    if (coveredBy) {
      covered.push(gap);
    } else {
      missing.push(gap);
    }
  }

  return {
    required,
    covered,
    missing,
    intent: intentResult.intent,
    intentResult,
    skipped: false,
  };
}

export function rankMarketplaceCandidate({
  listing,
  detail,
  securityReport,
  gap,
  objective = '',
}) {
  const text = `${listing.name} ${listing.description} ${(listing.tags || []).join(' ')}`.toLowerCase();
  const queryTerms = `${gap.domain.replace(/_/g, ' ')} ${objective}`
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 2);

  const hits = queryTerms.filter((t) => text.includes(t)).length;
  const relevance = queryTerms.length > 0 ? Math.min(1, 0.35 + (hits / Math.min(5, queryTerms.length)) * 0.65) : 0.5;
  const maintenance = MAINTENANCE_SCORES[listing.maintenanceHealth] ?? 0.35;
  const licenseRisk = LICENSE_SCORES[listing.license?.riskTier || 'unknown'] ?? 0.5;
  const securityRisk = SECURITY_SCORES[securityReport.riskLevel] ?? 0.25;
  const transportSimplicity =
    listing.capabilityType === 'agent_skill'
      ? 1.0
      : detail?.transport === 'streamable_http' || detail?.transport === 'sse'
        ? 0.9
        : listing.capabilityType === 'mcp_server'
          ? 0.85
          : 0.75;

  const score = Number(
    (
      relevance * 0.30 +
      maintenance * 0.20 +
      licenseRisk * 0.15 +
      securityRisk * 0.25 +
      transportSimplicity * 0.10
    ).toFixed(4)
  );

  return {
    score: Math.max(0, Math.min(1, score)),
    scoreBreakdown: {
      relevance: Number(relevance.toFixed(4)),
      maintenance,
      licenseRisk,
      securityRisk,
      transportSimplicity,
    },
  };
}

export class MarketplaceOrchestrator {
  constructor(options = {}) {
    this.auditLogPath = options.auditLogPath || 'logs/audit.jsonl';
    this.sessions = new Map();
  }

  _redact(data, secretsVault) {
    const first = redactSecrets(data);
    return secretsVault ? secretsVault.redactVaultSecrets(first) : first;
  }

  _audit(event, secretsVault) {
    return logAuditEvent(this._redact(event, secretsVault), this.auditLogPath);
  }

  getSession(sessionId) {
    return this.sessions.get(sessionId) || null;
  }

  async discoverAndRankForGaps({
    objective,
    agentRole = 'execution',
    connectorRegistry,
    scanner = scanCapabilitySecurity,
    manager,
    secretsVault = null,
    limitPerGap = 5,
    intentResult: providedIntent = null,
    bypassIntentGate = false,
    skillRegistry = null,
    pluginStore = null,
    localInventory = null,
    resolutionDecision: providedResolution = null,
    explicitUserSearch = false,
    eventEmitter = null,
  }) {
    const hasLlmKey = Boolean(
      secretsVault && typeof secretsVault.getVaultBadgeSummary === 'function'
        ? secretsVault.getVaultBadgeSummary().configuredLlmCount > 0
        : false
    );
    const intentResult = providedIntent || classifyIntent(objective, { hasLlmKey });

    // Hard stop: conversational or general Q&A NEVER triggers external registry discovery or audit pollution
    if (
      !bypassIntentGate &&
      !explicitUserSearch &&
      (intentResult.intent === INTENT_TYPES.CONVERSATIONAL ||
        intentResult.intent === INTENT_TYPES.GENERAL_QA)
    ) {
      const skippedResolution = {
        resolution: RESOLUTION_TYPES.NATIVE_LLM_SUFFICIENT,
        canCompleteWithLocalSkills: true,
        shouldSearchExternalSkills: false,
        matchedLocalSkills: [],
        missingCapabilities: [],
        missingConfigSkills: [],
        reasoning: `Task classified as ${intentResult.intent}; external skill search skipped.`,
      };
      return {
        skipped: true,
        intent: intentResult.intent,
        intentResult,
        skillResolution: skippedResolution,
        sessionId: null,
        objective,
        agentRole,
        gaps: { required: [], covered: [], missing: [], intent: intentResult.intent, skipped: true },
        recommendations: [],
        dismissedGapIds: [],
        activatedCapabilities: [],
      };
    }

    // Layer 2 Inbuilt-First Resolution Gate (when caller supplies a decision, registry, or unified inventory)
    let skillResolution = providedResolution || null;
    if (!skillResolution && (skillRegistry || localInventory)) {
      const inventory =
        localInventory ||
        (skillRegistry && typeof skillRegistry.getUnifiedLocalInventory === 'function'
          ? skillRegistry.getUnifiedLocalInventory({
              marketplaceManager: manager,
              pluginStore,
              secretsVault,
              agentRole,
            })
          : []);
      skillResolution = await evaluateSkillResolutionGate({
        objective,
        inventory,
        intentResult,
        hasLlmKey,
        explicitUserSearch,
        auditLogPath: this.auditLogPath,
        eventEmitter,
      });
    }

    if (skillResolution && skillResolution.shouldSearchExternalSkills === false) {
      return {
        skipped: true,
        intent: intentResult.intent,
        intentResult,
        skillResolution,
        sessionId: null,
        objective,
        agentRole,
        gaps: {
          required: skillResolution.matchedLocalSkills.flatMap((m) =>
            m.coversSubtasks.map((d) => ({ domain: d, coveredBy: m.skillId }))
          ),
          covered: skillResolution.matchedLocalSkills.flatMap((m) =>
            m.coversSubtasks.map((d) => ({ domain: d, coveredBy: m.skillId }))
          ),
          missing: [],
          intent: intentResult.intent,
          skipped: true,
        },
        recommendations: [],
        dismissedGapIds: [],
        activatedCapabilities: [],
      };
    }

    const installed = manager ? manager.listInstalled() : [];
    const gaps = analyzeCapabilityGaps(objective, installed, agentRole, {
      intentResult,
      hasLlmKey,
      bypassIntentGate,
    });

    // Scoped Gap Search Rule: when a Resolution Gate decision is active, restrict search
    // strictly to its missingCapabilities (never re-search covered local capabilities).
    let targetGaps = gaps.missing;
    if (skillResolution && Array.isArray(skillResolution.missingCapabilities)) {
      const allowedCaps = new Set(
        skillResolution.missingCapabilities.map((m) => String(m.requiredCapability || '').toLowerCase())
      );
      if (skillResolution.resolution === RESOLUTION_TYPES.PARTIAL_GAP) {
        targetGaps = gaps.missing.filter((g) => allowedCaps.has(g.domain.toLowerCase()));
      } else if (
        skillResolution.resolution === RESOLUTION_TYPES.EXPLICIT_USER_SEARCH_REQUEST &&
        gaps.missing.length === 0 &&
        skillResolution.missingCapabilities.length > 0
      ) {
        targetGaps = skillResolution.missingCapabilities.map((mc) => ({
          gapId: `gap-${String(mc.requiredCapability).replace(/[^a-z0-9_-]+/gi, '-').toLowerCase()}`,
          domain: mc.requiredCapability,
          preferredType: 'agent_skill',
          searchQuery: mc.searchQuery,
          confidence: 0.9,
        }));
      } else if (skillResolution.resolution === RESOLUTION_TYPES.EXPLICIT_USER_SEARCH_REQUEST) {
        targetGaps = skillResolution.missingCapabilities.map((mc) => {
          const matched = gaps.missing.find((g) => g.domain.toLowerCase() === String(mc.requiredCapability).toLowerCase());
          return (
            matched || {
              gapId: `gap-${String(mc.requiredCapability).replace(/[^a-z0-9_-]+/gi, '-').toLowerCase()}`,
              domain: mc.requiredCapability,
              preferredType: 'agent_skill',
              searchQuery: mc.searchQuery,
              confidence: 0.9,
            }
          );
        });
      }
    }

    // Inventory Check First: if all required capabilities are already present (or none needed), skip external search
    if (targetGaps.length === 0) {
      return {
        skipped: true,
        intent: intentResult.intent,
        intentResult,
        skillResolution,
        sessionId: null,
        objective,
        agentRole,
        gaps,
        recommendations: [],
        dismissedGapIds: [],
        activatedCapabilities: [],
      };
    }

    // Discovery-Layer Guardrail: require verified gate missingCapabilities or explicit override
    if (skillResolution || explicitUserSearch) {
      assertExternalSearchAuthorized({
        resolutionDecision: skillResolution,
        explicitUserSearch,
        source: 'MarketplaceOrchestrator.discoverAndRankForGaps',
      });
    } else if (gaps.missing.length === 0) {
      assertExternalSearchAuthorized({
        resolutionDecision: null,
        explicitUserSearch: false,
        source: 'MarketplaceOrchestrator.discoverAndRankForGaps',
      });
    }

    const recommendations = [];
    let externalSearchesPerformed = 0;

    for (const gap of targetGaps) {
      const domainSpec = CAPABILITY_DOMAINS.find((d) => d.domain === gap.domain);
      const query = gap.searchQuery || domainSpec?.searchQuery || '';
      const confidence = typeof gap.confidence === 'number' ? gap.confidence : 0;

      // Hard stop conditions: invalid/empty/stop-word searchQuery or confidence below threshold
      if (!isValidSearchQuery(query) || confidence < MIN_GAP_CONFIDENCE) {
        continue;
      }

      externalSearchesPerformed += 1;
      let searchResult = connectorRegistry
        ? await connectorRegistry.searchAll(query, { capabilityType: gap.preferredType })
        : { items: [], errors: [] };

      let rawItems = searchResult?.items || searchResult?.listings || [];
      if (connectorRegistry && rawItems.length === 0 && isValidSearchQuery(gap.domain.replace(/_/g, ' '))) {
        searchResult = await connectorRegistry.searchAll(gap.domain.replace(/_/g, ' '), {});
        rawItems = searchResult?.items || searchResult?.listings || [];
      }

      const seenNames = new Set();
      const listings = [];
      for (const item of rawItems) {
        const key = String(item.name || item.id || '').toLowerCase();
        if (key && seenNames.has(key)) continue;
        if (key) seenNames.add(key);
        listings.push(item);
        if (listings.length >= limitPerGap) break;
      }
      const rankedCandidates = [];
      const domainTerms = (domainSpec?.keywords || [gap.domain.replace(/_/g, ' ')])
        .flatMap((k) => k.toLowerCase().split(/\s+/))
        .filter((t) => t.length >= 3);

      for (const listing of listings) {
        // Low-relevance noise guard: require at least one domain term match in listing metadata
        const listingHay = `${listing.name || ''} ${listing.description || ''} ${(listing.tags || []).join(' ')}`.toLowerCase();
        const matchesDomainTerm = domainTerms.some((t) => listingHay.includes(t));
        if (!matchesDomainTerm) continue;

        let detail = null;
        try {
          detail = connectorRegistry
            ? await connectorRegistry.fetchMetadata(listing.connectorId, listing)
            : null;
        } catch {
          detail = null;
        }

        const securityReport = scanner({
          manifest: detail?.mcpJson || null,
          readme: detail?.readme || '',
          packageJson: detail?.packageJson || null,
          pyprojectToml: detail?.pyprojectToml || '',
          skillMd: detail?.skillMd || '',
          dockerfile: detail?.dockerfile || '',
          licenseInfo: detail?.license || listing.license,
          requiredSecrets: detail?.requiredSecrets || [],
          sourceUrl: detail?.sourceUrl || listing.sourceUrl,
        });

        const requiredKeyNames = (detail?.requiredSecrets || [])
          .map((s) => (typeof s === 'string' ? s : s.name))
          .filter(Boolean);

        let missingKeys = [];
        if (secretsVault && requiredKeyNames.length > 0) {
          const status = secretsVault.getKeyStatus(requiredKeyNames);
          missingKeys = requiredKeyNames.filter((k) => !status[k]?.present);
        } else {
          missingKeys = requiredKeyNames;
        }

        const { score, scoreBreakdown } = rankMarketplaceCandidate({
          listing,
          detail,
          securityReport,
          gap,
          objective,
        });

        if (scoreBreakdown.relevance < MIN_CANDIDATE_RELEVANCE) continue;

        const normalizedListing = {
          ...listing,
          externalId: listing.externalId || listing.id,
        };
        const normalizedDetail = detail
          ? { ...detail, externalId: detail.externalId || normalizedListing.externalId }
          : null;

        rankedCandidates.push({
          listing: normalizedListing,
          ...(normalizedDetail ? { detail: normalizedDetail } : {}),
          securityReport,
          missingKeys,
          score,
          scoreBreakdown,
        });
      }

      rankedCandidates.sort((a, b) => b.score - a.score);

      recommendations.push(
        validateWithSchema(CapabilityGapRecommendationSchema, {
          gapId: gap.gapId,
          domain: gap.domain,
          candidates: rankedCandidates,
        })
      );
    }

    if (externalSearchesPerformed === 0) {
      return {
        skipped: true,
        intent: intentResult.intent,
        intentResult,
        sessionId: null,
        objective,
        agentRole,
        gaps,
        recommendations: [],
        dismissedGapIds: [],
        activatedCapabilities: [],
      };
    }

    const sessionId = `mkt-sess-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const session = {
      skipped: false,
      intent: intentResult.intent,
      intentResult,
      skillResolution,
      sessionId,
      objective,
      agentRole,
      gaps,
      recommendations,
      dismissedGapIds: [],
      activatedCapabilities: [],
      createdAt: new Date().toISOString(),
    };
    this.sessions.set(sessionId, session);

    this._audit(
      {
        eventType: 'marketplace_gap_discovery',
        sessionId,
        intent: intentResult.intent,
        agentRole,
        requiredCount: gaps.required.length,
        coveredCount: gaps.covered.length,
        missingCount: gaps.missing.length,
        externalSearchesPerformed,
      },
      secretsVault
    );

    return session;
  }

  async approveAndActivate({
    sessionId = null,
    gapId = null,
    candidate,
    approved = false,
    keyBindings = {},
    permissions = {},
    transportConfig = {},
    manager,
    secretsVault = null,
    agentRole = 'execution',
  }) {
    if (approved !== true) {
      this._audit(
        {
          eventType: 'marketplace_activation_denied',
          sessionId,
          gapId,
          candidateId: candidate?.listing?.id || candidate?.id,
          reason: 'Missing explicit human approval (approved: true)',
        },
        secretsVault
      );
      const err = new Error('Explicit human approval (approved: true) is required to activate capability.');
      err.code = 'APPROVAL_REQUIRED';
      throw err;
    }

    const listing = candidate?.listing || candidate;
    const detail = candidate?.detail || {};
    const capabilityId = listing.id || listing.externalId || listing.name;

    const bindKeys = [];
    if (secretsVault && keyBindings && typeof keyBindings === 'object') {
      for (const [keyName, val] of Object.entries(keyBindings)) {
        if (typeof val === 'string' && val.trim().length > 0) {
          secretsVault.setApiKey({
            keyName,
            value: val,
            description: `Bound for ${capabilityId}`,
            capabilityId,
            approved: true,
          });
          bindKeys.push(keyName);
        } else if (val === true) {
          secretsVault.bindKeyToCapability({
            keyName,
            capabilityId,
            approved: true,
          });
          bindKeys.push(keyName);
        }
      }
    }

    const allowedAgents = Array.from(
      new Set([...(permissions.allowedAgents || []), 'coordinator', agentRole].filter(Boolean))
    );

    const installed = await manager.installCapability({
      id: capabilityId,
      name: listing.name || capabilityId,
      capabilityType: listing.capabilityType,
      connectorId: listing.connectorId || 'custom',
      externalId: listing.externalId,
      sourceUrl: listing.sourceUrl || '',
      version: listing.version || '1.0.0',
      approved: true,
      requiredSecrets: detail.requiredSecrets || [],
      bindKeys,
      skillMd: detail.skillMd || candidate?.skillMd,
      transportConfig: {
        ...(detail.mcpJson || {}),
        ...(transportConfig || {}),
      },
      permissions: {
        ...permissions,
        allowedAgents,
        boundKeys: Array.from(new Set([...(permissions.boundKeys || []), ...bindKeys])),
      },
    });

    if (sessionId && this.sessions.has(sessionId)) {
      const session = this.sessions.get(sessionId);
      session.activatedCapabilities.push({ gapId, capabilityId: installed.id, status: installed.status });
    }

    this._audit(
      {
        eventType: 'marketplace_capability_activated',
        sessionId,
        gapId,
        capabilityId: installed.id,
        status: installed.status,
        agentRole,
      },
      secretsVault
    );

    return installed;
  }

  dismissGap({ sessionId, gapId, reason = 'Dismissed by user' }) {
    const session = sessionId ? this.sessions.get(sessionId) : null;
    if (session && gapId && !session.dismissedGapIds.includes(gapId)) {
      session.dismissedGapIds.push(gapId);
    }
    this._audit({
      eventType: 'marketplace_gap_dismissed',
      sessionId: sessionId || null,
      gapId,
      reason,
    });
    return { dismissed: true, sessionId, gapId };
  }

  async executeWithCapability({
    capabilityId,
    toolName = null,
    toolArgs = {},
    objective = '',
    agentRole = 'execution',
    approved = false,
    manager,
    secretsVault = null,
    mcpClientFactory = null,
  }) {
    const cap = manager.getInstalled(capabilityId);
    if (!cap) {
      throw new Error(`Capability "${capabilityId}" is not installed.`);
    }
    if (!cap.enabled || cap.status !== 'operational') {
      throw new Error(`Capability "${capabilityId}" is not operational (status=${cap.status}).`);
    }

    const effectiveTool = toolName || (cap.capabilityType === 'agent_skill' ? 'apply_skill' : '');
    if (!manager.canAgentUseTool(capabilityId, agentRole, effectiveTool)) {
      const err = new Error(`Agent role "${agentRole}" is not authorized to use "${capabilityId}/${effectiveTool}".`);
      err.code = 'PERMISSION_DENIED';
      throw err;
    }

    const toolRule = cap.permissions?.tools?.[effectiveTool];
    if (toolRule === 'require_approval' && approved !== true) {
      const err = new Error(`Tool "${effectiveTool}" on "${capabilityId}" requires explicit approval.`);
      err.code = 'APPROVAL_REQUIRED';
      throw err;
    }

    const startedAt = Date.now();

    if (cap.capabilityType === 'mcp_server') {
      const requiredKeys = Array.isArray(cap.transportConfig?.requiredKeys)
        ? cap.transportConfig.requiredKeys
        : [];
      const allowedKeys = Array.from(new Set([...(cap.permissions?.boundKeys || []), ...requiredKeys]));
      const scopedEnv = secretsVault ? secretsVault.getScopedEnv(capabilityId, allowedKeys) : {};

      const client = new McpClientWrapper({
        name: cap.id,
        role: 'researcher',
        auditLogPath: this.auditLogPath,
        clientFactory: mcpClientFactory || manager.mcpClientFactory,
        ...cap.transportConfig,
        env: { ...(cap.transportConfig?.env || {}), ...scopedEnv },
      });

      try {
        await client.connect();
        const output = await client.callTool(effectiveTool, toolArgs);
        const latencyMs = Date.now() - startedAt;
        const trace = this._redact(
          {
            capabilityId: cap.id,
            capabilityType: cap.capabilityType,
            toolName: effectiveTool,
            agentRole,
            latencyMs,
            scopedKeyNames: Object.keys(scopedEnv),
          },
          secretsVault
        );
        this._audit({ eventType: 'marketplace_execute_mcp', ...trace }, secretsVault);
        return { ok: true, ...trace, output: this._redact(output, secretsVault) };
      } finally {
        await client.close();
      }
    }

    if (cap.capabilityType === 'agent_skill') {
      let instructions = cap.transportConfig?.skillMd || '';
      if (!instructions && cap.transportConfig?.skillPath && fs.existsSync(cap.transportConfig.skillPath)) {
        instructions = fs.readFileSync(cap.transportConfig.skillPath, 'utf8');
      }
      const latencyMs = Date.now() - startedAt;
      const trace = this._redact(
        {
          capabilityId: cap.id,
          capabilityType: cap.capabilityType,
          agentRole,
          objective,
          latencyMs,
        },
        secretsVault
      );
      this._audit({ eventType: 'marketplace_execute_skill', ...trace }, secretsVault);
      return {
        ok: true,
        ...trace,
        instructions: this._redact(instructions, secretsVault),
        output: { appliedSkill: cap.id, objective },
      };
    }

    const latencyMs = Date.now() - startedAt;
    const trace = this._redact(
      { capabilityId: cap.id, capabilityType: cap.capabilityType, agentRole, latencyMs },
      secretsVault
    );
    this._audit({ eventType: 'marketplace_execute_plugin', ...trace }, secretsVault);
    return { ok: true, ...trace, output: { executed: cap.id, toolArgs: this._redact(toolArgs, secretsVault) } };
  }
}

export function createMarketplaceOrchestrator(options = {}) {
  return new MarketplaceOrchestrator(options);
}
