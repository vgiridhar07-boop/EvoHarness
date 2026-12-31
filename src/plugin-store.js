import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createSkillRegistry, parseSkillFrontmatter } from './skill-registry.js';
import { createGitHubDiscovery } from './github-discovery.js';
import { logAuditEvent, scanUntrustedInput } from './security.js';

const PLUGIN_STORE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_BUNDLED_DATA_DIR = path.join(PLUGIN_STORE_DIR, 'data');

export const DEFAULT_PLUGINS_CONFIG_PATH = 'plugins.config.json';
export const DEFAULT_INSTALLED_SKILLS_DIR = 'skills/installed';
export const DEFAULT_REFERENCES_DIR = 'references';

export const HARNESS_CORE_INSTRUCTIONS_SKILL = Object.freeze({
  id: 'harness-core-instructions',
  name: 'harness-core-instructions',
  source: 'harness-core',
  category: 'core',
  inbuilt: true,
  enabled: true,
  description:
    'Core harness discipline: task analysis & DAG planning before execution, Ponytail 7-step ladder, mandatory human approval gate, Obsidian epistemic hygiene, secret redaction, and zero fabrication.',
  capabilities: ['planning', 'ponytail', 'security', 'obsidian', 'audit'],
  instructions: [
    '1. Analyze the objective and build a dependency-aware DAG before executing.',
    '2. Apply the Ponytail 7-step ladder: minimum complete change, never cut security or trust-boundary validation.',
    '3. Enforce human approval gates before installing third-party skills, packages, or elevated actions.',
    '4. Maintain Obsidian epistemic hygiene (unverified -> verified only with test/audit proof).',
    '5. Redact all secrets and never fabricate URLs, metrics, or test outcomes.',
  ].join('\n'),
});

const CURATED_CATALOG = Object.freeze([
  {
    name: 'ponytail',
    sourceUrl: 'https://github.com/DietrichGebert/ponytail',
    description: 'Lazy senior dev discipline: smallest complete change, review, audit, debt ledger, and task-to-PR.',
    category: 'discipline',
  },
  {
    name: 'superpowers',
    sourceUrl: 'https://github.com/obra/superpowers',
    description: 'Agentic engineering workflows: brainstorming, planning, TDD, systematic debugging, subagents, worktrees, and verification.',
    category: 'workflow',
  },
  {
    name: 'andrej-karpathy-skills',
    sourceUrl: 'https://github.com/multica-ai/andrej-karpathy-skills',
    description: 'Behavioral coding guidelines: Think Before Coding, Simplicity First, Surgical Changes, and Goal-Driven Execution.',
    category: 'discipline',
  },
  {
    name: 'LifeOS',
    sourceUrl: 'https://github.com/danielmiessler/LifeOS',
    description: 'Intent-engineering AI Life Operating System shipping 97 reusable agent skills for planning, research, systems thinking, threat modeling, and workflows.',
    category: 'workflow',
  },
  {
    name: 'vercel-skills',
    sourceUrl: 'https://github.com/vercel-labs/skills',
    description: 'CLI for the open agent skills ecosystem (skills.sh) shipping the find-skills agent skill for discovering and installing reusable skills.',
    category: 'workflow',
  },
  {
    name: 'agentic-awesome-skills',
    sourceUrl: 'https://github.com/sickn33/agentic-awesome-skills',
    description: 'AAS Core community library indexing 4,039+ reusable agent skills via skills_index.json for on-demand, security-scanned, approval-gated installation.',
    category: 'catalog',
  },
  {
    name: 'obsidian-skills',
    sourceUrl: 'https://github.com/obsidianmd/obsidian-skills',
    description: 'Official Obsidian Agent Skills (markdown, bases, json-canvas, obsidian-cli, defuddle).',
    category: 'memory',
  },
  {
    name: 'firecrawl-mcp-server',
    sourceUrl: 'https://github.com/firecrawl/firecrawl-mcp-server',
    description: 'Official Firecrawl MCP server for structured web scraping and search.',
    category: 'research',
  },
  {
    name: 'playwright-mcp',
    sourceUrl: 'https://github.com/microsoft/playwright',
    description: 'Playwright browser automation and CDP inspection.',
    category: 'browser',
  },
  {
    name: 'obsidian-local-rest-api',
    sourceUrl: 'https://github.com/coddingtonbear/obsidian-local-rest-api',
    description: 'Local REST API plugin for reading/writing Obsidian vaults.',
    category: 'memory',
  },
  {
    name: 'harness2',
    sourceUrl: 'https://github.com/google-research/harness2',
    description: '8-component editable harness architecture with Propose-Probe-Compose.',
    category: 'evolution',
  },
]);

