import crypto from 'node:crypto';
import { logAuditEvent, redactSecrets } from './security.js';

export const GOOGLE_OFFICIAL_URLS = Object.freeze({
  auth: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  userInfo: 'https://openidconnect.googleapis.com/v1/userinfo',
  revoke: 'https://oauth2.googleapis.com/revoke',
  credentialsConsole: 'https://console.cloud.google.com/apis/credentials',
  consentScreen: 'https://console.cloud.google.com/apis/credentials/consent',
  apiLibrary: 'https://console.cloud.google.com/apis/library',
});

export const GOOGLE_SERVICE_SCOPES = Object.freeze({
  profile: {
    label: 'Account Identity',
    scopes: ['openid', 'email', 'profile'],
    keywords: [],
  },
  drive: {
    label: 'Google Drive',
    scopes: ['https://www.googleapis.com/auth/drive.readonly'],
    keywords: ['drive', 'gdrive', 'google-drive', 'google_drive'],
  },
  gmail: {
    label: 'Gmail',
    scopes: ['https://www.googleapis.com/auth/gmail.readonly'],
    keywords: ['gmail', 'google-mail', 'google_mail'],
  },
  calendar: {
    label: 'Google Calendar',
    scopes: ['https://www.googleapis.com/auth/calendar.readonly'],
    keywords: ['calendar', 'gcal', 'google-calendar', 'google_calendar'],
  },
  docs: {
    label: 'Google Docs',
    scopes: ['https://www.googleapis.com/auth/documents.readonly'],
    keywords: ['gdocs', 'google-docs', 'google_docs'],
  },
  sheets: {
    label: 'Google Sheets',
    scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
    keywords: ['gsheets', 'google-sheets', 'google_sheets'],
  },
  youtube: {
    label: 'YouTube',
    scopes: ['https://www.googleapis.com/auth/youtube.readonly'],
    keywords: ['youtube', 'yt-'],
  },
});

const STATE_TTL_MS = 10 * 60 * 1000;
const VAULT_KEY_CLIENT_ID = 'GOOGLE_CLIENT_ID';
const VAULT_KEY_CLIENT_SECRET = 'GOOGLE_CLIENT_SECRET';
const VAULT_KEY_ACCESS_TOKEN = 'GOOGLE_OAUTH_ACCESS_TOKEN';
const VAULT_KEY_REFRESH_TOKEN = 'GOOGLE_OAUTH_REFRESH_TOKEN';
const VAULT_KEY_EXPIRES_AT = 'GOOGLE_OAUTH_EXPIRES_AT';
const VAULT_KEY_EMAIL = 'GOOGLE_OAUTH_EMAIL';
const VAULT_KEY_SCOPES = 'GOOGLE_OAUTH_SCOPES';
const VAULT_KEY_STATE_SECRET = 'GOOGLE_OAUTH_STATE_SECRET';

const GOOGLE_CAPABILITY_KEYS = new Set([
  VAULT_KEY_ACCESS_TOKEN,
  VAULT_KEY_REFRESH_TOKEN,
  'GOOGLE_ACCESS_TOKEN',
  'GOOGLE_API_TOKEN',
]);

function base64Url(buf) {
  return Buffer.from(buf).toString('base64url');
}

function getRawVaultKey(secretsVault, keyName) {
  if (!secretsVault) return '';
  try {
    const raw = secretsVault.listApiKeys?.() || [];
    const found = raw.find((k) => k.keyName === keyName);
    if (!found) return '';
    // Read via scoped env using a dedicated internal binding if present
    const scoped = secretsVault.getScopedEnv?.('__google_oauth_internal__', [keyName]) || {};
    return String(scoped[keyName] || '');
  } catch {
    return '';
  }
}

function setInternalVaultKey(secretsVault, keyName, value, description) {
  if (!secretsVault || !value) return;
  secretsVault.setApiKey({
    keyName,
    value: String(value),
    description,
    capabilityId: '__google_oauth_internal__',
    approved: true,
  });
}

function getOrCreateStateSecret(secretsVault, clientSecret = '') {
  const fromEnv = process.env.EVOHARNESS_VAULT_KEY || process.env.HARNESS_VAULT_MASTER_KEY || '';
  if (fromEnv) return crypto.createHash('sha256').update(`oauth-state:${fromEnv}`).digest();
  if (clientSecret) return crypto.createHash('sha256').update(`oauth-state:${clientSecret}`).digest();
  let stored = getRawVaultKey(secretsVault, VAULT_KEY_STATE_SECRET);
  if (!stored) {
    stored = crypto.randomBytes(32).toString('hex');
    setInternalVaultKey(secretsVault, VAULT_KEY_STATE_SECRET, stored, 'Internal HMAC key for OAuth state');
  }
  return crypto.createHash('sha256').update(stored).digest();
}

