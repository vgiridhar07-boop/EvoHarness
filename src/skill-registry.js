import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_BUILTIN_SKILLS_DIR = path.resolve(MODULE_DIR, 'skills', 'builtin');

export const DEFAULT_PONYTAIL_ROOT = '';
export const DEFAULT_PONYTAIL_REPO_SKILLS_DIR = path.join(
  DEFAULT_BUILTIN_SKILLS_DIR,
  'ponytail'
);
export const DEFAULT_OBSIDIAN_SKILLS_DIR = path.join(
  DEFAULT_BUILTIN_SKILLS_DIR,
  'obsidian'
);
export const DEFAULT_SUPERPOWERS_SKILLS_DIR = path.join(
  DEFAULT_BUILTIN_SKILLS_DIR,
  'superpowers'
);
export const DEFAULT_KARPATHY_SKILLS_DIR = path.join(
  DEFAULT_BUILTIN_SKILLS_DIR,
  'karpathy'
);
export const DEFAULT_UNTANGLE_SKILLS_DIR = path.join(
  DEFAULT_BUILTIN_SKILLS_DIR,
  'untangle',
  'untangle-codebase'
);
export const DEFAULT_LIFEOS_SKILLS_DIR = path.join(
  DEFAULT_BUILTIN_SKILLS_DIR,
  'lifeos'
);
export const DEFAULT_VERCEL_SKILLS_DIR = path.join(
  DEFAULT_BUILTIN_SKILLS_DIR,
  'vercel-skills'
);
export const DEFAULT_VOICE_SKILLS_DIR = path.join(
  DEFAULT_BUILTIN_SKILLS_DIR,
  'voice'
);

/**
 * Parses YAML-like frontmatter from a SKILL.md file without external dependencies.
 * @param {string} content
 * @returns {{ frontmatter: Record<string, string>, body: string }}
 */
export function parseSkillFrontmatter(content) {
  const normalized = content.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    return { frontmatter: {}, body: normalized };
  }

  const endIdx = normalized.indexOf('\n---\n', 4);
  if (endIdx === -1) {
    return { frontmatter: {}, body: normalized };
  }

  const rawFm = normalized.slice(4, endIdx);
  const body = normalized.slice(endIdx + 5);
  const frontmatter = {};
  let currentKey = null;
  let multilineMode = false;

  for (const line of rawFm.split('\n')) {
    if (multilineMode && (/^\s+/.test(line) || line.trim() === '')) {
      const trimmed = line.trim();
      if (trimmed) {
        frontmatter[currentKey] = frontmatter[currentKey]
          ? `${frontmatter[currentKey]} ${trimmed}`
          : trimmed;
      }
      continue;
    }

    multilineMode = false;
    const match = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!match) continue;

    const [, key, rawVal] = match;
    currentKey = key;
    const val = rawVal.trim();
    if (val === '>' || val === '|') {
      frontmatter[key] = '';
      multilineMode = true;
    } else {
      frontmatter[key] = val.replace(/^["']|["']$/g, '');
    }
  }

  return { frontmatter, body };
}

/**
 * Infers capability tags from a skill's name and description.
 * @param {string} name
 * @param {string} description
 * @returns {string[]}
 */
function inferCapabilities(name, description) {
  const text = `${name} ${description}`.toLowerCase();
  const caps = new Set();

  const keywordMap = {
    ponytail: ['ponytail', 'yagni', 'simplest', 'minimal', 'audit', 'review', 'debt'],
    obsidian: ['obsidian', 'vault', 'wikilink', 'frontmatter', 'markdown', 'bases', 'canvas'],
    memory: ['obsidian', 'memory', 'vault', 'notes'],
    research: ['research', 'defuddle', 'extract', 'web', 'search'],
    browser: ['browser', 'playwright', 'cdp', 'web', 'scrape'],
    github: ['github', 'repo', 'commit', 'issue'],
    code_review: ['review', 'audit', 'debt', 'quality'],
    mcp: ['mcp', 'server', 'tool'],
    planning: ['plan', 'decompose', 'task', 'workflow', 'brainstorm', 'executing-plans', 'writing-plans'],
    testing: ['tdd', 'test-driven', 'verification', 'debugging', 'systematic-debugging'],
    subagents: ['subagent', 'dispatching-parallel', 'worktrees'],
    evolution: ['evolve', 'mutation', 'benchmark', 'gain'],
  };

  for (const [cap, keywords] of Object.entries(keywordMap)) {
    if (keywords.some((kw) => text.includes(kw))) {
      caps.add(cap);
    }
  }

  if (caps.size === 0) {
    caps.add(name.toLowerCase());
  }
  return Array.from(caps);
}

