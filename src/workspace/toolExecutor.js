import { randomUUID } from 'node:crypto';
import { WorkspaceError, normalizeRelativePosix } from './types.js';
import { matchesAnyGlob } from './securityGuard.js';
import { applyEditsInMemory, sha256Hex } from './nodeFsAdapter.js';
import { buildUnifiedDiff, summarizeDiff } from './changeJournal.js';

/**
 * Strict JSON Schema definitions for all 11 Mounted Workspace agent tools.
 */
export const WORKSPACE_TOOL_DEFINITIONS = Object.freeze([
  {
    name: 'workspace_list_mounts',
    description: 'Returns all connected local/browser mounted workspaces with workspaceId, name, permissionMode, and adapter.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'workspace_list_dir',
    description: 'Lists files and directories inside a mounted workspace respecting .gitignore and default ignores.',
    parameters: {
      type: 'object',
      properties: {
        workspaceId: { type: 'string', description: 'ID of the mounted workspace' },
        path: { type: 'string', description: 'Relative directory path (default ".")' },
        depth: { type: 'integer', description: 'Recursion depth (default 2, max 5)' },
        includeHidden: { type: 'boolean', description: 'Include dotfiles (default false)' },
      },
      required: ['workspaceId'],
    },
  },
  {
    name: 'workspace_glob',
    description: 'Finds files matching a glob pattern (e.g., "**/*.js", "src/**/*.ts") inside a mounted workspace.',
    parameters: {
      type: 'object',
      properties: {
        workspaceId: { type: 'string' },
        pattern: { type: 'string' },
        cwd: { type: 'string', description: 'Relative base directory (default ".")' },
        maxResults: { type: 'integer', description: 'Maximum matches to return (default 200)' },
      },
      required: ['workspaceId', 'pattern'],
    },
  },
  {
    name: 'workspace_grep',
    description: 'Searches file contents inside a mounted workspace for a substring or regular expression.',
    parameters: {
      type: 'object',
      properties: {
        workspaceId: { type: 'string' },
        query: { type: 'string' },
        path: { type: 'string', description: 'Relative file or folder to search (default ".")' },
        isRegex: { type: 'boolean' },
        caseSensitive: { type: 'boolean' },
        maxMatches: { type: 'integer' },
      },
      required: ['workspaceId', 'query'],
    },
  },
  {
    name: 'workspace_read_file',
    description: 'Reads text content, line range, and SHA-256 hash of a file in a mounted workspace. Always pass the returned hash into edit/write calls.',
    parameters: {
      type: 'object',
      properties: {
        workspaceId: { type: 'string' },
        path: { type: 'string' },
        startLine: { type: 'integer' },
        endLine: { type: 'integer' },
      },
      required: ['workspaceId', 'path'],
    },
  },
  {
    name: 'workspace_edit_file',
    description: 'Primary tool to surgically modify an existing file using exact oldText -> newText replacements. Atomic and rollback-safe.',
    parameters: {
      type: 'object',
      properties: {
        workspaceId: { type: 'string' },
        path: { type: 'string' },
        edits: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              oldText: { type: 'string' },
              newText: { type: 'string' },
              startLine: { type: 'integer' },
              endLine: { type: 'integer' },
            },
            required: ['oldText', 'newText'],
          },
        },
        expectedHash: { type: 'string', description: 'SHA-256 hash from workspace_read_file for optimistic concurrency' },
        summary: { type: 'string', description: 'Concise description of what this edit does' },
      },
      required: ['workspaceId', 'path', 'edits'],
    },
  },
  {
    name: 'workspace_write_file',
    description: 'Creates a new file or performs a full rewrite inside a mounted workspace. Atomic and rollback-safe.',
    parameters: {
      type: 'object',
      properties: {
        workspaceId: { type: 'string' },
        path: { type: 'string' },
        content: { type: 'string' },
        createDirs: { type: 'boolean' },
        expectedHash: { type: 'string' },
        summary: { type: 'string' },
      },
      required: ['workspaceId', 'path', 'content'],
    },
  },
  {
    name: 'workspace_mkdir',
    description: 'Creates a directory inside a mounted workspace.',
    parameters: {
      type: 'object',
      properties: {
        workspaceId: { type: 'string' },
        path: { type: 'string' },
      },
      required: ['workspaceId', 'path'],
    },
  },
  {
    name: 'workspace_move',
    description: 'Moves or renames a file or directory within a mounted workspace.',
    parameters: {
      type: 'object',
      properties: {
        workspaceId: { type: 'string' },
        fromPath: { type: 'string' },
        toPath: { type: 'string' },
      },
      required: ['workspaceId', 'fromPath', 'toPath'],
    },
  },
  {
    name: 'workspace_delete',
    description: 'Deletes a file or directory inside a mounted workspace by moving it to reversible shadow trash (.evoharness-trash/).',
    parameters: {
      type: 'object',
      properties: {
        workspaceId: { type: 'string' },
        path: { type: 'string' },
        recursive: { type: 'boolean' },
        reason: { type: 'string' },
      },
      required: ['workspaceId', 'path'],
    },
  },
  {
    name: 'workspace_get_changes',
    description: 'Lists recorded workspace changes (applied, pending, rejected, reverted) for a workspace and/or run.',
    parameters: {
      type: 'object',
      properties: {
        workspaceId: { type: 'string' },
        runId: { type: 'string' },
      },
      required: [],
    },
  },
]);

