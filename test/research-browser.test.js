import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { BrowserAgent, DEFAULT_CDP_URL } from '../src/browser-agent.js';
import { McpClientWrapper } from '../src/mcp-client.js';
import { ResearchEngine } from '../src/research-engine.js';
import { ResearchReportSchema, BrowserActionLogSchema } from '../src/schemas.js';
import { readAuditLog } from '../src/security.js';

function createTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'harness-rb-test-'));
}

function createMockPage(initialUrl = 'https://example.com', initialHtml = '<h1>Example</h1><p>Hello world</p>') {
  let currentUrl = initialUrl;
  let currentHtml = initialHtml;
  return {
    url: () => currentUrl,
    title: async () => 'Example Title',
    content: async () => currentHtml,
    goto: async (url) => {
      currentUrl = url;
    },
    click: async () => {},
    fill: async () => {},
    screenshot: async ({ path: p }) => {
      fs.writeFileSync(p, 'PNG');
      return Buffer.from('PNG');
    },
    waitForEvent: async () => ({
      suggestedFilename: () => 'report.txt',
      saveAs: async (dest) => fs.writeFileSync(dest, 'ok'),
    }),
    accessibility: {
      snapshot: async () => ({ role: 'RootWebArea', name: 'Example Title' }),
    },
    close: async () => {},
    _setHtml: (h) => {
      currentHtml = h;
    },
  };
}

function createMockChromium({ cdpShouldFail = false } = {}) {
  const cdpCalls = [];
  const launchCalls = [];
  const mockContext = () => {
    const pages = [];
    return {
      pages: () => pages,
      newPage: async () => {
        const p = createMockPage();
        pages.push(p);
        return p;
      },
      cookies: async () => [
        { name: 'session', value: 'super-secret-cookie-12345', domain: 'example.com' },
      ],
    };
  };

  return {
    cdpCalls,
    launchCalls,
    connectOverCDP: async (url) => {
      cdpCalls.push(url);
      if (cdpShouldFail) throw new Error('ECONNREFUSED 127.0.0.1:9222');
      const ctx = mockContext();
      return {
        contexts: () => [ctx],
        newContext: async () => ctx,
        close: async () => {},
      };
    },
    launch: async (opts) => {
      launchCalls.push(opts);
      const ctx = mockContext();
      return {
        newContext: async () => ctx,
        close: async () => {},
      };
    },
  };
}

