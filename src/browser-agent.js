import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { BrowserActionLogSchema, validateWithSchema } from './schemas.js';
import {
  assertToolAllowed,
  logAuditEvent,
  redactSecrets,
  scanUntrustedInput,
} from './security.js';

export const DEFAULT_CDP_URL = 'http://127.0.0.1:9222';

export function formatCdpLaunchInstructions(cdpUrl = DEFAULT_CDP_URL) {
  let port = '9222';
  try {
    const parsed = new URL(cdpUrl);
    if (parsed.port) port = parsed.port;
  } catch {
    // keep default port
  }
  return [
    `Could not connect to Chrome DevTools Protocol at ${cdpUrl}.`,
    `Launch Chrome/Chromium with --remote-debugging-port=${port} and retry:`,
    `  Windows: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --remote-debugging-port=${port} --user-data-dir="%TEMP%\\chrome-cdp-${port}"`,
    `  macOS:   /Applications/Google\\ Chrome.app/Contents/MacOS/Google\\ Chrome --remote-debugging-port=${port} --user-data-dir="/tmp/chrome-cdp-${port}"`,
    `  Linux:   google-chrome --remote-debugging-port=${port} --user-data-dir="/tmp/chrome-cdp-${port}"`,
    `Or explicitly permit a managed Playwright fallback by passing { allowManagedFallback: true }.`,
  ].join('\n');
}

const CAPTCHA_AUTH_PATTERNS = [
  /g-recaptcha/i,
  /hcaptcha/i,
  /cf-turnstile/i,
  /verify\s+you\s+are\s+human/i,
  /captcha/i,
  /are\s+you\s+a\s+robot/i,
  /sign\s+in\s+to\s+continue/i,
  /authentication\s+required/i,
];

const CONSEQUENTIAL_ACTION_PATTERN = /\b(submit|delete|remove|purchase|buy|pay|checkout|transfer|confirm|publish|deploy|destroy)\b/i;

const MAX_HTTP_BODY_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;

/**
 * Validates that a URL targets a public HTTP(S) host and blocks loopback,
 * link-local, metadata, and private RFC1918/ULA addresses (SSRF guard).
 * @param {string} rawUrl
 * @returns {{ safe: boolean, url?: string, reason?: string }}
 */
export function isSafePublicUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { safe: false, reason: 'URL is required' };
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { safe: false, reason: `Invalid URL: ${rawUrl}` };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { safe: false, reason: `Unsupported protocol: ${parsed.protocol}` };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return { safe: false, reason: 'Missing hostname' };
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80:')
  ) {
    return { safe: false, reason: `Blocked private/local host: ${host}` };
  }
  // Reject raw integer/hex IP encodings
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return { safe: false, reason: `Blocked numeric host encoding: ${host}` };
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [, a, b] = ipv4.map(Number);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return { safe: false, reason: `Blocked private IPv4 address: ${host}` };
    }
  }
  return { safe: true, url: parsed.href };
}

function extractTitle(html = '') {
  const m = String(html).match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? m[1].replace(/\s+/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim() : '';
}

function extractLinks(html = '', baseUrl = '', limit = 20) {
  const out = [];
  const seen = new Set();
  const rx = /<a[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = rx.exec(html)) && out.length < limit) {
    try {
      const resolved = new URL(m[1].trim(), baseUrl).href;
      if (!/^https?:\/\//i.test(resolved) || seen.has(resolved)) continue;
      seen.add(resolved);
      const label = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
      out.push({ url: resolved, label: label || resolved });
    } catch {
      // ignore invalid relative link
    }
  }
  return out;
}

function decodeHtmlEntities(str = '') {
  return String(str)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)));
}

function decodeDuckDuckGoRedirect(rawHref = '') {
  const clean = decodeHtmlEntities(String(rawHref || '').trim());
  if (!clean) return '';
  try {
    const abs = clean.startsWith('//') ? `https:${clean}` : clean;
    const parsed = new URL(abs, 'https://duckduckgo.com');
    const uddg = parsed.searchParams.get('uddg');
    if (uddg) return decodeURIComponent(uddg);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    // ignore malformed URL
  }
  return '';
}

