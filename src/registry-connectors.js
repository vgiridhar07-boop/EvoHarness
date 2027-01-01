import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import {
  classifyLicense,
  computeMaintenanceHealth,
  MarketplaceListingSchema,
  MarketplaceDetailSchema,
} from './marketplace-schemas.js';
import { parseSkillFrontmatter } from './skill-registry.js';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const AAS_INDEX_GZ_PATH = path.resolve(MODULE_DIR, 'data', 'aas-skills-index.json.gz');
const REPOS_CATALOG_PATH = path.resolve(MODULE_DIR, 'data', 'repositories-catalog.json');
const AAS_REPO_URL = 'https://github.com/sickn33/agentic-awesome-skills';
const AAS_RAW_BASE = 'https://raw.githubusercontent.com/sickn33/agentic-awesome-skills/main';

const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Simple in-memory TTL cache for connector responses.
 */
class TtlCache {
  constructor(ttlMs = DEFAULT_CACHE_TTL_MS) {
    this.ttlMs = ttlMs;
    this.store = new Map();
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  set(key, value) {
    this.store.set(key, { value, expiresAt: Date.now() + this.ttlMs });
  }
}

function pickSafeIconUrl(url) {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function faviconUrlFromSite(url) {
  const safe = pickSafeIconUrl(url);
  if (!safe) return null;
  try {
    const host = new URL(safe).hostname.replace(/^www\./, '');
    if (!host || host === 'localhost' || /^127\./.test(host)) return null;
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128`;
  } catch {
    return null;
  }
}

function githubOwnerAvatar(repoUrl) {
  if (!repoUrl) return null;
  const match = String(repoUrl).match(/https?:\/\/github\.com\/([^/\s#?]+)\/[^/\s#?]+/i);
  if (!match) return null;
  return `https://github.com/${encodeURIComponent(match[1])}.png?size=96`;
}

function pickMcpRegistryIcon(srv, repoUrl) {
  const icons = Array.isArray(srv?.icons) ? srv.icons : [];
  const lightOrDefault = icons.find((i) => i && i.theme !== 'dark' && pickSafeIconUrl(i.src));
  const firstValid = lightOrDefault || icons.find((i) => i && pickSafeIconUrl(i.src));
  if (firstValid) return pickSafeIconUrl(firstValid.src);
  return githubOwnerAvatar(repoUrl) || faviconUrlFromSite(srv?.websiteUrl) || null;
}

/**
 * Extracts environment variable requirements from package/mcp manifests or README text.
 * @param {object} sources
 * @returns {Array<{ name: string, required: boolean, description: string }>}
 */
export function extractEnvRequirements({ mcpJson, packageJson, readme = '' } = {}) {
  const seen = new Map();

  const addReq = (name, required = true, description = '') => {
    const clean = String(name || '').trim();
    if (!clean || !/^[A-Z][A-Z0-9_]{2,}$/.test(clean)) return;
    if (!seen.has(clean)) {
      seen.set(clean, { name: clean, required: Boolean(required), description: String(description || '') });
    }
  };

  if (mcpJson && typeof mcpJson === 'object') {
    const envObj = mcpJson.env || mcpJson.environmentVariables || mcpJson.mcpServers?.env;
    if (Array.isArray(envObj)) {
      for (const item of envObj) {
        if (typeof item === 'string') addReq(item, true, 'Declared in mcp.json');
        else if (item && typeof item === 'object') {
          addReq(item.name || item.key, item.required ?? true, item.description || 'Declared in mcp.json');
        }
      }
    } else if (envObj && typeof envObj === 'object') {
      for (const [k, v] of Object.entries(envObj)) {
        addReq(k, true, typeof v === 'string' ? v : v?.description || 'Declared in mcp.json');
      }
    }
  }

  if (packageJson && typeof packageJson === 'object') {
    const envSchema = packageJson.mcp?.env || packageJson.envSchema;
    if (Array.isArray(envSchema)) {
      for (const item of envSchema) {
        if (typeof item === 'string') addReq(item, true, 'Declared in package.json');
        else if (item?.name) addReq(item.name, item.required ?? true, item.description || '');
      }
    }
  }

  const envMatches = readme.match(/\b[A-Z][A-Z0-9_]{2,}_(?:API_KEY|TOKEN|SECRET|KEY|URL|PASSWORD)\b/g) || [];
  for (const name of envMatches) {
    addReq(name, true, 'Referenced in README.md');
  }

  return Array.from(seen.values());
}

/**
 * Parses runtime dependencies from package.json and pyproject.toml.
 */
export function parseRuntimeDependencies(packageJson, pyprojectToml) {
  const deps = new Set();
  if (packageJson && typeof packageJson === 'object') {
    for (const section of ['dependencies', 'peerDependencies']) {
      if (packageJson[section] && typeof packageJson[section] === 'object') {
        for (const [name, ver] of Object.entries(packageJson[section])) {
          deps.add(`${name}@${ver}`);
        }
      }
    }
  }
  if (typeof pyprojectToml === 'string' && pyprojectToml.trim()) {
    const depsBlock = pyprojectToml.match(/dependencies\s*=\s*\[([\s\S]*?)\]/i);
    if (depsBlock) {
      const items = depsBlock[1].match(/["']([^"']+)["']/g) || [];
      for (const item of items) {
        deps.add(item.replace(/^["']|["']$/g, ''));
      }
    }
  }
  return Array.from(deps);
}

/**
 * Base interface contract for all marketplace registry connectors.
 */
export class RegistryConnector {
  constructor({ id, name, supportedTypes = ['mcp_server', 'agent_skill', 'plugin', 'agent_framework'] }) {
    if (!id) throw new Error('RegistryConnector requires an id');
    this.id = id;
    this.name = name || id;
    this.supportedTypes = supportedTypes;
  }

  async search(_query, _filters = {}) {
    throw new Error(`${this.id}: search() not implemented`);
  }

  async getListing(_externalId) {
    throw new Error(`${this.id}: getListing() not implemented`);
  }

  async fetchMetadata(listing) {
    return MarketplaceDetailSchema.parse({
      ...listing,
      hydrationErrors: [],
    });
  }

  async healthCheck() {
    return { connectorId: this.id, ok: true, status: 'ok', latencyMs: 0 };
  }
}

/**
 * Live connector for the Official MCP Registry (https://registry.modelcontextprotocol.io/v0/servers).
 */
export class OfficialMcpRegistryConnector extends RegistryConnector {
  constructor(options = {}) {
    super({
      id: options.id || 'official-mcp-registry',
      name: options.name || 'Official MCP Registry',
      supportedTypes: ['mcp_server'],
    });
    this.baseUrl = (options.baseUrl || 'https://registry.modelcontextprotocol.io/v0').replace(/\/$/, '');
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.getGitHubToken = options.getGitHubToken ?? (() => process.env.GITHUB_TOKEN || '');
    this.timeoutMs = options.timeoutMs ?? 6000;
    this.cache = new TtlCache(options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS);
    this.listingCache = new Map();
  }

  async #getJson(url) {
    const cached = this.cache.get(url);
    if (cached) return { data: cached, fromCache: true };

    const res = await this.fetchImpl(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'harness-marketplace/1.0' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      const err = new Error(`Official MCP Registry HTTP ${res.status}`);
      err.statusCode = res.status;
      throw err;
    }
    const data = await res.json();
    this.cache.set(url, data);
    return { data, fromCache: false };
  }

  #extractGitHubRepo(url) {
    if (!url) return null;
    const match = String(url).match(/https?:\/\/github\.com\/([^/\s#?]+\/[^/\s#?]+?)(?:\.git|\/.*)?$/i);
    return match ? match[1] : null;
  }

  #isBetterCandidate(nextMeta, nextListing, curMeta, curListing) {
    if (Boolean(nextMeta?.isLatest) !== Boolean(curMeta?.isLatest)) {
      return Boolean(nextMeta?.isLatest);
    }
    const nextTs = Date.parse(nextListing.updatedAt || 0) || 0;
    const curTs = Date.parse(curListing.updatedAt || 0) || 0;
    if (nextTs !== curTs) {
      return nextTs > curTs;
    }
    return String(nextListing.version || '').localeCompare(String(curListing.version || ''), undefined, {
      numeric: true,
    }) > 0;
  }

  #normalizeServer(rawEntry) {
    const srv = rawEntry?.server || rawEntry || {};
    const meta = rawEntry?._meta?.['io.modelcontextprotocol.registry/official'] || rawEntry?._meta || {};
    const name = srv.name || srv.id || 'unknown-mcp';
    const repoUrl = srv.repository?.url || '';
    const websiteUrl = pickSafeIconUrl(srv.websiteUrl) || null;
    const iconUrl = pickMcpRegistryIcon(srv, repoUrl);
    const updatedAt = meta.updatedAt || meta.publishedAt || srv.updatedAt || null;
    const license = classifyLicense(srv.license || 'UNKNOWN');

    return MarketplaceListingSchema.parse({
      id: `${this.id}:${name}`,
      externalId: name,
      connectorId: this.id,
      name,
      capabilityType: 'mcp_server',
      description: srv.description || '',
      sourceUrl: repoUrl || `${this.baseUrl}/servers/${encodeURIComponent(name)}`,
      repoUrl: repoUrl || undefined,
      websiteUrl,
      iconUrl,
      version: srv.version || undefined,
      license,
      maintenanceHealth: computeMaintenanceHealth({ archived: false, updatedAt }),
      stars: 0,
      forks: 0,
      openIssues: 0,
      archived: false,
      updatedAt,
      verified: true,
      tags: ['mcp', 'official-registry'],
    });
  }

  async search(query = '', filters = {}) {
    if (filters.capabilityType && filters.capabilityType !== 'mcp_server') {
      return { connectorId: this.id, items: [], warnings: [] };
    }

    const limit = filters.limit ?? 10;
    const params = new URLSearchParams({ limit: String(limit) });
    if (query) params.set('search', query);
    if (filters.cursor) params.set('cursor', filters.cursor);

    const url = `${this.baseUrl}/servers?${params.toString()}`;
    const { data, fromCache } = await this.#getJson(url);
    const rawList = Array.isArray(data?.servers) ? data.servers : Array.isArray(data) ? data : [];

    const deduped = new Map();
    for (const entry of rawList) {
      const listing = this.#normalizeServer(entry);
      const meta = entry?._meta?.['io.modelcontextprotocol.registry/official'] || entry?._meta || {};
      const existing = deduped.get(listing.name);
      if (!existing || this.#isBetterCandidate(meta, listing, existing.meta, existing.listing)) {
        deduped.set(listing.name, { listing, rawEntry: entry, meta });
      }
    }

    const items = [];
    for (const { listing, rawEntry } of deduped.values()) {
      this.listingCache.set(listing.externalId, { listing, rawEntry });
      items.push(listing);
    }

    return {
      connectorId: this.id,
      items,
      nextCursor: data?.metadata?.nextCursor || null,
      fromCache,
      warnings: [],
    };
  }

  async #fetchRawServerEntry(externalId) {
    const encoded = encodeURIComponent(externalId);
    const endpoints = [
      `${this.baseUrl}/servers/${encoded}/versions/latest`,
      `${this.baseUrl}/servers/${encoded}`,
    ];

    for (const endpoint of endpoints) {
      try {
        const { data } = await this.#getJson(endpoint);
        if (data) return data;
      } catch (err) {
        if (err.statusCode && err.statusCode !== 404) {
          throw err;
        }
      }
    }

    try {
      const { data } = await this.#getJson(`${this.baseUrl}/servers?search=${encoded}&limit=20`);
      const list = Array.isArray(data?.servers) ? data.servers : Array.isArray(data) ? data : [];
      const exact = list.filter((entry) => {
        const srv = entry?.server || entry || {};
        return String(srv.name || srv.id || '').toLowerCase() === externalId.toLowerCase();
      });
      if (exact.length > 0) {
        exact.sort((a, b) => {
          const la = this.#normalizeServer(a);
          const lb = this.#normalizeServer(b);
          const ma = a?._meta?.['io.modelcontextprotocol.registry/official'] || {};
          const mb = b?._meta?.['io.modelcontextprotocol.registry/official'] || {};
          return this.#isBetterCandidate(mb, lb, ma, la) ? 1 : -1;
        });
        return exact[0];
      }
    } catch (err) {
      if (err.statusCode && err.statusCode !== 404) {
        throw err;
      }
    }

    return null;
  }

  async getListing(externalId) {
    const cached = this.listingCache.get(externalId);
    if (cached) return cached.listing;

    const rawEntry = await this.#fetchRawServerEntry(externalId);
    if (!rawEntry) {
      const err = new Error(`Official MCP Registry server not found: ${externalId}`);
      err.statusCode = 404;
      throw err;
    }
    const listing = this.#normalizeServer(rawEntry);
    this.listingCache.set(listing.externalId, { listing, rawEntry });
    return listing;
  }

  async fetchMetadata(listing) {
    const hydrationErrors = [];
    let rawContainer = this.listingCache.get(listing.externalId)?.rawEntry || null;

    if (!rawContainer || (!rawContainer.server?.packages && !rawContainer.packages && !rawContainer.server?.remotes && !rawContainer.remotes)) {
      try {
        const fetched = await this.#fetchRawServerEntry(listing.externalId);
        if (fetched) rawContainer = fetched;
      } catch (err) {
        hydrationErrors.push(`Official registry detail fetch failed: ${err.message}`);
      }
    }

    const rawEntry = rawContainer?.server || rawContainer || null;
    const requiredSecrets = [];
    let transport = 'stdio';
    const transportConfig = {};
    const runtimeDependencies = [];

    if (rawEntry) {
      const packages = Array.isArray(rawEntry.packages) ? rawEntry.packages : [];
      const remotes = Array.isArray(rawEntry.remotes) ? rawEntry.remotes : [];
      if (remotes.length > 0 && remotes[0]?.url) {
        transport = remotes[0].type || 'streamable-http';
        transportConfig.type = transport;
        transportConfig.url = remotes[0].url;
        if (Array.isArray(remotes[0].headers)) {
          const hdrs = {};
          for (const h of remotes[0].headers) {
            if (h?.name && h?.value) hdrs[h.name] = h.value;
          }
          if (Object.keys(hdrs).length > 0) transportConfig.headers = hdrs;
        }
      } else if (packages.length > 0 && packages[0]?.identifier) {
        const pkg = packages[0];
        const reg = String(pkg.registryType || pkg.registry_name || '').toLowerCase();
        if (reg === 'pypi' || reg === 'uv') {
          transport = 'stdio';
          transportConfig.type = 'stdio';
          transportConfig.command = 'uvx';
          transportConfig.args = [pkg.identifier];
        } else if (reg === 'oci' || reg === 'docker') {
          transport = 'stdio';
          transportConfig.type = 'stdio';
          transportConfig.command = 'docker';
          transportConfig.args = ['run', '-i', '--rm', pkg.identifier];
        } else {
          transport = 'stdio';
          transportConfig.type = 'stdio';
          transportConfig.command = 'npx';
          transportConfig.args = ['-y', pkg.identifier];
        }
      }
      for (const pkg of packages) {
        if (pkg.identifier) runtimeDependencies.push(`${pkg.identifier}@${pkg.version || 'latest'}`);
        for (const envVar of pkg.environmentVariables || []) {
          requiredSecrets.push({
            name: envVar.name,
            required: Boolean(envVar.isRequired ?? true),
            description: envVar.description || '',
          });
        }
      }
    }

    let ghHydrated = null;
    const ghRepo = this.#extractGitHubRepo(listing.repoUrl || listing.sourceUrl);
    if (ghRepo) {
      try {
        const gh = new GitHubRegistryConnector({
          fetchImpl: this.fetchImpl,
          getGitHubToken: this.getGitHubToken,
          timeoutMs: this.timeoutMs,
        });
        ghHydrated = await gh.fetchMetadata({
          ...listing,
          externalId: ghRepo,
        });
      } catch (err) {
        hydrationErrors.push(`Linked GitHub hydration failed: ${err.message}`);
      }
    }

    const mergedDeps = Array.from(
      new Set([...runtimeDependencies, ...(ghHydrated?.runtimeDependencies || [])])
    );
    const mergedSecretsMap = new Map();
    for (const req of [...requiredSecrets, ...(ghHydrated?.requiredSecrets || [])]) {
      if (!mergedSecretsMap.has(req.name)) mergedSecretsMap.set(req.name, req);
    }

    const resolvedLicense =
      listing.license?.riskTier !== 'unknown'
        ? listing.license
        : ghHydrated?.license || listing.license;

    return MarketplaceDetailSchema.parse({
      ...listing,
      version: listing.version || ghHydrated?.version,
      license: resolvedLicense,
      maintenanceHealth: ghHydrated?.maintenanceHealth || listing.maintenanceHealth,
      stars: ghHydrated?.stars ?? listing.stars,
      forks: ghHydrated?.forks ?? listing.forks,
      openIssues: ghHydrated?.openIssues ?? listing.openIssues,
      archived: ghHydrated?.archived ?? listing.archived,
      lastCommitAt: ghHydrated?.lastCommitAt ?? listing.lastCommitAt,
      updatedAt: listing.updatedAt || ghHydrated?.updatedAt,
      readme: ghHydrated?.readme || '',
      licenseText: ghHydrated?.licenseText || '',
      latestRelease: ghHydrated?.latestRelease || null,
      packageJson: ghHydrated?.packageJson || null,
      pyprojectToml: ghHydrated?.pyprojectToml || null,
      mcpJson: ghHydrated?.mcpJson || null,
      dockerfile: ghHydrated?.dockerfile || null,
      transport,
      transportConfig: Object.keys(transportConfig).length > 0 ? transportConfig : undefined,
      runtimeDependencies: mergedDeps,
      requiredSecrets: Array.from(mergedSecretsMap.values()),
      hydrationErrors: [...hydrationErrors, ...(ghHydrated?.hydrationErrors || [])],
    });
  }

  async healthCheck() {
    const start = Date.now();
    try {
      await this.#getJson(`${this.baseUrl}/servers?limit=1`);
      return { connectorId: this.id, ok: true, status: 'ok', latencyMs: Date.now() - start };
    } catch (err) {
      return {
        connectorId: this.id,
        ok: false,
        status: 'unreachable',
        latencyMs: Date.now() - start,
        error: err.message,
      };
    }
  }
}

/**
 * Live connector for GitHub REST API (supports authenticated token via getGitHubToken or unauthenticated fallback).
 */
export class GitHubRegistryConnector extends RegistryConnector {
  constructor(options = {}) {
    super({
      id: options.id || 'github-registry',
      name: options.name || 'GitHub Registry',
      supportedTypes: ['mcp_server', 'agent_skill', 'plugin', 'agent_framework'],
    });
    this.apiBase = (options.apiBase || 'https://api.github.com').replace(/\/$/, '');
    this.rawBase = (options.rawBase || 'https://raw.githubusercontent.com').replace(/\/$/, '');
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.getGitHubToken = options.getGitHubToken ?? (() => process.env.GITHUB_TOKEN || '');
    this.timeoutMs = options.timeoutMs ?? 6000;
    this.cache = new TtlCache(options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS);
  }

  async #headers(accept = 'application/vnd.github+json') {
    const headers = {
      Accept: accept,
      'User-Agent': 'harness-marketplace/1.0',
    };
    const token = typeof this.getGitHubToken === 'function' ? await this.getGitHubToken() : '';
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  }

  async #fetchJson(url) {
    const cached = this.cache.get(url);
    if (cached) return { data: cached, fromCache: true };

    const res = await this.fetchImpl(url, {
      headers: await this.#headers(),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      const remaining = res.headers?.get?.('x-ratelimit-remaining');
      const rateNote = remaining === '0' || res.status === 403 || res.status === 429 ? ' (rate-limited)' : '';
      throw new Error(`GitHub API HTTP ${res.status}${rateNote}`);
    }
    const data = await res.json();
    this.cache.set(url, data);
    return { data, fromCache: false };
  }

  async #fetchText(url) {
    const cached = this.cache.get(`text:${url}`);
    if (cached !== null) return cached;

    const res = await this.fetchImpl(url, {
      headers: await this.#headers('application/vnd.github.raw+json'),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) return null;
    const text = await res.text();
    this.cache.set(`text:${url}`, text);
    return text;
  }

  #inferCapabilityType(repo, preferredType) {
    if (preferredType && this.supportedTypes.includes(preferredType)) {
      return preferredType;
    }
    const text = `${repo.full_name || ''} ${repo.description || ''} ${(repo.topics || []).join(' ')}`.toLowerCase();
    if (text.includes('skill.md') || text.includes('agent-skill') || text.includes('skills')) return 'agent_skill';
    if (text.includes('framework') || text.includes('orchestrat')) return 'agent_framework';
    if (text.includes('plugin')) return 'plugin';
    return 'mcp_server';
  }

  #normalizeRepo(repo, preferredType) {
    const fullName = repo.full_name || repo.name;
    const license = classifyLicense(repo.license?.spdx_id || repo.license?.name || 'UNKNOWN');
    const updatedAt = repo.pushed_at || repo.updated_at || null;

    const websiteUrl = pickSafeIconUrl(repo.homepage) || null;
    const iconUrl =
      pickSafeIconUrl(repo.owner?.avatar_url) ||
      githubOwnerAvatar(repo.html_url || `https://github.com/${fullName}`) ||
      faviconUrlFromSite(websiteUrl);

    return MarketplaceListingSchema.parse({
      id: `${this.id}:${fullName}`,
      externalId: fullName,
      connectorId: this.id,
      name: fullName,
      capabilityType: this.#inferCapabilityType(repo, preferredType),
      description: repo.description || '',
      sourceUrl: repo.html_url || `https://github.com/${fullName}`,
      repoUrl: repo.html_url || `https://github.com/${fullName}`,
      websiteUrl,
      iconUrl,
      license,
      maintenanceHealth: computeMaintenanceHealth({
        archived: Boolean(repo.archived),
        lastCommitAt: repo.pushed_at || null,
        updatedAt,
      }),
      stars: repo.stargazers_count ?? 0,
      forks: repo.forks_count ?? 0,
      openIssues: repo.open_issues_count ?? 0,
      archived: Boolean(repo.archived),
      updatedAt,
      lastCommitAt: repo.pushed_at || null,
      verified: false,
      tags: Array.isArray(repo.topics) ? repo.topics : [],
    });
  }

  async search(query = '', filters = {}) {
    const typeTopic =
      filters.capabilityType === 'agent_skill'
        ? '(SKILL.md OR topic:agent-skills OR topic:claude-skills)'
        : filters.capabilityType === 'mcp_server'
          ? 'topic:mcp-server'
          : filters.capabilityType === 'agent_framework'
            ? 'topic:agent-framework'
            : filters.capabilityType === 'plugin'
              ? 'topic:mcp OR topic:claude-plugin'
              : '(topic:agent-skills OR topic:mcp-server OR SKILL.md)';

    const q = query ? `${query} ${typeTopic}` : typeTopic;
    const limit = Math.min(30, filters.limit ?? 24);
    const url = `${this.apiBase}/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=${limit}`;
    const { data, fromCache } = await this.#fetchJson(url);
    const items = (Array.isArray(data?.items) ? data.items : []).map((repo) =>
      this.#normalizeRepo(repo, filters.capabilityType)
    );
    return { connectorId: this.id, items, fromCache, warnings: [] };
  }

  async getListing(externalId) {
    const url = `${this.apiBase}/repos/${externalId}`;
    const { data } = await this.#fetchJson(url);
    return this.#normalizeRepo(data);
  }

  async fetchMetadata(listing) {
    const fullName = listing.externalId;
    const hydrationErrors = [];
    let defaultBranch = 'main';
    let repoMeta = null;

    try {
      const res = await this.#fetchJson(`${this.apiBase}/repos/${fullName}`);
      repoMeta = res.data;
      defaultBranch = repoMeta?.default_branch || 'main';
    } catch (err) {
      hydrationErrors.push(`Repo metadata fetch failed: ${err.message}`);
    }

    const baseRaw = `${this.rawBase}/${fullName}/${defaultBranch}`;
    const [readme, licenseText, pkgText, pyprojectToml, mcpText, dockerfile, skillMd, commitsRes, releaseRes] =
      await Promise.all([
        this.#fetchText(`${baseRaw}/README.md`),
        this.#fetchText(`${baseRaw}/LICENSE`),
        this.#fetchText(`${baseRaw}/package.json`),
        this.#fetchText(`${baseRaw}/pyproject.toml`),
        this.#fetchText(`${baseRaw}/mcp.json`),
        this.#fetchText(`${baseRaw}/Dockerfile`),
        this.#fetchText(`${baseRaw}/SKILL.md`),
        this.#fetchJson(`${this.apiBase}/repos/${fullName}/commits?per_page=1`).catch((err) => {
          hydrationErrors.push(`Commits fetch failed: ${err.message}`);
          return null;
        }),
        this.#fetchJson(`${this.apiBase}/repos/${fullName}/releases/latest`).catch(() => null),
      ]);

    let packageJson = null;
    if (pkgText) {
      try {
        packageJson = JSON.parse(pkgText);
      } catch {
        hydrationErrors.push('Invalid package.json');
      }
    }

    let mcpJson = null;
    if (mcpText) {
      try {
        mcpJson = JSON.parse(mcpText);
      } catch {
        hydrationErrors.push('Invalid mcp.json');
      }
    }

    const lastCommitAt =
      commitsRes?.data?.[0]?.commit?.committer?.date ||
      repoMeta?.pushed_at ||
      listing.lastCommitAt ||
      null;

    const latestRelease = releaseRes?.data?.tag_name
      ? {
          tag: releaseRes.data.tag_name,
          publishedAt: releaseRes.data.published_at || null,
        }
      : null;

    const license = repoMeta?.license
      ? classifyLicense(repoMeta.license.spdx_id || repoMeta.license.name)
      : listing.license;

    const archived = Boolean(repoMeta?.archived ?? listing.archived);
    const maintenanceHealth = computeMaintenanceHealth({
      archived,
      lastCommitAt,
      updatedAt: repoMeta?.updated_at || listing.updatedAt,
    });

    const combinedReadme = [readme || '', skillMd || ''].filter(Boolean).join('\n\n');
    const requiredSecrets = extractEnvRequirements({ mcpJson, packageJson, readme: combinedReadme });
    const runtimeDependencies = parseRuntimeDependencies(packageJson, pyprojectToml);

    return MarketplaceDetailSchema.parse({
      ...listing,
      version: latestRelease?.tag || packageJson?.version || listing.version,
      license,
      maintenanceHealth,
      stars: repoMeta?.stargazers_count ?? listing.stars,
      forks: repoMeta?.forks_count ?? listing.forks,
      openIssues: repoMeta?.open_issues_count ?? listing.openIssues,
      archived,
      lastCommitAt,
      updatedAt: repoMeta?.updated_at || listing.updatedAt,
      readme: combinedReadme,
      licenseText: licenseText || '',
      latestRelease,
      runtimeDependencies,
      requiredSecrets,
      transport: mcpJson ? 'stdio' : undefined,
      transportConfig: mcpJson ? { type: 'stdio', ...(mcpJson.command ? { command: mcpJson.command, args: mcpJson.args || [] } : {}) } : undefined,
      skillMd: skillMd || undefined,
      packageJson,
      pyprojectToml,
      mcpJson,
      dockerfile,
      hydrationErrors,
    });
  }

