import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  WorkspaceManager,
  WorkspaceSecurityGuard,
  WorkspaceFileLockManager,
  WorkspaceRpcBridge,
  BrowserFsaWorkspaceAdapter,
  NodeFsWorkspaceAdapter,
} from '../src/workspace/index.js';
import { createSkillRegistry } from '../src/skill-registry.js';
import { classifyIntent, INTENT_TYPES } from '../src/intent-gate.js';
import { evaluateSkillResolutionGate, RESOLUTION_TYPES } from '../src/skill-resolution-gate.js';
import { AuditorAgent } from '../src/auditor-agent.js';
import { createUiServer } from '../src/ui-server.js';

function makeTempDir(prefix = 'evo-ws-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function cleanupDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // ignore Windows transient handle
  }
}

function snapshotTree(rootDir) {
  const map = new Map();
  const walk = (dir) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      if (d.name === '.evoharness-trash' || d.name === '.evoharness') continue;
      const full = path.join(dir, d.name);
      const rel = path.relative(rootDir, full).replace(/\\/g, '/');
      if (d.isDirectory()) {
        map.set(`dir:${rel}`, 'dir');
        walk(full);
      } else {
        map.set(`file:${rel}`, fs.readFileSync(full, 'utf8'));
      }
    }
  };
  walk(rootDir);
  return map;
}

// ---------------------------------------------------------------------------
// 1. Path Security & Jail Escape Tests
// ---------------------------------------------------------------------------
test('WorkspaceSecurityGuard blocks traversal, drive escapes, null bytes, UNC, ADS, symlinks, .env, and .git/hooks', async () => {
  const root = makeTempDir('evo-ws-sec-');
  const outside = makeTempDir('evo-ws-out-');
  const stateDir = makeTempDir('evo-ws-state-');

  try {
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'TOP_SECRET', 'utf8');
    fs.writeFileSync(path.join(root, '.env'), 'API_KEY=supersecret', 'utf8');
    fs.writeFileSync(path.join(root, 'safe.txt'), 'hello world', 'utf8');
    fs.mkdirSync(path.join(root, '.git', 'hooks'), { recursive: true });
    fs.mkdirSync(path.join(root, 'node_modules', 'pkg'), { recursive: true });

    // Create symlink/junction pointing outside root if OS permits
    let symlinkCreated = false;
    const symPath = path.join(root, 'escape-link');
    try {
      fs.symlinkSync(outside, symPath, process.platform === 'win32' ? 'junction' : 'dir');
      symlinkCreated = true;
    } catch {
      symlinkCreated = false;
    }

    const mgr = new WorkspaceManager({ stateDir });
    const mount = await mgr.mountWorkspace({ rootPath: root, permissionMode: 'autonomous' });

    // OS root mount MUST fail
    assert.throws(() => WorkspaceSecurityGuard.validateMountRoot(process.platform === 'win32' ? 'C:\\' : '/'), /SYSTEM_ROOT_BLOCKED|Refusing/);

    // Traversal, absolute Windows drive, null byte, UNC, ADS, protocol
    const badPaths = [
      '../../etc/passwd',
      'sub/../../../etc/passwd',
      'C:\\Windows\\System32\\cmd.exe',
      'file\0.txt',
      '\\\\server\\share\\file.txt',
      'safe.txt:hiddenstream',
      'file:///etc/passwd',
      '/etc/passwd',
    ];
    for (const bp of badPaths) {
      await assert.rejects(() => WorkspaceSecurityGuard.resolveAndValidate(mount, bp, 'read'));
    }

    // Symlink pointing outside root MUST fail for both read and write
    if (symlinkCreated) {
      await assert.rejects(
        () => WorkspaceSecurityGuard.resolveAndValidate(mount, 'escape-link/secret.txt', 'read'),
        (err) => err.code === 'SYMLINK_ESCAPE' || err.code === 'PATH_ESCAPE'
      );
      await assert.rejects(
        () => WorkspaceSecurityGuard.resolveAndValidate(mount, 'escape-link/pwned.txt', 'write'),
        (err) => err.code === 'SYMLINK_ESCAPE' || err.code === 'PATH_ESCAPE'
      );
    }

    // .env blocked when allowEnvAccess=false
    await assert.rejects(
      () => WorkspaceSecurityGuard.resolveAndValidate(mount, '.env', 'read'),
      (err) => err.code === 'SENSITIVE_FILE_BLOCKED'
    );
    // Allowed when allowEnvAccess=true
    mgr.updateMount(mount.id, { allowEnvAccess: true });
    const updatedMount = mgr.getMount(mount.id);
    const envOk = await WorkspaceSecurityGuard.resolveAndValidate(updatedMount, '.env', 'read');
    assert.equal(envOk.relativePath, '.env');

    // .git/hooks and node_modules writes blocked
    await assert.rejects(
      () => WorkspaceSecurityGuard.resolveAndValidate(updatedMount, '.git/hooks/pre-commit', 'write'),
      (err) => err.code === 'PROTECTED_GIT_PATH'
    );
    await assert.rejects(
      () => WorkspaceSecurityGuard.resolveAndValidate(updatedMount, 'node_modules/pkg/index.js', 'write'),
      (err) => err.code === 'PROTECTED_PATH'
    );

    mgr.shutdown();
  } finally {
    cleanupDir(root);
    cleanupDir(outside);
    cleanupDir(stateDir);
  }
});

