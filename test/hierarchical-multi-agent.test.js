import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { HarnessOrchestrator } from '../src/orchestrator.js';
import { AgentSpawner } from '../src/agent-spawner.js';
import { AgentMessageBus } from '../src/message-bus.js';
import { DagScheduler, validateAndWaveDag } from '../src/dag-scheduler.js';
import { assertAgentToolAllowed, readAuditLog } from '../src/security.js';
import { createUiServer } from '../src/ui-server.js';
import { createSecretsVault } from '../src/secrets-vault.js';
import { createMarketplaceManager } from '../src/marketplace-manager.js';
import { createMarketplaceOrchestrator } from '../src/marketplace-orchestrator.js';
import { ModelManager } from '../src/model-manager.js';
import { PluginStore } from '../src/plugin-store.js';

function makeTmp(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function delay(ms, signal = null) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    if (signal) {
      if (signal.aborted) {
        clearTimeout(t);
        reject(signal.reason || new Error('Aborted'));
        return;
      }
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(t);
          reject(signal.reason || new Error('Aborted'));
        },
        { once: true }
      );
    }
  });
}

function makeTestOrchestrator(tmp, extra = {}) {
  const vaultPath = path.join(tmp, 'vault');
  const auditLogPath = path.join(tmp, 'logs', 'audit.jsonl');
  return new HarnessOrchestrator({
    vaultPath,
    auditLogPath,
    candidatesRoot: path.join(tmp, 'candidates'),
    approvalPolicy: 'deny',
    ...extra,
  });
}