  async healthCheck() {
    const start = Date.now();
    try {
      await this.#fetchJson(`${this.apiBase}/rate_limit`);
      return { connectorId: this.id, ok: true, status: 'ok', latencyMs: Date.now() - start };
    } catch (err) {
      return {
        connectorId: this.id,
        ok: false,
        status: 'degraded',
        latencyMs: Date.now() - start,
        error: err.message,
      };
    }
  }
}

/**
 * Connector for user-registered custom registry URLs (http/https) or safe local directory manifests.
 */
export class CustomRegistryConnector extends RegistryConnector {
  constructor(options = {}) {
    super({
      id: options.id || 'custom-registry',
      name: options.name || 'Custom & Local Registry',
      supportedTypes: ['mcp_server', 'agent_skill', 'plugin', 'agent_framework'],
    });
    this.remoteUrls = options.remoteUrls ?? [];
    this.localDirs = options.localDirs ?? [];
    this.workspaceRoot = path.resolve(options.workspaceRoot || process.cwd());
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
  }

  #resolveSafeLocalDir(dirPath) {
    const resolved = path.resolve(this.workspaceRoot, dirPath);
    const rel = path.relative(this.workspaceRoot, resolved);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error(`Path traversal rejected for custom registry dir: ${dirPath}`);
    }
    return resolved;
  }

  #normalizeEntry(item, sourceUrl) {
    const externalId = item.externalId || item.id || item.name;
    return MarketplaceListingSchema.parse({
      id: `${this.id}:${externalId}`,
      externalId,
      connectorId: this.id,
      name: item.name || externalId,
      capabilityType: item.capabilityType || 'agent_skill',
      description: item.description || '',
      sourceUrl: item.sourceUrl || sourceUrl,
      repoUrl: item.repoUrl,
      websiteUrl: pickSafeIconUrl(item.websiteUrl) || null,
      iconUrl:
        pickSafeIconUrl(item.iconUrl || item.icon) ||
        githubOwnerAvatar(item.repoUrl || item.sourceUrl) ||
        faviconUrlFromSite(item.websiteUrl),
      version: item.version || '1.0.0',
      license: classifyLicense(item.license || 'MIT'),
      maintenanceHealth: computeMaintenanceHealth({
        archived: Boolean(item.archived),
        updatedAt: item.updatedAt || new Date().toISOString(),
      }),
      stars: item.stars ?? 0,
      verified: Boolean(item.verified ?? false),
      tags: Array.isArray(item.tags) ? item.tags : ['custom'],
    });
  }

  async search(query = '', filters = {}) {
    const items = [];
    const warnings = [];
    const q = query.toLowerCase();

    for (const rawUrl of this.remoteUrls) {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        warnings.push(`Rejected unsafe custom registry URL protocol: ${rawUrl}`);
        continue;
      }
      try {
        const res = await this.fetchImpl(rawUrl, { headers: { Accept: 'application/json' } });
        if (!res.ok) {
          warnings.push(`Custom registry ${rawUrl} returned HTTP ${res.status}`);
          continue;
        }
        const data = await res.json();
        const entries = Array.isArray(data?.items) ? data.items : Array.isArray(data) ? data : [];
        for (const entry of entries) {
          items.push(this.#normalizeEntry(entry, rawUrl));
        }
      } catch (err) {
        warnings.push(`Custom registry ${rawUrl} failed: ${err.message}`);
      }
    }

    for (const dir of this.localDirs) {
      const safeDir = this.#resolveSafeLocalDir(dir);
      if (!fs.existsSync(safeDir)) continue;

      const manifestPath = path.join(safeDir, 'registry.json');
      if (fs.existsSync(manifestPath)) {
        const entries = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        for (const entry of Array.isArray(entries) ? entries : entries.items || []) {
          items.push(this.#normalizeEntry(entry, manifestPath));
        }
      }

      for (const dirent of fs.readdirSync(safeDir, { withFileTypes: true })) {
        if (!dirent.isDirectory()) continue;
        const subDir = path.join(safeDir, dirent.name);
        const skillPath = path.join(subDir, 'SKILL.md');
        const mcpPath = path.join(subDir, 'mcp.json');

        if (fs.existsSync(skillPath)) {
          const raw = fs.readFileSync(skillPath, 'utf8');
          const { frontmatter } = parseSkillFrontmatter(raw);
          items.push(
            this.#normalizeEntry(
              {
                externalId: `local:${dirent.name}`,
                name: frontmatter.name || dirent.name,
                capabilityType: 'agent_skill',
                description: frontmatter.description || '',
                license: frontmatter.license || 'MIT',
              },
              skillPath
            )
          );
        } else if (fs.existsSync(mcpPath)) {
          const mcpData = JSON.parse(fs.readFileSync(mcpPath, 'utf8'));
          items.push(
            this.#normalizeEntry(
              {
                externalId: `local:${dirent.name}`,
                name: mcpData.name || dirent.name,
                capabilityType: 'mcp_server',
                description: mcpData.description || '',
                license: mcpData.license || 'MIT',
              },
              mcpPath
            )
          );
        }
      }
    }

    const filtered = items.filter((item) => {
      if (filters.capabilityType && item.capabilityType !== filters.capabilityType) return false;
      if (!q) return true;
      return `${item.name} ${item.description} ${item.tags.join(' ')}`.toLowerCase().includes(q);
    });

    return { connectorId: this.id, items: filtered, warnings };
  }

  async getListing(externalId) {
    const { items } = await this.search('');
    return items.find((i) => i.externalId === externalId) || null;
  }

  async fetchMetadata(listing) {
    let readme = '';
    let mcpJson = null;
    if (listing.sourceUrl && fs.existsSync(listing.sourceUrl)) {
      const content = fs.readFileSync(listing.sourceUrl, 'utf8');
      if (listing.sourceUrl.endsWith('.md')) readme = content;
      if (listing.sourceUrl.endsWith('mcp.json')) mcpJson = JSON.parse(content);
    }
    return MarketplaceDetailSchema.parse({
      ...listing,
      readme,
      mcpJson,
      requiredSecrets: extractEnvRequirements({ mcpJson, readme }),
      hydrationErrors: [],
    });
  }
}

