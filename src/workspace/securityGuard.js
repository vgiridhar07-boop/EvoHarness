import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_IGNORE_PATTERNS,
  MAX_WRITE_BYTES,
  WorkspaceError,
  normalizeRelativePosix,
} from './types.js';

const IS_WIN = process.platform === 'win32';

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.tif', '.tiff',
  '.pdf', '.zip', '.tar', '.gz', '.bz2', '.xz', '.7z', '.rar',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.wasm', '.node',
  '.mp3', '.mp4', '.wav', '.ogg', '.flac', '.mov', '.avi', '.mkv', '.webm',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.sqlite', '.sqlite3', '.db', '.pyc', '.pyo', '.class', '.o', '.a',
]);

const MIME_BY_EXT = Object.freeze({
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.cjs': 'text/javascript',
  '.jsx': 'text/javascript',
  '.ts': 'text/typescript',
  '.tsx': 'text/typescript',
  '.json': 'application/json',
  '.md': 'text/markdown',
  '.txt': 'text/plain',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.xml': 'application/xml',
  '.yaml': 'application/yaml',
  '.yml': 'application/yaml',
  '.toml': 'application/toml',
  '.csv': 'text/csv',
  '.py': 'text/x-python',
  '.rs': 'text/x-rust',
  '.go': 'text/x-go',
  '.java': 'text/x-java',
  '.c': 'text/x-c',
  '.cpp': 'text/x-c++',
  '.h': 'text/x-c',
  '.sh': 'text/x-sh',
  '.ps1': 'text/x-powershell',
  '.sql': 'application/sql',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
});

const SENSITIVE_FILE_PATTERNS = [
  /^\.env$/i,
  /^\.env\..+$/i,
  /\.pem$/i,
  /\.key$/i,
  /^id_rsa(?:\..+)?$/i,
  /^id_ed25519(?:\..+)?$/i,
  /^id_ecdsa(?:\..+)?$/i,
  /^id_dsa(?:\..+)?$/i,
  /\.p12$/i,
  /\.pfx$/i,
];

const LOCKFILE_NAMES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
  'poetry.lock',
  'cargo.lock',
  'pipfile.lock',
  'composer.lock',
]);

function normForCompare(p) {
  const resolved = path.resolve(p);
  return IS_WIN ? resolved.toLowerCase() : resolved;
}

function isSubpathOrEqual(candidate, root) {
  const c = normForCompare(candidate);
  const r = normForCompare(root).replace(/[\\/]+$/, '');
  const rootWithSep = r + path.sep;
  if (c === r) return true;
  // Handle filesystem roots like C:\ or /
  if (r.endsWith(':')) return c.startsWith(r + path.sep);
  return c.startsWith(rootWithSep);
}

