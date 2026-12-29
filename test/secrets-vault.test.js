import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  classifyLicense,
  computeMaintenanceHealth,
  MarketplaceListingSchema,
  SecurityScanReportSchema,
  InstalledCapabilitySchema,
  CapabilityGapSchema,
} from '../src/marketplace-schemas.js';

import {
  createSecretsVault,
  maskSecret,
  LLM_PROVIDERS,
  API_KEY_PRESETS,
} from '../src/secrets-vault.js';

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

describe('marketplace-schemas.js', () => {
  it('classifies permissive, copyleft, commercial_restricted, and unknown licenses', () => {
    assert.equal(classifyLicense('MIT').riskTier, 'permissive');
    assert.equal(classifyLicense('Apache-2.0').riskTier, 'permissive');
    assert.equal(classifyLicense('BSD-3-Clause').riskTier, 'permissive');
    assert.equal(classifyLicense('GPL-3.0').riskTier, 'copyleft');
    assert.equal(classifyLicense('AGPL-3.0').riskTier, 'copyleft');
    assert.equal(classifyLicense('SSPL-1.0').riskTier, 'commercial_restricted');
    assert.equal(classifyLicense('BSL-1.1').riskTier, 'commercial_restricted');
    assert.equal(classifyLicense('').riskTier, 'unknown');
    assert.equal(classifyLicense('NOASSERTION').riskTier, 'unknown');
  });

  it('computes maintenance health from archived flag and commit/update recency', () => {
    const now = new Date();
    const tenDaysAgo = new Date(now.getTime() - 10 * 86400_000).toISOString();
    const ninetyDaysAgo = new Date(now.getTime() - 90 * 86400_000).toISOString();
    const yearAgo = new Date(now.getTime() - 365 * 86400_000).toISOString();

    assert.equal(computeMaintenanceHealth({ archived: true, lastCommitAt: tenDaysAgo }), 'archived');
    assert.equal(computeMaintenanceHealth({ archived: false, lastCommitAt: tenDaysAgo }), 'active');
    assert.equal(computeMaintenanceHealth({ archived: false, updatedAt: ninetyDaysAgo }), 'maintained');
    assert.equal(computeMaintenanceHealth({ archived: false, updatedAt: yearAgo }), 'stale');
  });

  it('validates MarketplaceListing, SecurityScanReport, InstalledCapability, and CapabilityGap', () => {
    const listing = MarketplaceListingSchema.parse({
      id: 'gh:modelcontextprotocol/servers',
      externalId: 'modelcontextprotocol/servers',
      connectorId: 'github',
      name: 'MCP Servers',
      capabilityType: 'mcp_server',
    });
    assert.equal(listing.capabilityType, 'mcp_server');

    const scan = SecurityScanReportSchema.parse({ riskLevel: 'low' });
    assert.equal(scan.blockedAutoExec, true);

    const installed = InstalledCapabilitySchema.parse({
      id: 'cap-1',
      name: 'Brave Search',
      capabilityType: 'mcp_server',
    });
    assert.equal(installed.status, 'untested');

    const gap = CapabilityGapSchema.parse({
      gapId: 'gap-web',
      domain: 'web_search',
      preferredType: 'mcp_server',
      whyNeeded: 'Task requires live web search',
    });
    assert.equal(gap.domain, 'web_search');
  });
});

