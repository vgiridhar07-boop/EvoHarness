import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_PONYTAIL_ROOT = 'C:\\Users\\vgiri\\.gemini\\config\\skills';
export const DEFAULT_PONYTAIL_REPO_SKILLS_DIR = path.resolve(
  process.cwd(),
  'references/ponytail/skills'
);
export const DEFAULT_OBSIDIAN_SKILLS_DIR = path.resolve(
  process.cwd(),
  'references/obsidian-skills/plugins/obsidian/skills'
);
export const DEFAULT_SUPERPOWERS_SKILLS_DIR = path.resolve(
  process.cwd(),
  'references/superpowers/skills'
);
export const DEFAULT_KARPATHY_SKILLS_DIR = path.resolve(
  process.cwd(),
  'references/andrej-karpathy-skills/skills'
);
export const DEFAULT_UNTANGLE_SKILLS_DIR = path.resolve(
  process.cwd(),
  'references/untangle-codebase'
);
export const DEFAULT_LIFEOS_SKILLS_DIR = path.resolve(
  process.cwd(),
  'references/LifeOS/LifeOS/install/skills'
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
    this.entries = new Map();
    this.mcpTools = options.mcpTools ?? [];
    this.localTools = options.localTools ?? [];
  }

  /**
   * Loads Ponytail skills, Obsidian skills, Superpowers skills, Karpathy guidelines skills, Untangle skills, LifeOS skills, and configured MCP/local tools.
   * @returns {this}
   */
  loadAll() {
    this.loadPonytailSkills();
    this.loadObsidianSkills();
    this.loadSuperpowersSkills();
    this.loadKarpathySkills();
    this.loadUntangleSkills();
    this.loadLifeOsSkills();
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
        capabilities: ['browser', 'web', 'research'],
        installed: true,
        requiresApproval: false,
        compatible: true,
      },
      {
        name: 'research-engine',
        kind: 'local_tool',
        source: 'local',
        description: 'Multi-provider research pipeline (Firecrawl, GitHub, Playwright)',
        capabilities: ['research', 'verification'],
        installed: true,
        requiresApproval: false,
        compatible: true,
      },
      {
        name: 'github-discovery',
        kind: 'local_tool',
        source: 'local',
        description: 'GitHub REST/Search skill and MCP server discovery',
        capabilities: ['github', 'discovery'],
        installed: true,
        requiresApproval: false,
        compatible: true,
      },
      {
        name: 'obsidian-memory',
        kind: 'local_tool',
        source: 'local',
        description: 'Persistent Obsidian vault memory reader/writer',
        capabilities: ['obsidian', 'memory'],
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
}

/**
 * Convenience factory that creates and loads a SkillRegistry.
 * @param {object} [options]
 * @returns {SkillRegistry}
 */
export function createSkillRegistry(options = {}) {
  return new SkillRegistry(options).loadAll();
}
