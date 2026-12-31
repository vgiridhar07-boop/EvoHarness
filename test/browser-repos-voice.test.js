import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { BrowserAgent, isSafePublicUrl, normalizeBrowserUrl, parseDuckDuckGoResults, parseRssResults } from '../src/browser-agent.js';
import { createSkillRegistry } from '../src/skill-registry.js';
import { PluginStore } from '../src/plugin-store.js';
import { HarnessOrchestrator } from '../src/orchestrator.js';
import { ModelManager } from '../src/model-manager.js';
import { createSecretsVault } from '../src/secrets-vault.js';
import { createMarketplaceManager } from '../src/marketplace-manager.js';
import { createUiServer } from '../src/ui-server.js';
import { invalidateVaultIndex } from '../src/voice-bridge.js';
import { renderHtmlApp } from '../src/ui-client.js';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function parseSseEvents(raw) {
  const events = [];
  for (const block of raw.split(/\r?\n\r?\n/)) {
    if (!block.trim()) continue;
    let event = 'message';
    const dataLines = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length > 0) {
      events.push({ event, data: JSON.parse(dataLines.join('\n')) });
    }
  }
  return events;
}

test('SkillRegistry loads all 134 builtin skills including voice skills', () => {
  const registry = createSkillRegistry();
  const voiceSkills = registry.list({ source: 'voice' });
  const allSkills = registry.list({ kind: 'skill' });
  assert.equal(voiceSkills.length, 5);
  assert.equal(allSkills.length, 134);
  assert.ok(registry.get('gemini-live-api-dev'));
  assert.ok(registry.get('smart-voice'));
});

test('isSafePublicUrl blocks loopback, private RFC1918, link-local, metadata, and non-HTTP URLs', () => {
  assert.equal(isSafePublicUrl('https://example.com/docs').safe, true);
  assert.equal(isSafePublicUrl('http://127.0.0.1:3456').safe, false);
  assert.equal(isSafePublicUrl('http://localhost:8080').safe, false);
  assert.equal(isSafePublicUrl('http://169.254.169.254/latest/meta-data/').safe, false);
  assert.equal(isSafePublicUrl('http://10.0.0.5/internal').safe, false);
  assert.equal(isSafePublicUrl('http://172.16.0.1/').safe, false);
  assert.equal(isSafePublicUrl('http://192.168.1.1/').safe, false);
  assert.equal(isSafePublicUrl('http://[::1]:3000/').safe, false);
  assert.equal(isSafePublicUrl('file:///etc/passwd').safe, false);
  assert.equal(isSafePublicUrl('javascript:alert(1)').safe, false);
});