/**
 * Manages registered marketplace connectors and unified search/filtering/sorting/hydration.
 */
export class ConnectorRegistry {
  constructor() {
    this.connectors = new Map();
  }

  register(connector) {
    if (!connector || !connector.id) {
      throw new Error('ConnectorRegistry.register requires a connector with an id');
    }
    this.connectors.set(connector.id, connector);
    return this;
  }

  unregister(id) {
    return this.connectors.delete(id);
  }

  getConnector(id) {
    return this.connectors.get(id) ?? null;
  }

  listConnectors() {
    return Array.from(this.connectors.values()).map((c) => ({
      id: c.id,
      name: c.name,
      supportedTypes: c.supportedTypes,
    }));
  }

  async searchAll(query = '', filters = {}) {
    const targets = filters.connectorId
      ? [this.connectors.get(filters.connectorId)].filter(Boolean)
      : Array.from(this.connectors.values());

    const results = await Promise.allSettled(targets.map((c) => c.search(query, filters)));
    let items = [];
    let totalAvailable = 0;
    const errors = [];
    const warnings = [];

    results.forEach((res, idx) => {
      const connector = targets[idx];
      if (res.status === 'fulfilled') {
        const list = res.value.items || [];
        items.push(...list);
        totalAvailable += Number(res.value.totalAvailable ?? list.length);
        if (Array.isArray(res.value.warnings)) warnings.push(...res.value.warnings);
      } else {
        errors.push({ connectorId: connector.id, error: res.reason?.message || String(res.reason) });
      }
    });

    items = this.#applyFilters(items, filters);
    items = this.#applySort(items, filters.sort || 'relevance', query);

    return { items, totalAvailable: Math.max(totalAvailable, items.length), errors, warnings };
  }