export const WORKSPACE_TOOL_NAMES = Object.freeze(WORKSPACE_TOOL_DEFINITIONS.map((t) => t.name));

/**
 * Executes agent workspace tool calls through security guard, lock manager,
 * optimistic concurrency checks, approval gate, and snapshot change journal.
 */
export class WorkspaceToolExecutor {
  /**
   * @param {import('./workspaceManager.js').WorkspaceManager} manager
   */
  constructor(manager) {
    this.manager = manager;
  }

  #checkWriteScope(relPath, allowedWriteGlobs) {
    if (!Array.isArray(allowedWriteGlobs) || allowedWriteGlobs.length === 0) return;
    if (!matchesAnyGlob(relPath, allowedWriteGlobs)) {
      throw new WorkspaceError(
        `Agent is not authorized to modify "${relPath}". Allowed write globs: ${allowedWriteGlobs.join(', ')}`,
        { code: 'WRITE_SCOPE_DENIED', statusCode: 403 }
      );
    }
  }

  async execute(toolName, args = {}, ctx = {}) {
    const runId = ctx.runId || 'default';
    const agentId = ctx.agentId || 'orchestrator';
    const agentRole = ctx.agentRole || 'agent';
    const allowedWriteGlobs = ctx.allowedWriteGlobs || null;
    const signal = ctx.signal || null;

    if (toolName === 'workspace_list_mounts') {
      const mounts = this.manager.listMounts();
      return {
        ok: true,
        mounts: mounts.map((m) => ({
          workspaceId: m.id,
          name: m.name,
          adapter: m.adapter,
          permissionMode: m.permissionMode,
          status: m.status,
          allowEnvAccess: m.allowEnvAccess,
        })),
      };
    }

    if (toolName === 'workspace_get_changes') {
      const changes = this.manager.journal.list({
        workspaceId: args.workspaceId || null,
        runId: args.runId || null,
      });
      return {
        ok: true,
        count: changes.length,
        changes: changes.map((c) => ({
          changeId: c.changeId,
          workspaceId: c.workspaceId,
          runId: c.runId,
          agentId: c.agentId,
          agentRole: c.agentRole,
          operation: c.operation,
          relativePath: c.relativePath,
          targetRelativePath: c.targetRelativePath,
          status: c.status,
          summary: c.summary,
          beforeHash: c.beforeHash,
          afterHash: c.afterHash,
          createdAt: c.createdAt,
          resolvedAt: c.resolvedAt,
        })),
      };
    }

    const workspaceId = args.workspaceId || this.manager.listMounts()[0]?.id;
    const mount = this.manager.getMount(workspaceId);
    const adapter = this.manager.getAdapter(workspaceId);
    if (!mount || !adapter) {
      throw new WorkspaceError(`Workspace "${workspaceId || '(none)'}" is not mounted.`, {
        code: 'WORKSPACE_NOT_FOUND',
        statusCode: 404,
      });
    }
    this.manager.touchMount(workspaceId);

    switch (toolName) {
      case 'workspace_list_dir': {
        const res = await adapter.listDir(mount, args.path || '.', {
          depth: Math.min(5, Math.max(1, Number(args.depth) || 2)),
          includeHidden: Boolean(args.includeHidden),
        });
        return { ok: true, workspaceId, ...res };
      }

      case 'workspace_glob': {
        const res = await adapter.glob(mount, args.pattern, {
          cwd: args.cwd || '.',
          maxResults: Math.min(500, Math.max(1, Number(args.maxResults) || 200)),
        });
        return { ok: true, workspaceId, ...res };
      }

      case 'workspace_grep': {
        const res = await adapter.grep(mount, args.query, {
          path: args.path || '.',
          isRegex: Boolean(args.isRegex),
          caseSensitive: Boolean(args.caseSensitive),
          maxMatches: Math.min(250, Math.max(1, Number(args.maxMatches) || 100)),
        });
        return { ok: true, workspaceId, ...res };
      }

      case 'workspace_read_file': {
        const res = await adapter.readFile(mount, args.path, {
          startLine: args.startLine,
          endLine: args.endLine,
        });
        return {
          ok: true,
          workspaceId,
          path: res.path,
          content: res.content,
          startLine: res.startLine,
          endLine: res.endLine,
          totalLines: res.totalLines,
          truncated: res.truncated,
          hash: res.hash,
          size: res.size,
          isBinary: res.isBinary,
          mimeType: res.mimeType,
          ...(res.message ? { message: res.message } : {}),
        };
      }

      case 'workspace_write_file': {
        const rel = normalizeRelativePosix(args.path);
        this.#checkWriteScope(rel, allowedWriteGlobs);
        return this.manager.lockManager.withLock(
          workspaceId,
          rel,
          { ownerAgentId: agentId, ownerRole: agentRole, runId },
          async () => {
            if (mount.permissionMode === 'read-only') {
              throw new WorkspaceError(
                `Workspace "${mount.name}" is in read-only mode. Cannot write "${rel}".`,
                { code: 'WORKSPACE_READ_ONLY', statusCode: 403 }
              );
            }
            const before = await adapter.readRawForSnapshot(mount, rel);
            if (args.expectedHash && before.exists && before.hash !== args.expectedHash) {
              throw new WorkspaceError(
                `Stale file hash for "${rel}". Expected ${args.expectedHash.slice(0, 12)}, current is ${before.hash?.slice(0, 12)}. Re-read first.`,
                { code: 'STALE_FILE_HASH', statusCode: 409, details: { currentHash: before.hash } }
              );
            }
            const changeId = randomUUID();
            const newContent = String(args.content ?? '');
            const afterHash = sha256Hex(newContent);
            const unifiedDiff = buildUnifiedDiff(rel, before.exists ? before.text : null, newContent);
            const summary = args.summary || summarizeDiff('write', rel, before.exists ? before.text : null, newContent);
            const snapshotPath = before.exists && before.buffer !== null
              ? await this.manager.journal.saveSnapshot(runId, changeId, before.buffer, { isBrowserFsa: mount.adapter === 'browser-fsa' })
              : before.exists && before.text !== null
                ? await this.manager.journal.saveSnapshot(runId, changeId, before.text, { isBrowserFsa: mount.adapter === 'browser-fsa' })
                : null;

            const record = this.manager.journal.record({
              changeId,
              workspaceId,
              runId,
              agentId,
              agentRole,
              operation: 'write',
              relativePath: rel,
              status: 'pending_approval',
              beforeHash: before.hash,
              afterHash,
              snapshotPath,
              beforeExisted: before.exists,
              beforeType: before.type || undefined,
              unifiedDiff,
              summary,
            });

            const decision = await this.manager.approvalGate.requestMutationApproval({
              mount,
              changeRecord: record,
              signal,
            });

            if (!decision.approved) {
              this.manager.journal.update(changeId, {
                status: 'rejected',
                rejectionReason: decision.reason || 'Rejected by user',
                resolvedAt: new Date().toISOString(),
              });
              return {
                ok: true,
                approved: false,
                changeId,
                path: rel,
                reason: decision.reason || 'Rejected by user',
              };
            }

            try {
              const writeRes = await adapter.writeFile(mount, rel, newContent, {
                createDirs: args.createDirs !== false,
                expectedHash: before.exists ? before.hash : undefined,
              });
              this.manager.journal.update(changeId, {
                status: 'applied',
                afterHash: writeRes.hash,
                resolvedAt: new Date().toISOString(),
              });
              this.manager.emitChange(workspaceId, { type: 'applied', changeId, path: rel, operation: 'write' });
              return {
                ok: true,
                approved: true,
                changeId,
                path: rel,
                hash: writeRes.hash,
                size: writeRes.size,
                summary,
              };
            } catch (err) {
              this.manager.journal.update(changeId, {
                status: 'failed',
                error: err?.message || String(err),
                resolvedAt: new Date().toISOString(),
              });
              throw err;
            }
          }
        );
      }

      case 'workspace_edit_file': {
        const rel = normalizeRelativePosix(args.path);
        this.#checkWriteScope(rel, allowedWriteGlobs);
        return this.manager.lockManager.withLock(
          workspaceId,
          rel,
          { ownerAgentId: agentId, ownerRole: agentRole, runId },
          async () => {
            if (mount.permissionMode === 'read-only') {
              throw new WorkspaceError(
                `Workspace "${mount.name}" is in read-only mode. Cannot edit "${rel}".`,
                { code: 'WORKSPACE_READ_ONLY', statusCode: 403 }
              );
            }
            const before = await adapter.readRawForSnapshot(mount, rel);
            if (!before.exists) {
              throw new WorkspaceError(`File "${rel}" does not exist.`, {
                code: 'FILE_NOT_FOUND',
                statusCode: 404,
              });
            }
            if (before.isBinary) {
              throw new WorkspaceError(`Cannot edit binary file "${rel}".`, {
                code: 'BINARY_FILE',
                statusCode: 400,
              });
            }
            if (args.expectedHash && before.hash !== args.expectedHash) {
              throw new WorkspaceError(
                `Stale file hash for "${rel}". Expected ${args.expectedHash.slice(0, 12)}, current is ${before.hash?.slice(0, 12)}. Re-read before editing.`,
                { code: 'STALE_FILE_HASH', statusCode: 409, details: { currentHash: before.hash } }
              );
            }

            const afterText = applyEditsInMemory(before.text, args.edits, rel);
            const changeId = randomUUID();
            const afterHash = sha256Hex(afterText);
            const unifiedDiff = buildUnifiedDiff(rel, before.text, afterText);
            const summary = args.summary || summarizeDiff('edit', rel, before.text, afterText);
            const snapshotPath = await this.manager.journal.saveSnapshot(
              runId,
              changeId,
              before.buffer !== null ? before.buffer : before.text,
              { isBrowserFsa: mount.adapter === 'browser-fsa' }
            );

            const record = this.manager.journal.record({
              changeId,
              workspaceId,
              runId,
              agentId,
              agentRole,
              operation: 'edit',
              relativePath: rel,
              status: 'pending_approval',
              beforeHash: before.hash,
              afterHash,
              snapshotPath,
              beforeExisted: true,
              beforeType: 'file',
              unifiedDiff,
              summary,
            });

            const decision = await this.manager.approvalGate.requestMutationApproval({
              mount,
              changeRecord: record,
              signal,
            });

            if (!decision.approved) {
              this.manager.journal.update(changeId, {
                status: 'rejected',
                rejectionReason: decision.reason || 'Rejected by user',
                resolvedAt: new Date().toISOString(),
              });
              return {
                ok: true,
                approved: false,
                changeId,
                path: rel,
                reason: decision.reason || 'Rejected by user',
              };
            }

            try {
              const editRes = await adapter.editFile(mount, rel, args.edits, { expectedHash: before.hash });
              this.manager.journal.update(changeId, {
                status: 'applied',
                afterHash: editRes.hash,
                resolvedAt: new Date().toISOString(),
              });
              this.manager.emitChange(workspaceId, { type: 'applied', changeId, path: rel, operation: 'edit' });
              return {
                ok: true,
                approved: true,
                changeId,
                path: rel,
                beforeHash: editRes.beforeHash,
                hash: editRes.hash,
                size: editRes.size,
                summary,
              };
            } catch (err) {
              this.manager.journal.update(changeId, {
                status: 'failed',
                error: err?.message || String(err),
                resolvedAt: new Date().toISOString(),
              });
              throw err;
            }
          }
        );
      }

      case 'workspace_mkdir': {
        const rel = normalizeRelativePosix(args.path);
        this.#checkWriteScope(rel, allowedWriteGlobs);
        if (mount.permissionMode === 'read-only') {
          throw new WorkspaceError(`Workspace "${mount.name}" is read-only.`, { code: 'WORKSPACE_READ_ONLY', statusCode: 403 });
        }
        const changeId = randomUUID();
        const record = this.manager.journal.record({
          changeId,
          workspaceId,
          runId,
          agentId,
          agentRole,
          operation: 'mkdir',
          relativePath: rel,
          status: 'pending_approval',
          beforeExisted: false,
          unifiedDiff: '',
          summary: summarizeDiff('mkdir', rel),
        });
        const decision = await this.manager.approvalGate.requestMutationApproval({ mount, changeRecord: record, signal });
        if (!decision.approved) {
          this.manager.journal.update(changeId, {
            status: 'rejected',
            rejectionReason: decision.reason || 'Rejected by user',
            resolvedAt: new Date().toISOString(),
          });
          return { ok: true, approved: false, changeId, path: rel, reason: decision.reason };
        }
        const res = await adapter.mkdir(mount, rel, { recursive: true });
        this.manager.journal.update(changeId, { status: 'applied', resolvedAt: new Date().toISOString() });
        this.manager.emitChange(workspaceId, { type: 'applied', changeId, path: rel, operation: 'mkdir' });
        return { ok: true, approved: true, changeId, ...res };
      }

      case 'workspace_move': {
        const fromRel = normalizeRelativePosix(args.fromPath);
        const toRel = normalizeRelativePosix(args.toPath);
        this.#checkWriteScope(fromRel, allowedWriteGlobs);
        this.#checkWriteScope(toRel, allowedWriteGlobs);
        if (mount.permissionMode === 'read-only') {
          throw new WorkspaceError(`Workspace "${mount.name}" is read-only.`, { code: 'WORKSPACE_READ_ONLY', statusCode: 403 });
        }
        return this.manager.lockManager.withLock(
          workspaceId,
          fromRel,
          { ownerAgentId: agentId, ownerRole: agentRole, runId },
          async () => {
            const changeId = randomUUID();
            const record = this.manager.journal.record({
              changeId,
              workspaceId,
              runId,
              agentId,
              agentRole,
              operation: 'move',
              relativePath: fromRel,
              targetRelativePath: toRel,
              status: 'pending_approval',
              beforeExisted: true,
              unifiedDiff: `--- a/${fromRel}\n+++ b/${toRel}\n@@ -1 +1 @@\n- [moved from ${fromRel}]\n+ [moved to ${toRel}]\n`,
              summary: summarizeDiff('move', fromRel, null, null, toRel),
            });
            const decision = await this.manager.approvalGate.requestMutationApproval({ mount, changeRecord: record, signal });
            if (!decision.approved) {
              this.manager.journal.update(changeId, {
                status: 'rejected',
                rejectionReason: decision.reason || 'Rejected by user',
                resolvedAt: new Date().toISOString(),
              });
              return { ok: true, approved: false, changeId, from: fromRel, to: toRel, reason: decision.reason };
            }
            const res = await adapter.move(mount, fromRel, toRel);
            this.manager.journal.update(changeId, { status: 'applied', resolvedAt: new Date().toISOString() });
            this.manager.emitChange(workspaceId, { type: 'applied', changeId, path: toRel, operation: 'move' });
            return { ok: true, approved: true, changeId, ...res };
          }
        );
      }

      case 'workspace_delete': {
        const rel = normalizeRelativePosix(args.path);
        this.#checkWriteScope(rel, allowedWriteGlobs);
        if (mount.permissionMode === 'read-only') {
          throw new WorkspaceError(`Workspace "${mount.name}" is read-only.`, { code: 'WORKSPACE_READ_ONLY', statusCode: 403 });
        }
        if (mount.allowDelete === false) {
          throw new WorkspaceError(`Delete is disabled on workspace "${mount.name}".`, {
            code: 'DELETE_DISABLED',
            statusCode: 403,
          });
        }
        return this.manager.lockManager.withLock(
          workspaceId,
          rel,
          { ownerAgentId: agentId, ownerRole: agentRole, runId },
          async () => {
            const before = await adapter.readRawForSnapshot(mount, rel);
            if (!before.exists) {
              return { ok: true, approved: true, deleted: false, path: rel, message: 'File did not exist.' };
            }
            const changeId = randomUUID();
            const snapshotPath = before.type === 'file' && (before.buffer !== null || before.text !== null)
              ? await this.manager.journal.saveSnapshot(
                  runId,
                  changeId,
                  before.buffer !== null ? before.buffer : before.text,
                  { isBrowserFsa: mount.adapter === 'browser-fsa' }
                )
              : null;
            const unifiedDiff = before.type === 'file' && before.text !== null
              ? buildUnifiedDiff(rel, before.text, '')
              : '';
            const summary = args.reason
              ? `Delete ${rel}: ${args.reason}`
              : summarizeDiff('delete', rel);

            const record = this.manager.journal.record({
              changeId,
              workspaceId,
              runId,
              agentId,
              agentRole,
              operation: 'delete',
              relativePath: rel,
              status: 'pending_approval',
              beforeHash: before.hash,
              afterHash: null,
              snapshotPath,
              beforeExisted: true,
              beforeType: before.type || 'file',
              unifiedDiff,
              summary,
            });

            const decision = await this.manager.approvalGate.requestMutationApproval({
              mount,
              changeRecord: record,
              recursive: Boolean(args.recursive),
              signal,
            });
            if (!decision.approved) {
              this.manager.journal.update(changeId, {
                status: 'rejected',
                rejectionReason: decision.reason || 'Rejected by user',
                resolvedAt: new Date().toISOString(),
              });
              return { ok: true, approved: false, changeId, path: rel, reason: decision.reason };
            }

            const delRes = await adapter.delete(mount, rel, {
              recursive: Boolean(args.recursive),
              toTrash: true,
              changeId,
            });
            this.manager.journal.update(changeId, {
              status: 'applied',
              trashPath: delRes.trashPath || null,
              resolvedAt: new Date().toISOString(),
            });
            this.manager.emitChange(workspaceId, { type: 'applied', changeId, path: rel, operation: 'delete' });
            return { ok: true, approved: true, changeId, ...delRes, summary };
          }
        );
      }

      default:
        throw new WorkspaceError(`Unknown workspace tool "${toolName}".`, {
          code: 'UNKNOWN_TOOL',
          statusCode: 400,
        });
    }
  }
}

