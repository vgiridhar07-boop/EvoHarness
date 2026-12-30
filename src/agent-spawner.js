import { randomUUID } from 'node:crypto';
import {
  AGENT_ROLE_DEFINITIONS,
  AgentInstanceSchema,
} from './agent-contracts.js';
import {
  attenuateTools,
  logAuditEvent,
  sanitizeErrorMessage,
  validateDelegation,
} from './security.js';

/**
 * Dynamic hierarchical agent spawner enforcing maxDepth, maxTotalAgents,
 * maxChildrenPerAgent, ancestor recursive-loop prevention, and capability attenuation.
 */
export class AgentSpawner {
  /**
   * @param {object} options
   * @param {string} options.runId
   * @param {object} [options.hierarchyConfig]
   * @param {string} [options.auditLogPath]
   * @param {(eventName: string, payload: object) => void} [options.onEvent]
   */
  constructor(options = {}) {
    this.runId = options.runId || randomUUID();
    this.hierarchyConfig = {
      maxDepth: options.hierarchyConfig?.maxDepth ?? 4,
      maxTotalAgents: options.hierarchyConfig?.maxTotalAgents ?? 15,
      maxChildrenPerAgent: options.hierarchyConfig?.maxChildrenPerAgent ?? 6,
    };
    this.auditLogPath = options.auditLogPath || 'logs/audit.jsonl';
    this.onEvent = typeof options.onEvent === 'function' ? options.onEvent : null;

    this.agents = new Map();
    this.childrenByParent = new Map();
  }

  /**
   * Dynamically spawns a Level 1/2/3+ AgentInstance.
   */
  spawn({
    role,
    objective = '',
    parentAgentId = null,
    allowedTools = null,
    level = null,
    agentId = null,
  }) {
    const roleDef = AGENT_ROLE_DEFINITIONS[role] || AGENT_ROLE_DEFINITIONS.custom;
    const parent = parentAgentId ? this.agents.get(parentAgentId) || null : null;
    if (parentAgentId && !parent) {
      const err = new Error(`Parent agent "${parentAgentId}" not found in run "${this.runId}".`);
      err.code = 'PARENT_NOT_FOUND';
      throw err;
    }

    const childLevel = level ?? (parent ? parent.level + 1 : 1);
    const parentChildren = parent ? this.childrenByParent.get(parent.agentId) || [] : [];
    const normalizedObjective = String(objective || '').trim().toLowerCase();
    const ancestorChain = parent ? this.getAncestors(parent.agentId, true) : [];

    validateDelegation({
      parent,
      childRole: role,
      childLevel,
      normalizedObjective,
      totalSpawned: this.agents.size,
      parentChildrenCount: parentChildren.length,
      ancestorChain,
      hierarchyConfig: this.hierarchyConfig,
      logPath: this.auditLogPath,
    });

    const requestedTools = Array.isArray(allowedTools) ? allowedTools : roleDef.allowedTools;
    const attenuatedTools = parent
      ? attenuateTools(parent.allowedTools, requestedTools)
      : Array.from(new Set(requestedTools));

    const instance = AgentInstanceSchema.parse({
      agentId: agentId || randomUUID(),
      role: AGENT_ROLE_DEFINITIONS[role] ? role : 'custom',
      level: childLevel,
      parentAgentId: parent ? parent.agentId : null,
      runId: this.runId,
      objective: String(objective || ''),
      allowedTools: attenuatedTools,
      status: 'idle',
      createdAt: new Date().toISOString(),
      startedAt: null,
      completedAt: null,
      durationMs: 0,
      error: null,
    });

    this.agents.set(instance.agentId, instance);
    if (parent) {
      parentChildren.push(instance.agentId);
      this.childrenByParent.set(parent.agentId, parentChildren);
    }
    this.childrenByParent.set(instance.agentId, []);

    if (this.auditLogPath) {
      logAuditEvent(
        {
          eventType: 'agent_spawned',
          runId: this.runId,
          agentId: instance.agentId,
          role: instance.role,
          level: instance.level,
          parentAgentId: instance.parentAgentId,
          allowedTools: instance.allowedTools,
        },
        this.auditLogPath
      );
    }

    if (this.onEvent) {
      this.onEvent('agent:spawned', { ...instance });
    }

    return instance;
  }

  getAgent(agentId) {
    return this.agents.get(agentId) || null;
  }

  getChildren(agentId) {
    const ids = this.childrenByParent.get(agentId) || [];
    return ids.map((id) => this.agents.get(id)).filter(Boolean);
  }

  getAncestors(agentId, includeSelf = false) {
    const chain = [];
    let current = this.agents.get(agentId) || null;
    if (!includeSelf && current) {
      current = current.parentAgentId ? this.agents.get(current.parentAgentId) || null : null;
    }
    const visited = new Set();
    while (current && !visited.has(current.agentId)) {
      visited.add(current.agentId);
      chain.push(current);
      current = current.parentAgentId ? this.agents.get(current.parentAgentId) || null : null;
    }
    return chain;
  }

  isAncestor(candidateAncestorId, agentId) {
    return this.getAncestors(agentId, false).some((a) => a.agentId === candidateAncestorId);
  }

  /**
   * Transitions an agent's lifecycle status and updates timestamps/durationMs.
   */
  setStatus(agentId, status, error = null) {
    const agent = this.agents.get(agentId);
    if (!agent) return null;
    const now = new Date().toISOString();
    agent.status = status;

    if (status === 'running' && !agent.startedAt) {
      agent.startedAt = now;
    }
    if (status === 'completed' || status === 'failed' || status === 'cancelled') {
      agent.completedAt = now;
      if (agent.startedAt) {
        agent.durationMs = Math.max(0, Date.parse(now) - Date.parse(agent.startedAt));
      }
    }
    if (error !== null && error !== undefined) {
      agent.error = sanitizeErrorMessage(error);
    }

    if (this.onEvent) {
      this.onEvent('agent:status', { ...agent });
    }
    return agent;
  }

  listAgents() {
    return Array.from(this.agents.values());
  }

  /**
   * Builds a nested tree snapshot rooted at Level 1 agent(s).
   */
  getTree() {
    const buildNode = (agent) => ({
      ...agent,
      children: this.getChildren(agent.agentId).map(buildNode),
    });
    return this.listAgents()
      .filter((a) => !a.parentAgentId)
      .map(buildNode);
  }
}
