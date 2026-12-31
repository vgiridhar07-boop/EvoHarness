import {
  ResearchReportSchema,
  validateWithSchema,
} from './schemas.js';
import {
  assertToolAllowed,
  logAuditEvent,
  redactSecrets,
  scanUntrustedInput,
} from './security.js';

export const PROVIDER_PRIORITY = ['firecrawl', 'github', 'playwright', 'mcp'];

function isValidHttpUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function normalizeText(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTopicKey(claim) {
  const words = normalizeText(claim).split(' ').filter((w) => w.length > 3);
  return words.slice(0, 4).join(' ');
}

function detectPolarConflict(claimA, claimB) {
  const a = normalizeText(claimA);
  const b = normalizeText(claimB);
  const negMarkers = ['not ', 'no ', 'never ', 'deprecated', 'unsupported', 'disabled', 'false'];
  const aNeg = negMarkers.some((m) => a.includes(m));
  const bNeg = negMarkers.some((m) => b.includes(m));
  if (aNeg !== bNeg) return true;

  const numsA = a.match(/\b\d+(?:\.\d+)?\b/g) || [];
  const numsB = b.match(/\b\d+(?:\.\d+)?\b/g) || [];
  if (numsA.length > 0 && numsB.length > 0 && numsA[0] !== numsB[0]) {
    return true;
  }
  return false;
}

export class ResearchEngine {
  constructor(options = {}) {
    this.role = options.role || 'researcher';
    this.auditLogPath = options.auditLogPath || 'logs/audit.jsonl';
    this.fetchImpl = options.fetch || globalThis.fetch;
    this.firecrawlApiKey = options.firecrawlApiKey ?? process.env.FIRECRAWL_API_KEY ?? '';
    this.githubToken = options.githubToken ?? process.env.GITHUB_TOKEN ?? '';
    this.browserAgent = options.browserAgent || null;
    this.mcpClients = options.mcpClients || [];
    this.customProviders = options.providers || {};
  }

  async _queryFirecrawl(query, options = {}) {
    assertToolAllowed(this.role, 'firecrawl', this.auditLogPath);

    if (this.customProviders.firecrawl) {
      return this.customProviders.firecrawl(query, options);
    }

    if (!this.firecrawlApiKey) {
      return {
        skipped: true,
        warning:
          'FIRECRAWL_API_KEY is not configured; skipping Firecrawl and falling back to GitHub API, Playwright/CDP, and MCP providers.',
        findings: [],
      };
    }

    const res = await this.fetchImpl('https://api.firecrawl.dev/v1/search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.firecrawlApiKey}`,
      },
      body: JSON.stringify({ query, limit: options.limit || 5 }),
    });

    if (!res.ok) {
      return {
        skipped: false,
        warning: `Firecrawl API returned HTTP ${res.status}; falling back to secondary providers.`,
        findings: [],
      };
    }

    const data = await res.json();
    const items = Array.isArray(data?.data) ? data.data : [];
    return {
      skipped: false,
      findings: items.map((item) => ({
        claim: item.markdown || item.description || item.title || '',
        sourceUrl: item.url || '',
        provider: 'firecrawl',
        confidence: 0.75,
        verified: false,
      })),
    };
  }

  async _queryGitHub(query, options = {}) {
    assertToolAllowed(this.role, 'github_api', this.auditLogPath);

    if (this.customProviders.github) {
      return this.customProviders.github(query, options);
    }

    const headers = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'harness-research-engine',
    };
    if (this.githubToken) {
      headers.Authorization = `Bearer ${this.githubToken}`;
    }

    const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&per_page=${options.limit || 5}`;
    const res = await this.fetchImpl(url, { headers });
    if (!res.ok) {
      return {
        warning: `GitHub API returned HTTP ${res.status}.`,
        findings: [],
      };
    }

    const data = await res.json();
    const items = Array.isArray(data?.items) ? data.items : [];
    return {
      findings: items.map((repo) => ({
        claim: `${repo.full_name}: ${repo.description || 'No description'} (stars: ${repo.stargazers_count ?? 0})`,
        sourceUrl: repo.html_url || '',
        provider: 'github',
        confidence: 0.7,
        verified: false,
      })),
    };
  }

  async _queryPlaywright(query, options = {}) {
    assertToolAllowed(this.role, 'playwright_read', this.auditLogPath);

    if (this.customProviders.playwright) {
      return this.customProviders.playwright(query, options);
    }

    if (!this.browserAgent) {
      return { findings: [] };
    }

    const findings = [];
    if (Array.isArray(options.urls) && options.urls.length > 0) {
      for (const targetUrl of options.urls) {
        if (!isValidHttpUrl(targetUrl)) continue;
        await this.browserAgent.navigate(targetUrl);
        const snap = await this.browserAgent.snapshot();
        if (snap.markdown) {
          findings.push({
            claim: snap.markdown.slice(0, 500),
            sourceUrl: snap.url || targetUrl,
            provider: 'playwright',
            confidence: 0.65,
            verified: false,
          });
        }
      }
    } else if (
      typeof this.browserAgent.search === 'function' &&
      query &&
      (options.useBrowserSearch === true || options._allowBrowserSearchFallback === true)
    ) {
      const searchRes = await this.browserAgent.search(query, { limit: options.limit || 5 });
      for (const r of searchRes?.results || []) {
        if (!isValidHttpUrl(r.url)) continue;
        findings.push({
          claim: `${r.title}${r.snippet ? ` — ${r.snippet}` : ''}`.slice(0, 500),
          sourceUrl: r.url,
          provider: `browser:${searchRes.provider || 'search'}`,
          confidence: 0.68,
          verified: false,
        });
      }
    }
    return { findings };
  }

  async _queryMcpProviders(query, options = {}) {
    assertToolAllowed(this.role, 'mcp_call', this.auditLogPath);

    if (this.customProviders.mcp) {
      return this.customProviders.mcp(query, options);
    }

    if (!this.mcpClients.length) return { findings: [] };

    const findings = [];
    for (const client of this.mcpClients) {
      const toolName = options.mcpToolName || 'search';
      const res = await client.callTool(toolName, { query });
      const entries = Array.isArray(res?.findings) ? res.findings : [];
      for (const entry of entries) {
        findings.push({
          claim: entry.claim || entry.text || '',
          sourceUrl: entry.sourceUrl || entry.url || '',
          provider: `mcp:${client.name || 'server'}`,
          confidence: entry.confidence ?? 0.6,
          verified: false,
        });
      }
    }
    return { findings };
  }

  /**
   * Execute multi-provider research in priority order:
   * firecrawl -> github -> playwright -> mcp
   */
  async research(query, options = {}) {
    const providersUsed = [];
    const fallbackWarnings = [];
    const rawFindings = [];

    const steps = [
      { name: 'firecrawl', fn: () => this._queryFirecrawl(query, options) },
      { name: 'github', fn: () => this._queryGitHub(query, options) },
      { name: 'playwright', fn: () => this._queryPlaywright(query, { ...options, _allowBrowserSearchFallback: rawFindings.length === 0 }) },
      { name: 'mcp', fn: () => this._queryMcpProviders(query, options) },
    ];

    for (const step of steps) {
      try {
        const res = await step.fn();
        if (res?.warning) fallbackWarnings.push(res.warning);
        const list = Array.isArray(res?.findings) ? res.findings : [];
        if (!res?.skipped && (list.length > 0 || step.name !== 'firecrawl')) {
          if (list.length > 0) providersUsed.push(step.name);
        }
        rawFindings.push(...list);
      } catch (err) {
        fallbackWarnings.push(`${step.name} provider error: ${redactSecrets(err?.message || String(err))}`);
      }
    }

    // Strict URL provenance + prompt-injection/secret sanitization (zero fabrication)
    const findings = [];
    for (const item of rawFindings) {
      if (!item || !item.claim || !isValidHttpUrl(item.sourceUrl)) continue;
      const scan = scanUntrustedInput(item.claim);
      if (!scan.safe && scan.riskLevel === 'critical') {
        fallbackWarnings.push(`Dropped finding from ${item.sourceUrl} due to critical injection/hook risk.`);
        continue;
      }
      findings.push({
        claim: redactSecrets(String(item.claim).trim()),
        sourceUrl: item.sourceUrl,
        provider: item.provider || 'unknown',
        confidence: typeof item.confidence === 'number' ? item.confidence : 0.5,
        verified: Boolean(item.verified),
      });
    }

    // Cross-source verification & conflict detection
    const conflicts = [];
    for (let i = 0; i < findings.length; i++) {
      for (let j = i + 1; j < findings.length; j++) {
        const a = findings[i];
        const b = findings[j];
        if (a.provider === b.provider && a.sourceUrl === b.sourceUrl) continue;

        const topicA = extractTopicKey(a.claim);
        const topicB = extractTopicKey(b.claim);
        if (!topicA || topicA !== topicB) continue;

        if (detectPolarConflict(a.claim, b.claim)) {
          conflicts.push({
            topic: topicA,
            sources: [a.sourceUrl, b.sourceUrl],
            summary: `Conflicting claims between ${a.provider} (${a.sourceUrl}) and ${b.provider} (${b.sourceUrl}).`,
          });
        } else {
          a.verified = true;
          b.verified = true;
          a.confidence = Math.min(1, Math.max(a.confidence, 0.85));
          b.confidence = Math.min(1, Math.max(b.confidence, 0.85));
        }
      }
    }

    const summary =
      findings.length > 0
        ? `Collected ${findings.length} sourced finding(s) across ${providersUsed.length} provider(s) (${findings.filter((f) => f.verified).length} cross-verified, ${conflicts.length} conflict(s)).`
        : `No verified findings with valid URL provenance for query "${query}".`;

    const report = validateWithSchema(ResearchReportSchema, {
      query,
      providersUsed,
      fallbackWarnings,
      findings,
      conflicts,
      summary,
    });

    logAuditEvent(
      {
        eventType: 'research_report',
        query,
        providersUsed,
        findingCount: report.findings.length,
        conflictCount: report.conflicts.length,
      },
      this.auditLogPath
    );

    return report;
  }
}
