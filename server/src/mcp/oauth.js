import crypto from 'node:crypto';
import {
  auth,
  discoverOAuthServerInfo,
  exchangeAuthorization,
  refreshAuthorization,
  registerClient,
  startAuthorization,
} from '@modelcontextprotocol/sdk/client/auth.js';
import { pool } from '../db/pool.js';
import { env } from '../config/env.js';
import { decryptTokenValue, encryptTokenValue } from './crypto.js';

export const DEFAULT_MCP_PROVIDER_KEY = 'swiggy_food';
const DEFAULT_OAUTH_SCOPE = 'mcp:tools';

function safeJsonParse(raw) {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function decryptJsonOrPlain(raw) {
  if (!raw) return null;
  if (String(raw).startsWith('v1:')) {
    return safeJsonParse(decryptTokenValue(raw));
  }
  return safeJsonParse(raw);
}

export class DbOAuthProvider {
  constructor({
    provider = DEFAULT_MCP_PROVIDER_KEY,
    actorUserId = null,
    serverUrl = env.swiggyMcpUrl,
    callbackUrl = env.swiggyMcpCallbackUrl,
    db = pool,
    scope = DEFAULT_OAUTH_SCOPE,
  } = {}) {
    this.provider = provider;
    this.actorUserId = actorUserId;
    this.serverUrl = serverUrl;
    this.callbackUrl = callbackUrl;
    this.db = db;
    this.scope = scope;
    this.lastAuthorizationUrl = null;
    this._pendingState = null;
  }

  get redirectUrl() {
    return this.callbackUrl;
  }

  get clientMetadata() {
    return {
      client_name: 'Swiggy Campus Gate',
      redirect_uris: [this.callbackUrl],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: this.scope,
    };
  }

  async _getRow() {
    const [rows] = await this.db.query(
      'SELECT * FROM mcp_tokens WHERE provider = ? LIMIT 1',
      [this.provider]
    );
    return rows[0] || null;
  }

  async state() {
    if (!this._pendingState) {
      this._pendingState = crypto.randomBytes(24).toString('hex');
    }
    await this.db.query(
      `INSERT INTO mcp_tokens (provider, oauth_state, connected_by)
       VALUES (?, ?, ?)
       ON CONFLICT (provider) DO UPDATE SET
         oauth_state = EXCLUDED.oauth_state,
         connected_by = COALESCE(EXCLUDED.connected_by, mcp_tokens.connected_by)`,
      [this.provider, this._pendingState, this.actorUserId]
    );
    return this._pendingState;
  }

  async clientInformation() {
    const row = await this._getRow();
    return decryptJsonOrPlain(row?.client_info_json) || undefined;
  }

  async saveClientInformation(clientInformation) {
    const encrypted = encryptTokenValue(JSON.stringify(clientInformation));
    await this.db.query(
      `INSERT INTO mcp_tokens (provider, client_info_json, connected_by)
       VALUES (?, ?, ?)
       ON CONFLICT (provider) DO UPDATE SET
         client_info_json = EXCLUDED.client_info_json,
         connected_by = COALESCE(EXCLUDED.connected_by, mcp_tokens.connected_by)`,
      [this.provider, encrypted, this.actorUserId]
    );
  }

  async discoveryState() {
    const row = await this._getRow();
    return safeJsonParse(row?.discovery_json) || undefined;
  }

  async saveDiscoveryState(state) {
    await this.db.query(
      `INSERT INTO mcp_tokens (provider, discovery_json)
       VALUES (?, ?)
       ON CONFLICT (provider) DO UPDATE SET
         discovery_json = EXCLUDED.discovery_json`,
      [this.provider, JSON.stringify(state)]
    );
  }

  async saveCodeVerifier(codeVerifier) {
    const enc = encryptTokenValue(codeVerifier);
    await this.db.query(
      `INSERT INTO mcp_tokens (provider, code_verifier_enc, oauth_state, connected_by)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (provider) DO UPDATE SET
         code_verifier_enc = EXCLUDED.code_verifier_enc,
         oauth_state = COALESCE(EXCLUDED.oauth_state, mcp_tokens.oauth_state),
         connected_by = COALESCE(EXCLUDED.connected_by, mcp_tokens.connected_by)`,
      [this.provider, enc, this._pendingState, this.actorUserId]
    );
  }

  async codeVerifier() {
    const row = await this._getRow();
    if (!row?.code_verifier_enc) {
      throw new Error('Missing PKCE code verifier in mcp_tokens');
    }
    return decryptTokenValue(row.code_verifier_enc);
  }

  async tokens() {
    const row = await this._getRow();
    if (!row?.access_token_enc) {
      return undefined;
    }

    const accessToken = decryptTokenValue(row.access_token_enc);
    const refreshToken = row.refresh_token_enc
      ? decryptTokenValue(row.refresh_token_enc)
      : undefined;

    const expiresIn = row.expires_at
      ? Math.max(0, Math.floor((new Date(row.expires_at).getTime() - Date.now()) / 1000))
      : undefined;

    return {
      access_token: accessToken,
      refresh_token: refreshToken,
      token_type: row.token_type || 'Bearer',
      scope: row.scope || undefined,
      ...(expiresIn !== undefined ? { expires_in: expiresIn } : {}),
    };
  }

  async saveTokens(tokens) {
    const existing = await this._getRow();
    const accessEnc = encryptTokenValue(tokens.access_token);
    const refreshEnc = tokens.refresh_token
      ? encryptTokenValue(tokens.refresh_token)
      : existing?.refresh_token_enc || null;

    const expiresAt =
      tokens.expires_in !== undefined && tokens.expires_in !== null
        ? new Date(Date.now() + Number(tokens.expires_in) * 1000)
        : null;

    await this.db.query(
      `INSERT INTO mcp_tokens (
         provider, access_token_enc, refresh_token_enc, token_type, scope, expires_at,
         code_verifier_enc, oauth_state, connected_by
       )
       VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?)
       ON CONFLICT (provider) DO UPDATE SET
         access_token_enc = EXCLUDED.access_token_enc,
         refresh_token_enc = EXCLUDED.refresh_token_enc,
         token_type = EXCLUDED.token_type,
         scope = COALESCE(EXCLUDED.scope, mcp_tokens.scope),
         expires_at = EXCLUDED.expires_at,
         code_verifier_enc = NULL,
         oauth_state = NULL,
         connected_by = COALESCE(EXCLUDED.connected_by, mcp_tokens.connected_by)`,
      [
        this.provider,
        accessEnc,
        refreshEnc,
        tokens.token_type || 'Bearer',
        tokens.scope || this.scope,
        expiresAt,
        this.actorUserId,
      ]
    );
  }

  async redirectToAuthorization(authorizationUrl) {
    this.lastAuthorizationUrl = authorizationUrl.toString();
  }

  async invalidateCredentials(scope) {
    if (scope === 'all') {
      await this.db.query('DELETE FROM mcp_tokens WHERE provider = ?', [this.provider]);
      return;
    }
    if (scope === 'client') {
      await this.db.query('UPDATE mcp_tokens SET client_info_json = NULL WHERE provider = ?', [
        this.provider,
      ]);
      return;
    }
    if (scope === 'tokens') {
      await this.db.query(
        'UPDATE mcp_tokens SET access_token_enc = NULL, refresh_token_enc = NULL, expires_at = NULL WHERE provider = ?',
        [this.provider]
      );
      return;
    }
    if (scope === 'verifier') {
      await this.db.query(
        'UPDATE mcp_tokens SET code_verifier_enc = NULL, oauth_state = NULL WHERE provider = ?',
        [this.provider]
      );
      return;
    }
    if (scope === 'discovery') {
      await this.db.query('UPDATE mcp_tokens SET discovery_json = NULL WHERE provider = ?', [
        this.provider,
      ]);
    }
  }
}

const defaultSdkOps = {
  discoverOAuthServerInfo,
  registerClient,
  startAuthorization,
  exchangeAuthorization,
  refreshAuthorization,
  auth,
};

export async function beginMcpConnect({
  userId = null,
  serverUrl = env.swiggyMcpUrl,
  callbackUrl = env.swiggyMcpCallbackUrl,
  db = pool,
  fetchFn = undefined,
  sdkOps = defaultSdkOps,
} = {}) {
  const provider = new DbOAuthProvider({
    actorUserId: userId,
    serverUrl,
    callbackUrl,
    db,
  });

  const discovery =
    (await provider.discoveryState()) ||
    (await sdkOps.discoverOAuthServerInfo(serverUrl, { fetchFn }));
  await provider.saveDiscoveryState(discovery);

  let clientInformation = await provider.clientInformation();
  if (!clientInformation) {
    clientInformation = await sdkOps.registerClient(discovery.authorizationServerUrl, {
      metadata: discovery.authorizationServerMetadata,
      clientMetadata: provider.clientMetadata,
      scope: provider.scope,
      fetchFn,
    });
    await provider.saveClientInformation(clientInformation);
  }

  const state = await provider.state();
  const resource = discovery.resourceMetadata?.resource || serverUrl;

  const { authorizationUrl, codeVerifier } = await sdkOps.startAuthorization(
    discovery.authorizationServerUrl,
    {
      metadata: discovery.authorizationServerMetadata,
      clientInformation,
      redirectUrl: provider.redirectUrl,
      scope: provider.scope,
      state,
      resource,
    }
  );

  await provider.saveCodeVerifier(codeVerifier);

  return {
    authorizationUrl: authorizationUrl.toString(),
    state,
    codeChallenge: authorizationUrl.searchParams.get('code_challenge'),
    codeChallengeMethod: authorizationUrl.searchParams.get('code_challenge_method'),
    redirectUri: provider.redirectUrl,
  };
}

export async function completeMcpCallback({
  code,
  state,
  serverUrl = env.swiggyMcpUrl,
  callbackUrl = env.swiggyMcpCallbackUrl,
  db = pool,
  fetchFn = undefined,
  sdkOps = defaultSdkOps,
} = {}) {
  if (!code || !state) {
    const err = new Error('Missing authorization code or state');
    err.statusCode = 400;
    err.code = 'MISSING_OAUTH_PARAMS';
    throw err;
  }

  const provider = new DbOAuthProvider({
    serverUrl,
    callbackUrl,
    db,
  });

  const row = await provider._getRow();
  if (!row?.oauth_state || !row?.code_verifier_enc) {
    const err = new Error('No pending OAuth PKCE session found');
    err.statusCode = 400;
    err.code = 'INVALID_OAUTH_STATE';
    throw err;
  }

  const expected = Buffer.from(String(row.oauth_state), 'utf8');
  const actual = Buffer.from(String(state), 'utf8');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    const err = new Error('OAuth state mismatch');
    err.statusCode = 400;
    err.code = 'INVALID_OAUTH_STATE';
    throw err;
  }

  const discovery =
    (await provider.discoveryState()) ||
    (await sdkOps.discoverOAuthServerInfo(serverUrl, { fetchFn }));
  const clientInformation = await provider.clientInformation();
  if (!clientInformation) {
    const err = new Error('OAuth client registration not found');
    err.statusCode = 400;
    err.code = 'MISSING_OAUTH_CLIENT';
    throw err;
  }

  const codeVerifier = await provider.codeVerifier();
  const resource = discovery.resourceMetadata?.resource || serverUrl;

  const tokens = await sdkOps.exchangeAuthorization(discovery.authorizationServerUrl, {
    metadata: discovery.authorizationServerMetadata,
    clientInformation,
    authorizationCode: code,
    codeVerifier,
    redirectUri: provider.redirectUrl,
    resource,
    fetchFn,
  });

  await provider.saveTokens(tokens);

  const updatedRow = await provider._getRow();
  return {
    connected: true,
    provider: provider.provider,
    scope: updatedRow?.scope || tokens.scope || null,
    expiresAt: updatedRow?.expires_at || null,
    hasRefreshToken: Boolean(updatedRow?.refresh_token_enc),
  };
}

