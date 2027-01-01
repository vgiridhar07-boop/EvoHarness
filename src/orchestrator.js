import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_MANIFEST_PATH,
  createDefaultManifest,
  loadManifest,
} from './harness-manifest.js';
import { createSkillRegistry } from './skill-registry.js';
import {
  ObsidianMemory,
  createMemoryReader,
  formatCallout,
  formatWikilink,
} from './obsidian-memory.js';
import { TaskPlanner } from './planner.js';
import { GitHubDiscovery } from './github-discovery.js';
import { ApprovalGate } from './approval-gate.js';
import { BrowserAgent } from './browser-agent.js';
import { ResearchEngine } from './research-engine.js';
import { McpClientWrapper } from './mcp-client.js';
import { AuditorAgent } from './auditor-agent.js';
import { EvolutionEngine, captureBaselineTrace } from './evolution-engine.js';
import { HierarchicalRunEngine } from './hierarchical-engine.js';
import { WorkspaceManager } from './workspace/index.js';
import { resolvePonytailMode } from './ponytail.js';
import { classifyIntent, INTENT_TYPES, isValidSearchQuery } from './intent-gate.js';
import {
  assertExternalSearchAuthorized,
  evaluateSkillResolutionGate,
  RESOLUTION_TYPES,
} from './skill-resolution-gate.js';
import { logAuditEvent, readAuditLog, redactSecrets } from './security.js';

/**
 * Main HarnessOrchestrator tying together manifest, skill registry, Obsidian memory,
 * TaskPlanner, GitHubDiscovery + ApprovalGate, ResearchEngine + BrowserAgent + McpClientWrapper,
 * AuditorAgent, and EvolutionEngine.
 */
export class HarnessOrchestrator {
  constructor(options = {}) {
    this.auditLogPath = options.auditLogPath || 'logs/audit.jsonl';
    this.manifestPath = options.manifestPath || DEFAULT_MANIFEST_PATH;
    this.manifest = options.manifest || this.#loadOrDefaultManifest(this.manifestPath);
    this.ponytailMode = resolvePonytailMode(options.ponytailMode || this.manifest.ponytailMode);

    this.registry = options.registry || createSkillRegistry(options.registryOptions || {});
    this.memory =
      options.memory ||
      new ObsidianMemory({
        vaultPath: options.vaultPath,
        restUrl: options.restUrl,
        restApiKey: options.restApiKey,
        auditLogPath: this.auditLogPath,
      });
    this.memoryReader = options.memoryReader || createMemoryReader(this.memory);

    this.planner =
      options.planner ||
      new TaskPlanner({
        registry: this.registry,
        memoryReader: this.memoryReader,
        defaultPonytailMode: this.ponytailMode,
      });

    this.githubDiscovery =
      options.githubDiscovery ||
      new GitHubDiscovery({
        token: options.githubToken,
        fetchImpl: options.fetchImpl,
        cachePath: options.githubCachePath,
        offlineCache: options.githubOfflineCache,
      });

    this.approvalGate =
      options.approvalGate ||
      new ApprovalGate({
        policy: options.approvalPolicy || 'deny',
        onPrompt: options.onApprovalPrompt,
        logPath: this.auditLogPath,
      });

    this.browserAgent =
      options.browserAgent !== undefined
        ? options.browserAgent
        : new BrowserAgent({
            cdpUrl: options.cdpUrl,
            allowManagedFallback: Boolean(options.allowManagedFallback),
            allowHttpFallback: options.allowHttpFallback ?? true,
            firecrawlApiKey: options.firecrawlApiKey,
            fetchImpl: options.fetchImpl,
            auditLogPath: this.auditLogPath,
          });

    this.mcpClients = Array.isArray(options.mcpClients)
      ? options.mcpClients
      : Array.isArray(options.mcpServers)
        ? options.mcpServers.map((cfg) => new McpClientWrapper({ ...cfg, auditLogPath: this.auditLogPath }))
        : [];

    this.researchEngine =
      options.researchEngine ||
      new ResearchEngine({
        auditLogPath: this.auditLogPath,
        fetch: options.fetchImpl,
        firecrawlApiKey: options.firecrawlApiKey,
        githubToken: options.githubToken,
        browserAgent: this.browserAgent,
        mcpClients: this.mcpClients,
        providers: options.researchProviders,
      });

    this.auditor =
      options.auditor ||
      new AuditorAgent({
        auditLogPath: this.auditLogPath,
        ponytailMode: this.ponytailMode,
      });

    this.evolutionEngine =
      options.evolutionEngine ||
      new EvolutionEngine({
        targetRoot: options.targetRoot || process.cwd(),
        candidatesRoot: options.candidatesRoot,
        auditLogPath: this.auditLogPath,
        memory: this.memory,
      });

    this.workspaceManager =
      options.workspaceManager ||
      new WorkspaceManager({
        stateDir: options.workspaceStateDir,
        auditLogPath: this.auditLogPath,
      });

    this.hierarchicalEngine =
      options.hierarchicalEngine ||
      new HierarchicalRunEngine({
        manifest: this.manifest,
        planner: this.planner,
        researchEngine: this.researchEngine,
        browserAgent: this.browserAgent,
        memory: this.memory,
        evolutionEngine: this.evolutionEngine,
        auditor: this.auditor,
        workspaceManager: this.workspaceManager,
        auditLogPath: this.auditLogPath,
      });
  }