/**
 * Generates compact <active_workspaces> context block for Master Orchestrator,
 * Supervisors, and Chat system prompts.
 */
export async function buildActiveWorkspacesContext(manager, workspaceIds = null) {
  const all = manager.listMounts();
  const targets = Array.isArray(workspaceIds) && workspaceIds.length > 0
    ? all.filter((m) => workspaceIds.includes(m.id))
    : all;
  if (targets.length === 0) return '';

  const blocks = [];
  for (const m of targets) {
    const adapter = manager.getAdapter(m.id);
    let treeLines = [];
    let projectType = 'unknown';
    if (adapter && m.adapter === 'node-fs') {
      try {
        const listing = await adapter.listDir(m, '.', { depth: 2, maxEntries: 80 });
        treeLines = listing.entries.map((e) => `${e.type === 'directory' ? '[dir] ' : ''}${e.path}`);
        const names = new Set(listing.entries.map((e) => e.name.toLowerCase()));
        if (names.has('package.json')) projectType = 'node/javascript';
        else if (names.has('pyproject.toml') || names.has('requirements.txt')) projectType = 'python';
        else if (names.has('cargo.toml')) projectType = 'rust';
        else if (names.has('go.mod')) projectType = 'go';
      } catch {
        treeLines = ['(unable to read directory tree)'];
      }
    } else if (m.adapter === 'browser-fsa') {
      projectType = 'browser-fsa (use workspace_list_dir to inspect)';
    }

    blocks.push([
      `  <workspace id="${m.id}" name="${m.name}" adapter="${m.adapter}" permissionMode="${m.permissionMode}" projectType="${projectType}">`,
      ...(treeLines.length > 0 ? treeLines.map((l) => `    ${l}`) : ['    (empty or remote handle)']),
      '  </workspace>',
    ].join('\n'));
  }

  return ['<active_workspaces>', ...blocks, '</active_workspaces>'].join('\n');
}
