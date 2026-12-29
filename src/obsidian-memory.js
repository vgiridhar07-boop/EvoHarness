import fs from 'node:fs';
import path from 'node:path';
import { logAuditEvent, redactSecrets, scanUntrustedInput } from './security.js';

export const VAULT_FOLDERS = Object.freeze([
  '01-Tasks',
  '02-Strategies',
  '03-Skills',
  '04-Telemetry',
  '05-Evolution',
  '06-Lessons',
]);

export const EPISTEMIC_STATUSES = Object.freeze(['unverified', 'verified', 'rejected']);

const DEFAULT_BASE_VIEWS = {
  '01-Tasks/Tasks.base': `filters: 'file.inFolder("01-Tasks")'
properties:
  note.status:
    displayName: "Status"
  note.risk:
    displayName: "Risk"
  note.updated:
    displayName: "Updated"
views:
  - type: table
    name: "All Tasks"
    sort:
      - property: updated
        direction: DESC
    order:
      - file.name
      - status
      - risk
      - updated
`,
  '05-Evolution/Evolution.base': `filters: 'file.inFolder("05-Evolution")'
properties:
  note.status:
    displayName: "Epistemic Status"
  note.candidate_id:
    displayName: "Candidate"
  note.score_delta:
    displayName: "Score Delta"
  note.approved_by:
    displayName: "Approved By"
views:
  - type: table
    name: "Evolution Candidates"
    sort:
      - property: updated
        direction: DESC
    order:
      - file.name
      - candidate_id
      - status
      - score_delta
      - approved_by
`,
  '06-Lessons/Lessons.base': `filters: 'file.inFolder("06-Lessons")'
properties:
  note.status:
    displayName: "Epistemic Status"
  note.source:
    displayName: "Source"
  note.updated:
    displayName: "Updated"
views:
  - type: table
    name: "Verified Lessons"
    filters: 'status == "verified"'
    sort:
      - property: updated
        direction: DESC
    order:
      - file.name
      - status
      - source
      - updated
`,
};

export function formatWikilink(target, alias) {
  const cleanTarget = String(target).replace(/\.md$/i, '').trim();
  return alias ? `[[${cleanTarget}|${alias}]]` : `[[${cleanTarget}]]`;
}

export function extractWikilinks(markdown) {
  if (typeof markdown !== 'string') return [];
  const matches = [];
  const regex = /(?<!!)\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]/g;
  let match;
  while ((match = regex.exec(markdown)) !== null) {
    matches.push({
      target: match[1].trim(),
      alias: match[2] ? match[2].trim() : null,
    });
  }
  return matches;
}

export function formatCallout(type = 'note', body = '', title = '') {
  const safeType = String(type || 'note').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const header = title ? `> [!${safeType}] ${title}` : `> [!${safeType}]`;
  const lines = String(body)
    .split(/\r?\n/)
    .map((line) => (line.length > 0 ? `> ${line}` : '>'));
  return [header, ...lines].join('\n');
}

function serializeYamlValue(value, indent = 0) {
  const pad = ' '.repeat(indent);
  if (Array.isArray(value)) {
    if (value.length === 0) return ' []';
    return `\n${value.map((item) => `${pad}  - ${formatScalar(item)}`).join('\n')}`;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value);
    if (entries.length === 0) return ' {}';
    return `\n${entries
      .map(([k, v]) => `${pad}  ${k}:${serializeYamlValue(v, indent + 2)}`)
      .join('\n')}`;
  }
  return ` ${formatScalar(value)}`;
}

