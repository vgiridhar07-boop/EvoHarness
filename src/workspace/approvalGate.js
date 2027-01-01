import { EventEmitter } from 'node:events';
import { logAuditEvent } from '../security.js';
import { WorkspaceError } from './types.js';
import { isLockfileRelativePath, isSensitiveRelativePath } from './securityGuard.js';

/**
 * Approval & Autonomy Policy Engine for Mounted Workspaces.
 * Supports:
 * - read-only: blocks all mutations immediately
 * - approve-edits (default): pauses mutation tool calls until approved/rejected in UI
 * - autonomous: auto-applies safe mutations with safety floor on destructive/sensitive ops
 */
export class WorkspaceApprovalGate extends EventEmitter {
  /**
   * @param {object} [options]
   * @param {string} [options.auditLogPath]
   * @param {number} [options.approvalTimeoutMs]
   */
  constructor(options = {}) {
    super();
    this.auditLogPath = options.auditLogPath || 'logs/audit.jsonl';
    this.approvalTimeoutMs = options.approvalTimeoutMs ?? 5 * 60 * 1000;
    this.pending = new Map(); // changeId -> { changeRecord, resolve, reject, timer }
    this.runAutoApproveEdits = new Set(); // runIds with "Approve All for This Run"
    this.runAllowDestructive = new Set(); // runIds where user explicitly allowed destructive actions
  }

  setRunAutoApproveEdits(runId, enabled = true) {
    if (!runId) return;
    if (enabled) this.runAutoApproveEdits.add(runId);
    else this.runAutoApproveEdits.delete(runId);
  }

  setRunAllowDestructive(runId, enabled = true) {
    if (!runId) return;
    if (enabled) this.runAllowDestructive.add(runId);
    else this.runAllowDestructive.delete(runId);
  }

  /**
   * Checks whether an operation hits the autonomous safety floor and requires explicit approval.
   */
  requiresSafetyFloorApproval({ operation, relativePath, recursive = false, affectedCount = 1, runId = 'default' }) {
    if (this.runAllowDestructive.has(runId)) return false;
    if (isSensitiveRelativePath(relativePath) || isLockfileRelativePath(relativePath)) return true;
    if (operation === 'delete' && (recursive || affectedCount > 1)) return true;
    return false;
  }

