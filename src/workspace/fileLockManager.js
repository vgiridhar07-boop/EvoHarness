import {
  DEFAULT_LOCK_TTL_MS,
  DEFAULT_LOCK_WAIT_MS,
  WorkspaceError,
  normalizeRelativePosix,
} from './types.js';

const IS_WIN = process.platform === 'win32';

function makeLockKey(workspaceId, relativePath) {
  const norm = normalizeRelativePosix(relativePath);
  return `${workspaceId}:${IS_WIN ? norm.toLowerCase() : norm}`;
}

/**
 * Advisory per-file exclusive lock manager for parallel multi-agent DAG waves.
 * Prevents lost updates when multiple Level-3 Workers touch the same file.
 */
export class WorkspaceFileLockManager {
  constructor({ ttlMs = DEFAULT_LOCK_TTL_MS, waitTimeoutMs = DEFAULT_LOCK_WAIT_MS } = {}) {
    this.ttlMs = ttlMs;
    this.waitTimeoutMs = waitTimeoutMs;
    this.locks = new Map();
    this.waiters = new Map();
  }

  #evictExpired(key) {
    const existing = this.locks.get(key);
    if (!existing) return null;
    if (Date.now() >= existing.expiresAt) {
      this.locks.delete(key);
      return null;
    }
    return existing;
  }

  #notifyNext(key) {
    const queue = this.waiters.get(key);
    if (!queue || queue.length === 0) return;
    const next = queue.shift();
    if (queue.length === 0) this.waiters.delete(key);
    next();
  }

  /**
   * Acquires an exclusive advisory lease for a file.
   * Re-entrant for the same ownerAgentId within the same runId.
   */
  async acquire(workspaceId, relativePath, { ownerAgentId = 'agent', ownerRole = 'worker', runId = 'default', waitTimeoutMs } = {}) {
    const key = makeLockKey(workspaceId, relativePath);
    const maxWait = waitTimeoutMs ?? this.waitTimeoutMs;
    const deadline = Date.now() + maxWait;

    while (true) {
      const current = this.#evictExpired(key);
      if (!current) {
        const lease = {
          key,
          workspaceId,
          relativePath: normalizeRelativePosix(relativePath),
          ownerAgentId,
          ownerRole,
          runId,
          acquiredAt: Date.now(),
          expiresAt: Date.now() + this.ttlMs,
          depth: 1,
        };
        this.locks.set(key, lease);
        return lease;
      }

      if (current.ownerAgentId === ownerAgentId && current.runId === runId) {
        current.depth += 1;
        current.expiresAt = Date.now() + this.ttlMs;
        return current;
      }

      const remaining = Math.min(deadline - Date.now(), current.expiresAt - Date.now());
      if (remaining <= 0) {
        throw new WorkspaceError(
          `File "${normalizeRelativePosix(relativePath)}" is currently locked by agent "${current.ownerRole}" (${current.ownerAgentId}). Retry after it finishes.`,
          {
            code: 'FILE_LOCKED_BY_AGENT',
            statusCode: 423,
            details: {
              workspaceId,
              relativePath: normalizeRelativePosix(relativePath),
              ownerAgentId: current.ownerAgentId,
              ownerRole: current.ownerRole,
              runId: current.runId,
            },
          }
        );
      }

      await new Promise((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(() => {
          const queue = this.waiters.get(key);
          if (queue) {
            const idx = queue.indexOf(finish);
            if (idx >= 0) queue.splice(idx, 1);
            if (queue.length === 0) this.waiters.delete(key);
          }
          finish();
        }, Math.max(10, Math.min(remaining, 250)));
        if (typeof timer.unref === 'function') timer.unref();

        if (!this.waiters.has(key)) this.waiters.set(key, []);
        this.waiters.get(key).push(finish);
      });
    }
  }

  /**
   * Releases an advisory lease held by ownerAgentId.
   */
  release(workspaceId, relativePath, ownerAgentId = null) {
    const key = makeLockKey(workspaceId, relativePath);
    const current = this.locks.get(key);
    if (!current) return false;
    if (ownerAgentId && current.ownerAgentId !== ownerAgentId) return false;
    if (current.depth > 1) {
      current.depth -= 1;
      return true;
    }
    this.locks.delete(key);
    this.#notifyNext(key);
    return true;
  }

  /**
   * Runs fn while holding an exclusive lock on the target path.
   */
  async withLock(workspaceId, relativePath, meta, fn) {
    await this.acquire(workspaceId, relativePath, meta);
    try {
      return await fn();
    } finally {
      this.release(workspaceId, relativePath, meta?.ownerAgentId || 'agent');
    }
  }

  /**
   * Releases all locks held by a specific run (on completion, error, or cancel).
   */
  releaseRun(runId) {
    let released = 0;
    for (const [key, lease] of this.locks.entries()) {
      if (lease.runId === runId) {
        this.locks.delete(key);
        this.#notifyNext(key);
        released += 1;
      }
    }
    return released;
  }

  /**
   * Releases all locks held by a specific agent.
   */
  releaseAgent(agentId) {
    let released = 0;
    for (const [key, lease] of this.locks.entries()) {
      if (lease.ownerAgentId === agentId) {
        this.locks.delete(key);
        this.#notifyNext(key);
        released += 1;
      }
    }
    return released;
  }

  /**
   * Returns active (non-expired) locks, optionally filtered by workspaceId.
   */
  getActiveLocks(workspaceId = null) {
    const out = [];
    for (const [key] of this.locks.entries()) {
      const lease = this.#evictExpired(key);
      if (!lease) continue;
      if (workspaceId && lease.workspaceId !== workspaceId) continue;
      out.push({
        workspaceId: lease.workspaceId,
        relativePath: lease.relativePath,
        ownerAgentId: lease.ownerAgentId,
        ownerRole: lease.ownerRole,
        runId: lease.runId,
        acquiredAt: new Date(lease.acquiredAt).toISOString(),
        expiresAt: new Date(lease.expiresAt).toISOString(),
      });
    }
    return out;
  }
}
