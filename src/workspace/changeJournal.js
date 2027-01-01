import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createTwoFilesPatch } from 'diff';
import { ChangeRecordSchema, WorkspaceError, normalizeRelativePosix } from './types.js';

export function buildUnifiedDiff(relPath, beforeText, afterText) {
  const cleanRel = normalizeRelativePosix(relPath);
  const oldStr = beforeText === null || beforeText === undefined ? '' : String(beforeText);
  const newStr = afterText === null || afterText === undefined ? '' : String(afterText);
  if (oldStr === newStr) return '';
  const patch = createTwoFilesPatch(
    `a/${cleanRel}`,
    `b/${cleanRel}`,
    oldStr,
    newStr,
    '',
    '',
    { context: 3 }
  );
  return patch;
}

export function summarizeDiff(operation, relPath, beforeText, afterText, targetRelPath) {
  const cleanRel = normalizeRelativePosix(relPath);
  if (operation === 'mkdir') return `Created directory ${cleanRel}`;
  if (operation === 'move') return `Moved ${cleanRel} → ${normalizeRelativePosix(targetRelPath || '')}`;
  if (operation === 'copy') return `Copied ${cleanRel} → ${normalizeRelativePosix(targetRelPath || '')}`;
  if (operation === 'delete') return `Deleted ${cleanRel} (moved to shadow trash)`;

  const diff = buildUnifiedDiff(cleanRel, beforeText, afterText);
  const lines = diff.split('\n');
  let added = 0;
  let removed = 0;
  for (const line of lines) {
    if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('@@')) continue;
    if (line.startsWith('+')) added += 1;
    else if (line.startsWith('-')) removed += 1;
  }
  if (operation === 'write' && (beforeText === null || beforeText === undefined)) {
    return `Created ${cleanRel} (+${added} lines)`;
  }
  return `Updated ${cleanRel} (+${added} / -${removed} lines)`;
}

/**
 * Persistent change journal with pre-mutation file snapshots and full rollback
 * (single change, per-agent, or entire multi-agent run).
 */
export class WorkspaceChangeJournal {
  /**
   * @param {object} [options]
   * @param {string} [options.stateDir] - Directory holding workspace-journal.json and snapshots/
   * @param {(workspaceId: string) => object|null} [options.getMount]
   * @param {(workspaceId: string) => object|null} [options.getAdapter]
   */
  constructor(options = {}) {
    this.stateDir = path.resolve(options.stateDir || path.join(process.cwd(), '.evoharness'));
    this.journalPath = path.join(this.stateDir, 'workspace-journal.json');
    this.snapshotsDir = path.join(this.stateDir, 'snapshots');
    this.getMount = options.getMount || (() => null);
    this.getAdapter = options.getAdapter || (() => null);
    this.records = [];
    this.browserSnapshots = new Map();
    this.#load();
  }

