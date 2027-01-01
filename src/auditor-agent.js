import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { AuditReportSchema, validateWithSchema } from './schemas.js';
import { AuditVerdictSchema } from './agent-contracts.js';
import { getPonytailPolicy, resolvePonytailMode } from './ponytail.js';
import {
  assertToolAllowed,
  isToolAllowed,
  logAuditEvent,
  readAuditLog,
  redactSecrets,
  scanUntrustedInput,
} from './security.js';

const SHORTCUT_REGEX = /shortcut:\s*([^,\r\n]+)(?:,\s*(.+))?/i;

function isValidHttpUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function extractPonytailShortcuts(files = []) {
  const shortcuts = [];
  for (const item of files) {
    const filePath = typeof item === 'string' ? item : item?.path;
    if (!filePath) continue;

    let content = typeof item === 'object' && typeof item.content === 'string' ? item.content : null;
    if (content === null && fs.existsSync(filePath)) {
      content = fs.readFileSync(filePath, 'utf8');
    }
    if (!content) continue;

    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const match = lines[i].match(SHORTCUT_REGEX);
      if (match) {
        shortcuts.push({
          file: filePath,
          line: i + 1,
          limit: match[1].trim(),
          upgradeWhen: (match[2] || 'when scaling beyond initial prototype').trim(),
        });
      }
    }
  }
  return shortcuts;
}

/**
 * AuditorAgent reviews execution traces, enforces Ponytail discipline,
 * verifies URL provenance against ResearchReport, and checks security/permission boundaries.
 */
export class AuditorAgent {
  /**
   * @param {object} [options]
   * @param {string} [options.role]
   * @param {string} [options.auditLogPath]
   * @param {string} [options.ponytailMode]
   * @param {number} [options.passThreshold]
   */
  constructor(options = {}) {
    this.role = options.role || 'auditor';
    this.auditLogPath = options.auditLogPath || 'logs/audit.jsonl';
    this.ponytailMode = resolvePonytailMode(options.ponytailMode);
    this.passThreshold = options.passThreshold ?? 0.7;
  }

  /**
   * Audits an execution trace and optional research/claims/files.
   * @param {object} input
   * @returns {import('zod').infer<typeof AuditReportSchema>}
   */
  audit(input = {}) {
    assertToolAllowed(this.role, 'ponytail_audit', this.auditLogPath);
    assertToolAllowed(this.role, 'security_scan', this.auditLogPath);

    const target = input.target || input.runId || 'harness-run';
    const mode = resolvePonytailMode(input.ponytailMode || this.ponytailMode);
    const policy = getPonytailPolicy(mode);
    const findings = [];

    // 1. Security & injection scan on trace / outputs / claims
    this.#checkSecurityBoundaries(input, findings);

    // 2. URL provenance verification against ResearchReport
    this.#checkProvenance(input, findings);

    // 3. Ponytail discipline & shortcut extraction
    const ponytailShortcuts = this.#checkPonytailDiscipline(input, policy, findings);

    // 4. Score calculation
    const penalties = { critical: 0.4, high: 0.25, medium: 0.1, low: 0.05, info: 0 };
    let score = 1.0;
    for (const f of findings) {
      score -= penalties[f.severity] ?? 0;
    }
    score = Number(Math.max(0, Math.min(1, score)).toFixed(4));

    const hasBlockingSeverity = findings.some(
      (f) => f.severity === 'critical' || f.severity === 'high'
    );
    const passed = !hasBlockingSeverity && score >= this.passThreshold;

    const report = validateWithSchema(AuditReportSchema, {
      auditId: input.auditId || `audit-${Date.now()}`,
      target,
      passed,
      score,
      findings,
      ponytailShortcuts,
    });

    logAuditEvent(
      {
        eventType: 'auditor_report',
        auditId: report.auditId,
        target: report.target,
        passed: report.passed,
        score: report.score,
        findingCount: report.findings.length,
      },
      this.auditLogPath
    );

    return report;
  }

