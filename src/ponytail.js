import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_PONYTAIL_SKILLS_DIR = 'C:\\Users\\vgiri\\.gemini\\config\\skills';

export const PONYTAIL_MODES = Object.freeze({
  lite: {
    name: 'lite',
    description: 'Build what was asked. Name the smaller option in one line and let the user pick.',
  },
  full: {
    name: 'full',
    description: 'The smallest complete change, a check where logic needs one, and a reply naming skipped work and risks.',
  },
  ultra: {
    name: 'ultra',
    description: 'Also questions the request and pushes back before building on any part the need does not justify.',
  },
  off: {
    name: 'off',
    description: 'Ponytail mode disabled.',
  },
});

export const PONYTAIL_LADDER = Object.freeze([
  { step: 1, question: 'Does it need to exist?', guidance: 'Skip features, options, and flexibility nobody asked for.' },
  { step: 2, question: 'Already in this codebase?', guidance: 'Reuse existing helpers, components, services, or patterns.' },
  { step: 3, question: 'Standard library or platform feature?', guidance: 'Use Node/platform built-ins unless the project has its own.' },
  { step: 4, question: 'An installed dependency?', guidance: 'Use an installed package; never add a dependency for a few lines.' },
  { step: 5, question: 'Can it be one readable line?', guidance: 'One line a reader gets at a glance.' },
  { step: 6, question: 'Minimum code that works', guidance: 'Smallest complete change with no speculative abstractions.' },
  { step: 7, question: 'Check & shortcut marker', guidance: 'Leave one small test/assert for non-trivial logic; mark limits with `shortcut: <limit>, <when to upgrade>`.' },
]);

export const PONYTAIL_NEVER_CUT = Object.freeze([
  'validation at trust boundaries',
  'error handling that prevents data loss',
  'security',
  'accessibility',
  'calibration real hardware needs',
  'anything the user explicitly asked for',
]);

export function resolvePonytailMode(explicitMode) {
  const candidate = explicitMode || process.env.PONYTAIL_DEFAULT_MODE || 'full';
  return Object.hasOwn(PONYTAIL_MODES, candidate) ? candidate : 'full';
}

function parseFrontmatter(markdown) {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return {};
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (kv && !kv[2].startsWith('>')) {
      meta[kv[1]] = kv[2].replace(/^['"]|['"]$/g, '').trim();
    }
  }
  return meta;
}

export function loadInstalledPonytailSkills(skillsRoot = DEFAULT_PONYTAIL_SKILLS_DIR) {
  if (!fs.existsSync(skillsRoot)) return [];
  const entries = fs.readdirSync(skillsRoot, { withFileTypes: true });
  const skills = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith('ponytail')) continue;
    const skillPath = path.join(skillsRoot, entry.name, 'SKILL.md');
    if (!fs.existsSync(skillPath)) continue;
    const content = fs.readFileSync(skillPath, 'utf8');
    const meta = parseFrontmatter(content);
    skills.push({
      id: entry.name,
      name: meta.name || entry.name,
      description: meta.description || '',
      path: skillPath,
    });
  }
  return skills.sort((a, b) => a.id.localeCompare(b.id));
}

export function getPonytailPolicy(mode, skillsRoot = DEFAULT_PONYTAIL_SKILLS_DIR) {
  const resolvedMode = resolvePonytailMode(mode);
  return {
    mode: resolvedMode,
    modeSpec: PONYTAIL_MODES[resolvedMode],
    ladder: PONYTAIL_LADDER,
    neverCut: PONYTAIL_NEVER_CUT,
    installedSkills: loadInstalledPonytailSkills(skillsRoot),
  };
}
