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
    this.allowManagedFallback = Boolean(options.allowManagedFallback);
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
    this.mode = null; // 'cdp' | 'managed'
    this.tabs = new Map(); // tabId -> Page
    this.activeTabId = null;
    this.nextTabSeq = 1;
    this.actionLogs = [];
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
      if (!this.allowManagedFallback) {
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
    const markdown = htmlToCleanMarkdown(html);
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
        markdownLength: markdown.length,
        injectionRisk: injectionScan.riskLevel,
      },
    });

    return {
      tabId: resolvedTabId,
      url,
      title,
      markdown: redactSecrets(markdown, this.extraSecrets),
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
