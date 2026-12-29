import readline from 'node:readline/promises';
import { stdin as defaultInput, stdout as defaultOutput } from 'node:process';
import { logAuditEvent, redactSecrets } from './security.js';

export const GATED_ACTIONS = Object.freeze([
  'install_package',
  'enable_third_party_skill',
  'connect_mcp_server',
  'elevated_permission',
]);

/**
 * Mandatory Human Approval Gate for sensitive operations.
 * Supports interactive CLI prompts, non-interactive callbacks/policies, and JSONL audit logging.
 */
export class ApprovalGate {
  /**
   * @param {object} [options]
   * @param {'prompt'|'approve'|'deny'|'callback'} [options.policy]
   * @param {(request: object) => Promise<boolean|object>|boolean|object} [options.onPrompt]
   * @param {string} [options.logPath]
   * @param {NodeJS.ReadableStream} [options.input]
   * @param {NodeJS.WritableStream} [options.output]
   */
  constructor(options = {}) {
    this.policy = options.policy ?? (options.onPrompt ? 'callback' : 'prompt');
    this.onPrompt = options.onPrompt ?? null;
    this.logPath = options.logPath ?? 'logs/audit.jsonl';
    this.input = options.input ?? defaultInput;
    this.output = options.output ?? defaultOutput;
  }

  /**
   * Requests human approval for a gated action and records the decision to audit log.
   * @param {object} request
   * @param {string} request.action - One of GATED_ACTIONS
   * @param {string} request.target - Package, skill, MCP server, or permission name
   * @param {string} [request.reason]
   * @param {string} [request.risk]
   * @param {object} [request.metadata]
   * @returns {Promise<{ approved: boolean, action: string, target: string, policy: string, reason: string, approvedBy: string, timestamp: string }>}
   */
  async requestApproval(request) {
    if (!request || !request.action || !request.target) {
      throw new Error('ApprovalGate.requestApproval requires action and target');
    }

    const sanitizedRequest = redactSecrets({
      action: request.action,
      target: request.target,
      reason: request.reason || '',
      risk: request.risk || (GATED_ACTIONS.includes(request.action) ? 'high' : 'medium'),
      metadata: request.metadata || {},
    });

    let approved = false;
    let decisionReason = '';
    let approvedBy = 'human';

    if (this.policy === 'approve') {
      approved = true;
      decisionReason = 'Approved by non-interactive policy';
      approvedBy = 'policy:approve';
    } else if (this.policy === 'deny') {
      approved = false;
      decisionReason = 'Denied by non-interactive policy';
      approvedBy = 'policy:deny';
    } else if (this.policy === 'callback' || this.onPrompt) {
      if (typeof this.onPrompt !== 'function') {
        throw new Error('ApprovalGate policy "callback" requires an onPrompt function');
      }
      const res = await this.onPrompt(sanitizedRequest);
      if (typeof res === 'boolean') {
        approved = res;
        decisionReason = res ? 'Approved via callback' : 'Denied via callback';
      } else if (res && typeof res === 'object') {
        approved = Boolean(res.approved);
        decisionReason = res.reason || (approved ? 'Approved via callback' : 'Denied via callback');
        approvedBy = res.approvedBy || 'callback';
      }
    } else {
      const cliDecision = await this.#promptCli(sanitizedRequest);
      approved = cliDecision.approved;
      decisionReason = cliDecision.reason;
    }

    const record = {
      eventType: 'approval_gate_decision',
      action: sanitizedRequest.action,
      target: sanitizedRequest.target,
      risk: sanitizedRequest.risk,
      approved,
      reason: decisionReason,
      approvedBy,
      policy: this.policy,
      metadata: sanitizedRequest.metadata,
      timestamp: new Date().toISOString(),
    };

    logAuditEvent(record, this.logPath);
    return record;
  }

  /**
   * Requests approval and throws if denied.
   * @param {object} request
   */
  async assertApproved(request) {
    const decision = await this.requestApproval(request);
    if (!decision.approved) {
      throw new Error(
        `Approval denied for ${decision.action} on "${decision.target}": ${decision.reason}`
      );
    }
    return decision;
  }

  async #promptCli(request) {
    if (!this.input.isTTY && this.input === defaultInput) {
      return {
        approved: false,
        reason: 'Non-interactive terminal without approval callback; denied by default',
      };
    }

    const rl = readline.createInterface({
      input: this.input,
      output: this.output,
    });

    try {
      const promptText =
        `\n[APPROVAL REQUIRED]\n` +
        `  Action: ${request.action}\n` +
        `  Target: ${request.target}\n` +
        `  Risk:   ${request.risk}\n` +
        (request.reason ? `  Reason: ${request.reason}\n` : '') +
        `Approve? [y/N]: `;
      const answer = (await rl.question(promptText)).trim().toLowerCase();
      const approved = answer === 'y' || answer === 'yes';
      return {
        approved,
        reason: approved ? 'Approved by user at CLI prompt' : 'Denied by user at CLI prompt',
      };
    } finally {
      rl.close();
    }
  }
}

export function createApprovalGate(options = {}) {
  return new ApprovalGate(options);
}
