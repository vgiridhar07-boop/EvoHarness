import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { HarnessOrchestrator } from './orchestrator.js';
import { ModelManager, UsageLimitsSchema } from './model-manager.js';
import { PluginStore } from './plugin-store.js';
import { API_KEY_PRESETS, createSecretsVault } from './secrets-vault.js';
import {
  CustomRegistryConnector,
  createDefaultConnectorRegistry,
} from './registry-connectors.js';
import { scanCapabilitySecurity } from './marketplace-scanner.js';
import { createMarketplaceManager } from './marketplace-manager.js';
import { createMarketplaceOrchestrator } from './marketplace-orchestrator.js';
import { classifyIntent, INTENT_TYPES } from './intent-gate.js';
import { readAuditLog, redactSecrets } from './security.js';
import { renderHtmlApp } from './ui-client.js';

const RunRequestSchema = z.object({
  objective: z.string().trim().min(1, 'objective is required'),
  ponytailMode: z.enum(['lite', 'full', 'ultra', 'off']).optional(),
  discoverQuery: z.string().trim().optional(),
});

const ChatRequestSchema = z.object({
  modelId: z.string().trim().min(1).default('harness-local'),
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant', 'system']),
        content: z.string(),
      })
    )
    .min(1, 'messages must contain at least one message'),
  activeSkills: z.array(z.string()).optional(),
});

const InstallPluginSchema = z.object({
  name: z.string().trim().min(1, 'name is required'),
  sourceUrl: z.string().trim().optional(),
  description: z.string().optional(),
  content: z.string().optional(),
  approved: z.boolean().default(false),
  category: z.string().optional(),
});

const TogglePluginSchema = z.object({
  id: z.string().trim().min(1, 'id is required'),
  enabled: z.boolean(),
});

function sendJson(res, statusCode, data, secretsVault) {
  const firstPass = redactSecrets(data);
  const safe = secretsVault ? secretsVault.redactVaultSecrets(firstPass) : firstPass;
  const body = JSON.stringify(safe, null, 2);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendHtml(res, html) {
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(html);
}

async function readJsonBody(req, maxBytes = 131072) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      const err = new Error('Request body too large');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('Invalid JSON body');
    err.statusCode = 400;
    throw err;
  }
}

function getEnvReadiness() {
  return {
    GITHUB_TOKEN: Boolean(process.env.GITHUB_TOKEN),
    FIRECRAWL_API_KEY: Boolean(process.env.FIRECRAWL_API_KEY),
    CHROME_CDP_URL: Boolean(process.env.CHROME_CDP_URL),
    OBSIDIAN_REST_URL: Boolean(process.env.OBSIDIAN_REST_URL),
    OBSIDIAN_REST_API_KEY: Boolean(process.env.OBSIDIAN_REST_API_KEY),
    OBSIDIAN_VAULT_PATH: Boolean(process.env.OBSIDIAN_VAULT_PATH),
    ANTHROPIC_API_KEY: Boolean(process.env.ANTHROPIC_API_KEY),
    OPENAI_API_KEY: Boolean(process.env.OPENAI_API_KEY),
    GEMINI_API_KEY: Boolean(process.env.GEMINI_API_KEY),
    OPENROUTER_API_KEY: Boolean(process.env.OPENROUTER_API_KEY),
  };
}

function listVaultFiles(vaultPath) {
  const root = path.resolve(vaultPath);
  if (!fs.existsSync(root)) return [];
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name.endsWith('.md') || entry.name.endsWith('.base')) {
        files.push(path.relative(root, full).replace(/\\/g, '/'));
      }
    }
  };
  walk(root);
  return files.sort();
}

function resolveVaultFileSafe(vaultPath, relPath) {
  const raw = String(relPath || '').trim().replace(/\\/g, '/');
  if (!raw || raw.startsWith('/') || raw.includes('..') || raw.includes('\0')) {
    const err = new Error('Invalid or unsafe vault path');
    err.statusCode = 400;
    throw err;
  }
  const root = path.resolve(vaultPath);
  const resolved = path.resolve(root, raw);
  if (!resolved.startsWith(root + path.sep)) {
    const err = new Error('Path escapes vault root');
    err.statusCode = 400;
    throw err;
  }
  return { relPath: raw, fullPath: resolved };
}

