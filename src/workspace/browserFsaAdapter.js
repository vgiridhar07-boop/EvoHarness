import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { DEFAULT_RPC_TIMEOUT_MS, WorkspaceError } from './types.js';
import { WorkspaceSecurityGuard } from './securityGuard.js';

/**
 * Server-to-Browser RPC Bridge for BrowserFsaWorkspaceAdapter (Vercel / Remote Chromium Runtime).
 * Emits `workspace:rpc_request` over SSE/EventEmitter and awaits POST /api/workspaces/rpc/:rpcId/response.
 */
export class WorkspaceRpcBridge extends EventEmitter {
  constructor({ timeoutMs = DEFAULT_RPC_TIMEOUT_MS } = {}) {
    super();
    this.timeoutMs = timeoutMs;
    this.pending = new Map(); // rpcId -> { workspaceId, method, resolve, reject, timer, ownerClientId }
    this.connectedClients = new Set();
  }

  registerClient(clientId) {
    if (clientId) this.connectedClients.add(clientId);
  }

  unregisterClient(clientId) {
    if (!clientId) return;
    this.connectedClients.delete(clientId);
    for (const [rpcId, entry] of this.pending.entries()) {
      if (entry.ownerClientId && entry.ownerClientId === clientId) {
        this.#failPending(
          rpcId,
          new WorkspaceError(
            'Browser tab owning this mounted folder disconnected before responding to the workspace RPC.',
            { code: 'WORKSPACE_TAB_DISCONNECTED', statusCode: 503 }
          )
        );
      }
    }
  }

  #failPending(rpcId, err) {
    const entry = this.pending.get(rpcId);
    if (!entry) return false;
    clearTimeout(entry.timer);
    this.pending.delete(rpcId);
    entry.reject(err);
    return true;
  }

  /**
   * Sends an RPC call to the browser tab owning `mount` and awaits its structured result.
   */
  call(mount, method, args = {}, { timeoutMs } = {}) {
    const rpcId = randomUUID();
    const waitMs = timeoutMs ?? this.timeoutMs;
    const ownerClientId = mount.ownerClientId || null;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#failPending(
          rpcId,
          new WorkspaceError(
            `Browser FSA RPC "${method}" timed out after ${Math.round(waitMs / 1000)}s. Ensure the browser tab is open and folder permission is granted.`,
            { code: 'WORKSPACE_RPC_TIMEOUT', statusCode: 504 }
          )
        );
      }, waitMs);

      this.pending.set(rpcId, {
        rpcId,
        workspaceId: mount.id,
        ownerClientId,
        method,
        args,
        resolve,
        reject,
        timer,
        createdAt: new Date().toISOString(),
      });

      this.emit('rpc_request', {
        event: 'workspace:rpc_request',
        rpcId,
        workspaceId: mount.id,
        ownerClientId,
        handleKey: mount.rootPath,
        method,
        args,
        timeoutMs: waitMs,
      });
    });
  }

  /**
   * Correlates an incoming browser response to its pending RPC promise.
   */
  resolveResponse(rpcId, payload = {}) {
    const entry = this.pending.get(rpcId);
    if (!entry) {
      return { ok: false, error: `Unknown or expired RPC ID "${rpcId}".` };
    }
    clearTimeout(entry.timer);
    this.pending.delete(rpcId);

    if (payload.error) {
      const errMsg = typeof payload.error === 'string' ? payload.error : payload.error.message || 'Browser FSA error';
      const errCode = (typeof payload.error === 'object' && payload.error.code) || 'BROWSER_FSA_ERROR';
      entry.reject(new WorkspaceError(errMsg, { code: errCode, statusCode: 400 }));
    } else {
      entry.resolve(payload.result);
    }
    return { ok: true, rpcId };
  }

  listPending() {
    return Array.from(this.pending.values()).map((e) => ({
      rpcId: e.rpcId,
      workspaceId: e.workspaceId,
      method: e.method,
      createdAt: e.createdAt,
    }));
  }

  clearAll(reason = 'Workspace RPC bridge shutdown') {
    for (const rpcId of Array.from(this.pending.keys())) {
      this.#failPending(
        rpcId,
        new WorkspaceError(reason, { code: 'WORKSPACE_RPC_CANCELLED', statusCode: 503 })
      );
    }
  }
}

/**
 * Adapter B: BrowserFsaWorkspaceAdapter implementing the exact same WorkspaceProvider
 * interface as NodeFsWorkspaceAdapter by delegating through WorkspaceRpcBridge.
 */
