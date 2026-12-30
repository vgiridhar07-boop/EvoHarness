import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createModelManager } from '../src/model-manager.js';
import { createSecretsVault } from '../src/secrets-vault.js';

function makeTmp(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('Provider catalog exposes all 5 categories, live model fetching, and editable open-source models', async () => {
  const tmp = makeTmp('prov-cat-');
  try {
    const vault = createSecretsVault({
      vaultPath: path.join(tmp, 'secrets.enc.json'),
      masterKeyPath: path.join(tmp, '.master.key'),
      auditLogPath: path.join(tmp, 'audit.jsonl'),
      fetchImpl: async () => ({ ok: true, status: 200 }),
    });
    vault.setLlmKey({ providerId: 'google_gemini', apiKey: 'AIzaTestKey1234567890abcdef' });
    vault.setLlmKey({ providerId: 'xai', apiKey: 'xai-test-key-1234567890' });
    vault.setLlmKey({ providerId: 'anthropic', apiKey: 'sk-ant-test-key-1234567890' });

    const seenUrls = [];
    const manager = createModelManager({
      configPath: path.join(tmp, 'models.config.json'),
      usageLogPath: path.join(tmp, 'usage.jsonl'),
      auditLogPath: path.join(tmp, 'audit.jsonl'),
      secretsVault: vault,
      fetchImpl: async (url, init) => {
        seenUrls.push({ url, headers: init?.headers || {} });
        if (url.includes('generativelanguage.googleapis.com')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              models: [
                { name: 'models/gemini-2.5-pro-live', displayName: 'Gemini 2.5 Pro Live', supportedGenerationMethods: ['generateContent'], inputTokenLimit: 1000000 },
                { name: 'models/embedding-001', displayName: 'Embedding', supportedGenerationMethods: ['embedContent'] },
              ],
            }),
          };
        }
        if (url.includes('api.anthropic.com')) {
          assert.equal(init.headers['anthropic-version'], '2023-06-01');
          return {
            ok: true,
            status: 200,
            json: async () => ({ data: [{ id: 'claude-sonnet-4-live', display_name: 'Claude Sonnet 4 Live' }] }),
          };
        }
        if (url.includes('api.x.ai')) {
          return { ok: false, status: 401, json: async () => ({ error: { message: 'bad key' } }) };
        }
        throw new Error(`Unexpected ${url}`);
      },
    });

    const ov = manager.getProvidersOverview();
    assert.deepEqual(ov.categories.map((c) => c.id), ['google', 'xai', 'openai', 'anthropic', 'opensource']);
    assert.ok(ov.providers.some((p) => p.providerId === 'together'));
    assert.ok(ov.providers.some((p) => p.providerId === 'fireworks'));
    assert.ok(ov.providers.some((p) => p.providerId === 'deepinfra'));
    assert.ok(ov.providers.some((p) => p.providerId === 'huggingface'));

    const gLive = await manager.fetchLiveModels('google_gemini');
    assert.equal(gLive.ok, true);
    assert.equal(gLive.count, 1); // filtered out embedContent
    assert.equal(gLive.models[0].modelId, 'gemini-2.5-pro-live');

    const aLive = await manager.fetchLiveModels('anthropic');
    assert.equal(aLive.ok, true);
    assert.equal(aLive.models[0].modelId, 'claude-sonnet-4-live');

    const xFail = await manager.fetchLiveModels('xai');
    assert.equal(xFail.ok, false);
    assert.match(xFail.error, /401/);

    // Add, rename, edit modelId, favorite, hide custom open-source model
    const added = manager.addCustomModel({
      providerId: 'openrouter',
      name: 'Llama 3.3 70B',
      modelId: 'meta-llama/llama-3.3-70b-instruct',
      providerType: 'openai-compatible',
      baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
      tags: ['open-source'],
    });
    const updated = manager.updateCustomModel(added.id, {
      name: 'Llama 3.3 70B (Fast)',
      modelId: 'meta-llama/llama-3.3-70b-instruct:nitro',
      favorite: true,
      hidden: false,
    });
    assert.equal(updated.ok, true);
    assert.equal(updated.model.name, 'Llama 3.3 70B (Fast)');
    assert.equal(updated.model.modelId, 'meta-llama/llama-3.3-70b-instruct:nitro');
    assert.equal(updated.model.favorite, true);

    // Override display name of starter model without mutating API modelId
    manager.overrideModelDisplay({
      providerId: 'google_gemini',
      modelId: 'gemini-4-neon',
      displayName: 'Gemini Fast Alias',
      favorite: true,
    });
    const ov2 = manager.getProvidersOverview();
    const gProv = ov2.providers.find((p) => p.providerId === 'google_gemini');
    assert.equal(gProv.models.find((m) => m.modelId === 'gemini-4-neon').name, 'Gemini Fast Alias');
    assert.equal(gProv.models.some((m) => m.modelId === 'gemini-2.5-pro-live' && m.origin === 'live'), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Multi-profile sub-configurations CRUD, dedicated encrypted keys, fallback routing, and persistence', async () => {
  const tmp = makeTmp('prov-prof-');
  const configPath = path.join(tmp, 'models.config.json');
  const vaultPath = path.join(tmp, 'secrets.enc.json');
  const masterKeyPath = path.join(tmp, '.master.key');
  const auditLogPath = path.join(tmp, 'audit.jsonl');
  const dedicatedSecret = 'sk-ant-dedicated-profile-secret-99999';

  try {
    const vault = createSecretsVault({ vaultPath, masterKeyPath, auditLogPath });
    vault.setLlmKey({ providerId: 'openai', apiKey: 'sk-openai-fallback-key-123456' });

    const manager = createModelManager({
      configPath,
      usageLogPath: path.join(tmp, 'usage.jsonl'),
      auditLogPath,
      secretsVault: vault,
      fetchImpl: async (url, init) => {
        if (url.includes('api.anthropic.com')) {
          assert.equal(init.headers['x-api-key'], dedicatedSecret);
          return { ok: false, status: 429, json: async () => ({ error: { message: 'rate limited' } }) };
        }
        if (url.includes('api.openai.com')) {
          assert.equal(init.headers.Authorization, 'Bearer sk-openai-fallback-key-123456');
          const body = JSON.parse(init.body);
          assert.equal(body.model, 'gpt-4.1-mini');
          assert.equal(body.temperature, 0.2);
          return {
            ok: true,
            status: 200,
            json: async () => ({
              choices: [{ message: { content: 'Fallback response ok' } }],
              usage: { prompt_tokens: 10, completion_tokens: 5 },
            }),
          };
        }
        throw new Error(`Unexpected ${url}`);
      },
    });

    const fb = manager.createProfile({
      name: 'Budget Fallback',
      providerId: 'openai',
      modelId: 'gpt-4.1-mini',
      assignedRole: 'researcher',
      parameters: { temperature: 0.2, maxTokens: 1024 },
    });

    const primary = manager.createProfile({
      name: 'Primary Reasoning',
      providerId: 'anthropic',
      modelId: 'claude-sonnet-4-20250514',
      apiKeySource: 'dedicated',
      dedicatedApiKey: dedicatedSecret,
      fallbackProfileId: fb.id,
      assignedRole: 'orchestrator',
      isDefault: true,
    });

    // Dedicated secret MUST NOT be written plaintext to models.config.json
    const rawCfg = fs.readFileSync(configPath, 'utf8');
    assert.equal(rawCfg.includes(dedicatedSecret), false);
    assert.equal(primary.dedicatedKeyConfigured, true);
    assert.equal(JSON.stringify(primary).includes(dedicatedSecret), false);

    // Duplicate & edit & set default
    const dup = manager.duplicateProfile(fb.id);
    assert.equal(dup.ok, true);
    assert.match(dup.profile.name, /Copy/);

    // Routing through primary triggers 429 -> automatic fallback to fb!
    const chat = await manager.chatWithProfile({
      profileId: primary.id,
      messages: [{ role: 'user', content: 'ping' }],
    });
    assert.equal(chat.ok, true);
    assert.equal(chat.usedFallbackFrom, primary.id);
    assert.equal(chat.reply, 'Fallback response ok');

    // Persistence across fresh instance
    const reloaded = createModelManager({ configPath, usageLogPath: path.join(tmp, 'usage.jsonl'), auditLogPath, secretsVault: vault });
    assert.equal(reloaded.listProfiles().profiles.length, 3);
    assert.equal(reloaded.listProfiles().activeProfileId, primary.id);

    // Delete cleans up dedicated key and clears dangling fallback references
    reloaded.deleteProfile(fb.id);
    assert.equal(reloaded.resolveProfile({ profileId: primary.id }).fallbackProfileId, null);
    reloaded.deleteProfile(primary.id);
    assert.equal(vault.getProfileKey(primary.id), null);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