  /**
   * Evaluates policy for a workspace mutation and either returns immediate approval,
   * throws WORKSPACE_READ_ONLY, or suspends until the user responds via resolveApproval().
   *
   * @returns {Promise<{ approved: boolean, autoApproved?: boolean, reason?: string, approveAllForRun?: boolean }>}
   */
  async requestMutationApproval({
    mount,
    changeRecord,
    recursive = false,
    affectedCount = 1,
    signal = null,
  }) {
    const mode = mount.permissionMode || 'approve-edits';
    const runId = changeRecord.runId || 'default';
    const op = changeRecord.operation;

    if (mode === 'read-only') {
      throw new WorkspaceError(
        `Workspace "${mount.name}" is in read-only mode. Mutation "${op}" on "${changeRecord.relativePath}" was blocked.`,
        { code: 'WORKSPACE_READ_ONLY', statusCode: 403 }
      );
    }

    const hitsSafetyFloor = this.requiresSafetyFloorApproval({
      operation: op,
      relativePath: changeRecord.relativePath,
      recursive,
      affectedCount,
      runId,
    });

    if (mode === 'autonomous' && !hitsSafetyFloor) {
      logAuditEvent(
        {
          eventType: 'workspace_mutation_auto_approved',
          workspaceId: mount.id,
          runId,
          changeId: changeRecord.changeId,
          operation: op,
          relativePath: changeRecord.relativePath,
          mode,
        },
        this.auditLogPath
      );
      return { approved: true, autoApproved: true, reason: 'Autonomous workspace mode' };
    }

    // Run-scoped "Approve All for This Run" skips prompt for non-destructive edits
    if (
      mode === 'approve-edits' &&
      this.runAutoApproveEdits.has(runId) &&
      op !== 'delete' &&
      !hitsSafetyFloor
    ) {
      logAuditEvent(
        {
          eventType: 'workspace_mutation_auto_approved',
          workspaceId: mount.id,
          runId,
          changeId: changeRecord.changeId,
          operation: op,
          relativePath: changeRecord.relativePath,
          mode: 'approve-all-run',
        },
        this.auditLogPath
      );
      return { approved: true, autoApproved: true, reason: 'Approved by run-scoped Approve All flag' };
    }

    // Suspend tool execution until human approves or rejects
    return new Promise((resolve) => {
      let settled = false;
      const cleanup = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (signal && onAbort) signal.removeEventListener('abort', onAbort);
        this.pending.delete(changeRecord.changeId);
      };

      const finish = (decision) => {
        cleanup();
        logAuditEvent(
          {
            eventType: 'approval_gate_decision',
            action: `workspace_${op}`,
            target: `${mount.name}:${changeRecord.relativePath}`,
            risk: op === 'delete' || hitsSafetyFloor ? 'high' : 'medium',
            approved: Boolean(decision.approved),
            reason: decision.reason || '',
            approvedBy: decision.approvedBy || 'human',
            workspaceId: mount.id,
            runId,
            changeId: changeRecord.changeId,
          },
          this.auditLogPath
        );
        resolve(decision);
      };

      const timer = setTimeout(() => {
        finish({
          approved: false,
          approvedBy: 'timeout',
          reason: `Approval request timed out after ${Math.round(this.approvalTimeoutMs / 1000)}s.`,
        });
      }, this.approvalTimeoutMs);
      if (typeof timer.unref === 'function') timer.unref();

      const onAbort = signal
        ? () => {
            finish({ approved: false, approvedBy: 'abort', reason: 'Run was cancelled while awaiting approval.' });
          }
        : null;
      if (signal && onAbort) {
        if (signal.aborted) {
          finish({ approved: false, approvedBy: 'abort', reason: 'Run was cancelled before awaiting approval.' });
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }

      this.pending.set(changeRecord.changeId, {
        changeRecord,
        mountId: mount.id,
        mountName: mount.name,
        hitsSafetyFloor,
        createdAt: new Date().toISOString(),
        resolve: finish,
      });

      this.emit('approval_required', {
        event: 'workspace:approval_required',
        workspaceId: mount.id,
        workspaceName: mount.name,
        runId,
        hitsSafetyFloor,
        change: changeRecord,
      });
    });
  }

  /**
   * Resolves a pending mutation approval from the UI or API.
   */
  resolveApproval(changeId, { approved, reason = '', approveAllForRun = false, approvedBy = 'human' } = {}) {
    const entry = this.pending.get(changeId);
    if (!entry) {
      return { ok: false, error: `No pending approval found for changeId "${changeId}".` };
    }
    if (approved && approveAllForRun) {
      this.setRunAutoApproveEdits(entry.changeRecord.runId, true);
    }
    entry.resolve({
      approved: Boolean(approved),
      reason: reason || (approved ? 'Approved by user' : 'Rejected by user'),
      approveAllForRun: Boolean(approveAllForRun),
      approvedBy,
    });
    this.emit('approval_resolved', {
      event: 'workspace:approval_resolved',
      workspaceId: entry.mountId,
      runId: entry.changeRecord.runId,
      changeId,
      approved: Boolean(approved),
      approveAllForRun: Boolean(approveAllForRun),
      reason: reason || '',
    });
    return {
      ok: true,
      changeId,
      approved: Boolean(approved),
      approveAllForRun: Boolean(approveAllForRun),
    };
  }

  /**
   * Lists all currently pending approval requests.
   */
  listPending({ workspaceId = null, runId = null } = {}) {
    const out = [];
    for (const entry of this.pending.values()) {
      if (workspaceId && entry.mountId !== workspaceId) continue;
      if (runId && entry.changeRecord.runId !== runId) continue;
      out.push({
        changeId: entry.changeRecord.changeId,
        workspaceId: entry.mountId,
        workspaceName: entry.mountName,
        hitsSafetyFloor: entry.hitsSafetyFloor,
        createdAt: entry.createdAt,
        change: entry.changeRecord,
      });
    }
    return out;
  }

  /**
   * Rejects all pending approvals for a cancelled run.
   */
  cancelRunApprovals(runId, reason = 'Run cancelled') {
    let cancelled = 0;
    for (const [changeId, entry] of this.pending.entries()) {
      if (entry.changeRecord.runId === runId) {
        this.resolveApproval(changeId, { approved: false, reason, approvedBy: 'system' });
        cancelled += 1;
      }
    }
    return cancelled;
  }
}
