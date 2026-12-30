import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createSkillRegistry } from '../src/skill-registry.js';
import {
  assertExternalSearchAuthorized,
  buildSkillResolutionPromptBlock,
  enforceGateInvariants,
  evaluateSkillResolutionGate,
  RESOLUTION_TYPES,
  SkillResolutionDecisionSchema,
} from '../src/skill-resolution-gate.js';
import { createMarketplaceOrchestrator } from '../src/marketplace-orchestrator.js';
import { HarnessOrchestrator } from '../src/orchestrator.js';
import { GitHubDiscovery } from '../src/github-discovery.js';
import { createUiServer } from '../src/ui-server.js';
import { createSecretsVault } from '../src/secrets-vault.js';
import { createMarketplaceManager } from '../src/marketplace-manager.js';
import { ModelManager } from '../src/model-manager.js';
import { PluginStore } from '../src/plugin-store.js';
import { readAuditLog } from '../src/security.js';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeCountingConnectorRegistry(itemsToReturn = []) {
  const calls = [];
  return {
    calls,
    listConnectors: () => [
      { id: 'github-registry', name: 'GitHub', supportedTypes: ['mcp_server', 'agent_skill'] },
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

test('Layer 1: Unified Local Skill Inventory normalizes inbuilt, installed, and mcp entries with config status', () => {
  const tmp = makeTempDir('harness-inv-');
  try {
    const registry = createSkillRegistry();
    const pluginStore = {
      listPluginsAndSkills: () => ({
        inbuilt: [],
        installed: [
          {
            id: 'custom-helper',
            name: 'custom-helper',
            source: 'installed',
            description: 'Custom CSV analytics helper',
            category: 'data_analysis',
            enabled: true,
          },
          {
            id: 'disabled-skill',
            name: 'disabled-skill',
            source: 'installed',
            description: 'Disabled Jira skill',
            category: 'jira',
            enabled: false,
          },
        ],
      }),
    };
    const marketplaceManager = {
      listInstalled: () => [
        {
          id: 'slack-mcp',
          name: 'Slack MCP',
          capabilityType: 'mcp_server',
          enabled: true,
          status: 'needs_key',
          lastError: 'Missing bound secret(s) in SecretsVault: SLACK_BOT_TOKEN',
          transportConfig: { requiredKeys: ['SLACK_BOT_TOKEN'] },
          permissions: { allowedAgents: ['execution'] },
          tags: ['slack'],
          discoveredTools: [],
        },
      ],
    };

    const inventory = registry.getUnifiedLocalInventory({
      pluginStore,
      marketplaceManager,
      env: { FIRECRAWL_API_KEY: 'fc-present-in-test' },
    });

    const browser = inventory.find((i) => i.id === 'browser-agent');
    assert.equal(browser.source, 'inbuilt');
    assert.equal(browser.status, 'ready');
    assert.deepEqual(browser.missingConfigKeys, []);

    const research = inventory.find((i) => i.id === 'research-engine');
    assert.equal(research.source, 'inbuilt');
    assert.equal(research.status, 'ready');

    const custom = inventory.find((i) => i.id === 'custom-helper');
    assert.equal(custom.source, 'installed');
    assert.equal(custom.status, 'ready');

    const disabled = inventory.find((i) => i.id === 'disabled-skill');
    assert.equal(disabled.source, 'installed');
    assert.equal(disabled.status, 'disabled');

    const slack = inventory.find((i) => i.id === 'slack-mcp');
    assert.equal(slack.source, 'mcp');
    assert.equal(slack.status, 'needs_config');
    assert.deepEqual(slack.missingConfigKeys, ['SLACK_BOT_TOKEN']);

    const promptBlock = buildSkillResolutionPromptBlock(inventory);
    assert.match(promptBlock, /INBUILT_AND_INSTALLED_SKILLS/);
    assert.match(promptBlock, /Skill Resolution Policy/);
    assert.match(promptBlock, /slack-mcp/);
    assert.match(promptBlock, /SLACK_BOT_TOKEN/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Layer 2: Scenarios A-F plus LLM failure fallback and Discovery-Layer Guardrail', async () => {
  const tmp = makeTempDir('harness-gate-');
  const auditLogPath = path.join(tmp, 'audit.jsonl');
  const registry = createSkillRegistry();
  const baseInventory = registry.getUnifiedLocalInventory({ env: {} }); // no FIRECRAWL_API_KEY

  try {
    const events = [];
    const emit = (evt) => events.push(evt);

    // Scenario A: Greeting / chitchat -> NATIVE_LLM_SUFFICIENT, 0 external searches
    const resA = await evaluateSkillResolutionGate({
      objective: 'hi, how are you?',
      inventory: baseInventory,
      eventEmitter: emit,
    });
    assert.equal(SkillResolutionDecisionSchema.safeParse(resA).success, true);
    assert.equal(resA.resolution, RESOLUTION_TYPES.NATIVE_LLM_SUFFICIENT);
    assert.equal(resA.shouldSearchExternalSkills, false);
    assert.equal(resA.traceEvents.some((e) => e.eventType === 'skill_gate:external_search_skipped'), true);

    // Scenario B: Inbuilt skills cover task (browser + obsidian) -> INBUILT_SUFFICIENT, 0 searches
    const resB = await evaluateSkillResolutionGate({
      objective: 'Scrape https://example.com using Playwright and save notes to Obsidian vault',
      inventory: baseInventory,
      auditLogPath,
      eventEmitter: emit,
    });
    assert.equal(resB.resolution, RESOLUTION_TYPES.INBUILT_SUFFICIENT);
    assert.equal(resB.canCompleteWithLocalSkills, true);
    assert.equal(resB.shouldSearchExternalSkills, false);
    assert.equal(resB.missingCapabilities.length, 0);
    assert.equal(resB.matchedLocalSkills.some((m) => m.skillId === 'browser-agent'), true);
    assert.equal(resB.matchedLocalSkills.some((m) => m.skillId === 'obsidian-memory'), true);

    // Scenario C: Partial coverage (browser inbuilt + slack missing) -> PARTIAL_GAP scoped strictly to slack
    const resC = await evaluateSkillResolutionGate({
      objective: 'Scrape https://example.com and send a Slack message with the summary',
      inventory: baseInventory,
      auditLogPath,
      eventEmitter: emit,
    });
    assert.equal(resC.resolution, RESOLUTION_TYPES.PARTIAL_GAP);
    assert.equal(resC.canCompleteWithLocalSkills, false);
    assert.equal(resC.shouldSearchExternalSkills, true);
    assert.equal(resC.matchedLocalSkills.some((m) => m.skillId === 'browser-agent'), true);
    assert.deepEqual(
      resC.missingCapabilities.map((m) => m.requiredCapability),
      ['slack']
    );
    assert.equal(resC.traceEvents.some((e) => e.eventType === 'skill_gate:gap_search_triggered'), true);

    // Scenario D: Zero local coverage -> FULL_GAP
    const resD = await evaluateSkillResolutionGate({
      objective: 'Query our Postgres SQL database for monthly revenue',
      inventory: baseInventory,
      auditLogPath,
      eventEmitter: emit,
    });
    assert.equal(resD.resolution, RESOLUTION_TYPES.FULL_GAP);
    assert.equal(resD.canCompleteWithLocalSkills, false);
    assert.equal(resD.shouldSearchExternalSkills, true);
    assert.deepEqual(
      resD.missingCapabilities.map((m) => m.requiredCapability),
      ['database_sql']
    );

    // Scenario E: Inbuilt skill covers task but lacks API key -> CONFIG_REQUIRED, 0 searches
    const resE = await evaluateSkillResolutionGate({
      objective: 'Perform a web search for AI benchmarks',
      inventory: baseInventory,
      auditLogPath,
      eventEmitter: emit,
    });
    assert.equal(resE.resolution, RESOLUTION_TYPES.CONFIG_REQUIRED);
    assert.equal(resE.canCompleteWithLocalSkills, false);
    assert.equal(resE.shouldSearchExternalSkills, false);
    assert.equal(resE.missingCapabilities.length, 0);
    assert.equal(resE.missingConfigSkills.some((s) => s.skillId === 'research-engine' && s.missingKeys.includes('FIRECRAWL_API_KEY')), true);

    // Scenario F: Explicit user override -> EXPLICIT_USER_SEARCH_REQUEST scoped to pdf_processing (not github)
    const resF = await evaluateSkillResolutionGate({
      objective: 'Search GitHub for a better PDF skill',
      inventory: baseInventory,
      auditLogPath,
      eventEmitter: emit,
    });
    assert.equal(resF.resolution, RESOLUTION_TYPES.EXPLICIT_USER_SEARCH_REQUEST);
    assert.equal(resF.shouldSearchExternalSkills, true);
    assert.deepEqual(
      resF.missingCapabilities.map((m) => m.requiredCapability),
      ['pdf_processing']
    );

    // Malformed LLM evaluator output falls back safely to deterministic local match (0 external searches)
    const resFallback = await evaluateSkillResolutionGate({
      objective: 'Scrape https://example.com with Playwright',
      inventory: baseInventory,
      llmEvaluator: async () => '{not valid json',
      auditLogPath,
    });
    assert.equal(resFallback.resolution, RESOLUTION_TYPES.INBUILT_SUFFICIENT);
    assert.equal(resFallback.shouldSearchExternalSkills, false);

    // Hard runtime invariant enforcement overrides contradictory LLM output
    const coerced = enforceGateInvariants({
      resolution: RESOLUTION_TYPES.CONFIG_REQUIRED,
      canCompleteWithLocalSkills: false,
      shouldSearchExternalSkills: true,
      matchedLocalSkills: [{ skillId: 'research-engine', source: 'inbuilt', coversSubtasks: ['web_search'], status: 'needs_config' }],
      missingCapabilities: [{ subtask: 'web_search', requiredCapability: 'web_search', reasonLocalInsufficient: 'no key', searchQuery: 'web search mcp' }],
      missingConfigSkills: [{ skillId: 'research-engine', missingKeys: ['FIRECRAWL_API_KEY'] }],
      reasoning: 'test coercion',
    });
    assert.equal(coerced.shouldSearchExternalSkills, false);
    assert.equal(coerced.missingCapabilities.length, 0);

    // Discovery-Layer Guardrail blocks unauthorized calls
    assert.throws(
      () => assertExternalSearchAuthorized({ resolutionDecision: resB, source: 'unit_test' }),
      (err) => err.code === 'SKILL_GATE_BLOCKED'
    );
    const gh = new GitHubDiscovery({
      fetchImpl: async () => {
        throw new Error('must not fetch');
      },
    });
    await assert.rejects(
      () => gh.discover('playwright mcp', 'scrape', { resolutionDecision: resB }),
      (err) => err.code === 'SKILL_GATE_BLOCKED'
    );
    await assert.rejects(
      () => gh.discover('anything', 'anything', { enforceSkillGate: true }),
      (err) => err.code === 'SKILL_GATE_BLOCKED'
    );

    // Verify structured audit events were written
    const auditEntries = readAuditLog(auditLogPath);
    assert.equal(auditEntries.some((e) => e.eventType === 'skill_gate:evaluated'), true);
    assert.equal(auditEntries.some((e) => e.eventType === 'skill_gate:external_search_skipped'), true);
    assert.equal(auditEntries.some((e) => e.eventType === 'skill_gate:gap_search_triggered'), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Layer 3 & 4: End-to-end Orchestrator and /api/chat enforce short-circuit, scoped partial search, config prompt, and Obsidian logging', async () => {
  const tmp = makeTempDir('harness-gate-e2e-');
  const vaultPath = path.join(tmp, 'vault');
  const auditLogPath = path.join(tmp, 'logs', 'audit.jsonl');
  const prevFirecrawl = process.env.FIRECRAWL_API_KEY;
  delete process.env.FIRECRAWL_API_KEY;

  const connectorRegistry = makeCountingConnectorRegistry([
    {
      id: 'github:slack/slack-mcp',
      externalId: 'slack/slack-mcp',
      connectorId: 'github-registry',
      name: 'slack/slack-mcp',
      description: 'Official Slack channel and message MCP server',
      capabilityType: 'mcp_server',
      sourceUrl: 'https://github.com/slack/slack-mcp',
      license: { spdx: 'MIT', riskTier: 'permissive', label: 'MIT' },
      maintenanceHealth: 'active',
      tags: ['slack', 'mcp'],
    },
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
    {
      id: 'github:pdf/pdf-skill',
      externalId: 'pdf/pdf-skill',
      connectorId: 'github-registry',
      name: 'pdf/pdf-skill',
      description: 'PDF conversion and extraction agent skill',
      capabilityType: 'agent_skill',
      sourceUrl: 'https://github.com/pdf/pdf-skill',
      license: { spdx: 'MIT', riskTier: 'permissive', label: 'MIT' },
      maintenanceHealth: 'active',
      tags: ['pdf'],
    },
  ]);

  let orchestratorDiscoverCalls = 0;
  const orchestrator = new HarnessOrchestrator({
    vaultPath,
    auditLogPath,
    candidatesRoot: path.join(tmp, 'candidates'),
    approvalPolicy: 'deny',
    researchProviders: {
      firecrawl: async () => ({ skipped: true, warning: 'FIRECRAWL_API_KEY missing', findings: [] }),
      github: async () => ({ findings: [] }),
    },
  });
  const origDiscover = orchestrator.discover.bind(orchestrator);
  orchestrator.discover = async (q, obj, opts) => {
    orchestratorDiscoverCalls += 1;
    return origDiscover(q, obj, opts);
  };

  // Verify Layer 3 planner prompt block
  const plannerPrompt = orchestrator.planner.getSkillResolutionPromptBlock({ env: {} });
  assert.match(plannerPrompt, /INBUILT_AND_INSTALLED_SKILLS/);
  assert.match(plannerPrompt, /Skill Resolution Policy/);

  const ui = createUiServer({
    port: 0,
    orchestrator,
    secretsVault: createSecretsVault({
      vaultPath: path.join(tmp, 'secrets.enc.json'),
      masterKeyPath: path.join(tmp, '.master.key'),
      auditLogPath,
    }),
    connectorRegistry,
    marketplaceManager: createMarketplaceManager({
      installedPath: path.join(tmp, 'installed.json'),
      skillsDir: path.join(tmp, 'skills'),
      auditLogPath,
    }),
    marketplaceOrchestrator: createMarketplaceOrchestrator({ auditLogPath }),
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
    // 1. Inbuilt-sufficient prompt -> 0 external searches, persisted to Obsidian note
    const inbuiltRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        modelId: 'harness-local',
        messages: [{ role: 'user', content: 'Scrape https://example.com with Playwright and save to Obsidian vault' }],
      }),
    });
    const inbuiltJson = await inbuiltRes.json();
    assert.equal(inbuiltJson.mode, 'orchestrator');
    assert.equal(inbuiltJson.skillResolution.resolution, RESOLUTION_TYPES.INBUILT_SUFFICIENT);
    assert.equal(inbuiltJson.skillResolution.shouldSearchExternalSkills, false);
    assert.equal(inbuiltJson.marketplaceSession, null);
    assert.equal(connectorRegistry.calls.length, 0);
    assert.equal(orchestratorDiscoverCalls, 0);

    // Check Obsidian task note includes Skill Resolution Gate trace
    const taskNoteRel = inbuiltJson.orchestratorResult.persistedNotes.taskNote.path;
    const taskNoteContent = fs.readFileSync(path.join(vaultPath, taskNoteRel), 'utf8');
    assert.match(taskNoteContent, /## Skill Resolution Gate/);
    assert.match(taskNoteContent, /INBUILT_SUFFICIENT/);

    // 2. Config-required prompt -> mode=config_required, 0 external searches
    const configRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        modelId: 'harness-local',
        messages: [{ role: 'user', content: 'Perform a web search for AI news' }],
      }),
    });
    const configJson = await configRes.json();
    assert.equal(configJson.mode, 'config_required');
    assert.equal(configJson.skillResolution.resolution, RESOLUTION_TYPES.CONFIG_REQUIRED);
    assert.equal(configJson.missingConfigKeys.includes('FIRECRAWL_API_KEY'), true);
    assert.equal(connectorRegistry.calls.length, 0);

    // 3. Partial gap (browser ready + slack missing) -> 1 external search scoped strictly to slack
    const partialRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        modelId: 'harness-local',
        messages: [{ role: 'user', content: 'Scrape https://example.com and send a Slack message' }],
      }),
    });
    const partialJson = await partialRes.json();
    assert.equal(partialJson.mode, 'orchestrator');
    assert.equal(partialJson.skillResolution.resolution, RESOLUTION_TYPES.PARTIAL_GAP);
    assert.equal(connectorRegistry.calls.length, 1);
    assert.match(connectorRegistry.calls[0].query, /slack/i);

    // 4. Full gap -> triggers search for postgres
    const fullRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        modelId: 'harness-local',
        messages: [{ role: 'user', content: 'Query our Postgres SQL database' }],
      }),
    });
    const fullJson = await fullRes.json();
    assert.equal(fullJson.mode, 'orchestrator');
    assert.equal(fullJson.skillResolution.resolution, RESOLUTION_TYPES.FULL_GAP);
    assert.equal(connectorRegistry.calls.length, 2);
    assert.match(connectorRegistry.calls[1].query, /postgres/i);

    // 5. Explicit user search override -> marketplace_discovery scoped to pdf
    const explicitRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        modelId: 'harness-local',
        messages: [{ role: 'user', content: 'Search GitHub for a better PDF skill' }],
      }),
    });
    const explicitJson = await explicitRes.json();
    assert.equal(explicitJson.mode, 'marketplace_discovery');
    assert.equal(explicitJson.skillResolution.resolution, RESOLUTION_TYPES.EXPLICIT_USER_SEARCH_REQUEST);
    assert.equal(connectorRegistry.calls.length, 3);
    assert.match(connectorRegistry.calls[2].query, /pdf/i);

    // 6. UI renders skill gate trace helpers
    const html = await (await fetch(`${baseUrl}/`)).text();
    assert.match(html, /renderSkillGatePanel/);
    assert.match(html, /Local skills sufficient — external search skipped/);
    assert.match(html, /config_required/);
  } finally {
    await ui.stop();
    if (prevFirecrawl === undefined) delete process.env.FIRECRAWL_API_KEY;
    else process.env.FIRECRAWL_API_KEY = prevFirecrawl;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