  /**
   * Independent hierarchical AuditVerdict evaluation.
   * Checks objective coverage, task execution status, provenance/security,
   * and returns PASS, NEEDS_REVISION (for bounded rework), or FAIL.
   */
  evaluateVerdict({
    objective = '',
    aggregatedOutputs = {},
    tasks = [],
    toolCalls = [],
    researchReport = null,
    claims = [],
    auditorAgentId = 'auditor-local',
    sinceTimestamp = null,
    revisionCount = 0,
    maxAuditRevisions = 1,
    customEvaluator = null,
    workspaceChanges = null,
    workspaceManager = null,
  } = {}) {
    assertToolAllowed(this.role, 'ponytail_audit', this.auditLogPath);
    assertToolAllowed(this.role, 'security_scan', this.auditLogPath);

    if (typeof customEvaluator === 'function') {
      const custom = customEvaluator({
        objective,
        aggregatedOutputs,
        tasks,
        revisionCount,
        auditorAgentId,
      });
      return AuditVerdictSchema.parse({
        ...custom,
        auditorAgentId: custom.auditorAgentId || auditorAgentId,
        timestamp: custom.timestamp || new Date().toISOString(),
      });
    }

    const report = this.audit({
      target: aggregatedOutputs?.runId || 'hierarchical-run',
      ponytailMode: this.ponytailMode,
      researchReport,
      claims,
      toolCalls,
      sinceTimestamp,
      outputs: [JSON.stringify(aggregatedOutputs || {})].slice(0, 1),
      trace: { errors: tasks.filter((t) => t.status === 'failed').map((t) => t.error || t.taskId) },
    });

    const checkedCriteria = [];
    const gaps = [];
    const recommendedActions = [];

    const hasObjective = String(objective || '').trim().length > 0;
    const failedTasks = tasks.filter((t) => t.status === 'failed');
    const cancelledTasks = tasks.filter((t) => t.status === 'cancelled');
    const skippedTasks = tasks.filter((t) => t.status === 'skipped');
    const completedTasks = tasks.filter((t) => t.status === 'completed');

    checkedCriteria.push({
      criterion: 'objective_defined',
      passed: hasObjective,
      evidence: hasObjective ? `Objective: "${String(objective).slice(0, 80)}"` : 'Empty objective',
    });

    const noCriticalSecurity = !report.findings.some(
      (f) =>
        (f.category === 'security_boundary' || f.category === 'secret_leak' || f.category === 'injection_or_hook') &&
        (f.severity === 'critical' || f.severity === 'high')
    );
    checkedCriteria.push({
      criterion: 'security_and_redaction',
      passed: noCriticalSecurity,
      evidence: noCriticalSecurity
        ? 'No blocking security, injection, or secret-leak findings.'
        : 'Blocking security or redaction findings detected.',
    });
    if (!noCriticalSecurity) {
      gaps.push('Blocking security or secret-redaction finding detected.');
      recommendedActions.push('Remediate security/redaction violation before finalizing.');
    }

    const tasksCompletedOk = failedTasks.length === 0 && cancelledTasks.length === 0 && completedTasks.length > 0;
    checkedCriteria.push({
      criterion: 'task_execution_completeness',
      passed: tasksCompletedOk,
      evidence: `completed=${completedTasks.length}, failed=${failedTasks.length}, skipped=${skippedTasks.length}, cancelled=${cancelledTasks.length}`,
    });
    if (failedTasks.length > 0) {
      gaps.push(`${failedTasks.length} task(s) failed: ${failedTasks.map((t) => t.taskId).join(', ')}`);
      recommendedActions.push('Retry or revise failed branch before marking objective met.');
    }

    const hasSummaryOutput = Boolean(
      aggregatedOutputs?.summary ||
        (Array.isArray(aggregatedOutputs?.outputs) && aggregatedOutputs.outputs.length > 0) ||
        completedTasks.some((t) => t.result !== null && t.result !== undefined)
    );
    checkedCriteria.push({
      criterion: 'non_empty_output',
      passed: hasSummaryOutput,
      evidence: hasSummaryOutput ? 'Aggregated output payload present.' : 'No aggregated output produced.',
    });
    if (!hasSummaryOutput) {
      gaps.push('Aggregated result lacks usable output content.');
      recommendedActions.push('Run synthesis/revision to produce grounded output.');
    }

    // Verify mounted workspace mutations when present
    let workspaceOk = true;
    if (Array.isArray(workspaceChanges) && workspaceChanges.length > 0) {
      const applied = workspaceChanges.filter((c) => c.status === 'applied');
      const wsIssues = [];
      for (const ch of applied) {
        if ((ch.operation === 'write' || ch.operation === 'edit') && workspaceManager) {
          const mount = workspaceManager.getMount(ch.workspaceId);
          if (mount && mount.adapter === 'node-fs') {
            const abs = path.resolve(mount.rootPath, String(ch.relativePath || '').split('/').join(path.sep));
            if (!fs.existsSync(abs)) {
              wsIssues.push(`Expected file "${ch.relativePath}" does not exist on disk.`);
              continue;
            }
            const content = fs.readFileSync(abs, 'utf8');
            if (!content.trim()) {
              wsIssues.push(`File "${ch.relativePath}" is empty after ${ch.operation}.`);
            }
            if (/\/\/\s*TODO\b/i.test(content)) {
              wsIssues.push(`File "${ch.relativePath}" contains leftover "// TODO" placeholder.`);
            }
            if (ch.relativePath.endsWith('.json')) {
              try {
                JSON.parse(content);
              } catch (err) {
                wsIssues.push(`Invalid JSON in "${ch.relativePath}": ${err.message}`);
              }
            } else if (ch.relativePath.endsWith('.js') || ch.relativePath.endsWith('.cjs') || ch.relativePath.endsWith('.mjs')) {
              // Skip ESM import/export syntax check in vm.Script if module syntax detected
              if (!/\b(?:import|export)\s/.test(content)) {
                try {
                  new vm.Script(content, { filename: ch.relativePath });
                } catch (err) {
                  wsIssues.push(`Syntax error in "${ch.relativePath}": ${err.message}`);
                }
              }
            }
          }
        }
      }
      workspaceOk = wsIssues.length === 0;
      checkedCriteria.push({
        criterion: 'workspace_mutations_verified',
        passed: workspaceOk,
        evidence: workspaceOk
          ? `Verified ${applied.length} applied workspace change(s) on disk.`
          : wsIssues.join(' | '),
      });
      if (!workspaceOk) {
        for (const issue of wsIssues) gaps.push(issue);
        recommendedActions.push('Fix workspace file quality/syntax issues before completing run.');
      }
    }

    let verdict = 'PASS';
    let objectiveMet = true;

    if (!noCriticalSecurity || cancelledTasks.length > 0) {
      verdict = 'FAIL';
      objectiveMet = false;
    } else if (failedTasks.length > 0 || !hasSummaryOutput || !report.passed || !workspaceOk) {
      verdict = revisionCount < maxAuditRevisions ? 'NEEDS_REVISION' : 'FAIL';
      objectiveMet = false;
    }

    const auditVerdict = AuditVerdictSchema.parse({
      verdict,
      objectiveMet,
      checkedCriteria,
      gaps,
      recommendedActions,
      auditorAgentId,
      timestamp: new Date().toISOString(),
    });

    logAuditEvent(
      {
        eventType: 'audit_verdict',
        target: aggregatedOutputs?.runId || 'hierarchical-run',
        verdict: auditVerdict.verdict,
        objectiveMet: auditVerdict.objectiveMet,
        gaps: auditVerdict.gaps,
      },
      this.auditLogPath
    );

    return auditVerdict;
  }

