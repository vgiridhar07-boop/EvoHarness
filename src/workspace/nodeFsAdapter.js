import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
  MAX_READ_BYTES,
  MAX_READ_LINES,
  WorkspaceError,
  normalizeRelativePosix,
} from './types.js';
import {
  WorkspaceSecurityGuard,
  globToRegExp,
  inferMimeType,
  isBinaryBuffer,
  isBinaryExtension,
} from './securityGuard.js';

export function sha256Hex(bufferOrString) {
  const hash = createHash('sha256');
  hash.update(Buffer.isBuffer(bufferOrString) ? bufferOrString : Buffer.from(String(bufferOrString ?? ''), 'utf8'));
  return hash.digest('hex');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function renameWithWindowsRetry(src, dest, retries = 5) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      await fsp.rename(src, dest);
      return;
    } catch (err) {
      const code = err?.code;
      if ((code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') && attempt < retries) {
        await sleep(40 * (attempt + 1));
        continue;
      }
      throw err;
    }
  }
}

async function atomicWriteFile(absolutePath, contentOrBuffer, { createDirs = true } = {}) {
  const dir = path.dirname(absolutePath);
  if (createDirs) {
    await fsp.mkdir(dir, { recursive: true });
  }
  const base = path.basename(absolutePath);
  const tmpName = `.${base}.evoharness.tmp.${process.pid}.${Math.random().toString(36).slice(2, 10)}`;
  const tmpPath = path.join(dir, tmpName);
  const buf = Buffer.isBuffer(contentOrBuffer)
    ? contentOrBuffer
    : Buffer.from(String(contentOrBuffer ?? ''), 'utf8');

  try {
    await fsp.writeFile(tmpPath, buf);
    await renameWithWindowsRetry(tmpPath, absolutePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) await fsp.unlink(tmpPath);
    } catch {
      // ignore cleanup failure
    }
    throw err;
  }
  return { size: buf.length, hash: sha256Hex(buf) };
}

/**
 * Applies surgical EditOperation[] replacements sequentially in memory.
 * Throws cleanly on ambiguous (>1 match without line hint) or missing oldText.
 */
export function applyEditsInMemory(originalContent, edits = [], relPath = '') {
  if (!Array.isArray(edits) || edits.length === 0) {
    throw new WorkspaceError('editFile requires at least one edit operation.', { code: 'INVALID_EDITS' });
  }

  let text = String(originalContent ?? '');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  let work = text.replace(/\r\n/g, '\n');

  for (let i = 0; i < edits.length; i++) {
    const edit = edits[i];
    const oldNorm = String(edit.oldText ?? '').replace(/\r\n/g, '\n');
    const newNorm = String(edit.newText ?? '').replace(/\r\n/g, '\n');
    if (!oldNorm) {
      throw new WorkspaceError(`Edit #${i + 1} has empty oldText.`, { code: 'INVALID_EDITS' });
    }

    let searchStart = 0;
    let searchEnd = work.length;
    if (edit.startLine !== undefined || edit.endLine !== undefined) {
      const lines = work.split('\n');
      const sLine = Math.max(1, edit.startLine ?? 1);
      const eLine = Math.min(lines.length, edit.endLine ?? lines.length);
      if (sLine > eLine) {
        throw new WorkspaceError(
          `Edit #${i + 1} line range (${sLine}-${eLine}) is invalid for "${relPath}" (${lines.length} lines).`,
          { code: 'INVALID_LINE_RANGE' }
        );
      }
      searchStart = lines.slice(0, sLine - 1).reduce((acc, l) => acc + l.length + 1, 0);
      searchEnd = lines.slice(0, eLine).reduce((acc, l) => acc + l.length + 1, 0);
      if (searchEnd > work.length) searchEnd = work.length;
    }

    const slice = work.slice(searchStart, searchEnd);
    const positions = [];
    let from = 0;
    while (true) {
      const idx = slice.indexOf(oldNorm, from);
      if (idx === -1) break;
      positions.push(searchStart + idx);
      from = idx + Math.max(1, oldNorm.length);
    }

    if (positions.length === 0) {
      const preview = oldNorm.slice(0, 120).replace(/\n/g, '\\n');
      throw new WorkspaceError(
        `Edit #${i + 1} could not find oldText in "${relPath}". Snippet: "${preview}"`,
        {
          code: 'EDIT_TEXT_NOT_FOUND',
          details: { editIndex: i, relativePath: relPath, startLine: edit.startLine, endLine: edit.endLine },
        }
      );
    }

    if (positions.length > 1) {
      const matchedLines = positions.map((pos) => work.slice(0, pos).split('\n').length);
      throw new WorkspaceError(
        `Edit #${i + 1} oldText matched ${positions.length} locations in "${relPath}" (lines ${matchedLines.join(', ')}). Provide startLine/endLine or more surrounding context.`,
        {
          code: 'EDIT_TEXT_AMBIGUOUS',
          details: { editIndex: i, relativePath: relPath, matchedLines },
        }
      );
    }

    const matchPos = positions[0];
    work = work.slice(0, matchPos) + newNorm + work.slice(matchPos + oldNorm.length);
  }

  return eol === '\r\n' ? work.replace(/\n/g, '\r\n') : work;
}