// ---------------------------------------------------------------------------
// 2. Surgical Edit, Optimistic Hash & Parallel Lock Tests
// ---------------------------------------------------------------------------
test('NodeFsWorkspaceAdapter surgical edit, ambiguous detection, stale hash, and parallel file lock serialization', async () => {
  const root = makeTempDir('evo-ws-edit-');
  const stateDir = makeTempDir('evo-ws-state-');

  try {
    const adapter = new NodeFsWorkspaceAdapter();
    const mgr = new WorkspaceManager({ stateDir });
    const mount = await mgr.mountWorkspace({ rootPath: root, permissionMode: 'autonomous' });

    const initial = ['const a = 1;', 'console.log("dup");', 'const b = 2;', 'console.log("dup");', ''].join('\n');
    await adapter.writeFile(mount, 'app.js', initial);
    const read1 = await adapter.readFile(mount, 'app.js');

    // Ambiguous multi-match without line hint MUST fail cleanly
    await assert.rejects(
      () => adapter.editFile(mount, 'app.js', [{ oldText: 'console.log("dup");', newText: 'console.log("one");' }]),
      (err) => err.code === 'EDIT_TEXT_AMBIGUOUS'
    );

    // Disambiguated with startLine/endLine MUST succeed
    const editOk = await adapter.editFile(
      mount,
      'app.js',
      [{ oldText: 'console.log("dup");', newText: 'console.log("first");', startLine: 1, endLine: 2 }],
      { expectedHash: read1.hash }
    );
    assert.ok(editOk.hash && editOk.hash !== read1.hash);

    // Stale expectedHash MUST fail with STALE_FILE_HASH
    await assert.rejects(
      () => adapter.editFile(mount, 'app.js', [{ oldText: 'const a = 1;', newText: 'const a = 9;' }], { expectedHash: read1.hash }),
      (err) => err.code === 'STALE_FILE_HASH'
    );

    // Missing oldText MUST fail with EDIT_TEXT_NOT_FOUND
    await assert.rejects(
      () => adapter.editFile(mount, 'app.js', [{ oldText: 'nonexistent()', newText: 'x()' }]),
      (err) => err.code === 'EDIT_TEXT_NOT_FOUND'
    );

    // Parallel worker lock serialization (zero lost updates)
    await adapter.writeFile(mount, 'counter.txt', '0\n');
    const lockMgr = new WorkspaceFileLockManager({ ttlMs: 5000, waitTimeoutMs: 5000 });
    const workerRun = async (id) => {
      await lockMgr.withLock(mount.id, 'counter.txt', { ownerAgentId: id, ownerRole: 'worker', runId: 'r1' }, async () => {
        const cur = await adapter.readFile(mount, 'counter.txt');
        const num = Number(cur.content.trim());
        await new Promise((r) => setTimeout(r, 25));
        await adapter.writeFile(mount, 'counter.txt', `${num + 1}\n`, { expectedHash: cur.hash });
      });
    };
    await Promise.all([workerRun('w1'), workerRun('w2'), workerRun('w3')]);
    const finalCounter = await adapter.readFile(mount, 'counter.txt');
    assert.equal(finalCounter.content.trim(), '3');

    mgr.shutdown();
  } finally {
    cleanupDir(root);
    cleanupDir(stateDir);
  }
});