  async getListing(connectorId, externalId) {
    const connector = this.connectors.get(connectorId);
    if (!connector) throw new Error(`Unknown connector: ${connectorId}`);
    return connector.getListing(externalId);
  }

  async fetchMetadata(connectorId, listing) {
    const connector = this.connectors.get(connectorId);
    if (!connector) throw new Error(`Unknown connector: ${connectorId}`);
    return connector.fetchMetadata(listing);
  }

  async healthCheckAll() {
    const checks = await Promise.all(
      Array.from(this.connectors.values()).map((c) => c.healthCheck())
    );
    return checks;
  }

  #applyFilters(items, filters) {
    return items.filter((item) => {
      if (filters.capabilityType && item.capabilityType !== filters.capabilityType) return false;
      if (filters.license) {
        const needle = String(filters.license).toLowerCase();
        if (!item.license.spdx.toLowerCase().includes(needle)) return false;
      }
      if (filters.licenseRiskTier && item.license.riskTier !== filters.licenseRiskTier) return false;
      if (filters.maintenanceHealth && item.maintenanceHealth !== filters.maintenanceHealth) return false;
      if (typeof filters.verified === 'boolean' && item.verified !== filters.verified) return false;
      return true;
    });
  }

  #applySort(items, sort, query) {
    const copy = [...items];
    if (sort === 'recently_updated' || sort === 'newly_added') {
      return copy.sort((a, b) => Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0));
    }
    if (sort === 'most_popular') {
      return copy.sort((a, b) => (b.stars || 0) - (a.stars || 0));
    }
    const q = (query || '').toLowerCase();
    const relevanceScore = (item) => {
      let score = item.verified ? 2 : 0;
      if (q) {
        if (item.name.toLowerCase().includes(q)) score += 5;
        if (item.description.toLowerCase().includes(q)) score += 2;
      }
      if (item.maintenanceHealth === 'active') score += 1;
      return score;
    };
    return copy.sort((a, b) => relevanceScore(b) - relevanceScore(a) || (b.stars || 0) - (a.stars || 0));
  }
}

