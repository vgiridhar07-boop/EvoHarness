import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import {
  DEFAULT_IGNORE_PATTERNS,
  WorkspaceError,
  WorkspaceMountSchema,
} from './types.js';
import { WorkspaceSecurityGuard } from './securityGuard.js';
import { WorkspaceFileLockManager } from './fileLockManager.js';
import { WorkspaceChangeJournal } from './changeJournal.js';
import { WorkspaceApprovalGate } from './approvalGate.js';
import { NodeFsWorkspaceAdapter } from './nodeFsAdapter.js';
import { BrowserFsaWorkspaceAdapter, WorkspaceRpcBridge } from './browserFsaAdapter.js';
import { WorkspaceToolExecutor, buildActiveWorkspacesContext } from './toolExecutor.js';

/**
 * Opens a native OS folder selection dialog when running locally on desktop.
 * Windows: PowerShell FolderBrowserDialog
 * macOS: osascript choose folder
 * Linux: zenity / kdialog
 */
export function pickFolderNative() {
  return new Promise((resolve, reject) => {
    if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
      return reject(
        new WorkspaceError('Native OS folder picker is unavailable on remote serverless deployments. Use Browser Folder Picker instead.', {
          code: 'NATIVE_PICKER_UNAVAILABLE',
          statusCode: 501,
        })
      );
    }

    if (process.platform === 'win32') {
      const psScript = [
        'Add-Type -AssemblyName System.Windows.Forms',
        '$dlg = New-Object System.Windows.Forms.FolderBrowserDialog',
        '$dlg.Description = "Select a folder to mount in EvoHarness"',
        '$dlg.ShowNewFolderButton = $true',
        'if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dlg.SelectedPath }',
      ].join('; ');
      execFile(
        'powershell.exe',
        ['-NoProfile', '-STA', '-Command', psScript],
        { timeout: 120000, windowsHide: true },
        (err, stdout) => {
          if (err) {
            return reject(new WorkspaceError(`Folder picker failed: ${err.message}`, { code: 'PICKER_ERROR' }));
          }
          const picked = String(stdout || '').trim();
          resolve(picked ? { ok: true, path: picked } : { ok: false, cancelled: true, path: null });
        }
      );
      return;
    }

    if (process.platform === 'darwin') {
      execFile(
        'osascript',
        ['-e', 'POSIX path of (choose folder with prompt "Select a folder to mount in EvoHarness")'],
        { timeout: 120000 },
        (err, stdout) => {
          if (err) return resolve({ ok: false, cancelled: true, path: null });
          const picked = String(stdout || '').trim();
          resolve(picked ? { ok: true, path: picked } : { ok: false, cancelled: true, path: null });
        }
      );
      return;
    }

    execFile(
      'zenity',
      ['--file-selection', '--directory', '--title=Select a folder to mount in EvoHarness'],
      { timeout: 120000 },
      (err, stdout) => {
        if (err) return resolve({ ok: false, cancelled: true, path: null });
        const picked = String(stdout || '').trim();
        resolve(picked ? { ok: true, path: picked } : { ok: false, cancelled: true, path: null });
      }
    );
  });
}

/**
 * Unified Workspace Execution Subsystem manager.
 * Coordinates mounts, dual adapters (node-fs / browser-fsa), live watcher,
 * locks, journal, approval gate, and agent tool execution.
 */
export class WorkspaceManager extends EventEmitter {
  /**
   * @param {object} [options]
   * @param {string} [options.stateDir]
   * @param {string} [options.auditLogPath]
   * @param {number} [options.approvalTimeoutMs]
   * @param {number} [options.rpcTimeoutMs]
   */
  constructor(options = {}) {
    super();
    this.stateDir = path.resolve(options.stateDir || path.join(process.cwd(), '.evoharness'));
    this.mountsPath = path.join(this.stateDir, 'workspaces.json');
    this.auditLogPath = options.auditLogPath || 'logs/audit.jsonl';

    this.mounts = new Map();
    this.nodeAdapter = new NodeFsWorkspaceAdapter();
    this.rpcBridge = new WorkspaceRpcBridge({ timeoutMs: options.rpcTimeoutMs });
    this.browserAdapter = new BrowserFsaWorkspaceAdapter(this.rpcBridge);
    this.lockManager = new WorkspaceFileLockManager();
    this.journal = new WorkspaceChangeJournal({
      stateDir: this.stateDir,
      getMount: (id) => this.getMount(id),
      getAdapter: (id) => this.getAdapter(id),
    });
    this.approvalGate = new WorkspaceApprovalGate({
      auditLogPath: this.auditLogPath,
      approvalTimeoutMs: options.approvalTimeoutMs,
    });
    this.toolExecutor = new WorkspaceToolExecutor(this);

    // Forward events for SSE subscribers
    this.nodeAdapter.on('file_changed', (payload) => this.emit('event', payload));
    this.rpcBridge.on('rpc_request', (payload) => this.emit('event', payload));
    this.approvalGate.on('approval_required', (payload) => this.emit('event', payload));
    this.approvalGate.on('approval_resolved', (payload) => this.emit('event', payload));

    this.#loadMounts();
  }