// ---------------------------------------------------------------------------
// 3. Shadow Trash & Full Run Rollback Tests
// ---------------------------------------------------------------------------
test('WorkspaceChangeJournal supports shadow trash delete, revertChange, and full revertRun byte-for-byte', async () => {
  const root = makeTempDir('evo-ws-rb-');
  const stateDir = makeTempDir('evo-ws-state-');

  try {
    fs.writeFileSync(path.join(root, 'b.txt'), 'original-B\n', 'utf8');
    fs.writeFileSync(path.join(root, 'c.txt'), 'original-C\n', 'utf8');
    fs.writeFileSync(path.join(root, 'e.txt'), 'original-E\n', 'utf8');
    const baselineSnap = snapshotTree(root);

    const mgr = new WorkspaceManager({ stateDir });
    const mount = await mgr.mountWorkspace({ rootPath: root, permissionMode: 'autonomous' });
    const runId = 'run-rollback-1';

    // Create A
    await mgr.toolExecutor.execute('workspace_write_file', { workspaceId: mount.id, path: 'a.txt', content: 'new-A\n' }, { runId });
    // Edit B
    const bChange = await mgr.toolExecutor.execute('workspace_edit_file', {
      workspaceId: mount.id,
      path: 'b.txt',
      edits: [{ oldText: 'original-B', newText: 'modified-B' }],
    }, { runId });
    // Move C -> D
    await mgr.toolExecutor.execute('workspace_move', { workspaceId: mount.id, fromPath: 'c.txt', toPath: 'd.txt' }, { runId });
    // Delete E (shadow trash)
    const delE = await mgr.toolExecutor.execute('workspace_delete', { workspaceId: mount.id, path: 'e.txt' }, { runId });

    assert.equal(fs.existsSync(path.join(root, 'a.txt')), true);
    assert.equal(fs.readFileSync(path.join(root, 'b.txt'), 'utf8'), 'modified-B\n');
    assert.equal(fs.existsSync(path.join(root, 'c.txt')), false);
    assert.equal(fs.existsSync(path.join(root, 'd.txt')), true);
    assert.equal(fs.existsSync(path.join(root, 'e.txt')), false);
    assert.ok(delE.trashPath && fs.existsSync(delE.trashPath), 'deleted file should live in .evoharness-trash');

    // Revert single change B
    await mgr.journal.revertChange(bChange.changeId);
    assert.equal(fs.readFileSync(path.join(root, 'b.txt'), 'utf8'), 'original-B\n');

    // Revert entire run
    const report = await mgr.journal.revertRun(runId);
    assert.equal(report.ok, true);
    assert.equal(report.errors.length, 0);

    const restoredSnap = snapshotTree(root);
    assert.deepEqual(restoredSnap, baselineSnap, 'folder MUST match exact initial state byte-for-byte');

    mgr.shutdown();
  } finally {
    cleanupDir(root);
    cleanupDir(stateDir);
  }
});

