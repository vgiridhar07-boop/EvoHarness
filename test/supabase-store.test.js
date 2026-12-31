import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createSupabaseStore, resolveServerlessVaultMasterKey } from '../src/supabase-store.js';
import { createSecretsVault } from '../src/secrets-vault.js';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('resolveServerlessVaultMasterKey prioritizes explicit key and derives deterministic key from service role key', () => {
  const k1 = resolveServerlessVaultMasterKey({ SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test_1' });
  const k2 = resolveServerlessVaultMasterKey({ SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test_1' });
  const k3 = resolveServerlessVaultMasterKey({ SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test_2' });
  const explicit = resolveServerlessVaultMasterKey({
    EVOHARNESS_VAULT_KEY: 'explicit-key',
    SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test_1',
  });

  assert.equal(k1, k2);
  assert.notEqual(k1, k3);
  assert.equal(k1.length, 64);
  assert.equal(explicit, 'explicit-key');
  assert.equal(resolveServerlessVaultMasterKey({}), null);
});

test('createSupabaseStore flushes encrypted vault, configs, and notes, and hydrates cleanly across cold starts', async () => {
  const dbState = new Map();
  const dbNotes = new Map();
  const mockFetch = async (url, init = {}) => {
    const parsed = new URL(url);
    const table = parsed.pathname.split('/').pop();
    const method = (init.method || 'GET').toUpperCase();

    if (table === 'evoharness_state') {
      if (method === 'GET') {
        return new Response(JSON.stringify(Array.from(dbState.values())), { status: 200 });
      }
      if (method === 'POST') {
        const rows = JSON.parse(init.body);
        for (const row of rows) dbState.set(row.key, row);
        return new Response('', { status: 201 });
      }
      if (method === 'DELETE') {
        const keyEq = parsed.searchParams.get('key') || '';
        const key = decodeURIComponent(keyEq.replace(/^eq\./, ''));
        dbState.delete(key);
        return new Response('', { status: 204 });
      }
    }

    if (table === 'evoharness_notes') {
      if (method === 'GET') {
        return new Response(JSON.stringify(Array.from(dbNotes.values())), { status: 200 });
      }
      if (method === 'POST') {
        const rows = JSON.parse(init.body);
        for (const row of rows) dbNotes.set(row.path, row);
        return new Response('', { status: 201 });
      }
      if (method === 'DELETE') {
        const pathEq = parsed.searchParams.get('path') || '';
        const notePath = decodeURIComponent(pathEq.replace(/^eq\./, ''));
        dbNotes.delete(notePath);
        return new Response('', { status: 204 });
      }
    }

    return new Response('Not found', { status: 404 });
  };

  const serviceRoleKey = 'sb_secret_mock_service_role_key';
  const masterKey = resolveServerlessVaultMasterKey({ SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey });

  // Instance 1 (writes secret + config + note)
  const dir1 = makeTempDir('sb-inst1-');
  const dir2 = makeTempDir('sb-inst2-');
  try {
    const vaultFile1 = path.join(dir1, 'secrets.vault.enc.json');
    const modelsFile1 = path.join(dir1, 'models.config.json');
    const notesDir1 = path.join(dir1, 'vault');
    fs.mkdirSync(path.join(notesDir1, '04-Telemetry'), { recursive: true });

    const vault1 = createSecretsVault({
      vaultPath: vaultFile1,
      masterKeyPath: path.join(dir1, '.key'),
      auditLogPath: path.join(dir1, 'audit.jsonl'),
      masterKey,
    });
    vault1.setLlmKey({ providerId: 'openai', apiKey: 'sk-test-1234567890abcdef' });
    fs.writeFileSync(modelsFile1, JSON.stringify({ voiceConfig: { sttProvider: 'browser' } }), 'utf8');
    fs.writeFileSync(path.join(notesDir1, '04-Telemetry', 'hello.md'), '# Hello\nSaved note.', 'utf8');

    const store1 = createSupabaseStore({
      supabaseUrl: 'https://example.supabase.co',
      serviceRoleKey,
      fetchImpl: mockFetch,
      files: { secrets_vault: vaultFile1, models_config: modelsFile1 },
      vaultDir: notesDir1,
    });

    const flush1 = await store1.flushDirty();
    assert.equal(flush1.ok, true);
    assert.equal(flush1.stateWrites, 2);
    assert.equal(flush1.noteWrites, 1);

    // Ensure secret stored in DB is AES-256-GCM ciphertext, NOT plaintext
    const rawDbSecret = JSON.stringify(dbState.get('secrets_vault'));
    assert.equal(rawDbSecret.includes('sk-test-1234567890abcdef'), false);
    assert.equal(dbState.get('secrets_vault').payload.alg, 'aes-256-gcm');

    // Second flush with no changes does 0 writes
    const flushNoop = await store1.flushDirty();
    assert.equal(flushNoop.stateWrites, 0);
    assert.equal(flushNoop.noteWrites, 0);

    // Instance 2 (fresh cold start / empty /tmp)
    const vaultFile2 = path.join(dir2, 'secrets.vault.enc.json');
    const modelsFile2 = path.join(dir2, 'models.config.json');
    const notesDir2 = path.join(dir2, 'vault');
    const store2 = createSupabaseStore({
      supabaseUrl: 'https://example.supabase.co',
      serviceRoleKey,
      fetchImpl: mockFetch,
      files: { secrets_vault: vaultFile2, models_config: modelsFile2 },
      vaultDir: notesDir2,
    });

    const hyd = await store2.hydrateAll({ force: true });
    assert.equal(hyd.ok, true);
    assert.equal(hyd.cached, false);

    const vault2 = createSecretsVault({
      vaultPath: vaultFile2,
      masterKeyPath: path.join(dir2, '.key'),
      auditLogPath: path.join(dir2, 'audit.jsonl'),
      masterKey,
    });
    const cfg = vault2.getLlmRuntimeConfig('openai');
    assert.equal(cfg.apiKey, 'sk-test-1234567890abcdef');
    assert.deepEqual(JSON.parse(fs.readFileSync(modelsFile2, 'utf8')), { voiceConfig: { sttProvider: 'browser' } });
    assert.equal(fs.readFileSync(path.join(notesDir2, '04-Telemetry', 'hello.md'), 'utf8'), '# Hello\nSaved note.');
  } finally {
    fs.rmSync(dir1, { recursive: true, force: true });
    fs.rmSync(dir2, { recursive: true, force: true });
  }
});

test('createSupabaseStore rejects path traversal note paths during hydration', async () => {
  const dir = makeTempDir('sb-ssrf-');
  try {
    const store = createSupabaseStore({
      supabaseUrl: 'https://example.supabase.co',
      serviceRoleKey: 'sb_secret_mock',
      vaultDir: path.join(dir, 'vault'),
      fetchImpl: async (url) => {
        if (url.includes('evoharness_state')) return new Response('[]', { status: 200 });
        return new Response(
          JSON.stringify([{ path: '../escape.md', content: 'malicious' }]),
          { status: 200 }
        );
      },
    });
    const res = await store.hydrateAll({ force: true });
    assert.equal(res.ok, true);
    assert.equal(fs.existsSync(path.join(dir, 'escape.md')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
