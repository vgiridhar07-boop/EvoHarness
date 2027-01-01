import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import { HarnessOrchestrator } from './orchestrator.js';
import { ModelManager, UsageLimitsSchema } from './model-manager.js';
import { PluginStore } from './plugin-store.js';
import { API_KEY_PRESETS, LLM_PROVIDERS, createSecretsVault } from './secrets-vault.js';
import {
  CustomRegistryConnector,
  createDefaultConnectorRegistry,
} from './registry-connectors.js';
import { scanCapabilitySecurity } from './marketplace-scanner.js';
import { createMarketplaceManager } from './marketplace-manager.js';
import { createMarketplaceOrchestrator } from './marketplace-orchestrator.js';
import { classifyIntent, INTENT_TYPES } from './intent-gate.js';
import {
  buildSkillResolutionPromptBlock,
  evaluateSkillResolutionGate,
  RESOLUTION_TYPES,
} from './skill-resolution-gate.js';
import { readAuditLog, redactSecrets, redactSensitiveData, ROLE_TOOL_ALLOWLISTS } from './security.js';
import { renderHtmlApp } from './ui-client.js';
import {
  autoBindGoogleCapabilities,
  buildGoogleAuthStart,
  computeRedirectUri,
  disconnectGoogleOAuth,
  exchangeGoogleOAuthCallback,
  getGoogleOAuthStatus,
  saveGoogleOAuthConfig,
} from './google-oauth.js';
import {
  handleApprovalResponse,
  handleHarnessStream,
  handleMemoryFlush,
  handleMemoryRecall,
  handleVoiceChatStream,
  handleVoiceConfig,
  handleVoiceConfigUpdate,
  handleVoiceSttTranscribe,
} from './voice-bridge.js';
import { handleWorkspaceRoutes } from './workspace/routes.js';

const UI_SERVER_SRC_DIR = path.dirname(fileURLToPath(import.meta.url));
const VOICE_STATIC_ASSETS = Object.freeze({
  '/ui-voice.js': { file: 'ui-voice.js', contentType: 'text/javascript; charset=utf-8' },
  '/voice-worklet.js': { file: 'voice-worklet.js', contentType: 'text/javascript; charset=utf-8' },
  '/voice-styles.css': { file: 'voice-styles.css', contentType: 'text/css; charset=utf-8' },
  '/ui-workspace.js': { file: 'ui-workspace.js', contentType: 'text/javascript; charset=utf-8' },
  '/workspace-styles.css': { file: 'workspace-styles.css', contentType: 'text/css; charset=utf-8' },
});

function injectVoiceAssets(html) {
  let out = html;
  if (!out.includes('href="/voice-styles.css"')) {
    out = out.replace('</head>', '  <link rel="stylesheet" href="/voice-styles.css">\n</head>');
  }
  if (!out.includes('href="/workspace-styles.css"')) {
    out = out.replace('</head>', '  <link rel="stylesheet" href="/workspace-styles.css">\n</head>');
  }
  if (!out.includes('src="/ui-voice.js"')) {
    out = out.replace('</body>', '  <script type="module" src="/ui-voice.js"></script>\n</body>');
  }
  if (!out.includes('src="/ui-workspace.js"')) {
    out = out.replace('</body>', '  <script type="module" src="/ui-workspace.js"></script>\n</body>');
  }
  return out;
}

function getAllowedVoiceOrigins(serverPort) {
  const origins = new Set([
    'http://localhost:8001',
    'http://127.0.0.1:8001',
    `http://localhost:${serverPort}`,
    `http://127.0.0.1:${serverPort}`,
  ]);
  if (process.env.VOICE_GATEWAY_URL) {
    try {
      origins.add(new URL(process.env.VOICE_GATEWAY_URL).origin);
    } catch {
      // ignore invalid URL
    }
  }
  return origins;
}

function applyVoiceCors(req, res, serverPort) {
  const origin = req.headers?.origin;
  if (!origin) return;
  if (getAllowedVoiceOrigins(serverPort).has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
}

const RunRequestSchema = z.object({
  objective: z.string().trim().min(1, 'objective is required'),
  ponytailMode: z.enum(['lite', 'full', 'ultra', 'off']).optional(),
  discoverQuery: z.string().trim().optional(),
});

const ChatRequestSchema = z.object({
  modelId: z.string().trim().min(1).default('harness-local'),
  profileId: z.string().trim().nullable().optional(),
  role: z.string().trim().nullable().optional(),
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
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      const trimmed = req.body.trim();
      if (!trimmed) return {};
      try {
        return JSON.parse(trimmed);
      } catch {
        const err = new Error('Invalid JSON body');
        err.statusCode = 400;
        throw err;
      }
    }
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      return req.body;
    }
  }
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