// ---------------------------------------------------------------------------
// 4. Approval Gate & Autonomy Policy Engine Tests
// ---------------------------------------------------------------------------
test('WorkspaceApprovalGate enforces read-only, approve-edits suspend/approve/reject, approve-all, and safety floor', async () => {
  const root = makeTempDir('evo-ws-app-');
  const stateDir = makeTempDir('evo-ws-state-');

  try {
    fs.writeFileSync(path.join(root, 'doc.txt'), 'v1\n', 'utf8');
    const mgr = new WorkspaceManager({ stateDir });
    const mount = await mgr.mountWorkspace({ rootPath: root, permissionMode: 'read-only' });

    // Read-only blocks mutations
    await assert.rejects(
      () => mgr.toolExecutor.execute('workspace_write_file', { workspaceId: mount.id, path: 'blocked.txt', content: 'x' }, { runId: 'r-ro' }),
      (err) => err.code === 'WORKSPACE_READ_ONLY'
    );

    // Switch to approve-edits
    mgr.updateMount(mount.id, { permissionMode: 'approve-edits' });

    // Test Reject with feedback leaves disk untouched
    let pendingEvent = null;
    const onReq = (evt) => { pendingEvent = evt; };
    mgr.approvalGate.once('approval_required', onReq);
    const rejPromise = mgr.toolExecutor.execute(
      'workspace_edit_file',
      { workspaceId: mount.id, path: 'doc.txt', edits: [{ oldText: 'v1', newText: 'v2' }] },
      { runId: 'r-app' }
    );
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(pendingEvent && pendingEvent.change?.changeId);
    mgr.approvalGate.resolveApproval(pendingEvent.change.changeId, { approved: false, reason: 'Keep v1 for now' });
    const rejResult = await rejPromise;
    assert.equal(rejResult.approved, false);
    assert.equal(rejResult.reason, 'Keep v1 for now');
    assert.equal(fs.readFileSync(path.join(root, 'doc.txt'), 'utf8'), 'v1\n');

    // Test Approve All for This Run
    let evt2 = null;
    mgr.approvalGate.once('approval_required', (e) => { evt2 = e; });
    const appPromise = mgr.toolExecutor.execute(
      'workspace_write_file',
      { workspaceId: mount.id, path: 'one.txt', content: 'hello\n' },
      { runId: 'r-app' }
    );
    await new Promise((r) => setTimeout(r, 30));
    mgr.approvalGate.resolveApproval(evt2.change.changeId, { approved: true, approveAllForRun: true });
    const appRes = await appPromise;
    assert.equal(appRes.approved, true);
    assert.equal(fs.readFileSync(path.join(root, 'one.txt'), 'utf8'), 'hello\n');

    // Subsequent edit in same run auto-approves without suspending
    const autoRes = await mgr.toolExecutor.execute(
      'workspace_write_file',
      { workspaceId: mount.id, path: 'two.txt', content: 'auto\n' },
      { runId: 'r-app' }
    );
    assert.equal(autoRes.approved, true);
    assert.equal(fs.readFileSync(path.join(root, 'two.txt'), 'utf8'), 'auto\n');

    // Safety floor: autonomous mode still pauses lockfile mutation
    mgr.updateMount(mount.id, { permissionMode: 'autonomous' });
    let lockEvt = null;
    mgr.approvalGate.once('approval_required', (e) => { lockEvt = e; });
    const lockPromise = mgr.toolExecutor.execute(
      'workspace_write_file',
      { workspaceId: mount.id, path: 'package-lock.json', content: '{}' },
      { runId: 'r-floor' }
    );
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(lockEvt && lockEvt.hitsSafetyFloor === true);
    mgr.approvalGate.resolveApproval(lockEvt.change.changeId, { approved: false, reason: 'No lockfile edits' });
    const lockRes = await lockPromise;
    assert.equal(lockRes.approved, false);

    mgr.shutdown();
  } finally {
    cleanupDir(root);
    cleanupDir(stateDir);
  }
});