  #loadOrDefaultManifest(manifestPath) {
    try {
      if (manifestPath && fs.existsSync(path.resolve(manifestPath))) {
        return loadManifest(manifestPath);
      }
    } catch {
      // Fallback to default manifest when file is missing or unreadable
    }
    return createDefaultManifest();
  }

  /**
   * Executes the end-to-end harness workflow for an objective.
   * @param {string|object} objectiveOrInput
   * @param {object} [options]
   */
  async run(objectiveOrInput, options = {}) {
    const startedAt = Date.now();
    const runId = options.runId || `run-${startedAt}`;
    const sinceTimestamp = new Date(startedAt).toISOString();
    const errors = [];
    const toolCalls = [];

    // 1. Intent Gate BEFORE memory pre-fetch, planning, discovery, or external research
    const objectiveText =
      typeof objectiveOrInput === 'string'
        ? objectiveOrInput
        : objectiveOrInput?.objective || '';
    const intentResult = options.intentResult || classifyIntent(objectiveText);

    if (
      !options.forceOrchestrate &&
      !options.discoverQuery &&
      !options.runDiscovery &&
      (intentResult.intent === INTENT_TYPES.CONVERSATIONAL ||
        intentResult.intent === INTENT_TYPES.GENERAL_QA)
    ) {
      const skippedResolution = await evaluateSkillResolutionGate({
        objective: objectiveText,
        inventory: [],
        intentResult,
        auditLogPath: this.auditLogPath,
        eventEmitter: options.eventEmitter,
        persistAudit: false,
      });
      return {
        runId,
        taskId: null,
        intent: intentResult.intent,
        intentResult,
        skillResolution: skippedResolution,
        skillGateEvents: skippedResolution.traceEvents,
        skippedDiscovery: true,
        plan: null,
        discovery: null,
        approvals: [],
        researchReport: null,
        shortlist: [],
        auditReport: null,
        evolution: null,
        metrics: null,
        errors: [],
        persistedNotes: {},
      };
    }

    const memoryPreFetch = await this.memory.queryMemory(objectiveText, { status: 'verified' });
    const plan = await this.planner.plan(objectiveOrInput);
    toolCalls.push({ role: 'planner', toolName: 'task_plan', location: 'orchestrator.plan' });

    this.#markSubtask(plan, 't1-understand', 'completed');

    // 2. Layer 2 Inbuilt-First Capability Resolution Gate (BEFORE any external discovery)
    const localInventory =
      options.localInventory ||
      (typeof this.registry.getUnifiedLocalInventory === 'function'
        ? this.registry.getUnifiedLocalInventory({
            marketplaceManager: options.marketplaceManager || null,
            pluginStore: options.pluginStore || null,
            secretsVault: options.secretsVault || null,
          })
        : []);

    const explicitUserSearch = Boolean(
      options.explicitUserSearch || options.discoverQuery || options.runDiscovery
    );
    const skillResolution =
      options.skillResolution ||
      (await evaluateSkillResolutionGate({
        objective: plan.objective,
        subtasks: plan.subtasks,
        inventory: localInventory,
        intentResult,
        explicitUserSearch,
        llmEvaluator: options.gateLlmEvaluator || null,
        auditLogPath: this.auditLogPath,
        eventEmitter: options.eventEmitter,
      }));
    const skillGateEvents = skillResolution.traceEvents || [];

    // 3. Scoped external discovery + ApprovalGate (only when authorized by the Resolution Gate)
    let discovery = null;
    const approvals = [];
    const shouldDiscover =
      !options.skipDiscovery &&
      skillResolution.shouldSearchExternalSkills === true;

    if (shouldDiscover) {
      const gapQueries = options.discoverQuery
        ? [options.discoverQuery]
        : (skillResolution.missingCapabilities || [])
            .map((m) => m.searchQuery)
            .filter((q) => isValidSearchQuery(q));

      if (gapQueries.length > 0) {
        try {
          const allRecs = [];
          let lastDiscovery = null;
          for (const q of gapQueries) {
            lastDiscovery = await this.discover(q, plan.objective, {
              limit: options.discoveryLimit ?? 3,
              resolutionDecision: skillResolution,
              explicitUserSearch,
              enforceSkillGate: true,
            });
            allRecs.push(...(lastDiscovery.recommendations || []));
          }
          discovery = lastDiscovery
            ? { ...lastDiscovery, queries: gapQueries, recommendations: allRecs }
            : null;
          toolCalls.push({ role: 'planner', toolName: 'github_search', location: 'orchestrator.discover' });

          for (const rec of discovery?.recommendations || []) {
            if (rec.recommendedAction === 'install' || rec.recommendedAction === 'review') {
              const decision = await this.approvalGate.requestApproval({
                action: 'enable_third_party_skill',
                target: rec.name,
                reason: `Discovered candidate (score=${rec.scores.overall}, risk=${rec.scores.securityRisk})`,
                risk: rec.scores.securityRisk >= 0.5 ? 'high' : 'medium',
                metadata: { url: rec.url, recommendedAction: rec.recommendedAction },
              });
              approvals.push(decision);
            }
          }
        } catch (err) {
          errors.push(`Discovery warning: ${redactSecrets(err?.message || String(err))}`);
        }
      }
    }

    // 3. Multi-provider research (Firecrawl -> GitHub -> Playwright -> MCP)
    let researchReport = null;
    const researchSubtask = plan.subtasks.find((s) => s.id === 't2-research');
    const researchQuery = options.researchQuery || plan.objective;
    const shouldResearch =
      options.runResearch !== false &&
      (Boolean(options.discoverQuery) ||
        Boolean(options.forceOrchestrate) ||
        intentResult.shouldResearch === true ||
        Boolean(researchSubtask) ||
        options.runResearch === true) &&
      isValidSearchQuery(researchQuery);
    if (shouldResearch) {
      if (researchSubtask) this.#markSubtask(plan, 't2-research', 'in_progress');
      try {
        const extractedUrls =
          Array.isArray(options.urls) && options.urls.length > 0
            ? options.urls
            : Array.from(new Set(String(objectiveText || '').match(/https?:\/\/[^\s<>"')]+/gi) || [])).slice(0, 5);
        researchReport = await this.researchEngine.research(researchQuery, {
          limit: options.researchLimit ?? 5,
          urls: extractedUrls,
          mcpToolName: options.mcpToolName,
        });
        toolCalls.push({ role: 'researcher', toolName: 'github_api', location: 'orchestrator.research' });
        if (researchSubtask) this.#markSubtask(plan, 't2-research', 'completed');
      } catch (err) {
        errors.push(`Research error: ${redactSecrets(err?.message || String(err))}`);
        if (researchSubtask) this.#markSubtask(plan, 't2-research', 'failed');
      }
    }

    // 4. Build zero-fabrication shortlist strictly from ResearchReport findings
    const shortlist = (researchReport?.findings || []).map((f) => ({
      title: f.claim,
      url: f.sourceUrl,
      provider: f.provider,
      confidence: f.confidence,
      verified: f.verified,
    }));
    this.#markSubtask(plan, 't3-execute', 'completed');

    // 5. Auditor review
    const claims = shortlist.map((item) => ({
      claim: item.title,
      sourceUrl: item.url,
    }));
    const auditReport = this.auditor.audit({
      target: runId,
      ponytailMode: plan.ponytailMode,
      plan,
      researchReport,
      claims,
      toolCalls,
      sinceTimestamp,
      files: options.auditFiles || [],
      trace: { runId, errors, stepCount: plan.subtasks.length },
      outputs: [researchReport?.summary || ''],
    });
    this.#markSubtask(plan, 't4-verify', auditReport.passed ? 'completed' : 'failed');

    const metrics = captureBaselineTrace({
      runId,
      latencyMs: Math.max(1, Date.now() - startedAt),
      stepCount: plan.subtasks.length,
      toolErrors: errors.length,
      auditScore: auditReport.score,
      completionScore: auditReport.passed ? 1 : 0.5,
    });

    // 6. Optional EvolutionEngine Propose-Probe-Compose cycle
    let evolution = null;
    if (options.evolutionProposal) {
      evolution = await this.evolve(
        {
          ...options.evolutionProposal,
          parentRunId: runId,
          baselineMetrics: metrics,
        },
        options.evolutionOptions || {}
      );
    }

    // 7. Persist task run & lesson to ObsidianMemory (respecting epistemic hygiene)
    const persistedNotes = await this.#persistRunToObsidian({
      runId,
      plan,
      skillResolution,
      researchReport,
      shortlist,
      auditReport,
      evolution,
    });

    logAuditEvent(
      {
        eventType: 'orchestrator_run_complete',
        runId,
        taskId: plan.taskId,
        skillResolution: skillResolution.resolution,
        shouldSearchExternalSkills: skillResolution.shouldSearchExternalSkills,
        auditPassed: auditReport.passed,
        auditScore: auditReport.score,
        findingCount: shortlist.length,
      },
      this.auditLogPath
    );

    return {
      runId,
      taskId: plan.taskId,
      manifest: this.manifest,
      intent: intentResult.intent,
      intentResult,
      skillResolution,
      skillGateEvents,
      skippedDiscovery: !shouldDiscover,
      plan,
      memoryPreFetch,
      discovery,
      approvals,
      researchReport,
      shortlist,
      auditReport,
      evolution,
      persistedNotes,
      metrics,
      errors,
    };
  }

  async executeHierarchical(objective, options = {}) {
    return this.hierarchicalEngine.execute(objective, options);
  }

  getRunSnapshot(runId) {
    return this.hierarchicalEngine.getRunSnapshot(runId);
  }

  listHierarchicalRuns() {
    return this.hierarchicalEngine.listRuns();
  }

  cancelRun(runId, reason = 'Cancelled by user') {
    return this.hierarchicalEngine.cancelRun(runId, reason);
  }

  async discover(query, taskObjective = query, options = {}) {
    if (options.enforceSkillGate === true || options.resolutionDecision !== undefined) {
      assertExternalSearchAuthorized({
        resolutionDecision: options.resolutionDecision ?? null,
        explicitUserSearch: options.explicitUserSearch === true,
        source: 'HarnessOrchestrator.discover',
      });
    }
    return this.githubDiscovery.discover(query, taskObjective, options);
  }

  async evolve(proposal, options = {}) {
    const candidate = this.evolutionEngine.proposeCandidate(proposal);
    const evaluated = await this.evolutionEngine.probeCandidate(candidate, options);
    const presentation = this.evolutionEngine.presentForApproval(evaluated, options);

    let promoted = null;
    if (options.approval) {
      promoted = await this.evolutionEngine.promoteCandidate(evaluated, options.approval);
    }

    return {
      candidate: promoted || evaluated,
      presentation,
    };
  }

  async rollback(candidate, options = {}) {
    return this.evolutionEngine.rollbackCandidate(candidate, options);
  }

  getStatus() {
    const entries = this.registry.list();
    const auditEvents = readAuditLog(this.auditLogPath);
    return {
      name: this.manifest.name,
      version: this.manifest.version,
      ponytailMode: this.ponytailMode,
      vaultPath: this.memory.vaultPath,
      registryCount: entries.length,
      skillsCount: entries.filter((e) => e.kind === 'skill').length,
      toolsCount: entries.filter((e) => e.kind !== 'skill').length,
      auditEventCount: auditEvents.length,
      lastAuditEvent: auditEvents.length > 0 ? auditEvents[auditEvents.length - 1] : null,
    };
  }

  #markSubtask(plan, id, status) {
    const sub = plan.subtasks.find((s) => s.id === id);
    if (sub) sub.status = status;
  }

  async #persistRunToObsidian({ runId, plan, skillResolution, researchReport, shortlist, auditReport, evolution }) {
    const taskPath = `01-Tasks/${plan.taskId}.md`;
    const lessonPath = `06-Lessons/lesson-${plan.taskId}.md`;

    const hasProof = auditReport.passed && shortlist.length > 0;
    const proof = hasProof
      ? {
          verification: {
            testPassed: true,
            auditPassed: auditReport.passed,
            auditScore: auditReport.score,
          },
        }
      : undefined;

    const noteStatus = hasProof ? 'verified' : 'unverified';
    const shortlistLines =
      shortlist.length > 0
        ? shortlist.map((item, idx) => `${idx + 1}. [${item.provider}] ${item.title} — ${item.url}`)
        : ['No sourced opportunities collected.'];

    const gateLines = skillResolution
      ? [
          `- Resolution: \`${skillResolution.resolution}\``,
          `- External Search Triggered: \`${skillResolution.shouldSearchExternalSkills}\``,
          `- Matched Local Skills: ${skillResolution.matchedLocalSkills.length ? skillResolution.matchedLocalSkills.map((s) => `${s.skillId} (${s.source}:${s.status})`).join(', ') : 'none'}`,
          `- Missing Capabilities: ${skillResolution.missingCapabilities.length ? skillResolution.missingCapabilities.map((m) => m.requiredCapability).join(', ') : 'none'}`,
          skillResolution.missingConfigSkills.length
            ? `- Missing Config Keys: ${skillResolution.missingConfigSkills.map((c) => `${c.skillId}=[${c.missingKeys.join(', ')}]`).join(', ')}`
            : '',
        ].filter(Boolean)
      : ['- Not evaluated'];

    const taskBody = [
      `# Task: ${plan.objective}`,
      '',
      formatCallout(
        auditReport.passed ? 'success' : 'warning',
        `Run ID: \`${runId}\` | Audit: **${auditReport.passed ? 'PASSED' : 'FAILED'}** (score=${auditReport.score})`,
        'Execution Summary'
      ),
      '',
      `- Related Lesson: ${formatWikilink(lessonPath)}`,
      evolution ? `- Evolution Candidate: ${formatWikilink(`05-Evolution/${evolution.candidate.candidateId}`)}` : '',
      '',
      '## Skill Resolution Gate',
      ...gateLines,
      '',
      '## Research Shortlist (URL-Verified)',
      ...shortlistLines,
      '',
      '## Provider Warnings',
      ...(researchReport?.fallbackWarnings?.length
        ? researchReport.fallbackWarnings.map((w) => `- ${w}`)
        : ['- None']),
    ]
      .filter((line) => line !== '')
      .join('\n');

    const taskNote = await this.memory.writeNote(taskPath, {
      title: `Task ${plan.taskId}`,
      frontmatter: {
        status: noteStatus,
        risk: plan.requiresApproval ? 'high' : 'low',
        skillResolution: skillResolution?.resolution || RESOLUTION_TYPES.NATIVE_LLM_SUFFICIENT,
        tags: ['task', 'orchestrator'],
      },
      body: taskBody,
      proof,
    });

    const lessonBody = [
      `# Lesson: ${plan.taskId}`,
      '',
      `Source Task: ${formatWikilink(taskPath)}`,
      '',
      formatCallout(
        'note',
        `Resolution: ${skillResolution?.resolution || 'n/a'} (externalSearch=${Boolean(skillResolution?.shouldSearchExternalSkills)}). Providers used: ${(researchReport?.providersUsed || []).join(', ') || 'none'}. Findings: ${shortlist.length}. Audit score: ${auditReport.score}.`,
        'Takeaway'
      ),
    ].join('\n');

    const lessonNote = await this.memory.writeNote(lessonPath, {
      title: `Lesson ${plan.taskId}`,
      frontmatter: {
        status: noteStatus,
        source: runId,
        tags: ['lesson', 'orchestrator'],
      },
      body: lessonBody,
      proof,
    });

    return { taskNote, lessonNote };
  }
}

export function createOrchestrator(options = {}) {
  return new HarnessOrchestrator(options);
}
