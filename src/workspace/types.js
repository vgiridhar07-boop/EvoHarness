import { z } from 'zod';

export const WORKSPACE_ADAPTERS = Object.freeze(['node-fs', 'browser-fsa']);
export const PERMISSION_MODES = Object.freeze(['read-only', 'approve-edits', 'autonomous']);
export const WORKSPACE_STATUSES = Object.freeze(['connected', 'permission-required', 'disconnected']);
export const CHANGE_OPERATIONS = Object.freeze(['write', 'edit', 'mkdir', 'move', 'copy', 'delete']);
export const CHANGE_STATUSES = Object.freeze([
  'pending_approval',
  'approved',
  'applied',
  'rejected',
  'reverted',
  'failed',
]);

export const DEFAULT_IGNORE_PATTERNS = Object.freeze([
  'node_modules',
  '.git',
  'dist',
  '.next',
  '.evoharness-trash',
  '.evoharness',
  '__pycache__',
  '.venv',
]);

export const MAX_READ_BYTES = 262144; // 256 KB
export const MAX_READ_LINES = 500;
export const MAX_WRITE_BYTES = 5 * 1024 * 1024; // 5 MB
export const DEFAULT_LOCK_WAIT_MS = 10000;
export const DEFAULT_LOCK_TTL_MS = 30000;
export const DEFAULT_RPC_TIMEOUT_MS = 60000;

export const WorkspaceMountSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(255),
  adapter: z.enum(WORKSPACE_ADAPTERS),
  rootPath: z.string().min(1),
  permissionMode: z.enum(PERMISSION_MODES).default('approve-edits'),
  allowEnvAccess: z.boolean().default(false),
  allowDelete: z.boolean().default(true),
  ignorePatterns: z.array(z.string()).default([...DEFAULT_IGNORE_PATTERNS]),
  status: z.enum(WORKSPACE_STATUSES).default('connected'),
  ownerClientId: z.string().nullable().optional().default(null),
  createdAt: z.string(),
  lastAccessedAt: z.string(),
});

export const FileStatSchema = z.object({
  path: z.string(),
  name: z.string(),
  type: z.enum(['file', 'directory', 'symlink']),
  size: z.number().nonnegative(),
  mtimeMs: z.number().nonnegative(),
  hash: z.string().nullable().default(null),
  isBinary: z.boolean().default(false),
  mimeType: z.string().default('application/octet-stream'),
});

export const EditOperationSchema = z.object({
  oldText: z.string().min(1, 'oldText must be non-empty'),
  newText: z.string(),
  startLine: z.number().int().min(1).optional(),
  endLine: z.number().int().min(1).optional(),
});

export const ChangeRecordSchema = z.object({
  changeId: z.string().uuid(),
  workspaceId: z.string().min(1),
  runId: z.string().min(1),
  agentId: z.string().min(1),
  agentRole: z.string().min(1).default('agent'),
  operation: z.enum(CHANGE_OPERATIONS),
  relativePath: z.string().min(1),
  targetRelativePath: z.string().optional(),
  status: z.enum(CHANGE_STATUSES),
  beforeHash: z.string().nullable().default(null),
  afterHash: z.string().nullable().default(null),
  snapshotPath: z.string().nullable().default(null),
  trashPath: z.string().nullable().optional(),
  beforeExisted: z.boolean().default(false),
  beforeType: z.enum(['file', 'directory']).optional(),
  unifiedDiff: z.string().default(''),
  summary: z.string().default(''),
  rejectionReason: z.string().optional(),
  error: z.string().optional(),
  createdAt: z.string(),
  resolvedAt: z.string().nullable().default(null),
});

export class WorkspaceError extends Error {
  /**
   * @param {string} message
   * @param {object} [opts]
   * @param {string} [opts.code]
   * @param {number} [opts.statusCode]
   * @param {object} [opts.details]
   */
  constructor(message, { code = 'WORKSPACE_ERROR', statusCode = 400, details = null } = {}) {
    super(message);
    this.name = 'WorkspaceError';
    this.code = code;
    this.statusCode = statusCode;
    if (details) this.details = details;
  }
}

export function normalizeRelativePosix(relPath) {
  const raw = String(relPath ?? '').trim();
  if (!raw || raw === '.') return '.';
  return raw
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/\/+/g, '/')
    .replace(/\/+$/, '') || '.';
}