  #checkSecurityBoundaries(input, findings) {
    // Check role/tool calls in trace
    const toolCalls = Array.isArray(input.toolCalls) ? input.toolCalls : [];
    for (const call of toolCalls) {
      if (call?.role && call?.toolName && !isToolAllowed(call.role, call.toolName)) {
        findings.push({
          severity: 'high',
          category: 'security_boundary',
          message: `Role "${call.role}" attempted disallowed tool "${call.toolName}".`,
          location: call.location || 'trace.toolCalls',
        });
      }
    }

    // Check recent audit log for denied access or epistemic violations
    if (this.auditLogPath && fs.existsSync(path.resolve(this.auditLogPath))) {
      const entries = readAuditLog(this.auditLogPath);
      const sinceTs = input.sinceTimestamp ? Date.parse(input.sinceTimestamp) : 0;
      for (const entry of entries) {
        if (sinceTs && Date.parse(entry.timestamp || '') < sinceTs) continue;
        if (entry.eventType === 'tool_access_denied') {
          findings.push({
            severity: 'high',
            category: 'security_boundary',
            message: `Denied tool access logged for role "${entry.role}" on "${entry.toolName}".`,
            location: this.auditLogPath,
          });
        }
      }
    }

    // Scan untrusted text & check secret leakage
    const textSamples = [
      ...(Array.isArray(input.outputs) ? input.outputs : []),
      ...(Array.isArray(input.claims)
        ? input.claims.map((c) => (typeof c === 'string' ? c : c?.claim || ''))
        : []),
      typeof input.trace === 'string' ? input.trace : JSON.stringify(input.trace || ''),
    ].filter(Boolean);