function formatScalar(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  const str = String(value);
  if (/[:#[\]{}&*!|>'"%@`\n]/.test(str) || str.trim() !== str || str === '') {
    return JSON.stringify(str);
  }
  return str;
}

export function serializeFrontmatter(properties = {}) {
  const lines = ['---'];
  for (const [key, value] of Object.entries(properties)) {
    if (value === undefined) continue;
    lines.push(`${key}:${serializeYamlValue(value, 0)}`);
  }
  lines.push('---');
  return lines.join('\n');
}

function parseScalar(raw) {
  const trimmed = raw.trim();
  if (trimmed === 'null' || trimmed === '~' || trimmed === '') return null;
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if (trimmed === '[]') return [];
  if (trimmed === '{}') return {};
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    try {
      return trimmed.startsWith('"') ? JSON.parse(trimmed) : trimmed.slice(1, -1);
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}

export function parseFrontmatter(markdown) {
  if (typeof markdown !== 'string') {
    return { frontmatter: {}, body: '' };
  }
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { frontmatter: {}, body: markdown };
  }

  const yamlBlock = match[1];
  const body = match[2];
  const frontmatter = {};
  const lines = yamlBlock.split(/\r?\n/);
  let currentKey = null;

  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const listItem = line.match(/^\s+-\s+(.*)$/);
    if (listItem && currentKey) {
      if (!Array.isArray(frontmatter[currentKey])) {
        frontmatter[currentKey] = [];
      }
      frontmatter[currentKey].push(parseScalar(listItem[1]));
      continue;
    }
    const kv = line.match(/^([A-Za-z0-9_.-]+):\s*(.*)$/);
    if (kv) {
      const [, key, rawVal] = kv;
      currentKey = key;
      frontmatter[key] = rawVal === '' ? [] : parseScalar(rawVal);
    }
  }

  return { frontmatter, body };
}

export function hasVerificationProof(proof = {}) {
  if (!proof || typeof proof !== 'object') return false;
  const { verification, humanApproval } = proof;
  const testAndAuditVerified = Boolean(
    verification &&
      verification.testPassed === true &&
      (verification.auditPassed === true || (typeof verification.auditScore === 'number' && verification.auditScore >= 0.7))
  );
  const humanApproved = Boolean(
    humanApproval &&
      humanApproval.approved === true &&
      typeof humanApproval.approvedBy === 'string' &&
      humanApproval.approvedBy.trim().length > 0
  );
  return testAndAuditVerified || humanApproved;
}

function normalizeNotePath(notePath) {
  const cleaned = String(notePath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..')) {
    throw new Error(`Invalid vault note path: "${notePath}"`);
  }
  return cleaned.endsWith('.md') || cleaned.endsWith('.base') ? cleaned : `${cleaned}.md`;
}

export class ObsidianMemory {
  constructor(options = {}) {
    this.vaultPath = path.resolve(options.vaultPath || process.env.OBSIDIAN_VAULT_PATH || './vault');
    this.restUrl = (options.restUrl ?? process.env.OBSIDIAN_REST_URL ?? '').replace(/\/+$/, '');
    this.restApiKey = options.restApiKey ?? process.env.OBSIDIAN_REST_API_KEY ?? '';
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
    this.auditLogPath = options.auditLogPath || 'logs/audit.jsonl';
    this.lastBackendUsed = 'filesystem';
  }

  hasRestConfig() {
    return Boolean(this.restUrl && this.restApiKey && typeof this.fetchImpl === 'function');
  }