  #loadMounts() {
    try {
      if (!fs.existsSync(this.mountsPath)) return;
      const raw = JSON.parse(fs.readFileSync(this.mountsPath, 'utf8'));
      if (!Array.isArray(raw?.mounts)) return;
      for (const m of raw.mounts) {
        const parsed = WorkspaceMountSchema.safeParse(m);
        if (!parsed.success) continue;
        const mount = parsed.data;
        if (mount.adapter === 'node-fs' && !fs.existsSync(mount.rootPath)) {
          mount.status = 'disconnected';
        }
        this.mounts.set(mount.id, mount);
        if (mount.adapter === 'node-fs' && mount.status === 'connected') {
          this.nodeAdapter.watchMount(mount).catch(() => {});
        }
      }
    } catch {
      // Ignore corrupt registry file
    }
  }

  #persistMounts() {
    fs.mkdirSync(this.stateDir, { recursive: true });
    const tmp = `${this.mountsPath}.tmp.${process.pid}.${Math.random().toString(36).slice(2, 8)}`;
    fs.writeFileSync(
      tmp,
      JSON.stringify({ version: 1, mounts: Array.from(this.mounts.values()) }, null, 2),
      'utf8'
    );
    fs.renameSync(tmp, this.mountsPath);
  }

  emitChange(workspaceId, detail) {
    this.emit('event', {
      event: 'workspace:file_changed',
      workspaceId,
      paths: detail?.path ? [detail.path] : [],
      detail,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Mounts a local folder (node-fs) or browser FSA handle (browser-fsa).
   */
  async mountWorkspace(input = {}) {
    const adapter = input.adapter === 'browser-fsa' ? 'browser-fsa' : 'node-fs';
    let rootPath;
    let name;
    let status = 'connected';

    if (adapter === 'node-fs') {
      rootPath = WorkspaceSecurityGuard.validateMountRoot(input.rootPath);
      if (!fs.existsSync(rootPath)) {
        throw new WorkspaceError(`Folder does not exist: "${rootPath}".`, {
          code: 'FOLDER_NOT_FOUND',
          statusCode: 404,
        });
      }
      const st = fs.statSync(rootPath);
      if (!st.isDirectory()) {
        throw new WorkspaceError(`Path is not a directory: "${rootPath}".`, {
          code: 'NOT_A_DIRECTORY',
          statusCode: 400,
        });
      }
      name = input.name?.trim() || path.basename(rootPath) || rootPath;
      // Return existing mount if same folder already mounted
      for (const existing of this.mounts.values()) {
        const cmpA = process.platform === 'win32' ? existing.rootPath.toLowerCase() : existing.rootPath;
        const cmpB = process.platform === 'win32' ? rootPath.toLowerCase() : rootPath;
        if (existing.adapter === 'node-fs' && cmpA === cmpB) {
          existing.status = 'connected';
          existing.lastAccessedAt = new Date().toISOString();
          if (input.permissionMode) existing.permissionMode = input.permissionMode;
          this.#persistMounts();
          return existing;
        }
      }
    } else {
      rootPath = String(input.handleKey || input.rootPath || '').trim();
      if (!rootPath) {
        throw new WorkspaceError('browser-fsa mount requires handleKey.', { code: 'INVALID_HANDLE_KEY' });
      }
      name = String(input.name || 'Browser Folder').trim();
      status = input.status || 'connected';
      // Update existing mount if same handleKey
      for (const existing of this.mounts.values()) {
        if (existing.adapter === 'browser-fsa' && existing.rootPath === rootPath) {
          existing.status = status;
          existing.ownerClientId = input.ownerClientId || existing.ownerClientId;
          existing.lastAccessedAt = new Date().toISOString();
          this.#persistMounts();
          return existing;
        }
      }
    }

    const now = new Date().toISOString();
    const mount = WorkspaceMountSchema.parse({
      id: input.id || randomUUID(),
      name,
      adapter,
      rootPath,
      permissionMode: input.permissionMode || 'approve-edits',
      allowEnvAccess: Boolean(input.allowEnvAccess),
      allowDelete: input.allowDelete !== false,
      ignorePatterns: Array.isArray(input.ignorePatterns)
        ? Array.from(new Set([...DEFAULT_IGNORE_PATTERNS, ...input.ignorePatterns]))
        : [...DEFAULT_IGNORE_PATTERNS],
      status,
      ownerClientId: input.ownerClientId || null,
      createdAt: now,
      lastAccessedAt: now,
    });

    this.mounts.set(mount.id, mount);
    this.#persistMounts();

    if (mount.adapter === 'node-fs') {
      await this.nodeAdapter.watchMount(mount);
    }

    this.emit('event', {
      event: 'workspace:mounted',
      workspace: mount,
      timestamp: now,
    });

    return mount;
  }

  getMount(workspaceId) {
    return this.mounts.get(workspaceId) || null;
  }

  getAdapter(workspaceId) {
    const mount = this.getMount(workspaceId);
    if (!mount) return null;
    return mount.adapter === 'browser-fsa' ? this.browserAdapter : this.nodeAdapter;
  }

  listMounts() {
    return Array.from(this.mounts.values());
  }

  touchMount(workspaceId) {
    const mount = this.mounts.get(workspaceId);
    if (!mount) return;
    mount.lastAccessedAt = new Date().toISOString();
  }

  updateMount(workspaceId, patch = {}) {
    const mount = this.mounts.get(workspaceId);
    if (!mount) {
      throw new WorkspaceError(`Workspace "${workspaceId}" not found.`, {
        code: 'WORKSPACE_NOT_FOUND',
        statusCode: 404,
      });
    }
    const updated = WorkspaceMountSchema.parse({
      ...mount,
      ...(patch.permissionMode ? { permissionMode: patch.permissionMode } : {}),
      ...(typeof patch.allowEnvAccess === 'boolean' ? { allowEnvAccess: patch.allowEnvAccess } : {}),
      ...(typeof patch.allowDelete === 'boolean' ? { allowDelete: patch.allowDelete } : {}),
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.name ? { name: patch.name } : {}),
      ...(patch.ownerClientId !== undefined ? { ownerClientId: patch.ownerClientId } : {}),
      lastAccessedAt: new Date().toISOString(),
    });
    this.mounts.set(workspaceId, updated);
    this.#persistMounts();
    this.emit('event', { event: 'workspace:updated', workspace: updated, timestamp: updated.lastAccessedAt });
    return updated;
  }

  unmountWorkspace(workspaceId) {
    const mount = this.mounts.get(workspaceId);
    if (!mount) {
      return { ok: false, error: `Workspace "${workspaceId}" not found.` };
    }
    this.nodeAdapter.unwatchMount(workspaceId);
    this.mounts.delete(workspaceId);
    this.#persistMounts();
    this.emit('event', {
      event: 'workspace:unmounted',
      workspaceId,
      timestamp: new Date().toISOString(),
    });
    return { ok: true, workspaceId };
  }

  async buildActiveContext(workspaceIds = null) {
    return buildActiveWorkspacesContext(this, workspaceIds);
  }

  getTelemetry() {
    const mounts = this.listMounts();
    const pendingApprovals = this.approvalGate.listPending().length;
    const activeLocks = this.lockManager.getActiveLocks().length;
    const appliedChanges = this.journal.list({ status: 'applied' }).length;
    return {
      mountedCount: mounts.length,
      connectedCount: mounts.filter((m) => m.status === 'connected').length,
      pendingApprovals,
      activeLocks,
      appliedChanges,
      mounts: mounts.map((m) => ({
        id: m.id,
        name: m.name,
        adapter: m.adapter,
        permissionMode: m.permissionMode,
        status: m.status,
      })),
    };
  }

  shutdown() {
    this.nodeAdapter.closeAllWatchers();
    this.rpcBridge.clearAll('WorkspaceManager shutdown');
  }
}