test('BrowserAgent HTTP fallback works on serverless, blocks SSRF redirects, and supports Firecrawl', async () => {
  const tmp = makeTempDir('harness-browser-http-');
  const prevVercel = process.env.VERCEL;
  process.env.VERCEL = '1';
  try {
    const auditLogPath = path.join(tmp, 'audit.jsonl');
    const mockChromium = {
      connectOverCDP: async () => {
        throw new Error('should not call localhost CDP on serverless');
      },
      launch: async () => {
        throw new Error('should not launch Chromium');
      },
    };
    const mockFetch = async (url, init) => {
      if (url === 'https://api.firecrawl.dev/v1/scrape') {
        const body = JSON.parse(init.body);
        return new Response(
          JSON.stringify({
            data: {
              markdown: '# Firecrawl Page\n\nRendered content.',
              html: '<title>FC Title</title><a href="https://example.com/next">Next</a>',
              metadata: { sourceURL: body.url, title: 'FC Title' },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://example.com/redirect-internal') {
        return new Response('', {
          status: 302,
          headers: { location: 'http://169.254.169.254/latest/meta-data' },
        });
      }
      if (url === 'https://example.com/page') {
        return new Response(
          '<html><head><title>Example Docs</title></head><body><h1>Hello Live</h1><p>Secret sk-proj-abcdefghijklmnopqrstuvwx</p><a href="/about">About</a></body></html>',
          { status: 200, headers: { 'Content-Type': 'text/html' } }
        );
      }
      throw new Error(`Unexpected URL ${url}`);
    };

    const agent = new BrowserAgent({
      chromium: mockChromium,
      allowHttpFallback: true,
      firecrawlApiKey: '',
      fetchImpl: mockFetch,
      auditLogPath,
    });

    const nav = await agent.open('https://example.com/page');
    const snap = await agent.snapshot(nav.tabId);
    assert.equal(snap.mode, 'http');
    assert.equal(snap.title, 'Example Docs');
    assert.match(snap.markdown, /# Hello Live/);
    assert.equal(snap.markdown.includes('sk-proj-abcdefghijklmnopqrstuvwx'), false);
    assert.ok(snap.links.some((l) => l.url === 'https://example.com/about'));

    await assert.rejects(() => agent.open('http://127.0.0.1:9222/json'), /blocked/i);
    await assert.rejects(() => agent.open('https://example.com/redirect-internal'), /SSRF/i);

    // Firecrawl preferred when key is configured
    const fcAgent = new BrowserAgent({
      chromium: mockChromium,
      allowHttpFallback: true,
      firecrawlApiKey: 'fc-test-key-1234567890',
      fetchImpl: mockFetch,
      auditLogPath,
    });
    const fcNav = await fcAgent.open('https://example.com/spa');
    const fcSnap = await fcAgent.snapshot(fcNav.tabId);
    assert.equal(fcSnap.mode, 'firecrawl');
    assert.equal(fcSnap.title, 'FC Title');
    assert.match(fcSnap.markdown, /Firecrawl Page/);
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('PluginStore serves all 16 repositories and 4,039 AAS skills even without local references/', async () => {
  const tmp = makeTempDir('harness-repos-bundle-');
  try {
    const store = new PluginStore({
      configPath: path.join(tmp, 'plugins.config.json'),
      installedDir: path.join(tmp, 'skills', 'installed'),
      referencesDir: path.join(tmp, 'non-existent-references'),
      auditLogPath: path.join(tmp, 'audit.jsonl'),
    });

    const repos = store.listRepositories('');
    assert.equal(repos.hasLocalReferences, false);
    assert.equal(repos.totalRepositories, 16);
    assert.equal(repos.repositories.length, 16);
    assert.ok(repos.totalAasSkills >= 4000, `Expected >=4000 AAS skills, got ${repos.totalAasSkills}`);

    const browsed = await store.browseSources({ source: 'references', query: 'playwright', limit: 20 });
    assert.ok(browsed.items.length > 0);
    assert.ok(browsed.items.some((i) => i.name === 'playwright'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('ui-server exposes browser, repositories, and full voice internal tools over SSE', async () => {
  const tmp = makeTempDir('harness-live-parity-');
  const vaultPath = path.join(tmp, 'vault');
  const auditLogPath = path.join(tmp, 'logs', 'audit.jsonl');
  const secretsVault = createSecretsVault({
    vaultPath: path.join(tmp, 'secrets.vault.enc.json'),
    masterKeyPath: path.join(tmp, '.vault-master.key'),
    auditLogPath,
  });
  const mockFetch = async (url) => {
    if (url.startsWith('https://html.duckduckgo.com/html/')) {
      return new Response(
        '<div><a class="result__a" href="https://duckduckgo.com/l/?uddg=https%3A%2F%2Fnodejs.org%2Fen%2Fabout%2Fprevious-releases">Node.js Releases</a><a class="result__snippet">Official Node.js 22 LTS release schedule.</a></div>' +
        '<div><a class="result__a" href="http://127.0.0.1:9999/secret">Private Blocked</a><a class="result__snippet">Should be filtered out.</a></div>',
        { status: 200, headers: { 'Content-Type': 'text/html' } }
      );
    }
    if (url === 'https://example.com/hello') {
      return new Response(
        '<html><head><title>Hello Site</title></head><body><h1>Welcome</h1><p>Serverless browser works.</p></body></html>',
        { status: 200, headers: { 'Content-Type': 'text/html' } }
      );
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };
  const browserAgent = new BrowserAgent({
    allowHttpFallback: true,
    chromium: {
      connectOverCDP: async () => {
        throw new Error('no local CDP');
      },
      launch: async () => {
        throw new Error('no chromium');
      },
    },
    fetchImpl: mockFetch,
    auditLogPath,
  });
  const orchestrator = new HarnessOrchestrator({
    vaultPath,
    auditLogPath,
    candidatesRoot: path.join(tmp, 'candidates'),
    browserAgent,
    approvalPolicy: 'deny',
  });
  const modelManager = new ModelManager({
    configPath: path.join(tmp, 'models.config.json'),
    usageLogPath: path.join(tmp, 'logs', 'usage.jsonl'),
    auditLogPath,
    secretsVault,
    fetchImpl: async () => {
      throw new Error('offline');
    },
  });
  const pluginStore = new PluginStore({
    configPath: path.join(tmp, 'plugins.config.json'),
    installedDir: path.join(tmp, 'skills', 'installed'),
    referencesDir: path.join(tmp, 'no-refs'),
    auditLogPath,
    githubDiscovery: orchestrator.githubDiscovery,
  });
  const marketplaceManager = createMarketplaceManager({
    installedPath: path.join(tmp, 'marketplace.installed.json'),
    skillsDir: path.join(tmp, 'skills', 'installed'),
    secretsVault,
    auditLogPath,
  });

  const ui = createUiServer({
    port: 0,
    orchestrator,
    modelManager,
    pluginStore,
    secretsVault,
    marketplaceManager,
    auditLogPath,
    candidatesRoot: path.join(tmp, 'candidates'),
  });
  const { host, port } = await ui.start();
  const baseUrl = `http://${host}:${port}`;

  try {
    // 1. Validate client-side inline JS parses cleanly (catches template-literal escaping bugs)
    const html = renderHtmlApp();
    const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(scriptMatch, 'Expected inline script block');
    new Function(scriptMatch[1]);

    // 2. /api/browser/status & /api/browser/open
    const bStatus = await (await fetch(`${baseUrl}/api/browser/status`)).json();
    assert.equal(bStatus.ok, true);
    assert.equal(bStatus.httpFallbackEnabled, true);

    const bOpen = await (
      await fetch(`${baseUrl}/api/browser/open`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://example.com/hello' }),
      })
    ).json();
    assert.equal(bOpen.ok, true);
    assert.equal(bOpen.title, 'Hello Site');
    assert.match(bOpen.markdown, /Serverless browser works/);

    const ssrfRes = await fetch(`${baseUrl}/api/browser/open`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'http://127.0.0.1:3456/api/status' }),
    });
    assert.equal(ssrfRes.status, 400);

    // 3. /api/repositories & /api/status
    const repoRes = await (await fetch(`${baseUrl}/api/repositories`)).json();
    assert.equal(repoRes.totalRepositories, 16);
    assert.ok(repoRes.totalAasSkills >= 4000);

    const statusRes = await (await fetch(`${baseUrl}/api/status`)).json();
    assert.equal(statusRes.status.skillsCount, 134);
    assert.equal(statusRes.repositories.totalRepositories, 16);
    assert.ok(statusRes.browser.ready);

    // 4. /api/voice/config lists internal features
    const vCfg = await (await fetch(`${baseUrl}/api/voice/config`)).json();
    assert.ok(vCfg.features.includes('browser-agent'));
    assert.ok(vCfg.features.includes('repositories-catalog'));
    assert.ok(vCfg.features.includes('dashboard-status'));
    assert.ok(vCfg.features.includes('ui-navigator'));

    // 5. Voice stream: browser-agent
    const brEvents = parseSseEvents(
      await (
        await fetch(`${baseUrl}/api/harness/stream`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session_id: 's1', utterance: 'Open https://example.com/hello', channel: 'voice' }),
        })
      ).text()
    );
    assert.ok(brEvents.some((e) => e.event === 'tool_call_start' && e.data.tool_name === 'browser-agent'));
    assert.ok(brEvents.some((e) => e.event === 'rich_card' && e.data.card_type === 'link'));
    assert.match(brEvents.find((e) => e.event === 'done').data.final_text, /Hello Site/);

    // 6. Voice stream: repositories-catalog
    const rpEvents = parseSseEvents(
      await (
        await fetch(`${baseUrl}/api/harness/stream`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session_id: 's2', utterance: 'List all repositories inside EvoHarness', channel: 'voice' }),
        })
      ).text()
    );
    assert.ok(rpEvents.some((e) => e.event === 'tool_call_start' && e.data.tool_name === 'repositories-catalog'));
    assert.match(rpEvents.find((e) => e.event === 'done').data.final_text, /16 repositories/);

    // 7. Voice stream: dashboard-status & ui_action
    const stEvents = parseSseEvents(
      await (
        await fetch(`${baseUrl}/api/harness/stream`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session_id: 's3', utterance: 'Go to the dashboard and check system status', channel: 'voice' }),
        })
      ).text()
    );
    assert.ok(stEvents.some((e) => e.event === 'ui_action' && e.data.view === 'dashboard'));
    assert.ok(stEvents.some((e) => e.event === 'tool_call_start' && e.data.tool_name === 'dashboard-status'));

    // 8. Voice stream: obsidian-memory save
    const svEvents = parseSseEvents(
      await (
        await fetch(`${baseUrl}/api/harness/stream`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session_id: 's4', utterance: 'Remember that deployment uses serverless web reader', channel: 'voice' }),
        })
      ).text()
    );
    assert.ok(svEvents.some((e) => e.event === 'tool_call_start' && e.data.tool_name === 'obsidian-memory'));
    assert.match(svEvents.find((e) => e.event === 'done').data.final_text, /Saved your note/);

    // 9. Voice stream: marketplace
    const mkEvents = parseSseEvents(
      await (
        await fetch(`${baseUrl}/api/harness/stream`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session_id: 's5', utterance: 'Check the marketplace catalog', channel: 'voice' }),
        })
      ).text()
    );
    assert.ok(mkEvents.some((e) => e.event === 'tool_call_start' && e.data.tool_name === 'marketplace'));

    // 10. parseDuckDuckGoResults filters SSRF URLs & POST /api/browser/search works
    const parsedDdg = parseDuckDuckGoResults(
      '<a class="result__a" href="https://duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org">Ex</a><a class="result__snippet">Hello</a>' +
      '<a class="result__a" href="http://169.254.169.254/latest">Bad</a><a class="result__snippet">SSRF</a>'
    );
    assert.equal(parsedDdg.length, 1);
    assert.equal(parsedDdg[0].url, 'https://example.org');

    const bSearch = await (
      await fetch(`${baseUrl}/api/browser/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: 'Node 22 release notes', limit: 5 }),
      })
    ).json();
    assert.equal(bSearch.ok, true);
    assert.equal(bSearch.provider, 'duckduckgo');
    assert.equal(bSearch.results.length, 1);
    assert.equal(bSearch.results[0].url, 'https://nodejs.org/en/about/previous-releases');

    // 11. Voice stream: live web search via browser-agent & ui_action -> browser view
    const wsEvents = parseSseEvents(
      await (
        await fetch(`${baseUrl}/api/harness/stream`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session_id: 's6', utterance: 'Search the web for Node 22 release notes', channel: 'voice' }),
        })
      ).text()
    );
    assert.ok(wsEvents.some((e) => e.event === 'tool_call_start' && e.data.tool_name === 'browser-agent'));
    assert.match(wsEvents.find((e) => e.event === 'done').data.final_text, /Node\.js Releases/);

    const navBr = parseSseEvents(
      await (
        await fetch(`${baseUrl}/api/harness/stream`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session_id: 's7', utterance: 'Open the browser', channel: 'voice' }),
        })
      ).text()
    );
    assert.ok(navBr.some((e) => e.event === 'ui_action' && e.data.view === 'browser'));
  } finally {
    invalidateVaultIndex(vaultPath);
    await ui.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('parseRssResults unwraps Bing News redirect URLs and filters SSRF targets', () => {
  const xml = `
    <rss><channel>
      <item>
        <title>AI Breakthrough</title>
        <link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;url=https%3a%2f%2fexample.com%2fai-news&amp;mkt=en-in</link>
        <description>&lt;a href="https://example.com/raw"&gt;Major update&lt;/a&gt; announced today.</description>
        <News:Source>Tech Daily</News:Source>
        <pubDate>Wed, 30 Dec 2026 20:18:00 GMT</pubDate>
      </item>
      <item>
        <title>Blocked Internal</title>
        <link>http://127.0.0.1:8080/admin</link>
        <description>Should be dropped.</description>
      </item>
    </channel></rss>
  `;
  const parsed = parseRssResults(xml, 'bing-news', 5);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].url, 'https://example.com/ai-news');
  assert.equal(parsed[0].provider, 'bing-news');
  assert.equal(parsed[0].snippet.includes('<a href'), false);
  assert.match(parsed[0].snippet, /Tech Daily/);
  assert.equal(normalizeBrowserUrl('nodejs.org'), 'https://nodejs.org');
});

test('Serverless BrowserAgent resolves live weather, crypto, FX, stock, and RSS without DDG 403 stalls', async () => {
  const tmp = makeTempDir('harness-live-data-');
  const prevVercel = process.env.VERCEL;
  process.env.VERCEL = '1';
  const ddgCalls = [];
  const mockFetch = async (url) => {
    if (url.includes('duckduckgo.com/html') || url.includes('lite.duckduckgo.com')) {
      ddgCalls.push(url);
      return new Response('Forbidden', { status: 403 });
    }
    if (url.includes('geocoding-api.open-meteo.com')) {
      return new Response(JSON.stringify({ results: [{ name: 'Mumbai', country_code: 'IN', latitude: 19.07, longitude: 72.88 }] }), { status: 200 });
    }
    if (url.includes('api.open-meteo.com')) {
      return new Response(JSON.stringify({ current: { temperature_2m: 31.2, apparent_temperature: 33.4, relative_humidity_2m: 42, weather_code: 0, wind_speed_10m: 8.5 } }), { status: 200 });
    }
    if (url.includes('api.coingecko.com')) {
      return new Response(JSON.stringify({ bitcoin: { usd: 95000, inr: 8000000, usd_24h_change: 2.34 } }), { status: 200 });
    }
    if (url.includes('open.er-api.com')) {
      return new Response(JSON.stringify({ rates: { INR: 84.5 } }), { status: 200 });
    }
    if (url.includes('query1.finance.yahoo.com')) {
      return new Response(JSON.stringify({ chart: { result: [{ meta: { shortName: 'Apple Inc.', symbol: 'AAPL', currency: 'USD', regularMarketPrice: 245.5, chartPreviousClose: 240.0 } }] } }), { status: 200 });
    }
    if (url.includes('bing.com/search?format=rss')) {
      return new Response('<rss><channel><item><title>Live Web Result</title><link>https://example.org/result</link><description>Bitcoin Mumbai AAPL USD INR AI news</description></item></channel></rss>', { status: 200 });
    }
    if (url.includes('bing.com/news/search')) {
      return new Response('<rss><channel><item><title>Latest AI News Story</title><link>https://example.net/ai-story</link><description>Breaking AI update today</description></item></channel></rss>', { status: 200 });
    }
    if (url.includes('en.wikipedia.org/w/api.php')) {
      return new Response(JSON.stringify({ query: { search: [
        { title: 'Wiki 1', snippet: 'Background 1' },
        { title: 'Wiki 2', snippet: 'Background 2' },
        { title: 'Wiki 3', snippet: 'Background 3' },
      ] } }), { status: 200 });
    }
    return new Response(JSON.stringify({ hits: [], items: [] }), { status: 200 });
  };

  try {
    const agent = new BrowserAgent({
      allowHttpFallback: true,
      fetchImpl: mockFetch,
      auditLogPath: path.join(tmp, 'audit.jsonl'),
    });

    const wx = await agent.search('current weather in Mumbai', { limit: 5 });
    assert.equal(ddgCalls.length, 0, 'Must skip DDG HTML scraping on serverless');
    assert.ok(wx.liveAnswer);
    assert.equal(wx.liveAnswer.type, 'weather');
    assert.match(wx.liveAnswer.summary, /31\.2°C/);

    const btc = await agent.search('bitcoin price today', { limit: 5 });
    assert.equal(btc.liveAnswer.type, 'crypto');
    assert.match(btc.liveAnswer.summary, /\$95,000/);

    const fx = await agent.search('100 USD to INR', { limit: 5 });
    assert.equal(fx.liveAnswer.type, 'fx');
    assert.match(fx.liveAnswer.summary, /8,450/);

    const stk = await agent.search('AAPL stock price', { limit: 5 });
    assert.equal(stk.liveAnswer.type, 'stock');
    assert.match(stk.liveAnswer.summary, /245\.50 USD/);

    const news = await agent.search('latest AI news', { limit: 5 });
    assert.ok(news.results.some((r) => r.provider === 'bing-news'), 'News results must not be starved by Wikipedia');

    // End-to-end voice SSE: natural live-data question triggers browser-agent & recovers cleanly on failure
    const ui = createUiServer({
      port: 0,
      orchestrator: new HarnessOrchestrator({
        vaultPath: path.join(tmp, 'vault'),
        auditLogPath: path.join(tmp, 'audit.jsonl'),
        candidatesRoot: path.join(tmp, 'candidates'),
        browserAgent: agent,
        approvalPolicy: 'deny',
      }),
      modelManager: new ModelManager({
        configPath: path.join(tmp, 'models.config.json'),
        usageLogPath: path.join(tmp, 'usage.jsonl'),
        auditLogPath: path.join(tmp, 'audit.jsonl'),
        secretsVault: createSecretsVault({
          vaultPath: path.join(tmp, 'secrets.json'),
          masterKeyPath: path.join(tmp, '.key'),
          auditLogPath: path.join(tmp, 'audit.jsonl'),
        }),
      }),
      pluginStore: new PluginStore({
        configPath: path.join(tmp, 'plugins.json'),
        installedDir: path.join(tmp, 'installed'),
        referencesDir: path.join(tmp, 'no-refs'),
        auditLogPath: path.join(tmp, 'audit.jsonl'),
      }),
      secretsVault: createSecretsVault({
        vaultPath: path.join(tmp, 'secrets2.json'),
        masterKeyPath: path.join(tmp, '.key2'),
        auditLogPath: path.join(tmp, 'audit.jsonl'),
      }),
      marketplaceManager: createMarketplaceManager({
        installedPath: path.join(tmp, 'mkt.json'),
        skillsDir: path.join(tmp, 'installed'),
        secretsVault: createSecretsVault({
          vaultPath: path.join(tmp, 'secrets3.json'),
          masterKeyPath: path.join(tmp, '.key3'),
          auditLogPath: path.join(tmp, 'audit.jsonl'),
        }),
        auditLogPath: path.join(tmp, 'audit.jsonl'),
      }),
      auditLogPath: path.join(tmp, 'audit.jsonl'),
      candidatesRoot: path.join(tmp, 'candidates'),
    });
    const { host, port } = await ui.start();
    try {
      const wxEvents = parseSseEvents(
        await (
          await fetch(`http://${host}:${port}/api/harness/stream`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ session_id: 'live-wx', utterance: 'What is the current weather in Mumbai?', channel: 'voice' }),
          })
        ).text()
      );
      assert.ok(wxEvents.some((e) => e.event === 'tool_call_start' && e.data.tool_name === 'browser-agent'));
      assert.match(wxEvents.find((e) => e.event === 'done').data.final_text, /Mumbai, IN.*31\.2°C/);

      // Empty / failing live search must emit done with helpful fallback rather than stalling
      agent.search = async () => ({ ok: true, query: 'unknown', provider: 'none', liveAnswer: null, results: [], warnings: ['upstream unavailable'] });
      const failEvents = parseSseEvents(
        await (
          await fetch(`http://${host}:${port}/api/harness/stream`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ session_id: 'live-empty', utterance: 'What is the latest news today?', channel: 'voice' }),
          })
        ).text()
      );
      const doneEvt = failEvents.find((e) => e.event === 'done');
      assert.ok(doneEvt, 'Stream must always terminate with done event');
      assert.match(doneEvt.data.final_text, /couldn't find live results/i);
    } finally {
      await ui.stop();
    }
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
