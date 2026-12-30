import { randomUUID } from 'node:crypto';
import { redactSensitiveData } from './security.js';

/**
 * Scoped shared memory and context manager for a hierarchical run.
 * Layers cleanly over the existing ObsidianMemory backend without replacing it.
 */
export class RunContextManager {
  /**
   * @param {object} options
   * @param {string} options.runId
   * @param {string} options.objective
   * @param {object} [options.constraints]
   * @param {import('./obsidian-memory.js').ObsidianMemory} [options.memoryBackend]
   */
  constructor(options = {}) {
    this.runId = options.runId || randomUUID();
    this.objective = String(options.objective || '');
    this.constraints = redactSensitiveData(options.constraints || {});
    this.memoryBackend = options.memoryBackend || null;

    this.plan = null;
    this.taskOutputs = new Map();
    this.agentWorkingMemory = new Map();
    this.findings = [];
    this.finalOutputs = null;
  }

  setPlan(tasks) {
    this.plan = structuredClone(tasks);
  }

  setTaskOutput(taskId, output) {
    this.taskOutputs.set(taskId, redactSensitiveData(structuredClone(output)));
  }

  getTaskOutput(taskId) {
    return this.taskOutputs.has(taskId) ? structuredClone(this.taskOutputs.get(taskId)) : undefined;
  }

  /**
   * Isolated per-agent working memory so concurrent workers cannot overwrite each other.
   */
  setAgentState(agentId, key, value) {
    if (!this.agentWorkingMemory.has(agentId)) {
      this.agentWorkingMemory.set(agentId, new Map());
    }
    this.agentWorkingMemory.get(agentId).set(key, redactSensitiveData(structuredClone(value)));
  }

  getAgentState(agentId, key = null) {
    const store = this.agentWorkingMemory.get(agentId);
    if (!store) return key === null ? {} : undefined;
    if (key === null) return Object.fromEntries(store.entries());
    return store.has(key) ? structuredClone(store.get(key)) : undefined;
  }

  /**
   * Append-only redacted findings and observations store.
   */
  addFinding({ agentId, taskId = null, topic = 'general', summary, evidence = null }) {
    const entry = {
      findingId: randomUUID(),
      agentId,
      taskId,
      topic: String(topic || 'general'),
      summary: redactSensitiveData(String(summary || '')),
      evidence: redactSensitiveData(evidence),
      timestamp: new Date().toISOString(),
    };
    this.findings.push(entry);
    return entry;
  }

  queryFindings({ topic = null, taskIds = null, agentId = null } = {}) {
    return this.findings.filter((f) => {
      if (topic && !f.topic.toLowerCase().includes(topic.toLowerCase())) return false;
      if (agentId && f.agentId !== agentId) return false;
      if (Array.isArray(taskIds) && taskIds.length > 0 && !taskIds.includes(f.taskId)) return false;
      return true;
    });
  }

  /**
   * Context Slicing: builds a minimal context packet containing only the task objective,
   * direct dependsOn outputs, relevant tagged findings, and run constraints.
   */
  buildContextPacket(task, agentId = null) {
    const dependencyOutputs = {};
    for (const depId of task.dependsOn || []) {
      if (this.taskOutputs.has(depId)) {
        dependencyOutputs[depId] = structuredClone(this.taskOutputs.get(depId));
      }
    }

    const relevantFindings = this.queryFindings({
      taskIds: task.dependsOn && task.dependsOn.length > 0 ? task.dependsOn : null,
      topic: task.inputContract?.topic || null,
    }).slice(-20);

    return {
      runId: this.runId,
      taskId: task.taskId,
      objective: task.objective || this.objective,
      constraints: structuredClone(this.constraints),
      dependencyOutputs,
      relevantFindings,
      workingMemory: agentId ? this.getAgentState(agentId) : {},
    };
  }

  setFinalOutputs(outputs) {
    this.finalOutputs = redactSensitiveData(structuredClone(outputs));
  }

  /**
   * Audit-gated long-term persistence into the existing ObsidianMemory backend.
   * Verified runs are marked 'verified' only with PASS verdict proof; otherwise 'unverified' / 'rejected'.
   */
  async persistToMemory({ taskId, title, auditVerdict, summary, metadata = {} }) {
    if (!this.memoryBackend || typeof this.memoryBackend.writeNote !== 'function') {
      return null;
    }

    const isVerifiedPass = auditVerdict?.verdict === 'PASS' && auditVerdict?.objectiveMet === true;
    const status = isVerifiedPass
      ? 'verified'
      : auditVerdict?.verdict === 'FAIL'
        ? 'rejected'
        : 'unverified';

    const notePath = `01-Tasks/${taskId || this.runId}.md`;
    const body = redactSensitiveData([
      `# ${title || this.objective}`,
      '',
      `- Run ID: \`${this.runId}\``,
      `- Audit Verdict: \`${auditVerdict?.verdict || 'UNVERIFIED'}\``,
      `- Findings Recorded: ${this.findings.length}`,
      '',
      '## Summary',
      summary || 'No summary recorded.',
      '',
      '## Findings',
      ...(this.findings.length > 0
        ? this.findings.slice(-25).map((f) => `- [${f.topic}] ${f.summary}`)
        : ['- None']),
    ].join('\n'));

    return this.memoryBackend.writeNote(notePath, {
      title: title || `Run ${this.runId}`,
      frontmatter: {
        status,
        runId: this.runId,
        auditVerdict: auditVerdict?.verdict || 'UNVERIFIED',
        tags: ['task', 'hierarchical', ...(metadata.tags || [])],
      },
      body,
      proof: isVerifiedPass
        ? {
            verification: {
              testPassed: true,
              auditPassed: true,
              auditVerdict: auditVerdict.verdict,
            },
          }
        : undefined,
    });
  }
}