export async function refreshMcpTokensIfNeeded({
  providerKey = DEFAULT_MCP_PROVIDER_KEY,
  serverUrl = env.swiggyMcpUrl,
  callbackUrl = env.swiggyMcpCallbackUrl,
  db = pool,
  forceRefresh = false,
  fetchFn = undefined,
  sdkOps = defaultSdkOps,
} = {}) {
  const provider = new DbOAuthProvider({
    provider: providerKey,
    serverUrl,
    callbackUrl,
    db,
  });

  const row = await provider._getRow();
  if (!row?.access_token_enc) {
    return { connected: false, refreshed: false, tokens: undefined };
  }

  const currentTokens = await provider.tokens();
  const expiresAtMs = row.expires_at ? new Date(row.expires_at).getTime() : null;
  const expiringSoon = expiresAtMs !== null && expiresAtMs - Date.now() <= 60_000;

  if (!forceRefresh && !expiringSoon) {
    return { connected: true, refreshed: false, tokens: currentTokens };
  }

  if (!currentTokens?.refresh_token) {
    if (forceRefresh || (expiresAtMs !== null && expiresAtMs <= Date.now())) {
      return { connected: false, refreshed: false, tokens: undefined };
    }
    return { connected: true, refreshed: false, tokens: currentTokens };
  }

  const discovery =
    (await provider.discoveryState()) ||
    (await sdkOps.discoverOAuthServerInfo(serverUrl, { fetchFn }));
  const clientInformation = await provider.clientInformation();
  if (!clientInformation) {
    return { connected: false, refreshed: false, tokens: undefined };
  }

  const resource = discovery.resourceMetadata?.resource || serverUrl;
  const refreshed = await sdkOps.refreshAuthorization(discovery.authorizationServerUrl, {
    metadata: discovery.authorizationServerMetadata,
    clientInformation,
    refreshToken: currentTokens.refresh_token,
    resource,
    fetchFn,
  });

  await provider.saveTokens(refreshed);
  return {
    connected: true,
    refreshed: true,
    tokens: await provider.tokens(),
  };
}

