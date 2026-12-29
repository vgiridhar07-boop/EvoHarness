import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  ConnectorRegistry,
  OfficialMcpRegistryConnector,
  GitHubRegistryConnector,
  CustomRegistryConnector,
  extractEnvRequirements,
  parseRuntimeDependencies,
} from '../src/registry-connectors.js';
import { MarketplaceDetailSchema } from '../src/marketplace-schemas.js';

test('OfficialMcpRegistryConnector searches and hydrates transport + requiredSecrets', async () => {
  const mockFetch = async (url) => {
    if (url.includes('/servers?')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          servers: [
            {
              server: {
                name: 'io.modelcontextprotocol/brave-search',
                description: 'Brave Search MCP server',
                version: '1.2.0',
                license: 'MIT',
                repository: { url: 'https://github.com/modelcontextprotocol/servers' },
              },
              _meta: {
                'io.modelcontextprotocol.registry/official': {
                  updatedAt: new Date().toISOString(),
                },
              },
            },
          ],
          metadata: { nextCursor: null },
        }),
      };
    }
    if (url.includes('/servers/io.modelcontextprotocol%2Fbrave-search')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          server: {
            name: 'io.modelcontextprotocol/brave-search',
            packages: [
              {
                identifier: '@modelcontextprotocol/server-brave-search',
                version: '1.2.0',
                environmentVariables: [
                  { name: 'BRAVE_API_KEY', isRequired: true, description: 'Brave Search API Key' },
                ],
              },
            ],
          },
        }),
      };
    }
    return { ok: false, status: 404 };
  };

  const connector = new OfficialMcpRegistryConnector({ fetchImpl: mockFetch });
  const res = await connector.search('brave');
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].capabilityType, 'mcp_server');
  assert.equal(res.items[0].verified, true);
  assert.equal(res.items[0].license.riskTier, 'permissive');
  assert.equal(res.items[0].maintenanceHealth, 'active');

  const detail = await connector.fetchMetadata(res.items[0]);
  MarketplaceDetailSchema.parse(detail);
  assert.equal(detail.transport, 'stdio');
  assert.equal(detail.requiredSecrets[0].name, 'BRAVE_API_KEY');
  assert.ok(detail.runtimeDependencies.includes('@modelcontextprotocol/server-brave-search@1.2.0'));
});

test('GitHubRegistryConnector hydrates README, LICENSE, commits, releases, deps, and envSchema', async () => {
  let capturedAuth = '';
  const recentIso = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();

  const mockFetch = async (url, init) => {
    capturedAuth = init?.headers?.Authorization || '';
    if (url.includes('/search/repositories')) {
      return {
        ok: true,
        status: 200,
        headers: new Map([['x-ratelimit-remaining', '50']]),
        json: async () => ({
          items: [
            {
              full_name: 'acme/tavily-mcp',
              description: 'Tavily web search MCP server',
              html_url: 'https://github.com/acme/tavily-mcp',
              topics: ['mcp-server', 'search'],
              stargazers_count: 340,
              forks_count: 25,
              open_issues_count: 3,
              archived: false,
              pushed_at: recentIso,
              license: { spdx_id: 'Apache-2.0' },
            },
          ],
        }),
      };
    }
    if (url.endsWith('/repos/acme/tavily-mcp')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          full_name: 'acme/tavily-mcp',
          default_branch: 'main',
          stargazers_count: 340,
          forks_count: 25,
          open_issues_count: 3,
          archived: false,
          pushed_at: recentIso,
          license: { spdx_id: 'Apache-2.0' },
        }),
      };
    }
    if (url.includes('/commits?per_page=1')) {
      return {
        ok: true,
        status: 200,
        json: async () => [{ commit: { committer: { date: recentIso } } }],
      };
    }
    if (url.includes('/releases/latest')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ tag_name: 'v2.1.0', published_at: recentIso }),
      };
    }
    if (url.endsWith('/README.md')) {
      return { ok: true, status: 200, text: async () => '# Tavily MCP\nSet `TAVILY_API_KEY`.' };
    }
    if (url.endsWith('/LICENSE')) {
      return { ok: true, status: 200, text: async () => 'Apache License Version 2.0' };
    }
    if (url.endsWith('/package.json')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          name: 'tavily-mcp',
          version: '2.1.0',
          dependencies: { '@modelcontextprotocol/sdk': '^1.10.0', zod: '^3.24.0' },
        }),
      };
    }
    if (url.endsWith('/mcp.json')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          env: [{ name: 'TAVILY_API_KEY', required: true, description: 'Tavily key' }],
        }),
      };
    }
    return { ok: false, status: 404, text: async () => '' };
  };

  const gh = new GitHubRegistryConnector({
    fetchImpl: mockFetch,
    getGitHubToken: async () => 'ghp_testtoken123456',
  });

  const searchRes = await gh.search('tavily', { capabilityType: 'mcp_server' });
  assert.equal(capturedAuth, 'Bearer ghp_testtoken123456');
  assert.equal(searchRes.items.length, 1);

  const detail = await gh.fetchMetadata(searchRes.items[0]);
  MarketplaceDetailSchema.parse(detail);
  assert.equal(detail.version, 'v2.1.0');
  assert.equal(detail.license.spdx, 'Apache-2.0');
  assert.equal(detail.license.riskTier, 'permissive');
  assert.equal(detail.maintenanceHealth, 'active');
  assert.equal(detail.latestRelease?.tag, 'v2.1.0');
  assert.ok(detail.runtimeDependencies.includes('@modelcontextprotocol/sdk@^1.10.0'));
  assert.equal(detail.requiredSecrets[0].name, 'TAVILY_API_KEY');
  assert.equal(detail.hydrationErrors.length, 0);
});