describe('secrets-vault.js', () => {
  it('encrypts secrets at rest with AES-256-GCM and never writes plaintext to disk or logs', () => {
    const tmp = makeTmpDir('harness-vault-');
    const vaultPath = path.join(tmp, 'secrets.vault.enc.json');
    const masterKeyPath = path.join(tmp, '.vault-master.key');
    const auditLogPath = path.join(tmp, 'logs', 'audit.jsonl');

    const vault = createSecretsVault({ vaultPath, masterKeyPath, auditLogPath });
    const rawOpenAi = 'sk-proj-supersecret-1234567890-xyz99';
    const rawTavily = 'tvly-secret-abcdef1234567890-8x9Q';

    const llmMeta = vault.setLlmKey({
      providerId: 'openai',
      apiKey: rawOpenAi,
      isDefault: true,
    });
    assert.equal(llmMeta.configured, true);
    assert.equal(llmMeta.maskedPreview, maskSecret(rawOpenAi));
    assert.ok(!JSON.stringify(llmMeta).includes(rawOpenAi));

    const apiMeta = vault.setApiKey({
      keyName: 'TAVILY_API_KEY',
      value: rawTavily,
      description: 'Tavily search',
      capabilityId: 'mcp-tavily',
      approved: true,
    });
    assert.equal(apiMeta.maskedPreview, maskSecret(rawTavily));
    assert.ok(!JSON.stringify(apiMeta).includes(rawTavily));

    // Verify encrypted file on disk does NOT contain plaintext
    const diskVault = fs.readFileSync(vaultPath, 'utf8');
    assert.ok(diskVault.includes('aes-256-gcm'));
    assert.ok(!diskVault.includes(rawOpenAi));
    assert.ok(!diskVault.includes(rawTavily));

    // Verify audit log does NOT contain plaintext
    const diskAudit = fs.readFileSync(auditLogPath, 'utf8');
    assert.ok(!diskAudit.includes(rawOpenAi));
    assert.ok(!diskAudit.includes(rawTavily));

    // Verify redactVaultSecrets scrubs stored secrets from arbitrary strings/objects
    const scrubbed = vault.redactVaultSecrets({ msg: `leaked ${rawOpenAi} and ${rawTavily}` });
    assert.ok(!scrubbed.msg.includes(rawOpenAi));
    assert.ok(!scrubbed.msg.includes(rawTavily));
    assert.ok(scrubbed.msg.includes('[REDACTED]'));
  });

  it('enforces approval-gated binding, scoped env isolation, and badge summary', () => {
    const tmp = makeTmpDir('harness-vault-scope-');
    const vault = createSecretsVault({
      vaultPath: path.join(tmp, 'secrets.vault.enc.json'),
      masterKeyPath: path.join(tmp, '.vault-master.key'),
      auditLogPath: path.join(tmp, 'logs', 'audit.jsonl'),
    });

    assert.ok(Object.keys(LLM_PROVIDERS).length >= 8);
    assert.ok(API_KEY_PRESETS.some((p) => p.keyName === 'GITHUB_TOKEN'));

    assert.throws(
      () =>
        vault.setApiKey({
          keyName: 'GITHUB_TOKEN',
          value: 'ghp_1234567890abcdefghij1234567890',
          capabilityId: 'cap-github',
          approved: false,
        }),
      /Explicit human approval/
    );

    vault.setApiKey({
      keyName: 'GITHUB_TOKEN',
      value: 'ghp_1234567890abcdefghij1234567890',
      approved: false,
    });
    vault.setApiKey({
      keyName: 'BRAVE_API_KEY',
      value: 'brv-secret-key-999999',
      approved: false,
    });

    assert.throws(
      () => vault.bindKeyToCapability({ keyName: 'GITHUB_TOKEN', capabilityId: 'cap-github', approved: false }),
      /Explicit human approval/
    );

    vault.bindKeyToCapability({ keyName: 'GITHUB_TOKEN', capabilityId: 'cap-github', approved: true });

    // Scoped env must ONLY return keys bound to cap-github AND in allowedKeyNames
    const envGithub = vault.getScopedEnv('cap-github', ['GITHUB_TOKEN', 'BRAVE_API_KEY']);
    assert.deepEqual(envGithub, { GITHUB_TOKEN: 'ghp_1234567890abcdefghij1234567890' });

    const envOther = vault.getScopedEnv('cap-other', ['GITHUB_TOKEN', 'BRAVE_API_KEY']);
    assert.deepEqual(envOther, {});

    vault.unbindCapability('cap-github');
    assert.deepEqual(vault.getScopedEnv('cap-github', ['GITHUB_TOKEN']), {});

    const badge = vault.getVaultBadgeSummary();
    assert.equal(badge.configuredApiCount, 2);
    assert.equal(badge.configuredLlmCount, 0);
  });

  it('tests LLM provider keys with honest valid, invalid, and rate_limited statuses', async () => {
    const tmp = makeTmpDir('harness-vault-test-');
    let nextStatus = 200;
    const vault = createSecretsVault({
      vaultPath: path.join(tmp, 'secrets.vault.enc.json'),
      masterKeyPath: path.join(tmp, '.vault-master.key'),
      auditLogPath: path.join(tmp, 'logs', 'audit.jsonl'),
      fetchImpl: async () => ({ status: nextStatus, ok: nextStatus >= 200 && nextStatus < 300 }),
    });

    vault.setLlmKey({ providerId: 'openai', apiKey: 'sk-test-valid-1234567890', isDefault: true });
    const resValid = await vault.testLlmKey('openai');
    assert.equal(resValid.status, 'valid');
    assert.ok(resValid.lastVerifiedAt);

    nextStatus = 429;
    const resRate = await vault.testLlmKey('openai');
    assert.equal(resRate.status, 'rate_limited');

    nextStatus = 401;
    const resInvalid = await vault.testLlmKey('openai');
    assert.equal(resInvalid.status, 'invalid');

    const del = vault.deleteLlmKey('openai');
    assert.equal(del.deleted, true);
  });
});
