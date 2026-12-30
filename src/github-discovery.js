import fs from 'node:fs';
import path from 'node:path';
import { SkillRecommendationSchema } from './schemas.js';
import { scanUntrustedInput } from './security.js';
import { assertExternalSearchAuthorized } from './skill-resolution-gate.js';

const GITHUB_API_BASE = 'https://api.github.com';

/**
 * GitHub REST/Search API client for discovering skills, MCP servers, and tools.
 * Supports optional GITHUB_TOKEN, graceful rate-limit handling, and deterministic offline cache fallback.
 */
export class GitHubDiscovery {
  /**
   * @param {object} [options]
   * @param {string} [options.token]
   * @param {typeof fetch} [options.fetchImpl]
   * @param {string} [options.cachePath]
   * @param {Record<string, object>} [options.offlineCache]
   */
  constructor(options = {}) {
    this.token = options.token ?? process.env.GITHUB_TOKEN ?? '';
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.cachePath = options.cachePath ?? path.resolve(process.cwd(), 'runs/cache/github-discovery.json');
    this.offlineCache = options.offlineCache ?? this.#loadDiskCache();
  }

  #loadDiskCache() {
    try {
      if (this.cachePath && fs.existsSync(this.cachePath)) {
        return JSON.parse(fs.readFileSync(this.cachePath, 'utf8'));
      }
    } catch {
      // Ignore corrupt cache and start fresh
    }
    return {};
  }

  #saveDiskCache() {
    if (!this.cachePath) return;
    try {
      fs.mkdirSync(path.dirname(this.cachePath), { recursive: true });
      fs.writeFileSync(this.cachePath, JSON.stringify(this.offlineCache, null, 2), 'utf8');
    } catch {
      // Non-fatal cache write error
    }
  }

  #headers() {
    const headers = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'harness-skill-discovery/1.0',
    };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }
    return headers;
  }

  async #fetchJson(url, cacheKey) {
    if (typeof this.fetchImpl !== 'function') {
      if (cacheKey && this.offlineCache[cacheKey]) {
        return { data: this.offlineCache[cacheKey], fromCache: true, rateLimited: false };
      }
      throw new Error(`No fetch implementation available and no offline cache for ${cacheKey || url}`);
    }

    try {
      const res = await this.fetchImpl(url, { headers: this.#headers() });
      const remaining = res.headers?.get?.('x-ratelimit-remaining');
      const isRateLimited = res.status === 403 || res.status === 429 || remaining === '0';

      if (!res.ok) {
        if (isRateLimited && cacheKey && this.offlineCache[cacheKey]) {
          return { data: this.offlineCache[cacheKey], fromCache: true, rateLimited: true };
        }
        throw new Error(`GitHub API error ${res.status} for ${url}`);
      }

      const data = await res.json();
      if (cacheKey) {
        this.offlineCache[cacheKey] = data;
        this.#saveDiskCache();
      }
      return { data, fromCache: false, rateLimited: false };
    } catch (err) {
      if (cacheKey && this.offlineCache[cacheKey]) {
        return { data: this.offlineCache[cacheKey], fromCache: true, rateLimited: true, error: err.message };
      }
      throw err;
    }
  }

  async #fetchText(url, cacheKey) {
    if (typeof this.fetchImpl !== 'function') {
      return cacheKey && this.offlineCache[cacheKey] ? String(this.offlineCache[cacheKey]) : '';
    }
    try {
      const res = await this.fetchImpl(url, {
        headers: {
          ...this.#headers(),
          Accept: 'application/vnd.github.raw+json',
        },
      });
      if (!res.ok) {
        return cacheKey && this.offlineCache[cacheKey] ? String(this.offlineCache[cacheKey]) : '';
      }
      const text = await res.text();
      if (cacheKey) {
        this.offlineCache[cacheKey] = text;
        this.#saveDiskCache();
      }
      return text;
    } catch {
      return cacheKey && this.offlineCache[cacheKey] ? String(this.offlineCache[cacheKey]) : '';
    }
  }

  /**
   * Searches GitHub repositories for skills, MCP servers, or browser/research tools.
   * @param {string} query
   * @param {{ limit?: number }} [options]
   */
  async searchRepositories(query, options = {}) {
    const limit = options.limit ?? 5;
    const encoded = encodeURIComponent(query);
    const url = `${GITHUB_API_BASE}/search/repositories?q=${encoded}&sort=stars&order=desc&per_page=${limit}`;
    const cacheKey = `search:${query}:${limit}`;

    const { data, fromCache, rateLimited } = await this.#fetchJson(url, cacheKey);
    const items = Array.isArray(data?.items) ? data.items : [];
    return { items, fromCache, rateLimited };
  }

  /**
   * Inspects a repository's metadata, README, package manifest, SKILL.md, recent commits, and security risk.
   * @param {object} repo - GitHub repository object (or { full_name, html_url, description, archived, license, pushed_at, stargazers_count })
   * @param {string} taskObjective
   */
  async inspectRepository(repo, taskObjective = '') {
    const fullName = repo.full_name || repo.name;
    const defaultBranch = repo.default_branch || 'main';
    const rawBase = `https://raw.githubusercontent.com/${fullName}/${defaultBranch}`;

    const [readme, pkgJsonText, pyprojectText, skillMd, commitsRes] = await Promise.all([
      this.#fetchText(`${rawBase}/README.md`, `file:${fullName}:README.md`),
      this.#fetchText(`${rawBase}/package.json`, `file:${fullName}:package.json`),
      this.#fetchText(`${rawBase}/pyproject.toml`, `file:${fullName}:pyproject.toml`),
      this.#fetchText(`${rawBase}/SKILL.md`, `file:${fullName}:SKILL.md`),
      this.#fetchJson(
        `${GITHUB_API_BASE}/repos/${fullName}/commits?per_page=5`,
        `commits:${fullName}`
      ).catch(() => ({ data: [], fromCache: false })),
    ]);

    const combinedText = [repo.description || '', readme, pkgJsonText, pyprojectText, skillMd].join('\n');
    const scan = scanUntrustedInput(combinedText);
    const securityFindings = scan.findings.map((f) => `[${f.severity}] ${f.type}: ${f.match}`);

    const scores = this.#scoreRepository({
      repo,
      readme,
      pkgJsonText,
      pyprojectText,
      skillMd,
      commits: Array.isArray(commitsRes.data) ? commitsRes.data : [],
      scan,
      taskObjective,
    });

    const recommendedAction = this.#decideAction(scores, Boolean(repo.archived), scan);

    return SkillRecommendationSchema.parse({
      name: fullName,
      source: 'github',
      url: repo.html_url || `https://github.com/${fullName}`,
      description: repo.description || '',
      scores,
      securityFindings,
      archived: Boolean(repo.archived),
      license: repo.license?.spdx_id ?? repo.license?.name ?? null,
      recommendedAction,
    });
  }

  /**
   * Searches, inspects, scores, and ranks GitHub candidates for a task objective.
   * @param {string} query
   * @param {string} [taskObjective]
   * @param {{ limit?: number, resolutionDecision?: object, explicitUserSearch?: boolean, enforceSkillGate?: boolean }} [options]
   */
  async discover(query, taskObjective = query, options = {}) {
    if (options.enforceSkillGate === true || options.resolutionDecision !== undefined) {
      assertExternalSearchAuthorized({
        resolutionDecision: options.resolutionDecision ?? null,
        explicitUserSearch: options.explicitUserSearch === true,
        source: 'GitHubDiscovery.discover',
      });
    }
    const { items, fromCache, rateLimited } = await this.searchRepositories(query, options);
    const recommendations = await Promise.all(
      items.map((repo) => this.inspectRepository(repo, taskObjective))
    );
    recommendations.sort((a, b) => b.scores.overall - a.scores.overall);
    return {
      query,
      fromCache,
      rateLimited,
      recommendations,
    };
  }

  #scoreRepository({ repo, readme, pkgJsonText, pyprojectText, skillMd, commits, scan, taskObjective }) {
    // 1. Task Relevance (0..1)
    const corpus = `${repo.full_name || ''} ${repo.description || ''} ${readme} ${skillMd}`.toLowerCase();
    const terms = taskObjective
      .toLowerCase()
      .split(/\W+/)
      .filter((w) => w.length >= 3);
    const uniqueTerms = Array.from(new Set(terms));
    const matchedTerms = uniqueTerms.filter((t) => corpus.includes(t));
    const taskRelevance = uniqueTerms.length > 0
      ? Math.min(1, matchedTerms.length / Math.max(1, Math.min(uniqueTerms.length, 6)))
      : 0.5;

    // 2. Compatibility (0..1)
    let compatibility = 0.2;
    if (skillMd) compatibility += 0.35;
    if (pkgJsonText) {
      compatibility += 0.3;
      if (pkgJsonText.includes('"module"') || pkgJsonText.includes('@modelcontextprotocol/sdk')) {
        compatibility += 0.15;
      }
    } else if (pyprojectText) {
      compatibility += 0.2;
    }
    compatibility = Math.min(1, compatibility);

    // 3. Maintenance / Reliability (0..1)
    let maintenance = 0.2;
    if (commits.length > 0) maintenance += 0.3;
    if ((repo.stargazers_count || 0) >= 50) maintenance += 0.25;
    else if ((repo.stargazers_count || 0) >= 10) maintenance += 0.15;
    if (repo.license) maintenance += 0.15;
    if (repo.pushed_at) {
      const ageDays = (Date.now() - Date.parse(repo.pushed_at)) / (1000 * 60 * 60 * 24);
      if (Number.isFinite(ageDays) && ageDays < 180) maintenance += 0.1;
    }
    if (repo.archived) maintenance = Math.min(maintenance, 0.1);
    maintenance = Math.min(1, maintenance);

    // 4. Security Risk (0..1 where 0 is safe, 1 is critical)
    const riskMap = { none: 0, low: 0.2, medium: 0.5, high: 0.8, critical: 1 };
    const securityRisk = riskMap[scan.riskLevel] ?? 0;

    // Overall weighted score (penalized by securityRisk)
    const rawOverall =
      taskRelevance * 0.4 +
      compatibility * 0.25 +
      maintenance * 0.2 +
      (1 - securityRisk) * 0.15;
    const overall = Number(Math.max(0, Math.min(1, rawOverall)).toFixed(4));

    return {
      taskRelevance: Number(taskRelevance.toFixed(4)),
      compatibility: Number(compatibility.toFixed(4)),
      maintenance: Number(maintenance.toFixed(4)),
      securityRisk: Number(securityRisk.toFixed(4)),
      overall,
    };
  }

  #decideAction(scores, archived, scan) {
    if (archived || scan.riskLevel === 'critical' || scores.securityRisk >= 0.8) {
      return 'reject';
    }
    if (scores.overall >= 0.7 && scores.securityRisk === 0) {
      return 'install';
    }
    if (scores.overall >= 0.4) {
      return 'review';
    }
    return 'skip';
  }
}

export function createGitHubDiscovery(options = {}) {
  return new GitHubDiscovery(options);
}
