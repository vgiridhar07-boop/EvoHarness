import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  classifyIntent,
  INTENT_TYPES,
  isValidSearchQuery,
  stage1DeterministicFilter,
} from '../src/intent-gate.js';
import {
  analyzeCapabilityGaps,
  createMarketplaceOrchestrator,
} from '../src/marketplace-orchestrator.js';
import { HarnessOrchestrator } from '../src/orchestrator.js';
import { createUiServer } from '../src/ui-server.js';
import { createSecretsVault } from '../src/secrets-vault.js';
import { createMarketplaceManager } from '../src/marketplace-manager.js';
import { ModelManager } from '../src/model-manager.js';
import { PluginStore } from '../src/plugin-store.js';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeCountingConnectorRegistry(itemsToReturn = []) {
  const calls = [];
  return {
    calls,
    listConnectors: () => [
      { id: 'github-registry', name: 'GitHub', supportedTypes: ['mcp_server', 'agent_skill'] },
      { id: 'official-mcp-registry', name: 'Official MCP', supportedTypes: ['mcp_server'] },
    ],
    async searchAll(query, filters) {
      calls.push({ query, filters });
      return { items: itemsToReturn, errors: [], warnings: [] };
    },
    async fetchMetadata(_connectorId, listing) {
      return { ...listing, readme: 'README', requiredSecrets: [] };
    },
    async getListing(_connectorId, externalId) {
      return itemsToReturn.find((i) => i.externalId === externalId || i.id === externalId) || null;
    },
  };
}

test('Stage 1 & Stage 2 classify greetings, acknowledgments, non-English, and emojis as conversational', () => {
  const inputs = [
    'hi',
    'Hi!',
    'hello',
    'hey',
    'yo',
    'good morning',
    'bye',
    'thanks',
    'thank you!',
    'ok',
    'okay',
    'k',
    'sure',
    'cool',
    'nice',
    'got it',
    'hmm',
    '👋',
    'hi, how are you?',
    'hola',
    'namaste',
    'bonjour',
    'nice work',
    '',
  ];
  for (const text of inputs) {
    const res = classifyIntent(text);
    assert.equal(res.intent, INTENT_TYPES.CONVERSATIONAL, `Expected conversational for "${text}", got ${res.intent}`);
    assert.equal(res.shouldDiscover, false);
    assert.equal(res.shouldResearch, false);
  }
  assert.equal(stage1DeterministicFilter('search github'), null);
  assert.equal(stage1DeterministicFilter('install playwright'), null);
});

test('General Q&A questions never trigger external discovery', () => {
  const qa = [
    'What is the difference between TCP and UDP?',
    'What is an API?',
    'Explain REST vs GraphQL',
    'Write a python loop',
    'How does GitHub Actions work?',
  ];
  for (const q of qa) {
    const res = classifyIntent(q);
    assert.equal(res.intent, INTENT_TYPES.GENERAL_QA, `Expected general_qa for "${q}", got ${res.intent}`);
    assert.equal(res.shouldDiscover, false);
    assert.equal(res.shouldResearch, false);
  }
});

test('Actionable tasks and explicit marketplace searches are allowed through IntentGate', () => {
  const action = classifyIntent('Search my GitHub repositories and list open PRs');
  assert.equal(action.intent, INTENT_TYPES.ACTIONABLE_TASK);
  assert.equal(action.shouldDiscover, true);

  const explicit = classifyIntent('find an MCP server for Postgres');
  assert.equal(explicit.intent, INTENT_TYPES.EXPLICIT_MARKETPLACE_SEARCH);
  assert.equal(explicit.shouldDiscover, true);

  assert.equal(classifyIntent('search github').intent, INTENT_TYPES.ACTIONABLE_TASK);
  assert.equal(classifyIntent('search github').shouldDiscover, true);
  assert.equal(classifyIntent('install playwright').intent, INTENT_TYPES.EXPLICIT_MARKETPLACE_SEARCH);
});

test('isValidSearchQuery rejects empty, greetings, short, and stop-word-only queries', () => {
  assert.equal(isValidSearchQuery(''), false);
  assert.equal(isValidSearchQuery('hi'), false);
  assert.equal(isValidSearchQuery('hi skill'), false);
  assert.equal(isValidSearchQuery('the and for'), false);
  assert.equal(isValidSearchQuery('github mcp server'), true);
  assert.equal(isValidSearchQuery('postgres'), true);
});