test('CustomRegistryConnector loads local skills/mcp.json and rejects path traversal', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'custom-reg-'));
  const skillDir = path.join(tmpDir, 'my-skill');
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(
    path.join(skillDir, 'SKILL.md'),
    '---\nname: local-research-skill\ndescription: Local research skill\nlicense: MIT\n---\n# Body\n',
    'utf8'
  );

  const connector = new CustomRegistryConnector({
    workspaceRoot: tmpDir,
    localDirs: ['.'],
  });
  const res = await connector.search('research');
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].name, 'local-research-skill');
  assert.equal(res.items[0].capabilityType, 'agent_skill');

  const badConnector = new CustomRegistryConnector({
    workspaceRoot: tmpDir,
    localDirs: ['../outside'],
  });
  await assert.rejects(() => badConnector.search(''), /Path traversal rejected/);
});

test('ConnectorRegistry filters, sorts, and reports connector errors gracefully', async () => {
  const registry = new ConnectorRegistry();
  const now = Date.now();

  registry.register({
    id: 'c1',
    name: 'Healthy Connector',
    supportedTypes: ['mcp_server', 'agent_skill'],
    async search() {
      return {
        connectorId: 'c1',
        items: [
          {
            id: 'c1:old-gpl',
            externalId: 'old-gpl',
            connectorId: 'c1',
            name: 'old-gpl-tool',
            capabilityType: 'mcp_server',
            description: 'Old GPL tool',
            sourceUrl: 'https://example.com/old',
            license: { spdx: 'GPL-3.0', riskTier: 'copyleft', label: 'Copyleft' },
            maintenanceHealth: 'stale',
            stars: 500,
            forks: 0,
            openIssues: 0,
            archived: false,
            updatedAt: new Date(now - 300 * 86400_000).toISOString(),
            verified: false,
            tags: [],
          },
          {
            id: 'c1:fresh-mit',
            externalId: 'fresh-mit',
            connectorId: 'c1',
            name: 'fresh-mit-tool',
            capabilityType: 'mcp_server',
            description: 'Fresh MIT tool',
            sourceUrl: 'https://example.com/fresh',
            license: { spdx: 'MIT', riskTier: 'permissive', label: 'Permissive' },
            maintenanceHealth: 'active',
            stars: 120,
            forks: 0,
            openIssues: 0,
            archived: false,
            updatedAt: new Date(now - 2 * 86400_000).toISOString(),
            verified: true,
            tags: [],
          },
        ],
        warnings: [],
      };
    },
    async healthCheck() {
      return { connectorId: 'c1', ok: true, status: 'ok', latencyMs: 5 };
    },
  });

  registry.register({
    id: 'c2-failing',
    name: 'Failing Connector',
    supportedTypes: ['mcp_server'],
    async search() {
      throw new Error('GitHub API HTTP 429 (rate-limited)');
    },
    async healthCheck() {
      return { connectorId: 'c2-failing', ok: false, status: 'rate_limited', latencyMs: 12 };
    },
  });

  const allRes = await registry.searchAll('tool', { sort: 'recently_updated' });
  assert.equal(allRes.items.length, 2);
  assert.equal(allRes.items[0].name, 'fresh-mit-tool');
  assert.equal(allRes.errors.length, 1);
  assert.match(allRes.errors[0].error, /429/);

  const filtered = await registry.searchAll('', { licenseRiskTier: 'permissive', verified: true });
  assert.equal(filtered.items.length, 1);
  assert.equal(filtered.items[0].name, 'fresh-mit-tool');

  const health = await registry.healthCheckAll();
  assert.equal(health.length, 2);
  assert.equal(health[0].ok, true);
  assert.equal(health[1].ok, false);
});