/**
 * Local Node.js 22 Filesystem WorkspaceProvider adapter with:
 * - SHA-256 hashing & optimistic concurrency checks
 * - Atomic sibling temp-file writes with Windows EPERM/EBUSY retry
 * - Shadow trash deletion (.evoharness-trash/<timestamp>_<changeId>/...)
 * - Debounced live fs.watch per active mount
 */
export class NodeFsWorkspaceAdapter extends EventEmitter {
  constructor() {
    super();
    this.watchers = new Map(); // workspaceId -> { watcher, timers }
  }

  /**
   * Attaches a lightweight debounced recursive watcher for a mounted folder.
   */
  async watchMount(mount, onChange) {
    this.unwatchMount(mount.id);
    if (!mount?.rootPath || !fs.existsSync(mount.rootPath)) return false;
    const isIgnored = await WorkspaceSecurityGuard.createIgnoreMatcher(mount, { respectGitignore: true });
    let timer = null;
    const changedSet = new Set();

    try {
      const watcher = fs.watch(mount.rootPath, { recursive: true }, (_eventType, filename) => {
        if (!filename) return;
        const rel = normalizeRelativePosix(String(filename));
        if (isIgnored(rel, false)) return;
        changedSet.add(rel);
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          const files = Array.from(changedSet).slice(0, 50);
          changedSet.clear();
          const payload = {
            event: 'workspace:file_changed',
            workspaceId: mount.id,
            paths: files,
            timestamp: new Date().toISOString(),
          };
          this.emit('file_changed', payload);
          if (typeof onChange === 'function') onChange(payload);
        }, 180);
        if (typeof timer.unref === 'function') timer.unref();
      });
      watcher.on('error', () => {
        // Non-fatal watch error on transient OS handles
      });
      if (typeof watcher.unref === 'function') watcher.unref();
      this.watchers.set(mount.id, { watcher, getTimer: () => timer });
      return true;
    } catch {
      return false;
    }
  }

  unwatchMount(workspaceId) {
    const entry = this.watchers.get(workspaceId);
    if (!entry) return;
    const t = entry.getTimer?.();
    if (t) clearTimeout(t);
    try {
      entry.watcher.close();
    } catch {
      // ignore
    }
    this.watchers.delete(workspaceId);
  }

  closeAllWatchers() {
    for (const id of Array.from(this.watchers.keys())) {
      this.unwatchMount(id);
    }
  }

  async stat(mount, relativePath) {
    const { absolutePath, relativePath: rel } = await WorkspaceSecurityGuard.resolveAndValidate(
      mount,
      relativePath,
      'stat'
    );
    const lstat = await fsp.lstat(absolutePath);
    const type = lstat.isSymbolicLink() ? 'symlink' : lstat.isDirectory() ? 'directory' : 'file';
    const name = rel === '.' ? mount.name : path.posix.basename(rel);
    let hash = null;
    let isBinary = false;
    if (type === 'file') {
      isBinary = isBinaryExtension(absolutePath);
      if (lstat.size <= 5 * 1024 * 1024) {
        const buf = await fsp.readFile(absolutePath);
        hash = sha256Hex(buf);
        if (!isBinary) isBinary = isBinaryBuffer(buf, absolutePath);
      }
    }
    return {
      path: rel,
      name,
      type,
      size: lstat.size,
      mtimeMs: lstat.mtimeMs,
      hash,
      isBinary,
      mimeType: type === 'directory' ? 'inode/directory' : inferMimeType(absolutePath),
    };
  }

  async listDir(mount, relativePath = '.', { depth = 2, includeHidden = false, respectGitignore = true, maxEntries = 500 } = {}) {
    const { absolutePath, relativePath: baseRel } = await WorkspaceSecurityGuard.resolveAndValidate(
      mount,
      relativePath,
      'list'
    );
    const isIgnored = await WorkspaceSecurityGuard.createIgnoreMatcher(mount, { respectGitignore });
    const entries = [];
    let truncated = false;

    const walk = async (absDir, relDir, currentDepth) => {
      if (entries.length >= maxEntries) {
        truncated = true;
        return;
      }
      let dirents;
      try {
        dirents = await fsp.readdir(absDir, { withFileTypes: true });
      } catch (err) {
        if (err?.code === 'EACCES' || err?.code === 'EPERM' || err?.code === 'ENOENT') return;
        throw err;
      }
      dirents.sort((a, b) => {
        if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
        return a.name.localeCompare(b.name);
      });

      for (const d of dirents) {
        if (entries.length >= maxEntries) {
          truncated = true;
          return;
        }
        if (!includeHidden && d.name.startsWith('.') && d.name !== '.env.example') {
          continue;
        }
        const childRel = relDir === '.' ? d.name : `${relDir}/${d.name}`;
        const isDir = d.isDirectory();
        if (respectGitignore && isIgnored(childRel, isDir)) continue;
        if (d.name === '.evoharness-trash' || d.name === '.evoharness') continue;

        const childAbs = path.join(absDir, d.name);
        let size = 0;
        let mtimeMs = 0;
        try {
          const st = await fsp.lstat(childAbs);
          size = st.size;
          mtimeMs = st.mtimeMs;
        } catch {
          continue;
        }

        const entryType = d.isSymbolicLink() ? 'symlink' : isDir ? 'directory' : 'file';
        entries.push({
          path: childRel,
          name: d.name,
          type: entryType,
          size,
          mtimeMs,
          mimeType: isDir ? 'inode/directory' : inferMimeType(d.name),
          isBinary: !isDir && isBinaryExtension(d.name),
        });

        if (isDir && currentDepth < depth) {
          await walk(childAbs, childRel, currentDepth + 1);
        }
      }
    };

    const st = await fsp.stat(absolutePath);
    if (!st.isDirectory()) {
      throw new WorkspaceError(`"${baseRel}" is not a directory.`, { code: 'NOT_A_DIRECTORY' });
    }
    await walk(absolutePath, baseRel, 1);

    return {
      path: baseRel,
      entries,
      total: entries.length,
      truncated,
    };
  }

  async glob(mount, pattern, { cwd = '.', maxResults = 200, respectGitignore = true } = {}) {
    const { absolutePath, relativePath: baseRel } = await WorkspaceSecurityGuard.resolveAndValidate(
      mount,
      cwd,
      'list'
    );
    const isIgnored = await WorkspaceSecurityGuard.createIgnoreMatcher(mount, { respectGitignore });
    const re = globToRegExp(String(pattern || '**/*'));
    const matches = [];
    let truncated = false;

    const walk = async (absDir, relDir) => {
      if (matches.length >= maxResults) {
        truncated = true;
        return;
      }
      let dirents;
      try {
        dirents = await fsp.readdir(absDir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const d of dirents) {
        if (matches.length >= maxResults) {
          truncated = true;
          return;
        }
        const childRel = relDir === '.' ? d.name : `${relDir}/${d.name}`;
        const isDir = d.isDirectory();
        if (d.name === '.evoharness-trash' || d.name === '.evoharness') continue;
        if (respectGitignore && isIgnored(childRel, isDir)) continue;

        const relFromCwd = baseRel === '.' ? childRel : path.posix.relative(baseRel, childRel);
        if (re.test(relFromCwd) || re.test(childRel)) {
          matches.push(childRel);
        }
        if (isDir && !d.isSymbolicLink()) {
          await walk(path.join(absDir, d.name), childRel);
        }
      }
    };

    await walk(absolutePath, baseRel);
    matches.sort();
    return { pattern, cwd: baseRel, matches, truncated };
  }

  async grep(mount, query, { path: relPath = '.', isRegex = false, caseSensitive = false, maxMatches = 100, contextLines = 2 } = {}) {
    if (!query || String(query).length === 0) {
      throw new WorkspaceError('grep query must be non-empty.', { code: 'INVALID_QUERY' });
    }
    const { absolutePath, relativePath: baseRel } = await WorkspaceSecurityGuard.resolveAndValidate(
      mount,
      relPath,
      'list'
    );
    const isIgnored = await WorkspaceSecurityGuard.createIgnoreMatcher(mount, { respectGitignore: true });
    let matcher;
    try {
      matcher = isRegex
        ? new RegExp(String(query), caseSensitive ? '' : 'i')
        : null;
    } catch (err) {
      throw new WorkspaceError(`Invalid regex pattern: ${err?.message}`, { code: 'INVALID_REGEX' });
    }
    const needle = caseSensitive ? String(query) : String(query).toLowerCase();
    const results = [];
    let truncated = false;

    const searchFile = async (absFile, fileRel) => {
      if (results.length >= maxMatches) {
        truncated = true;
        return;
      }
      // Never leak sensitive files in grep results
      try {
        await WorkspaceSecurityGuard.resolveAndValidate(mount, fileRel, 'read');
      } catch {
        return;
      }
      if (isBinaryExtension(absFile)) return;
      let st;
      try {
        st = await fsp.stat(absFile);
      } catch {
        return;
      }
      if (!st.isFile() || st.size > 2 * 1024 * 1024) return;
      const buf = await fsp.readFile(absFile);
      if (isBinaryBuffer(buf, absFile)) return;
      const lines = buf.toString('utf8').split(/\r?\n/);

      for (let i = 0; i < lines.length; i++) {
        if (results.length >= maxMatches) {
          truncated = true;
          return;
        }
        const line = lines[i];
        const hit = matcher
          ? matcher.test(line)
          : (caseSensitive ? line : line.toLowerCase()).includes(needle);
        if (hit) {
          const ctxStart = Math.max(0, i - contextLines);
          const ctxEnd = Math.min(lines.length - 1, i + contextLines);
          results.push({
            path: fileRel,
            line: i + 1,
            text: line.slice(0, 400),
            before: lines.slice(ctxStart, i).map((l, idx) => ({ line: ctxStart + idx + 1, text: l.slice(0, 300) })),
            after: lines.slice(i + 1, ctxEnd + 1).map((l, idx) => ({ line: i + 2 + idx, text: l.slice(0, 300) })),
          });
        }
      }
    };

    const st = await fsp.stat(absolutePath);
    if (st.isFile()) {
      await searchFile(absolutePath, baseRel);
    } else if (st.isDirectory()) {
      const walk = async (absDir, relDir) => {
        if (results.length >= maxMatches) {
          truncated = true;
          return;
        }
        let dirents;
        try {
          dirents = await fsp.readdir(absDir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const d of dirents) {
          if (results.length >= maxMatches) {
            truncated = true;
            return;
          }
          if (d.name === '.evoharness-trash' || d.name === '.evoharness') continue;
          const childRel = relDir === '.' ? d.name : `${relDir}/${d.name}`;
          const isDir = d.isDirectory();
          if (isIgnored(childRel, isDir)) continue;
          const childAbs = path.join(absDir, d.name);
          if (isDir && !d.isSymbolicLink()) await walk(childAbs, childRel);
          else if (d.isFile()) await searchFile(childAbs, childRel);
        }
      };
      await walk(absolutePath, baseRel);
    }

    return { query, matches: results, total: results.length, truncated };
  }

  async readFile(mount, relativePath, { startLine, endLine, maxBytes = MAX_READ_BYTES } = {}) {
    const { absolutePath, relativePath: rel } = await WorkspaceSecurityGuard.resolveAndValidate(
      mount,
      relativePath,
      'read'
    );
    const st = await fsp.stat(absolutePath);
    if (!st.isFile()) {
      throw new WorkspaceError(`"${rel}" is not a regular file.`, { code: 'NOT_A_FILE' });
    }
    const buf = await fsp.readFile(absolutePath);
    const hash = sha256Hex(buf);
    const isBinary = isBinaryBuffer(buf, absolutePath);
    if (isBinary) {
      return {
        path: rel,
        content: null,
        totalLines: 0,
        truncated: false,
        hash,
        size: st.size,
        isBinary: true,
        mimeType: inferMimeType(absolutePath),
        message: `Binary file (${inferMimeType(absolutePath)}, ${st.size} bytes). Raw binary bytes omitted.`,
      };
    }

    const fullText = buf.toString('utf8');
    const allLines = fullText.split(/\r?\n/);
    const totalLines = allLines.length;
    const sLine = startLine !== undefined ? Math.max(1, Number(startLine)) : 1;
    const defaultEnd = Math.min(totalLines, sLine + MAX_READ_LINES - 1);
    const eLine = endLine !== undefined ? Math.min(totalLines, Math.max(sLine, Number(endLine))) : defaultEnd;

    let selected = allLines.slice(sLine - 1, eLine).join('\n');
    let truncated = sLine > 1 || eLine < totalLines;
    if (Buffer.byteLength(selected, 'utf8') > maxBytes) {
      selected = Buffer.from(selected, 'utf8').subarray(0, maxBytes).toString('utf8');
      truncated = true;
    }

    return {
      path: rel,
      content: selected,
      rawContent: fullText,
      startLine: sLine,
      endLine: eLine,
      totalLines,
      truncated,
      hash,
      size: st.size,
      isBinary: false,
      mimeType: inferMimeType(absolutePath),
    };
  }

  /**
   * Reads raw full file text + hash without line pagination (for internal snapshots & diffing).
   */
  async readRawForSnapshot(mount, relativePath) {
    try {
      const { absolutePath } = await WorkspaceSecurityGuard.resolveAndValidate(mount, relativePath, 'read');
      if (!fs.existsSync(absolutePath)) {
        return { exists: false, buffer: null, text: null, hash: null, isBinary: false, type: null };
      }
      const st = await fsp.stat(absolutePath);
      if (st.isDirectory()) {
        return { exists: true, buffer: null, text: null, hash: null, isBinary: false, type: 'directory' };
      }
      const buf = await fsp.readFile(absolutePath);
      const isBinary = isBinaryBuffer(buf, absolutePath);
      return {
        exists: true,
        buffer: buf,
        text: isBinary ? null : buf.toString('utf8'),
        hash: sha256Hex(buf),
        isBinary,
        type: 'file',
      };
    } catch (err) {
      if (err?.code === 'ENOENT') {
        return { exists: false, buffer: null, text: null, hash: null, isBinary: false, type: null };
      }
      throw err;
    }
  }

  async writeFile(mount, relativePath, content, { createDirs = true, expectedHash, rawBuffer } = {}) {
    const { absolutePath, relativePath: rel } = await WorkspaceSecurityGuard.resolveAndValidate(
      mount,
      relativePath,
      'write'
    );
    const payload = rawBuffer !== undefined ? rawBuffer : String(content ?? '');
    if (!Buffer.isBuffer(payload)) {
      WorkspaceSecurityGuard.validateWriteSize(payload);
    }

    if (expectedHash && fs.existsSync(absolutePath)) {
      const existingBuf = await fsp.readFile(absolutePath);
      const currentHash = sha256Hex(existingBuf);
      if (currentHash !== expectedHash) {
        throw new WorkspaceError(
          `Stale file hash for "${rel}". Expected ${expectedHash.slice(0, 12)}, found ${currentHash.slice(0, 12)}. Re-read the file before writing.`,
          {
            code: 'STALE_FILE_HASH',
            statusCode: 409,
            details: { relativePath: rel, expectedHash, currentHash },
          }
        );
      }
    }

    const res = await atomicWriteFile(absolutePath, payload, { createDirs });
    return { path: rel, size: res.size, hash: res.hash, ok: true };
  }

  async editFile(mount, relativePath, edits, { expectedHash } = {}) {
    const { absolutePath, relativePath: rel } = await WorkspaceSecurityGuard.resolveAndValidate(
      mount,
      relativePath,
      'edit'
    );
    if (!fs.existsSync(absolutePath)) {
      throw new WorkspaceError(`Cannot edit "${rel}": file does not exist.`, {
        code: 'FILE_NOT_FOUND',
        statusCode: 404,
      });
    }
    const existingBuf = await fsp.readFile(absolutePath);
    if (isBinaryBuffer(existingBuf, absolutePath)) {
      throw new WorkspaceError(`Cannot apply text edits to binary file "${rel}".`, {
        code: 'BINARY_FILE',
        statusCode: 400,
      });
    }
    const currentHash = sha256Hex(existingBuf);
    if (expectedHash && currentHash !== expectedHash) {
      throw new WorkspaceError(
        `Stale file hash for "${rel}". Expected ${expectedHash.slice(0, 12)}, found ${currentHash.slice(0, 12)}. Re-read the file before editing.`,
        {
          code: 'STALE_FILE_HASH',
          statusCode: 409,
          details: { relativePath: rel, expectedHash, currentHash },
        }
      );
    }

    const beforeText = existingBuf.toString('utf8');
    const afterText = applyEditsInMemory(beforeText, edits, rel);
    WorkspaceSecurityGuard.validateWriteSize(afterText);
    const res = await atomicWriteFile(absolutePath, afterText, { createDirs: false });
    return {
      path: rel,
      beforeHash: currentHash,
      hash: res.hash,
      size: res.size,
      ok: true,
    };
  }

  async mkdir(mount, relativePath, { recursive = true } = {}) {
    const { absolutePath, relativePath: rel } = await WorkspaceSecurityGuard.resolveAndValidate(
      mount,
      relativePath,
      'mkdir'
    );
    await fsp.mkdir(absolutePath, { recursive });
    return { path: rel, ok: true };
  }

  async move(mount, fromRelativePath, toRelativePath) {
    const from = await WorkspaceSecurityGuard.resolveAndValidate(mount, fromRelativePath, 'move');
    const to = await WorkspaceSecurityGuard.resolveAndValidate(mount, toRelativePath, 'move');
    if (!fs.existsSync(from.absolutePath)) {
      throw new WorkspaceError(`Source "${from.relativePath}" does not exist.`, {
        code: 'FILE_NOT_FOUND',
        statusCode: 404,
      });
    }
    await fsp.mkdir(path.dirname(to.absolutePath), { recursive: true });
    await renameWithWindowsRetry(from.absolutePath, to.absolutePath);
    return { from: from.relativePath, to: to.relativePath, ok: true };
  }

  async copy(mount, fromRelativePath, toRelativePath) {
    const from = await WorkspaceSecurityGuard.resolveAndValidate(mount, fromRelativePath, 'copy');
    const to = await WorkspaceSecurityGuard.resolveAndValidate(mount, toRelativePath, 'copy');
    if (!fs.existsSync(from.absolutePath)) {
      throw new WorkspaceError(`Source "${from.relativePath}" does not exist.`, {
        code: 'FILE_NOT_FOUND',
        statusCode: 404,
      });
    }
    await fsp.mkdir(path.dirname(to.absolutePath), { recursive: true });
    await fsp.cp(from.absolutePath, to.absolutePath, { recursive: true });
    return { from: from.relativePath, to: to.relativePath, ok: true };
  }

  async delete(mount, relativePath, { recursive = false, toTrash = true, changeId = null } = {}) {
    const { absolutePath, relativePath: rel } = await WorkspaceSecurityGuard.resolveAndValidate(
      mount,
      relativePath,
      'delete'
    );
    if (rel === '.') {
      throw new WorkspaceError('Refusing to delete the mounted workspace root folder itself.', {
        code: 'ROOT_DELETE_BLOCKED',
        statusCode: 403,
      });
    }
    if (!fs.existsSync(absolutePath)) {
      return { path: rel, deleted: false, trashPath: null, ok: true };
    }

    const st = await fsp.lstat(absolutePath);
    if (st.isDirectory() && !recursive) {
      const items = await fsp.readdir(absolutePath);
      if (items.length > 0) {
        throw new WorkspaceError(`Directory "${rel}" is not empty. Set recursive=true to delete.`, {
          code: 'DIR_NOT_EMPTY',
          statusCode: 409,
        });
      }
    }

    if (toTrash) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const id = changeId || randomUUID().slice(0, 8);
      const trashAbs = path.join(mount.rootPath, '.evoharness-trash', `${stamp}_${id}`, rel.split('/').join(path.sep));
      await fsp.mkdir(path.dirname(trashAbs), { recursive: true });
      await renameWithWindowsRetry(absolutePath, trashAbs);
      return { path: rel, deleted: true, toTrash: true, trashPath: trashAbs, ok: true };
    }

    if (st.isDirectory()) {
      await fsp.rm(absolutePath, { recursive: true, force: true });
    } else {
      await fsp.unlink(absolutePath);
    }
    return { path: rel, deleted: true, toTrash: false, trashPath: null, ok: true };
  }
}
