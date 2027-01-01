import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createUiServer } from '../src/ui-server.js';
import { HarnessOrchestrator } from '../src/orchestrator.js';
import { ModelManager } from '../src/model-manager.js';
import { PluginStore } from '../src/plugin-store.js';
import { createSecretsVault } from '../src/secrets-vault.js';
import { createMarketplaceManager } from '../src/marketplace-manager.js';
import { createMarketplaceOrchestrator } from '../src/marketplace-orchestrator.js';
import { createSupabaseStore, resolveServerlessVaultMasterKey } from '../src/supabase-store.js';
import { invalidateVaultIndex } from '../src/voice-bridge.js';

let cached = null;

function getServerlessUi() {
  if (cached) return cached;

  const tmpRoot = process.env.VERCEL
    ? '/tmp/evoharness'
    : path.join(os.tmpdir(), 'evoharness-serverless');
  const auditLogPath = path.join(tmpRoot, 'logs', 'audit.jsonl');
  const usageLogPath = path.join(tmpRoot, 'logs', 'usage.jsonl');
  const vaultPath = path.join(tmpRoot, 'vault');
  const candidatesRoot = path.join(tmpRoot, 'runs', 'candidates');
  const installedSkillsDir = path.join(tmpRoot, 'skills', 'installed');
  const secretsVaultPath = path.join(tmpRoot, 'secrets.vault.enc.json');
  const masterKeyPath = path.join(tmpRoot, '.vault-master.key');
  const modelsConfigPath = path.join(tmpRoot, 'models.config.json');
  const pluginsConfigPath = path.join(tmpRoot, 'plugins.config.json');
  const marketplaceInstalledPath = path.join(tmpRoot, 'marketplace.installed.json');

  for (const dir of [
    tmpRoot,
    path.dirname(auditLogPath),
    vaultPath,
    candidatesRoot,
    installedSkillsDir,
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const supabaseStore = createSupabaseStore({
    files: {
      secrets_vault: secretsVaultPath,
      models_config: modelsConfigPath,
      plugins_config: pluginsConfigPath,
      marketplace_installed: marketplaceInstalledPath,
    },
    vaultDir: vaultPath,
  });

  const resolvedMasterKey = resolveServerlessVaultMasterKey();
  const secretsVault = createSecretsVault({
    vaultPath: secretsVaultPath,
    masterKeyPath,
    auditLogPath,
    ...(resolvedMasterKey ? { masterKey: resolvedMasterKey } : {}),
  });

  const orchestrator = new HarnessOrchestrator({
    approvalPolicy: 'deny',
    allowHttpFallback: true,
    firecrawlApiKey: process.env.FIRECRAWL_API_KEY || '',
    auditLogPath,
    vaultPath,
    candidatesRoot,
    workspaceStateDir: path.join(tmpRoot, '.evoharness'),
  });

  const modelManager = new ModelManager({
    configPath: modelsConfigPath,
    usageLogPath,
    auditLogPath,
    secretsVault,
  });

  const pluginStore = new PluginStore({
    configPath: pluginsConfigPath,
    installedDir: installedSkillsDir,
    auditLogPath,
    githubDiscovery: orchestrator.githubDiscovery,
  });

  const marketplaceManager = createMarketplaceManager({
    installedPath: marketplaceInstalledPath,
    skillsDir: installedSkillsDir,
    secretsVault,
    auditLogPath,
  });

  const marketplaceOrchestrator = createMarketplaceOrchestrator({
    auditLogPath,
  });

  const ui = createUiServer({
    orchestrator,
    modelManager,
    pluginStore,
    secretsVault,
    marketplaceManager,
    marketplaceOrchestrator,
    persistenceStore: supabaseStore,
    auditLogPath,
    vaultPath,
    candidatesRoot,
  });

  cached = { ui, supabaseStore, vaultPath };
  return cached;
}

export default async function handler(req, res) {
  const { ui, supabaseStore, vaultPath } = getServerlessUi();
  if (!req.url || !req.url.startsWith('/')) {
    req.url = '/' + (req.url || '');
  }

  const method = String(req.method || 'GET').toUpperCase();
  const isMutation = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
  const reqPath = String(req.url || '/').split('?')[0];
  const needsWriteFlush = isMutation || reqPath === '/api/auth/google/callback';

  if (supabaseStore.enabled) {
    // Always hydrate before handling (5s TTL cache on GET; force on mutations/OAuth callback to avoid clobbering concurrent writes)
    const hyd = await supabaseStore.hydrateAll({ force: needsWriteFlush });
    if (hyd?.ok && !hyd.cached) {
      invalidateVaultIndex(vaultPath);
    }
  }

  if (needsWriteFlush && supabaseStore.enabled) {
    const origEnd = res.end.bind(res);
    let ended = false;
    res.end = (...args) => {
      if (ended) return res;
      ended = true;
      supabaseStore.flushDirty().finally(() => {
        invalidateVaultIndex(vaultPath);
        origEnd(...args);
      });
      return res;
    };
  }

  await ui.handleRequest(req, res);
}
