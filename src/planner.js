import { TaskPlanSchema } from './schemas.js';
import { TaskNodeSchema } from './agent-contracts.js';
import { validateAndWaveDag } from './dag-scheduler.js';
import { COMPLEXITY_TIERS } from './complexity-router.js';
import { createSkillRegistry } from './skill-registry.js';
import { buildSkillResolutionPromptBlock } from './skill-resolution-gate.js';

const CAPABILITY_KEYWORDS = {
  research: ['research', 'search', 'investigate', 'compare', 'verify', 'firecrawl', 'source'],
  browser: ['browser', 'web', 'scrape', 'playwright', 'cdp', 'navigate', 'page', 'form'],
  github: ['github', 'repo', 'repository', 'mcp', 'discover', 'skill.md'],
  obsidian: ['obsidian', 'vault', 'memory', 'wikilink', 'note', 'lesson', 'knowledge'],
  ponytail: ['ponytail', 'simplify', 'yagni', 'minimal', 'audit', 'review'],
  security: ['security', 'redact', 'audit', 'approval', 'gate', 'sandbox', 'injection'],
  evolution: ['evolve', 'mutation', 'benchmark', 'evaluate', 'rollback', 'candidate'],
};

const AGENT_ROUTING = {
  research: 'researcher',
  browser: 'browser',
  github: 'researcher',
  obsidian: 'memory',
  ponytail: 'auditor',
  security: 'auditor',
  evolution: 'evolution',
  planning: 'planner',
};

/**
 * Validates that a list of subtasks forms an acyclic DAG.
 * Throws if a dependency is missing or a cycle is detected.
 * @param {Array<{ id: string, dependsOn?: string[] }>} subtasks
 */
export function validateSubtaskDag(subtasks) {
  const byId = new Map(subtasks.map((s) => [s.id, s]));
  const visiting = new Set();
  const visited = new Set();

  function dfs(id) {
    if (visited.has(id)) return;
    if (visiting.has(id)) {
      throw new Error(`Cycle detected in subtask DAG at "${id}"`);
    }
    visiting.add(id);
    const node = byId.get(id);
    for (const dep of node?.dependsOn || []) {
      if (!byId.has(dep)) {
        throw new Error(`Subtask "${id}" depends on unknown subtask "${dep}"`);
      }
      dfs(dep);
    }
    visiting.delete(id);
    visited.add(id);
  }

  for (const s of subtasks) {
    dfs(s.id);
  }
  return true;
}

/**
 * Infers required capabilities from a task description.
 * @param {string} text
 * @returns {string[]}
 */
export function inferTaskCapabilities(text) {
  const lower = text.toLowerCase();
  const matched = [];
  for (const [cap, keywords] of Object.entries(CAPABILITY_KEYWORDS)) {
    if (keywords.some((kw) => lower.includes(kw))) {
      matched.push(cap);
    }
  }
  return matched.length > 0 ? matched : ['planning'];
}

/**
 * Automatic Task Understanding & Capability Planner.
 */
export class TaskPlanner {
  /**
   * @param {object} [options]
   * @param {import('./skill-registry.js').SkillRegistry} [options.registry]
   * @param {Function|object} [options.memoryReader] - Optional Obsidian memory reader
   * @param {string} [options.defaultPonytailMode]
   */
  constructor(options = {}) {
    this.registry = options.registry ?? createSkillRegistry();
    this.memoryReader = options.memoryReader ?? null;
    this.defaultPonytailMode = options.defaultPonytailMode ?? process.env.PONYTAIL_DEFAULT_MODE ?? 'full';
  }