describe('BrowserAgent', () => {
  it('prefers CDP connection at default http://127.0.0.1:9222', async () => {
    const tmp = createTempDir();
    const auditLogPath = path.join(tmp, 'audit.jsonl');
    const mockChromium = createMockChromium({ cdpShouldFail: false });
    const agent = new BrowserAgent({ chromium: mockChromium, auditLogPath });

    const res = await agent.connect();
    assert.equal(res.mode, 'cdp');
    assert.equal(mockChromium.cdpCalls[0], DEFAULT_CDP_URL);
    assert.equal(mockChromium.launchCalls.length, 0);
    await agent.close();
  });

  it('throws clear --remote-debugging-port=9222 instructions when CDP fails and fallback is not permitted', async () => {
    const tmp = createTempDir();
    const auditLogPath = path.join(tmp, 'audit.jsonl');
    const mockChromium = createMockChromium({ cdpShouldFail: true });
    const agent = new BrowserAgent({
      chromium: mockChromium,
      allowManagedFallback: false,
      auditLogPath,
    });

    await assert.rejects(
      () => agent.connect(),
      (err) => {
        assert.equal(err.code, 'CDP_UNAVAILABLE');
        assert.match(err.message, /--remote-debugging-port=9222/);
        return true;
      }
    );
    assert.equal(mockChromium.launchCalls.length, 0);
  });

  it('falls back cleanly to managed Playwright context when allowManagedFallback is true', async () => {
    const tmp = createTempDir();
    const auditLogPath = path.join(tmp, 'audit.jsonl');
    const mockChromium = createMockChromium({ cdpShouldFail: true });
    const agent = new BrowserAgent({
      chromium: mockChromium,
      allowManagedFallback: true,
      auditLogPath,
    });

    const res = await agent.connect();
    assert.equal(res.mode, 'managed');
    assert.equal(mockChromium.launchCalls.length, 1);
    await agent.close();
  });

  it('supports multi-tab management, markdown snapshot, and secret/cookie redaction', async () => {
    const tmp = createTempDir();
    const auditLogPath = path.join(tmp, 'audit.jsonl');
    const mockChromium = createMockChromium();
    const agent = new BrowserAgent({
      chromium: mockChromium,
      auditLogPath,
      extraSecrets: ['topsecret-token-xyz'],
    });

    const { tabId: t1 } = await agent.newTab('https://example.com/a');
    const { tabId: t2 } = await agent.newTab('https://example.com/b');
    assert.equal(agent.listTabs().length, 2);

    agent.switchTab(t1);
    assert.equal(agent.listTabs().find((t) => t.tabId === t1).active, true);

    const page1 = agent.tabs.get(t1);
    page1._setHtml('<h1>Docs</h1><p>Token: topsecret-token-xyz</p><a href="https://example.com">Link</a>');
    const snap = await agent.snapshot(t1);
    assert.match(snap.markdown, /# Docs/);
    assert.match(snap.markdown, /\[REDACTED\]/);
    assert.ok(!snap.markdown.includes('topsecret-token-xyz'));
    assert.equal(snap.accessibility.role, 'RootWebArea');

    const cookies = await agent.getRedactedCookies();
    assert.equal(cookies[0].cookie, '[REDACTED]');

    await agent.fill('#api-key', 'Bearer ghp_1234567890abcdefghijklmnop', { sensitive: true });
    const logs = agent.getActionLogs();
    for (const entry of logs) {
      BrowserActionLogSchema.parse(entry);
    }
    const auditEntries = readAuditLog(auditLogPath);
    const serialized = JSON.stringify(auditEntries);
    assert.ok(!serialized.includes('ghp_1234567890abcdefghijklmnop'));
    assert.ok(!serialized.includes('topsecret-token-xyz'));

    await agent.closeTab(t2);
    assert.equal(agent.listTabs().length, 1);
    await agent.close();
  });

  it('pauses for human takeover on CAPTCHA/auth-wall and enforces confirmation gate on consequential actions', async () => {
    const tmp = createTempDir();
    const auditLogPath = path.join(tmp, 'audit.jsonl');
    const mockChromium = createMockChromium();
    const takeoverEvents = [];
    const confirmPrompts = [];

    const agent = new BrowserAgent({
      chromium: mockChromium,
      auditLogPath,
      downloadDir: path.join(tmp, 'downloads'),
      onHumanTakeover: async (info) => {
        takeoverEvents.push(info);
      },
      confirmAction: async (info) => {
        confirmPrompts.push(info);
        return info.target !== '#delete-account';
      },
    });

    const { tabId } = await agent.newTab('https://example.com/challenge');
    agent.tabs.get(tabId)._setHtml('<div class="g-recaptcha">Please verify you are human</div>');
    const snap = await agent.snapshot(tabId);
    assert.equal(snap.pausedForHuman, true);
    assert.equal(takeoverEvents.length, 1);

    await assert.rejects(
      () => agent.click('#delete-account', { tabId }),
      /blocked by confirmation gate/
    );
    assert.equal(confirmPrompts.length, 1);

    // Non-consequential click succeeds without blocking
    await agent.click('#read-more', { tabId });

    // Sandboxed download rejects path traversal
    await assert.rejects(
      () => agent.download(async () => {}, { tabId, fileName: '../evil.sh' }),
      /sandbox/i
    );

    await agent.close();
  });
});

describe('McpClientWrapper', () => {
  it('connects, lists tools, calls tools safely, and redacts secrets in audit logs', async () => {
    const tmp = createTempDir();
    const auditLogPath = path.join(tmp, 'audit.jsonl');

    const mockSdkClient = {
      connect: async () => {},
      listTools: async () => ({ tools: [{ name: 'search', description: 'Search docs' }] }),
      callTool: async ({ name, arguments: args }) => ({
        content: [{ type: 'text', text: `Result for ${args.query}` }],
      }),
      close: async () => {},
    };

    const client = new McpClientWrapper({
      name: 'test-mcp',
      transport: { close: async () => {} },
      clientFactory: () => mockSdkClient,
      auditLogPath,
    });

    await client.connect();
    const tools = await client.listTools();
    assert.equal(tools.length, 1);
    assert.equal(tools[0].name, 'search');

    const result = await client.callTool('search', {
      query: 'harness',
      apiKey: 'fc-secretkey1234567890',
    });
    assert.equal(result._security.safe, true);

    const audit = readAuditLog(auditLogPath);
    assert.ok(!JSON.stringify(audit).includes('fc-secretkey1234567890'));
    await client.close();
  });
});

describe('ResearchEngine', () => {
  it('executes providers in priority order and reports missing FIRECRAWL_API_KEY without fabrication', async () => {
    const tmp = createTempDir();
    const auditLogPath = path.join(tmp, 'audit.jsonl');
    const order = [];

    const engine = new ResearchEngine({
      firecrawlApiKey: '',
      auditLogPath,
      fetch: async (url) => {
        if (url.startsWith('https://api.github.com/')) {
          order.push('github');
          return {
            ok: true,
            json: async () => ({
              items: [
                {
                  full_name: 'modelcontextprotocol/typescript-sdk',
                  description: 'Official TypeScript SDK for MCP',
                  stargazers_count: 5000,
                  html_url: 'https://github.com/modelcontextprotocol/typescript-sdk',
                },
              ],
            }),
          };
        }
        throw new Error(`Unexpected fetch URL: ${url}`);
      },
      providers: {
        playwright: async () => {
          order.push('playwright');
          return {
            findings: [
              {
                claim: 'modelcontextprotocol typescript sdk supports stdio and streamable http',
                sourceUrl: 'https://modelcontextprotocol.io/docs',
                provider: 'playwright',
                confidence: 0.7,
              },
            ],
          };
        },
        mcp: async () => {
          order.push('mcp');
          return { findings: [] };
        },
      },
    });

    const report = await engine.research('modelcontextprotocol typescript sdk');
    ResearchReportSchema.parse(report);

    assert.deepEqual(order, ['github', 'playwright', 'mcp']);
    assert.ok(report.fallbackWarnings.some((w) => w.includes('FIRECRAWL_API_KEY')));
    assert.ok(!report.providersUsed.includes('firecrawl'));
    assert.deepEqual(report.providersUsed, ['github', 'playwright']);
  });

  it('enforces URL provenance, cross-source verification, and conflict detection', async () => {
    const tmp = createTempDir();
    const auditLogPath = path.join(tmp, 'audit.jsonl');

    const engine = new ResearchEngine({
      firecrawlApiKey: 'fc-test-key-1234567890',
      auditLogPath,
      providers: {
        firecrawl: async () => ({
          findings: [
            {
              claim: 'Harness2 framework version 2.0 is supported on Node 22',
              sourceUrl: 'https://example.com/a',
              provider: 'firecrawl',
              confidence: 0.7,
            },
            {
              claim: 'Unverified claim without URL',
              sourceUrl: '',
              provider: 'firecrawl',
            },
          ],
        }),
        github: async () => ({
          findings: [
            {
              claim: 'Harness2 framework version 2.0 is supported in production',
              sourceUrl: 'https://github.com/google-research/harness2',
              provider: 'github',
              confidence: 0.7,
            },
            {
              claim: 'Harness2 framework version 3.0 is not supported on Node 22',
              sourceUrl: 'https://github.com/google-research/harness2/issues/1',
              provider: 'github',
              confidence: 0.6,
            },
          ],
        }),
        playwright: async () => ({ findings: [] }),
        mcp: async () => ({ findings: [] }),
      },
    });

    const report = await engine.research('Harness2 framework');
    ResearchReportSchema.parse(report);

    // Claim without valid URL was dropped
    assert.equal(report.findings.length, 3);
    // Cross-source corroboration verified the matching findings
    assert.ok(report.findings.some((f) => f.verified === true));
    // Polar/version conflict detected
    assert.ok(report.conflicts.length >= 1);
  });
});