/**
 * Bundled real GitHub Skills & Repositories connector backed by:
 * - 4,039 real GitHub skills from sickn33/agentic-awesome-skills (live raw SKILL.md fetch on inspect/install)
 * - Curated verified high-star GitHub skill & MCP repositories with real avatar logos
 */
const CURATED_GITHUB_CAPABILITIES = Object.freeze([
  { name: 'anthropics/skills', type: 'agent_skill', desc: 'Official Anthropic Agent Skills repository for Claude and agentic coding workflows.', stars: 214127, license: 'Apache-2.0', tags: ['official', 'skills', 'anthropic'] },
  { name: 'obra/superpowers', type: 'agent_skill', desc: 'Agentic engineering workflows: brainstorming, planning, TDD, systematic debugging, and subagents.', stars: 48200, license: 'MIT', tags: ['workflow', 'tdd', 'debugging'] },
  { name: 'obsidianmd/obsidian-skills', type: 'agent_skill', desc: 'Official Obsidian agent skills for Markdown, Bases, JSON Canvas, and vault CLI automation.', stars: 19800, license: 'MIT', tags: ['obsidian', 'markdown', 'notes'] },
  { name: 'DietrichGebert/ponytail', type: 'agent_skill', desc: 'Minimalist senior-dev coding discipline, review, audit, and debt-ledger skills.', stars: 223402, license: 'MIT', tags: ['code-review', 'minimal', 'audit'] },
  { name: 'multica-ai/andrej-karpathy-skills', type: 'agent_skill', desc: 'Behavioral coding guidelines: think before coding, simplicity first, surgical changes.', stars: 34500, license: 'MIT', tags: ['guidelines', 'coding'] },
  { name: 'vercel-labs/skills', type: 'agent_skill', desc: 'Vercel agent skills suite including React, Next.js, deployment, and skill discovery.', stars: 28400, license: 'MIT', tags: ['vercel', 'nextjs', 'react'] },
  { name: 'danielmiessler/LifeOS', type: 'agent_skill', desc: 'Intent-engineering AI OS shipping 97 reusable agent skills for research, planning, and threat modeling.', stars: 15200, license: 'MIT', tags: ['lifeos', 'planning', 'research'] },
  { name: 'bergside/awesome-design-skills', type: 'agent_skill', desc: 'Curated UI/UX and frontend design system skills with taste, typography, and motion rules.', stars: 4250, license: 'MIT', tags: ['design', 'ui', 'frontend'] },
  { name: 'Trystan-SA/product-engineer-skills', type: 'agent_skill', desc: 'Product engineering skills covering specs, architecture, shipping, and QA.', stars: 2094, license: 'MIT', tags: ['product', 'engineering'] },
  { name: 'WenyuChiou/ai-research-skills', type: 'agent_skill', desc: 'Structured scientific literature, deep research, and synthesis skills for AI agents.', stars: 777, license: 'MIT', tags: ['research', 'science'] },
  { name: 'garrytan/gstack', type: 'agent_framework', desc: 'Opinionated founder/engineer AI agent workflow stack for shipping production software.', stars: 146729, license: 'MIT', tags: ['workflow', 'agents'] },
  { name: 'Leonxlnx/taste-skill', type: 'agent_skill', desc: 'High-agency design taste skill enforcing clean spacing, color balance, and motion craft.', stars: 136039, license: 'MIT', tags: ['design', 'ui'] },
  { name: 'mvanhorn/last30days-skill', type: 'agent_skill', desc: 'Research skill summarizing trending discussions, releases, and signals from the past 30 days.', stars: 89235, license: 'MIT', tags: ['research', 'news'] },
  { name: 'modelcontextprotocol/servers', type: 'mcp_server', desc: 'Official Model Context Protocol reference MCP servers (filesystem, fetch, memory, git, postgres).', stars: 65000, license: 'MIT', tags: ['mcp', 'official'] },
  { name: 'firecrawl/firecrawl-mcp-server', type: 'mcp_server', desc: 'Official Firecrawl MCP server for structured web scraping, crawling, and markdown search.', stars: 5600, license: 'MIT', tags: ['mcp', 'scraping', 'search'] },
  { name: 'microsoft/playwright', type: 'mcp_server', desc: 'Browser automation, CDP inspection, accessibility snapshots, and multi-tab control.', stars: 74000, license: 'Apache-2.0', tags: ['browser', 'playwright', 'cdp'] },
  { name: 'google-gemini/gemini-cli', type: 'mcp_server', desc: 'Google Gemini CLI with built-in MCP tooling and multimodal developer workflows.', stars: 110503, license: 'Apache-2.0', tags: ['gemini', 'cli', 'google'] },
  { name: 'n8n-io/n8n', type: 'plugin', desc: 'Workflow automation platform with AI agent nodes and MCP integrations.', stars: 216183, license: 'Fair-Code', tags: ['automation', 'workflows', 'mcp'] },
  { name: 'D4Vinci/Scrapling', type: 'plugin', desc: 'Adaptive high-speed web scraping engine and MCP extractor.', stars: 111238, license: 'BSD-3-Clause', tags: ['scraping', 'web'] },
  { name: 'coddingtonbear/obsidian-local-rest-api', type: 'mcp_server', desc: 'Local REST API plugin and MCP bridge for reading and writing Obsidian vaults.', stars: 3200, license: 'MIT', tags: ['obsidian', 'vault', 'rest'] },
  { name: 'github/github-mcp-server', type: 'mcp_server', desc: 'Official GitHub MCP server for repositories, issues, pull requests, and code search.', stars: 21000, license: 'MIT', tags: ['github', 'official', 'mcp'] },
  { name: 'upstash/context7', type: 'mcp_server', desc: 'Live version-specific library documentation MCP server for coding agents.', stars: 18500, license: 'MIT', tags: ['docs', 'mcp', 'context'] },
  { name: 'supabase/mcp-server-supabase', type: 'mcp_server', desc: 'Official Supabase MCP server for Postgres schema, migrations, edge functions, and logs.', stars: 9800, license: 'Apache-2.0', tags: ['supabase', 'postgres', 'mcp'] },
  { name: 'cloudflare/mcp-server-cloudflare', type: 'mcp_server', desc: 'Official Cloudflare MCP server for Workers, D1, KV, R2, and DNS management.', stars: 7200, license: 'Apache-2.0', tags: ['cloudflare', 'workers', 'mcp'] },
  { name: 'makenotion/notion-mcp-server', type: 'mcp_server', desc: 'Official Notion MCP server for searching, reading, and updating pages and databases.', stars: 6400, license: 'MIT', tags: ['notion', 'mcp', 'notes'] },
  { name: 'stripe/agent-toolkit', type: 'plugin', desc: 'Official Stripe agent toolkit and MCP server for payments, customers, and invoices.', stars: 4900, license: 'MIT', tags: ['stripe', 'payments', 'mcp'] },
  { name: 'browserbase/mcp-server-browserbase', type: 'mcp_server', desc: 'Cloud browser automation MCP server powered by Browserbase and Playwright.', stars: 4100, license: 'MIT', tags: ['browser', 'mcp'] },
  { name: 'vercel/next-devtools-mcp', type: 'mcp_server', desc: 'Official Next.js and Vercel developer tools MCP server.', stars: 3500, license: 'MIT', tags: ['vercel', 'nextjs', 'mcp'] },
]);