test('Scenario 1: Single-agent execution takes Tier 1 fast-path without supervisors', async () => {
  const tmp = makeTmp('hier-s1-');
  try {
    const orch = makeTestOrchestrator(tmp);
    const snap = await orch.executeHierarchical('hi', {
      requireAudit: false,
      taskExecutor: async (task) => ({ summary: `fast:${task.taskId}` }),
    });
    assert.equal(snap.tier, 'tier_1_simple');
    assert.equal(snap.status, 'completed');
    assert.equal(snap.agents.some((a) => a.role === 'supervisor'), false);
    assert.equal(snap.tasks.length, 1);
    assert.equal(snap.waves.length, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Scenario 2: Multi-agent execution (Tier 2) coordinates multiple workers and aggregates', async () => {
  const tmp = makeTmp('hier-s2-');
  try {
    const orch = makeTestOrchestrator(tmp);
    const snap = await orch.executeHierarchical(
      'Research AI benchmarks and query Obsidian vault notes',
      {
        tier: 'tier_2_moderate',
        taskExecutor: async (task, { contextPacket }) => ({
          summary: `${task.assignedRole} done (${Object.keys(contextPacket.dependencyOutputs).length} deps)`,
        }),
      }
    );
    assert.equal(snap.tier, 'tier_2_moderate');
    assert.equal(snap.status, 'completed');
    assert.equal(snap.agents.some((a) => a.role === 'researcher'), true);
    assert.equal(snap.agents.some((a) => a.role === 'memory'), true);
    assert.equal(snap.agents.some((a) => a.role === 'auditor'), true);
    assert.equal(snap.auditVerdict.verdict, 'PASS');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Scenario 3: Three-level hierarchical delegation (L1 Master -> L2 Supervisor -> L3 Workers)', async () => {
  const tmp = makeTmp('hier-s3-');
  try {
    const orch = makeTestOrchestrator(tmp);
    const snap = await orch.executeHierarchical(
      'Research papers, scrape https://example.com with browser, save to Obsidian, verify security and evolve workflow',
      {
        tier: 'tier_3_complex',
        taskExecutor: async (task, { agent }) => ({
          summary: `L${agent.level}:${agent.role}:${task.taskId}`,
        }),
      }
    );
    const l1 = snap.agents.filter((a) => a.level === 1);
    const l2 = snap.agents.filter((a) => a.level === 2 && a.role === 'supervisor');
    const l3 = snap.agents.filter((a) => a.level === 3);

    assert.equal(l1.length, 1);
    assert.ok(l2.length >= 1);
    assert.ok(l3.length >= 3);
    assert.ok(l2.every((s) => s.parentAgentId === l1[0].agentId));
    assert.ok(l3.some((w) => l2.some((s) => s.agentId === w.parentAgentId)));
    assert.equal(snap.hierarchyTree[0].children.some((c) => c.role === 'supervisor'), true);
    assert.equal(snap.auditVerdict.verdict, 'PASS');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Scenario 4: Genuine parallel independent subtasks (wall-clock < 300ms for 3 x 150ms)', async () => {
  const tmp = makeTmp('hier-s4-');
  try {
    const orch = makeTestOrchestrator(tmp);
    const t0 = Date.now();
    const snap = await orch.executeHierarchical('Run 3 parallel workers', {
      tier: 'tier_2_moderate',
      maxConcurrency: 3,
      requireAudit: false,
      persistMemory: false,
      tasks: [
        { taskId: 'p1', title: 'P1', assignedRole: 'researcher', dependsOn: [] },
        { taskId: 'p2', title: 'P2', assignedRole: 'browser', dependsOn: [] },
        { taskId: 'p3', title: 'P3', assignedRole: 'memory', dependsOn: [] },
      ],
      taskExecutor: async (task, { signal }) => {
        await delay(150, signal);
        return { summary: task.taskId };
      },
    });
    const elapsed = Date.now() - t0;
    const intervals = snap.tasks.map((t) => [Date.parse(t.startedAt), Date.parse(t.completedAt)]);
    const earliestStart = Math.min(...intervals.map((i) => i[0]));
    const latestEnd = Math.max(...intervals.map((i) => i[1]));
    const taskWallMs = latestEnd - earliestStart;
    console.log(`[Scenario 4] 3x150ms parallel taskWallMs=${taskWallMs}ms, totalElapsed=${elapsed}ms, peakConcurrency=${snap.peakConcurrency}`);
    assert.ok(taskWallMs < 300, `Expected parallel task wall-clock < 300ms, got ${taskWallMs}ms`);
    assert.ok(elapsed < 350, `Expected total elapsed < 350ms, got ${elapsed}ms`);
    assert.equal(snap.peakConcurrency, 3);

    // Confirm overlapping [startedAt, completedAt] intervals
    const latestStart = Math.max(...intervals.map((i) => i[0]));
    const earliestEnd = Math.min(...intervals.map((i) => i[1]));
    assert.ok(latestStart < earliestEnd, 'Expected all 3 parallel tasks to overlap in time');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Scenario 5: Sequential dependent subtasks enforce ordering and output passing', async () => {
  const tmp = makeTmp('hier-s5-');
  try {
    const orch = makeTestOrchestrator(tmp);
    const snap = await orch.executeHierarchical('Sequential chain', {
      tier: 'tier_2_moderate',
      maxConcurrency: 4,
      tasks: [
        { taskId: 'A', title: 'Step A', assignedRole: 'researcher', dependsOn: [] },
        { taskId: 'B', title: 'Step B', assignedRole: 'memory', dependsOn: ['A'] },
        { taskId: 'C', title: 'Step C', assignedRole: 'planner', dependsOn: ['B'] },
      ],
      taskExecutor: async (task, { contextPacket }) => {
        await delay(25);
        if (task.taskId === 'A') return { value: 10, summary: 'val=10' };
        if (task.taskId === 'B') {
          const prev = contextPacket.dependencyOutputs.A.value;
          return { value: prev + 5, summary: `val=${prev + 5}` };
        }
        const prev = contextPacket.dependencyOutputs.B.value;
        return { value: prev * 2, summary: `val=${prev * 2}` };
      },
    });
    const byId = Object.fromEntries(snap.tasks.map((t) => [t.taskId, t]));
    assert.ok(Date.parse(byId.A.completedAt) <= Date.parse(byId.B.startedAt));
    assert.ok(Date.parse(byId.B.completedAt) <= Date.parse(byId.C.startedAt));
    assert.equal(byId.C.result.value, 30);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Scenario 6: Multiple execution waves run parallel within wave and ordered across waves', async () => {
  const tmp = makeTmp('hier-s6-');
  try {
    const orch = makeTestOrchestrator(tmp);
    const snap = await orch.executeHierarchical('Multi-wave DAG', {
      tier: 'tier_2_moderate',
      maxConcurrency: 4,
      waveMode: 'strict-wave',
      tasks: [
        { taskId: 'A', title: 'A', assignedRole: 'researcher', dependsOn: [] },
        { taskId: 'B', title: 'B', assignedRole: 'browser', dependsOn: [] },
        { taskId: 'C', title: 'C', assignedRole: 'memory', dependsOn: ['A', 'B'] },
        { taskId: 'D', title: 'D', assignedRole: 'evolution', dependsOn: ['A'] },
        { taskId: 'E', title: 'E', assignedRole: 'planner', dependsOn: ['C', 'D'] },
      ],
      taskExecutor: async (task) => {
        await delay(40);
        return { summary: `wave${task.wave}:${task.taskId}` };
      },
    });
    const byId = Object.fromEntries(snap.tasks.map((t) => [t.taskId, t]));
    assert.equal(byId.A.wave, 0);
    assert.equal(byId.B.wave, 0);
    assert.equal(byId.C.wave, 1);
    assert.equal(byId.D.wave, 1);
    assert.equal(byId.E.wave, 2);
    assert.ok(Math.max(Date.parse(byId.A.completedAt), Date.parse(byId.B.completedAt)) <= Date.parse(byId.C.startedAt));
    assert.ok(Math.max(Date.parse(byId.C.completedAt), Date.parse(byId.D.completedAt)) <= Date.parse(byId.E.startedAt));
    assert.equal(snap.waves.length, 3);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Scenario 7: Agent communication validates canonical fields and blocks unauthorized peer messaging', () => {
  const tmp = makeTmp('hier-s7-');
  const auditLogPath = path.join(tmp, 'audit.jsonl');
  try {
    const spawner = new AgentSpawner({ runId: 'r7', auditLogPath });
    const bus = new AgentMessageBus({
      runId: 'r7',
      spawner,
      config: { allowDirectPeerMessaging: false, maxMessagesPerRun: 10 },
      auditLogPath,
    });
    const master = spawner.spawn({ role: 'orchestrator', objective: 'root' });
    const w1 = spawner.spawn({ role: 'researcher', parentAgentId: master.agentId, objective: 'res' });
    const w2 = spawner.spawn({ role: 'browser', parentAgentId: master.agentId, objective: 'br' });

    const okMsg = bus.send({
      fromAgentId: master.agentId,
      toAgentId: w1.agentId,
      taskId: 't1',
      type: 'task_assign',
      payload: { note: 'go' },
    });
    assert.equal(okMsg.status, 'delivered');
    assert.ok(okMsg.messageId && okMsg.timestamp);
    assert.equal(okMsg.fromAgentId, master.agentId);
    assert.equal(okMsg.toAgentId, w1.agentId);

    const peerMsg = bus.send({
      fromAgentId: w1.agentId,
      toAgentId: w2.agentId,
      taskId: 't1',
      type: 'info_request',
      payload: { secret: 'should-redact' },
    });
    assert.equal(peerMsg.status, 'rejected');
    assert.equal(peerMsg.payload.secret, '[REDACTED]');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Scenario 8: Dynamic agent spawning enforces maxDepth, maxTotalAgents, and recursive loop prevention', () => {
  const tmp = makeTmp('hier-s8-');
  const auditLogPath = path.join(tmp, 'audit.jsonl');
  try {
    const spawner = new AgentSpawner({
      runId: 'r8',
      hierarchyConfig: { maxDepth: 3, maxTotalAgents: 4, maxChildrenPerAgent: 2 },
      auditLogPath,
    });
    const l1 = spawner.spawn({ role: 'orchestrator', objective: 'root' });
    const l2 = spawner.spawn({ role: 'supervisor', parentAgentId: l1.agentId, objective: 'work' });

    // Recursive loop prevention
    assert.throws(
      () => spawner.spawn({ role: 'supervisor', parentAgentId: l2.agentId, objective: 'work' }),
      (err) => err.code === 'RECURSIVE_SPAWN_LOOP'
    );

    const l3 = spawner.spawn({ role: 'researcher', parentAgentId: l2.agentId, objective: 'leaf1' });
    // maxDepth check (level 4 > 3)
    assert.throws(
      () => spawner.spawn({ role: 'memory', parentAgentId: l3.agentId, objective: 'too deep' }),
      (err) => err.code === 'MAX_DEPTH_EXCEEDED'
    );

    // maxTotalAgents check (already 3 spawned -> 4th ok -> 5th rejected)
    spawner.spawn({ role: 'browser', parentAgentId: l2.agentId, objective: 'leaf2' });
    assert.throws(
      () => spawner.spawn({ role: 'memory', parentAgentId: l1.agentId, objective: 'over cap' }),
      (err) => err.code === 'MAX_AGENTS_EXCEEDED'
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Scenario 9: Partial failure skips only downstream dependents while retrying transient errors', async () => {
  const tmp = makeTmp('hier-s9-');
  try {
    const orch = makeTestOrchestrator(tmp);
    let flakyCalls = 0;
    const snap = await orch.executeHierarchical('Failure isolation', {
      tier: 'tier_2_moderate',
      maxConcurrency: 3,
      tasks: [
        { taskId: 'failRoot', title: 'Fails', assignedRole: 'researcher', dependsOn: [], maxRetries: 0 },
        { taskId: 'blockedChild', title: 'Blocked', assignedRole: 'planner', dependsOn: ['failRoot'] },
        { taskId: 'flakyOk', title: 'Recovers on retry', assignedRole: 'browser', dependsOn: [], maxRetries: 1 },
      ],
      taskExecutor: async (task) => {
        if (task.taskId === 'failRoot') throw new Error('upstream boom');
        if (task.taskId === 'flakyOk') {
          flakyCalls += 1;
          if (flakyCalls === 1) throw new Error('transient');
          return { summary: 'recovered' };
        }
        return { summary: 'should not run' };
      },
    });
    const byId = Object.fromEntries(snap.tasks.map((t) => [t.taskId, t]));
    assert.equal(byId.failRoot.status, 'failed');
    assert.equal(byId.blockedChild.status, 'skipped');
    assert.equal(byId.flakyOk.status, 'completed');
    assert.equal(flakyCalls, 2);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Scenario 10: Circular dependency detection catches 2-node and 3-node cycles statically', () => {
  assert.throws(
    () =>
      validateAndWaveDag([
        { taskId: 'A', dependsOn: ['B'] },
        { taskId: 'B', dependsOn: ['A'] },
      ]),
    (err) => err.code === 'DAG_CYCLE' && /A -> B -> A/.test(err.cyclePath)
  );
  assert.throws(
    () =>
      validateAndWaveDag([
        { taskId: 'A', dependsOn: ['C'] },
        { taskId: 'B', dependsOn: ['A'] },
        { taskId: 'C', dependsOn: ['B'] },
      ]),
    (err) => err.code === 'DAG_CYCLE' && err.cyclePath.includes('->')
  );
  assert.throws(
    () => validateAndWaveDag([{ taskId: 'A', dependsOn: ['missing'] }]),
    (err) => err.code === 'MISSING_DEPENDENCY'
  );
});

test('Scenario 11: Concurrency limit enforces maxConcurrency=2 on 4 x 150ms tasks', async () => {
  const scheduler = new DagScheduler({ maxConcurrency: 2, defaultMaxRetries: 0 });
  const t0 = Date.now();
  const res = await scheduler.execute({
    runId: 'r11',
    tasks: [
      { taskId: 'c1', title: '1', assignedRole: 'researcher', dependsOn: [] },
      { taskId: 'c2', title: '2', assignedRole: 'researcher', dependsOn: [] },
      { taskId: 'c3', title: '3', assignedRole: 'researcher', dependsOn: [] },
      { taskId: 'c4', title: '4', assignedRole: 'researcher', dependsOn: [] },
    ],
    executor: async (t, { signal }) => {
      await delay(150, signal);
      return t.taskId;
    },
  });
  const elapsed = Date.now() - t0;
  console.log(`[Scenario 11] 4x150ms maxConcurrency=2 elapsed=${elapsed}ms, peakConcurrency=${res.peakConcurrency}`);
  assert.equal(res.peakConcurrency, 2);
  assert.ok(elapsed >= 270 && elapsed < 520, `Expected 270ms <= elapsed < 520ms, got ${elapsed}ms`);
});

test('Scenario 12: Permission enforcement, capability attenuation, and secret redaction', () => {
  const tmp = makeTmp('hier-s12-');
  const auditLogPath = path.join(tmp, 'audit.jsonl');
  const prevSecret = process.env.TEST_SUPER_SECRET_TOKEN;
  process.env.TEST_SUPER_SECRET_TOKEN = 'tok_super_secret_env_value_999';
  try {
    const spawner = new AgentSpawner({ runId: 'r12', auditLogPath });
    const bus = new AgentMessageBus({ runId: 'r12', spawner, auditLogPath });
    const sup = spawner.spawn({ role: 'supervisor', objective: 'sup' });
    const worker = spawner.spawn({
      role: 'readonly',
      parentAgentId: sup.agentId,
      allowedTools: ['read_file', 'playwright_action'], // attempts escalation
      objective: 'read',
    });
    assert.equal(worker.allowedTools.includes('playwright_action'), false);
    assert.throws(
      () => assertAgentToolAllowed(worker, 'playwright_action', auditLogPath),
      (err) => err.code === 'TOOL_ACCESS_DENIED'
    );

    const msg = bus.send({
      fromAgentId: worker.agentId,
      toAgentId: sup.agentId,
      type: 'finding',
      payload: {
        apiKey: 'sk-live-secret-abcdef123456',
        text: `leaked ${process.env.TEST_SUPER_SECRET_TOKEN}`,
      },
    });
    assert.equal(msg.payload.apiKey, '[REDACTED]');
    assert.equal(msg.payload.text.includes('tok_super_secret_env_value_999'), false);
    const logs = JSON.stringify(readAuditLog(auditLogPath));
    assert.equal(logs.includes('tok_super_secret_env_value_999'), false);
    assert.equal(logs.includes('sk-live-secret-abcdef123456'), false);
  } finally {
    if (prevSecret === undefined) delete process.env.TEST_SUPER_SECRET_TOKEN;
    else process.env.TEST_SUPER_SECRET_TOKEN = prevSecret;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Scenario 13: Timeout aborts slow task and cancelRun cancels active multi-wave run cleanly', async () => {
  const tmp = makeTmp('hier-s13-');
  try {
    const orch = makeTestOrchestrator(tmp);
    const timeoutSnap = await orch.executeHierarchical('Timeout test', {
      tier: 'tier_2_moderate',
      requireAudit: false,
      tasks: [
        { taskId: 'slow', title: 'Slow', assignedRole: 'researcher', dependsOn: [], timeoutMs: 60, maxRetries: 0 },
      ],
      taskExecutor: async (_t, { signal }) => {
        await delay(500, signal);
        return { summary: 'never' };
      },
    });
    assert.equal(timeoutSnap.tasks[0].status, 'failed');
    assert.match(timeoutSnap.tasks[0].error, /timed out/i);

    const runPromise = orch.executeHierarchical('Cancel test', {
      runId: 'cancel-me-1',
      tier: 'tier_2_moderate',
      requireAudit: false,
      tasks: [
        { taskId: 'long1', title: 'Long 1', assignedRole: 'researcher', dependsOn: [], timeoutMs: 5000, maxRetries: 0 },
        { taskId: 'long2', title: 'Long 2', assignedRole: 'memory', dependsOn: ['long1'], timeoutMs: 5000, maxRetries: 0 },
      ],
      taskExecutor: async (_t, { signal }) => {
        await delay(2000, signal);
        return { summary: 'never' };
      },
    });

    await delay(40);
    const cancelRes = orch.cancelRun('cancel-me-1', 'Test abort');
    assert.equal(cancelRes.ok, true);
    const cancelledSnap = await runPromise;
    assert.equal(cancelledSnap.status, 'cancelled');
    assert.equal(cancelledSnap.tasks.every((t) => t.status === 'cancelled'), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Scenario 14: Dashboard SSE live stream emits snapshot + incremental events with zero secret leaks', async () => {
  const tmp = makeTmp('hier-s14-');
  const auditLogPath = path.join(tmp, 'logs', 'audit.jsonl');
  const orch = makeTestOrchestrator(tmp, { auditLogPath });
  const ui = createUiServer({
    port: 0,
    orchestrator: orch,
    secretsVault: createSecretsVault({
      vaultPath: path.join(tmp, 'secrets.enc.json'),
      masterKeyPath: path.join(tmp, '.master.key'),
      auditLogPath,
    }),
    marketplaceManager: createMarketplaceManager({
      installedPath: path.join(tmp, 'installed.json'),
      skillsDir: path.join(tmp, 'skills'),
      auditLogPath,
    }),
    marketplaceOrchestrator: createMarketplaceOrchestrator({ auditLogPath }),
    modelManager: new ModelManager({
      configPath: path.join(tmp, 'models.json'),
      usageLogPath: path.join(tmp, 'usage.jsonl'),
      auditLogPath,
    }),
    pluginStore: new PluginStore({
      configPath: path.join(tmp, 'plugins.json'),
      installedDir: path.join(tmp, 'skills'),
      auditLogPath,
    }),
    auditLogPath,
  });

  const { host, port } = await ui.start();
  const baseUrl = `http://${host}:${port}`;

  try {
    const startRes = await fetch(`${baseUrl}/api/runs/hierarchical`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        objective: 'Research papers, scrape https://example.com, persist to Obsidian vault',
        tier: 'tier_3_complex',
        async: true,
      }),
    });
    assert.equal(startRes.status, 202);
    const { runId, streamUrl } = await startRes.json();

    const sseRes = await fetch(`${baseUrl}${streamUrl}`);
    assert.equal(sseRes.status, 200);
    assert.match(sseRes.headers.get('content-type') || '', /text\/event-stream/);
    const bodyText = await sseRes.text();
    assert.match(bodyText, /event: snapshot/);
    assert.match(bodyText, /runId/);
    assert.equal(bodyText.includes('sk-live-'), false);

    const getRes = await fetch(`${baseUrl}/api/runs/${encodeURIComponent(runId)}`);
    assert.equal(getRes.status, 200);
    const finalSnap = await getRes.json();
    assert.equal(finalSnap.runId, runId);
    assert.ok(['completed', 'failed'].includes(finalSnap.status));
  } finally {
    await ui.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Scenario 15: NEEDS_REVISION triggers bounded revision loop and PASS persists verified memory', async () => {
  const tmp = makeTmp('hier-s15-');
  try {
    const orch = makeTestOrchestrator(tmp);
    let evalCalls = 0;
    const snap = await orch.executeHierarchical('Audit revision test', {
      tier: 'tier_2_moderate',
      tasks: [{ taskId: 'work1', title: 'Work', assignedRole: 'researcher', dependsOn: [] }],
      taskExecutor: async (task) => ({ summary: `done:${task.taskId}` }),
      customAuditEvaluator: ({ revisionCount }) => {
        evalCalls += 1;
        if (revisionCount === 0) {
          return {
            verdict: 'NEEDS_REVISION',
            objectiveMet: false,
            checkedCriteria: [{ criterion: 'depth', passed: false, evidence: 'shallow' }],
            gaps: ['Missing supporting citation'],
            recommendedActions: ['Run revision pass'],
          };
        }
        return {
          verdict: 'PASS',
          objectiveMet: true,
          checkedCriteria: [{ criterion: 'depth', passed: true, evidence: 'citation added' }],
          gaps: [],
          recommendedActions: [],
        };
      },
    });
    assert.equal(evalCalls, 2);
    assert.equal(snap.revisionCount, 1);
    assert.equal(snap.auditVerdict.verdict, 'PASS');
    assert.equal(snap.tasks.some((t) => t.taskId === 'revision-1' && t.status === 'completed'), true);

    const vaultFile = path.join(tmp, 'vault', '01-Tasks', `hier-${snap.runId}.md`);
    assert.equal(fs.existsSync(vaultFile), true);
    const noteText = fs.readFileSync(vaultFile, 'utf8');
    assert.match(noteText, /status: verified/);
    assert.match(noteText, /PASS/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