test('MarketplaceOrchestrator makes 0 connector calls and 0 audit logs for conversational and general Q&A', async () => {
  const tmp = makeTempDir('harness-intent-');
  const auditLogPath = path.join(tmp, 'logs', 'audit.jsonl');
  const registry = makeCountingConnectorRegistry([
    {
      id: 'github:octo/unrelated',
      externalId: 'octo/unrelated',
      connectorId: 'github-registry',
      name: 'octo/unrelated',
      description: 'Random unrelated repo',
      capabilityType: 'mcp_server',
      sourceUrl: 'https://github.com/octo/unrelated',
      license: { spdx: 'MIT', riskTier: 'permissive', label: 'MIT' },
      maintenanceHealth: 'active',
      tags: [],
    },
  ]);

  try {
    const mo = createMarketplaceOrchestrator({ auditLogPath });
    for (const msg of ['hi', 'hello', 'hey', 'thanks', 'ok', 'hi, how are you?', 'What is the difference between TCP and UDP?']) {
      const session = await mo.discoverAndRankForGaps({
        objective: msg,
        connectorRegistry: registry,
        manager: { listInstalled: () => [] },
      });
      assert.equal(session.skipped, true);
      assert.equal(session.sessionId, null);
      assert.equal(session.recommendations.length, 0);
    }
    assert.equal(registry.calls.length, 0);
    assert.equal(fs.existsSync(auditLogPath), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Actionable task searches with structured query when missing, skips when installed & operational, and filters noise', async () => {
  const tmp = makeTempDir('harness-intent-gap-');
  const auditLogPath = path.join(tmp, 'logs', 'audit.jsonl');
  const registry = makeCountingConnectorRegistry([
    {
      id: 'github:modelcontextprotocol/github-mcp',
      externalId: 'modelcontextprotocol/github-mcp',
      connectorId: 'github-registry',
      name: 'modelcontextprotocol/github-mcp',
      description: 'Official GitHub repository and pull request MCP server',
      capabilityType: 'mcp_server',
      sourceUrl: 'https://github.com/modelcontextprotocol/github-mcp',
      license: { spdx: 'MIT', riskTier: 'permissive', label: 'MIT' },
      maintenanceHealth: 'active',
      tags: ['github', 'mcp'],
    },
    {
      id: 'github:random/noise-app',
      externalId: 'random/noise-app',
      connectorId: 'github-registry',
      name: 'random/noise-app',
      description: 'Cooking recipes web app',
      capabilityType: 'mcp_server',
      sourceUrl: 'https://github.com/random/noise-app',
      license: { spdx: 'MIT', riskTier: 'permissive', label: 'MIT' },
      maintenanceHealth: 'active',
      tags: ['food'],
    },
  ]);

  try {
    const mo = createMarketplaceOrchestrator({ auditLogPath });
    const objective = 'Search my GitHub repositories and list open PRs';

    // 1. Not installed -> checks inventory, outputs structured descriptor, uses structured query (NOT raw message), filters noise
    const gaps = analyzeCapabilityGaps(objective, [], 'execution');
    assert.equal(gaps.missing.length, 1);
    assert.equal(gaps.missing[0].capabilityName, 'github');
    assert.equal(gaps.missing[0].capabilityType, 'mcp_server');
    assert.equal(gaps.missing[0].searchQuery, 'github mcp server');
    assert.equal(gaps.missing[0].confidence >= 0.65, true);

    const session = await mo.discoverAndRankForGaps({
      objective,
      connectorRegistry: registry,
      manager: { listInstalled: () => [] },
    });
    assert.equal(session.skipped, false);
    assert.equal(registry.calls.length, 1);
    assert.equal(registry.calls[0].query, 'github mcp server');
    assert.notEqual(registry.calls[0].query, objective);
    assert.equal(session.recommendations[0].candidates.length, 1);
    assert.equal(session.recommendations[0].candidates[0].listing.name, 'modelcontextprotocol/github-mcp');

    // 2. Installed & operational -> 0 additional connector calls
    const installedGithub = [
      {
        id: 'github:modelcontextprotocol/github-mcp',
        name: 'GitHub MCP',
        description: 'Query GitHub repositories and pull requests',
        capabilityType: 'mcp_server',
        enabled: true,
        status: 'operational',
        permissions: { allowedAgents: ['execution'] },
        tags: ['github'],
        discoveredTools: [],
      },
    ];
    const coveredSession = await mo.discoverAndRankForGaps({
      objective,
      connectorRegistry: registry,
      manager: { listInstalled: () => installedGithub },
    });
    assert.equal(coveredSession.skipped, true);
    assert.equal(coveredSession.gaps.missing.length, 0);
    assert.equal(registry.calls.length, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('HarnessOrchestrator and /api/chat return clean response with 0 external calls when no LLM key is configured', async () => {
  const tmp = makeTempDir('harness-intent-ui-');
  const auditLogPath = path.join(tmp, 'logs', 'audit.jsonl');
  const registry = makeCountingConnectorRegistry([
    {
      id: 'github:pg/postgres-mcp',
      externalId: 'pg/postgres-mcp',
      connectorId: 'github-registry',
      name: 'pg/postgres-mcp',
      description: 'Postgres SQL database MCP server',
      capabilityType: 'mcp_server',
      sourceUrl: 'https://github.com/pg/postgres-mcp',
      license: { spdx: 'MIT', riskTier: 'permissive', label: 'MIT' },
      maintenanceHealth: 'active',
      tags: ['postgres', 'sql'],
    },
  ]);

  let researchCalls = 0;
  let discoverCalls = 0;
  const orchestrator = new HarnessOrchestrator({
    vaultPath: path.join(tmp, 'vault'),
    auditLogPath,
    candidatesRoot: path.join(tmp, 'candidates'),
    approvalPolicy: 'deny',
    researchProviders: {
      github: async () => {
        researchCalls += 1;
        return { findings: [] };
      },
    },
  });
  orchestrator.discover = async () => {
    discoverCalls += 1;
    return { recommendations: [] };
  };

  const ui = createUiServer({
    port: 0,
    orchestrator,
    secretsVault: createSecretsVault({
      vaultPath: path.join(tmp, 'secrets.enc.json'),
      masterKeyPath: path.join(tmp, '.master.key'),
      auditLogPath,
    }),
    connectorRegistry: registry,
    marketplaceManager: createMarketplaceManager({
      installedPath: path.join(tmp, 'installed.json'),
      skillsDir: path.join(tmp, 'skills'),
      auditLogPath,
    }),
    modelManager: new ModelManager({
      configPath: path.join(tmp, 'models.json'),
      usageLogPath: path.join(tmp, 'usage.jsonl'),
      auditLogPath,
    }),
    pluginStore: new PluginStore({
      configPath: path.join(tmp, 'plugins.json'),
      installedDir: path.join(tmp, 'skills'),
      auditLogPath,
    }),
    auditLogPath,
  });

  const { host, port } = await ui.start();
  const baseUrl = `http://${host}:${port}`;

  try {
    // Direct orchestrator.run("hi") skips research and discovery
    const directRun = await orchestrator.run('hi');
    assert.equal(directRun.skippedDiscovery, true);
    assert.equal(directRun.intent, INTENT_TYPES.CONVERSATIONAL);
    assert.equal(researchCalls, 0);
    assert.equal(discoverCalls, 0);

    // /api/chat "hi" with no LLM key -> chat_direct, needsLlmKey: true, 0 registry calls
    const hiRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modelId: 'harness-local', messages: [{ role: 'user', content: 'hi' }] }),
    });
    assert.equal(hiRes.status, 200);
    const hiJson = await hiRes.json();
    assert.equal(hiJson.mode, 'chat_direct');
    assert.equal(hiJson.intent, INTENT_TYPES.CONVERSATIONAL);
    assert.equal(hiJson.needsLlmKey, true);
    assert.equal(hiJson.marketplaceSession, null);
    assert.equal(hiJson.orchestratorResult, null);
    assert.equal(registry.calls.length, 0);

    // /api/chat "What is an API?" -> chat_direct general_qa, 0 registry calls
    const qaRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modelId: 'harness-local', messages: [{ role: 'user', content: 'What is an API?' }] }),
    });
    assert.equal(qaRes.status, 200);
    const qaJson = await qaRes.json();
    assert.equal(qaJson.mode, 'chat_direct');
    assert.equal(qaJson.intent, INTENT_TYPES.GENERAL_QA);
    assert.equal(registry.calls.length, 0);

    // /api/chat "find an MCP server for Postgres" -> explicit_marketplace_search triggers discovery
    const findRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        modelId: 'harness-local',
        messages: [{ role: 'user', content: 'find an MCP server for Postgres' }],
      }),
    });
    assert.equal(findRes.status, 200);
    const findJson = await findRes.json();
    assert.equal(findJson.mode, 'marketplace_discovery');
    assert.equal(findJson.intent, INTENT_TYPES.EXPLICIT_MARKETPLACE_SEARCH);
    assert.equal(registry.calls.length, 1);
    assert.equal(findJson.marketplaceSession.recommendations[0].candidates.length, 1);
  } finally {
    await ui.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