// ---------------------------------------------------------------------------
// 5. Browser FSA RPC Bridge Tests
// ---------------------------------------------------------------------------
test('WorkspaceRpcBridge emits requests, correlates responses, and handles timeouts/disconnects', async () => {
  const bridge = new WorkspaceRpcBridge({ timeoutMs: 120 });
  const adapter = new BrowserFsaWorkspaceAdapter(bridge);
  const mount = {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'remote-proj',
    adapter: 'browser-fsa',
    rootPath: 'fsa-handle-1',
    ownerClientId: 'tab-42',
    allowEnvAccess: false,
  };

  // Correlated happy-path response
  bridge.once('rpc_request', (req) => {
    assert.equal(req.method, 'readFile');
    assert.equal(req.args.relativePath, 'README.md');
    setTimeout(() => bridge.resolveResponse(req.rpcId, { result: { content: '# Hi', hash: 'abc', totalLines: 1 } }), 15);
  });
  const res = await adapter.readFile(mount, 'README.md');
  assert.equal(res.content, '# Hi');

  // Timeout cleanup
  await assert.rejects(
    () => adapter.readFile(mount, 'slow.md'),
    (err) => err.code === 'WORKSPACE_RPC_TIMEOUT'
  );
  assert.equal(bridge.listPending().length, 0);

  // Tab disconnect abort
  bridge.registerClient('tab-42');
  const pendingP = adapter.readFile(mount, 'gone.md');
  await new Promise((r) => setTimeout(r, 10));
  bridge.unregisterClient('tab-42');
  await assert.rejects(() => pendingP, (err) => err.code === 'WORKSPACE_TAB_DISCONNECTED');
});

// ---------------------------------------------------------------------------
// 6. Inbuilt Skill Routing Test (local-workspace-fs)
// ---------------------------------------------------------------------------
test('Folder/file prompts resolve directly to inbuilt local-workspace-fs without external search', async () => {
  const registry = createSkillRegistry();
  const inventory = registry.getUnifiedLocalInventory();
  assert.ok(inventory.some((i) => i.id === 'local-workspace-fs' && i.status === 'ready'));

  const prompts = [
    'refactor files in my project folder',
    'create a README in this folder',
    'organize the files in Downloads/reports',
  ];

  for (const prompt of prompts) {
    const intent = classifyIntent(prompt);
    assert.equal(intent.intent, INTENT_TYPES.ACTIONABLE_TASK, `Expected ACTIONABLE_TASK for "${prompt}"`);
    const decision = await evaluateSkillResolutionGate({
      objective: prompt,
      inventory,
      intentResult: intent,
      persistAudit: false,
    });
    assert.equal(decision.resolution, RESOLUTION_TYPES.INBUILT_SUFFICIENT, `Expected INBUILT_SUFFICIENT for "${prompt}"`);
    assert.equal(decision.shouldSearchExternalSkills, false, `Must NOT search externally for "${prompt}"`);
    assert.ok(
      decision.matchedLocalSkills.some((m) => m.skillId === 'local-workspace-fs'),
      `Expected local-workspace-fs match for "${prompt}"`
    );
  }
});

// ---------------------------------------------------------------------------
// 7. Auditor Integration Test
// ---------------------------------------------------------------------------
test('AuditorAgent verifies applied workspace mutations and flags empty files or leftover TODOs', () => {
  const root = makeTempDir('evo-ws-aud-');
  const stateDir = makeTempDir('evo-ws-state-');
  const auditLog = path.join(stateDir, 'audit.jsonl');

  try {
    fs.writeFileSync(path.join(root, 'bad.js'), '// TODO: implement this\n', 'utf8');
    fs.writeFileSync(path.join(root, 'good.js'), 'const sum = (a, b) => a + b;\n', 'utf8');

    const mgr = new WorkspaceManager({ stateDir, auditLogPath: auditLog });
    const mountId = '00000000-0000-4000-8000-000000000002';
    mgr.mounts.set(mountId, {
      id: mountId,
      name: 'aud-proj',
      adapter: 'node-fs',
      rootPath: root,
      permissionMode: 'autonomous',
      allowEnvAccess: false,
      allowDelete: true,
      ignorePatterns: [],
      status: 'connected',
      createdAt: new Date().toISOString(),
      lastAccessedAt: new Date().toISOString(),
    });

    const auditor = new AuditorAgent({ auditLogPath: auditLog });
    const failVerdict = auditor.evaluateVerdict({
      objective: 'Update JS files',
      aggregatedOutputs: { runId: 'r1', summary: 'Updated files' },
      tasks: [{ taskId: 't1', status: 'completed', result: { summary: 'done' } }],
      workspaceChanges: [{ workspaceId: mountId, relativePath: 'bad.js', operation: 'write', status: 'applied' }],
      workspaceManager: mgr,
    });
    assert.equal(failVerdict.verdict, 'NEEDS_REVISION');
    assert.ok(failVerdict.gaps.some((g) => g.includes('TODO')));

    const passVerdict = auditor.evaluateVerdict({
      objective: 'Update JS files',
      aggregatedOutputs: { runId: 'r2', summary: 'Updated files' },
      tasks: [{ taskId: 't1', status: 'completed', result: { summary: 'done' } }],
      workspaceChanges: [{ workspaceId: mountId, relativePath: 'good.js', operation: 'write', status: 'applied' }],
      workspaceManager: mgr,
    });
    assert.equal(passVerdict.verdict, 'PASS');
    mgr.shutdown();
  } finally {
    cleanupDir(root);
    cleanupDir(stateDir);
  }
});

