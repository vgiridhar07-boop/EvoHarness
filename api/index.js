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

let cachedUi = null;

function getServerlessUi() {
  if (cachedUi) return cachedUi;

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

  const secretsVault = createSecretsVault({
    vaultPath: secretsVaultPath,
    masterKeyPath,
    auditLogPath,
    ...(process.env.EVOHARNESS_VAULT_KEY
      ? { masterKey: process.env.EVOHARNESS_VAULT_KEY }
      : {}),
  });

  const orchestrator = new HarnessOrchestrator({
    approvalPolicy: 'deny',
    allowHttpFallback: true,
    firecrawlApiKey: process.env.FIRECRAWL_API_KEY || '',
    auditLogPath,
    vaultPath,
    candidatesRoot,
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

  cachedUi = createUiServer({
    orchestrator,
    modelManager,
    pluginStore,
    secretsVault,
    marketplaceManager,
    marketplaceOrchestrator,
    auditLogPath,
    vaultPath,
    candidatesRoot,
  });

  return cachedUi;
}

export default async function handler(req, res) {
  const ui = getServerlessUi();
  if (!req.url || !req.url.startsWith('/')) {
    req.url = '/' + (req.url || '');
  }
  await ui.handleRequest(req, res);
}
