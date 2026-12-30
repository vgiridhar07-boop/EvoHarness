import { randomUUID } from 'node:crypto';
import { AgentMessageSchema } from './agent-contracts.js';
import { logAuditEvent, redactSensitiveData } from './security.js';

/**
 * Governed, run-scoped inter-agent communication bus.
 * Enforces hierarchical routing rules, peer-messaging restriction,
 * message budget caps, recursive secret redaction, and audit trails.
 */
export class AgentMessageBus {
  /**
   * @param {object} options
   * @param {string} options.runId
   * @param {import('./agent-spawner.js').AgentSpawner} [options.spawner]
   * @param {object} [options.config] - communication config block
   * @param {string} [options.auditLogPath]
   * @param {(eventName: string, payload: object) => void} [options.onEvent]
   */
  constructor(options = {}) {
    this.runId = options.runId || randomUUID();
    this.spawner = options.spawner || null;
    this.maxMessagesPerRun = options.config?.maxMessagesPerRun ?? 250;
    this.allowDirectPeerMessaging = options.config?.allowDirectPeerMessaging ?? false;
    this.redactPayloads = options.config?.redactPayloads ?? true;
    this.auditLogPath = options.auditLogPath || 'logs/audit.jsonl';
    this.onEvent = typeof options.onEvent === 'function' ? options.onEvent : null;
    this.messages = [];
  }

  /**
   * Validates routing legality between sender and receiver based on agent hierarchy.
   */
  #validateRouting(fromAgent, toAgent, type) {
    if (!fromAgent || !toAgent) {
      return { ok: false, reason: 'Both sender and recipient agents must exist in this run.' };
    }
    if (fromAgent.agentId === toAgent.agentId) {
      return { ok: true };
    }

    const isParentToChild = toAgent.parentAgentId === fromAgent.agentId;
    const isChildToParent = fromAgent.parentAgentId === toAgent.agentId;
    const isToMaster = toAgent.level === 1 || toAgent.role === 'orchestrator';
    const isAuditorToMaster = fromAgent.role === 'auditor' && isToMaster && type === 'audit_verdict';
    const isAssistToAncestor =
      type === 'assist_request' &&
      this.spawner &&
      this.spawner.isAncestor(toAgent.agentId, fromAgent.agentId);

    if (type === 'audit_verdict') {
      if (isAuditorToMaster || isChildToParent) return { ok: true };
      return { ok: false, reason: 'audit_verdict may only be sent by an auditor to its parent or master orchestrator.' };
    }

    if (isParentToChild) {
      const allowed = new Set(['task_assign', 'info_response', 'progress']);
      if (allowed.has(type)) return { ok: true };
    }

    if (isChildToParent || isAssistToAncestor) {
      const allowed = new Set(['progress', 'info_request', 'finding', 'assist_request', 'error_report', 'task_result', 'audit_verdict']);
      if (allowed.has(type)) return { ok: true };
    }

    if (this.allowDirectPeerMessaging) {
      return { ok: true };
    }

    return {
      ok: false,
      reason: `Peer/unauthorized message rejected (${fromAgent.role}@L${fromAgent.level} -> ${toAgent.role}@L${toAgent.level}, type=${type}).`,
    };
  }

  /**
   * Sends a governed message through the bus.
   * Rejects (status='rejected') illegal peer routes or budget overruns and returns the recorded message.
   */
  send({ fromAgentId, toAgentId, taskId = null, type, payload = {} }) {
    const safePayload = this.redactPayloads ? redactSensitiveData(payload) : payload;
    const fromAgent = this.spawner ? this.spawner.getAgent(fromAgentId) : null;
    const toAgent = this.spawner ? this.spawner.getAgent(toAgentId) : null;
    const parentAgentId = fromAgent?.parentAgentId ?? null;
    const timestamp = new Date().toISOString();

    let status = 'delivered';
    let rejectionReason = null;

    if (this.messages.length >= this.maxMessagesPerRun) {
      status = 'rejected';
      rejectionReason = `Message budget exceeded (maxMessagesPerRun=${this.maxMessagesPerRun}).`;
    } else if (this.spawner) {
      const route = this.#validateRouting(fromAgent, toAgent, type);
      if (!route.ok) {
        status = 'rejected';
        rejectionReason = route.reason;
      }
    }

    const msg = AgentMessageSchema.parse({
      messageId: randomUUID(),
      runId: this.runId,
      taskId,
      fromAgentId,
      toAgentId,
      parentAgentId,
      type,
      status,
      payload: rejectionReason
        ? { ...safePayload, _rejectionReason: rejectionReason }
        : safePayload,
      timestamp,
    });

    this.messages.push(msg);

    if (this.auditLogPath) {
      logAuditEvent(
        {
          eventType: status === 'delivered' ? 'agent_message_delivered' : 'agent_message_rejected',
          runId: this.runId,
          messageId: msg.messageId,
          taskId: msg.taskId,
          fromAgentId: msg.fromAgentId,
          toAgentId: msg.toAgentId,
          type: msg.type,
          status: msg.status,
          ...(rejectionReason ? { reason: rejectionReason } : {}),
        },
        this.auditLogPath
      );
    }

    if (this.onEvent) {
      this.onEvent('message:sent', {
        ...msg,
        fromRole: fromAgent?.role || null,
        toRole: toAgent?.role || null,
      });
    }

    return msg;
  }

  listMessages(filter = {}) {
    return this.messages.filter((m) => {
      if (filter.taskId && m.taskId !== filter.taskId) return false;
      if (filter.type && m.type !== filter.type) return false;
      if (filter.status && m.status !== filter.status) return false;
      if (filter.agentId && m.fromAgentId !== filter.agentId && m.toAgentId !== filter.agentId) return false;
      return true;
    });
  }
}