  /**
   * Builds a statically validated, multi-wave hierarchical TaskNode DAG for
   * HierarchicalRunEngine while preserving existing plan() behavior.
   */
  buildHierarchicalDag({
    runId,
    objective,
    complexityTier = COMPLEXITY_TIERS.TIER_2_MODERATE,
    domains = [],
    customTasks = null,
    executionConfig = {},
  } = {}) {
    const defaultTimeoutMs = executionConfig.defaultTaskTimeoutMs ?? 60000;
    const defaultMaxRetries = executionConfig.defaultMaxRetries ?? 1;

    if (Array.isArray(customTasks) && customTasks.length > 0) {
      const nodes = customTasks.map((t) =>
        TaskNodeSchema.parse({
          taskId: t.taskId || t.id,
          runId,
          title: t.title || t.taskId || t.id,
          objective: t.objective || objective,
          assignedRole: t.assignedRole || t.assignedAgent || 'custom',
          assignedAgentId: null,
          parentTaskId: t.parentTaskId || null,
          dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn : [],
          inputContract: t.inputContract || {},
          outputContract: t.outputContract || {},
          status: 'queued',
          timeoutMs: t.timeoutMs ?? defaultTimeoutMs,
          maxRetries: t.maxRetries ?? defaultMaxRetries,
        })
      );
      return validateAndWaveDag(nodes);
    }

    const raw = [];
    const activeDomains = domains.length > 0 ? domains : inferTaskCapabilities(objective);

    if (complexityTier === COMPLEXITY_TIERS.TIER_1_SIMPLE) {
      raw.push({
        taskId: 'task-direct',
        title: 'Direct execution',
        objective,
        assignedRole: activeDomains.includes('obsidian') || activeDomains.includes('memory') ? 'memory' : 'researcher',
        dependsOn: [],
        inputContract: { topic: 'direct' },
        outputContract: { summary: 'string' },
      });
    } else if (complexityTier === COMPLEXITY_TIERS.TIER_2_MODERATE) {
      const workerTasks = [];
      if (activeDomains.some((d) => ['research', 'database_or_ext', 'github'].includes(d))) {
        workerTasks.push({
          taskId: 'wave0-research',
          title: 'Gather grounded research evidence',
          objective: `Research evidence for: ${objective}`,
          assignedRole: 'researcher',
          dependsOn: [],
          inputContract: { topic: 'research' },
          outputContract: { findings: 'array', summary: 'string' },
        });
      }
      if (activeDomains.some((d) => ['browser'].includes(d))) {
        workerTasks.push({
          taskId: 'wave0-browser',
          title: 'Inspect browser/web sources',
          objective: `Extract web context for: ${objective}`,
          assignedRole: 'browser',
          dependsOn: [],
          inputContract: { topic: 'browser' },
          outputContract: { snapshots: 'array', status: 'string' },
        });
      }
      if (activeDomains.some((d) => ['memory', 'obsidian'].includes(d))) {
        workerTasks.push({
          taskId: 'wave0-memory',
          title: 'Recall scoped vault memory',
          objective: `Query prior memory for: ${objective}`,
          assignedRole: 'memory',
          dependsOn: [],
          inputContract: { topic: 'memory' },
          outputContract: { records: 'array' },
        });
      }
      if (workerTasks.length < 2) {
        if (!workerTasks.some((t) => t.taskId === 'wave0-research')) {
          workerTasks.push({
            taskId: 'wave0-research',
            title: 'Gather grounded research evidence',
            objective: `Research evidence for: ${objective}`,
            assignedRole: 'researcher',
            dependsOn: [],
            inputContract: { topic: 'research' },
            outputContract: { findings: 'array', summary: 'string' },
          });
        }
        if (!workerTasks.some((t) => t.taskId === 'wave0-memory')) {
          workerTasks.push({
            taskId: 'wave0-memory',
            title: 'Recall scoped vault memory',
            objective: `Query prior memory for: ${objective}`,
            assignedRole: 'memory',
            dependsOn: [],
            inputContract: { topic: 'memory' },
            outputContract: { records: 'array' },
          });
        }
      }
      raw.push(...workerTasks);
      raw.push({
        taskId: 'wave1-synthesize',
        title: 'Aggregate specialist outputs',
        objective: `Synthesize findings for: ${objective}`,
        assignedRole: 'planner',
        dependsOn: workerTasks.map((t) => t.taskId),
        inputContract: { topic: 'synthesis' },
        outputContract: { summary: 'string' },
      });
    } else {
      // Tier 3 Complex: multi-supervisor parallel waves
      raw.push(
        {
          taskId: 'sup-research-gather',
          title: 'Research workstream: evidence gathering',
          objective: `Research grounded sources for: ${objective}`,
          assignedRole: 'researcher',
          parentTaskId: 'sup-investigation',
          dependsOn: [],
          inputContract: { topic: 'research' },
          outputContract: { findings: 'array', summary: 'string' },
        },
        {
          taskId: 'sup-browser-extract',
          title: 'Research workstream: web inspection',
          objective: `Inspect relevant web pages for: ${objective}`,
          assignedRole: 'browser',
          parentTaskId: 'sup-investigation',
          dependsOn: [],
          inputContract: { topic: 'browser' },
          outputContract: { snapshots: 'array', status: 'string' },
        },
        {
          taskId: 'sup-memory-recall',
          title: 'Knowledge workstream: vault recall',
          objective: `Recall prior verified lessons for: ${objective}`,
          assignedRole: 'memory',
          parentTaskId: 'sup-verification',
          dependsOn: [],
          inputContract: { topic: 'memory' },
          outputContract: { records: 'array' },
        },
        {
          taskId: 'sup-investigation-synth',
          title: 'Investigation supervisor synthesis',
          objective: `Synthesize investigation branch for: ${objective}`,
          assignedRole: 'supervisor',
          parentTaskId: 'sup-investigation',
          dependsOn: ['sup-research-gather', 'sup-browser-extract'],
          inputContract: { topic: 'investigation_synthesis' },
          outputContract: { summary: 'string' },
        },
        {
          taskId: 'sup-verification-check',
          title: 'Verification workstream: improvement & checks',
          objective: `Evaluate readiness and improvement proposals for: ${objective}`,
          assignedRole: 'evolution',
          parentTaskId: 'sup-verification',
          dependsOn: ['sup-memory-recall', 'sup-investigation-synth'],
          inputContract: { topic: 'evolution' },
          outputContract: { status: 'string', summary: 'string' },
        },
        {
          taskId: 'master-aggregate',
          title: 'Master result aggregation',
          objective: `Aggregate all supervisor branches for: ${objective}`,
          assignedRole: 'orchestrator',
          dependsOn: ['sup-investigation-synth', 'sup-verification-check'],
          inputContract: { topic: 'final_aggregation' },
          outputContract: { summary: 'string' },
        }
      );
    }

    const nodes = raw.map((t) =>
      TaskNodeSchema.parse({
        ...t,
        runId,
        assignedAgentId: null,
        parentTaskId: t.parentTaskId || null,
        dependsOn: t.dependsOn || [],
        status: 'queued',
        timeoutMs: t.timeoutMs ?? defaultTimeoutMs,
        maxRetries: t.maxRetries ?? defaultMaxRetries,
      })
    );
    return validateAndWaveDag(nodes);
  }