export async function getMcpConnectionStatus({
  providerKey = DEFAULT_MCP_PROVIDER_KEY,
  db = pool,
} = {}) {
  try {
    const [rows] = await db.query(
      `SELECT provider, scope, expires_at, connected_by, updated_at,
              (access_token_enc IS NOT NULL) AS has_access_token,
              (refresh_token_enc IS NOT NULL) AS has_refresh_token
       FROM mcp_tokens
       WHERE provider = ?
       LIMIT 1`,
      [providerKey]
    );

    const row = rows[0];
    if (!row || !row.has_access_token) {
      return {
        provider: providerKey,
        connected: false,
        hasRefreshToken: false,
        expiresAt: null,
        scope: null,
        updatedAt: null,
      };
    }

    const expiresAt = row.expires_at ? new Date(row.expires_at) : null;
    const isExpired = expiresAt ? expiresAt.getTime() <= Date.now() : false;

    return {
      provider: row.provider,
      connected: !isExpired || Boolean(row.has_refresh_token),
      expired: isExpired,
      hasRefreshToken: Boolean(row.has_refresh_token),
      expiresAt: expiresAt ? expiresAt.toISOString() : null,
      scope: row.scope || null,
      connectedBy: row.connected_by ? Number(row.connected_by) : null,
      updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
    };
  } catch (err) {
    console.warn('[mcp] Failed to inspect mcp_tokens status:', err.message);
    return {
      provider: providerKey,
      connected: false,
      hasRefreshToken: false,
      expiresAt: null,
      scope: null,
      error: err.message,
    };
  }
}