  #ensureDirs() {
    fs.mkdirSync(this.stateDir, { recursive: true });
    fs.mkdirSync(this.snapshotsDir, { recursive: true });
  }

  #load() {
    try {
      if (fs.existsSync(this.journalPath)) {
        const raw = JSON.parse(fs.readFileSync(this.journalPath, 'utf8'));
        if (Array.isArray(raw?.records)) {
          this.records = raw.records;
        }
      }
    } catch {
      this.records = [];
    }
  }

  #persist() {
    this.#ensureDirs();
    const tmp = `${this.journalPath}.tmp.${process.pid}.${Math.random().toString(36).slice(2, 8)}`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, records: this.records.slice(-2000) }, null, 2), 'utf8');
    fs.renameSync(tmp, this.journalPath);
  }

  /**
   * Stores a pre-mutation snapshot (disk file for node-fs, in-memory key for browser-fsa).
   */
  async saveSnapshot(runId, changeId, contentBufferOrString, { isBrowserFsa = false } = {}) {
    if (contentBufferOrString === null || contentBufferOrString === undefined) return null;
    if (isBrowserFsa) {
      const key = `snap:${runId}:${changeId}`;
      this.browserSnapshots.set(key, String(contentBufferOrString));
      return key;
    }
    const dir = path.join(this.snapshotsDir, runId.replace(/[^a-zA-Z0-9_-]/g, '_'));
    await fsp.mkdir(dir, { recursive: true });
    const snapPath = path.join(dir, `${changeId}.bak`);
    const buf = Buffer.isBuffer(contentBufferOrString)
      ? contentBufferOrString
      : Buffer.from(String(contentBufferOrString), 'utf8');
    await fsp.writeFile(snapPath, buf);
    return snapPath;
  }

  async readSnapshot(snapshotPath) {
    if (!snapshotPath) return null;
    if (snapshotPath.startsWith('snap:')) {
      return this.browserSnapshots.has(snapshotPath) ? this.browserSnapshots.get(snapshotPath) : null;
    }
    if (!fs.existsSync(snapshotPath)) return null;
    return fsp.readFile(snapshotPath);
  }

  /**
   * Records a new ChangeRecord.
   */
  record(input) {
    const parsed = ChangeRecordSchema.parse({
      changeId: input.changeId || randomUUID(),
      workspaceId: input.workspaceId,
      runId: input.runId || 'default',
      agentId: input.agentId || 'orchestrator',
      agentRole: input.agentRole || 'agent',
      operation: input.operation,
      relativePath: normalizeRelativePosix(input.relativePath),
      targetRelativePath: input.targetRelativePath ? normalizeRelativePosix(input.targetRelativePath) : undefined,
      status: input.status || 'pending_approval',
      beforeHash: input.beforeHash ?? null,
      afterHash: input.afterHash ?? null,
      snapshotPath: input.snapshotPath ?? null,
      trashPath: input.trashPath ?? undefined,
      beforeExisted: Boolean(input.beforeExisted),
      beforeType: input.beforeType,
      unifiedDiff: input.unifiedDiff || '',
      summary: input.summary || `${input.operation} ${normalizeRelativePosix(input.relativePath)}`,
      rejectionReason: input.rejectionReason,
      error: input.error,
      createdAt: input.createdAt || new Date().toISOString(),
      resolvedAt: input.resolvedAt ?? null,
    });
    this.records.push(parsed);
    this.#persist();
    return parsed;
  }

  /**
   * Updates an existing ChangeRecord by changeId.
   */
  update(changeId, patch = {}) {
    const idx = this.records.findIndex((r) => r.changeId === changeId);
    if (idx === -1) return null;
    const updated = ChangeRecordSchema.parse({
      ...this.records[idx],
      ...patch,
    });
    this.records[idx] = updated;
    this.#persist();
    return updated;
  }

  get(changeId) {
    return this.records.find((r) => r.changeId === changeId) || null;
  }

  list({ workspaceId = null, runId = null, agentId = null, status = null } = {}) {
    return this.records.filter((r) => {
      if (workspaceId && r.workspaceId !== workspaceId) return false;
      if (runId && r.runId !== runId) return false;
      if (agentId && r.agentId !== agentId) return false;
      if (status && r.status !== status) return false;
      return true;
    });
  }

  /**
   * Computes a map of relativePath -> latest status badge ('A'|'M'|'D') for a workspace/run.
   */
  getStatusMap({ workspaceId, runId = null } = {}) {
    const map = {};
    for (const r of this.list({ workspaceId, runId })) {
      if (r.status !== 'applied') continue;
      if (r.operation === 'delete') {
        map[r.relativePath] = 'D';
      } else if (r.operation === 'move') {
        map[r.relativePath] = 'D';
        if (r.targetRelativePath) map[r.targetRelativePath] = 'A';
      } else if (r.operation === 'copy') {
        if (r.targetRelativePath) map[r.targetRelativePath] = 'A';
      } else if (r.operation === 'write' && !r.beforeExisted) {
        map[r.relativePath] = 'A';
      } else if (r.operation === 'mkdir') {
        map[r.relativePath] = 'A';
      } else {
        map[r.relativePath] = 'M';
      }
    }
    return map;
  }

  /**
   * Reverts a single applied ChangeRecord to its exact pre-change state.
   */
  async revertChange(changeId) {
    const rec = this.get(changeId);
    if (!rec) {
      throw new WorkspaceError(`Change record "${changeId}" not found.`, {
        code: 'CHANGE_NOT_FOUND',
        statusCode: 404,
      });
    }
    if (rec.status !== 'applied') {
      throw new WorkspaceError(`Cannot revert change "${changeId}" in status "${rec.status}".`, {
        code: 'INVALID_CHANGE_STATE',
        statusCode: 409,
      });
    }

    const mount = this.getMount(rec.workspaceId);
    const adapter = this.getAdapter(rec.workspaceId);
    if (!mount || !adapter) {
      throw new WorkspaceError(`Workspace "${rec.workspaceId}" is not mounted.`, {
        code: 'WORKSPACE_NOT_FOUND',
        statusCode: 404,
      });
    }

    if (rec.operation === 'write' || rec.operation === 'edit') {
      if (!rec.beforeExisted) {
        // File was newly created -> permanently remove it on revert
        await adapter.delete(mount, rec.relativePath, { recursive: false, toTrash: false, bypassGuard: false });
      } else {
        const snapBuf = await this.readSnapshot(rec.snapshotPath);
        if (snapBuf === null) {
          throw new WorkspaceError(`Snapshot missing for change "${changeId}".`, {
            code: 'SNAPSHOT_MISSING',
            statusCode: 500,
          });
        }
        const text = Buffer.isBuffer(snapBuf) ? snapBuf.toString('utf8') : String(snapBuf);
        await adapter.writeFile(mount, rec.relativePath, text, { createDirs: true, rawBuffer: Buffer.isBuffer(snapBuf) ? snapBuf : undefined });
      }
    } else if (rec.operation === 'mkdir') {
      try {
        await adapter.delete(mount, rec.relativePath, { recursive: false, toTrash: false });
      } catch {
        // Directory may already be non-empty or removed
      }
    } else if (rec.operation === 'copy') {
      if (rec.targetRelativePath) {
        await adapter.delete(mount, rec.targetRelativePath, { recursive: true, toTrash: false });
      }
    } else if (rec.operation === 'move') {
      if (rec.targetRelativePath) {
        await adapter.move(mount, rec.targetRelativePath, rec.relativePath);
      }
    } else if (rec.operation === 'delete') {
      if (mount.adapter === 'node-fs' && rec.trashPath && fs.existsSync(rec.trashPath)) {
        const destAbs = path.resolve(mount.rootPath, rec.relativePath.split('/').join(path.sep));
        await fsp.mkdir(path.dirname(destAbs), { recursive: true });
        await fsp.rename(rec.trashPath, destAbs);
      } else if (rec.snapshotPath) {
        const snapBuf = await this.readSnapshot(rec.snapshotPath);
        if (snapBuf !== null) {
          const text = Buffer.isBuffer(snapBuf) ? snapBuf.toString('utf8') : String(snapBuf);
          await adapter.writeFile(mount, rec.relativePath, text, {
            createDirs: true,
            rawBuffer: Buffer.isBuffer(snapBuf) ? snapBuf : undefined,
          });
        }
      } else {
        throw new WorkspaceError(`No trash or snapshot available to restore deleted "${rec.relativePath}".`, {
          code: 'RESTORE_FAILED',
          statusCode: 500,
        });
      }
    }

    const updated = this.update(changeId, {
      status: 'reverted',
      resolvedAt: new Date().toISOString(),
    });
    return updated;
  }

  /**
   * Reverts all applied changes by a specific agent in a run, in reverse chronological order.
   */
  async revertAgentChanges(runId, agentId) {
    const targets = this.list({ runId, agentId, status: 'applied' }).reverse();
    const reverted = [];
    const errors = [];
    for (const rec of targets) {
      try {
        reverted.push(await this.revertChange(rec.changeId));
      } catch (err) {
        errors.push({ changeId: rec.changeId, relativePath: rec.relativePath, error: err?.message || String(err) });
      }
    }
    return { ok: errors.length === 0, runId, agentId, revertedCount: reverted.length, reverted, errors };
  }

  /**
   * Reverts every applied change from an entire run in reverse chronological order.
   */
  async revertRun(runId) {
    const targets = this.list({ runId, status: 'applied' }).reverse();
    const reverted = [];
    const errors = [];
    for (const rec of targets) {
      try {
        reverted.push(await this.revertChange(rec.changeId));
      } catch (err) {
        errors.push({ changeId: rec.changeId, relativePath: rec.relativePath, error: err?.message || String(err) });
      }
    }
    return { ok: errors.length === 0, runId, revertedCount: reverted.length, reverted, errors };
  }
}