  /**
   * Returns the live Layer 3 system-prompt block listing INBUILT_AND_INSTALLED_SKILLS
   * and the Skill Resolution Policy instructions.
   * @param {object} [options]
   * @returns {string}
   */
  getSkillResolutionPromptBlock(options = {}) {
    const inventory =
      typeof this.registry.getUnifiedLocalInventory === 'function'
        ? this.registry.getUnifiedLocalInventory(options)
        : [];
    return buildSkillResolutionPromptBlock(inventory, options);
  }

  /**
   * Builds a Zod-validated TaskPlan from a task prompt or structured specification.
   * @param {string|object} input
   * @returns {Promise<import('zod').infer<typeof TaskPlanSchema>>}
   */
  async plan(input) {
    const spec = this.#normalizeInput(input);
    const memoryContext = await this.#queryMemory(spec.objective);
    const requiredCapabilities = inferTaskCapabilities(
      `${spec.objective} ${spec.successCriteria.join(' ')}`
    );

    const capabilities = this.#partitionCapabilities(
      requiredCapabilities,
      spec.requestedCapabilities || []
    );

    const subtasks = this.#decomposeToDag(spec, requiredCapabilities);
    validateSubtaskDag(subtasks);

    const hasHighRisk = subtasks.some((s) => s.risk === 'high' || s.risk === 'critical');
    const needsExternalInstall =
      capabilities.missing.length > 0 || capabilities.recommended.length > 0;

