import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createUiServer } from '../src/ui-server.js';
import { HarnessOrchestrator } from '../src/orchestrator.js';
import { ModelManager } from '../src/model-manager.js';
import { PluginStore } from '../src/plugin-store.js';
import { createSecretsVault } from '../src/secrets-vault.js';
import { ConnectorRegistry, CustomRegistryConnector } from '../src/registry-connectors.js';
import { createMarketplaceManager } from '../src/marketplace-manager.js';
import { createMarketplaceOrchestrator } from '../src/marketplace-orchestrator.js';
import { logAuditEvent } from '../src/security.js';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('ui-server serves Claude Code-inspired UI, encrypted vault, marketplace lifecycle, chat, models, and audit safely', async () => {
  const tmp = makeTempDir('harness-ui-');
  const vaultPath = path.join(tmp, 'vault');
  const auditLogPath = path.join(tmp, 'logs', 'audit.jsonl');
  const candidatesRoot = path.join(tmp, 'candidates');
  const modelsConfigPath = path.join(tmp, 'models.config.json');
  const usageLogPath = path.join(tmp, 'logs', 'usage.jsonl');
  const pluginsConfigPath = path.join(tmp, 'plugins.config.json');
  const installedDir = path.join(tmp, 'skills', 'installed');
  const secretsVaultPath = path.join(tmp, 'secrets.vault.enc.json');
  const masterKeyPath = path.join(tmp, '.vault-master.key');
  const marketplaceInstalledPath = path.join(tmp, 'marketplace.installed.json');
  const customRegDir = path.join(tmp, 'custom-reg');

  fs.mkdirSync(path.join(customRegDir, 'postgres-mcp'), { recursive: true });
  fs.writeFileSync(
    path.join(customRegDir, 'registry.json'),
    JSON.stringify({
      items: [
        {
          id: 'custom-reg:postgres-mcp',
          externalId: 'postgres-mcp',
          name: 'Postgres SQL MCP',
          description: 'Query Postgres SQL databases safely',
          capabilityType: 'mcp_server',
          sourceUrl: 'https://github.com/example/postgres-mcp',
          license: 'MIT',
          tags: ['sql', 'postgres', 'database'],
        },
      ],
    }),
    'utf8'
  );

  const prevGithub = process.env.GITHUB_TOKEN;
  const prevFirecrawl = process.env.FIRECRAWL_API_KEY;
  process.env.GITHUB_TOKEN = 'ghp_supersecret_test_value_1234567890';
  process.env.FIRECRAWL_API_KEY = 'fc-supersecret_test_value_1234567890';

  const secretsVault = createSecretsVault({
    vaultPath: secretsVaultPath,
    masterKeyPath,
    auditLogPath,
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ data: [] }) }),
  });

  const connectorRegistry = new ConnectorRegistry();
  connectorRegistry.register(
    new CustomRegistryConnector({
      id: 'local-test',
      localDirs: [customRegDir],
      workspaceRoot: tmp,
    })
  );

  const marketplaceManager = createMarketplaceManager({
    installedPath: marketplaceInstalledPath,
    skillsDir: installedDir,
    secretsVault,
    auditLogPath,
  });

  const marketplaceOrchestrator = createMarketplaceOrchestrator({ auditLogPath });

  const orchestrator = new HarnessOrchestrator({
    vaultPath,
    auditLogPath,
    candidatesRoot,
    approvalPolicy: 'deny',
    researchProviders: {
      firecrawl: async () => ({ skipped: true, warning: 'skipped in test', findings: [] }),
      github: async () => ({
        findings: [
          {
            claim: 'org/ai-internships: curated AI internships',
            sourceUrl: 'https://github.com/org/ai-internships',
            provider: 'github',
            confidence: 0.85,
            verified: false,
          },
        ],
      }),
    },
  });

  const modelManager = new ModelManager({
    configPath: modelsConfigPath,
    usageLogPath,
    auditLogPath,
    fetchImpl: async () => {
      throw new Error('offline');
    },
  });

  const pluginStore = new PluginStore({
    configPath: pluginsConfigPath,
    installedDir,
    auditLogPath,
    githubDiscovery: orchestrator.githubDiscovery,
  });

  await orchestrator.memory.writeNote('01-Tasks/sample.md', {
    body: 'Sample vault note for UI test.',
  });
  logAuditEvent({ eventType: 'ui_test_event', token: 'ghp_supersecret_test_value_1234567890' }, auditLogPath);

  const ui = createUiServer({
    port: 0,
    orchestrator,
    modelManager,
    pluginStore,
    secretsVault,
    connectorRegistry,
    marketplaceManager,
    marketplaceOrchestrator,
    auditLogPath,
    candidatesRoot,
  });

  const { host, port } = await ui.start();
  const baseUrl = `http://${host}:${port}`;

  try {
    // 1. GET /
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /Agent Harness/);
    assert.match(html, /API &amp; LLM Keys/);
    assert.match(html, /Marketplace/);
    assert.match(html, /View Full License/);
    assert.match(html, /Recency & Version History/);
    assert.match(html, /api-key-presets/);
    assert.match(html, /Add Required API Key/);
    assert.match(html, /searchReqSeq/);
    assert.match(html, /chat-loading-bubble/);
    assert.match(html, /chat-gen-section/);
    assert.match(html, /chat-stream-cursor/);
    assert.match(html, /chat-history-list/);
    assert.match(html, /chat-section-bar/);
    assert.match(html, /prefers-reduced-motion/);
    assert.equal(html.includes('class="eyebrow"'), false);
    assert.equal(html.includes("'eyebrow'"), false);

    // 2. GET /api/status (booleans only, zero secret values)
    const statusRes = await fetch(`${baseUrl}/api/status`);
    assert.equal(statusRes.status, 200);
    const statusText = await statusRes.text();
    assert.equal(statusText.includes('ghp_supersecret_test_value_1234567890'), false);
    assert.equal(statusText.includes('fc-supersecret_test_value_1234567890'), false);
    const statusJson = JSON.parse(statusText);
    assert.equal(statusJson.envReadiness.GITHUB_TOKEN, true);
    assert.equal(Object.keys(statusJson.manifest.components).length, 8);

    // 3. Encrypted Secrets Vault APIs (/api/secrets*)
    const rawLlmKey = 'sk-proj-ui-vault-secret-99887766';
    const setLlmRes = await fetch(`${baseUrl}/api/secrets/llm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ providerId: 'openai', apiKey: rawLlmKey, isDefault: true }),
    });
    assert.equal(setLlmRes.status, 200);
    const setLlmText = await setLlmRes.text();
    assert.equal(setLlmText.includes(rawLlmKey), false);

    const testLlmRes = await fetch(`${baseUrl}/api/secrets/llm/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ providerId: 'openai' }),
    });
    assert.equal(testLlmRes.status, 200);
    assert.equal((await testLlmRes.json()).status, 'valid');

    const unapprovedApiKey = await fetch(`${baseUrl}/api/secrets/api`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keyName: 'TAVILY_API_KEY', value: 'tvly-secret-123456', approved: false }),
    });
    assert.equal(unapprovedApiKey.status, 400);

    const approvedApiKey = await fetch(`${baseUrl}/api/secrets/api`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keyName: 'TAVILY_API_KEY', value: 'tvly-secret-123456', approved: true }),
    });
    assert.equal(approvedApiKey.status, 200);
    const secretsListText = await (await fetch(`${baseUrl}/api/secrets`)).text();
    assert.equal(secretsListText.includes('tvly-secret-123456'), false);
    assert.equal(secretsListText.includes(rawLlmKey), false);
    assert.equal(JSON.parse(secretsListText).badge.totalConfigured, 2);

    // 4. Marketplace Discovery, Inspection, Approval Gate & Lifecycle (/api/marketplace/*)
    const searchRes = await fetch(`${baseUrl}/api/marketplace/search?q=postgres`);
    assert.equal(searchRes.status, 200);
    const searchJson = await searchRes.json();
    assert.equal(searchJson.items.length, 1);

    const inspRes = await fetch(
      `${baseUrl}/api/marketplace/inspect?connectorId=local-test&externalId=postgres-mcp`
    );
    assert.equal(inspRes.status, 200);
    const inspJson = await inspRes.json();
    assert.equal(inspJson.detail.license.spdx, 'MIT');
    assert.equal(inspJson.securityReport.riskLevel, 'low');

    const missingInspRes = await fetch(
      `${baseUrl}/api/marketplace/inspect?connectorId=local-test&externalId=does-not-exist`
    );
    assert.equal(missingInspRes.status, 404);

    const unapprovedSkill = await fetch(`${baseUrl}/api/marketplace/install`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'sql-skill',
        name: 'SQL Skill',
        capabilityType: 'agent_skill',
        approved: false,
      }),
    });
    assert.equal(unapprovedSkill.status, 400);

    const approvedSkill = await fetch(`${baseUrl}/api/marketplace/install`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'sql-skill',
        name: 'SQL Skill',
        capabilityType: 'agent_skill',
        skillMd: '---\nname: sql-skill\ndescription: Safe SQL helper\n---\n# SQL\n',
        approved: true,
      }),
    });
    assert.equal(approvedSkill.status, 200);
    assert.equal((await approvedSkill.json()).status, 'operational');

    const installedRes = await fetch(`${baseUrl}/api/marketplace/installed`);
    assert.equal((await installedRes.json()).capabilities.length, 1);

    const uninstallRes = await fetch(`${baseUrl}/api/marketplace/uninstall?id=sql-skill`, {
      method: 'DELETE',
    });
    assert.equal(uninstallRes.status, 200);

    // 5. Chat with harness-local returns marketplaceSession + orchestratorResult
    const chatRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        modelId: 'harness-local',
        messages: [{ role: 'user', content: 'Query our Postgres SQL database' }],
      }),
    });
    assert.equal(chatRes.status, 200);
    const chatJson = await chatRes.json();
    assert.equal(chatJson.mode, 'orchestrator');
    assert.equal(chatJson.marketplaceSession.gaps.missing.length >= 1, true);
    assert.equal(chatJson.orchestratorResult.shortlist.length, 1);

    // 6. Vault & Audit endpoints
    const traversalRes = await fetch(`${baseUrl}/api/vault/note?relPath=${encodeURIComponent('../package.json')}`);
    assert.equal(traversalRes.status, 400);

    const auditText = await (await fetch(`${baseUrl}/api/audit`)).text();
    assert.equal(auditText.includes('ghp_supersecret_test_value_1234567890'), false);
    assert.equal(auditText.includes(rawLlmKey), false);
    assert.equal(auditText.includes('tvly-secret-123456'), false);
  } finally {
    await ui.stop();
    if (prevGithub === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = prevGithub;
    if (prevFirecrawl === undefined) delete process.env.FIRECRAWL_API_KEY;
    else process.env.FIRECRAWL_API_KEY = prevFirecrawl;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