/**
 * Registry of built-in Ponytail skills, Obsidian skills, and configured MCP/local tools.
 */
export class SkillRegistry {
  /**
   * @param {object} [options]
   * @param {string} [options.ponytailRoot]
   * @param {string} [options.obsidianSkillsDir]
   * @param {Array<object>} [options.mcpTools]
   * @param {Array<object>} [options.localTools]
   */
  constructor(options = {}) {
    this.ponytailRoot = options.ponytailRoot ?? DEFAULT_PONYTAIL_ROOT;
    this.ponytailRepoSkillsDir = options.ponytailRepoSkillsDir ?? DEFAULT_PONYTAIL_REPO_SKILLS_DIR;
    this.obsidianSkillsDir = options.obsidianSkillsDir ?? DEFAULT_OBSIDIAN_SKILLS_DIR;
    this.superpowersSkillsDir = options.superpowersSkillsDir ?? DEFAULT_SUPERPOWERS_SKILLS_DIR;
    this.karpathySkillsDir = options.karpathySkillsDir ?? DEFAULT_KARPATHY_SKILLS_DIR;
    this.untangleSkillsDir = options.untangleSkillsDir ?? DEFAULT_UNTANGLE_SKILLS_DIR;
    this.lifeOsSkillsDir = options.lifeOsSkillsDir ?? DEFAULT_LIFEOS_SKILLS_DIR;
    this.vercelSkillsDir = options.vercelSkillsDir ?? DEFAULT_VERCEL_SKILLS_DIR;
    this.voiceSkillsDir = options.voiceSkillsDir ?? DEFAULT_VOICE_SKILLS_DIR;
    this.entries = new Map();
    this.mcpTools = options.mcpTools ?? [];
    this.localTools = options.localTools ?? [];
  }

  /**
   * Loads Ponytail skills, Obsidian skills, Superpowers skills, Karpathy guidelines skills, Untangle skills, LifeOS skills, Vercel skills, and configured MCP/local tools.
   * @returns {this}
   */
  loadAll() {
    this.loadPonytailSkills();
    this.loadObsidianSkills();
    this.loadSuperpowersSkills();
    this.loadKarpathySkills();
    this.loadUntangleSkills();
    this.loadLifeOsSkills();
    this.loadVercelSkills();
    this.loadVoiceSkills();
    this.loadConfiguredTools();
    return this;
  }

  /**
   * Loads built-in Ponytail skills from ponytailRoot and references/ponytail/skills (deduplicated).
   */
  loadPonytailSkills() {
    const roots = [this.ponytailRoot, this.ponytailRepoSkillsDir].filter(Boolean);
    const loaded = [];
    const seen = new Set();

    for (const root of roots) {
      if (!fs.existsSync(root)) continue;
      for (const dirent of fs.readdirSync(root, { withFileTypes: true })) {
        if (!dirent.isDirectory() || !dirent.name.startsWith('ponytail')) continue;
        const skillFile = path.join(root, dirent.name, 'SKILL.md');
        if (!fs.existsSync(skillFile)) continue;

        const raw = fs.readFileSync(skillFile, 'utf8');
        const { frontmatter } = parseSkillFrontmatter(raw);
        const name = frontmatter.name || dirent.name;
        if (seen.has(name)) continue;
        seen.add(name);

        const description = frontmatter.description || `Ponytail skill: ${name}`;
        const entry = {
          name,
          kind: 'skill',
          source: 'ponytail',
          path: skillFile,
          description,
          license: frontmatter.license || 'MIT',
          capabilities: inferCapabilities(name, description),
          installed: true,
          requiresApproval: false,
          compatible: true,
        };
        this.register(entry);
        loaded.push(entry);
      }
    }
    return loaded;
  }