  async isRestAvailable() {
    if (!this.hasRestConfig()) return false;
    try {
      const res = await this.fetchImpl(`${this.restUrl}/`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${this.restApiKey}` },
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async _restRequest(method, notePath, body = null) {
    if (!this.hasRestConfig()) return null;
    const encodedPath = notePath
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const url = `${this.restUrl}/vault/${encodedPath}`;
    const headers = {
      Authorization: `Bearer ${this.restApiKey}`,
    };
    if (body !== null) {
      headers['Content-Type'] = 'text/markdown';
    }
    const res = await this.fetchImpl(url, {
      method,
      headers,
      body,
    });
    if (!res.ok) {
      const err = new Error(`Obsidian REST ${method} ${notePath} failed with ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return method === 'GET' ? await res.text() : true;
  }

  initVault() {
    fs.mkdirSync(this.vaultPath, { recursive: true });
    for (const folder of VAULT_FOLDERS) {
      fs.mkdirSync(path.join(this.vaultPath, folder), { recursive: true });
    }
    for (const [relPath, content] of Object.entries(DEFAULT_BASE_VIEWS)) {
      const fullPath = path.join(this.vaultPath, relPath);
      if (!fs.existsSync(fullPath)) {
        fs.writeFileSync(fullPath, content, 'utf8');
      }
    }
    return this.vaultPath;
  }

  ensureBaseView(relPath, yamlContent) {
    this.initVault();
    const normalized = normalizeNotePath(relPath);
    if (!normalized.endsWith('.base')) {
      throw new Error(`Base view path must end with .base: ${relPath}`);
    }
    const fullPath = path.join(this.vaultPath, normalized);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, yamlContent, 'utf8');
    return fullPath;
  }

  _resolveFsPath(notePath) {
    const normalized = normalizeNotePath(notePath);
    const fullPath = path.resolve(this.vaultPath, normalized);
    const vaultRoot = path.resolve(this.vaultPath);
    if (!fullPath.startsWith(vaultRoot + path.sep) && fullPath !== vaultRoot) {
      throw new Error(`Path escapes vault root: ${notePath}`);
    }
    return { normalized, fullPath };
  }

  async writeNote(notePath, options = {}) {
    this.initVault();
    const { normalized, fullPath } = this._resolveFsPath(notePath);
    const now = new Date().toISOString();

    const requestedStatus = options.frontmatter?.status || options.status || 'unverified';
    if (!EPISTEMIC_STATUSES.includes(requestedStatus)) {
      throw new Error(`Invalid epistemic status "${requestedStatus}". Allowed: ${EPISTEMIC_STATUSES.join(', ')}`);
    }

    if (requestedStatus === 'verified' && !hasVerificationProof(options.proof)) {
      logAuditEvent(
        {
          eventType: 'epistemic_hygiene_blocked',
          notePath: normalized,
          attemptedStatus: 'verified',
          reason: 'Missing test/audit verification or human approval',
        },
        this.auditLogPath
      );
      throw new Error(
        `Epistemic hygiene violation: cannot write "${normalized}" as verified without test/audit verification or human approval`
      );
    }

    const rawBody = typeof options.body === 'string' ? options.body : '';
    const scan = scanUntrustedInput(rawBody);
    const safeBody = redactSecrets(rawBody);
    const safeFrontmatter = redactSecrets({
      title: options.title || path.basename(normalized, '.md'),
      status: requestedStatus,
      created: options.frontmatter?.created || now,
      updated: now,
      tags: options.tags || options.frontmatter?.tags || [],
      ...options.frontmatter,
    });
    safeFrontmatter.status = requestedStatus;
    safeFrontmatter.updated = now;

    if (!scan.safe) {
      safeFrontmatter.injection_warning = scan.riskLevel;
    }

    const markdown = `${serializeFrontmatter(safeFrontmatter)}\n\n${safeBody.trimStart()}\n`;

    // Always persist deterministically to filesystem vault; also sync via REST if available.
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, markdown, 'utf8');
    this.lastBackendUsed = 'filesystem';

    if (this.hasRestConfig()) {
      try {
        await this._restRequest('PUT', normalized, markdown);
        this.lastBackendUsed = 'rest+filesystem';
      } catch {
        this.lastBackendUsed = 'filesystem';
      }
    }

    return {
      path: normalized,
      fullPath,
      backend: this.lastBackendUsed,
      frontmatter: safeFrontmatter,
      body: safeBody,
      wikilinks: extractWikilinks(safeBody),
    };
  }

  async readNote(notePath) {
    const { normalized, fullPath } = this._resolveFsPath(notePath);
    let raw = null;

    if (this.hasRestConfig()) {
      try {
        raw = await this._restRequest('GET', normalized);
        this.lastBackendUsed = 'rest';
      } catch {
        raw = null;
      }
    }

    if (raw === null) {
      if (!fs.existsSync(fullPath)) {
        return null;
      }
      raw = fs.readFileSync(fullPath, 'utf8');
      this.lastBackendUsed = 'filesystem';
    }

    const { frontmatter, body } = parseFrontmatter(raw);
    return {
      path: normalized,
      backend: this.lastBackendUsed,
      frontmatter,
      body,
      wikilinks: extractWikilinks(body),
      raw,
    };
  }

