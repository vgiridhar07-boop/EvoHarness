import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_HYDRATE_TTL_MS = 5_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 8_000;

function sha256(content) {
  return crypto.createHash('sha256').update(String(content ?? ''), 'utf8').digest('hex');
}

function isSafeRelativeNotePath(relPath) {
  const norm = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!norm || norm.includes('..') || path.isAbsolute(norm)) return false;
  return norm.endsWith('.md');
}

function walkMarkdownFiles(rootDir, baseDir = rootDir, out = new Map()) {
  if (!fs.existsSync(rootDir)) return out;
  for (const dirent of fs.readdirSync(rootDir, { withFileTypes: true })) {
    if (dirent.name.startsWith('.')) continue;
    const full = path.join(rootDir, dirent.name);
    if (dirent.isDirectory()) {
      walkMarkdownFiles(full, baseDir, out);
    } else if (dirent.isFile() && dirent.name.endsWith('.md')) {
      const rel = path.relative(baseDir, full).replace(/\\/g, '/');
      if (isSafeRelativeNotePath(rel)) {
        try {
          out.set(rel, fs.readFileSync(full, 'utf8'));
        } catch {
          // skip unreadable file
        }
      }
    }
  }
  return out;
}

/**
 * Derives a deterministic 32-byte vault master key when no explicit
 * EVOHARNESS_VAULT_KEY is set on serverless, using HMAC-SHA256 over the
 * server-only Supabase service role key so encrypted envelopes remain
 * decryptable across cold starts and Vercel instances.
 */
export function resolveServerlessVaultMasterKey(env = process.env) {
  if (env.EVOHARNESS_VAULT_KEY && String(env.EVOHARNESS_VAULT_KEY).trim()) {
    return String(env.EVOHARNESS_VAULT_KEY).trim();
  }
  if (env.HARNESS_VAULT_MASTER_KEY && String(env.HARNESS_VAULT_MASTER_KEY).trim()) {
    return String(env.HARNESS_VAULT_MASTER_KEY).trim();
  }
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY || '';
  if (serviceKey && String(serviceKey).trim()) {
    return crypto
      .createHmac('sha256', String(serviceKey).trim())
      .update('evoharness-vault-master-key-v1', 'utf8')
      .digest('hex');
  }
  return null;
}

/**
 * Zero-dependency Supabase PostgREST persistence adapter that mirrors
 * EvoHarness serverless state files and Obsidian notes into:
 *   - public.evoharness_state (key text pk, payload jsonb, updated_at timestamptz)
 *   - public.evoharness_notes (path text pk, content text, updated_at timestamptz)
 *
 * Strictly server-side: requires SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY).
 * Never uses the public anon/publishable key.
 */