  /**
   * Loads built-in Superpowers skills from references/superpowers/skills/*.
   */
  loadSuperpowersSkills() {
    if (!this.superpowersSkillsDir || !fs.existsSync(this.superpowersSkillsDir)) {
      return [];
    }

    const loaded = [];
    for (const dirent of fs.readdirSync(this.superpowersSkillsDir, { withFileTypes: true })) {
      if (!dirent.isDirectory()) continue;
      const skillFile = path.join(this.superpowersSkillsDir, dirent.name, 'SKILL.md');
      if (!fs.existsSync(skillFile)) continue;

      const raw = fs.readFileSync(skillFile, 'utf8');
      const { frontmatter } = parseSkillFrontmatter(raw);
      const name = frontmatter.name || dirent.name;
      const description = frontmatter.description || `Superpowers skill: ${name}`;
      const entry = {
        name,
        kind: 'skill',
        source: 'superpowers',
        path: skillFile,
        description,
        license: frontmatter.license || 'MIT',
        capabilities: inferCapabilities(name, description),
        installed: true,
        requiresApproval: false,
        compatible: true,
      };
      this.register(entry);
      loaded.push(entry);
    }
    return loaded;
  }

  /**
   * Loads built-in Karpathy guidelines skills from references/andrej-karpathy-skills/skills/*.
   */
  loadKarpathySkills() {
    if (!this.karpathySkillsDir || !fs.existsSync(this.karpathySkillsDir)) {
      return [];
    }

    const loaded = [];
    for (const dirent of fs.readdirSync(this.karpathySkillsDir, { withFileTypes: true })) {
      if (!dirent.isDirectory()) continue;
      const skillFile = path.join(this.karpathySkillsDir, dirent.name, 'SKILL.md');
      if (!fs.existsSync(skillFile)) continue;

      const raw = fs.readFileSync(skillFile, 'utf8');
      const { frontmatter } = parseSkillFrontmatter(raw);
      const name = frontmatter.name || dirent.name;
      const description = frontmatter.description || `Karpathy skill: ${name}`;
      const entry = {
        name,
        kind: 'skill',
        source: 'karpathy',
        path: skillFile,
        description,
        license: frontmatter.license || 'MIT',
        capabilities: inferCapabilities(name, description),
        installed: true,
        requiresApproval: false,
        compatible: true,
      };
      this.register(entry);
      loaded.push(entry);
    }
    return loaded;
  }

  /**
   * Loads built-in Untangle codebase skill from references/untangle-codebase/SKILL.md.
   */
  loadUntangleSkills() {
    if (!this.untangleSkillsDir || !fs.existsSync(this.untangleSkillsDir)) {
      return [];
    }

    const skillFile = path.join(this.untangleSkillsDir, 'SKILL.md');
    if (!fs.existsSync(skillFile)) {
      return [];
    }

    const raw = fs.readFileSync(skillFile, 'utf8');
    const { frontmatter } = parseSkillFrontmatter(raw);
    const name = frontmatter.name || 'untangle-codebase';
    const description = frontmatter.description || `Untangle skill: ${name}`;
    const entry = {
      name,
      kind: 'skill',
      source: 'untangle',
      path: skillFile,
      description,
      license: frontmatter.license || 'MIT',
      capabilities: inferCapabilities(name, description),
      installed: true,
      requiresApproval: false,
      compatible: true,
    };
    this.register(entry);
    return [entry];
  }