function escapeRegexChar(ch) {
  return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Converts a glob pattern to a RegExp supporting *, **, and ?.
 */
export function globToRegExp(pattern, { caseInsensitive = IS_WIN } = {}) {
  const p = String(pattern || '').replace(/\\/g, '/').trim();
  let regex = '^';
  for (let i = 0; i < p.length; i++) {
    const ch = p[i];
    if (ch === '*') {
      if (p[i + 1] === '*') {
        if (p[i + 2] === '/') {
          regex += '(?:.*/)?';
          i += 2;
        } else {
          regex += '.*';
          i += 1;
        }
      } else {
        regex += '[^/]*';
      }
    } else if (ch === '?') {
      regex += '[^/]';
    } else {
      regex += escapeRegexChar(ch);
    }
  }
  regex += '$';
  return new RegExp(regex, caseInsensitive ? 'i' : '');
}

export function inferMimeType(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase();
  return MIME_BY_EXT[ext] || (BINARY_EXTENSIONS.has(ext) ? 'application/octet-stream' : 'text/plain');
}

export function isBinaryExtension(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase();
  return BINARY_EXTENSIONS.has(ext);
}

export function isBinaryBuffer(buffer, filePath = '') {
  if (filePath && isBinaryExtension(filePath)) return true;
  if (!buffer || buffer.length === 0) return false;
  const sampleLen = Math.min(buffer.length, 8192);
  for (let i = 0; i < sampleLen; i++) {
    if (buffer[i] === 0) return true;
  }
  return false;
}

export function isSensitiveRelativePath(relPosix) {
  const base = path.posix.basename(normalizeRelativePosix(relPosix));
  return SENSITIVE_FILE_PATTERNS.some((re) => re.test(base));
}

export function isLockfileRelativePath(relPosix) {
  const base = path.posix.basename(normalizeRelativePosix(relPosix)).toLowerCase();
  return LOCKFILE_NAMES.has(base);
}

export function matchesAnyGlob(relPosix, globs = []) {
  const norm = normalizeRelativePosix(relPosix);
  if (!Array.isArray(globs) || globs.length === 0) return true;
  return globs.some((g) => {
    const clean = String(g || '').replace(/\\/g, '/').replace(/^\.\//, '');
    if (!clean) return false;
    return globToRegExp(clean).test(norm);
  });
}

function parseGitignoreLines(content) {
  const rules = [];
  for (const rawLine of String(content || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const negated = line.startsWith('!');
    let body = negated ? line.slice(1).trim() : line;
    if (!body) continue;
    const anchored = body.startsWith('/');
    if (anchored) body = body.slice(1);
    const dirOnly = body.endsWith('/');
    if (dirOnly) body = body.slice(0, -1);
    if (!body) continue;
    const hasSlash = body.includes('/');
    const globPattern = anchored || hasSlash
      ? (dirOnly ? `${body}/**` : body)
      : (dirOnly ? `**/${body}/**` : `**/${body}`);
    const dirExact = dirOnly ? (anchored || hasSlash ? body : `**/${body}`) : null;
    rules.push({
      negated,
      dirOnly,
      re: globToRegExp(globPattern),
      dirRe: dirExact ? globToRegExp(dirExact) : null,
      exactRe: !dirOnly && !hasSlash ? globToRegExp(`**/${body}/**`) : null,
    });
  }
  return rules;
}

export class WorkspaceSecurityGuard {
  /**
   * Validates that a folder path is safe to mount as a Node.js filesystem workspace root.
   * Rejects OS roots, system folders, and sensitive user credential directories.
   */
  static validateMountRoot(rawRootPath) {
    const raw = String(rawRootPath ?? '').trim();
    if (!raw) {
      throw new WorkspaceError('Workspace folder path is required.', { code: 'INVALID_PATH' });
    }
    if (raw.includes('\0')) {
      throw new WorkspaceError('Null bytes are not allowed in folder paths.', { code: 'NULL_BYTE_PATH' });
    }
    if (/^[a-zA-Z]+:\/\//.test(raw) && !raw.startsWith('file://')) {
      throw new WorkspaceError('Protocol URLs cannot be mounted as local folders.', { code: 'PROTOCOL_REJECTED' });
    }
    if (/^file:\/\//i.test(raw)) {
      throw new WorkspaceError('file:// protocol URLs are rejected; supply a plain folder path.', { code: 'PROTOCOL_REJECTED' });
    }
    if (/^\\\\/.test(raw) || /^\/\/[^/]/.test(raw)) {
      throw new WorkspaceError('Network UNC paths cannot be mounted.', { code: 'UNC_REJECTED' });
    }

    const resolved = path.resolve(raw);
    const norm = normForCompare(resolved);
    const trimmed = norm.replace(/[\\/]+$/, '');

    // Reject POSIX root "/" or Windows drive root "c:"
    if (!trimmed || trimmed === '/' || /^[a-z]:$/i.test(trimmed)) {
      throw new WorkspaceError(`Refusing to mount OS root "${resolved}". Choose a specific project folder.`, {
        code: 'SYSTEM_ROOT_BLOCKED',
        statusCode: 403,
      });
    }

    const home = normForCompare(os.homedir()).replace(/[\\/]+$/, '');
    const blockedPrefixes = IS_WIN
      ? [
          normForCompare('C:\\Windows'),
          normForCompare('C:\\Program Files'),
          normForCompare('C:\\Program Files (x86)'),
          normForCompare('C:\\ProgramData'),
          normForCompare(path.join(os.homedir(), '.ssh')),
          normForCompare(path.join(os.homedir(), '.aws')),
          normForCompare(path.join(os.homedir(), '.gnupg')),
        ]
      : [
          '/etc',
          '/usr',
          '/bin',
          '/sbin',
          '/System',
          '/Library',
          '/proc',
          '/sys',
          '/dev',
          path.join(home, '.ssh'),
          path.join(home, '.aws'),
          path.join(home, '.gnupg'),
        ];

    for (const blocked of blockedPrefixes) {
      const b = blocked.replace(/[\\/]+$/, '');
      if (trimmed === b || trimmed.startsWith(b + path.sep)) {
        throw new WorkspaceError(`Refusing to mount protected system/credential directory "${resolved}".`, {
          code: 'SYSTEM_PATH_BLOCKED',
          statusCode: 403,
        });
      }
    }

    // Refuse mounting the exact user home directory itself
    if (trimmed === home) {
      throw new WorkspaceError('Refusing to mount the entire user home directory. Choose a specific subfolder.', {
        code: 'SYSTEM_ROOT_BLOCKED',
        statusCode: 403,
      });
    }

    return resolved;
  }

  /**
   * Checks a relative path for syntax-level attacks (null bytes, protocols, UNC, ADS, absolute escapes).
   * Safe to run in both Node.js and browser contexts.
   */
  static validateRawRelativePath(relativePath) {
    const raw = String(relativePath ?? '').trim();
    if (!raw || raw === '.') return '.';

    if (raw.includes('\0')) {
      throw new WorkspaceError('Path rejected: contains null byte.', { code: 'NULL_BYTE_PATH', statusCode: 403 });
    }
    if (/^[a-zA-Z]{2,}:\/\//.test(raw) || /^file:/i.test(raw)) {
      throw new WorkspaceError('Path rejected: protocol prefixes are not allowed.', { code: 'PROTOCOL_REJECTED', statusCode: 403 });
    }
    if (/^\\\\/.test(raw) || /^\/\/[^/]/.test(raw)) {
      throw new WorkspaceError('Path rejected: UNC network paths are not allowed.', { code: 'UNC_REJECTED', statusCode: 403 });
    }
    // Reject Windows drive letters (e.g. C:\foo or C:foo) and Alternate Data Streams (file.txt:stream)
    if (/^[a-zA-Z]:/.test(raw)) {
      throw new WorkspaceError('Path rejected: absolute Windows drive paths are not allowed.', {
        code: 'PATH_ESCAPE',
        statusCode: 403,
      });
    }
    const colonIdx = raw.indexOf(':');
    if (colonIdx !== -1) {
      throw new WorkspaceError('Path rejected: Windows alternate data streams or colon syntax are not allowed.', {
        code: 'ADS_REJECTED',
        statusCode: 403,
      });
    }
    if (raw.startsWith('/') || raw.startsWith('\\')) {
      throw new WorkspaceError('Path rejected: absolute paths are not allowed; use relative paths.', {
        code: 'PATH_ESCAPE',
        statusCode: 403,
      });
    }

    const posix = normalizeRelativePosix(raw);
    const segments = posix.split('/');
    for (const seg of segments) {
      if (seg === '..') {
        throw new WorkspaceError('Path rejected: parent traversal ("..") escapes the workspace root.', {
          code: 'PATH_ESCAPE',
          statusCode: 403,
        });
      }
    }
    return posix;
  }

  /**
   * Resolves and validates a relative path against a mounted workspace root.
   * Enforces root confinement, symlink jail via fs.realpath, sensitive file blocks,
   * and protected internal write blocks (.git/objects|hooks|config, node_modules).
   *
   * @param {object} mount
   * @param {string} relativePath
   * @param {'read'|'write'|'edit'|'mkdir'|'move'|'copy'|'delete'|'stat'|'list'} operation
   * @returns {Promise<{ absolutePath: string, relativePath: string, rootRealPath: string }>}
   */
  static async resolveAndValidate(mount, relativePath = '.', operation = 'read') {
    if (!mount || !mount.rootPath) {
      throw new WorkspaceError('Invalid workspace mount.', { code: 'WORKSPACE_NOT_FOUND', statusCode: 404 });
    }

    const relPosix = WorkspaceSecurityGuard.validateRawRelativePath(relativePath);
    const rootResolved = path.resolve(mount.rootPath);

    let rootRealPath = rootResolved;
    if (mount.adapter === 'node-fs') {
      try {
        rootRealPath = await fsp.realpath(rootResolved);
      } catch (err) {
        if (err?.code === 'ENOENT') {
          throw new WorkspaceError(`Mounted folder no longer exists: "${rootResolved}".`, {
            code: 'WORKSPACE_DISCONNECTED',
            statusCode: 404,
          });
        }
        throw err;
      }
    }

    const candidate = relPosix === '.' ? rootResolved : path.resolve(rootResolved, relPosix.split('/').join(path.sep));
    if (!isSubpathOrEqual(candidate, rootResolved)) {
      throw new WorkspaceError(`Path "${relativePath}" escapes mounted workspace root.`, {
        code: 'PATH_ESCAPE',
        statusCode: 403,
      });
    }

    // Re-resolve symlinks on node-fs
    let finalAbsolute = candidate;
    if (mount.adapter === 'node-fs') {
      const candidateFromReal = relPosix === '.' ? rootRealPath : path.resolve(rootRealPath, relPosix.split('/').join(path.sep));
      // First check the target itself (even if symlink pointing out)
      try {
        const lstat = await fsp.lstat(candidateFromReal);
        if (lstat.isSymbolicLink() || operation !== 'write') {
          const targetReal = await fsp.realpath(candidateFromReal);
          if (!isSubpathOrEqual(targetReal, rootRealPath)) {
            throw new WorkspaceError(
              `Symlink target for "${relPosix}" escapes mounted workspace root and is blocked.`,
              { code: 'SYMLINK_ESCAPE', statusCode: 403 }
            );
          }
          finalAbsolute = targetReal;
        } else {
          finalAbsolute = candidateFromReal;
        }
      } catch (err) {
        if (err instanceof WorkspaceError) throw err;
        if (err?.code === 'ENOENT') {
          // Walk up to nearest existing parent directory and verify its realpath is inside root
          let parent = path.dirname(candidateFromReal);
          let walked = 0;
          while (walked < 64) {
            if (!isSubpathOrEqual(parent, rootRealPath)) {
              throw new WorkspaceError(`Path "${relativePath}" escapes mounted workspace root.`, {
                code: 'PATH_ESCAPE',
                statusCode: 403,
              });
            }
            try {
              const parentReal = await fsp.realpath(parent);
              if (!isSubpathOrEqual(parentReal, rootRealPath)) {
                throw new WorkspaceError(
                  `Parent directory symlink for "${relPosix}" escapes mounted workspace root.`,
                  { code: 'SYMLINK_ESCAPE', statusCode: 403 }
                );
              }
              const tail = path.relative(parent, candidateFromReal);
              finalAbsolute = tail ? path.resolve(parentReal, tail) : parentReal;
              break;
            } catch (pErr) {
              if (pErr instanceof WorkspaceError) throw pErr;
              if (pErr?.code !== 'ENOENT') throw pErr;
              const nextParent = path.dirname(parent);
              if (nextParent === parent) break;
              parent = nextParent;
              walked += 1;
            }
          }
        } else {
          throw err;
        }
      }

      if (!isSubpathOrEqual(finalAbsolute, rootRealPath)) {
        throw new WorkspaceError(`Path "${relativePath}" escapes mounted workspace root.`, {
          code: 'PATH_ESCAPE',
          statusCode: 403,
        });
      }
    }

    const isMutation = ['write', 'edit', 'mkdir', 'move', 'copy', 'delete'].includes(operation);

    // Block sensitive credential files unless explicitly allowed
    if (relPosix !== '.' && !mount.allowEnvAccess && isSensitiveRelativePath(relPosix)) {
      if (operation === 'read' || operation === 'write' || operation === 'edit' || operation === 'delete' || operation === 'move' || operation === 'copy') {
        throw new WorkspaceError(
          `Access to sensitive file "${relPosix}" is blocked (allowEnvAccess is disabled on this workspace).`,
          { code: 'SENSITIVE_FILE_BLOCKED', statusCode: 403 }
        );
      }
    }

    // Hard-block writes to .git internal metadata and node_modules
    if (isMutation && relPosix !== '.') {
      const lower = relPosix.toLowerCase();
      if (
        lower === '.git/config' ||
        lower === '.git/hooks' ||
        lower.startsWith('.git/hooks/') ||
        lower === '.git/objects' ||
        lower.startsWith('.git/objects/')
      ) {
        throw new WorkspaceError(
          `Mutations inside "${relPosix}" are blocked to protect Git repository integrity.`,
          { code: 'PROTECTED_GIT_PATH', statusCode: 403 }
        );
      }
      if (lower === 'node_modules' || lower.startsWith('node_modules/')) {
        throw new WorkspaceError(
          `Direct mutations inside node_modules ("${relPosix}") are blocked by default.`,
          { code: 'PROTECTED_PATH', statusCode: 403 }
        );
      }
      if (lower === '.evoharness-trash' || lower.startsWith('.evoharness-trash/')) {
        throw new WorkspaceError('Direct mutations inside .evoharness-trash are blocked.', {
          code: 'PROTECTED_PATH',
          statusCode: 403,
        });
      }
    }

    return {
      absolutePath: finalAbsolute,
      relativePath: relPosix,
      rootRealPath,
    };
  }

  /**
   * Validates write payload byte size.
   */
  static validateWriteSize(content) {
    const bytes = Buffer.byteLength(String(content ?? ''), 'utf8');
    if (bytes > MAX_WRITE_BYTES) {
      throw new WorkspaceError(
        `Write payload (${bytes} bytes) exceeds max allowed size (${MAX_WRITE_BYTES} bytes).`,
        { code: 'PAYLOAD_TOO_LARGE', statusCode: 413 }
      );
    }
    return bytes;
  }

  /**
   * Loads merged ignore matcher from default ignores, mount.ignorePatterns, and root .gitignore.
   */
  static async createIgnoreMatcher(mount, { respectGitignore = true } = {}) {
    const staticPatterns = new Set([
      ...DEFAULT_IGNORE_PATTERNS,
      ...(Array.isArray(mount?.ignorePatterns) ? mount.ignorePatterns : []),
    ]);
    let gitRules = [];

    if (respectGitignore && mount?.adapter === 'node-fs' && mount?.rootPath) {
      const giPath = path.join(mount.rootPath, '.gitignore');
      try {
        if (fs.existsSync(giPath)) {
          const content = await fsp.readFile(giPath, 'utf8');
          gitRules = parseGitignoreLines(content);
        }
      } catch {
        // Ignore unreadable .gitignore
      }
    }

    return (relPosix, isDir = false) => {
      const norm = normalizeRelativePosix(relPosix);
      if (norm === '.') return false;
      const parts = norm.split('/');
      for (const pat of staticPatterns) {
        const clean = String(pat || '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
        if (!clean) continue;
        if (!clean.includes('/') && !clean.includes('*')) {
          if (parts.some((p) => (IS_WIN ? p.toLowerCase() === clean.toLowerCase() : p === clean))) {
            return true;
          }
        } else if (globToRegExp(clean).test(norm) || globToRegExp(`**/${clean}`).test(norm)) {
          return true;
        }
      }
      if (gitRules.length > 0) {
        let ignored = false;
        for (const rule of gitRules) {
          const match =
            rule.re.test(norm) ||
            (isDir && rule.dirRe && rule.dirRe.test(norm)) ||
            (rule.exactRe && rule.exactRe.test(norm));
          if (match) ignored = !rule.negated;
        }
        return ignored;
      }
      return false;
    };
  }
}
