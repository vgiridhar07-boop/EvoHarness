import fs from 'node:fs';
import path from 'node:path';
import { validateWithSchema } from './schemas.js';
import {
  InstalledCapabilitySchema,
  PermissionRuleSchema,
} from './marketplace-schemas.js';
import { scanCapabilitySecurity } from './marketplace-scanner.js';
import { McpClientWrapper } from './mcp-client.js';
import { logAuditEvent, redactSecrets } from './security.js';

export const DEFAULT_INSTALLED_PATH = 'marketplace.installed.json';
export const DEFAULT_SKILLS_DIR = path.join('skills', 'installed');

function toSafeSlug(nameOrId) {
  const slug = String(nameOrId || '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!slug || slug.includes('..') || slug.includes('/') || slug.includes('\\')) {
    throw new Error(`Unsafe capability slug "${nameOrId}".`);
  }
  return slug;
}

function hasValidSkillFrontmatter(skillMd) {
  if (typeof skillMd !== 'string') return false;
  const match = skillMd.match(/^---\s*\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return false;
  const fm = match[1];
  return /\bname\s*:/i.test(fm) || /\bdescription\s*:/i.test(fm);
}

export class MarketplaceManager {
  constructor(options = {}) {
    this.installedPath = path.resolve(options.installedPath || DEFAULT_INSTALLED_PATH);
    this.skillsDir = path.resolve(options.skillsDir || DEFAULT_SKILLS_DIR);
    this.secretsVault = options.secretsVault || null;
    this.auditLogPath = options.auditLogPath || 'logs/audit.jsonl';
    this.mcpClientFactory = options.mcpClientFactory || null;
  }

  _redact(data) {
    const firstPass = redactSecrets(data);
    return this.secretsVault ? this.secretsVault.redactVaultSecrets(firstPass) : firstPass;
  }

  _audit(event) {
    return logAuditEvent(this._redact(event), this.auditLogPath);
  }

  _readStore() {
    if (!fs.existsSync(this.installedPath)) {
      return { capabilities: {} };
    }
    const raw = fs.readFileSync(this.installedPath, 'utf8').trim();
    if (!raw) return { capabilities: {} };
    const parsed = JSON.parse(raw);
    return { capabilities: parsed.capabilities || {} };
  }

  _writeStore(store) {
    fs.mkdirSync(path.dirname(this.installedPath), { recursive: true });
    fs.writeFileSync(this.installedPath, JSON.stringify(this._redact(store), null, 2), 'utf8');
  }

  listInstalled() {
    const store = this._readStore();
    return Object.values(store.capabilities);
  }

  getInstalled(id) {
    const store = this._readStore();
    return store.capabilities[id] || null;
  }

  async installCapability(spec = {}) {
    const id = spec.id || toSafeSlug(spec.name);
    if (spec.approved !== true) {
      this._audit({
        eventType: 'marketplace_install_denied',
        capabilityId: id,
        reason: 'Missing explicit human approval (approved: true)',
      });
      const err = new Error(`Approval required to install capability "${id}". Pass { approved: true }.`);
      err.code = 'APPROVAL_REQUIRED';
      throw err;
    }

    const permissions = validateWithSchema(PermissionRuleSchema, spec.permissions || {});
    const allowedKeyNames = Array.isArray(spec.requiredSecrets)
      ? spec.requiredSecrets.map((s) => (typeof s === 'string' ? s : s.name)).filter(Boolean)
      : permissions.boundKeys || [];

    // Bind pre-existing vault keys if requested & approved
    if (this.secretsVault && Array.isArray(spec.bindKeys)) {
      for (const keyName of spec.bindKeys) {
        this.secretsVault.bindKeyToCapability({
          keyName,
          capabilityId: id,
          approved: true,
        });
        if (!permissions.boundKeys.includes(keyName)) {
          permissions.boundKeys.push(keyName);
        }
      }
    }

    const now = new Date().toISOString();
    const record = validateWithSchema(InstalledCapabilitySchema, {
      id,
      name: spec.name || id,
      capabilityType: spec.capabilityType,
      connectorId: spec.connectorId || 'custom',
      externalId: spec.externalId,
      sourceUrl: spec.sourceUrl || '',
      websiteUrl: spec.websiteUrl || null,
      iconUrl: spec.iconUrl || null,
      version: spec.version || '1.0.0',
      enabled: spec.enabled ?? true,
      status: 'untested',
      transportConfig: {
        ...(spec.transportConfig || {}),
        ...(spec.skillMd ? { skillMd: spec.skillMd } : {}),
        ...(allowedKeyNames.length ? { requiredKeys: allowedKeyNames } : {}),
      },
      permissions,
      installedAt: now,
      updatedAt: now,
    });

    if (record.capabilityType === 'agent_skill' && spec.skillMd) {
      const slug = toSafeSlug(id);
      const skillFolder = path.resolve(this.skillsDir, slug);
      if (!skillFolder.startsWith(this.skillsDir + path.sep)) {
        throw new Error(`Skill path "${slug}" escapes skills directory.`);
      }
      fs.mkdirSync(skillFolder, { recursive: true });
      fs.writeFileSync(path.join(skillFolder, 'SKILL.md'), spec.skillMd, 'utf8');
      record.transportConfig.skillPath = path.join(skillFolder, 'SKILL.md');
    }

    const store = this._readStore();
    store.capabilities[id] = record;
    this._writeStore(store);

    this._audit({
      eventType: 'marketplace_installed',
      capabilityId: id,
      capabilityType: record.capabilityType,
      sourceUrl: record.sourceUrl,
      approved: true,
    });

    return this.testConnection(id);
  }

  async testConnection(id) {
    const store = this._readStore();
    const cap = store.capabilities[id];
    if (!cap) throw new Error(`Capability "${id}" is not installed.`);

    const started = Date.now();
    const now = new Date().toISOString();

    if (!cap.enabled) {
      cap.status = 'disabled';
      cap.updatedAt = now;
      this._writeStore(store);
      return cap;
    }

    try {
      if (cap.capabilityType === 'mcp_server') {
        const requiredKeys = Array.isArray(cap.transportConfig?.requiredKeys)
          ? cap.transportConfig.requiredKeys
          : [];
        const allowedKeys = Array.from(new Set([...(cap.permissions?.boundKeys || []), ...requiredKeys]));
        const scopedEnv = this.secretsVault
          ? this.secretsVault.getScopedEnv(id, allowedKeys)
          : {};

        const missingRequired = requiredKeys.filter((k) => !scopedEnv[k]);
        if (missingRequired.length > 0) {
          cap.status = 'needs_key';
          cap.lastError = `Missing bound secret(s) in SecretsVault: ${missingRequired.join(', ')}`;
          cap.lastTestAt = now;
          cap.lastTestLatencyMs = Date.now() - started;
          cap.updatedAt = now;
          this._writeStore(store);
          this._audit({
            eventType: 'marketplace_connection_test',
            capabilityId: id,
            status: cap.status,
            missingKeys: missingRequired,
          });
          return cap;
        }

        const hasExplicitTransport = Boolean(
          cap.transportConfig?.command ||
            cap.transportConfig?.url ||
            cap.transportConfig?.transport
        );
        if (!hasExplicitTransport) {
          // Catalog/GitHub MCP listing without a live endpoint URL or command yet:
          // mark as installed & ready for configuration (declarative mode) rather than crashing with "HTTP MCP config requires url".
          cap.status = cap.sourceUrl ? 'operational' : 'untested';
          cap.lastError = null;
          cap.transportConfig = {
            ...(cap.transportConfig || {}),
            declarativeMode: true,
            note: 'Installed from repository catalog. Add an HTTP endpoint URL or stdio command in Configure to run a live MCP handshake.',
          };
          cap.lastTestAt = now;
          cap.lastTestLatencyMs = Date.now() - started;
          cap.updatedAt = now;
          this._writeStore(store);
          this._audit({
            eventType: 'marketplace_connection_test',
            capabilityId: id,
            status: cap.status,
            declarativeMode: true,
          });
          return cap;
        }

        const mcpConfig = {
          name: cap.name,
          type: cap.transportConfig?.type || (cap.transportConfig?.command ? 'stdio' : 'streamable-http'),
          command: cap.transportConfig?.command,
          args: cap.transportConfig?.args || [],
          url: cap.transportConfig?.url,
          headers: cap.transportConfig?.headers,
          env: scopedEnv,
          transport: cap.transportConfig?.transport,
          clientFactory: this.mcpClientFactory || cap.transportConfig?.clientFactory,
          auditLogPath: this.auditLogPath,
        };

        const wrapper = new McpClientWrapper(mcpConfig);
        try {
          await wrapper.connect();
          const tools = await wrapper.listTools();
          let resources = [];
          if (wrapper.client && typeof wrapper.client.listResources === 'function') {
            const res = await wrapper.client.listResources();
            resources = Array.isArray(res?.resources) ? res.resources : [];
          }
          cap.discoveredTools = tools.map((t) => ({ name: t.name, description: t.description || '' }));
          cap.discoveredResources = resources.map((r) => ({ uri: r.uri, name: r.name || '' }));
          cap.status = 'operational';
          cap.lastError = null;
        } finally {
          await wrapper.close();
        }
      } else if (cap.capabilityType === 'agent_skill') {
        const skillMd =
          cap.transportConfig?.skillMd ||
          (cap.transportConfig?.skillPath && fs.existsSync(cap.transportConfig.skillPath)
            ? fs.readFileSync(cap.transportConfig.skillPath, 'utf8')
            : '');

        if (!hasValidSkillFrontmatter(skillMd)) {
          cap.status = 'error';
          cap.lastError = 'Invalid or missing SKILL.md YAML frontmatter.';
        } else {
          const scan = scanCapabilitySecurity({ skillMd, sourceUrl: cap.sourceUrl });
          if (scan.riskLevel === 'critical') {
            cap.status = 'error';
            cap.lastError = 'SKILL.md failed security check due to critical findings.';
          } else {
            cap.status = 'operational';
            cap.lastError = null;
          }
        }
      } else {
        // plugin or agent_framework
        const hasContract = Boolean(
          cap.transportConfig?.entryPoint ||
            cap.transportConfig?.url ||
            cap.transportConfig?.manifest ||
            cap.sourceUrl
        );
        if (!hasContract) {
          cap.status = 'error';
          cap.lastError = 'Missing plugin/framework entryPoint, url, manifest, or sourceUrl.';
        } else {
          cap.status = 'operational';
          cap.lastError = null;
        }
      }
    } catch (err) {
      cap.status = 'error';
      cap.lastError = this._redact(err?.message || String(err));
    }

    cap.lastTestAt = now;
    cap.lastTestLatencyMs = Date.now() - started;
    cap.updatedAt = now;
    this._writeStore(store);

    this._audit({
      eventType: 'marketplace_connection_test',
      capabilityId: id,
      status: cap.status,
      latencyMs: cap.lastTestLatencyMs,
      error: cap.lastError,
    });

    return cap;
  }

  setEnabled(id, enabled) {
    const store = this._readStore();
    const cap = store.capabilities[id];
    if (!cap) throw new Error(`Capability "${id}" is not installed.`);

    cap.enabled = Boolean(enabled);
    cap.status = cap.enabled ? (cap.lastError ? 'error' : 'operational') : 'disabled';
    cap.updatedAt = new Date().toISOString();
    this._writeStore(store);

    this._audit({
      eventType: 'marketplace_toggle',
      capabilityId: id,
      enabled: cap.enabled,
    });
    return cap;
  }

  async updateConfig(id, transportConfig = {}, approved = false) {
    if (approved !== true) {
      const err = new Error('Explicit human approval (approved: true) is required to modify capability config.');
      err.code = 'APPROVAL_REQUIRED';
      throw err;
    }
    const store = this._readStore();
    const cap = store.capabilities[id];
    if (!cap) throw new Error(`Capability "${id}" is not installed.`);

    cap.transportConfig = { ...cap.transportConfig, ...transportConfig };
    cap.updatedAt = new Date().toISOString();
    this._writeStore(store);

    this._audit({
      eventType: 'marketplace_config_updated',
      capabilityId: id,
    });
    return this.testConnection(id);
  }

  updatePermissions(id, permissions = {}, approved = false) {
    if (approved !== true) {
      const err = new Error('Explicit human approval (approved: true) is required to modify permissions.');
      err.code = 'APPROVAL_REQUIRED';
      throw err;
    }
    const store = this._readStore();
    const cap = store.capabilities[id];
    if (!cap) throw new Error(`Capability "${id}" is not installed.`);

    cap.permissions = validateWithSchema(PermissionRuleSchema, {
      ...cap.permissions,
      ...permissions,
    });
    cap.updatedAt = new Date().toISOString();
    this._writeStore(store);

    this._audit({
      eventType: 'marketplace_permissions_updated',
      capabilityId: id,
      permissions: cap.permissions,
    });
    return cap;
  }

  canAgentUseTool(id, agentRole, toolName) {
    const cap = this.getInstalled(id);
    if (!cap || !cap.enabled || cap.status !== 'operational') return false;
    const allowedAgents = cap.permissions?.allowedAgents || [];
    if (!allowedAgents.includes(agentRole) && !allowedAgents.includes('*')) return false;
    const toolRule = cap.permissions?.tools?.[toolName];
    if (toolRule === 'deny') return false;
    return true;
  }

  getAuthorizedOperationalCapabilities(agentRole) {
    return this.listInstalled().filter((cap) => {
      if (!cap.enabled || cap.status !== 'operational') return false;
      const allowedAgents = cap.permissions?.allowedAgents || [];
      return allowedAgents.includes(agentRole) || allowedAgents.includes('*');
    });
  }

  async checkUpdates(id, connectorRegistry) {
    const cap = this.getInstalled(id);
    if (!cap) throw new Error(`Capability "${id}" is not installed.`);
    if (!connectorRegistry || !cap.externalId) {
      return { hasUpdate: false, currentVersion: cap.version, latestVersion: cap.version };
    }
    const listing = await connectorRegistry.getListing(cap.connectorId, cap.externalId);
    const latestVersion = listing?.version || cap.version;
    const hasUpdate = Boolean(latestVersion && latestVersion !== cap.version);
    return {
      hasUpdate,
      currentVersion: cap.version,
      latestVersion,
      listing,
    };
  }

  async applyUpdate(id, candidate = {}, approved = false) {
    if (approved !== true) {
      const err = new Error('Explicit human approval (approved: true) is required to apply capability updates.');
      err.code = 'APPROVAL_REQUIRED';
      throw err;
    }
    const store = this._readStore();
    const cap = store.capabilities[id];
    if (!cap) throw new Error(`Capability "${id}" is not installed.`);

    if (candidate.version) cap.version = candidate.version;
    if (candidate.transportConfig) {
      cap.transportConfig = { ...cap.transportConfig, ...candidate.transportConfig };
    }
    cap.updatedAt = new Date().toISOString();
    this._writeStore(store);

    this._audit({
      eventType: 'marketplace_updated',
      capabilityId: id,
      version: cap.version,
    });
    return this.testConnection(id);
  }

  uninstall(id) {
    const store = this._readStore();
    const cap = store.capabilities[id];
    if (!cap) return { uninstalled: false, id };

    if (cap.capabilityType === 'agent_skill') {
      const slug = toSafeSlug(id);
      const skillFolder = path.resolve(this.skillsDir, slug);
      if (skillFolder.startsWith(this.skillsDir + path.sep) && fs.existsSync(skillFolder)) {
        fs.rmSync(skillFolder, { recursive: true, force: true });
      }
    }

    delete store.capabilities[id];
    this._writeStore(store);

    if (this.secretsVault) {
      this.secretsVault.unbindCapability(id);
    }

    this._audit({
      eventType: 'marketplace_uninstalled',
      capabilityId: id,
    });

    return { uninstalled: true, id };
  }
}

export function createMarketplaceManager(options = {}) {
  return new MarketplaceManager(options);
}