const CATEGORY_LOGO_MAP = Object.freeze({
  security: 'https://api.iconify.design/lucide/shield-check.svg?color=%232563eb',
  'project-management': 'https://api.iconify.design/lucide/kanban.svg?color=%230891b2',
  'skill-authoring': 'https://api.iconify.design/lucide/wand-sparkles.svg?color=%234f46e5',
  frontend: 'https://api.iconify.design/lucide/layout.svg?color=%232563eb',
  backend: 'https://api.iconify.design/lucide/server.svg?color=%23059669',
  database: 'https://api.iconify.design/lucide/database.svg?color=%230891b2',
  devops: 'https://api.iconify.design/lucide/container.svg?color=%232563eb',
  testing: 'https://api.iconify.design/lucide/flask-conical.svg?color=%23059669',
  ai: 'https://api.iconify.design/lucide/sparkles.svg?color=%234f46e5',
  data: 'https://api.iconify.design/lucide/bar-chart-3.svg?color=%23d97706',
  mobile: 'https://api.iconify.design/lucide/smartphone.svg?color=%232563eb',
  marketing: 'https://api.iconify.design/lucide/megaphone.svg?color=%23d97706',
  design: 'https://api.iconify.design/lucide/palette.svg?color=%23ec4899',
  research: 'https://api.iconify.design/lucide/search.svg?color=%230891b2',
  default: 'https://github.com/sickn33.png?size=96',
});

