import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import {
  ObsidianMemory,
  VAULT_FOLDERS,
  createMemoryReader,
  extractWikilinks,
  formatCallout,
  formatWikilink,
  parseFrontmatter,
} from '../src/obsidian-memory.js';
import {
  EvolutionEngine,
  captureBaselineTrace,
  computeMetricDeltas,
  scoreCandidate,
} from '../src/evolution-engine.js';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function initTempGitRepo(dir) {
  execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: dir, stdio: 'ignore' });
}

test('ObsidianMemory initializes vault folders and .base views on filesystem', async () => {
  const tmp = makeTempDir('harness-vault-');
  const vaultDir = path.join(tmp, 'vault');
  const auditPath = path.join(tmp, 'audit.jsonl');

  try {
    const memory = new ObsidianMemory({ vaultPath: vaultDir, auditLogPath: auditPath });
    memory.initVault();

    for (const folder of VAULT_FOLDERS) {
      assert.equal(fs.existsSync(path.join(vaultDir, folder)), true);
    }
    assert.equal(fs.existsSync(path.join(vaultDir, '01-Tasks', 'Tasks.base')), true);
    assert.equal(fs.existsSync(path.join(vaultDir, '05-Evolution', 'Evolution.base')), true);
    assert.equal(fs.existsSync(path.join(vaultDir, '06-Lessons', 'Lessons.base')), true);

    const written = await memory.writeNote('01-Tasks/task-1.md', {
      title: 'Task One',
      tags: ['harness', 'phase-1'],
      body: `Linked to ${formatWikilink('02-Strategies/strat-1', 'Strategy 1')}\n\n${formatCallout('info', 'Details here', 'Context')}`,
    });

    assert.equal(written.backend, 'filesystem');
    assert.equal(written.frontmatter.status, 'unverified');
    assert.deepEqual(written.wikilinks, [{ target: '02-Strategies/strat-1', alias: 'Strategy 1' }]);

    const readBack = await memory.readNote('01-Tasks/task-1.md');
    assert.equal(readBack.frontmatter.title, 'Task One');
    assert.deepEqual(readBack.frontmatter.tags, ['harness', 'phase-1']);
    assert.match(readBack.body, /> \[!info\] Context/);

    const reader = createMemoryReader(memory);
    const hits = await reader.query('Strategy');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].path, '01-Tasks/task-1.md');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('ObsidianMemory uses REST when available and falls back to filesystem on REST failure', async () => {
  const tmp = makeTempDir('harness-rest-');
  const vaultDir = path.join(tmp, 'vault');
  const auditPath = path.join(tmp, 'audit.jsonl');

  try {
    const restCalls = [];
    const okFetch = async (url, init) => {
      restCalls.push({ url, method: init.method });
      if (init.method === 'GET' && url.endsWith('/vault/02-Strategies/s1.md')) {
        return {
          ok: true,
          status: 200,
          text: async () => '---\ntitle: S1\nstatus: unverified\n---\n\nFrom REST [[01-Tasks/t1]]\n',
        };
      }
      return { ok: true, status: 200, text: async () => 'ok' };
    };

    const restMemory = new ObsidianMemory({
      vaultPath: vaultDir,
      restUrl: 'http://127.0.0.1:27123',
      restApiKey: 'test-rest-key',
      fetchImpl: okFetch,
      auditLogPath: auditPath,
    });

    assert.equal(await restMemory.isRestAvailable(), true);
    const writeRes = await restMemory.writeNote('02-Strategies/s1.md', { body: 'Local copy' });
    assert.equal(writeRes.backend, 'rest+filesystem');

    const readRest = await restMemory.readNote('02-Strategies/s1.md');
    assert.equal(readRest.backend, 'rest');
    assert.match(readRest.body, /From REST/);
    assert.equal(restCalls.length >= 2, true);

    const failingMemory = new ObsidianMemory({
      vaultPath: vaultDir,
      restUrl: 'http://127.0.0.1:27123',
      restApiKey: 'test-rest-key',
      fetchImpl: async () => {
        throw new Error('ECONNREFUSED');
      },
      auditLogPath: auditPath,
    });

    assert.equal(await failingMemory.isRestAvailable(), false);
    const readFallback = await failingMemory.readNote('02-Strategies/s1.md');
    assert.equal(readFallback.backend, 'filesystem');
    assert.match(readFallback.body, /Local copy/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('ObsidianMemory enforces epistemic hygiene and redacts secrets', async () => {
  const tmp = makeTempDir('harness-epistemic-');
  const vaultDir = path.join(tmp, 'vault');
  const auditPath = path.join(tmp, 'audit.jsonl');

  try {
    const memory = new ObsidianMemory({ vaultPath: vaultDir, auditLogPath: auditPath });

    await assert.rejects(
      () =>
        memory.writeNote('06-Lessons/bad.md', {
          frontmatter: { status: 'verified' },
          body: 'Unverified claim',
        }),
      /Epistemic hygiene violation/
    );

    await memory.writeNote('06-Lessons/l1.md', {
      body: 'Use token ghp_123456789012345678901234567890 for auth.',
    });

    const beforePromote = await memory.readNote('06-Lessons/l1.md');
    assert.equal(beforePromote.frontmatter.status, 'unverified');
    assert.equal(beforePromote.body.includes('ghp_123456789012345678901234567890'), false);
    assert.match(beforePromote.body, /\[REDACTED\]/);

    await assert.rejects(() => memory.promoteNote('06-Lessons/l1.md', {}), /Epistemic hygiene violation/);

    const promoted = await memory.promoteNote('06-Lessons/l1.md', {
      verification: { testPassed: true, auditScore: 0.92 },
    });
    assert.equal(promoted.frontmatter.status, 'verified');

    await memory.writeNote('06-Lessons/l2.md', { body: 'Flaky heuristic' });
    const rejected = await memory.rejectNote('06-Lessons/l2.md', 'Failed regression check');
    assert.equal(rejected.frontmatter.status, 'rejected');

    const { frontmatter } = parseFrontmatter(fs.readFileSync(path.join(vaultDir, '06-Lessons', 'l2.md'), 'utf8'));
    assert.equal(frontmatter.status, 'rejected');
    assert.deepEqual(extractWikilinks('See [[Note A]] and ![[Embed]] and [[Note B|B]].'), [
      { target: 'Note A', alias: null },
      { target: 'Note B', alias: 'B' },
    ]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('EvolutionEngine isolates candidates, runs node --test, compares metrics, gates promotion, and supports git rollback', async () => {
  const tmp = makeTempDir('harness-evo-');
  const repoDir = path.join(tmp, 'repo');
  const vaultDir = path.join(tmp, 'vault');
  const auditPath = path.join(tmp, 'audit.jsonl');
  fs.mkdirSync(repoDir, { recursive: true });

  try {
    initTempGitRepo(repoDir);
    fs.writeFileSync(
      path.join(repoDir, 'package.json'),
      JSON.stringify({ name: 'evo-sample', type: 'module' }, null, 2),
      'utf8'
    );
    fs.mkdirSync(path.join(repoDir, 'src'), { recursive: true });
    fs.mkdirSync(path.join(repoDir, 'test'), { recursive: true });

    fs.writeFileSync(
      path.join(repoDir, 'src', 'math.js'),
      'export function add(a, b) {\n  return a - b;\n}\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(repoDir, 'test', 'math.test.js'),
      "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { add } from '../src/math.js';\ntest('add', () => { assert.equal(add(2, 3), 5); });\n",
      'utf8'
    );

    execFileSync('git', ['add', '.'], { cwd: repoDir, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'initial buggy commit'], { cwd: repoDir, stdio: 'ignore' });

    const baseline = captureBaselineTrace({
      run_id: 'base-1',
      latencyMs: 500,
      stepCount: 4,
      toolErrors: 2,
      auditScore: 0.7,
      completionScore: 0.5,
    });

    const engine = new EvolutionEngine({
      targetRoot: repoDir,
      vaultPath: vaultDir,
      auditLogPath: auditPath,
    });

    const candidate = engine.proposeCandidate({
      candidateId: 'cand-fix-add',
      baselineMetrics: baseline,
      contextFiles: ['package.json', 'test/math.test.js'],
      mutations: [
        {
          path: 'src/math.js',
          content: 'export function add(a, b) {\n  return a + b;\n}\n',
        },
      ],
    });

    assert.equal(candidate.status, 'proposed');
    assert.equal(fs.existsSync(path.join(repoDir, 'runs', 'candidates', 'cand-fix-add', 'src', 'math.js')), true);
    // Production file must remain untouched before human approval
    assert.match(fs.readFileSync(path.join(repoDir, 'src', 'math.js'), 'utf8'), /return a - b/);

    const probed = await engine.probeCandidate(candidate, {
      testArgs: ['--test', 'test/math.test.js'],
      evaluateFn: async () => ({
        latencyMs: 120,
        stepCount: 2,
        toolErrors: 0,
        auditScore: 0.95,
        completionScore: 1,
      }),
    });

    assert.equal(probed.status, 'evaluated');
    assert.equal(probed.testPassed, true);
    assert.equal(probed.deltas.completionScoreDelta, 0.5);
    assert.equal(probed.deltas.toolErrorsDelta, -2);
    assert.ok(probed.deltas.compositeScoreDelta > 0);

    const gate = scoreCandidate(probed, { minCompositeDelta: 0.1, minAuditScore: 0.8 });
    assert.equal(gate.passedGate, true);

    const review = engine.presentForApproval(probed);
    assert.equal(review.requiresHumanApproval, true);
    assert.match(review.diffs['src/math.js'], /-  return a - b;/);
    assert.match(review.diffs['src/math.js'], /\+  return a \+ b;/);

    // Declined approval must not mutate production
    const declined = await engine.promoteCandidate(probed, {
      approved: false,
      reason: 'Need another check',
    });
    assert.equal(declined.status, 'rejected');
    assert.match(fs.readFileSync(path.join(repoDir, 'src', 'math.js'), 'utf8'), /return a - b/);

    // Explicit human approval promotes and commits
    const promoted = await engine.promoteCandidate(probed, {
      approved: true,
      approvedBy: 'vgiri',
      commit: true,
      reason: 'Fixes addition bug and passes tests',
    });
    assert.equal(promoted.status, 'approved');
    assert.equal(promoted.approvedBy, 'vgiri');
    assert.match(fs.readFileSync(path.join(repoDir, 'src', 'math.js'), 'utf8'), /return a \+ b/);

    const memory = new ObsidianMemory({ vaultPath: vaultDir, auditLogPath: auditPath });
    const evoNote = await memory.readNote('05-Evolution/cand-fix-add.md');
    const lessonNote = await memory.readNote('06-Lessons/lesson-cand-fix-add.md');
    assert.equal(evoNote.frontmatter.status, 'verified');
    assert.equal(lessonNote.frontmatter.status, 'verified');

    // One-command git rollback restores original buggy file
    const rollbackRes = await engine.rollbackCandidate(promoted, { reason: 'Testing rollback' });
    assert.equal(rollbackRes.method, 'git_revert');
    assert.equal(rollbackRes.candidate.status, 'rolled_back');
    assert.match(fs.readFileSync(path.join(repoDir, 'src', 'math.js'), 'utf8'), /return a - b/);

    // Standalone delta check
    const deltas = computeMetricDeltas(baseline, probed.candidateMetrics);
    assert.equal(deltas.auditScoreDelta, 0.25);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