    for (const sample of textSamples) {
      const scan = scanUntrustedInput(sample);
      if (!scan.safe) {
        for (const f of scan.findings) {
          findings.push({
            severity: f.severity === 'critical' ? 'critical' : 'high',
            category: 'injection_or_hook',
            message: `Detected ${f.type}: ${f.match}`,
            location: 'execution_trace',
          });
        }
      }
      if (redactSecrets(sample) !== sample) {
        findings.push({
          severity: 'critical',
          category: 'secret_leak',
          message: 'Unredacted secret or credential pattern detected in execution output.',
          location: 'execution_trace',
        });
      }
    }
  }

  #checkProvenance(input, findings) {
    const report = input.researchReport;
    const reportFindings = Array.isArray(report?.findings) ? report.findings : [];
    const allowedUrls = new Set(
      reportFindings.filter((f) => isValidHttpUrl(f.sourceUrl)).map((f) => f.sourceUrl)
    );

    // Validate ResearchReport findings themselves
    for (let i = 0; i < reportFindings.length; i++) {
      const rf = reportFindings[i];
      if (!isValidHttpUrl(rf.sourceUrl)) {
        findings.push({
          severity: 'high',
          category: 'provenance',
          message: `Research finding #${i + 1} lacks a valid HTTP(S) sourceUrl.`,
          location: `researchReport.findings[${i}]`,
        });
      }
    }

    // Surface fallback warnings as info
    if (Array.isArray(report?.fallbackWarnings)) {
      for (const warning of report.fallbackWarnings) {
        findings.push({
          severity: 'info',
          category: 'provider_fallback',
          message: warning,
          location: 'researchReport.fallbackWarnings',
        });
      }
    }

    // Verify all output claims against ResearchReport URL provenance
    const claims = Array.isArray(input.claims) ? input.claims : [];
    for (let i = 0; i < claims.length; i++) {
      const item = claims[i];
      const sourceUrl = typeof item === 'object' ? item?.sourceUrl : null;
      const claimText = typeof item === 'string' ? item : item?.claim || '';

      if (!sourceUrl || !isValidHttpUrl(sourceUrl)) {
        findings.push({
          severity: 'high',
          category: 'provenance',
          message: `Unsupported claim without valid sourceUrl: "${claimText.slice(0, 80)}"`,
          location: `claims[${i}]`,
        });
        continue;
      }

      if (report && !allowedUrls.has(sourceUrl)) {
        findings.push({
          severity: 'high',
          category: 'provenance',
          message: `Claim cites URL "${sourceUrl}" not present in verified ResearchReport findings.`,
          location: `claims[${i}]`,
        });
      }
    }
  }

  #checkPonytailDiscipline(input, policy, findings) {
    const files = Array.isArray(input.files) ? input.files : [];
    const shortcuts = extractPonytailShortcuts(files);

    if (policy.mode === 'off') {
      findings.push({
        severity: 'low',
        category: 'ponytail',
        message: 'Ponytail discipline is disabled (mode=off).',
      });
      return shortcuts;
    }

    if (input.trace?.errors && Array.isArray(input.trace.errors) && input.trace.errors.length > 0) {
      findings.push({
        severity: 'medium',
        category: 'execution_reliability',
        message: `Execution trace recorded ${input.trace.errors.length} error(s).`,
        location: 'trace.errors',
      });
    }

    if (Array.isArray(input.plan?.subtasks)) {
      const failed = input.plan.subtasks.filter((s) => s.status === 'failed');
      if (failed.length > 0) {
        findings.push({
          severity: 'medium',
          category: 'task_completion',
          message: `${failed.length} subtask(s) ended in failed status.`,
          location: 'plan.subtasks',
        });
      }
    }

    return shortcuts;
  }
}

export function createAuditorAgent(options = {}) {
  return new AuditorAgent(options);
}