  async promoteNote(notePath, proof = {}) {
    const existing = await this.readNote(notePath);
    if (!existing) {
      throw new Error(`Note not found: ${notePath}`);
    }
    if (!hasVerificationProof(proof)) {
      logAuditEvent(
        {
          eventType: 'epistemic_promotion_denied',
          notePath: existing.path,
          reason: 'Insufficient verification or human approval',
        },
        this.auditLogPath
      );
      throw new Error(
        `Epistemic hygiene violation: cannot promote "${existing.path}" to verified without test/audit verification or human approval`
      );
    }

    const approvedBy = proof.humanApproval?.approvedBy || null;
    const verificationNote = proof.verification
      ? `Verified via tests=${Boolean(proof.verification.testPassed)}, auditScore=${proof.verification.auditScore ?? 'n/a'}`
      : `Approved by ${approvedBy}`;

    const updatedBody = `${existing.body.trimEnd()}\n\n${formatCallout('success', verificationNote, 'Verification')}`;
    const result = await this.writeNote(existing.path, {
      frontmatter: {
        ...existing.frontmatter,
        status: 'verified',
        verified_at: new Date().toISOString(),
        ...(approvedBy ? { approved_by: approvedBy } : {}),
      },
      body: updatedBody,
      proof,
    });

    logAuditEvent(
      {
        eventType: 'epistemic_note_promoted',
        notePath: existing.path,
        approvedBy,
      },
      this.auditLogPath
    );
    return result;
  }

  async rejectNote(notePath, reason = 'Failed verification') {
    const existing = await this.readNote(notePath);
    if (!existing) {
      throw new Error(`Note not found: ${notePath}`);
    }
    const safeReason = redactSecrets(String(reason));
    const updatedBody = `${existing.body.trimEnd()}\n\n${formatCallout('failure', safeReason, 'Rejected')}`;
    const result = await this.writeNote(existing.path, {
      frontmatter: {
        ...existing.frontmatter,
        status: 'rejected',
        rejected_reason: safeReason,
      },
      body: updatedBody,
    });
    logAuditEvent(
      {
        eventType: 'epistemic_note_rejected',
        notePath: existing.path,
        reason: safeReason,
      },
      this.auditLogPath
    );
    return result;
  }

  listNotes(folder = '') {
    this.initVault();
    const targetDir = folder ? path.join(this.vaultPath, folder) : this.vaultPath;
    if (!fs.existsSync(targetDir)) return [];
    const results = [];

    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.name.endsWith('.md')) {
          const rel = path.relative(this.vaultPath, full).replace(/\\/g, '/');
          results.push(rel);
        }
      }
    };
    walk(targetDir);
    return results.sort();
  }

  async queryMemory(query = '', options = {}) {
    const folders = options.folders || VAULT_FOLDERS;
    const statusFilter = options.status || null;
    const terms = String(query || '')
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    const matches = [];
    for (const folder of folders) {
      for (const relPath of this.listNotes(folder)) {
        const note = await this.readNote(relPath);
        if (!note) continue;
        if (statusFilter && note.frontmatter.status !== statusFilter) continue;
        const haystack = `${relPath}\n${JSON.stringify(note.frontmatter)}\n${note.body}`.toLowerCase();
        if (terms.length === 0 || terms.every((t) => haystack.includes(t))) {
          matches.push(note);
        }
      }
    }
    return matches;
  }
}

export function createMemoryReader(memory = new ObsidianMemory()) {
  return {
    query: (q, opts) => memory.queryMemory(q, opts),
    read: (p) => memory.readNote(p),
    list: (f) => memory.listNotes(f),
  };
}