export class BrowserFsaWorkspaceAdapter {
  /**
   * @param {WorkspaceRpcBridge} rpcBridge
   */
  constructor(rpcBridge) {
    this.rpcBridge = rpcBridge;
  }

  async stat(mount, relativePath) {
    const { relativePath: rel } = await WorkspaceSecurityGuard.resolveAndValidate(mount, relativePath, 'stat');
    return this.rpcBridge.call(mount, 'stat', { relativePath: rel });
  }

  async listDir(mount, relativePath = '.', options = {}) {
    const { relativePath: rel } = await WorkspaceSecurityGuard.resolveAndValidate(mount, relativePath, 'list');
    return this.rpcBridge.call(mount, 'listDir', { relativePath: rel, options });
  }

  async glob(mount, pattern, options = {}) {
    const cwd = options.cwd ?? '.';
    const { relativePath: rel } = await WorkspaceSecurityGuard.resolveAndValidate(mount, cwd, 'list');
    return this.rpcBridge.call(mount, 'glob', { pattern, options: { ...options, cwd: rel } });
  }

  async grep(mount, query, options = {}) {
    const relPath = options.path ?? '.';
    const { relativePath: rel } = await WorkspaceSecurityGuard.resolveAndValidate(mount, relPath, 'list');
    return this.rpcBridge.call(mount, 'grep', { query, options: { ...options, path: rel } });
  }

  async readFile(mount, relativePath, options = {}) {
    const { relativePath: rel } = await WorkspaceSecurityGuard.resolveAndValidate(mount, relativePath, 'read');
    return this.rpcBridge.call(mount, 'readFile', { relativePath: rel, options });
  }

  async readRawForSnapshot(mount, relativePath) {
    const { relativePath: rel } = await WorkspaceSecurityGuard.resolveAndValidate(mount, relativePath, 'read');
    return this.rpcBridge.call(mount, 'readRawForSnapshot', { relativePath: rel });
  }

  async writeFile(mount, relativePath, content, options = {}) {
    const { relativePath: rel } = await WorkspaceSecurityGuard.resolveAndValidate(mount, relativePath, 'write');
    WorkspaceSecurityGuard.validateWriteSize(content);
    return this.rpcBridge.call(mount, 'writeFile', {
      relativePath: rel,
      content: String(content ?? ''),
      options: { createDirs: options.createDirs ?? true, expectedHash: options.expectedHash },
    });
  }

  async editFile(mount, relativePath, edits, options = {}) {
    const { relativePath: rel } = await WorkspaceSecurityGuard.resolveAndValidate(mount, relativePath, 'edit');
    return this.rpcBridge.call(mount, 'editFile', {
      relativePath: rel,
      edits,
      options: { expectedHash: options.expectedHash },
    });
  }

  async mkdir(mount, relativePath, options = {}) {
    const { relativePath: rel } = await WorkspaceSecurityGuard.resolveAndValidate(mount, relativePath, 'mkdir');
    return this.rpcBridge.call(mount, 'mkdir', { relativePath: rel, options });
  }

  async move(mount, fromRelativePath, toRelativePath) {
    const from = await WorkspaceSecurityGuard.resolveAndValidate(mount, fromRelativePath, 'move');
    const to = await WorkspaceSecurityGuard.resolveAndValidate(mount, toRelativePath, 'move');
    return this.rpcBridge.call(mount, 'move', {
      fromRelativePath: from.relativePath,
      toRelativePath: to.relativePath,
    });
  }

  async copy(mount, fromRelativePath, toRelativePath) {
    const from = await WorkspaceSecurityGuard.resolveAndValidate(mount, fromRelativePath, 'copy');
    const to = await WorkspaceSecurityGuard.resolveAndValidate(mount, toRelativePath, 'copy');
    return this.rpcBridge.call(mount, 'copy', {
      fromRelativePath: from.relativePath,
      toRelativePath: to.relativePath,
    });
  }

  async delete(mount, relativePath, options = {}) {
    const { relativePath: rel } = await WorkspaceSecurityGuard.resolveAndValidate(mount, relativePath, 'delete');
    if (rel === '.') {
      throw new WorkspaceError('Refusing to delete mounted workspace root.', { code: 'ROOT_DELETE_BLOCKED', statusCode: 403 });
    }
    return this.rpcBridge.call(mount, 'delete', { relativePath: rel, options });
  }
}
