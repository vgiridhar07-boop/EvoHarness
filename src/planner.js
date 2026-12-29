import { TaskPlanSchema } from './schemas.js';
import { createSkillRegistry } from './skill-registry.js';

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
