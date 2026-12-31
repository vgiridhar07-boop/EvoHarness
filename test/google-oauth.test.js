import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  GOOGLE_OFFICIAL_URLS,
  buildGoogleAuthStart,
  disconnectGoogleOAuth,
  exchangeGoogleOAuthCallback,
  getGoogleOAuthStatus,
  isValidGoogleClientId,
  saveGoogleOAuthConfig,
} from '../src/google-oauth.js';
import { createSecretsVault } from '../src/secrets-vault.js';
import { createMarketplaceManager } from '../src/marketplace-manager.js';
import { createUiServer } from '../src/ui-server.js';
import { HarnessOrchestrator } from '../src/orchestrator.js';
import { ModelManager } from '../src/model-manager.js';
import { PluginStore } from '../src/plugin-store.js';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('isValidGoogleClientId validates real Google OAuth Web Client ID format', () => {
  assert.equal(isValidGoogleClientId('123456789012-abc123def456.apps.googleusercontent.com'), true);
  assert.equal(isValidGoogleClientId('fake-client-id'), false);
  assert.equal(isValidGoogleClientId(''), false);
});

test('Google OAuth PKCE flow redirects to official Google URL, exchanges token, auto-binds capabilities, and disconnects', async () => {
  const tmp = makeTempDir('evoharness-goauth-');
  const auditLogPath = path.join(tmp, 'audit.jsonl');
  try {
    const secretsVault = createSecretsVault({
      vaultPath: path.join(tmp, 'secrets.vault.enc.json'),
      masterKeyPath: path.join(tmp, '.vault-master.key'),
      auditLogPath,
    });
    const marketplaceManager = createMarketplaceManager({
      installedPath: path.join(tmp, 'marketplace.installed.json'),
      skillsDir: path.join(tmp, 'skills', 'installed'),
      secretsVault,
      auditLogPath,
    });

    // Install a Google Drive skill before connecting OAuth
    await marketplaceManager.installCapability({
      id: 'google-drive-reader',
      name: 'Google Drive Reader',
      capabilityType: 'agent_skill',
      sourceUrl: 'https://github.com/example/google-drive-skill',
      skillMd: '---\nname: google-drive-reader\ndescription: Read Google Drive files\n---\n# Drive\n',
      approved: true,
    });

    assert.throws(() => saveGoogleOAuthConfig(secretsVault, { clientId: 'bad', clientSecret: 'short' }), /Invalid Google OAuth Client ID/);

    const realLookingId = '987654321098-testappclient123.apps.googleusercontent.com';
    saveGoogleOAuthConfig(secretsVault, {
      clientId: realLookingId,
      clientSecret: 'GOCSPX-test-secret-value-12345',
    });

    const start = buildGoogleAuthStart({
      secretsVault,
      redirectUri: 'https://evoharness.vercel.app/api/auth/google/callback',
      services: ['drive', 'gmail', 'calendar'],
    });

    const parsedAuth = new URL(start.authUrl);
    assert.equal(parsedAuth.origin + parsedAuth.pathname, GOOGLE_OFFICIAL_URLS.auth);
    assert.equal(parsedAuth.searchParams.get('client_id'), realLookingId);
    assert.equal(parsedAuth.searchParams.get('code_challenge_method'), 'S256');
    assert.ok(parsedAuth.searchParams.get('code_challenge'));
    assert.ok(parsedAuth.searchParams.get('state'));
    assert.match(parsedAuth.searchParams.get('scope'), /drive\.readonly/);
    assert.match(parsedAuth.searchParams.get('scope'), /gmail\.readonly/);
    assert.match(parsedAuth.searchParams.get('scope'), /calendar\.readonly/);

    // Forged state must be rejected
    await assert.rejects(
      () =>
        exchangeGoogleOAuthCallback({
          code: 'auth-code-123',
          state: 'forged.signature',
          secretsVault,
          marketplaceManager,
        }),
      /state/i
    );

    const revoked = [];
    const mockFetch = async (url, init = {}) => {
      if (url === GOOGLE_OFFICIAL_URLS.token) {
        assert.match(init.body, /code_verifier=/);
        return new Response(
          JSON.stringify({
            access_token: 'ya29.mock-access-token-secret',
            refresh_token: '1//mock-refresh-token-secret',
            expires_in: 3600,
            scope: 'openid email profile https://www.googleapis.com/auth/drive.readonly',
          }),
          { status: 200 }
        );
      }
      if (url === GOOGLE_OFFICIAL_URLS.userInfo) {
        return new Response(JSON.stringify({ email: 'user@example.com' }), { status: 200 });
      }
      if (url === GOOGLE_OFFICIAL_URLS.revoke) {
        revoked.push(init.body);
        return new Response('', { status: 200 });
      }
      throw new Error(`Unexpected URL ${url}`);
    };

    const cb = await exchangeGoogleOAuthCallback({
      code: 'auth-code-123',
      state: parsedAuth.searchParams.get('state'),
      secretsVault,
      marketplaceManager,
      fetchImpl: mockFetch,
      auditLogPath,
    });
    assert.equal(cb.connected, true);
    assert.equal(cb.accountEmail, 'user@example.com');
    assert.deepEqual(cb.autoBoundCapabilities, ['google-drive-reader']);

    // Status exposes NO raw tokens or secrets
    const status = getGoogleOAuthStatus({
      secretsVault,
      marketplaceManager,
      redirectUri: 'https://evoharness.vercel.app/api/auth/google/callback',
    });
    const rawStatus = JSON.stringify(status);
    assert.equal(status.connected, true);
    assert.equal(status.accountEmail, 'user@example.com');
    assert.equal(rawStatus.includes('ya29.mock-access-token-secret'), false);
    assert.equal(rawStatus.includes('GOCSPX-test-secret-value-12345'), false);
    assert.equal(status.googleCapabilities[0].connected, true);

    await disconnectGoogleOAuth({ secretsVault, fetchImpl: mockFetch, auditLogPath });
    assert.equal(revoked.length, 1);
    const afterStatus = getGoogleOAuthStatus({
      secretsVault,
      marketplaceManager,
      redirectUri: 'https://evoharness.vercel.app/api/auth/google/callback',
    });
    assert.equal(afterStatus.connected, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('ui-server exposes Google OAuth status, config validation, and official 302 redirect', async () => {
  const tmp = makeTempDir('evoharness-goauth-ui-');
  const auditLogPath = path.join(tmp, 'audit.jsonl');
  const secretsVault = createSecretsVault({
    vaultPath: path.join(tmp, 'secrets.json'),
    masterKeyPath: path.join(tmp, '.key'),
    auditLogPath,
  });
  const ui = createUiServer({
    port: 0,
    secretsVault,
    auditLogPath,
    orchestrator: new HarnessOrchestrator({
      vaultPath: path.join(tmp, 'vault'),
      auditLogPath,
      candidatesRoot: path.join(tmp, 'candidates'),
      approvalPolicy: 'deny',
    }),
    modelManager: new ModelManager({
      configPath: path.join(tmp, 'models.json'),
      usageLogPath: path.join(tmp, 'usage.jsonl'),
      auditLogPath,
      secretsVault,
    }),
    pluginStore: new PluginStore({
      configPath: path.join(tmp, 'plugins.json'),
      installedDir: path.join(tmp, 'installed'),
      referencesDir: path.join(tmp, 'no-refs'),
      auditLogPath,
    }),
    marketplaceManager: createMarketplaceManager({
      installedPath: path.join(tmp, 'mkt.json'),
      skillsDir: path.join(tmp, 'installed'),
      secretsVault,
      auditLogPath,
    }),
    candidatesRoot: path.join(tmp, 'candidates'),
  });
  const { host, port } = await ui.start();
  const base = `http://${host}:${port}`;
  try {
    const st0 = await (await fetch(`${base}/api/auth/google/status`)).json();
    assert.equal(st0.configured, false);
    assert.equal(st0.officialUrls.credentialsConsole, GOOGLE_OFFICIAL_URLS.credentialsConsole);
    assert.equal(st0.redirectUri, `${base}/api/auth/google/callback`);

    const saveRes = await fetch(`${base}/api/auth/google/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId: '111222333444-evoharnessweb.apps.googleusercontent.com',
        clientSecret: 'GOCSPX-mock-secret-999999',
      }),
    });
    assert.equal(saveRes.status, 200);

    const startRes = await fetch(`${base}/api/auth/google/start?services=drive,gmail`, {
      redirect: 'manual',
    });
    assert.equal(startRes.status, 302);
    const loc = startRes.headers.get('location') || '';
    assert.ok(loc.startsWith(GOOGLE_OFFICIAL_URLS.auth));
  } finally {
    await ui.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