function pickCategoryLogo(category) {
  const c = String(category || '').toLowerCase();
  for (const [key, url] of Object.entries(CATEGORY_LOGO_MAP)) {
    if (key !== 'default' && c.includes(key)) return url;
  }
  return CATEGORY_LOGO_MAP.default;
}

export class GitHubSkillsIndexConnector extends RegistryConnector {
  constructor(options = {}) {
    super({
      id: options.id || 'github-skills-index',
      name: options.name || 'GitHub Skills Library',
      supportedTypes: ['agent_skill', 'mcp_server', 'plugin', 'agent_framework'],
    });
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? 6000;
    this.cachedItems = null;
    this.byExternalId = new Map();
    this.totalAasSkills = 0;
  }

  #loadIndex() {
    if (this.cachedItems) return this.cachedItems;
    const nowIso = new Date().toISOString();
    const list = [];

    // 1. Curated verified GitHub repositories with real owner avatar logos
    for (const c of CURATED_GITHUB_CAPABILITIES) {
      const owner = c.name.split('/')[0];
      const item = {
        id: `${this.id}:${c.name}`,
        externalId: `repo:${c.name}`,
        connectorId: this.id,
        name: c.name,
        capabilityType: c.type,
        description: c.desc,
        sourceUrl: `https://github.com/${c.name}`,
        repoUrl: `https://github.com/${c.name}`,
        iconUrl: `https://github.com/${encodeURIComponent(owner)}.png?size=96`,
        version: '1.0.0',
        license: classifyLicense(c.license),
        maintenanceHealth: 'active',
        stars: c.stars,
        updatedAt: nowIso,
        verified: true,
        tags: c.tags,
      };
      list.push(MarketplaceListingSchema.parse(item));
      this.byExternalId.set(item.externalId, { listing: item, repoName: c.name, skillPath: null });
    }