// ---------------------------------------------------------------------------
// 8. HTTP Server API Integration Test
// ---------------------------------------------------------------------------
test('UI Server exposes full /api/workspaces lifecycle and serves light-mode static assets', async () => {
  const root = makeTempDir('evo-ws-http-');
  const stateDir = makeTempDir('evo-ws-http-state-');
  fs.writeFileSync(path.join(root, 'index.js'), 'console.log("hi");\n', 'utf8');

  const ui = createUiServer({ port: 0, workspaceStateDir: stateDir });
  const { host, port } = await ui.start();
  const base = `http://${host}:${port}`;

  try {
    // Static assets return 200
    const jsRes = await fetch(`${base}/ui-workspace.js`);
    assert.equal(jsRes.status, 200);
    const cssRes = await fetch(`${base}/workspace-styles.css`);
    assert.equal(cssRes.status, 200);

    // Mount workspace
    const mountRes = await fetch(`${base}/api/workspaces/mount`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rootPath: root, permissionMode: 'autonomous' }),
    });
    assert.equal(mountRes.status, 201);
    const { workspace } = await mountRes.json();
    assert.equal(workspace.adapter, 'node-fs');

    // Read tree & file
    const treeRes = await fetch(`${base}/api/workspaces/${workspace.id}/tree`);
    const treeData = await treeRes.json();
    assert.ok(treeData.entries.some((e) => e.path === 'index.js'));

    const fileRes = await fetch(`${base}/api/workspaces/${workspace.id}/file?path=index.js`);
    const fileData = await fileRes.json();
    assert.equal(fileData.content.trim(), 'console.log("hi");');

    // Execute write tool via API & revert
    const toolRes = await fetch(`${base}/api/workspaces/tool`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolName: 'workspace_write_file',
        runId: 'http-run-1',
        args: { workspaceId: workspace.id, path: 'NOTES.md', content: '# Notes\nHello\n' },
      }),
    });
    const toolData = await toolRes.json();
    assert.equal(toolData.ok, true);
    assert.equal(fs.existsSync(path.join(root, 'NOTES.md')), true);

    const revRes = await fetch(`${base}/api/workspaces/runs/http-run-1/revert`, { method: 'POST' });
    const revData = await revRes.json();
    assert.equal(revData.ok, true);
    assert.equal(fs.existsSync(path.join(root, 'NOTES.md')), false);

    // Dashboard includes live workspace telemetry
    const dashRes = await fetch(`${base}/api/dashboard`);
    const dashData = await dashRes.json();
    assert.ok(dashData.workspaces.mountedCount >= 1);

    // Unmount cleanly
    await fetch(`${base}/api/workspaces/${workspace.id}`, { method: 'DELETE' });
  } finally {
    await ui.stop();
    cleanupDir(root);
    cleanupDir(stateDir);
  }
});