test('extractEnvRequirements and parseRuntimeDependencies parse manifests', () => {
  const envReqs = extractEnvRequirements({
    mcpJson: { env: { SLACK_BOT_TOKEN: 'Slack bot token' } },
    readme: 'Also set NOTION_API_KEY in your environment.',
  });
  assert.deepEqual(
    envReqs.map((e) => e.name),
    ['SLACK_BOT_TOKEN', 'NOTION_API_KEY']
  );

  const deps = parseRuntimeDependencies(
    { dependencies: { zod: '^3.24.0' } },
    '[project]\ndependencies = ["httpx>=0.27", "pydantic>=2.0"]\n'
  );
  assert.deepEqual(deps, ['zod@^3.24.0', 'httpx>=0.27', 'pydantic>=2.0']);
});

test('OfficialMcpRegistryConnector deduplicates versions, handles getListing fallback/404, and hydrates linked GitHub repo', async () => {
  const olderIso = '2025-01-01T00:00:00Z';
  const newerIso = new Date(Date.now() - 3 * 86400_000).toISOString();

  const mockFetch = async (url) => {
    if (url.includes('/servers?search=filesystem') || url.includes('/servers?limit=10&search=filesystem')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          servers: [
            {
              server: {
                name: 'io.github.org/filesystem-server',
                description: 'FS server v1',
                version: '1.0.0',
                repository: { url: 'https://github.com/org/filesystem-server' },
              },
              _meta: { 'io.modelcontextprotocol.registry/official': { updatedAt: olderIso, isLatest: false } },
            },
            {
              server: {
                name: 'io.github.org/filesystem-server',
                description: 'FS server v2',
                version: '2.0.0',
                repository: { url: 'https://github.com/org/filesystem-server' },
              },
              _meta: { 'io.modelcontextprotocol.registry/official': { updatedAt: newerIso, isLatest: true } },
            },
          ],
        }),
      };
    }
    if (url.includes('/servers/io.github.org%2Fother-server/versions/latest')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          server: {
            name: 'io.github.org/other-server',
            description: 'Other server',
            version: '3.1.0',
            repository: { url: 'https://github.com/org/other-server' },
          },
          _meta: { 'io.modelcontextprotocol.registry/official': { updatedAt: newerIso, isLatest: true } },
        }),
      };
    }
    if (url.endsWith('/repos/org/filesystem-server')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          full_name: 'org/filesystem-server',
          default_branch: 'main',
          stargazers_count: 88,
          forks_count: 9,
          open_issues_count: 1,
          archived: false,
          pushed_at: newerIso,
          license: { spdx_id: 'MIT' },
        }),
      };
    }
    if (url.endsWith('/org/filesystem-server/main/README.md')) {
      return { ok: true, status: 200, text: async () => '# Filesystem MCP Server' };
    }
    if (url.endsWith('/org/filesystem-server/main/LICENSE')) {
      return { ok: true, status: 200, text: async () => 'MIT License Copyright (c) 2026' };
    }
    if (url.includes('/commits?per_page=1')) {
      return { ok: true, status: 200, json: async () => [{ commit: { committer: { date: newerIso } } }] };
    }
    return { ok: false, status: 404, text: async () => '' };
  };

  const connector = new OfficialMcpRegistryConnector({ fetchImpl: mockFetch });
  const searchRes = await connector.search('filesystem');
  assert.equal(searchRes.items.length, 1);
  assert.equal(searchRes.items[0].version, '2.0.0');

  // getListing via /versions/latest when not in search cache
  const other = await connector.getListing('io.github.org/other-server');
  assert.equal(other.version, '3.1.0');

  // getListing returns statusCode 404 when missing everywhere
  await assert.rejects(
    () => connector.getListing('io.github.org/does-not-exist'),
    (err) => err.statusCode === 404
  );

  // fetchMetadata hydrates linked GitHub repo README, LICENSE, and stars
  const detail = await connector.fetchMetadata(searchRes.items[0]);
  MarketplaceDetailSchema.parse(detail);
  assert.equal(detail.stars, 88);
  assert.equal(detail.license.spdx, 'MIT');
  assert.match(detail.readme, /Filesystem MCP Server/);
  assert.match(detail.licenseText, /MIT License/);
});