  /**
   * Loads LifeOS skills from references/LifeOS/LifeOS/install/skills/*.
   */
  loadLifeOsSkills() {
    if (!this.lifeOsSkillsDir || !fs.existsSync(this.lifeOsSkillsDir)) {
      return [];
    }

    const loaded = [];
    for (const dirent of fs.readdirSync(this.lifeOsSkillsDir, { withFileTypes: true })) {
      if (!dirent.isDirectory()) continue;
      const skillFile = path.join(this.lifeOsSkillsDir, dirent.name, 'SKILL.md');
      if (!fs.existsSync(skillFile)) continue;

      const raw = fs.readFileSync(skillFile, 'utf8');
      const { frontmatter } = parseSkillFrontmatter(raw);
      const name = frontmatter.name || dirent.name;
      if (this.entries.has(name)) continue;

      const description = frontmatter.description || `LifeOS skill: ${name}`;
      const entry = {
        name,
        kind: 'skill',
        source: 'lifeos',
        path: skillFile,
        description,
        license: frontmatter.license || 'MIT',
        capabilities: inferCapabilities(name, description),
        installed: true,
        requiresApproval: false,
        compatible: true,
      };
      this.register(entry);
      loaded.push(entry);
    }
    return loaded;
  }

  /**
   * Loads Vercel Skills suite from references/vercel-skills/skills/*.
   */
  loadVercelSkills() {
    if (!this.vercelSkillsDir || !fs.existsSync(this.vercelSkillsDir)) {
      return [];
    }

    const loaded = [];
    for (const dirent of fs.readdirSync(this.vercelSkillsDir, { withFileTypes: true })) {
      if (!dirent.isDirectory()) continue;
      const skillFile = path.join(this.vercelSkillsDir, dirent.name, 'SKILL.md');
      if (!fs.existsSync(skillFile)) continue;

      const raw = fs.readFileSync(skillFile, 'utf8');
      const { frontmatter } = parseSkillFrontmatter(raw);
      const name = frontmatter.name || dirent.name;
      if (this.entries.has(name)) continue;

      const description = frontmatter.description || `Vercel skill: ${name}`;
      const entry = {
        name,
        kind: 'skill',
        source: 'vercel-skills',
        path: skillFile,
        description,
        license: frontmatter.license || 'MIT',
        capabilities: inferCapabilities(name, description),
        installed: true,
        requiresApproval: false,
        compatible: true,
      };
      this.register(entry);
      loaded.push(entry);
    }
    return loaded;
  }

  /**
   * Loads built-in Voice Agent skills from src/skills/builtin/voice/*.
   */
  loadVoiceSkills() {
    if (!this.voiceSkillsDir || !fs.existsSync(this.voiceSkillsDir)) {
      return [];
    }

    const loaded = [];
    for (const dirent of fs.readdirSync(this.voiceSkillsDir, { withFileTypes: true })) {
      if (!dirent.isDirectory()) continue;
      const skillFile = path.join(this.voiceSkillsDir, dirent.name, 'SKILL.md');
      if (!fs.existsSync(skillFile)) continue;

      const raw = fs.readFileSync(skillFile, 'utf8');
      const { frontmatter } = parseSkillFrontmatter(raw);
      const name = frontmatter.name || dirent.name;
      if (this.entries.has(name)) continue;

      const description = frontmatter.description || `Voice skill: ${name}`;
      const entry = {
        name,
        kind: 'skill',
        source: 'voice',
        path: skillFile,
        description,
        license: frontmatter.license || 'MIT',
        capabilities: Array.from(new Set(['voice', ...inferCapabilities(name, description)])),
        installed: true,
        requiresApproval: false,
        compatible: true,
      };
      this.register(entry);
      loaded.push(entry);
    }
    return loaded;
  }

