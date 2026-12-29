import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createDefaultManifest, loadManifest } from './harness-manifest.js';
import { createSkillRegistry } from './skill-registry.js';
import { ObsidianMemory, createMemoryReader, formatCallout, formatWikilink } from './obsidian-memory.js';
import { TaskPlanner } from './planner.js';
import { GitHubDiscovery } from './github-discovery.js';
import { ApprovalGate } from './approval-gate.js';
import { BrowserAgent, DEFAULT_CDP_URL } from './browser-agent.js';
import { ResearchEngine } from './research-engine.js';
import { AuditorAgent } from './auditor-agent.js';
import { EvolutionEngine, captureBaselineTrace } from './evolution-engine.js';
import { redactSecrets } from './security.js';

export const DEMO_OBJECTIVE =
  'Research international remote AI internships and prepare a shortlist of suitable opportunities.';

export async function runDemo(options = {}) {
  const startedAt = Date.now();
  const runId = options.runId || `demo-e2e-${startedAt}`;
  const log = options.log || ((msg) => process.stdout.write(`${msg}\n`));
  const auditLogPath = options.auditLogPath || 'logs/audit.jsonl';
  const vaultPath = options.vaultPath || process.env.OBSIDIAN_VAULT_PATH || './vault';

  const manifest = fs.existsSync(path.resolve('harness.config.json'))
    ? loadManifest('harness.config.json')
    : createDefaultManifest();
  const registry = options.registry || createSkillRegistry();
  const memory =
    options.memory ||
    new ObsidianMemory({
      vaultPath,
      auditLogPath,
    });
  const memoryReader = createMemoryReader(memory);

  // Step 1: DAG + Obsidian lookup
  log('\n[1/9] Task Planning (DAG) & Obsidian Memory Pre-Fetch...');
  const planner = new TaskPlanner({
    registry,
    memoryReader,
    defaultPonytailMode: manifest.ponytailMode,
  });
  const memoryPreFetch = await memory.queryMemory(DEMO_OBJECTIVE, { status: 'verified' });
  const plan = await planner.plan({
    taskId: runId,
    objective: DEMO_OBJECTIVE,
    successCriteria: [
      'Every shortlisted opportunity has a real HTTP(S) source URL',
      'Missing API keys or CDP endpoints are reported honestly without fabrication',
      'AuditReport passes security and Ponytail discipline checks',
    ],
  });
  log(`  Task ID: ${plan.taskId} | Subtasks: ${plan.subtasks.length} | Memory hits: ${memoryPreFetch.length}`);

  // Step 2: Capability gap analysis
  log('\n[2/9] Capability Gap Analysis...');
  log(
    `  installed=${plan.capabilities.installed.length}, missing=${plan.capabilities.missing.length}, recommended=${plan.capabilities.recommended.length}, optional=${plan.capabilities.optional.length}`
  );

  // Step 3: Live GitHub discovery & security scan
  log('\n[3/9] Live GitHub Discovery & Security Scan...');
  const githubDiscovery =
    options.githubDiscovery ||
    new GitHubDiscovery({
      fetchImpl: options.fetchImpl,
      cachePath: options.githubCachePath,
    });
  let discovery = { recommendations: [], fromCache: false, rateLimited: false, error: null };
  try {
    discovery = await githubDiscovery.discover('ai internship jobs mcp', DEMO_OBJECTIVE, { limit: 3 });
    log(
      `  Found ${discovery.recommendations.length} GitHub repo(s) (fromCache=${discovery.fromCache}, rateLimited=${discovery.rateLimited})`
    );
  } catch (err) {
    discovery.error = redactSecrets(err?.message || String(err));
    log(`  GitHub discovery unavailable: ${discovery.error}`);
  }

  // Step 4: Approval gate
  log('\n[4/9] Human Approval Gate...');
  const approvalGate =
    options.approvalGate ||
    new ApprovalGate({
      policy: options.approvalPolicy || 'deny',
      onPrompt: options.onApprovalPrompt,
      logPath: auditLogPath,
    });
  const approvals = [];
  for (const rec of discovery.recommendations) {
    if (rec.recommendedAction === 'install' || rec.recommendedAction === 'review') {
      const decision = await approvalGate.requestApproval({
        action: 'enable_third_party_skill',
        target: rec.name,
        reason: `Score=${rec.scores.overall}, securityRisk=${rec.scores.securityRisk}`,
        risk: rec.scores.securityRisk >= 0.5 ? 'high' : 'medium',
      });
      approvals.push(decision);
      log(`  Gate [${rec.name}]: approved=${decision.approved} (${decision.reason})`);
    }
  }
  if (approvals.length === 0) {
    log('  No third-party installations requested.');
  }

  // Step 5: Real web/GitHub/Playwright research with zero fabrication
  log('\n[5/9] Real Multi-Provider Research (Firecrawl -> GitHub -> Playwright/CDP)...');
  const browserAgent =
    options.browserAgent ||
    new BrowserAgent({
      cdpUrl: process.env.CHROME_CDP_URL || DEFAULT_CDP_URL,
      allowManagedFallback: false,
      auditLogPath,
    });

  let cdpStatus = 'not_checked';
  try {
    const conn = await browserAgent.connect();
    cdpStatus = `connected (${conn.mode})`;
  } catch (err) {
    cdpStatus = `unavailable (${err?.code || 'CDP_ERROR'}: ${DEFAULT_CDP_URL} not running)`;
  }
  log(`  Browser CDP status: ${cdpStatus}`);

  const researchEngine =
    options.researchEngine ||
    new ResearchEngine({
      auditLogPath,
      fetch: options.fetchImpl,
      browserAgent: cdpStatus.startsWith('connected') ? browserAgent : null,
      providers: options.researchProviders,
    });

  const researchReport = await researchEngine.research('remote AI internship machine learning', {
    limit: 5,
  });
  for (const warn of researchReport.fallbackWarnings) {
    log(`  [Honest Fallback] ${warn}`);
  }
  const shortlist = researchReport.findings.map((f) => ({
    title: f.claim,
    url: f.sourceUrl,
    provider: f.provider,
    confidence: f.confidence,
    verified: f.verified,
  }));
  log(`  Providers used: ${researchReport.providersUsed.join(', ') || 'none'} | Shortlist count: ${shortlist.length}`);

  // Step 6: Auditor review
  log('\n[6/9] Auditor Review (Ponytail + Provenance + Security)...');
  const auditor = new AuditorAgent({
    auditLogPath,
    ponytailMode: manifest.ponytailMode,
  });
  const auditReport = auditor.audit({
    target: runId,
    ponytailMode: manifest.ponytailMode,
    plan,
    researchReport,
    claims: shortlist.map((s) => ({ claim: s.title, sourceUrl: s.url })),
    files: ['src/orchestrator.js', 'src/auditor-agent.js'],
    trace: { runId, stepCount: plan.subtasks.length, cdpStatus },
    outputs: [researchReport.summary],
  });
  log(`  Audit passed=${auditReport.passed} | score=${auditReport.score} | findings=${auditReport.findings.length}`);

  // Step 7: Improvement proposal
  log('\n[7/9] Evolution Engine: Propose Isolated Improvement Candidate...');
  const baselineMetrics = captureBaselineTrace({
    runId,
    latencyMs: Math.max(1, Date.now() - startedAt),
    stepCount: plan.subtasks.length,
    toolErrors: discovery.error ? 1 : 0,
    auditScore: auditReport.score,
    completionScore: auditReport.passed ? 1 : 0.5,
  });

  const evolutionEngine =
    options.evolutionEngine ||
    new EvolutionEngine({
      targetRoot: process.cwd(),
      candidatesRoot: options.candidatesRoot,
      auditLogPath,
      memory,
    });

  const candidateId = `${runId}-cand`;
  const currentConfig = fs.readFileSync(path.resolve('harness.config.json'), 'utf8');
  const parsedConfig = JSON.parse(currentConfig);
  parsedConfig.components.toolGuidance.description =
    'Tool selection guidance: prefer GitHub & Playwright CDP when FIRECRAWL_API_KEY is unset';

  const candidate = evolutionEngine.proposeCandidate({
    candidateId,
    parentRunId: runId,
    baselineMetrics,
    contextFiles: [
      'package.json',
      'src/schemas.js',
      'src/security.js',
      'src/ponytail.js',
      'src/harness-manifest.js',
      'test/core.test.js',
    ],
    mutations: [
      {
        path: 'harness.config.json',
        content: `${JSON.stringify(parsedConfig, null, 2)}\n`,
      },
    ],
  });
  log(`  Proposed candidate ${candidate.candidateId} at ${candidate.worktreePath}`);

  // Step 8: Verification isolated candidate vs baseline
  log('\n[8/9] Isolated Candidate Verification vs Baseline...');
  const evaluated = await evolutionEngine.probeCandidate(candidate, {
    testArgs: ['--test', 'test/core.test.js'],
  });
  const presentation = evolutionEngine.presentForApproval(evaluated);
  log(
    `  Test passed=${evaluated.testPassed} | compositeDelta=${evaluated.deltas.compositeScoreDelta} | gatePassed=${presentation.gate.passedGate} | requiresHumanApproval=${presentation.requiresHumanApproval}`
  );

  // Step 9: Obsidian vault persistence
  log('\n[9/9] Obsidian Vault Persistence (Epistemic Hygiene)...');
  const taskNotePath = `01-Tasks/${runId}.md`;
  const lessonNotePath = `06-Lessons/lesson-${runId}.md`;
  const hasProof = auditReport.passed && shortlist.length > 0;
  const proof = hasProof
    ? {
        verification: {
          testPassed: evaluated.testPassed,
          auditPassed: auditReport.passed,
          auditScore: auditReport.score,
        },
      }
    : undefined;
  const noteStatus = hasProof ? 'verified' : 'unverified';

  const taskNote = await memory.writeNote(taskNotePath, {
    title: `E2E Demo ${runId}`,
    frontmatter: {
      status: noteStatus,
      risk: 'low',
      tags: ['demo', 'e2e', 'research'],
    },
    body: [
      `# ${DEMO_OBJECTIVE}`,
      '',
      formatCallout(
        auditReport.passed ? 'success' : 'warning',
        `Audit: ${auditReport.passed ? 'PASS' : 'FAIL'} (${auditReport.score}) | CDP: ${cdpStatus}`,
        'Run Status'
      ),
      '',
      `- Related Lesson: ${formatWikilink(lessonNotePath)}`,
      '',
      '## Shortlist',
      ...(shortlist.length > 0
        ? shortlist.map((s, i) => `${i + 1}. [${s.provider}] ${s.title} — ${s.url}`)
        : ['No sourced opportunities found (network/API unavailable).']),
    ].join('\n'),
    proof,
  });

  const lessonNote = await memory.writeNote(lessonNotePath, {
    title: `Lesson ${runId}`,
    frontmatter: {
      status: noteStatus,
      source: runId,
      tags: ['lesson', 'demo'],
    },
    body: [
      `# Lesson from ${runId}`,
      '',
      `Task: ${formatWikilink(taskNotePath)}`,
      '',
      formatCallout(
        'note',
        `Providers: ${researchReport.providersUsed.join(', ') || 'none'}. Findings: ${shortlist.length}. Candidate ${candidateId} testPassed=${evaluated.testPassed}.`,
        'Summary'
      ),
    ].join('\n'),
    proof,
  });

  log(`  Persisted: ${taskNote.path} (status=${noteStatus}) & ${lessonNote.path}`);

  return {
    runId,
    plan,
    discovery,
    approvals,
    cdpStatus,
    researchReport,
    shortlist,
    auditReport,
    evolution: { candidate: evaluated, presentation },
    persistedNotes: { taskNote, lessonNote },
  };
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  await runDemo();
}