export function createSupabaseStore(options = {}) {
  const supabaseUrl = String(
    options.supabaseUrl ?? process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
  ).trim().replace(/\/+$/, '');
  const serviceRoleKey = String(
    options.serviceRoleKey ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY ?? ''
  ).trim();
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const hydrateTtlMs = options.hydrateTtlMs ?? DEFAULT_HYDRATE_TTL_MS;
  const files = options.files || {}; // { stateKey: absoluteFilePath }
  const vaultDir = options.vaultDir ? path.resolve(options.vaultDir) : null;

  const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
  const enabled = Boolean(supabaseUrl && serviceRoleKey && typeof fetchImpl === 'function');

  // Last synced SHA-256 hashes to avoid redundant network writes/reads
  const syncedFileHashes = new Map(); // stateKey -> sha256
  const syncedNoteHashes = new Map(); // relPath -> sha256
  let hydrated = false;
  let lastHydratedAt = 0;
  let lastSyncedAt = null;
  let lastError = null;
  let hydrateInflight = null;
  let flushInflight = null;

  function authHeaders(extra = {}) {
    return {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
      ...extra,
    };
  }

  async function requestJson(restPath, init = {}) {
    const res = await fetchImpl(`${supabaseUrl}/rest/v1/${restPath}`, {
      ...init,
      headers: authHeaders(init.headers),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Supabase HTTP ${res.status} on ${restPath}: ${detail.slice(0, 180)}`);
    }
    const text = await res.text();
    return text.trim() ? JSON.parse(text) : null;
  }

  function writeFileIfChanged(absPath, content) {
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    if (fs.existsSync(absPath)) {
      const existing = fs.readFileSync(absPath, 'utf8');
      if (existing === content) return false;
    }
    fs.writeFileSync(absPath, content, { encoding: 'utf8', mode: 0o600 });
    return true;
  }

  async function hydrateAll({ force = false } = {}) {
    if (!enabled) return { ok: false, skipped: true, reason: 'supabase_not_configured' };
    if (!force && hydrated && Date.now() - lastHydratedAt < hydrateTtlMs) {
      return { ok: true, cached: true };
    }
    if (hydrateInflight) return hydrateInflight;

    hydrateInflight = (async () => {
      try {
        const stateRows = await requestJson('evoharness_state?select=key,payload,updated_at', { method: 'GET' });
        if (Array.isArray(stateRows)) {
          for (const row of stateRows) {
            const key = String(row?.key || '');
            const filePath = files[key];
            if (!filePath || row?.payload === undefined || row?.payload === null) continue;
            const serialized = `${JSON.stringify(row.payload, null, 2)}\n`;
            writeFileIfChanged(filePath, serialized);
            syncedFileHashes.set(key, sha256(serialized));
          }
        }

        if (vaultDir) {
          fs.mkdirSync(vaultDir, { recursive: true });
          const noteRows = await requestJson('evoharness_notes?select=path,content,updated_at', { method: 'GET' });
          if (Array.isArray(noteRows)) {
            for (const row of noteRows) {
              const relPath = String(row?.path || '').replace(/\\/g, '/').replace(/^\/+/, '');
              if (!isSafeRelativeNotePath(relPath) || typeof row?.content !== 'string') continue;
              const target = path.resolve(vaultDir, relPath);
              if (!target.startsWith(vaultDir + path.sep)) continue;
              writeFileIfChanged(target, row.content);
              syncedNoteHashes.set(relPath, sha256(row.content));
            }
          }
        }

        hydrated = true;
        lastHydratedAt = Date.now();
        lastSyncedAt = new Date().toISOString();
        lastError = null;
        return { ok: true, cached: false };
      } catch (err) {
        lastError = String(err?.message || err);
        return { ok: false, error: lastError };
      } finally {
        hydrateInflight = null;
      }
    })();

    return hydrateInflight;
  }

  async function flushDirty() {
    if (!enabled) return { ok: false, skipped: true, reason: 'supabase_not_configured' };
    if (flushInflight) return flushInflight;

    flushInflight = (async () => {
      let stateWrites = 0;
      let noteWrites = 0;
      let noteDeletes = 0;
      try {
        // 1. Sync changed JSON state files
        const stateBatch = [];
        for (const [key, filePath] of Object.entries(files)) {
          if (!fs.existsSync(filePath)) {
            if (syncedFileHashes.has(key)) {
              await requestJson(`evoharness_state?key=eq.${encodeURIComponent(key)}`, {
                method: 'DELETE',
              });
              syncedFileHashes.delete(key);
              stateWrites += 1;
            }
            continue;
          }
          const raw = fs.readFileSync(filePath, 'utf8');
          const hash = sha256(raw);
          if (syncedFileHashes.get(key) === hash) continue;
          let payload;
          try {
            payload = JSON.parse(raw);
          } catch {
            continue;
          }
          stateBatch.push({
            key,
            payload,
            updated_at: new Date().toISOString(),
            _hash: hash,
          });
        }

        if (stateBatch.length > 0) {
          const body = stateBatch.map(({ key, payload, updated_at }) => ({ key, payload, updated_at }));
          await requestJson('evoharness_state?on_conflict=key', {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: JSON.stringify(body),
          });
          for (const item of stateBatch) {
            syncedFileHashes.set(item.key, item._hash);
            stateWrites += 1;
          }
        }

        // 2. Sync changed / deleted Obsidian markdown notes
        if (vaultDir) {
          const diskNotes = walkMarkdownFiles(vaultDir);
          const noteBatch = [];
          for (const [relPath, content] of diskNotes.entries()) {
            const hash = sha256(content);
            if (syncedNoteHashes.get(relPath) === hash) continue;
            noteBatch.push({
              path: relPath,
              content,
              updated_at: new Date().toISOString(),
              _hash: hash,
            });
          }

          if (noteBatch.length > 0) {
            const body = noteBatch.map(({ path: notePath, content, updated_at }) => ({
              path: notePath,
              content,
              updated_at,
            }));
            await requestJson('evoharness_notes?on_conflict=path', {
              method: 'POST',
              headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
              body: JSON.stringify(body),
            });
            for (const item of noteBatch) {
              syncedNoteHashes.set(item.path, item._hash);
              noteWrites += 1;
            }
          }

          for (const oldPath of Array.from(syncedNoteHashes.keys())) {
            if (!diskNotes.has(oldPath)) {
              await requestJson(`evoharness_notes?path=eq.${encodeURIComponent(oldPath)}`, {
                method: 'DELETE',
              });
              syncedNoteHashes.delete(oldPath);
              noteDeletes += 1;
            }
          }
        }

        if (stateWrites > 0 || noteWrites > 0 || noteDeletes > 0) {
          lastSyncedAt = new Date().toISOString();
        }
        lastError = null;
        return { ok: true, stateWrites, noteWrites, noteDeletes };
      } catch (err) {
        lastError = String(err?.message || err);
        return { ok: false, error: lastError };
      } finally {
        flushInflight = null;
      }
    })();

    return flushInflight;
  }

  function getStatus() {
    return {
      mode: enabled ? 'supabase' : (isServerless ? 'ephemeral' : 'local'),
      configured: enabled,
      durable: enabled || !isServerless,
      hasUrl: Boolean(supabaseUrl),
      hasServiceRoleKey: Boolean(serviceRoleKey),
      lastSyncedAt,
      lastError,
    };
  }

  return {
    enabled,
    hydrateAll,
    flushDirty,
    getStatus,
  };
}