export function sanitizeClientInput(raw) {
  return String(raw || '').trim().replace(/^["'`]+|["'`]+$/g, '').trim();
}

export function isValidGoogleClientId(clientId) {
  const clean = sanitizeClientInput(clientId);
  return /^[0-9]+-[a-z0-9_-]+\.apps\.googleusercontent\.com$/i.test(clean);
}

/**
 * Accepts either { clientId, clientSecret } OR a pasted Google Cloud client_secret_*.json payload.
 */
export function parseGoogleClientCredentials({ clientId, clientSecret, rawJson } = {}) {
  let id = sanitizeClientInput(clientId);
  let secret = sanitizeClientInput(clientSecret);

  const tryJson = rawJson || (id.startsWith('{') ? id : '');
  if (tryJson) {
    try {
      const parsed = JSON.parse(String(tryJson));
      const block = parsed?.web || parsed?.installed || parsed;
      if (block?.client_id) id = sanitizeClientInput(block.client_id);
      if (block?.client_secret) secret = sanitizeClientInput(block.client_secret);
    } catch {
      throw new Error('Could not parse pasted Google OAuth JSON. Copy the full client_secret JSON from Google Cloud Console.');
    }
  }

  return { clientId: id, clientSecret: secret };
}

export function resolveGoogleOAuthConfig(secretsVault) {
  const vaultId = getRawVaultKey(secretsVault, VAULT_KEY_CLIENT_ID);
  const vaultSecret = getRawVaultKey(secretsVault, VAULT_KEY_CLIENT_SECRET);
  const envId = String(process.env.GOOGLE_CLIENT_ID || process.env.GOOGLE_OAUTH_CLIENT_ID || '').trim();
  const envSecret = String(process.env.GOOGLE_CLIENT_SECRET || process.env.GOOGLE_OAUTH_CLIENT_SECRET || '').trim();
  const clientId = vaultId || envId;
  const clientSecret = vaultSecret || envSecret;
  const source = vaultId && vaultSecret ? 'vault' : (envId && envSecret ? 'env' : (clientId ? 'partial' : 'none'));
  return {
    clientId,
    clientSecret,
    configured: Boolean(clientId && clientSecret),
    source,
  };
}

export function saveGoogleOAuthConfig(secretsVault, { clientId, clientSecret, rawJson } = {}) {
  const parsed = parseGoogleClientCredentials({ clientId, clientSecret, rawJson });
  const cleanId = parsed.clientId;
  let cleanSecret = parsed.clientSecret;
  if (!isValidGoogleClientId(cleanId)) {
    throw new Error(
      'Invalid Google OAuth Client ID. Expected format: <project-number>-<hash>.apps.googleusercontent.com from Google Cloud Console (Credentials → OAuth 2.0 Client IDs → Web application).'
    );
  }
  // Allow rotating only the Client ID when a valid Client Secret is already stored in vault
  if (!cleanSecret) {
    const existingSecret = getRawVaultKey(secretsVault, VAULT_KEY_CLIENT_SECRET) ||
      String(process.env.GOOGLE_CLIENT_SECRET || process.env.GOOGLE_OAUTH_CLIENT_SECRET || '').trim();
    if (existingSecret && existingSecret.length >= 10) {
      cleanSecret = existingSecret;
    }
  }
  if (!cleanSecret || cleanSecret.length < 10) {
    throw new Error(
      'Valid Google OAuth Client Secret is required (usually starts with "GOCSPX-"). Paste both Client ID and Client Secret, or paste the downloaded client_secret JSON.'
    );
  }
  setInternalVaultKey(secretsVault, VAULT_KEY_CLIENT_ID, cleanId, 'Google OAuth 2.0 Web Client ID');
  setInternalVaultKey(secretsVault, VAULT_KEY_CLIENT_SECRET, cleanSecret, 'Google OAuth 2.0 Web Client Secret');
  return {
    configured: true,
    clientIdMasked: maskClientId(cleanId),
    source: 'vault',
  };
}

export function maskClientId(clientId) {
  const s = String(clientId || '').trim();
  if (!s) return null;
  if (s.length <= 28) return s;
  return `${s.slice(0, 12)}...${s.slice(-26)}`;
}

export function computeRedirectUri(req, fallbackHost = '127.0.0.1', fallbackPort = 3456) {
  const protoHeader = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim();
  const hostHeader = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').split(',')[0].trim();
  if (hostHeader) {
    const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(hostHeader);
    const proto = protoHeader || (isLocal ? 'http' : 'https');
    return `${proto}://${hostHeader}/api/auth/google/callback`;
  }
  return `http://${fallbackHost}:${fallbackPort}/api/auth/google/callback`;
}

export function resolveScopesForServices(requestedServices = []) {
  const selected = new Set(['profile']);
  const list = Array.isArray(requestedServices) ? requestedServices : String(requestedServices || '').split(',');
  for (const raw of list) {
    const id = String(raw || '').trim().toLowerCase();
    if (GOOGLE_SERVICE_SCOPES[id]) selected.add(id);
  }
  const scopes = new Set();
  for (const id of selected) {
    for (const s of GOOGLE_SERVICE_SCOPES[id].scopes) scopes.add(s);
  }
  return {
    services: Array.from(selected),
    scopes: Array.from(scopes),
  };
}

function signStatePayload(payload, secretKey) {
  const encoded = base64Url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', secretKey).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyStatePayload(stateToken, secretKey) {
  const parts = String(stateToken || '').split('.');
  if (parts.length !== 2) throw new Error('Malformed OAuth state parameter.');
  const [encoded, sig] = parts;
  const expected = crypto.createHmac('sha256', secretKey).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new Error('Invalid OAuth state signature.');
  }
  const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  if (!parsed?.exp || Date.now() > Number(parsed.exp)) {
    throw new Error('OAuth state expired. Please start Google sign-in again.');
  }
  return parsed;
}

export function buildGoogleAuthStart({ secretsVault, redirectUri, services = ['profile', 'drive', 'gmail', 'calendar'] }) {
  const cfg = resolveGoogleOAuthConfig(secretsVault);
  if (!cfg.configured) {
    const err = new Error(
      'Google OAuth Client ID and Client Secret are not configured yet. Add real credentials from Google Cloud Console.'
    );
    err.code = 'GOOGLE_OAUTH_NOT_CONFIGURED';
    throw err;
  }

  const { services: normalizedServices, scopes } = resolveScopesForServices(services);
  const codeVerifier = base64Url(crypto.randomBytes(32));
  const codeChallenge = base64Url(crypto.createHash('sha256').update(codeVerifier).digest());
  const stateSecret = getOrCreateStateSecret(secretsVault, cfg.clientSecret);
  const state = signStatePayload(
    {
      nonce: base64Url(crypto.randomBytes(12)),
      cv: codeVerifier,
      ru: redirectUri,
      sv: normalizedServices,
      exp: Date.now() + STATE_TTL_MS,
    },
    stateSecret
  );

  const authUrl = new URL(GOOGLE_OFFICIAL_URLS.auth);
  authUrl.searchParams.set('client_id', cfg.clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', scopes.join(' '));
  authUrl.searchParams.set('access_type', 'offline');
  authUrl.searchParams.set('prompt', 'consent');
  authUrl.searchParams.set('include_granted_scopes', 'true');
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('state', state);

  return {
    authUrl: authUrl.href,
    redirectUri,
    services: normalizedServices,
    scopes,
  };
}

function isGoogleCapability(cap) {
  if (!cap) return false;
  const required = Array.isArray(cap.transportConfig?.requiredKeys) ? cap.transportConfig.requiredKeys : [];
  if (required.some((k) => GOOGLE_CAPABILITY_KEYS.has(k) || /^GOOGLE_/i.test(k))) return true;
  const hay = `${cap.id || ''} ${cap.name || ''} ${cap.sourceUrl || ''}`.toLowerCase();
  if (/\bgoogle\b|\bgmail\b|\bgdrive\b|\bgcal\b|\bgdocs\b|\bgsheets\b|\byoutube\b/.test(hay)) return true;
  return false;
}

export async function autoBindGoogleCapabilities({ secretsVault, marketplaceManager, auditLogPath = 'logs/audit.jsonl' }) {
  const accessToken = getRawVaultKey(secretsVault, VAULT_KEY_ACCESS_TOKEN);
  if (!accessToken || !marketplaceManager) {
    return { bound: [], tested: [] };
  }
  const installed = marketplaceManager.listInstalled?.() || [];
  const bound = [];
  const tested = [];
  for (const cap of installed) {
    if (!isGoogleCapability(cap)) continue;
    try {
      secretsVault.bindKeyToCapability({
        keyName: VAULT_KEY_ACCESS_TOKEN,
        capabilityId: cap.id,
        approved: true,
      });
      if (getRawVaultKey(secretsVault, VAULT_KEY_REFRESH_TOKEN)) {
        secretsVault.bindKeyToCapability({
          keyName: VAULT_KEY_REFRESH_TOKEN,
          capabilityId: cap.id,
          approved: true,
        });
      }
      bound.push(cap.id);
      if (typeof marketplaceManager.testConnection === 'function') {
        const res = await marketplaceManager.testConnection(cap.id);
        tested.push({ id: cap.id, status: res?.status || 'unknown' });
      }
    } catch {
      // keep binding remaining capabilities
    }
  }
  if (bound.length > 0) {
    logAuditEvent(
      {
        eventType: 'google_oauth_autobind',
        boundCapabilities: bound,
      },
      auditLogPath
    );
  }
  return { bound, tested };
}

export async function exchangeGoogleOAuthCallback({
  code,
  state,
  secretsVault,
  marketplaceManager,
  fetchImpl = globalThis.fetch,
  auditLogPath = 'logs/audit.jsonl',
}) {
  const cfg = resolveGoogleOAuthConfig(secretsVault);
  if (!cfg.configured) {
    throw new Error('Google OAuth Client ID and Client Secret are not configured.');
  }
  if (!code) throw new Error('Missing authorization code from Google.');
  const stateSecret = getOrCreateStateSecret(secretsVault, cfg.clientSecret);
  const parsedState = verifyStatePayload(state, stateSecret);

  const tokenParams = new URLSearchParams({
    code: String(code),
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    redirect_uri: parsedState.ru,
    grant_type: 'authorization_code',
    code_verifier: parsedState.cv,
  });

  const tokenRes = await fetchImpl(GOOGLE_OFFICIAL_URLS.token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: tokenParams.toString(),
    signal: AbortSignal.timeout(10000),
  });
  const tokenJson = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokenJson?.access_token) {
    const detail = redactSecrets(tokenJson?.error_description || tokenJson?.error || `HTTP ${tokenRes.status}`);
    throw new Error(`Google token exchange failed: ${detail}`);
  }

  let accountEmail = '';
  try {
    const uiRes = await fetchImpl(GOOGLE_OFFICIAL_URLS.userInfo, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (uiRes.ok) {
      const profile = await uiRes.json();
      accountEmail = String(profile?.email || '');
    }
  } catch {
    // non-fatal
  }

  const expiresInSec = Number(tokenJson.expires_in) || 3600;
  const expiresAt = new Date(Date.now() + expiresInSec * 1000).toISOString();
  const grantedScopes = String(tokenJson.scope || '').trim();

  setInternalVaultKey(secretsVault, VAULT_KEY_ACCESS_TOKEN, tokenJson.access_token, 'Google OAuth 2.0 access token');
  if (tokenJson.refresh_token) {
    setInternalVaultKey(secretsVault, VAULT_KEY_REFRESH_TOKEN, tokenJson.refresh_token, 'Google OAuth 2.0 refresh token');
  }
  setInternalVaultKey(secretsVault, VAULT_KEY_EXPIRES_AT, expiresAt, 'Google OAuth 2.0 access token expiry');
  if (accountEmail) {
    setInternalVaultKey(secretsVault, VAULT_KEY_EMAIL, accountEmail, 'Connected Google account email');
  }
  if (grantedScopes) {
    setInternalVaultKey(secretsVault, VAULT_KEY_SCOPES, grantedScopes, 'Granted Google OAuth scopes');
  }

  const autoBind = await autoBindGoogleCapabilities({ secretsVault, marketplaceManager, auditLogPath });

  logAuditEvent(
    {
      eventType: 'google_oauth_connected',
      services: parsedState.sv || [],
      hasRefreshToken: Boolean(tokenJson.refresh_token),
      boundCount: autoBind.bound.length,
    },
    auditLogPath
  );

  return {
    connected: true,
    accountEmail: accountEmail || null,
    expiresAt,
    scopes: grantedScopes ? grantedScopes.split(/\s+/).filter(Boolean) : [],
    autoBoundCapabilities: autoBind.bound,
  };
}

export async function getValidGoogleAccessToken({ secretsVault, fetchImpl = globalThis.fetch }) {
  const accessToken = getRawVaultKey(secretsVault, VAULT_KEY_ACCESS_TOKEN);
  const expiresAt = getRawVaultKey(secretsVault, VAULT_KEY_EXPIRES_AT);
  const isFresh = accessToken && (!expiresAt || Date.parse(expiresAt) - Date.now() > 60_000);
  if (isFresh) return accessToken;

  const refreshToken = getRawVaultKey(secretsVault, VAULT_KEY_REFRESH_TOKEN);
  const cfg = resolveGoogleOAuthConfig(secretsVault);
  if (!refreshToken || !cfg.configured) return accessToken || null;

  const res = await fetchImpl(GOOGLE_OFFICIAL_URLS.token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }).toString(),
    signal: AbortSignal.timeout(10000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.access_token) return null;

  const nextExpiry = new Date(Date.now() + (Number(data.expires_in) || 3600) * 1000).toISOString();
  setInternalVaultKey(secretsVault, VAULT_KEY_ACCESS_TOKEN, data.access_token, 'Google OAuth 2.0 access token');
  setInternalVaultKey(secretsVault, VAULT_KEY_EXPIRES_AT, nextExpiry, 'Google OAuth 2.0 access token expiry');
  return data.access_token;
}