function listCandidates(candidatesRoot) {
  const root = path.resolve(candidatesRoot);
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      const full = path.join(root, d.name);
      const stat = fs.statSync(full);
      return {
        candidateId: d.name,
        updatedAt: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function buildSystemPrompt(pluginStore, activeSkillIds) {
  const { inbuilt, installed } = pluginStore.listPluginsAndSkills();
  const enabledInstalled = installed.filter((s) => s.enabled);
  const allActive = [...inbuilt, ...enabledInstalled].filter(
    (s) => !activeSkillIds || activeSkillIds.length === 0 || activeSkillIds.includes(s.id) || s.inbuilt
  );
  return allActive
    .map((s) => `[Skill: ${s.name}${s.inbuilt ? ' (INBUILT)' : ''}]\n${s.instructions || s.description || ''}`)
    .join('\n\n');
}

/**
 * Creates the local-only Harness HTTP UI server bound to 127.0.0.1.
 * @param {object} [options]
 */
export function createUiServer(options = {}) {
  const host = '127.0.0.1';
  const port = options.port ?? (Number(process.env.PORT) || 3456);
  const auditLogPath = options.auditLogPath || 'logs/audit.jsonl';
  const candidatesRoot = options.candidatesRoot || path.resolve(process.cwd(), 'runs', 'candidates');

  const secretsVault =
    options.secretsVault ||
    createSecretsVault({
      auditLogPath,
    });

  const getGitHubToken = () =>
    secretsVault.getScopedEnv('github-registry', ['GITHUB_TOKEN']).GITHUB_TOKEN ||
    process.env.GITHUB_TOKEN ||
    '';

  const orchestrator =
    options.orchestrator ||
    new HarnessOrchestrator({
      approvalPolicy: 'deny',
      auditLogPath,
      vaultPath: options.vaultPath,
      candidatesRoot,
    });

  const modelManager =
    options.modelManager ||
    new ModelManager({
      auditLogPath,
      secretsVault,
    });

  const pluginStore =
    options.pluginStore ||
    new PluginStore({
      auditLogPath,
      githubDiscovery: orchestrator.githubDiscovery,
    });

  const connectorRegistry =
    options.connectorRegistry ||
    createDefaultConnectorRegistry({
      github: { getGitHubToken },
    });

  const marketplaceManager =
    options.marketplaceManager ||
    createMarketplaceManager({
      secretsVault,
      auditLogPath,
    });

  const marketplaceOrchestrator =
    options.marketplaceOrchestrator ||
    createMarketplaceOrchestrator({
      auditLogPath,
    });

  const respond = (res, code, data) => sendJson(res, code, data, secretsVault);

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://${host}:${port}`);
      const pathname = reqUrl.pathname;

      if (req.method === 'GET' && pathname === '/') {
        return sendHtml(res, renderHtmlApp());
      }

      if (req.method === 'GET' && pathname === '/api/status') {
        const status = orchestrator.getStatus();
        return respond(res, 200, {
          status,
          manifest: orchestrator.manifest,
          envReadiness: getEnvReadiness(),
          registry: orchestrator.registry.list().map((e) => ({
            name: e.name,
            kind: e.kind,
            source: e.source,
            installed: e.installed,
            capabilities: e.capabilities,
          })),
        });
      }

      // --- Encrypted Secrets Vault ---
      if (req.method === 'GET' && pathname === '/api/secrets') {
        return respond(res, 200, {
          badge: secretsVault.getVaultBadgeSummary(),
          llmProviders: secretsVault.listLlmProviders(),
          apiKeys: secretsVault.listApiKeys(),
          presets: API_KEY_PRESETS,
        });
      }

      if (req.method === 'POST' && pathname === '/api/secrets/llm') {
        const body = await readJsonBody(req);
        try {
          const provider = secretsVault.setLlmKey(body);
          return respond(res, 200, { ok: true, provider });
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Failed to save LLM key' });
        }
      }

      if (req.method === 'DELETE' && pathname === '/api/secrets/llm') {
        const providerId = (reqUrl.searchParams.get('providerId') || '').trim();
        if (!providerId) return respond(res, 400, { error: 'providerId is required' });
        const result = secretsVault.deleteLlmKey(providerId);
        return respond(res, result.deleted ? 200 : 404, result);
      }

      if (req.method === 'POST' && pathname === '/api/secrets/llm/default') {
        const body = await readJsonBody(req);
        try {
          return respond(res, 200, secretsVault.setDefaultLlmProvider(body.providerId));
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Failed to set default provider' });
        }
      }

      if (req.method === 'POST' && pathname === '/api/secrets/llm/fallback') {
        const body = await readJsonBody(req);
        try {
          return respond(res, 200, secretsVault.setFallbackLlmProvider(body.providerId));
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Failed to set fallback provider' });
        }
      }

      if (req.method === 'POST' && pathname === '/api/secrets/llm/test') {
        const body = await readJsonBody(req);
        try {
          return respond(res, 200, await secretsVault.testLlmKey(body.providerId));
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Failed to test LLM key' });
        }
      }

      if (req.method === 'POST' && pathname === '/api/secrets/api') {
        const body = await readJsonBody(req);
        if (body.approved !== true) {
          return respond(res, 400, { error: 'Explicit approval (approved: true) is required' });
        }
        try {
          const key = secretsVault.setApiKey(body);
          return respond(res, 200, { ok: true, key });
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Failed to save API key' });
        }
      }

      if (req.method === 'DELETE' && pathname === '/api/secrets/api') {
        const keyName = (reqUrl.searchParams.get('keyName') || '').trim();
        if (!keyName) return respond(res, 400, { error: 'keyName is required' });
        const result = secretsVault.deleteApiKey(keyName);
        return respond(res, result.deleted ? 200 : 404, result);
      }

      if (req.method === 'POST' && pathname === '/api/secrets/bind') {
        const body = await readJsonBody(req);
        try {
          return respond(res, 200, secretsVault.bindKeyToCapability(body));
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Failed to bind key' });
        }
      }

      // --- Marketplace Discovery & Inspection ---
      if (req.method === 'GET' && pathname === '/api/marketplace/connectors') {
        return respond(res, 200, { connectors: connectorRegistry.listConnectors() });
      }

      if (req.method === 'POST' && pathname === '/api/marketplace/connectors') {
        const body = await readJsonBody(req);
        try {
          const connector = new CustomRegistryConnector({
            id: body.id,
            name: body.name,
            remoteUrls: Array.isArray(body.remoteUrls)
              ? body.remoteUrls
              : body.registryUrl
                ? [body.registryUrl]
                : [],
            localDirs: Array.isArray(body.localDirs)
              ? body.localDirs
              : body.localDir
                ? [body.localDir]
                : [],
            workspaceRoot: body.workspaceRoot,
          });
          connectorRegistry.register(connector);
          return respond(res, 201, {
            ok: true,
            connector: {
              id: connector.id,
              name: connector.name,
              supportedTypes: connector.supportedTypes,
            },
          });
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Invalid custom connector' });
        }
      }

      if (req.method === 'DELETE' && pathname === '/api/marketplace/connectors') {
        const id = (reqUrl.searchParams.get('id') || '').trim();
        if (!id) return respond(res, 400, { error: 'id is required' });
        const removed = connectorRegistry.unregister(id);
        return respond(res, removed ? 200 : 404, { removed, id });
      }

      if (req.method === 'GET' && pathname === '/api/marketplace/search') {
        const q = (reqUrl.searchParams.get('q') || '').trim();
        const filters = {
          capabilityType: reqUrl.searchParams.get('type') || undefined,
          sort: reqUrl.searchParams.get('sort') || 'relevance',
          license: reqUrl.searchParams.get('license') || undefined,
          licenseRiskTier: reqUrl.searchParams.get('riskTier') || undefined,
          maintenanceHealth: reqUrl.searchParams.get('maintenance') || undefined,
        };
        const verifiedParam = reqUrl.searchParams.get('verified');
        if (verifiedParam === 'true') filters.verified = true;
        if (verifiedParam === 'false') filters.verified = false;

        const searchRes = await connectorRegistry.searchAll(q, filters);
        const installedById = new Map(marketplaceManager.listInstalled().map((c) => [c.id, c]));
        const items = searchRes.items.map((item) => {
          const inst = installedById.get(item.id);
          return {
            ...item,
            installed: Boolean(inst),
            installedStatus: inst?.status || null,
          };
        });
        return respond(res, 200, {
          items,
          errors: searchRes.errors,
          warnings: searchRes.warnings,
        });
      }

      if (req.method === 'GET' && pathname === '/api/marketplace/inspect') {
        const connectorId = (reqUrl.searchParams.get('connectorId') || '').trim();
        const externalId = (reqUrl.searchParams.get('externalId') || '').trim();
        if (!connectorId || !externalId) {
          return respond(res, 400, { error: 'connectorId and externalId are required' });
        }
        try {
          const listing = await connectorRegistry.getListing(connectorId, externalId);
          if (!listing) {
            return respond(res, 404, { error: `Listing "${externalId}" not found in ${connectorId}` });
          }
          const detail = await connectorRegistry.fetchMetadata(connectorId, listing);
          const securityReport = scanCapabilitySecurity({
            manifest: detail.mcpJson,
            readme: detail.readme,
            packageJson: detail.packageJson,
            pyprojectToml: detail.pyprojectToml,
            skillMd: detail.skillMd,
            dockerfile: detail.dockerfile,
            licenseInfo: detail.license,
            requiredSecrets: detail.requiredSecrets,
            sourceUrl: detail.sourceUrl,
          });
          const keyNames = (detail.requiredSecrets || []).map((s) => s.name);
          const keyStatus = secretsVault.getKeyStatus(keyNames);
          return respond(res, 200, { detail, securityReport, keyStatus });
        } catch (err) {
          const msg = err?.message || 'Inspection failed';
          const isNotFound = err?.statusCode === 404 || /404|not found/i.test(msg);
          return respond(res, isNotFound ? 404 : err?.statusCode || 500, { error: msg });
        }
      }

      // --- Marketplace Lifecycle & Permissions ---
      if (req.method === 'GET' && pathname === '/api/marketplace/installed') {
        return respond(res, 200, { capabilities: marketplaceManager.listInstalled() });
      }

      if (req.method === 'POST' && pathname === '/api/marketplace/install') {
        const body = await readJsonBody(req);
        try {
          let payload = { ...body };
          if (payload.capabilityType === 'agent_skill' && !payload.skillMd && payload.approved === true) {
            let hydratedSkillMd = null;
            let hydratedDesc = payload.description || '';
            let hydratedSource = payload.sourceUrl || '';
            if (payload.connectorId && payload.externalId) {
              try {
                const listing = await connectorRegistry.getListing(payload.connectorId, payload.externalId);
                if (listing) {
                  const detail = await connectorRegistry.fetchMetadata(payload.connectorId, listing);
                  if (typeof detail?.skillMd === 'string' && detail.skillMd.trim().startsWith('---')) {
                    hydratedSkillMd = detail.skillMd;
                  }
                  hydratedDesc = hydratedDesc || detail?.description || listing.description || '';
                  hydratedSource = hydratedSource || detail?.sourceUrl || listing.sourceUrl || '';
                }
              } catch {
                // Fall back to declarative wrapper metadata below.
              }
            }
            if (hydratedSkillMd) {
              payload.skillMd = hydratedSkillMd;
            } else {
              const safeName = String(payload.name || payload.id || 'skill').replace(/[\r\n:]/g, ' ').trim();
              const safeDesc = String(hydratedDesc || `Declarative skill reference for ${safeName}`).replace(/[\r\n]+/g, ' ').trim();
              const srcLine = hydratedSource ? `\n\nSource: ${hydratedSource}` : '';
              payload.skillMd = `---\nname: ${safeName}\ndescription: ${safeDesc}\n---\n# ${safeName}\n\n${safeDesc}${srcLine}\n`;
            }
          }
          const cap = await marketplaceManager.installCapability(payload);
          return respond(res, 200, cap);
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Install failed', code: err?.code });
        }
      }

      if (req.method === 'POST' && pathname === '/api/marketplace/toggle') {
        const body = await readJsonBody(req);
        try {
          return respond(res, 200, marketplaceManager.setEnabled(body.id, body.enabled));
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Toggle failed' });
        }
      }

      if (req.method === 'POST' && pathname === '/api/marketplace/config') {
        const body = await readJsonBody(req);
        try {
          const cap = await marketplaceManager.updateConfig(body.id, body.transportConfig, body.approved);
          return respond(res, 200, cap);
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Config update failed', code: err?.code });
        }
      }

      if (req.method === 'POST' && pathname === '/api/marketplace/permissions') {
        const body = await readJsonBody(req);
        try {
          const cap = marketplaceManager.updatePermissions(body.id, body.permissions, body.approved);
          return respond(res, 200, cap);
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Permission update failed', code: err?.code });
        }
      }

      if (req.method === 'POST' && pathname === '/api/marketplace/test') {
        const body = await readJsonBody(req);
        try {
          return respond(res, 200, await marketplaceManager.testConnection(body.id));
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Connection test failed' });
        }
      }

      if (req.method === 'POST' && pathname === '/api/marketplace/check-update') {
        const body = await readJsonBody(req);
        try {
          return respond(res, 200, await marketplaceManager.checkUpdates(body.id, connectorRegistry));
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Update check failed' });
        }
      }

      if (req.method === 'POST' && pathname === '/api/marketplace/apply-update') {
        const body = await readJsonBody(req);
        try {
          return respond(res, 200, await marketplaceManager.applyUpdate(body.id, body.candidate, body.approved));
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Update apply failed', code: err?.code });
        }
      }

      if (req.method === 'DELETE' && pathname === '/api/marketplace/uninstall') {
        const id = (reqUrl.searchParams.get('id') || '').trim();
        if (!id) return respond(res, 400, { error: 'id is required' });
        const result = marketplaceManager.uninstall(id);
        return respond(res, result.uninstalled ? 200 : 404, result);
      }

      // --- Orchestrator Marketplace Integration ---
      if (req.method === 'POST' && pathname === '/api/marketplace/gaps') {
        const body = await readJsonBody(req);
        if (!body?.objective) return respond(res, 400, { error: 'objective is required' });
        const session = await marketplaceOrchestrator.discoverAndRankForGaps({
          objective: body.objective,
          agentRole: body.agentRole || 'execution',
          connectorRegistry,
          manager: marketplaceManager,
          secretsVault,
        });
        return respond(res, 200, session);
      }

      if (req.method === 'POST' && pathname === '/api/marketplace/approve-activate') {
        const body = await readJsonBody(req);
        try {
          const result = await marketplaceOrchestrator.approveAndActivate({
            ...body,
            manager: marketplaceManager,
            secretsVault,
          });
          return respond(res, 200, result);
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Activation failed', code: err?.code });
        }
      }

      if (req.method === 'POST' && pathname === '/api/marketplace/dismiss-gap') {
        const body = await readJsonBody(req);
        return respond(res, 200, marketplaceOrchestrator.dismissGap(body));
      }

      if (req.method === 'POST' && pathname === '/api/marketplace/execute') {
        const body = await readJsonBody(req);
        try {
          const result = await marketplaceOrchestrator.executeWithCapability({
            ...body,
            manager: marketplaceManager,
            secretsVault,
          });
          return respond(res, 200, result);
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Capability execution failed' });
        }
      }

      // --- Chat & Existing Endpoints ---
      if (req.method === 'POST' && pathname === '/api/chat') {
        const body = await readJsonBody(req);
        const parsed = ChatRequestSchema.safeParse(body);
        if (!parsed.success) {
          return respond(res, 400, {
            error: parsed.error.issues.map((i) => i.message).join('; '),
          });
        }

        const { modelId, messages, activeSkills } = parsed.data;
        const systemPrompt = buildSystemPrompt(pluginStore, activeSkills);
        const chatRes = await modelManager.chatWithModel({
          modelId,
          messages,
          systemPrompt,
          skills: activeSkills,
        });

        if (chatRes?.delegateToOrchestrator) {
          const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
          const badge = secretsVault.getVaultBadgeSummary();
          const hasLlmKey = badge.configuredLlmCount > 0;
          const intentResult = classifyIntent(lastUser, { hasLlmKey });

          // Stage 1/2 Intent Gate: skip gap analysis, orchestrator subtasks, GitHub, and MCP Registry completely
          if (
            intentResult.intent === INTENT_TYPES.CONVERSATIONAL ||
            intentResult.intent === INTENT_TYPES.GENERAL_QA
          ) {
            // For general_qa when a default LLM key is configured, answer directly with that model (0 registry calls)
            if (intentResult.intent === INTENT_TYPES.GENERAL_QA && hasLlmKey && badge.defaultProvider) {
              const providerToModel = {
                google_gemini: 'gemini:gemini-3.5-flash-lite',
                openai: 'openai:gpt-4o',
                anthropic: 'anthropic:claude-sonnet-4-20250514',
                openrouter: 'openrouter:auto',
              };
              const targetModelId = providerToModel[badge.defaultProvider];
              if (targetModelId) {
                const direct = await modelManager.chatWithModel({
                  modelId: targetModelId,
                  messages,
                  systemPrompt,
                  skills: activeSkills,
                });
                if (direct?.ok) {
                  return respond(res, 200, {
                    ok: true,
                    mode: 'chat_direct',
                    intent: intentResult.intent,
                    intentReason: intentResult.reason,
                    modelId: direct.modelId || targetModelId,
                    reply: direct.reply,
                    latencyMs: direct.latencyMs,
                    needsLlmKey: false,
                    marketplaceSession: null,
                    orchestratorResult: null,
                  });
                }
              }
            }

            const reply =
              intentResult.intent === INTENT_TYPES.CONVERSATIONAL
                ? 'Hi! Ask a question or describe a task when you want me to run tools or check capabilities.'
                : hasLlmKey
                  ? 'Select a configured model in the dropdown to answer general questions directly.'
                  : 'Add an LLM key in API & LLM Keys to answer general questions directly, or describe a concrete tool task.';

            return respond(res, 200, {
              ok: true,
              mode: 'chat_direct',
              intent: intentResult.intent,
              intentReason: intentResult.reason,
              modelId,
              reply,
              needsLlmKey: !hasLlmKey,
              marketplaceSession: null,
              orchestratorResult: null,
            });
          }

          if (intentResult.intent === INTENT_TYPES.EXPLICIT_MARKETPLACE_SEARCH) {
            const marketplaceSession = await marketplaceOrchestrator.discoverAndRankForGaps({
              objective: lastUser,
              connectorRegistry,
              manager: marketplaceManager,
              secretsVault,
              limitPerGap: 3,
              intentResult,
            });
            const missingCount = marketplaceSession?.gaps?.missing?.length || 0;
            const coveredCount = marketplaceSession?.gaps?.covered?.length || 0;
            const reply =
              missingCount > 0
                ? `Found ${missingCount} missing capability domain${missingCount === 1 ? '' : 's'} with ranked recommendations below.`
                : coveredCount > 0
                  ? 'Matching capabilities are already installed and operational.'
                  : 'No matching missing capabilities detected.';
            return respond(res, 200, {
              ok: true,
              mode: 'marketplace_discovery',
              intent: intentResult.intent,
              intentReason: intentResult.reason,
              modelId,
              reply,
              marketplaceSession,
              orchestratorResult: null,
            });
          }

          // actionable_task -> Inventory check first, gap discovery only when missing & valid query
          let marketplaceSession = null;
          try {
            marketplaceSession = await marketplaceOrchestrator.discoverAndRankForGaps({
              objective: lastUser,
              connectorRegistry,
              manager: marketplaceManager,
              secretsVault,
              limitPerGap: 3,
              intentResult,
            });
          } catch {
            marketplaceSession = null;
          }

          const orchestratorResult = await orchestrator.run({ objective: lastUser }, { intentResult });
          return respond(res, 200, {
            ok: true,
            mode: 'orchestrator',
            intent: intentResult.intent,
            intentReason: intentResult.reason,
            modelId,
            marketplaceSession: marketplaceSession?.skipped ? null : marketplaceSession,
            orchestratorResult: {
              runId: orchestratorResult.runId,
              taskId: orchestratorResult.taskId,
              intent: orchestratorResult.intent || intentResult.intent,
              plan: orchestratorResult.plan,
              researchReport: orchestratorResult.researchReport,
              shortlist: orchestratorResult.shortlist,
              auditReport: orchestratorResult.auditReport,
              persistedNotes: {
                taskNote: orchestratorResult.persistedNotes?.taskNote
                  ? {
                      path: orchestratorResult.persistedNotes.taskNote.path,
                      status: orchestratorResult.persistedNotes.taskNote.frontmatter?.status,
                    }
                  : null,
              },
            },
          });
        }

        return respond(res, chatRes.ok ? 200 : 400, {
          mode: 'model',
          ...chatRes,
        });
      }

      if (req.method === 'POST' && pathname === '/api/run') {
        const body = await readJsonBody(req);
        const parsed = RunRequestSchema.safeParse(body);
        if (!parsed.success) {
          return respond(res, 400, {
            error: parsed.error.issues.map((i) => i.message).join('; '),
          });
        }
        const result = await orchestrator.run(
          {
            objective: parsed.data.objective,
            ponytailMode: parsed.data.ponytailMode,
          },
          {
            discoverQuery: parsed.data.discoverQuery,
          }
        );
        return respond(res, 200, {
          runId: result.runId,
          taskId: result.taskId,
          plan: result.plan,
          researchReport: result.researchReport,
          shortlist: result.shortlist,
          auditReport: result.auditReport,
          persistedNotes: {
            taskNote: result.persistedNotes?.taskNote
              ? { path: result.persistedNotes.taskNote.path, status: result.persistedNotes.taskNote.frontmatter?.status }
              : null,
            lessonNote: result.persistedNotes?.lessonNote
              ? { path: result.persistedNotes.lessonNote.path, status: result.persistedNotes.lessonNote.frontmatter?.status }
              : null,
          },
        });
      }

      if (req.method === 'GET' && pathname === '/api/models') {
        const probeLocal = reqUrl.searchParams.get('probe') === '1';
        return respond(res, 200, await modelManager.listModels({ probeLocal }));
      }

      if (req.method === 'POST' && pathname === '/api/models/custom') {
        const body = await readJsonBody(req);
        try {
          const model = modelManager.addCustomModel(body);
          return respond(res, 201, { ok: true, model });
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Invalid custom model specification' });
        }
      }

      if (req.method === 'DELETE' && pathname === '/api/models/custom') {
        const id = (reqUrl.searchParams.get('id') || '').trim();
        if (!id) return respond(res, 400, { error: 'Query parameter "id" is required' });
        const result = modelManager.removeCustomModel(id);
        return respond(res, result.removed ? 200 : 404, result);
      }

      if (req.method === 'GET' && pathname === '/api/usage') {
        return respond(res, 200, modelManager.getUsageSummary());
      }

      if (req.method === 'POST' && pathname === '/api/usage/limits') {
        const body = await readJsonBody(req);
        const parsed = UsageLimitsSchema.safeParse(body);
        if (!parsed.success) {
          return respond(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') });
        }
        return respond(res, 200, { ok: true, limits: modelManager.updateUsageLimits(parsed.data) });
      }

      if (req.method === 'GET' && pathname === '/api/plugins') {
        return respond(res, 200, pluginStore.listPluginsAndSkills());
      }

      if (req.method === 'GET' && pathname === '/api/plugins/browse') {
        const source = (reqUrl.searchParams.get('source') || 'catalog').trim();
        const query = (reqUrl.searchParams.get('q') || '').trim();
        return respond(res, 200, await pluginStore.browseSources({ source, query }));
      }

      if (req.method === 'POST' && pathname === '/api/plugins/install') {
        const body = await readJsonBody(req);
        const parsed = InstallPluginSchema.safeParse(body);
        if (!parsed.success) {
          return respond(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') });
        }
        const result = pluginStore.installSkill(parsed.data);
        return respond(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && pathname === '/api/plugins/toggle') {
        const body = await readJsonBody(req);
        const parsed = TogglePluginSchema.safeParse(body);
        if (!parsed.success) {
          return respond(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') });
        }
        try {
          const result = pluginStore.toggleSkill(parsed.data.id, parsed.data.enabled);
          return respond(res, result.ok ? 200 : 404, result);
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Cannot toggle skill' });
        }
      }

      if (req.method === 'DELETE' && pathname === '/api/plugins') {
        const id = (reqUrl.searchParams.get('id') || '').trim();
        if (!id) return respond(res, 400, { error: 'Query parameter "id" is required' });
        try {
          const result = pluginStore.uninstallSkill(id);
          return respond(res, result.ok ? 200 : 404, result);
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Cannot uninstall skill' });
        }
      }

      if (req.method === 'GET' && pathname === '/api/discover') {
        const q = (reqUrl.searchParams.get('q') || '').trim();
        if (!q) return respond(res, 400, { error: 'Query parameter "q" is required' });
        return respond(res, 200, await orchestrator.discover(q, q, { limit: 5 }));
      }

      if (req.method === 'GET' && pathname === '/api/vault') {
        return respond(res, 200, {
          vaultPath: orchestrator.memory.vaultPath,
          files: listVaultFiles(orchestrator.memory.vaultPath),
        });
      }

      if (req.method === 'GET' && pathname === '/api/vault/note') {
        const relPath = reqUrl.searchParams.get('relPath') || '';
        const { relPath: safeRel, fullPath } = resolveVaultFileSafe(
          orchestrator.memory.vaultPath,
          relPath
        );
        if (!fs.existsSync(fullPath)) {
          return respond(res, 404, { error: `Note not found: ${safeRel}` });
        }
        if (safeRel.endsWith('.base')) {
          return respond(res, 200, { path: safeRel, raw: fs.readFileSync(fullPath, 'utf8') });
        }
        const note = await orchestrator.memory.readNote(safeRel);
        if (!note) return respond(res, 404, { error: `Note not found: ${safeRel}` });
        return respond(res, 200, note);
      }

      if (req.method === 'GET' && pathname === '/api/audit') {
        const events = readAuditLog(orchestrator.auditLogPath);
        return respond(res, 200, { events: events.slice(-100) });
      }

      if (req.method === 'GET' && pathname === '/api/candidates') {
        return respond(res, 200, { candidates: listCandidates(candidatesRoot) });
      }

      return respond(res, 404, { error: `Not found: ${req.method} ${pathname}` });
    } catch (err) {
      const code = err?.statusCode || 500;
      return respond(res, code, { error: err?.message || 'Internal server error' });
    }
  });

  return {
    server,
    orchestrator,
    modelManager,
    pluginStore,
    secretsVault,
    connectorRegistry,
    marketplaceManager,
    marketplaceOrchestrator,
    host,
    port,
    start() {
      return new Promise((resolve) => {
        server.listen(port, host, () => {
          const addr = server.address();
          resolve({ host, port: typeof addr === 'object' && addr ? addr.port : port });
        });
      });
    },
    stop() {
      return new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  const ui = createUiServer();
  const { host, port } = await ui.start();
  process.stdout.write(`EvoHarness UI listening at http://${host}:${port}\n`);
}