function buildSystemPrompt(pluginStore, activeSkillIds, localInventory = []) {
  const { inbuilt, installed } = pluginStore.listPluginsAndSkills();
  const enabledInstalled = installed.filter((s) => s.enabled);
  const explicitSet = new Set(Array.isArray(activeSkillIds) ? activeSkillIds : []);
  const allActive = [...inbuilt, ...enabledInstalled].filter(
    (s) => explicitSet.size === 0 ? s.inbuilt : (explicitSet.has(s.id) || s.id === 'harness-core-instructions')
  );
  const skillsText = allActive
    .map((s) => {
      let body = s.instructions || s.description || '';
      if (explicitSet.has(s.id) && !s.instructions && typeof pluginStore.getSkillDetail === 'function') {
        const detail = pluginStore.getSkillDetail(s.id);
        if (detail?.instructions) body = detail.instructions.slice(0, 6000);
      }
      return `[Skill: ${s.name}${s.inbuilt ? ' (INBUILT)' : ''}]\n${body}`;
    })
    .join('\n\n');
  const policyBlock = buildSkillResolutionPromptBlock(localInventory);
  return `${policyBlock}\n\n${skillsText}`;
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
      workspaceStateDir: options.workspaceStateDir,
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

  const persistenceStore = options.persistenceStore || null;
  const getPersistenceStatus = () => {
    if (persistenceStore && typeof persistenceStore.getStatus === 'function') {
      return persistenceStore.getStatus();
    }
    const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
    return {
      mode: isServerless ? 'ephemeral' : 'local',
      configured: false,
      durable: !isServerless,
      hasUrl: Boolean(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL),
      hasServiceRoleKey: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY),
      lastSyncedAt: null,
      lastError: null,
    };
  };

  const respond = (res, code, data) => sendJson(res, code, data, secretsVault);
  let activeRuns = 0;

  const buildDashboardPayload = async () => {
    const status = orchestrator.getStatus();
    const events = readAuditLog(orchestrator.auditLogPath);
    const usage = modelManager.getUsageSummary();
    const modelsData = await modelManager.listModels({ probeLocal: false });
    const vaultFiles = listVaultFiles(orchestrator.memory.vaultPath);
    const installedCaps = marketplaceManager.listInstalled();
    const secretBadge = secretsVault.getVaultBadgeSummary();
    const apiKeys = secretsVault.listApiKeys();
    const envReadiness = getEnvReadiness();
    const localInventory =
      typeof orchestrator.registry?.getUnifiedLocalInventory === 'function'
        ? orchestrator.registry.getUnifiedLocalInventory({
            marketplaceManager,
            pluginStore,
            secretsVault,
          })
        : [];

    // 1. Live Task KPIs from audit log orchestrator_run_complete events + activeRuns
    const runEvents = events.filter((e) => e.eventType === 'orchestrator_run_complete');
    const completedTasks = runEvents.filter((e) => e.auditPassed !== false).length;
    const failedTasks = runEvents.filter((e) => e.auditPassed === false).length;
    const runningTasks = activeRuns;
    const latestGate = [...events].reverse().find((e) => e.eventType === 'skill_gate:evaluated') || null;
    const pendingApprovals = events.filter(
      (e) => e.eventType === 'approval_gate_decision' && e.approved === false
    ).length;
    const pendingTasks =
      latestGate?.resolution === 'CONFIG_REQUIRED' ? 1 : 0;
    const totalTasks = completedTasks + failedTasks + runningTasks + pendingTasks;

    // Real daily task completion series from audit timestamps (only if >= 2 dates exist)
    const taskDateMap = new Map();
    for (const ev of runEvents) {
      if (typeof ev.timestamp !== 'string' || ev.timestamp.length < 10) continue;
      const d = ev.timestamp.slice(0, 10);
      if (!taskDateMap.has(d)) {
        taskDateMap.set(d, { date: d, total: 0, completed: 0, failed: 0 });
      }
      const b = taskDateMap.get(d);
      b.total += 1;
      if (ev.auditPassed === false) b.failed += 1;
      else b.completed += 1;
    }
    const taskSeries = Array.from(taskDateMap.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-14);

    // 2. Live Agent Management Registry
    const configuredSubagents = orchestrator.manifest?.components?.subagents?.entries || [];
    const agentNames = Array.from(
      new Set(['orchestrator', ...configuredSubagents.map((s) => (typeof s === 'string' ? s : s.name)).filter(Boolean)])
    );
    const lastRunEvent = runEvents[runEvents.length - 1] || null;
    const agents = agentNames.map((name) => {
      const allowlist = ROLE_TOOL_ALLOWLISTS[name] || ROLE_TOOL_ALLOWLISTS.coordinator || [];
      let agentStatus = 'idle';
      if (activeRuns > 0 && name === 'orchestrator') agentStatus = 'active';
      else if (lastRunEvent && name === 'auditor' && lastRunEvent.auditPassed === false) agentStatus = 'failed';
      else if (lastRunEvent && (name === 'orchestrator' || name === 'planner' || name === 'auditor')) {
        const ageMs = Date.now() - Date.parse(lastRunEvent.timestamp || '');
        if (Number.isFinite(ageMs) && ageMs < 5 * 60 * 1000) agentStatus = 'active';
      }
      return {
        id: name,
        name: name.charAt(0).toUpperCase() + name.slice(1),
        role: name,
        status: agentStatus,
        allowedTools: allowlist,
      };
    });
    const agentSummary = {
      total: agents.length,
      active: agents.filter((a) => a.status === 'active').length,
      idle: agents.filter((a) => a.status === 'idle').length,
      failed: agents.filter((a) => a.status === 'failed').length,
      orchestratorStatus: activeRuns > 0 ? 'running' : 'ready',
      avgResponseMs: usage.avgLatencyMs,
      agents,
    };

    // 3. Live System Health probes (real ratios, zero fake percentages)
    const manifestComps = Object.values(orchestrator.manifest?.components || {});
    const enabledServices = manifestComps.filter((c) => c.enabled).length;
    const vaultExists = fs.existsSync(orchestrator.memory.vaultPath);
    const modelsList = modelsData.models || [];
    const readyModels = modelsList.filter((m) => m.ready).length;
    const mcpCaps = installedCaps.filter((c) => c.capabilityType === 'mcp_server');
    const operationalMcp = mcpCaps.filter((c) => c.enabled && c.status === 'operational').length;
    const readyLocalTools = localInventory.filter((i) => i.source === 'inbuilt' && i.status === 'ready').length;

    const health = {
      overall: vaultExists && enabledServices === manifestComps.length ? 'healthy' : 'degraded',
      services: { ok: enabledServices, total: manifestComps.length, status: enabledServices === manifestComps.length ? 'healthy' : 'degraded' },
      vault: { ok: vaultExists ? 1 : 0, total: 1, notesCount: vaultFiles.length, status: vaultExists ? 'healthy' : 'error' },
      models: { ok: readyModels, total: modelsList.length, status: readyModels > 0 ? 'healthy' : 'degraded' },
      tools: {
        ok: mcpCaps.length > 0 ? operationalMcp : readyLocalTools,
        total: mcpCaps.length > 0 ? mcpCaps.length : localInventory.filter((i) => i.source === 'inbuilt').length,
        mcpActive: operationalMcp,
        mcpTotal: mcpCaps.length,
        status: mcpCaps.some((c) => c.status === 'error') ? 'degraded' : 'healthy',
      },
    };

    // 4. Capability Intelligence (latest skill_gate:evaluated + approvals)
    const latestRun = lastRunEvent;
    const capabilityIntel = {
      status: latestGate ? latestGate.resolution : 'idle',
      feasibility: latestGate
        ? latestGate.canCompleteWithLocalSkills
          ? 'capable'
          : latestGate.resolution === 'CONFIG_REQUIRED'
            ? 'config_required'
            : 'gap_detected'
        : 'idle',
      reasoning: latestGate?.reasoning || latestGate?.reason || '',
      matchedLocalSkills: latestGate?.matchedLocalSkills || [],
      missingCapabilities: latestGate?.missingCapabilities || [],
      missingConfigSkills: latestGate?.missingConfigSkills || [],
      missingCount: Array.isArray(latestGate?.missingCapabilities) ? latestGate.missingCapabilities.length : 0,
      pendingApprovalsCount: pendingApprovals,
      pipeline: {
        analyze: latestGate ? 'completed' : 'idle',
        discover: !latestGate
          ? 'idle'
          : latestGate.shouldSearchExternalSkills
            ? 'completed'
            : 'skipped',
        verify: !latestRun
          ? 'idle'
          : latestRun.auditPassed === false
            ? 'failed'
            : 'completed',
      },
    };

    // 5. Recent Activity (last 10 real audit events)
    const recentActivity = events.slice(-10).reverse().map((ev) => ({
      eventType: ev.eventType || 'event',
      timestamp: ev.timestamp || null,
      taskId: ev.taskId || ev.runId || null,
      capabilityId: ev.capabilityId || null,
      resolution: ev.resolution || null,
      targetView:
        ev.eventType === 'orchestrator_run_complete' || ev.eventType?.startsWith('agent_')
          ? 'agents'
          : ev.eventType?.startsWith('skill_gate')
            ? 'skills'
            : ev.eventType?.startsWith('marketplace')
              ? 'installed'
              : ev.eventType === 'research_report'
                ? 'vault'
                : 'audit',
      details: redactSensitiveData(ev),
      summary:
        ev.eventType === 'orchestrator_run_complete'
          ? `Task ${ev.taskId || ev.runId} ${ev.auditPassed === false ? 'failed audit' : 'completed'}`
          : ev.eventType === 'skill_gate:external_search_skipped'
            ? `Skill gate skipped external search (${ev.resolution})`
            : ev.eventType === 'skill_gate:gap_search_triggered'
              ? `Gap search triggered (${(ev.missingCapabilities || []).map((m) => m.requiredCapability).join(', ') || ev.resolution})`
              : ev.eventType === 'skill_gate:evaluated'
                ? `Skill gate evaluated: ${ev.resolution}`
                : ev.eventType === 'marketplace_installed'
                  ? `Installed ${ev.capabilityId || 'capability'}`
                  : ev.eventType === 'marketplace_gap_discovery'
                    ? `Discovered ${ev.missingCount || 0} missing gap(s)`
                    : ev.eventType === 'approval_gate_decision'
                      ? `Approval ${ev.approved ? 'granted' : 'denied'}: ${ev.target || ev.action || ''}`
                      : ev.eventType === 'research_report'
                        ? `Research completed (${ev.findingCount || 0} findings)`
                        : ev.eventType,
      status:
        ev.auditPassed === false || ev.eventType === 'tool_access_denied'
          ? 'error'
          : ev.approved === false || ev.resolution === 'CONFIG_REQUIRED'
            ? 'warning'
            : 'ok',
    }));

    // 6. Connected Resources (live vault + env + runtime state)
    const hasKeyInVaultOrEnv = (keyName) => {
      if (apiKeys.some((k) => k.keyName === keyName)) return true;
      return Boolean(envReadiness[keyName]);
    };
    const hasGithub = hasKeyInVaultOrEnv('GITHUB_TOKEN');
    const hasFirecrawl = hasKeyInVaultOrEnv('FIRECRAWL_API_KEY');
    const hasBrowserCdp = Boolean(envReadiness.CHROME_CDP_URL);
    const browserInfo =
      typeof orchestrator.browserAgent?.getModeInfo === 'function'
        ? orchestrator.browserAgent.getModeInfo()
        : {
            isServerless: Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME),
            activeMode: hasBrowserCdp ? 'cdp' : 'http',
            cdpConfigured: hasBrowserCdp,
            firecrawlConfigured: hasFirecrawl,
            httpFallbackEnabled: true,
            ready: true,
          };
    const browserDetail = browserInfo.remoteCdpConfigured
      ? 'Remote CDP configured'
      : browserInfo.cdpConfigured && !browserInfo.isServerless
        ? 'CDP configured'
        : browserInfo.firecrawlConfigured
          ? 'Firecrawl + Web Reader ready'
          : browserInfo.isServerless
            ? 'Serverless Web Reader ready'
            : browserInfo.httpFallbackEnabled
              ? 'Playwright + Web Reader ready'
              : 'Local adapter ready';

    const resources = [
      {
        id: 'github',
        name: 'GitHub',
        status: hasGithub ? 'connected' : 'not_configured',
        detail: hasGithub ? 'Token set' : 'Not Configured',
        configKey: 'GITHUB_TOKEN',
      },
      {
        id: 'firecrawl',
        name: 'Firecrawl',
        status: hasFirecrawl ? 'connected' : 'not_configured',
        detail: hasFirecrawl ? 'API key set' : 'Not Configured',
        configKey: 'FIRECRAWL_API_KEY',
      },
      {
        id: 'mcp',
        name: 'MCP Servers',
        status: mcpCaps.some((c) => c.status === 'error')
          ? 'error'
          : operationalMcp > 0
            ? 'connected'
            : 'not_configured',
        detail: mcpCaps.length > 0 ? `${operationalMcp} / ${mcpCaps.length} active` : '0 installed',
        mcpTotal: mcpCaps.length,
        mcpActive: operationalMcp,
        primaryMcpId: mcpCaps[0]?.id || null,
      },
      {
        id: 'browser',
        name: 'Browser / Playwright',
        status: browserInfo.ready ? (browserInfo.cdpConfigured ? 'connected' : 'ready') : 'error',
        detail: browserDetail,
        mode: browserInfo.activeMode,
        availableModes: browserInfo.availableModes || [],
        isServerless: browserInfo.isServerless,
      },
      {
        id: 'vault',
        name: 'Obsidian / Vault',
        status: vaultExists ? 'connected' : 'error',
        detail: vaultExists ? `${vaultFiles.length} notes` : 'Vault missing',
        notesCount: vaultFiles.length,
      },
    ];

    return {
      generatedAt: new Date().toISOString(),
      status,
      ponytailMode: status.ponytailMode,
      vaultKeysCount: secretBadge.totalConfigured || 0,
      tasks: {
        total: totalTasks,
        completed: completedTasks,
        failed: failedTasks,
        running: runningTasks,
        pending: pendingTasks,
        series: taskSeries,
      },
      usage,
      agents: agentSummary,
      health,
      capabilityIntel,
      recentActivity,
      notificationsCount: pendingTasks + (mcpCaps.filter((c) => c.status === 'needs_key' || c.status === 'error').length),
      persistence: getPersistenceStatus(),
      workspaces: orchestrator.workspaceManager ? orchestrator.workspaceManager.getTelemetry() : { mountedCount: 0, connectedCount: 0, pendingApprovals: 0, activeLocks: 0, appliedChanges: 0, mounts: [] },
      resources,
    };
  };

  const requestHandler = async (req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://${host}:${port}`);
      const pathname = reqUrl.pathname;
      const addr = server.address();
      const activePort = typeof addr === 'object' && addr ? addr.port : port;

      applyVoiceCors(req, res, activePort);
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      if (req.method === 'GET' && pathname === '/') {
        return sendHtml(res, injectVoiceAssets(renderHtmlApp()));
      }

      if (req.method === 'GET' && pathname === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }

      if (req.method === 'GET' && Object.prototype.hasOwnProperty.call(VOICE_STATIC_ASSETS, pathname)) {
        const asset = VOICE_STATIC_ASSETS[pathname];
        const filePath = path.join(UI_SERVER_SRC_DIR, asset.file);
        if (!fs.existsSync(filePath)) {
          return respond(res, 404, { error: `Static asset not ready: ${asset.file}` });
        }
        const content = fs.readFileSync(filePath);
        res.writeHead(200, {
          'Content-Type': asset.contentType,
          'Cache-Control': 'no-store',
        });
        res.end(content);
        return;
      }

      // --- Real-Time Voice Bridge & Memory Endpoints ---
      const voiceDeps = {
        orchestrator,
        modelManager,
        pluginStore,
        secretsVault,
        marketplaceManager,
        connectorRegistry,
        getDashboardPayload: buildDashboardPayload,
        auditLogPath: orchestrator.auditLogPath,
        port: activePort,
        approvalTimeoutMs: options.approvalTimeoutMs,
        fetchImpl: options.voiceFetchImpl || globalThis.fetch,
      };
      if (req.method === 'POST' && pathname === '/api/harness/stream') {
        return await handleHarnessStream(req, res, voiceDeps);
      }
      if (req.method === 'POST' && pathname === '/api/harness/approval') {
        return await handleApprovalResponse(req, res, voiceDeps);
      }
      if (req.method === 'POST' && pathname === '/api/memory/recall') {
        return await handleMemoryRecall(req, res, voiceDeps);
      }
      if (req.method === 'POST' && pathname === '/api/memory/flush') {
        return await handleMemoryFlush(req, res, voiceDeps);
      }
      if (req.method === 'GET' && pathname === '/api/voice/config') {
        return await handleVoiceConfig(req, res, voiceDeps);
      }
      if (req.method === 'POST' && pathname === '/api/voice/config') {
        return await handleVoiceConfigUpdate(req, res, voiceDeps);
      }
      if (req.method === 'POST' && pathname === '/api/voice/stt-transcribe') {
        return await handleVoiceSttTranscribe(req, res, voiceDeps);
      }
      if (req.method === 'POST' && pathname === '/api/voice/chat-stream') {
        return await handleVoiceChatStream(req, res, voiceDeps);
      }

      // --- Mounted Workspaces Execution Engine ---
      if (pathname.startsWith('/api/workspaces')) {
        const handled = await handleWorkspaceRoutes(req, res, pathname, reqUrl, {
          workspaceManager: orchestrator.workspaceManager,
          readJsonBody,
          respond,
          secretsVault,
          modelManager,
          auditor: orchestrator.auditor,
          auditLogPath: orchestrator.auditLogPath,
        });
        if (handled) return;
      }

      if (req.method === 'GET' && pathname === '/api/dashboard') {
        return respond(res, 200, await buildDashboardPayload());
      }

      if (req.method === 'GET' && pathname === '/api/search') {
        const q = (reqUrl.searchParams.get('q') || '').trim().toLowerCase();
        if (!q) {
          return respond(res, 200, { query: q, agents: [], tasks: [], skills: [], capabilities: [] });
        }
        const configuredSubagents = orchestrator.manifest?.components?.subagents?.entries || [];
        const agentNames = Array.from(
          new Set(['orchestrator', ...configuredSubagents.map((s) => (typeof s === 'string' ? s : s.name)).filter(Boolean)])
        );
        const agents = agentNames
          .filter((n) => n.toLowerCase().includes(q))
          .map((n) => ({ id: n, name: n.charAt(0).toUpperCase() + n.slice(1), view: 'agents' }));

        const vaultFiles = listVaultFiles(orchestrator.memory.vaultPath);
        const tasks = vaultFiles
          .filter((f) => f.toLowerCase().includes(q))
          .slice(0, 8)
          .map((f) => ({ path: f, name: path.basename(f), view: 'vault' }));

        const { inbuilt, installed } = pluginStore.listPluginsAndSkills();
        const skills = [...inbuilt, ...installed]
          .filter((s) => `${s.name || ''} ${s.description || ''} ${s.source || ''}`.toLowerCase().includes(q))
          .slice(0, 8)
          .map((s) => ({ name: s.name, source: s.source, description: (s.description || '').slice(0, 80), view: 'skills' }));

        const capabilities = marketplaceManager
          .listInstalled()
          .filter((c) => `${c.id || ''} ${c.name || ''}`.toLowerCase().includes(q))
          .slice(0, 6)
          .map((c) => ({ id: c.id, name: c.name, status: c.status, view: 'installed' }));

        return respond(res, 200, { query: q, agents, tasks, skills, capabilities });
      }

      if (req.method === 'GET' && pathname === '/api/status') {
        const status = orchestrator.getStatus();
        const browserMode =
          typeof orchestrator.browserAgent?.getModeInfo === 'function'
            ? orchestrator.browserAgent.getModeInfo()
            : null;
        const repoCatalog =
          typeof pluginStore.listRepositories === 'function'
            ? pluginStore.listRepositories()
            : { totalRepositories: 0, totalAasSkills: 0, hasLocalReferences: false };
        return respond(res, 200, {
          status,
          manifest: orchestrator.manifest,
          envReadiness: getEnvReadiness(),
          isServerless: Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME),
          browser: browserMode,
          repositories: {
            totalRepositories: repoCatalog.totalRepositories,
            totalAasSkills: repoCatalog.totalAasSkills,
            hasLocalReferences: repoCatalog.hasLocalReferences,
          },
          registry: orchestrator.registry.list().map((e) => ({
            name: e.name,
            kind: e.kind,
            source: e.source,
            installed: e.installed,
            capabilities: e.capabilities,
          })),
        });
      }

      // --- Browser Tools (Playwright CDP / Managed / Firecrawl / Serverless Web Reader) ---
      if (req.method === 'GET' && pathname === '/api/browser/status') {
        const browserAgent = orchestrator.browserAgent;
        const info =
          typeof browserAgent?.getModeInfo === 'function'
            ? browserAgent.getModeInfo()
            : { ready: false, activeMode: 'unavailable', availableModes: [] };
        return respond(res, 200, {
          ok: Boolean(browserAgent),
          ...info,
          tabs: typeof browserAgent?.listTabs === 'function' ? browserAgent.listTabs() : [],
        });
      }

      if (req.method === 'POST' && pathname === '/api/browser/search') {
        const body = await readJsonBody(req);
        const query = String(body?.query || body?.q || '').trim();
        if (!query) {
          return respond(res, 400, { ok: false, error: 'query is required' });
        }
        const browserAgent = orchestrator.browserAgent;
        if (!browserAgent || typeof browserAgent.search !== 'function') {
          return respond(res, 503, { ok: false, error: 'BrowserAgent search is not configured' });
        }
        try {
          const fcKey =
            secretsVault.getScopedEnv('firecrawl', ['FIRECRAWL_API_KEY']).FIRECRAWL_API_KEY ||
            process.env.FIRECRAWL_API_KEY ||
            '';
          if (fcKey && !browserAgent.firecrawlApiKey) {
            browserAgent.firecrawlApiKey = fcKey;
          }
          const searchResult = await browserAgent.search(query, {
            limit: Math.max(1, Math.min(20, Number(body?.limit) || 8)),
          });
          return respond(res, 200, searchResult);
        } catch (err) {
          return respond(res, 502, {
            ok: false,
            code: err?.code || 'BROWSER_SEARCH_ERROR',
            error: err?.message || 'Browser search failed',
          });
        }
      }

      if (
        req.method === 'POST' &&
        (pathname === '/api/browser/open' || pathname === '/api/browser/snapshot' || pathname === '/api/browser/fetch')
      ) {
        const body = await readJsonBody(req);
        const targetUrl = String(body?.url || '').trim();
        if (!targetUrl) {
          return respond(res, 400, { ok: false, error: 'url is required' });
        }
        const browserAgent = orchestrator.browserAgent;
        if (!browserAgent) {
          return respond(res, 503, { ok: false, error: 'BrowserAgent is not configured' });
        }
        try {
          const fcKey =
            secretsVault.getScopedEnv('firecrawl', ['FIRECRAWL_API_KEY']).FIRECRAWL_API_KEY ||
            process.env.FIRECRAWL_API_KEY ||
            '';
          if (fcKey && !browserAgent.firecrawlApiKey) {
            browserAgent.firecrawlApiKey = fcKey;
          }
          const nav = await browserAgent.open(targetUrl, { tabId: body?.tabId || null });
          const snap = await browserAgent.snapshot(nav.tabId);
          return respond(res, 200, {
            ok: true,
            mode: snap.mode || browserAgent.mode || 'unknown',
            tabId: snap.tabId,
            url: snap.url,
            title: snap.title,
            markdown: snap.markdown,
            links: snap.links || [],
            security: snap.security,
            pausedForHuman: snap.pausedForHuman,
            pauseReason: snap.pauseReason || nav.reason || null,
          });
        } catch (err) {
          const code = err?.code === 'SSRF_BLOCKED' ? 400 : err?.code === 'CDP_UNAVAILABLE' ? 503 : 502;
          return respond(res, code, {
            ok: false,
            code: err?.code || 'BROWSER_ERROR',
            error: err?.message || 'Failed to open URL in browser tool',
          });
        }
      }

      // --- Repositories Catalog (All 16 reference repos + 4,039 indexed community skills) ---
      if (req.method === 'GET' && pathname === '/api/repositories') {
        const q = (reqUrl.searchParams.get('q') || '').trim();
        const data =
          typeof pluginStore.listRepositories === 'function'
            ? pluginStore.listRepositories(q)
            : { totalRepositories: 0, totalAasSkills: 0, hasLocalReferences: false, repositories: [] };
        return respond(res, 200, data);
      }

      // --- Official Google OAuth 2.0 + PKCE (MCP Servers & Skills Auto-Connect) ---
      if (req.method === 'GET' && pathname === '/api/auth/google/status') {
        const redirectUri = computeRedirectUri(req, host, activePort);
        return respond(res, 200, getGoogleOAuthStatus({ secretsVault, marketplaceManager, redirectUri }));
      }

      if (req.method === 'POST' && pathname === '/api/auth/google/config') {
        const body = await readJsonBody(req);
        try {
          const saved = saveGoogleOAuthConfig(secretsVault, {
            clientId: body?.clientId ?? body?.GOOGLE_CLIENT_ID,
            clientSecret: body?.clientSecret ?? body?.GOOGLE_CLIENT_SECRET,
            rawJson: body?.rawJson,
          });
          const redirectUri = computeRedirectUri(req, host, activePort);
          return respond(res, 200, {
            ok: true,
            ...saved,
            status: getGoogleOAuthStatus({ secretsVault, marketplaceManager, redirectUri }),
          });
        } catch (err) {
          return respond(res, 400, { ok: false, error: err?.message || 'Failed to save Google OAuth config' });
        }
      }

      if (req.method === 'GET' && pathname === '/api/auth/google/start') {
        const redirectUri = computeRedirectUri(req, host, activePort);
        const servicesParam = reqUrl.searchParams.get('services') || 'profile,drive,gmail,calendar,docs,sheets,youtube';
        const wantsJson =
          reqUrl.searchParams.get('mode') === 'json' ||
          String(req.headers?.accept || '').includes('application/json');
        try {
          const started = buildGoogleAuthStart({
            secretsVault,
            redirectUri,
            services: servicesParam.split(',').filter(Boolean),
          });
          if (wantsJson) {
            return respond(res, 200, { ok: true, ...started });
          }
          res.writeHead(302, { Location: started.authUrl, 'Cache-Control': 'no-store' });
          res.end();
          return;
        } catch (err) {
          if (wantsJson) {
            return respond(res, 400, {
              ok: false,
              code: err?.code || 'GOOGLE_OAUTH_NOT_CONFIGURED',
              error: err?.message || 'Google OAuth is not configured.',
              redirectUri,
              officialCredentialsUrl: 'https://console.cloud.google.com/apis/credentials',
            });
          }
          res.writeHead(302, {
            Location: `/?google_oauth=not_configured#settings`,
            'Cache-Control': 'no-store',
          });
          res.end();
          return;
        }
      }

      if (req.method === 'GET' && pathname === '/api/auth/google/callback') {
        const code = reqUrl.searchParams.get('code') || '';
        const state = reqUrl.searchParams.get('state') || '';
        const oauthErr = reqUrl.searchParams.get('error') || '';
        if (oauthErr) {
          res.writeHead(302, {
            Location: `/?google_oauth=error&reason=${encodeURIComponent(oauthErr)}#settings`,
            'Cache-Control': 'no-store',
          });
          res.end();
          return;
        }
        try {
          const result = await exchangeGoogleOAuthCallback({
            code,
            state,
            secretsVault,
            marketplaceManager,
            auditLogPath,
          });
          res.writeHead(302, {
            Location: `/?google_oauth=connected&bound=${result.autoBoundCapabilities.length}#settings`,
            'Cache-Control': 'no-store',
          });
          res.end();
          return;
        } catch (err) {
          const msg = String(err?.message || 'OAuth callback failed').slice(0, 140);
          res.writeHead(302, {
            Location: `/?google_oauth=error&reason=${encodeURIComponent(msg)}#settings`,
            'Cache-Control': 'no-store',
          });
          res.end();
          return;
        }
      }

      if (req.method === 'POST' && pathname === '/api/auth/google/connect-capabilities') {
        const result = await autoBindGoogleCapabilities({
          secretsVault,
          marketplaceManager,
          auditLogPath,
        });
        const redirectUri = computeRedirectUri(req, host, activePort);
        return respond(res, 200, {
          ok: true,
          ...result,
          status: getGoogleOAuthStatus({ secretsVault, marketplaceManager, redirectUri }),
        });
      }

      if (req.method === 'POST' && pathname === '/api/auth/google/disconnect') {
        await disconnectGoogleOAuth({ secretsVault, auditLogPath });
        const redirectUri = computeRedirectUri(req, host, activePort);
        return respond(res, 200, {
          ok: true,
          disconnected: true,
          status: getGoogleOAuthStatus({ secretsVault, marketplaceManager, redirectUri }),
        });
      }

      // --- Encrypted Secrets Vault ---
      if (req.method === 'GET' && pathname === '/api/secrets') {
        return respond(res, 200, {
          badge: secretsVault.getVaultBadgeSummary(),
          llmProviders: secretsVault.listLlmProviders(),
          apiKeys: secretsVault.listApiKeys(),
          presets: API_KEY_PRESETS,
          persistence: getPersistenceStatus(),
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
          totalAvailable: searchRes.totalAvailable ?? items.length,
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
          if (payload.approved === true && payload.connectorId && payload.externalId) {
            if (
              (payload.capabilityType === 'agent_skill' && !payload.skillMd) ||
              (payload.capabilityType === 'mcp_server' && !payload.transportConfig?.url && !payload.transportConfig?.command)
            ) {
              let hydratedSkillMd = null;
              let hydratedDesc = payload.description || '';
              let hydratedSource = payload.sourceUrl || '';
              try {
                const listing = await connectorRegistry.getListing(payload.connectorId, payload.externalId);
                if (listing) {
                  const detail = await connectorRegistry.fetchMetadata(payload.connectorId, listing);
                  if (typeof detail?.skillMd === 'string' && detail.skillMd.trim().startsWith('---')) {
                    hydratedSkillMd = detail.skillMd;
                  }
                  if (detail?.transportConfig && !payload.transportConfig) {
                    payload.transportConfig = detail.transportConfig;
                  }
                  if (Array.isArray(detail?.requiredSecrets) && !payload.requiredSecrets?.length) {
                    payload.requiredSecrets = detail.requiredSecrets;
                  }
                  hydratedDesc = hydratedDesc || detail?.description || listing.description || '';
                  hydratedSource = hydratedSource || detail?.sourceUrl || listing.sourceUrl || '';
                  payload.iconUrl = payload.iconUrl || detail?.iconUrl || listing.iconUrl || null;
                  payload.websiteUrl = payload.websiteUrl || detail?.websiteUrl || listing.websiteUrl || null;
                  payload.version = payload.version || detail?.version || listing.version || '1.0.0';
                }
              } catch {
                // Fall back to declarative wrapper metadata below.
              }
              if (payload.capabilityType === 'agent_skill' && !payload.skillMd) {
                if (hydratedSkillMd) {
                  payload.skillMd = hydratedSkillMd;
                } else {
                  const safeName = String(payload.name || payload.id || 'skill').replace(/[\r\n:]/g, ' ').trim();
                  const safeDesc = String(hydratedDesc || `Reusable skill reference for ${safeName}`).replace(/[\r\n]+/g, ' ').trim();
                  const srcLine = hydratedSource ? `\n\nSource: ${hydratedSource}` : '';
                  payload.skillMd = `---\nname: ${safeName}\ndescription: ${safeDesc}\n---\n# ${safeName}\n\n${safeDesc}${srcLine}\n`;
                }
              }
            }
          }
          let cap = await marketplaceManager.installCapability(payload);
          const autoBind = await autoBindGoogleCapabilities({
            secretsVault,
            marketplaceManager,
            auditLogPath,
          });
          if (autoBind.bound.includes(cap.id)) {
            cap = marketplaceManager.getInstalled(cap.id) || cap;
          }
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

        const { modelId, profileId, role, messages, activeSkills } = parsed.data;
        const localInventory =
          typeof orchestrator.registry?.getUnifiedLocalInventory === 'function'
            ? orchestrator.registry.getUnifiedLocalInventory({
                marketplaceManager,
                pluginStore,
                secretsVault,
              })
            : [];
        const systemPrompt = buildSystemPrompt(pluginStore, activeSkills, localInventory);
        const chatRes = profileId
          ? await modelManager.chatWithProfile({
              profileId,
              role,
              messages,
              systemPrompt,
              skills: activeSkills,
            })
          : await modelManager.chatWithModel({
              modelId,
              messages,
              systemPrompt,
              skills: activeSkills,
            });

        if (chatRes?.delegateToOrchestrator) {
          const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
          const badge = secretsVault.getVaultBadgeSummary();
          const envDefaultProvider = Object.entries(LLM_PROVIDERS).find(
            ([, preset]) => preset.apiKeyEnv && process.env[preset.apiKeyEnv]
          );
          const resolvedDefaultProvider = badge.defaultProvider || envDefaultProvider?.[0] || null;
          const hasLlmKey = badge.configuredLlmCount > 0 || Boolean(envDefaultProvider);
          const intentResult = classifyIntent(lastUser, { hasLlmKey });

          // Layer 2: Inbuilt-First Capability Resolution Gate (strictly before external discovery)
          const skillResolution = await evaluateSkillResolutionGate({
            objective: lastUser,
            inventory: localInventory,
            intentResult,
            hasLlmKey,
            auditLogPath,
            persistAudit:
              intentResult.intent !== INTENT_TYPES.CONVERSATIONAL &&
              intentResult.intent !== INTENT_TYPES.GENERAL_QA,
          });
          const skillGateEvents = skillResolution.traceEvents || [];

          // Stage 1/2 Intent Gate: skip gap analysis, orchestrator subtasks, GitHub, and MCP Registry completely
          if (
            skillResolution.resolution === RESOLUTION_TYPES.NATIVE_LLM_SUFFICIENT &&
            (intentResult.intent === INTENT_TYPES.CONVERSATIONAL ||
              intentResult.intent === INTENT_TYPES.GENERAL_QA)
          ) {
            // Answer live-data / browser-search queries directly via zero-key browser search even without an LLM key
            const chatLiveDataRe = /\b(?:live\s+(?:data|info|news|price|score|weather|rate)|latest\s+(?:\w+\s+){0,2}(?:news|headlines?|price|score|release|version)|breaking\s+news|current\s+(?:weather|temperature|price|rate|score|news)|today'?s\s+(?:\w+\s+){0,2}(?:news|weather|price|rate|score)|weather\s+(?:in|at|for|of|today)|temperature\s+(?:in|at|for|of)|(?:bitcoin|btc|ethereum|eth|solana|sol|dogecoin|doge|xrp|crypto)\s+(?:price|rate|value|worth)|stock\s+price|share\s+price|exchange\s+rate|\b(?:usd|eur|gbp|inr|jpy|cny|cad|aud)\s+(?:to|in|into|vs\.?)\s+(?:usd|eur|gbp|inr|jpy|cny|cad|aud))\b/i;
            if (
              intentResult.intent === INTENT_TYPES.GENERAL_QA &&
              chatLiveDataRe.test(lastUser) &&
              orchestrator?.browserAgent &&
              typeof orchestrator.browserAgent.search === 'function'
            ) {
              try {
                const sr = await orchestrator.browserAgent.search(lastUser, { limit: 5 });
                if (sr?.liveAnswer || (sr?.results || []).length > 0) {
                  const replyText = sr.liveAnswer
                    ? sr.liveAnswer.summary
                    : `Live web search (${sr.provider}) found ${sr.results.length} result(s):\n` +
                      sr.results.slice(0, 4).map((r) => `- [${r.title}](${r.url})${r.snippet ? ` — ${r.snippet.slice(0, 120)}` : ''}`).join('\n');
                  return respond(res, 200, {
                    ok: true,
                    mode: 'chat_direct',
                    intent: intentResult.intent,
                    intentReason: 'live_browser_data',
                    skillResolution,
                    skillGateEvents,
                    modelId: 'browser-agent',
                    reply: replyText,
                    liveAnswer: sr.liveAnswer || null,
                    results: sr.results || [],
                    needsLlmKey: false,
                    marketplaceSession: null,
                    orchestratorResult: null,
                  });
                }
              } catch {
                // fall through cleanly to standard chat reply
              }
            }

            // For general_qa when a default LLM key is configured (vault or env), answer directly with that model (0 registry calls)
            if (intentResult.intent === INTENT_TYPES.GENERAL_QA && hasLlmKey && resolvedDefaultProvider) {
              const vaultCfg = secretsVault.getLlmRuntimeConfig(resolvedDefaultProvider);
              const preset = LLM_PROVIDERS[resolvedDefaultProvider];
              const prefixMap = {
                google_gemini: 'gemini',
                xai: 'xai',
                openai: 'openai',
                anthropic: 'anthropic',
                openrouter: 'openrouter',
                groq: 'groq',
                mistral: 'mistral',
                together: 'together',
                fireworks: 'fireworks',
                deepinfra: 'deepinfra',
                huggingface: 'huggingface',
              };
              const targetPrefix = prefixMap[resolvedDefaultProvider] || resolvedDefaultProvider;
              const targetModel = vaultCfg?.modelId || preset?.defaultModel;
              const targetModelId = targetModel ? `${targetPrefix}:${targetModel}` : null;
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
                    skillResolution,
                    skillGateEvents,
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
              skillResolution,
              skillGateEvents,
              modelId,
              reply,
              needsLlmKey: !hasLlmKey,
              marketplaceSession: null,
              orchestratorResult: null,
            });
          }

          if (skillResolution.resolution === RESOLUTION_TYPES.EXPLICIT_USER_SEARCH_REQUEST) {
            const marketplaceSession = await marketplaceOrchestrator.discoverAndRankForGaps({
              objective: lastUser,
              connectorRegistry,
              manager: marketplaceManager,
              secretsVault,
              limitPerGap: 3,
              intentResult,
              resolutionDecision: skillResolution,
              explicitUserSearch: true,
            });
            const missingCount = marketplaceSession?.gaps?.missing?.length || 0;
            const coveredCount = marketplaceSession?.gaps?.covered?.length || 0;
            const reply =
              missingCount > 0
                ? `Found ${missingCount} missing capability domain${missingCount === 1 ? '' : 's'} with ranked recommendations below.`
                : marketplaceSession?.recommendations?.length > 0
                  ? `Found ${marketplaceSession.recommendations.length} external search result group${marketplaceSession.recommendations.length === 1 ? '' : 's'} matching your explicit search.`
                  : coveredCount > 0
                    ? 'Matching capabilities are already installed and operational.'
                    : 'No matching missing capabilities detected.';
            return respond(res, 200, {
              ok: true,
              mode: 'marketplace_discovery',
              intent: intentResult.intent,
              intentReason: intentResult.reason,
              skillResolution,
              skillGateEvents,
              modelId,
              reply,
              marketplaceSession,
              orchestratorResult: null,
            });
          }

          if (skillResolution.resolution === RESOLUTION_TYPES.CONFIG_REQUIRED) {
            const missingKeys = Array.from(
              new Set(skillResolution.missingConfigSkills.flatMap((s) => s.missingKeys || []))
            );
            const skillNames = skillResolution.missingConfigSkills.map((s) => s.skillId).join(', ');
            const reply = `Existing local skill(s) (${skillNames}) already cover this task, but require configuration${missingKeys.length ? `: ${missingKeys.join(', ')}` : ''}. External skill discovery was skipped.`;
            return respond(res, 200, {
              ok: true,
              mode: 'config_required',
              intent: intentResult.intent,
              intentReason: intentResult.reason,
              skillResolution,
              skillGateEvents,
              modelId,
              reply,
              missingConfigKeys: missingKeys,
              marketplaceSession: null,
              orchestratorResult: null,
            });
          }

          // actionable_task -> Only search externally if the Resolution Gate verified missingCapabilities
          let marketplaceSession = null;
          if (skillResolution.shouldSearchExternalSkills === true) {
            try {
              marketplaceSession = await marketplaceOrchestrator.discoverAndRankForGaps({
                objective: lastUser,
                connectorRegistry,
                manager: marketplaceManager,
                secretsVault,
                limitPerGap: 3,
                intentResult,
                resolutionDecision: skillResolution,
              });
            } catch {
              marketplaceSession = null;
            }
          }

          activeRuns += 1;
          let orchestratorResult;
          try {
            orchestratorResult = await orchestrator.run(
              { objective: lastUser },
              {
                intentResult,
                localInventory,
                skillResolution,
                skipDiscovery: !skillResolution.shouldSearchExternalSkills,
              }
            );
          } finally {
            activeRuns = Math.max(0, activeRuns - 1);
          }
          return respond(res, 200, {
            ok: true,
            mode: 'orchestrator',
            intent: intentResult.intent,
            intentReason: intentResult.reason,
            skillResolution,
            skillGateEvents,
            modelId,
            marketplaceSession: marketplaceSession?.skipped ? null : marketplaceSession,
            orchestratorResult: {
              runId: orchestratorResult.runId,
              taskId: orchestratorResult.taskId,
              intent: orchestratorResult.intent || intentResult.intent,
              skillResolution,
              skillGateEvents,
              skippedDiscovery: orchestratorResult.skippedDiscovery,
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
        activeRuns += 1;
        let result;
        try {
          result = await orchestrator.run(
            {
              objective: parsed.data.objective,
              ponytailMode: parsed.data.ponytailMode,
            },
            {
              discoverQuery: parsed.data.discoverQuery,
              marketplaceManager,
              pluginStore,
              secretsVault,
            }
          );
        } finally {
          activeRuns = Math.max(0, activeRuns - 1);
        }
        return respond(res, 200, {
          runId: result.runId,
          taskId: result.taskId,
          skillResolution: result.skillResolution,
          skillGateEvents: result.skillGateEvents,
          skippedDiscovery: result.skippedDiscovery,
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

      // --- Providers, Live Model Discovery, Custom Models & Multi-Profile Sub-Configurations ---
      if (req.method === 'GET' && pathname === '/api/providers') {
        return respond(res, 200, modelManager.getProvidersOverview());
      }

      const fetchModelsMatch = pathname.match(/^\/api\/providers\/([^/]+)\/models\/fetch$/);
      if (req.method === 'POST' && fetchModelsMatch) {
        const providerId = decodeURIComponent(fetchModelsMatch[1]);
        const result = await modelManager.fetchLiveModels(providerId);
        return respond(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && pathname === '/api/models/custom/update') {
        const body = await readJsonBody(req);
        if (!body?.id) return respond(res, 400, { error: 'id is required' });
        const result = modelManager.updateCustomModel(body.id, body);
        return respond(res, result.ok ? 200 : 404, result);
      }

      if (req.method === 'POST' && pathname === '/api/models/override') {
        const body = await readJsonBody(req);
        try {
          return respond(res, 200, modelManager.overrideModelDisplay(body));
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Invalid model override' });
        }
      }

      if (req.method === 'GET' && pathname === '/api/profiles') {
        return respond(res, 200, modelManager.listProfiles());
      }

      if (req.method === 'POST' && pathname === '/api/profiles') {
        const body = await readJsonBody(req);
        try {
          const profile = modelManager.createProfile(body);
          return respond(res, 201, { ok: true, profile });
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Invalid profile' });
        }
      }

      const profDupMatch = pathname.match(/^\/api\/profiles\/([^/]+)\/duplicate$/);
      if (req.method === 'POST' && profDupMatch) {
        const id = decodeURIComponent(profDupMatch[1]);
        const resDup = modelManager.duplicateProfile(id);
        return respond(res, resDup.ok ? 201 : 404, resDup);
      }

      const profActMatch = pathname.match(/^\/api\/profiles\/([^/]+)\/activate$/);
      if (req.method === 'POST' && profActMatch) {
        const id = decodeURIComponent(profActMatch[1]);
        const resAct = modelManager.setActiveProfile(id);
        return respond(res, resAct.ok ? 200 : 404, resAct);
      }

      const profIdMatch = pathname.match(/^\/api\/profiles\/([^/]+)$/);
      if (req.method === 'PUT' && profIdMatch) {
        const id = decodeURIComponent(profIdMatch[1]);
        const body = await readJsonBody(req);
        try {
          const resUp = modelManager.updateProfile(id, body);
          return respond(res, resUp.ok ? 200 : 404, resUp);
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Invalid profile update' });
        }
      }
      if (req.method === 'DELETE' && profIdMatch) {
        const id = decodeURIComponent(profIdMatch[1]);
        const resDel = modelManager.deleteProfile(id);
        return respond(res, resDel.deleted ? 200 : 404, resDel);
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

      if (req.method === 'GET' && pathname === '/api/plugins/skill') {
        const id = (reqUrl.searchParams.get('id') || '').trim();
        if (!id) return respond(res, 400, { error: 'Query parameter "id" is required' });
        const detail = pluginStore.getSkillDetail(id);
        if (!detail) return respond(res, 404, { error: `Skill "${id}" not found` });
        return respond(res, 200, { skill: detail });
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
        return respond(res, 200, await orchestrator.discover(q, q, { limit: 5, explicitUserSearch: true }));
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

      // --- Hierarchical Multi-Agent Runs & Live SSE Stream ---
      if (req.method === 'GET' && pathname === '/api/runs/live') {
        return respond(res, 200, { runs: orchestrator.listHierarchicalRuns() });
      }

      if (req.method === 'POST' && pathname === '/api/runs/hierarchical') {
        const body = await readJsonBody(req);
        const objective = String(body?.objective || '').trim();
        if (!objective) {
          return respond(res, 400, { error: 'objective is required' });
        }
        const runId = body?.runId || undefined;
        const execOpts = {
          runId,
          tier: body?.tier || undefined,
          maxConcurrency: body?.maxConcurrency ? Number(body.maxConcurrency) : undefined,
          tasks: Array.isArray(body?.tasks) ? body.tasks : undefined,
          requireAudit: body?.requireAudit,
          workspaceIds: Array.isArray(body?.workspaceIds) ? body.workspaceIds : undefined,
        };

        if (body?.async === true) {
          const generatedId = runId || `hier-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
          activeRuns += 1;
          orchestrator
            .executeHierarchical(objective, { ...execOpts, runId: generatedId })
            .catch(() => {})
            .finally(() => {
              activeRuns = Math.max(0, activeRuns - 1);
            });
          // Allow synchronous setup of run state inside execute() so snapshot exists immediately
          await Promise.resolve();
          return respond(res, 202, {
            ok: true,
            runId: generatedId,
            status: 'running',
            streamUrl: `/api/runs/${encodeURIComponent(generatedId)}/stream`,
          });
        }

        activeRuns += 1;
        try {
          const snapshot = await orchestrator.executeHierarchical(objective, execOpts);
          return respond(res, 200, snapshot);
        } catch (err) {
          return respond(res, 400, { error: err?.message || 'Hierarchical run failed', code: err?.code });
        } finally {
          activeRuns = Math.max(0, activeRuns - 1);
        }
      }

      const runCancelMatch = pathname.match(/^\/api\/runs\/([^/]+)\/cancel$/);
      if (req.method === 'POST' && runCancelMatch) {
        const runId = decodeURIComponent(runCancelMatch[1]);
        const body = await readJsonBody(req).catch(() => ({}));
        const resCancel = orchestrator.cancelRun(runId, body?.reason || 'Cancelled via UI');
        return respond(res, resCancel.ok ? 200 : 404, resCancel);
      }

      const runStreamMatch = pathname.match(/^\/api\/runs\/([^/]+)\/stream$/);
      if (req.method === 'GET' && runStreamMatch) {
        const runId = decodeURIComponent(runStreamMatch[1]);
        const snapshot = orchestrator.getRunSnapshot(runId);
        if (!snapshot) {
          return respond(res, 404, { error: `Run "${runId}" not found.` });
        }

        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });

        const sendFrame = (eventName, data) => {
          const safe = secretsVault.redactVaultSecrets(redactSecrets(data));
          res.write(`event: ${eventName}\ndata: ${JSON.stringify(safe)}\n\n`);
        };

        sendFrame('snapshot', snapshot);

        const isTerminal =
          snapshot.status === 'completed' ||
          snapshot.status === 'failed' ||
          snapshot.status === 'cancelled';
        if (isTerminal) {
          res.end();
          return;
        }

        const engine = orchestrator.hierarchicalEngine;
        const onRunEvent = (frame) => {
          if (frame.runId !== runId) return;
          sendFrame(frame.event, frame);
          if (
            frame.event === 'run:completed' ||
            frame.event === 'run:failed' ||
            frame.event === 'run:cancelled'
          ) {
            const finalSnap = orchestrator.getRunSnapshot(runId);
            if (finalSnap) sendFrame('snapshot', finalSnap);
            cleanup();
            res.end();
          }
        };

        const cleanup = () => {
          engine.removeListener('run_event', onRunEvent);
        };
        engine.on('run_event', onRunEvent);
        req.on('close', cleanup);
        return;
      }

      const runGetMatch = pathname.match(/^\/api\/runs\/([^/]+)$/);
      if (req.method === 'GET' && runGetMatch) {
        const runId = decodeURIComponent(runGetMatch[1]);
        const snapshot = orchestrator.getRunSnapshot(runId);
        if (!snapshot) {
          return respond(res, 404, { error: `Run "${runId}" not found.` });
        }
        return respond(res, 200, snapshot);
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
  };

  const server = http.createServer(requestHandler);

  return {
    server,
    handleRequest: requestHandler,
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
      if (orchestrator.workspaceManager) {
        orchestrator.workspaceManager.shutdown();
      }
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