export async function disconnectGoogleOAuth({ secretsVault, fetchImpl = globalThis.fetch, auditLogPath = 'logs/audit.jsonl' }) {
  const token = getRawVaultKey(secretsVault, VAULT_KEY_REFRESH_TOKEN) || getRawVaultKey(secretsVault, VAULT_KEY_ACCESS_TOKEN);
  if (token) {
    try {
      await fetchImpl(GOOGLE_OFFICIAL_URLS.revoke, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token }).toString(),
        signal: AbortSignal.timeout(6000),
      });
    } catch {
      // still clear locally
    }
  }
  for (const keyName of [
    VAULT_KEY_ACCESS_TOKEN,
    VAULT_KEY_REFRESH_TOKEN,
    VAULT_KEY_EXPIRES_AT,
    VAULT_KEY_EMAIL,
    VAULT_KEY_SCOPES,
  ]) {
    secretsVault?.deleteApiKey?.(keyName);
  }
  logAuditEvent({ eventType: 'google_oauth_disconnected' }, auditLogPath);
  return { ok: true, disconnected: true };
}

export function getGoogleOAuthStatus({ secretsVault, marketplaceManager, redirectUri }) {
  const cfg = resolveGoogleOAuthConfig(secretsVault);
  const accessToken = getRawVaultKey(secretsVault, VAULT_KEY_ACCESS_TOKEN);
  const refreshToken = getRawVaultKey(secretsVault, VAULT_KEY_REFRESH_TOKEN);
  const expiresAt = getRawVaultKey(secretsVault, VAULT_KEY_EXPIRES_AT) || null;
  const accountEmail = getRawVaultKey(secretsVault, VAULT_KEY_EMAIL) || null;
  const scopeStr = getRawVaultKey(secretsVault, VAULT_KEY_SCOPES);
  const scopes = scopeStr ? scopeStr.split(/\s+/).filter(Boolean) : [];
  const connected = Boolean(accessToken || refreshToken);

  const installed = marketplaceManager?.listInstalled?.() || [];
  const googleCapabilities = installed.filter(isGoogleCapability).map((cap) => ({
    id: cap.id,
    name: cap.name,
    type: cap.capabilityType,
    status: cap.status,
    connected: connected && (cap.permissions?.boundKeys || []).includes(VAULT_KEY_ACCESS_TOKEN)
      || (secretsVault?.listApiKeys?.().find((k) => k.keyName === VAULT_KEY_ACCESS_TOKEN)?.boundCapabilities || []).includes(cap.id),
  }));

  const missingEnv = [];
  if (!cfg.clientId) missingEnv.push('GOOGLE_CLIENT_ID');
  if (!cfg.clientSecret) missingEnv.push('GOOGLE_CLIENT_SECRET');

  const alternateRedirectUris = [];
  try {
    const ru = new URL(redirectUri);
    if (ru.hostname === '127.0.0.1') {
      alternateRedirectUris.push(redirectUri.replace('://127.0.0.1', '://localhost'));
    } else if (ru.hostname === 'localhost') {
      alternateRedirectUris.push(redirectUri.replace('://localhost', '://127.0.0.1'));
    }
  } catch {
    // ignore malformed redirectUri
  }

  return {
    configured: cfg.configured,
    source: cfg.source,
    clientIdMasked: maskClientId(cfg.clientId),
    connected,
    hasRefreshToken: Boolean(refreshToken),
    accountEmail,
    expiresAt,
    scopes,
    redirectUri,
    alternateRedirectUris,
    missingEnv,
    services: Object.entries(GOOGLE_SERVICE_SCOPES).map(([id, meta]) => ({
      id,
      label: meta.label,
      scopes: meta.scopes,
    })),
    googleCapabilities,
    officialUrls: {
      credentialsConsole: GOOGLE_OFFICIAL_URLS.credentialsConsole,
      consentScreen: GOOGLE_OFFICIAL_URLS.consentScreen,
      apiLibrary: GOOGLE_OFFICIAL_URLS.apiLibrary,
    },
  };
}