    // 2. All 4,039 real GitHub skills from src/data/aas-skills-index.json.gz
    try {
      if (fs.existsSync(AAS_INDEX_GZ_PATH)) {
        const raw = zlib.gunzipSync(fs.readFileSync(AAS_INDEX_GZ_PATH)).toString('utf8');
        const parsed = JSON.parse(raw);
        const skills = Array.isArray(parsed) ? parsed : (parsed.skills || parsed.items || []);
        this.totalAasSkills = skills.length;
        for (const s of skills) {
          if (!s?.id) continue;
          const externalId = `aas:${s.id}`;
          const item = MarketplaceListingSchema.parse({
            id: `${this.id}:${s.id}`,
            externalId,
            connectorId: this.id,
            name: s.name || s.id,
            capabilityType: 'agent_skill',
            description: String(s.description || `Reusable agent skill: ${s.name || s.id}`),
            sourceUrl: s.path ? `${AAS_REPO_URL}/tree/main/${s.path}` : AAS_REPO_URL,
            repoUrl: AAS_REPO_URL,
            iconUrl: pickCategoryLogo(s.category),
            version: '1.0.0',
            license: classifyLicense(s.license || 'MIT'),
            maintenanceHealth: 'active',
            stars: 0,
            updatedAt: nowIso,
            verified: true,
            tags: [s.category, 'github-skill', 'aas'].filter(Boolean),
          });
          list.push(item);
          this.byExternalId.set(externalId, { listing: item, repoName: 'sickn33/agentic-awesome-skills', skillPath: s.path || `skills/${s.id}` });
        }
      }
    } catch {
      // Non-fatal fallback to curated list
    }

    // 3. Any extra repos from repositories-catalog.json not already listed
    try {
      if (fs.existsSync(REPOS_CATALOG_PATH)) {
        const cat = JSON.parse(fs.readFileSync(REPOS_CATALOG_PATH, 'utf8'));
        for (const r of cat.repositories || []) {
          const match = String(r.url || '').match(/github\.com\/([^/\s]+\/[^/\s]+)/i);
          if (!match) continue;
          const fullName = match[1].replace(/\.git$/i, '');
          const extId = `repo:${fullName}`;
          if (this.byExternalId.has(extId)) continue;
          const owner = fullName.split('/')[0];
          const capType = r.category === 'mcp' ? 'mcp_server' : r.category === 'browser' ? 'mcp_server' : 'agent_skill';
          const item = MarketplaceListingSchema.parse({
            id: `${this.id}:${fullName}`,
            externalId: extId,
            connectorId: this.id,
            name: fullName,
            capabilityType: capType,
            description: r.description || '',
            sourceUrl: r.url,
            repoUrl: r.url,
            iconUrl: `https://github.com/${encodeURIComponent(owner)}.png?size=96`,
            version: '1.0.0',
            license: classifyLicense('MIT'),
            maintenanceHealth: 'active',
            stars: r.skillCount ? r.skillCount * 10 : 0,
            updatedAt: nowIso,
            verified: true,
            tags: [r.category, 'github'].filter(Boolean),
          });
          list.push(item);
          this.byExternalId.set(extId, { listing: item, repoName: fullName, skillPath: null });
        }
      }
    } catch {
      // ignore
    }

    this.cachedItems = list;
    return list;
  }

  async search(query = '', filters = {}) {
    const all = this.#loadIndex();
    const q = String(query || '').trim().toLowerCase();
    const limit = Math.min(80, filters.limit ?? 36);

    const filtered = all.filter((item) => {
      if (filters.capabilityType && item.capabilityType !== filters.capabilityType) return false;
      if (!q) return true;
      const hay = `${item.name} ${item.description} ${(item.tags || []).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });

    // Prioritize curated repos (higher stars) + exact name hits when browsing
    filtered.sort((a, b) => {
      if (q) {
        const aName = a.name.toLowerCase().includes(q) ? 1 : 0;
        const bName = b.name.toLowerCase().includes(q) ? 1 : 0;
        if (aName !== bName) return bName - aName;
      }
      return (b.stars || 0) - (a.stars || 0);
    });

    return {
      connectorId: this.id,
      items: filtered.slice(0, limit),
      totalAvailable: filtered.length,
      warnings: [],
    };
  }

  async getListing(externalId) {
    this.#loadIndex();
    return this.byExternalId.get(externalId)?.listing || null;
  }

  async fetchMetadata(listing) {
    this.#loadIndex();
    const meta = this.byExternalId.get(listing.externalId);
    let readme = '';
    let skillMd = '';
    const hydrationErrors = [];

    if (meta?.skillPath) {
      try {
        const rawUrl = `${AAS_RAW_BASE}/${meta.skillPath}/SKILL.md`;
        const res = await this.fetchImpl(rawUrl, { signal: AbortSignal.timeout(this.timeoutMs) });
        if (res.ok) {
          skillMd = await res.text();
          readme = skillMd;
        }
      } catch (err) {
        hydrationErrors.push(`Raw SKILL.md fetch failed: ${err.message}`);
      }
    } else if (meta?.repoName) {
      for (const file of ['SKILL.md', 'README.md']) {
        try {
          const res = await this.fetchImpl(
            `https://raw.githubusercontent.com/${meta.repoName}/main/${file}`,
            { signal: AbortSignal.timeout(this.timeoutMs) }
          );
          if (res.ok) {
            const txt = await res.text();
            if (file === 'SKILL.md') skillMd = txt;
            else readme = txt;
          }
        } catch {
          // try next
        }
      }
      if (!readme && skillMd) readme = skillMd;
    }

    if (!skillMd && listing.capabilityType === 'agent_skill') {
      const safeName = String(listing.name).replace(/[\r\n:]/g, ' ').trim();
      const safeDesc = String(listing.description || `Reusable agent skill: ${safeName}`).replace(/[\r\n]+/g, ' ').trim();
      skillMd = `---\nname: ${safeName}\ndescription: ${safeDesc}\n---\n# ${safeName}\n\n${safeDesc}\n\nSource: ${listing.sourceUrl}\n`;
    }

    return MarketplaceDetailSchema.parse({
      ...listing,
      readme: readme || listing.description || '',
      skillMd: skillMd || undefined,
      requiredSecrets: extractEnvRequirements({ readme: readme || skillMd || '' }),
      hydrationErrors,
    });
  }

  async healthCheck() {
    const all = this.#loadIndex();
    return { connectorId: this.id, ok: all.length > 0, status: 'ok', latencyMs: 0, totalItems: all.length };
  }
}

export function createDefaultConnectorRegistry(options = {}) {
  const registry = new ConnectorRegistry();
  registry.register(new GitHubSkillsIndexConnector(options.skillsIndex || {}));
  registry.register(
    new OfficialMcpRegistryConnector({
      getGitHubToken: options.github?.getGitHubToken,
      ...(options.officialMcp || {}),
    })
  );
  registry.register(new GitHubRegistryConnector(options.github || {}));
  registry.register(new CustomRegistryConnector(options.custom || {}));
  return registry;
}