export function parseDuckDuckGoResults(html = '', limit = 8) {
  const results = [];
  const seen = new Set();
  const src = String(html || '');

  // Primary: DuckDuckGo HTML endpoint (<a class="result__a" href="...">Title</a> + result__snippet)
  const blockRx = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>([\s\S]{0,1600}?)(?=<a[^>]*class="[^"]*result__a|$)/gi;
  let m;
  while ((m = blockRx.exec(src)) && results.length < limit) {
    const url = decodeDuckDuckGoRedirect(m[1]);
    if (!url || !isSafePublicUrl(url).safe || seen.has(url)) continue;
    const title = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    const snipMatch = m[3].match(/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/i);
    const snippet = snipMatch
      ? decodeHtmlEntities(snipMatch[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()
      : '';
    if (!title) continue;
    seen.add(url);
    results.push({ title, url, snippet: snippet.slice(0, 320), provider: 'duckduckgo' });
  }

  // Fallback: DuckDuckGo Lite endpoint (<a rel="nofollow" href="..." class="result-link">)
  if (results.length === 0) {
    const liteRx = /<a[^>]*class="[^"]*result-link[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    while ((m = liteRx.exec(src)) && results.length < limit) {
      const url = decodeDuckDuckGoRedirect(m[1]);
      if (!url || !isSafePublicUrl(url).safe || seen.has(url)) continue;
      const title = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
      if (!title) continue;
      seen.add(url);
      results.push({ title, url, snippet: '', provider: 'duckduckgo-lite' });
    }
  }

  return results;
}

/**
 * Simple deterministic HTML-to-Markdown fallback when running outside a DOM
 * or when extracting clean markdown from page text/HTML.
 */
export function htmlToCleanMarkdown(html = '') {
  if (!html || typeof html !== 'string') return '';
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n# $1\n')
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n## $1\n')
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '\n### $1\n')
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '- $1\n')
    .replace(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)')
    .replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, '\n$1\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export class BrowserAgent {
  constructor(options = {}) {
    this.cdpUrl = options.cdpUrl || process.env.CHROME_CDP_URL || DEFAULT_CDP_URL;
    this.hasExplicitCdp = Boolean(options.cdpUrl || process.env.CHROME_CDP_URL);
    this.allowManagedFallback = Boolean(options.allowManagedFallback);
    this.allowHttpFallback = Boolean(options.allowHttpFallback);
    this.firecrawlApiKey = options.firecrawlApiKey ?? process.env.FIRECRAWL_API_KEY ?? '';
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
    this.httpTimeoutMs = options.httpTimeoutMs ?? 15000;
    this.headless = options.headless ?? true;
    this.role = options.role || 'browser';
    this.auditLogPath = options.auditLogPath || 'logs/audit.jsonl';
    this.downloadDir = path.resolve(options.downloadDir || 'downloads');
    this.screenshotDir = path.resolve(options.screenshotDir || 'screenshots');
    this.requireConfirmation = options.requireConfirmation ?? true;
    this.confirmAction = options.confirmAction || null;
    this.onHumanTakeover = options.onHumanTakeover || null;
    this.chromium = options.chromium || chromium;
    this.extraSecrets = options.extraSecrets || [];

    this.browser = null;
    this.context = null;
    this.mode = null; // 'cdp' | 'managed' | 'firecrawl' | 'http'
    this.tabs = new Map(); // tabId -> Page
    this.activeTabId = null;
    this.nextTabSeq = 1;
    this.actionLogs = [];
  }

  getModeInfo() {
    const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
    const hasFirecrawl = Boolean(this.firecrawlApiKey || process.env.FIRECRAWL_API_KEY);
    const hasRemoteCdp = Boolean(this.hasExplicitCdp && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(this.cdpUrl));
    const availableModes = [];
    if (hasRemoteCdp || !isServerless) availableModes.push('cdp');
    if (this.allowManagedFallback && !isServerless) availableModes.push('managed');
    if (hasFirecrawl) availableModes.push('firecrawl');
    if (this.allowHttpFallback) availableModes.push('http');
    const activeBackend = this.mode
      ? this.mode
      : hasRemoteCdp
        ? 'cdp'
        : hasFirecrawl
          ? 'firecrawl'
          : this.allowHttpFallback
            ? 'http'
            : 'cdp';
    return {
      isServerless,
      activeMode: activeBackend,
      cdpConfigured: this.hasExplicitCdp,
      remoteCdpConfigured: hasRemoteCdp,
      firecrawlConfigured: hasFirecrawl,
      httpFallbackEnabled: this.allowHttpFallback,
      managedFallbackEnabled: this.allowManagedFallback,
      availableModes,
      searchSupported: true,
      ready: availableModes.length > 0,
    };
  }

  /**
   * Performs live web search using the inbuilt browser tool.
   * Priority: Firecrawl Search API (when configured) -> DuckDuckGo HTML -> DuckDuckGo Lite.
   * Never fabricates results; returns [] with warning if upstream search is unavailable.
   * @param {string} query
   * @param {{ limit?: number }} [options]
   */
  async search(query, options = {}) {
    assertToolAllowed(this.role, 'playwright_snapshot', this.auditLogPath);
    const cleanQuery = String(query || '').trim();
    if (!cleanQuery) {
      throw new Error('Search query is required.');
    }
    const limit = Math.max(1, Math.min(20, Number(options.limit) || 8));
    const warnings = [];
    let results = [];
    let provider = 'none';

    const fcKey = this.firecrawlApiKey || process.env.FIRECRAWL_API_KEY || '';
    if (fcKey && typeof this.fetchImpl === 'function') {
      try {
        const fcRes = await this.fetchImpl('https://api.firecrawl.dev/v1/search', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${fcKey}`,
          },
          body: JSON.stringify({ query: cleanQuery, limit }),
          signal: AbortSignal.timeout(this.httpTimeoutMs),
        });
        if (fcRes.ok) {
          const data = await fcRes.json();
          const items = Array.isArray(data?.data) ? data.data : [];
          for (const item of items) {
            const url = String(item?.url || '').trim();
            if (!url || !isSafePublicUrl(url).safe) continue;
            const snippet = String(item?.description || item?.markdown || '').replace(/\s+/g, ' ').trim().slice(0, 320);
            results.push({
              title: redactSecrets(String(item?.title || url), this.extraSecrets),
              url,
              snippet: redactSecrets(snippet, this.extraSecrets),
              provider: 'firecrawl',
            });
            if (results.length >= limit) break;
          }
          if (results.length > 0) provider = 'firecrawl';
        } else {
          warnings.push(`Firecrawl search HTTP ${fcRes.status}; falling back to live web search.`);
        }
      } catch (err) {
        warnings.push(`Firecrawl search error: ${redactSecrets(err?.message || String(err), this.extraSecrets)}`);
      }
    }

    if (results.length === 0 && typeof this.fetchImpl === 'function') {
      const endpoints = [
        { name: 'duckduckgo', url: `https://html.duckduckgo.com/html/?q=${encodeURIComponent(cleanQuery)}` },
        { name: 'duckduckgo-lite', url: `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(cleanQuery)}` },
      ];
      for (const ep of endpoints) {
        try {
          const resp = await this.fetchImpl(ep.url, {
            method: 'GET',
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
              Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
              'Accept-Language': 'en-US,en;q=0.9',
            },
            signal: AbortSignal.timeout(this.httpTimeoutMs),
          });
          if (!resp.ok) {
            warnings.push(`${ep.name} returned HTTP ${resp.status}`);
            continue;
          }
          const html = (await resp.text()).slice(0, MAX_HTTP_BODY_BYTES);
          const parsed = parseDuckDuckGoResults(html, limit);
          if (parsed.length > 0) {
            results = parsed.map((r) => ({
              ...r,
              title: redactSecrets(r.title, this.extraSecrets),
              snippet: redactSecrets(r.snippet, this.extraSecrets),
            }));
            provider = ep.name;
            break;
          }
          warnings.push(`${ep.name} returned 0 parseable results`);
        } catch (err) {
          warnings.push(`${ep.name} error: ${redactSecrets(err?.message || String(err), this.extraSecrets)}`);
        }
      }
    }

    // Serverless-safe zero-key public JSON API fallback (Wikipedia + Hacker News Algolia + GitHub)
    // when Firecrawl isn't configured and DuckDuckGo rejects datacenter IPs (HTTP 403).
    if (results.length === 0 && typeof this.fetchImpl === 'function') {
      const seenUrls = new Set();
      const pushUnique = (item) => {
        if (!item?.url || !isSafePublicUrl(item.url).safe || seenUrls.has(item.url)) return;
        seenUrls.add(item.url);
        results.push({
          title: redactSecrets(String(item.title || item.url).slice(0, 180), this.extraSecrets),
          url: item.url,
          snippet: redactSecrets(String(item.snippet || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 320), this.extraSecrets),
          provider: item.provider,
        });
      };

      const apiTasks = [
        // 1. Wikipedia Search API (with snippets)
        (async () => {
          const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(cleanQuery)}&srlimit=${Math.min(limit, 5)}&format=json`;
          const resp = await this.fetchImpl(url, {
            method: 'GET',
            headers: { 'User-Agent': 'EvoHarness/1.0 (https://evoharness.vercel.app)' },
            signal: AbortSignal.timeout(Math.min(this.httpTimeoutMs, 6000)),
          });
          if (!resp.ok) throw new Error(`Wikipedia HTTP ${resp.status}`);
          const data = await resp.json();
          const items = Array.isArray(data?.query?.search) ? data.query.search : [];
          return items.map((it) => ({
            title: it.title,
            url: `https://en.wikipedia.org/wiki/${encodeURIComponent(String(it.title || '').replace(/\s+/g, '_'))}`,
            snippet: decodeHtmlEntities(it.snippet || ''),
            provider: 'wikipedia',
          }));
        })(),
        // 2. Hacker News Algolia Search API (live tech/news web links)
        (async () => {
          const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(cleanQuery)}&hitsPerPage=${Math.min(limit, 5)}`;
          const resp = await this.fetchImpl(url, {
            method: 'GET',
            headers: { 'User-Agent': 'EvoHarness/1.0' },
            signal: AbortSignal.timeout(Math.min(this.httpTimeoutMs, 6000)),
          });
          if (!resp.ok) throw new Error(`HN Algolia HTTP ${resp.status}`);
          const data = await resp.json();
          const hits = Array.isArray(data?.hits) ? data.hits : [];
          return hits
            .filter((h) => h.url || h.objectID)
            .map((h) => ({
              title: h.title || h.story_title || 'Hacker News Discussion',
              url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
              snippet: `${h.points ?? 0} pts · ${h.num_comments ?? 0} comments${h.author ? ` · by ${h.author}` : ''}`,
              provider: 'hackernews',
            }));
        })(),
        // 3. GitHub Search API (repositories & docs)
        (async () => {
          const headers = {
            Accept: 'application/vnd.github+json',
            'User-Agent': 'EvoHarness/1.0',
          };
          if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
          const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(cleanQuery)}&per_page=${Math.min(limit, 4)}`;
          const resp = await this.fetchImpl(url, {
            method: 'GET',
            headers,
            signal: AbortSignal.timeout(Math.min(this.httpTimeoutMs, 6000)),
          });
          if (!resp.ok) throw new Error(`GitHub HTTP ${resp.status}`);
          const data = await resp.json();
          const items = Array.isArray(data?.items) ? data.items : [];
          return items.map((repo) => ({
            title: repo.full_name,
            url: repo.html_url,
            snippet: `${repo.description || 'Repository'} (${repo.stargazers_count ?? 0} stars)`,
            provider: 'github',
          }));
        })(),
      ];

      const settled = await Promise.allSettled(apiTasks);
      const usedProviders = new Set();
      for (const s of settled) {
        if (s.status === 'fulfilled') {
          for (const item of s.value) {
            if (results.length >= limit) break;
            pushUnique(item);
            usedProviders.add(item.provider);
          }
        } else {
          warnings.push(redactSecrets(s.reason?.message || String(s.reason), this.extraSecrets));
        }
      }
      if (results.length > 0) {
        provider = Array.from(usedProviders).join('+');
      }
    }

    const sanitized = results.filter((r) => scanUntrustedInput(`${r.title}\n${r.snippet}`).riskLevel !== 'critical');
    this._recordLog({
      action: 'search',
      target: cleanQuery,
      status: sanitized.length > 0 ? 'ok' : 'error',
      details: { provider, count: sanitized.length, warnings },
    });

    return {
      ok: true,
      query: cleanQuery,
      provider,
      results: sanitized,
      warnings,
      fetchedAt: new Date().toISOString(),
    };
  }

  #createHttpPage(initialUrl = '') {
    let currentUrl = initialUrl;
    let currentHtml = '';
    let currentTitle = '';
    let currentMarkdown = '';
    let currentLinks = [];
    let currentProvider = 'http';
    const self = this;

    const doFetch = async (url) => {
      const check = isSafePublicUrl(url);
      if (!check.safe) {
        const err = new Error(`Browser HTTP reader blocked URL: ${check.reason}`);
        err.code = 'SSRF_BLOCKED';
        throw err;
      }

      // Prefer Firecrawl Scrape API when configured (renders JS SPAs on serverless)
      const fcKey = self.firecrawlApiKey || process.env.FIRECRAWL_API_KEY || '';
      if (fcKey && typeof self.fetchImpl === 'function') {
        try {
          const fcRes = await self.fetchImpl('https://api.firecrawl.dev/v1/scrape', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${fcKey}`,
            },
            body: JSON.stringify({ url: check.url, formats: ['markdown', 'html'] }),
            signal: AbortSignal.timeout(self.httpTimeoutMs),
          });
          if (fcRes.ok) {
            const payload = await fcRes.json();
            const d = payload?.data || {};
            currentUrl = d.metadata?.sourceURL || check.url;
            currentHtml = typeof d.html === 'string' ? d.html : '';
            currentTitle = String(d.metadata?.title || extractTitle(currentHtml) || currentUrl);
            currentMarkdown = typeof d.markdown === 'string' && d.markdown.trim()
              ? d.markdown.trim()
              : htmlToCleanMarkdown(currentHtml);
            currentLinks = extractLinks(currentHtml, currentUrl);
            currentProvider = 'firecrawl';
            self.mode = 'firecrawl';
            return;
          }
        } catch {
          // Fall through cleanly to direct SSRF-safe HTTP reader
        }
      }

      let nextUrl = check.url;
      let resp = null;
      for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        const hopCheck = isSafePublicUrl(nextUrl);
        if (!hopCheck.safe) {
          const err = new Error(`Redirect blocked by SSRF guard: ${hopCheck.reason}`);
          err.code = 'SSRF_BLOCKED';
          throw err;
        }
        resp = await self.fetchImpl(hopCheck.url, {
          method: 'GET',
          redirect: 'manual',
          headers: {
            'User-Agent': 'EvoHarness-BrowserReader/1.0 (+https://github.com/vgiridhar07-boop/EvoHarness)',
            Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.5',
          },
          signal: AbortSignal.timeout(self.httpTimeoutMs),
        });
        if ([301, 302, 303, 307, 308].includes(resp.status)) {
          const loc = resp.headers?.get?.('location');
          if (!loc) break;
          nextUrl = new URL(loc, hopCheck.url).href;
          continue;
        }
        break;
      }

      if (!resp || !resp.ok) {
        throw new Error(`HTTP ${resp?.status || 'ERR'} fetching ${check.url}`);
      }

      const contentType = String(resp.headers?.get?.('content-type') || '').toLowerCase();
      const rawText = (await resp.text()).slice(0, MAX_HTTP_BODY_BYTES);
      currentUrl = nextUrl;
      currentProvider = 'http';
      self.mode = 'http';

      if (contentType.includes('application/json')) {
        currentHtml = rawText;
        currentTitle = `JSON: ${new URL(currentUrl).hostname}`;
        currentMarkdown = '```json\n' + rawText.slice(0, 12000) + '\n```';
        currentLinks = [];
      } else if (contentType.includes('text/plain')) {
        currentHtml = rawText;
        currentTitle = new URL(currentUrl).hostname;
        currentMarkdown = rawText.slice(0, 20000).trim();
        currentLinks = [];
      } else {
        currentHtml = rawText;
        currentTitle = extractTitle(rawText) || currentUrl;
        currentMarkdown = htmlToCleanMarkdown(rawText).slice(0, 20000);
        currentLinks = extractLinks(rawText, currentUrl);
      }
    };

    return {
      _isHttpFallback: true,
      _provider: () => currentProvider,
      _markdown: () => currentMarkdown,
      _links: () => currentLinks,
      url: () => currentUrl,
      title: async () => currentTitle,
      content: async () => currentHtml,
      goto: async (url) => {
        await doFetch(url);
      },
      click: async () => {
        const err = new Error('Interactive click requires a live Playwright/CDP browser (set CHROME_CDP_URL to a remote CDP endpoint).');
        err.code = 'INTERACTIVE_UNAVAILABLE';
        throw err;
      },
      fill: async () => {
        const err = new Error('Interactive fill requires a live Playwright/CDP browser (set CHROME_CDP_URL to a remote CDP endpoint).');
        err.code = 'INTERACTIVE_UNAVAILABLE';
        throw err;
      },
      screenshot: async () => {
        const err = new Error('Screenshot capture requires a live Playwright/CDP browser (set CHROME_CDP_URL to a remote CDP endpoint).');
        err.code = 'INTERACTIVE_UNAVAILABLE';
        throw err;
      },
      accessibility: null,
      close: async () => {},
    };
  }

  #createHttpContext() {
    const pages = [];
    const self = this;
    return {
      pages: () => pages,
      newPage: async () => {
        const page = self.#createHttpPage();
        pages.push(page);
        return page;
      },
      cookies: async () => [],
    };
  }

  _recordLog(entry) {
    const redactedEntry = redactSecrets(
      {
        timestamp: new Date().toISOString(),
        redacted: true,
        ...entry,
      },
      this.extraSecrets
    );
    const validated = validateWithSchema(BrowserActionLogSchema, redactedEntry);
    this.actionLogs.push(validated);
    logAuditEvent(
      {
        eventType: 'browser_action',
        ...validated,
      },
      this.auditLogPath
    );
    return validated;
  }

  async connect() {
    assertToolAllowed(this.role, 'playwright_cdp', this.auditLogPath);
    if (this.context) return { mode: this.mode, cdpUrl: this.cdpUrl };

    try {
      const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
      const isLocalCdp = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(this.cdpUrl);
      // On serverless without a remote CDP URL, skip slow localhost:9222 connection refusal
      if (isServerless && isLocalCdp && this.allowHttpFallback) {
        throw new Error('Localhost CDP is unavailable in serverless runtime');
      }
      this.browser = await this.chromium.connectOverCDP(this.cdpUrl);
      const contexts = typeof this.browser.contexts === 'function' ? this.browser.contexts() : [];
      this.context = contexts[0] || (await this.browser.newContext({ acceptDownloads: true }));
      this.mode = 'cdp';
      this._syncExistingPages();
      this._recordLog({
        action: 'connect_cdp',
        url: this.cdpUrl,
        status: 'ok',
        details: { mode: 'cdp' },
      });
      return { mode: 'cdp', cdpUrl: this.cdpUrl };
    } catch (cdpErr) {
      if (this.allowManagedFallback) {
        try {
          this.browser = await this.chromium.launch({ headless: this.headless });
          this.context = await this.browser.newContext({ acceptDownloads: true });
          this.mode = 'managed';
          this._syncExistingPages();
          this._recordLog({
            action: 'connect_managed_fallback',
            status: 'ok',
            details: { mode: 'managed', reason: cdpErr?.message || String(cdpErr) },
          });
          return { mode: 'managed', cdpUrl: this.cdpUrl };
        } catch (managedErr) {
          if (!this.allowHttpFallback) throw managedErr;
          cdpErr = managedErr;
        }
      }

      if (this.allowHttpFallback) {
        this.browser = null;
        this.context = this.#createHttpContext();
        this.mode = (this.firecrawlApiKey || process.env.FIRECRAWL_API_KEY) ? 'firecrawl' : 'http';
        this._recordLog({
          action: 'connect_http_fallback',
          status: 'ok',
          details: { mode: this.mode, reason: cdpErr?.message || String(cdpErr) },
        });
        return { mode: this.mode, cdpUrl: this.cdpUrl };
      }

      const instructions = formatCdpLaunchInstructions(this.cdpUrl);
      this._recordLog({
        action: 'connect_cdp',
        url: this.cdpUrl,
        status: 'error',
        details: { error: cdpErr?.message || String(cdpErr) },
      });
      const err = new Error(`${instructions}\nOriginal error: ${cdpErr?.message || cdpErr}`);
      err.code = 'CDP_UNAVAILABLE';
      err.instructions = instructions;
      throw err;
    }
  }

  _syncExistingPages() {
    if (!this.context || typeof this.context.pages !== 'function') return;
    for (const page of this.context.pages()) {
      const id = `tab-${this.nextTabSeq++}`;
      this.tabs.set(id, page);
      if (!this.activeTabId) this.activeTabId = id;
    }
  }

  async _ensurePage(tabId = null) {
    if (!this.context) await this.connect();
    const targetId = tabId || this.activeTabId;
    if (targetId && this.tabs.has(targetId)) {
      return { tabId: targetId, page: this.tabs.get(targetId) };
    }
    return this.newTab();
  }

  async newTab(url = null) {
    if (!this.context) await this.connect();
    const page = await this.context.newPage();
    const tabId = `tab-${this.nextTabSeq++}`;
    this.tabs.set(tabId, page);
    this.activeTabId = tabId;
    this._recordLog({
      action: 'new_tab',
      target: tabId,
      status: 'ok',
    });
    if (url) {
      await this.navigate(url, tabId);
    }
    return { tabId, page };
  }

  listTabs() {
    const out = [];
    for (const [tabId, page] of this.tabs.entries()) {
      out.push({
        tabId,
        active: tabId === this.activeTabId,
        url: typeof page.url === 'function' ? page.url() : '',
      });
    }
    return out;
  }

  switchTab(tabId) {
    if (!this.tabs.has(tabId)) {
      throw new Error(`Unknown tab "${tabId}".`);
    }
    this.activeTabId = tabId;
    this._recordLog({
      action: 'switch_tab',
      target: tabId,
      url: typeof this.tabs.get(tabId).url === 'function' ? this.tabs.get(tabId).url() : undefined,
      status: 'ok',
    });
    return this.tabs.get(tabId);
  }

  async closeTab(tabId) {
    const page = this.tabs.get(tabId);
    if (!page) return false;
    if (typeof page.close === 'function') {
      await page.close();
    }
    this.tabs.delete(tabId);
    if (this.activeTabId === tabId) {
      this.activeTabId = this.tabs.keys().next().value || null;
    }
    this._recordLog({
      action: 'close_tab',
      target: tabId,
      status: 'ok',
    });
    return true;
  }

  async open(url, options = {}) {
    return this.navigate(url, options.tabId || null, options);
  }

  async navigate(url, tabId = null, options = {}) {
    assertToolAllowed(this.role, 'playwright_navigate', this.auditLogPath);
    const { tabId: resolvedTabId, page } = await this._ensurePage(tabId);
    await page.goto(url, { waitUntil: options.waitUntil || 'domcontentloaded' });

    const currentUrl = typeof page.url === 'function' ? page.url() : url;
    const html = typeof page.content === 'function' ? await page.content() : '';
    const gate = await this._checkCaptchaOrAuthWall(currentUrl, html, resolvedTabId);

    this._recordLog({
      action: 'navigate',
      url: currentUrl,
      target: resolvedTabId,
      status: gate.paused ? 'paused_for_human' : 'ok',
      details: gate.paused ? { reason: gate.reason } : undefined,
    });

    return { tabId: resolvedTabId, url: currentUrl, pausedForHuman: gate.paused, reason: gate.reason };
  }

  async _checkCaptchaOrAuthWall(url, content, tabId) {
    const combined = `${url || ''}\n${content || ''}`;
    const matched = CAPTCHA_AUTH_PATTERNS.find((rx) => rx.test(combined));
    if (!matched) return { paused: false, reason: null };

    const reason = `CAPTCHA or auth-wall detected (${matched.source})`;
    if (typeof this.onHumanTakeover === 'function') {
      await this.onHumanTakeover({ reason, url, tabId });
    }
    return { paused: true, reason };
  }

  async _gateConsequentialAction(action, target, url, options = {}) {
    const isConsequential =
      options.consequential === true ||
      CONSEQUENTIAL_ACTION_PATTERN.test(`${action} ${target || ''}`);

    if (!isConsequential || !this.requireConfirmation) return true;

    let approved = false;
    if (typeof this.confirmAction === 'function') {
      approved = Boolean(await this.confirmAction({ action, target, url }));
    }

    if (!approved) {
      this._recordLog({
        action,
        target,
        url,
        status: 'blocked',
        details: { reason: 'Confirmation gate denied or missing confirmAction handler' },
      });
      throw new Error(`Consequential browser action "${action}" on "${target}" was blocked by confirmation gate.`);
    }
    return true;
  }

  async snapshot(tabId = null) {
    assertToolAllowed(this.role, 'playwright_snapshot', this.auditLogPath);
    const { tabId: resolvedTabId, page } = await this._ensurePage(tabId);
    const url = typeof page.url === 'function' ? page.url() : '';
    const title = typeof page.title === 'function' ? await page.title() : '';
    const html = typeof page.content === 'function' ? await page.content() : '';
    const markdown =
      typeof page._markdown === 'function' && page._markdown()
        ? page._markdown()
        : htmlToCleanMarkdown(html);
    const links = typeof page._links === 'function' ? page._links() : extractLinks(html, url);
    const provider = typeof page._provider === 'function' ? page._provider() : (this.mode || 'cdp');
    const accessibility =
      page.accessibility && typeof page.accessibility.snapshot === 'function'
        ? await page.accessibility.snapshot()
        : null;

    const injectionScan = scanUntrustedInput(markdown);
    const gate = await this._checkCaptchaOrAuthWall(url, html, resolvedTabId);

    this._recordLog({
      action: 'snapshot',
      url,
      target: resolvedTabId,
      status: gate.paused ? 'paused_for_human' : 'ok',
      details: {
        title,
        mode: provider,
        markdownLength: markdown.length,
        injectionRisk: injectionScan.riskLevel,
      },
    });

    return {
      tabId: resolvedTabId,
      url,
      title,
      mode: provider,
      markdown: redactSecrets(markdown, this.extraSecrets),
      links,
      accessibility,
      security: injectionScan,
      pausedForHuman: gate.paused,
      pauseReason: gate.reason,
    };
  }

  async click(selector, options = {}) {
    assertToolAllowed(this.role, 'playwright_action', this.auditLogPath);
    const { tabId, page } = await this._ensurePage(options.tabId || null);
    const url = typeof page.url === 'function' ? page.url() : undefined;

    await this._gateConsequentialAction('click', selector, url, options);
    await page.click(selector, options.playwrightOptions);

    this._recordLog({
      action: 'click',
      target: selector,
      url,
      status: 'ok',
      details: { tabId },
    });
  }

  async fill(selector, value, options = {}) {
    assertToolAllowed(this.role, 'playwright_action', this.auditLogPath);
    const { tabId, page } = await this._ensurePage(options.tabId || null);
    const url = typeof page.url === 'function' ? page.url() : undefined;

    await this._gateConsequentialAction('fill', selector, url, options);
    await page.fill(selector, value, options.playwrightOptions);

    this._recordLog({
      action: 'fill',
      target: selector,
      url,
      status: 'ok',
      details: { tabId, value: options.sensitive ? '[REDACTED]' : redactSecrets(value, this.extraSecrets) },
    });
  }

  async screenshot(options = {}) {
    assertToolAllowed(this.role, 'playwright_screenshot', this.auditLogPath);
    const { tabId, page } = await this._ensurePage(options.tabId || null);
    const url = typeof page.url === 'function' ? page.url() : undefined;

    fs.mkdirSync(this.screenshotDir, { recursive: true });
    const fileName = options.fileName || `shot-${Date.now()}.png`;
    const targetPath = path.resolve(this.screenshotDir, fileName);
    if (!targetPath.startsWith(this.screenshotDir + path.sep) && targetPath !== this.screenshotDir) {
      throw new Error(`Screenshot path "${fileName}" escapes sandbox directory.`);
    }

    const buffer = await page.screenshot({ path: targetPath, fullPage: Boolean(options.fullPage) });
    this._recordLog({
      action: 'screenshot',
      target: targetPath,
      url,
      status: 'ok',
      details: { tabId },
    });
    return { path: targetPath, buffer };
  }

  async download(triggerFn, options = {}) {
    assertToolAllowed(this.role, 'playwright_action', this.auditLogPath);
    const { tabId, page } = await this._ensurePage(options.tabId || null);
    const url = typeof page.url === 'function' ? page.url() : undefined;

    fs.mkdirSync(this.downloadDir, { recursive: true });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      triggerFn(page),
    ]);

    const suggested = typeof download.suggestedFilename === 'function'
      ? download.suggestedFilename()
      : `download-${Date.now()}`;
    const safeName = path.basename(options.fileName || suggested);
    const destPath = path.resolve(this.downloadDir, safeName);
    if (!destPath.startsWith(this.downloadDir + path.sep)) {
      throw new Error(`Download path "${safeName}" escapes sandbox directory.`);
    }
    if (options.fileName && (options.fileName.includes('..') || path.isAbsolute(options.fileName))) {
      throw new Error(`Unsafe download filename "${options.fileName}" rejected by sandbox.`);
    }

    await download.saveAs(destPath);
    this._recordLog({
      action: 'download',
      target: destPath,
      url,
      status: 'ok',
      details: { tabId },
    });
    return { path: destPath, filename: safeName };
  }

  async getRedactedCookies() {
    if (!this.context || typeof this.context.cookies !== 'function') return [];
    const cookies = await this.context.cookies();
    return cookies.map((c) => redactSecrets({ ...c, cookie: c.value }, this.extraSecrets));
  }

  getActionLogs() {
    return [...this.actionLogs];
  }

  async close() {
    if (this.browser && typeof this.browser.close === 'function') {
      await this.browser.close();
    }
    this.browser = null;
    this.context = null;
    this.tabs.clear();
    this.activeTabId = null;
  }
}
