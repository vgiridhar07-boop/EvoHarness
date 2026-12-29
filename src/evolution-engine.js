import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  EvolutionCandidateSchema,
  ExecutionMetricsSchema,
} from './schemas.js';
import { assertToolAllowed, logAuditEvent, redactSecrets } from './security.js';
import { ObsidianMemory, formatCallout, formatWikilink } from './obsidian-memory.js';

function safeResolveWithin(rootDir, relPath) {
  const cleaned = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..')) {
    throw new Error(`Unsafe relative path: "${relPath}"`);
  }
  const root = path.resolve(rootDir);
  const resolved = path.resolve(root, cleaned);
  if (!resolved.startsWith(root + path.sep) && resolved !== root) {
    throw new Error(`Path escapes root "${root}": "${relPath}"`);
  }
  return { rel: cleaned, full: resolved };
}

function runGit(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function hasGitHead(cwd) {
  try {
    runGit(cwd, ['rev-parse', '--verify', 'HEAD']);
    return true;
  } catch {
    return false;
  }
}

function createSimpleDiff(filePath, beforeText, afterText) {
  const beforeLines = String(beforeText ?? '').split(/\r?\n/);
  const afterLines = String(afterText ?? '').split(/\r?\n/);
  const lines = [`--- a/${filePath}`, `+++ b/${filePath}`];
  const maxLen = Math.max(beforeLines.length, afterLines.length);
  for (let i = 0; i < maxLen; i++) {
    const a = beforeLines[i];
    const b = afterLines[i];
    if (a === b) {
      lines.push(` ${a ?? ''}`);
    } else {
      if (a !== undefined) lines.push(`-${a}`);
      if (b !== undefined) lines.push(`+${b}`);
    }
  }
  return lines.join('\n');
}

export function captureBaselineTrace(trace = {}) {
  return ExecutionMetricsSchema.parse({
    runId: trace.runId || trace.run_id || `run-${Date.now()}`,
    latencyMs: trace.latencyMs ?? trace.latency ?? 0,
    stepCount: trace.stepCount ?? trace.step_count ?? 0,
    toolErrors: trace.toolErrors ?? trace.tool_errors ?? 0,
    auditScore: trace.auditScore ?? trace.audit_score ?? 1,
    completionScore: trace.completionScore ?? trace.completion_score ?? 1,
  });
}

export function computeCompositeScore(metrics) {
  const m = ExecutionMetricsSchema.parse(metrics);
  const latencyPenalty = Math.min(0.25, m.latencyMs / 60000);
  const errorPenalty = Math.min(0.3, m.toolErrors * 0.05);
  const raw = m.completionScore * 0.55 + m.auditScore * 0.45 - latencyPenalty - errorPenalty;
  return Number(Math.max(0, Math.min(1, raw)).toFixed(4));
}

export function computeMetricDeltas(baselineMetrics, candidateMetrics) {
  const base = ExecutionMetricsSchema.parse(baselineMetrics);
  const cand = ExecutionMetricsSchema.parse(candidateMetrics);
  const baseComposite = computeCompositeScore(base);
  const candComposite = computeCompositeScore(cand);

  return {
    latencyMsDelta: Number((cand.latencyMs - base.latencyMs).toFixed(2)),
    stepCountDelta: cand.stepCount - base.stepCount,
    toolErrorsDelta: cand.toolErrors - base.toolErrors,
    auditScoreDelta: Number((cand.auditScore - base.auditScore).toFixed(4)),
    completionScoreDelta: Number((cand.completionScore - base.completionScore).toFixed(4)),
    compositeScoreDelta: Number((candComposite - baseComposite).toFixed(4)),
  };
}

export function scoreCandidate(candidate, rubric = {}) {
  const minCompositeDelta = rubric.minCompositeDelta ?? 0;
  const minAuditScore = rubric.minAuditScore ?? 0.7;
  const requireTests = rubric.requireTests !== false;

  const reasons = [];
  if (requireTests && !candidate.testPassed) {
    reasons.push('Candidate failed test suite');
  }
  const candMetrics = candidate.candidateMetrics;
  if (!candMetrics) {
    reasons.push('Missing candidate execution metrics');
  } else {
    if (candMetrics.auditScore < minAuditScore) {
      reasons.push(`Audit score ${candMetrics.auditScore} below minimum ${minAuditScore}`);
    }
    const delta = candidate.deltas?.compositeScoreDelta ?? 0;
    if (delta < minCompositeDelta) {
      reasons.push(`Composite score delta ${delta} below minimum ${minCompositeDelta}`);
    }
  }

  return {
    passedGate: reasons.length === 0,
    reasons,
    compositeScore: candMetrics ? computeCompositeScore(candMetrics) : 0,
    deltas: candidate.deltas || {},
  };
}

export class EvolutionEngine {
  constructor(options = {}) {
    this.targetRoot = path.resolve(options.targetRoot || process.cwd());
    this.candidatesRoot = path.resolve(
      options.candidatesRoot || path.join(this.targetRoot, 'runs', 'candidates')
    );
    this.auditLogPath = options.auditLogPath || 'logs/audit.jsonl';
    this.memory = options.memory || new ObsidianMemory({
      vaultPath: options.vaultPath,
      auditLogPath: this.auditLogPath,
    });
    this._artifacts = new Map();
  }

  proposeCandidate(options = {}) {
    assertToolAllowed('evolution', 'worktree_create', this.auditLogPath);

    const candidateId = options.candidateId || `cand-${Date.now()}`;
    const baselineMetrics = captureBaselineTrace(options.baselineMetrics || {});
    const mutations = Array.isArray(options.mutations)
      ? options.mutations
      : Object.entries(options.mutations || {}).map(([p, content]) => ({ path: p, content }));

    if (mutations.length === 0) {
      throw new Error('At least one mutation is required to propose a candidate');
    }

    const worktreePath = path.join(this.candidatesRoot, candidateId);
    fs.rmSync(worktreePath, { recursive: true, force: true });
    fs.mkdirSync(worktreePath, { recursive: true });

    let usedWorktree = false;
    if (options.useWorktree && hasGitHead(this.targetRoot)) {
      try {
        runGit(this.targetRoot, ['worktree', 'add', '--detach', worktreePath, 'HEAD']);
        usedWorktree = true;
      } catch {
        usedWorktree = false;
      }
    }

    if (!usedWorktree) {
      const copyFiles = new Set([
        ...(options.contextFiles || []),
        ...mutations.map((m) => m.path),
      ]);
      for (const relFile of copyFiles) {
        const src = safeResolveWithin(this.targetRoot, relFile);
        const dst = safeResolveWithin(worktreePath, relFile);
        if (fs.existsSync(src.full)) {
          fs.mkdirSync(path.dirname(dst.full), { recursive: true });
          fs.copyFileSync(src.full, dst.full);
        }
      }
    }

    const changedFiles = [];
    for (const mut of mutations) {
      const dst = safeResolveWithin(worktreePath, mut.path);
      fs.mkdirSync(path.dirname(dst.full), { recursive: true });
      fs.writeFileSync(dst.full, String(mut.content), 'utf8');
      changedFiles.push(dst.rel);
    }

    const candidate = EvolutionCandidateSchema.parse({
      candidateId,
      parentRunId: options.parentRunId || baselineMetrics.runId,
      worktreePath,
      changedFiles,
      baselineMetrics,
      status: 'proposed',
      approvedBy: null,
    });

    this._artifacts.set(candidateId, {
      description: options.description || '',
      testOutput: '',
      diffs: {},
      backups: {},
    });

    logAuditEvent(
      {
        eventType: 'evolution_candidate_proposed',
        candidateId,
        worktreePath,
        changedFiles,
      },
      this.auditLogPath
    );

    return candidate;
  }

  async probeCandidate(candidate, options = {}) {
    assertToolAllowed('evolution', 'test_runner', this.auditLogPath);
    assertToolAllowed('evolution', 'evaluator', this.auditLogPath);

    const parsed = EvolutionCandidateSchema.parse(candidate);
    const startedAt = Date.now();
    let testPassed = false;
    let testOutput = '';

    if (typeof options.testRunner === 'function') {
      const res = await options.testRunner(parsed);
      testPassed = Boolean(res?.passed);
      testOutput = String(res?.output || '');
    } else {
      const testArgs = options.testArgs || ['--test'];
      const proc = spawnSync(process.execPath, testArgs, {
        cwd: parsed.worktreePath,
        encoding: 'utf8',
      });
      testPassed = proc.status === 0;
      testOutput = `${proc.stdout || ''}\n${proc.stderr || ''}`.trim();
    }

    const elapsedMs = Math.max(1, Date.now() - startedAt);
    let evalMetrics = {};
    if (typeof options.evaluateFn === 'function') {
      evalMetrics = (await options.evaluateFn(parsed, { testPassed, testOutput, elapsedMs })) || {};
    }

    const candidateMetrics = captureBaselineTrace({
      runId: `${parsed.candidateId}-probe`,
      latencyMs: evalMetrics.latencyMs ?? elapsedMs,
      stepCount: evalMetrics.stepCount ?? parsed.baselineMetrics.stepCount,
      toolErrors: evalMetrics.toolErrors ?? (testPassed ? 0 : 1),
      auditScore: evalMetrics.auditScore ?? (testPassed ? 0.95 : 0.4),
      completionScore: evalMetrics.completionScore ?? (testPassed ? 1 : 0.2),
    });

    const deltas = computeMetricDeltas(parsed.baselineMetrics, candidateMetrics);

    const updated = EvolutionCandidateSchema.parse({
      ...parsed,
      candidateMetrics,
      deltas,
      testPassed,
      status: 'evaluated',
    });

    const artifact = this._artifacts.get(parsed.candidateId) || { diffs: {}, backups: {} };
    artifact.testOutput = redactSecrets(testOutput);
    this._artifacts.set(parsed.candidateId, artifact);

    logAuditEvent(
      {
        eventType: 'evolution_candidate_evaluated',
        candidateId: parsed.candidateId,
        testPassed,
        deltas,
      },
      this.auditLogPath
    );

    return updated;
  }

  presentForApproval(candidate, options = {}) {
    assertToolAllowed('evolution', 'git_diff', this.auditLogPath);

    const parsed = EvolutionCandidateSchema.parse(candidate);
    const diffs = {};

    for (const relFile of parsed.changedFiles) {
      const prod = safeResolveWithin(this.targetRoot, relFile);
      const cand = safeResolveWithin(parsed.worktreePath, relFile);
      const before = fs.existsSync(prod.full) ? fs.readFileSync(prod.full, 'utf8') : '';
      const after = fs.existsSync(cand.full) ? fs.readFileSync(cand.full, 'utf8') : '';
      diffs[relFile] = createSimpleDiff(relFile, before, after);
    }

    const artifact = this._artifacts.get(parsed.candidateId) || { testOutput: '', backups: {} };
    artifact.diffs = diffs;
    this._artifacts.set(parsed.candidateId, artifact);

    const gate = scoreCandidate(parsed, options.rubric);

    return {
      candidateId: parsed.candidateId,
      status: parsed.status,
      testPassed: parsed.testPassed,
      gate,
      baselineMetrics: parsed.baselineMetrics,
      candidateMetrics: parsed.candidateMetrics,
      deltas: parsed.deltas,
      changedFiles: parsed.changedFiles,
      diffs,
      testOutput: artifact.testOutput || '',
      requiresHumanApproval: true,
    };
  }

  async promoteCandidate(candidate, approval = {}) {
    const parsed = EvolutionCandidateSchema.parse(candidate);
    const approved = approval.approved === true;
    const approvedBy = typeof approval.approvedBy === 'string' ? approval.approvedBy.trim() : '';

    if (!approved || !approvedBy) {
      const rejected = EvolutionCandidateSchema.parse({
        ...parsed,
        status: 'rejected',
        approvedBy: null,
      });
      await this._persistOutcome(rejected, {
        summary: approval.reason || 'Human promotion approval declined or missing approver',
        verified: false,
      });
      logAuditEvent(
        {
          eventType: 'evolution_promotion_rejected',
          candidateId: parsed.candidateId,
          reason: approval.reason || 'Not approved by human',
        },
        this.auditLogPath
      );
      return rejected;
    }

    if (!parsed.testPassed) {
      throw new Error(
        `Score-gated promotion blocked: candidate "${parsed.candidateId}" has not passed tests`
      );
    }

    const artifact = this._artifacts.get(parsed.candidateId) || { diffs: {}, backups: {} };
    let prePromotionRef = null;
    if (hasGitHead(this.targetRoot)) {
      prePromotionRef = runGit(this.targetRoot, ['rev-parse', 'HEAD']);
    }

    for (const relFile of parsed.changedFiles) {
      const prod = safeResolveWithin(this.targetRoot, relFile);
      const cand = safeResolveWithin(parsed.worktreePath, relFile);
      artifact.backups[relFile] = fs.existsSync(prod.full)
        ? fs.readFileSync(prod.full, 'utf8')
        : null;
      fs.mkdirSync(path.dirname(prod.full), { recursive: true });
      fs.copyFileSync(cand.full, prod.full);
    }

    let commitHash = null;
    if (approval.commit && hasGitHead(this.targetRoot)) {
      runGit(this.targetRoot, ['add', '--', ...parsed.changedFiles]);
      runGit(this.targetRoot, [
        'commit',
        '-m',
        `evolution(${parsed.candidateId}): approved by ${approvedBy}`,
      ]);
      commitHash = runGit(this.targetRoot, ['rev-parse', 'HEAD']);
    }

    artifact.prePromotionRef = prePromotionRef;
    artifact.commitHash = commitHash;
    this._artifacts.set(parsed.candidateId, artifact);

    const promoted = EvolutionCandidateSchema.parse({
      ...parsed,
      status: 'approved',
      approvedBy,
    });

    await this._persistOutcome(promoted, {
      summary: approval.reason || `Promoted by ${approvedBy}`,
      verified: true,
      approvedBy,
      commitHash,
    });

    logAuditEvent(
      {
        eventType: 'evolution_candidate_promoted',
        candidateId: parsed.candidateId,
        approvedBy,
        commitHash,
      },
      this.auditLogPath
    );

    return promoted;
  }

  async rollbackCandidate(candidate, options = {}) {
    assertToolAllowed('evolution', 'git_rollback', this.auditLogPath);

    const parsed = EvolutionCandidateSchema.parse(candidate);
    const artifact = this._artifacts.get(parsed.candidateId) || { backups: {} };
    const commitHash = options.commitHash || artifact.commitHash;
    const prePromotionRef = options.prePromotionRef || artifact.prePromotionRef;

    let method = 'backup';
    if (commitHash && hasGitHead(this.targetRoot)) {
      runGit(this.targetRoot, ['revert', '--no-edit', commitHash]);
      method = 'git_revert';
    } else if (prePromotionRef && hasGitHead(this.targetRoot)) {
      runGit(this.targetRoot, ['checkout', prePromotionRef, '--', ...parsed.changedFiles]);
      method = 'git_checkout';
    } else {
      for (const relFile of parsed.changedFiles) {
        const prod = safeResolveWithin(this.targetRoot, relFile);
        const prev = artifact.backups?.[relFile];
        if (prev === null || prev === undefined) {
          fs.rmSync(prod.full, { force: true });
        } else {
          fs.writeFileSync(prod.full, prev, 'utf8');
        }
      }
    }

    const rolledBack = EvolutionCandidateSchema.parse({
      ...parsed,
      status: 'rolled_back',
    });

    await this._persistOutcome(rolledBack, {
      summary: options.reason || `Rolled back via ${method}`,
      verified: false,
    });

    logAuditEvent(
      {
        eventType: 'evolution_candidate_rolled_back',
        candidateId: parsed.candidateId,
        method,
        commitHash,
      },
      this.auditLogPath
    );

    return { candidate: rolledBack, method };
  }

  async _persistOutcome(candidate, meta = {}) {
    const isVerified = Boolean(meta.verified && candidate.status === 'approved');
    const noteStatus = candidate.status === 'rejected' ? 'rejected' : isVerified ? 'verified' : 'unverified';
    const scoreDelta = candidate.deltas?.compositeScoreDelta ?? 0;

    const evolutionPath = `05-Evolution/${candidate.candidateId}.md`;
    const lessonPath = `06-Lessons/lesson-${candidate.candidateId}.md`;

    const proof = isVerified
      ? {
          verification: {
            testPassed: candidate.testPassed,
            auditScore: candidate.candidateMetrics?.auditScore ?? 0.9,
          },
          humanApproval: {
            approved: true,
            approvedBy: meta.approvedBy || candidate.approvedBy || 'human',
          },
        }
      : undefined;

    const evoBody = [
      `# Evolution Candidate: ${candidate.candidateId}`,
      '',
      formatCallout(
        isVerified ? 'success' : candidate.status === 'rejected' ? 'failure' : 'warning',
        `Status: **${candidate.status}** | Composite delta: **${scoreDelta}**\n${meta.summary || ''}`,
        'Outcome'
      ),
      '',
      `- Parent Run: \`${candidate.parentRunId || 'n/a'}\``,
      `- Changed Files: ${candidate.changedFiles.map((f) => `\`${f}\``).join(', ')}`,
      `- Related Lesson: ${formatWikilink(lessonPath)}`,
      '',
      '## Metrics',
      `- Baseline completion: ${candidate.baselineMetrics.completionScore}`,
      `- Candidate completion: ${candidate.candidateMetrics?.completionScore ?? 'n/a'}`,
      `- Test passed: ${candidate.testPassed}`,
    ].join('\n');

    await this.memory.writeNote(evolutionPath, {
      title: `Evolution ${candidate.candidateId}`,
      frontmatter: {
        status: noteStatus,
        candidate_id: candidate.candidateId,
        score_delta: scoreDelta,
        approved_by: candidate.approvedBy || null,
        tags: ['evolution', candidate.status],
      },
      body: evoBody,
      proof,
    });

    const lessonBody = [
      `# Lesson from ${candidate.candidateId}`,
      '',
      `Source: ${formatWikilink(evolutionPath)}`,
      '',
      formatCallout('note', meta.summary || `Candidate ${candidate.candidateId} ended with status ${candidate.status}.`, 'Takeaway'),
    ].join('\n');

    await this.memory.writeNote(lessonPath, {
      title: `Lesson ${candidate.candidateId}`,
      frontmatter: {
        status: noteStatus,
        source: candidate.candidateId,
        tags: ['lesson', 'evolution'],
      },
      body: lessonBody,
      proof,
    });
  }
}