  /**
   * Loads Obsidian skills from references/obsidian-skills/plugins/obsidian/skills/*.
   */
  loadObsidianSkills() {
    if (!this.obsidianSkillsDir || !fs.existsSync(this.obsidianSkillsDir)) {
      return [];
    }

    const loaded = [];
    for (const dirent of fs.readdirSync(this.obsidianSkillsDir, { withFileTypes: true })) {
      if (!dirent.isDirectory()) continue;
      const skillFile = path.join(this.obsidianSkillsDir, dirent.name, 'SKILL.md');
      if (!fs.existsSync(skillFile)) continue;

      const raw = fs.readFileSync(skillFile, 'utf8');
      const { frontmatter } = parseSkillFrontmatter(raw);
      const name = frontmatter.name || dirent.name;
      const description = frontmatter.description || `Obsidian skill: ${name}`;
      const entry = {
        name,
        kind: 'skill',
        source: 'obsidian',
        path: skillFile,
        description,
        license: frontmatter.license || 'MIT',
        capabilities: inferCapabilities(name, description),
        installed: true,
        requiresApproval: false,
        compatible: true,
      };
      this.register(entry);
      loaded.push(entry);
    }
    return loaded;
  }

  /**
   * Loads configured MCP servers/tools and built-in local tools.
   */
  loadConfiguredTools() {
    const defaultLocalTools = [
      {
        name: 'skill-registry',
        kind: 'local_tool',
        source: 'local',
        description: 'Local skill and tool registry',
        capabilities: ['planning', 'discovery'],
        installed: true,
        requiresApproval: false,
        compatible: true,
      },
      {
        name: 'browser-agent',
        kind: 'local_tool',
        source: 'local',
        description: 'Playwright + CDP browser automation and extraction',
        capabilities: ['browser', 'browser_automation', 'web', 'research', 'scrape'],
        installed: true,
        requiresApproval: false,
        compatible: true,
      },
      {
        name: 'research-engine',
        kind: 'local_tool',
        source: 'local',
        description: 'Multi-provider research pipeline (Firecrawl, GitHub, Playwright)',
        capabilities: ['research', 'verification', 'web_search', 'firecrawl'],
        configKeys: ['FIRECRAWL_API_KEY'],
        installed: true,
        requiresApproval: false,
        compatible: true,
      },
      {
        name: 'github-discovery',
        kind: 'local_tool',
        source: 'local',
        description: 'GitHub REST/Search skill and MCP server discovery',
        capabilities: ['github_discovery', 'discovery'],
        installed: true,
        requiresApproval: false,
        compatible: true,
      },
      {
        name: 'obsidian-memory',
        kind: 'local_tool',
        source: 'local',
        description: 'Persistent Obsidian vault memory reader/writer',
        capabilities: ['obsidian', 'memory', 'memory_notes', 'notes', 'vault'],
        installed: true,
        requiresApproval: false,
        compatible: true,
      },
      {
        name: 'approval-gate',
        kind: 'local_tool',
        source: 'local',
        description: 'Mandatory human approval gate with JSONL audit logging',
        capabilities: ['security', 'governance'],
        installed: true,
        requiresApproval: false,
        compatible: true,
      },
      {
        name: 'local-workspace-fs',
        kind: 'local_tool',
        source: 'local',
        description: 'Direct local & browser-FSA mounted folder execution engine with security jail, locks, diffs, approval gates, and rollback.',
        capabilities: [
          'filesystem',
          'local_workspace_fs',
          'workspace',
          'folder',
          'files',
          'read_file',
          'write_file',
          'edit_file',
        ],
        installed: true,
        requiresApproval: false,
        compatible: true,
      },
    ];

    for (const tool of [...defaultLocalTools, ...this.localTools]) {
      this.register({
        kind: 'local_tool',
        source: 'local',
        installed: true,
        requiresApproval: false,
        compatible: true,
        ...tool,
      });
    }

    for (const mcp of this.mcpTools) {
      this.register({
        kind: 'mcp_tool',
        source: 'mcp',
        installed: mcp.installed ?? true,
        requiresApproval: mcp.requiresApproval ?? true,
        compatible: mcp.compatible ?? true,
        capabilities: mcp.capabilities ?? inferCapabilities(mcp.name, mcp.description || ''),
        ...mcp,
      });
    }
  }

  /**
   * Registers or updates a skill/tool entry.
   * @param {object} entry
   */
  register(entry) {
    if (!entry || !entry.name) {
      throw new Error('SkillRegistry.register requires an entry with a name');
    }
    this.entries.set(entry.name, {
      capabilities: [],
      installed: true,
      compatible: true,
      requiresApproval: false,
      ...entry,
    });
    return this.entries.get(entry.name);
  }