function validateSkillSlug(name) {
  if (typeof name !== 'string' || !name.trim()) {
    throw new Error('Skill name is required');
  }
  if (name.includes('..') || name.includes('/') || name.includes('\\') || name.includes('\0')) {
    throw new Error(`Invalid skill name "${name}": path traversal characters are forbidden`);
  }
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!slug) {
    throw new Error(`Invalid skill name "${name}"`);
  }
  return slug;
}

export class PluginStore {
  constructor(options = {}) {
    this.configPath = path.resolve(options.configPath ?? DEFAULT_PLUGINS_CONFIG_PATH);
    this.installedDir = path.resolve(options.installedDir ?? DEFAULT_INSTALLED_SKILLS_DIR);
    this.referencesDir = path.resolve(options.referencesDir ?? DEFAULT_REFERENCES_DIR);
    this.dataDir = path.resolve(options.dataDir ?? DEFAULT_BUNDLED_DATA_DIR);
    this.auditLogPath = options.auditLogPath ?? 'logs/audit.jsonl';
    this.registryFactory = options.registryFactory ?? (() => createSkillRegistry());
    this.githubDiscovery = options.githubDiscovery ?? createGitHubDiscovery();
    this._aasIndexCache = null;
    this._repoCatalogCache = null;
  }

  #loadRepositoriesCatalog() {
    if (this._repoCatalogCache !== null) return this._repoCatalogCache;
    const catPath = path.join(this.dataDir, 'repositories-catalog.json');
    if (!fs.existsSync(catPath)) {
      this._repoCatalogCache = [];
      return this._repoCatalogCache;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(catPath, 'utf8'));
      this._repoCatalogCache = Array.isArray(parsed?.repositories) ? parsed.repositories : [];
    } catch {
      this._repoCatalogCache = [];
    }
    return this._repoCatalogCache;
  }

  listRepositories(query = '') {
    const q = String(query || '').trim().toLowerCase();
    const hasLocalRefs = fs.existsSync(this.referencesDir);
    const catalog = this.#loadRepositoriesCatalog();
    const aasIndex = this.#loadAasIndex();
    const repos = catalog
      .filter((r) => !q || `${r.name} ${r.description} ${r.category} ${r.builtinSuite || ''}`.toLowerCase().includes(q))
      .map((r) => ({
        ...r,
        localClonePresent: hasLocalRefs && fs.existsSync(path.join(this.referencesDir, r.name)),
        accessMode: r.bundled
          ? 'builtin'
          : r.indexed
            ? (hasLocalRefs && fs.existsSync(path.join(this.referencesDir, r.name)) ? 'local+index' : 'index+github')
            : (hasLocalRefs && fs.existsSync(path.join(this.referencesDir, r.name)) ? 'local+github' : 'github'),
      }));
    return {
      totalRepositories: catalog.length,
      totalAasSkills: aasIndex.length,
      hasLocalReferences: hasLocalRefs,
      repositories: repos,
    };
  }

  #loadAasIndex() {
    if (this._aasIndexCache !== null) return this._aasIndexCache;
    const localIndexPath = path.join(this.referencesDir, 'agentic-awesome-skills', 'skills_index.json');
    if (fs.existsSync(localIndexPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(localIndexPath, 'utf8'));
        this._aasIndexCache = Array.isArray(parsed) ? parsed : [];
        return this._aasIndexCache;
      } catch {
        // fall through to bundled gzipped index
      }
    }
    const bundledGzPath = path.join(this.dataDir, 'aas-skills-index.json.gz');
    if (fs.existsSync(bundledGzPath)) {
      try {
        const inflated = zlib.gunzipSync(fs.readFileSync(bundledGzPath)).toString('utf8');
        const parsed = JSON.parse(inflated);
        this._aasIndexCache = Array.isArray(parsed) ? parsed : [];
        return this._aasIndexCache;
      } catch {
        // ignore corrupt bundle
      }
    }
    this._aasIndexCache = [];
    return this._aasIndexCache;
  }

  #readConfig() {
    if (!fs.existsSync(this.configPath)) {
      return { installed: [] };
    }
    const raw = JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
    return {
      installed: Array.isArray(raw.installed) ? raw.installed : [],
    };
  }

  #writeConfig(config) {
    fs.mkdirSync(path.dirname(this.configPath), { recursive: true });
    fs.writeFileSync(this.configPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
    return config;
  }

  listPluginsAndSkills() {
    const registry = this.registryFactory().loadAll();
    const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
    const toPortablePath = (p) => {
      if (!p) return null;
      const abs = path.resolve(p);
      if (abs.startsWith(repoRoot + path.sep)) {
        return path.relative(repoRoot, abs).replace(/\\/g, '/');
      }
      return path.basename(abs);
    };
    const inbuilt = [
      HARNESS_CORE_INSTRUCTIONS_SKILL,
      ...registry
        .list()
        .filter(
          (entry) =>
            entry.source === 'ponytail' ||
            entry.source === 'obsidian' ||
            entry.source === 'superpowers' ||
            entry.source === 'karpathy' ||
            entry.source === 'untangle' ||
            entry.source === 'lifeos' ||
            entry.source === 'vercel-skills' ||
            entry.source === 'voice'
        )
        .map((entry) => ({
          id: entry.id || entry.name,
          name: entry.name,
          source: entry.source,
          category: entry.source,
          inbuilt: true,
          enabled: true,
          description: entry.description || '',
          capabilities: entry.capabilities || [],
          path: toPortablePath(entry.path),
        })),
    ];

    const config = this.#readConfig();
    const installed = config.installed.map((item) => ({
      ...item,
      inbuilt: false,
    }));

    return { inbuilt, installed };
  }

  getSkillDetail(id) {
    if (!id || typeof id !== 'string') return null;
    const key = id.trim();
    if (key === HARNESS_CORE_INSTRUCTIONS_SKILL.id || key === HARNESS_CORE_INSTRUCTIONS_SKILL.name) {
      return { ...HARNESS_CORE_INSTRUCTIONS_SKILL };
    }
    const registry = this.registryFactory().loadAll();
    const entry = registry.get(key) || registry.list().find((e) => e.id === key || e.name === key);
    if (entry && entry.kind === 'skill') {
      let instructions = '';
      if (entry.path && fs.existsSync(entry.path)) {
        try {
          const raw = fs.readFileSync(entry.path, 'utf8');
          instructions = parseSkillFrontmatter(raw).body.trim();
        } catch {
          instructions = entry.description || '';
        }
      }
      const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
      const abs = entry.path ? path.resolve(entry.path) : '';
      const portablePath = abs && abs.startsWith(repoRoot + path.sep)
        ? path.relative(repoRoot, abs).replace(/\\/g, '/')
        : (abs ? path.basename(abs) : null);
      return {
        id: entry.id || entry.name,
        name: entry.name,
        source: entry.source,
        category: entry.source,
        inbuilt: true,
        enabled: true,
        description: entry.description || '',
        capabilities: entry.capabilities || [],
        path: portablePath,
        instructions: instructions || entry.description || '',
      };
    }

    const config = this.#readConfig();
    const inst = config.installed.find((s) => s.id === key || s.name === key);
    if (inst) {
      let instructions = '';
      const abs = inst.skillPath ? path.resolve(inst.skillPath) : '';
      if (abs && fs.existsSync(abs)) {
        try {
          instructions = parseSkillFrontmatter(fs.readFileSync(abs, 'utf8')).body.trim();
        } catch {
          instructions = inst.description || '';
        }
      }
      return {
        ...inst,
        inbuilt: false,
        instructions: instructions || inst.description || '',
      };
    }
    return null;
  }

  #scanReferences(query = '', limit = 50) {
    const results = [];
    const q = query.trim().toLowerCase();

    const walk = (dir, depth = 0) => {
      if (depth > 4) return;
      let entries = [];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (
          entry.name === '.git' ||
          entry.name === 'node_modules' ||
          (depth === 0 && entry.name === 'agentic-awesome-skills')
        ) {
          continue;
        }
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full, depth + 1);
        } else if (entry.name === 'SKILL.md') {
          const content = fs.readFileSync(full, 'utf8');
          const { frontmatter, body } = parseSkillFrontmatter(content);
          const name = frontmatter.name || path.basename(path.dirname(full));
          const description = frontmatter.description || '';
          const relPath = path.relative(this.referencesDir, full).replace(/\\/g, '/');
          const scan = scanUntrustedInput(content);
          if (!q || `${name} ${description} ${relPath}`.toLowerCase().includes(q)) {
            results.push({
              name,
              source: 'references',
              sourceUrl: `file://${relPath}`,
              description,
              content: body.slice(0, 4000),
              category: relPath.split('/')[0] || 'reference',
              securityScan: scan,
            });
          }
        }
      }
    };

    const hasLocalRefs = fs.existsSync(this.referencesDir);
    if (hasLocalRefs) {
      walk(this.referencesDir, 0);
    } else {
      // Serverless parity: surface bundled repository catalog entries when local references/ isn't mounted
      for (const repo of this.#loadRepositoriesCatalog()) {
        if (q && !`${repo.name} ${repo.description} ${repo.category}`.toLowerCase().includes(q)) {
          continue;
        }
        results.push({
          name: repo.name,
          source: 'repositories',
          sourceUrl: repo.url,
          description: repo.description,
          content: `${repo.description}\n\nRepository: ${repo.url}\nSkills: ${repo.skillCount || 0}\nBundled builtin: ${repo.bundled ? 'yes' : 'no (index/GitHub)'}`,
          category: repo.category || 'repository',
          skillCount: repo.skillCount || 0,
          bundled: Boolean(repo.bundled),
          securityScan: scanUntrustedInput(repo.description),
        });
      }
    }

    // Query indexed agentic-awesome-skills (4,039 skills) from local clone or bundled gzip index
    const aasIndex = this.#loadAasIndex();
    if (aasIndex.length > 0) {
      const aasRoot = path.join(this.referencesDir, 'agentic-awesome-skills');
      const maxAas = Math.max(1, Math.min(Number(limit) || 50, 100));
      let added = 0;
      for (const item of aasIndex) {
        if (added >= maxAas) break;
        const name = item.name || item.id || '';
        const description = item.description || '';
        const category = item.category || 'community';
        if (q && !`${name} ${item.id || ''} ${description} ${category}`.toLowerCase().includes(q)) {
          continue;
        }
        const relSkillPath = item.path ? `${item.path.replace(/\\/g, '/')}/SKILL.md` : '';
        const fullSkillPath = relSkillPath && hasLocalRefs ? path.resolve(aasRoot, relSkillPath) : '';
        const safeRead =
          fullSkillPath &&
          fullSkillPath.startsWith(path.resolve(aasRoot) + path.sep) &&
          fs.existsSync(fullSkillPath);
        const content = safeRead ? fs.readFileSync(fullSkillPath, 'utf8') : description;
        const { body } = parseSkillFrontmatter(content);
        const scan = scanUntrustedInput(content);
        const githubRawUrl = relSkillPath
          ? `https://raw.githubusercontent.com/sickn33/agentic-awesome-skills/main/${relSkillPath}`
          : '';

        results.push({
          name,
          source: 'agentic-awesome-skills',
          sourceUrl: safeRead ? `file://agentic-awesome-skills/${relSkillPath}` : (githubRawUrl || `https://github.com/sickn33/agentic-awesome-skills`),
          remoteRawUrl: githubRawUrl || null,
          description,
          content: (body || content).slice(0, 4000),
          category,
          risk: item.risk || 'unknown',
          license: item.license || 'MIT',
          securityScan: scan,
        });
        added += 1;
      }
    }

    return results;
  }

  async browseSources({ source = 'catalog', query = '', limit = 50 } = {}) {
    if (source === 'github') {
      const discovery = await this.githubDiscovery.discover(query || 'agent skill mcp');
      return {
        source: 'github',
        fromCache: discovery.fromCache,
        rateLimited: discovery.rateLimited,
        items: discovery.recommendations.map((rec) => ({
          name: rec.name,
          source: 'github',
          sourceUrl: rec.url || '',
          description: rec.description || '',
          category: 'github',
          scores: rec.scores,
          securityScan: {
            safe: rec.securityFindings.length === 0,
            riskLevel: rec.securityFindings.length > 0 ? 'high' : 'none',
            findings: rec.securityFindings,
          },
        })),
      };
    }

    if (source === 'references') {
      return {
        source: 'references',
        items: this.#scanReferences(query, limit),
      };
    }

    const q = query.trim().toLowerCase();
    const items = CURATED_CATALOG.filter(
      (item) => !q || `${item.name} ${item.description} ${item.category}`.toLowerCase().includes(q)
    ).map((item) => ({
      ...item,
      source: 'catalog',
      securityScan: scanUntrustedInput(item.description),
    }));

    return { source: 'catalog', items };
  }

  installSkill({ name, sourceUrl = '', description = '', content = '', approved = false, category = 'custom' }) {
    if (approved !== true) {
      logAuditEvent(
        {
          eventType: 'skill_install_blocked',
          reason: 'APPROVAL_REQUIRED',
          name,
          sourceUrl,
        },
        this.auditLogPath
      );
      return {
        ok: false,
        code: 'APPROVAL_REQUIRED',
        error: 'Explicit human approval (approved: true) is required before installing skills or plugins.',
      };
    }

    const slug = validateSkillSlug(name);
    const combinedScan = scanUntrustedInput(`${description}\n${content}`);
    if (!combinedScan.safe) {
      logAuditEvent(
        {
          eventType: 'skill_install_rejected_security',
          name: slug,
          riskLevel: combinedScan.riskLevel,
          findings: combinedScan.findings,
        },
        this.auditLogPath
      );
      return {
        ok: false,
        code: 'SECURITY_SCAN_FAILED',
        error: `Security scan failed (${combinedScan.riskLevel}): ${combinedScan.findings.map((f) => f.type).join(', ')}`,
        securityScan: combinedScan,
      };
    }

    const skillDir = path.resolve(this.installedDir, slug);
    const resolvedRoot = path.resolve(this.installedDir);
    if (!skillDir.startsWith(resolvedRoot + path.sep)) {
      throw new Error('Resolved skill directory escapes installed skills root');
    }

    fs.mkdirSync(skillDir, { recursive: true });
    const skillMdPath = path.join(skillDir, 'SKILL.md');
    const mdContent = [
      '---',
      `name: ${slug}`,
      `description: ${description.replace(/\r?\n/g, ' ')}`,
      `sourceUrl: ${sourceUrl}`,
      `category: ${category}`,
      '---',
      '',
      content || `# ${slug}\n\n${description}\n`,
    ].join('\n');
    fs.writeFileSync(skillMdPath, mdContent, 'utf8');

    const config = this.#readConfig();
    const record = {
      id: slug,
      name: name.trim(),
      source: 'installed',
      sourceUrl,
      category,
      description,
      enabled: true,
      inbuilt: false,
      skillPath: path.relative(process.cwd(), skillMdPath).replace(/\\/g, '/'),
      installedAt: new Date().toISOString(),
    };

    const existingIdx = config.installed.findIndex((i) => i.id === slug);
    if (existingIdx >= 0) {
      config.installed[existingIdx] = record;
    } else {
      config.installed.push(record);
    }
    this.#writeConfig(config);

    logAuditEvent(
      {
        eventType: 'skill_installed',
        skillId: slug,
        sourceUrl,
        category,
      },
      this.auditLogPath
    );

    return { ok: true, skill: record };
  }

  toggleSkill(id, enabled) {
    const { inbuilt } = this.listPluginsAndSkills();
    if (inbuilt.some((s) => s.id === id)) {
      throw new Error(`Inbuilt skill "${id}" cannot be disabled or modified`);
    }
    const config = this.#readConfig();
    const item = config.installed.find((s) => s.id === id);
    if (!item) {
      return { ok: false, error: `Installed skill "${id}" not found` };
    }
    item.enabled = Boolean(enabled);
    this.#writeConfig(config);

    logAuditEvent(
      {
        eventType: 'skill_toggled',
        skillId: id,
        enabled: item.enabled,
      },
      this.auditLogPath
    );

    return { ok: true, skill: item };
  }

  uninstallSkill(id) {
    const { inbuilt } = this.listPluginsAndSkills();
    if (inbuilt.some((s) => s.id === id)) {
      throw new Error(`Inbuilt skill "${id}" cannot be uninstalled`);
    }
    const config = this.#readConfig();
    const idx = config.installed.findIndex((s) => s.id === id);
    if (idx === -1) {
      return { ok: false, error: `Installed skill "${id}" not found` };
    }
    const [removed] = config.installed.splice(idx, 1);
    this.#writeConfig(config);

    const skillDir = path.resolve(this.installedDir, id);
    if (skillDir.startsWith(path.resolve(this.installedDir) + path.sep) && fs.existsSync(skillDir)) {
      fs.rmSync(skillDir, { recursive: true, force: true });
    }

    logAuditEvent(
      {
        eventType: 'skill_uninstalled',
        skillId: id,
      },
      this.auditLogPath
    );

    return { ok: true, removed };
  }
}

export function createPluginStore(options = {}) {
  return new PluginStore(options);
}

const defaultStore = new PluginStore();
export const listPluginsAndSkills = () => defaultStore.listPluginsAndSkills();
export const browseSources = (opts) => defaultStore.browseSources(opts);
export const installSkill = (opts) => defaultStore.installSkill(opts);
export const toggleSkill = (id, enabled) => defaultStore.toggleSkill(id, enabled);
export const uninstallSkill = (id) => defaultStore.uninstallSkill(id);
