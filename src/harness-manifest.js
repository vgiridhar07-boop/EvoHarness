import fs from 'node:fs';
import path from 'node:path';
import { HARNESS_COMPONENT_NAMES, HarnessManifestSchema } from './schemas.js';

export const DEFAULT_MANIFEST_PATH = 'harness.config.json';

export function createDefaultManifest() {
  return HarnessManifestSchema.parse({
    name: 'evoharness',
    version: '1.0.0',
    ponytailMode: 'full',
    components: {
      systemPrompts: {
        version: '1.0.0',
        enabled: true,
        description: 'Core system prompts and always-on instructions',
        entries: ['src/ponytail.js'],
      },
      guardrails: {
        version: '1.0.0',
        enabled: true,
        description: 'Security redaction, injection scanning, and approval gates',
        entries: ['src/security.js', 'src/approval-gate.js'],
      },
      memory: {
        version: '1.0.0',
        enabled: true,
        description: 'Obsidian vault & REST memory persistence',
        entries: ['src/obsidian-memory.js'],
      },
      toolGuidance: {
        version: '1.0.0',
        enabled: true,
        description: 'Tool selection guidance and research provider priority',
        entries: ['src/research-engine.js', 'src/browser-agent.js'],
      },
      subagents: {
        version: '1.0.0',
        enabled: true,
        description: 'Role-specialized subagent definitions and allowlists',
        entries: ['planner', 'researcher', 'browser', 'memory', 'evolution', 'auditor'],
      },
      skills: {
        version: '1.0.0',
        enabled: true,
        description: 'Installed Ponytail, Obsidian, and discovered GitHub skills',
        entries: ['src/skill-registry.js'],
      },
      scripts: {
        version: '1.0.0',
        enabled: true,
        description: 'Execution, evolution, and verification scripts',
        entries: ['src/evolution-engine.js'],
      },
      plugins: {
        version: '1.0.0',
        enabled: true,
        description: 'External MCP servers and plugin connectors',
        entries: ['src/mcp-client.js'],
      },
    },
  });
}

export function validateManifest(manifest) {
  return HarnessManifestSchema.parse(manifest);
}

export function loadManifest(filePath = DEFAULT_MANIFEST_PATH) {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Harness manifest not found: ${resolved}`);
  }
  const raw = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  return validateManifest(raw);
}

export function saveManifest(manifest, filePath = DEFAULT_MANIFEST_PATH) {
  const validated = validateManifest({
    ...manifest,
    updatedAt: new Date().toISOString(),
  });
  const resolved = path.resolve(filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, `${JSON.stringify(validated, null, 2)}\n`, 'utf8');
  return validated;
}

export function diffManifests(baseManifest, nextManifest) {
  const base = validateManifest(baseManifest);
  const next = validateManifest(nextManifest);
  const changes = [];

  if (base.version !== next.version) {
    changes.push({ field: 'version', before: base.version, after: next.version });
  }
  if (base.ponytailMode !== next.ponytailMode) {
    changes.push({ field: 'ponytailMode', before: base.ponytailMode, after: next.ponytailMode });
  }

  for (const name of HARNESS_COMPONENT_NAMES) {
    const a = base.components[name];
    const b = next.components[name];
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      changes.push({
        component: name,
        versionChanged: a.version !== b.version,
        before: a,
        after: b,
      });
    }
  }

  return {
    changed: changes.length > 0,
    changes,
  };
}