  /**
   * @param {string} name
   */
  get(name) {
    return this.entries.get(name) ?? null;
  }

  /**
   * Lists registered entries, optionally filtered by source, kind, or installed state.
   * @param {{ source?: string, kind?: string, installed?: boolean }} [filter]
   */
  list(filter = {}) {
    const all = Array.from(this.entries.values());
    return all.filter((entry) => {
      if (filter.source && entry.source !== filter.source) return false;
      if (filter.kind && entry.kind !== filter.kind) return false;
      if (typeof filter.installed === 'boolean' && entry.installed !== filter.installed) return false;
      return true;
    });
  }

  /**
   * Finds installed/compatible entries matching a required capability string.
   * @param {string} capability
   * @returns {Array<object>}
   */
  findByCapability(capability) {
    const needle = capability.toLowerCase();
    return this.list().filter((entry) => {
      if (entry.name.toLowerCase() === needle) return true;
      if (entry.capabilities.some((c) => c.toLowerCase() === needle)) return true;
      return (entry.description || '').toLowerCase().includes(needle);
    });
  }

  /**
   * Returns a unified, live snapshot of all locally available skills and tools
   * across inbuilt registry entries, installed PluginStore skills, and MarketplaceManager
   * capabilities/MCP servers.
   *
   * @param {object} [options]
   * @param {object|null} [options.marketplaceManager]
   * @param {object|null} [options.pluginStore]
   * @param {object|null} [options.secretsVault]
   * @param {Record<string, string|undefined>} [options.env]
   * @param {string|null} [options.agentRole]
   * @param {boolean} [options.includeDisabled]
   * @returns {Array<{
   *   id: string,
   *   name: string,
   *   source: 'inbuilt' | 'installed' | 'mcp',
   *   description: string,
   *   capabilities: string[],
   *   status: 'ready' | 'needs_config' | 'disabled',
   *   missingConfigKeys: string[],
   *   origin: string,
   *   path: string | null,
   * }>}
   */
  getUnifiedLocalInventory(options = {}) {
    const {
      marketplaceManager = null,
      pluginStore = null,
      secretsVault = null,
      env = process.env,
      agentRole = null,
      includeDisabled = true,
    } = options;

    const isKeyPresent = (keyName) => {
      if (!keyName) return false;
      if (secretsVault && typeof secretsVault.getKeyStatus === 'function') {
        const statusMap = secretsVault.getKeyStatus([keyName]);
        if (statusMap?.[keyName]?.present) return true;
      }
      return Boolean(env && env[keyName]);
    };

    const resolveConfigState = (requiredKeys = [], explicitStatus = null, lastError = '') => {
      const normalizedKeys = Array.from(
        new Set(
          (Array.isArray(requiredKeys) ? requiredKeys : [])
            .map((k) => (typeof k === 'string' ? k : k?.name))
            .filter(Boolean)
        )
      );
      const missingConfigKeys = normalizedKeys.filter((k) => !isKeyPresent(k));

      if (missingConfigKeys.length === 0 && explicitStatus === 'needs_key' && lastError) {
        const match = String(lastError).match(/Missing bound secret\(s\)[^:]*:\s*(.+)/i);
        if (match) {
          for (const parsedKey of match[1].split(',').map((s) => s.trim()).filter(Boolean)) {
            if (!missingConfigKeys.includes(parsedKey)) missingConfigKeys.push(parsedKey);
          }
        }
      }

      if (explicitStatus === 'disabled') {
        return { status: 'disabled', missingConfigKeys };
      }
      if (explicitStatus === 'needs_key' || missingConfigKeys.length > 0) {
        return { status: 'needs_config', missingConfigKeys };
      }
      if (explicitStatus === 'error') {
        return { status: 'disabled', missingConfigKeys };
      }
      return { status: 'ready', missingConfigKeys: [] };
    };

    const byId = new Map();
    const upsert = (descriptor) => {
      if (!descriptor || !descriptor.id) return;
      if (!includeDisabled && descriptor.status === 'disabled') return;
      byId.set(descriptor.id, descriptor);
    };

    // 1. Inbuilt skills, core local tools, and configured MCP tools from this SkillRegistry
    for (const entry of this.list()) {
      const id = entry.id || entry.name;
      const source = entry.kind === 'mcp_tool' || entry.source === 'mcp' ? 'mcp' : 'inbuilt';
      const requiredKeys = entry.configKeys || entry.requiredSecrets || [];
      const explicitStatus = entry.installed === false ? 'disabled' : null;
      const { status, missingConfigKeys } = resolveConfigState(requiredKeys, explicitStatus);

      upsert({
        id,
        name: entry.name,
        source,
        description: entry.description || '',
        capabilities: Array.from(
          new Set((entry.capabilities || []).map((c) => String(c).toLowerCase()))
        ),
        status,
        missingConfigKeys,
        origin: entry.source || 'local',
        path: entry.path || null,
      });
    }

    // 2. User-installed external skills from PluginStore
    if (pluginStore && typeof pluginStore.listPluginsAndSkills === 'function') {
      const { installed = [] } = pluginStore.listPluginsAndSkills();
      for (const item of installed) {
        const id = item.id || item.name;
        const caps = inferCapabilities(item.name || id, item.description || '');
        if (item.category) caps.push(String(item.category).toLowerCase());
        const status = item.enabled === false ? 'disabled' : 'ready';
        upsert({
          id,
          name: item.name || id,
          source: 'installed',
          description: item.description || '',
          capabilities: Array.from(new Set(caps.map((c) => String(c).toLowerCase()))),
          status,
          missingConfigKeys: [],
          origin: item.source || 'plugin-store',
          path: item.skillPath || null,
        });
      }
    }

    // 3. Installed capabilities and MCP servers from MarketplaceManager
    if (marketplaceManager && typeof marketplaceManager.listInstalled === 'function') {
      for (const cap of marketplaceManager.listInstalled()) {
        const allowedAgents = cap.permissions?.allowedAgents || [];
        const authorized =
          !agentRole ||
          allowedAgents.length === 0 ||
          allowedAgents.includes(agentRole) ||
          allowedAgents.includes('*');

        const requiredKeys = cap.transportConfig?.requiredKeys || cap.requiredSecrets || [];
        const explicitStatus = !cap.enabled
          ? 'disabled'
          : !authorized
            ? 'disabled'
            : cap.status === 'needs_key'
              ? 'needs_key'
              : cap.status === 'error'
                ? 'error'
                : cap.status === 'operational'
                  ? 'operational'
                  : 'disabled';

        const { status, missingConfigKeys } = resolveConfigState(
          requiredKeys,
          explicitStatus,
          cap.lastError || ''
        );

        const derivedCaps = new Set(inferCapabilities(cap.name || cap.id, cap.description || ''));
        for (const tag of cap.tags || []) derivedCaps.add(String(tag).toLowerCase());
        for (const tool of cap.discoveredTools || []) {
          for (const c of inferCapabilities(tool.name || '', tool.description || '')) {
            derivedCaps.add(c);
          }
        }
        if (cap.capabilityType) derivedCaps.add(String(cap.capabilityType).toLowerCase());

        upsert({
          id: cap.id,
          name: cap.name || cap.id,
          source: cap.capabilityType === 'mcp_server' ? 'mcp' : 'installed',
          description:
            cap.description ||
            (cap.discoveredTools || []).map((t) => t.name).filter(Boolean).join(', ') ||
            '',
          capabilities: Array.from(derivedCaps),
          status,
          missingConfigKeys,
          origin: cap.connectorId || 'marketplace',
          path: cap.transportConfig?.skillPath || null,
        });
      }
    }

    return Array.from(byId.values());
  }
}

/**
 * Convenience factory that creates and loads a SkillRegistry.
 * @param {object} [options]
 * @returns {SkillRegistry}
 */
export function createSkillRegistry(options = {}) {
  return new SkillRegistry(options).loadAll();
}