    return TaskPlanSchema.parse({
      taskId: spec.taskId,
      objective: spec.objective,
      successCriteria: spec.successCriteria,
      subtasks,
      capabilities,
      memoryContext,
      ponytailMode: spec.ponytailMode || this.defaultPonytailMode,
      requiresApproval: hasHighRisk || needsExternalInstall,
    });
  }

  #normalizeInput(input) {
    if (typeof input === 'string') {
      return {
        taskId: `task-${Date.now()}`,
        objective: input.trim(),
        successCriteria: ['All subtasks completed and verified against security and quality gates'],
        requestedCapabilities: [],
        ponytailMode: this.defaultPonytailMode,
      };
    }
    return {
      taskId: input.taskId || `task-${Date.now()}`,
      objective: (input.objective || '').trim(),
      successCriteria: Array.isArray(input.successCriteria) && input.successCriteria.length > 0
        ? input.successCriteria
        : ['All subtasks completed and verified against security and quality gates'],
      requestedCapabilities: input.requestedCapabilities || [],
      ponytailMode: input.ponytailMode || this.defaultPonytailMode,
    };
  }

  async #queryMemory(objective) {
    if (!this.memoryReader) return [];
    try {
      if (typeof this.memoryReader === 'function') {
        const res = await this.memoryReader(objective);
        return Array.isArray(res) ? res : res ? [res] : [];
      }
      if (typeof this.memoryReader.query === 'function') {
        const res = await this.memoryReader.query(objective);
        return Array.isArray(res) ? res : res ? [res] : [];
      }
      if (typeof this.memoryReader.search === 'function') {
        const res = await this.memoryReader.search(objective);
        return Array.isArray(res) ? res : res ? [res] : [];
      }
    } catch {
      return [];
    }
    return [];
  }

  #partitionCapabilities(inferredCaps, explicitCaps) {
    const allNeeded = Array.from(new Set([...inferredCaps, ...explicitCaps]));
    const installed = new Set();
    const missing = new Set();
    const recommended = new Set();
    const optional = new Set();
    const incompatible = new Set();

    for (const cap of allNeeded) {
      const matches = this.registry.findByCapability(cap);
      if (matches.length === 0) {
        missing.add(cap);
        continue;
      }
      const compatibleMatches = matches.filter((m) => m.compatible !== false);
      if (compatibleMatches.length === 0) {
        incompatible.add(cap);
        continue;
      }
      const installedMatches = compatibleMatches.filter((m) => m.installed);
      if (installedMatches.length > 0) {
        for (const m of installedMatches) installed.add(m.name);
      } else {
        for (const m of compatibleMatches) recommended.add(m.name);
      }
    }

    // Add Ponytail skills as optional enhancements if not already in installed
    for (const entry of this.registry.list({ source: 'ponytail' })) {
      if (!installed.has(entry.name)) {
        optional.add(entry.name);
      }
    }

    return {
      installed: Array.from(installed),
      missing: Array.from(missing),
      recommended: Array.from(recommended),
      optional: Array.from(optional),
      incompatible: Array.from(incompatible),
    };
  }

  #decomposeToDag(spec, capabilities) {
    const subtasks = [
      {
        id: 't1-understand',
        title: 'Understand objective and recall prior memory',
        description: `Parse objective "${spec.objective}" and inspect Obsidian memory context.`,
        dependsOn: [],
        risk: 'low',
        assignedAgent: 'planner',
        requiredCapabilities: ['planning', 'obsidian'],
        status: 'pending',
      },
    ];

    let lastIds = ['t1-understand'];

    if (capabilities.includes('research') || capabilities.includes('browser') || capabilities.includes('github')) {
      const researchId = 't2-research';
      subtasks.push({
        id: researchId,
        title: 'Gather and cross-verify external evidence',
        description: 'Run research pipeline (Firecrawl -> GitHub -> Playwright/CDP) with URL provenance.',
        dependsOn: [...lastIds],
        risk: capabilities.includes('browser') ? 'medium' : 'low',
        assignedAgent: capabilities.includes('browser') ? 'browser' : 'researcher',
        requiredCapabilities: capabilities.filter((c) => ['research', 'browser', 'github'].includes(c)),
        status: 'pending',
      });
      lastIds = [researchId];
    }

    const execRisk = capabilities.includes('evolution') || capabilities.includes('security') ? 'high' : 'medium';
    const primaryAgent = AGENT_ROUTING[capabilities[0]] || 'coordinator';
    const execId = 't3-execute';
    subtasks.push({
      id: execId,
      title: 'Execute core task workflow',
      description: `Execute primary objective using ${capabilities.join(', ')} capabilities.`,
      dependsOn: [...lastIds],
      risk: execRisk,
      assignedAgent: primaryAgent,
      requiredCapabilities: capabilities,
      status: 'pending',
    });

    subtasks.push({
      id: 't4-verify',
      title: 'Verify outputs, run security/ponytail audit, and persist memory',
      description: 'Validate success criteria, run security & ponytail checks, and record verified lessons.',
      dependsOn: [execId],
      risk: 'low',
      assignedAgent: 'auditor',
      requiredCapabilities: ['security', 'ponytail', 'obsidian'],
      status: 'pending',
    });

    return subtasks;
  }
}

export function createTaskPlanner(options = {}) {
  return new TaskPlanner(options);
}
