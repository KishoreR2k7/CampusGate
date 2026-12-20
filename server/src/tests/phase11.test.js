import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../app.js';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { beginMcpConnect, completeMcpCallback } from '../mcp/oauth.js';

function signDemoToken({ sub, role, campusId = 1, name = 'Test User' }) {
  return jwt.sign({ sub, role, campusId, name }, env.jwtSecret, { expiresIn: '15m' });
}

describe('Phase 11 - MCP OAuth 2.1 + PKCE routes & fallback API integration', () => {
  const app = createApp();
  let opsUser;
  let adminUser;
  let studentUser;

  beforeAll(async () => {
    const [staff] = await pool.query(
      "SELECT id, role, campus_id, name FROM users WHERE role IN ('super_admin', 'ops', 'student') ORDER BY id ASC"
    );
    adminUser = staff.find((u) => u.role === 'super_admin');
    opsUser = staff.find((u) => u.role === 'ops');
    studentUser = staff.find((u) => u.role === 'student');
  });

  afterAll(async () => {
    await pool.query("DELETE FROM mcp_tokens WHERE provider = 'swiggy_food_test'");
    await pool.end();
  });

  test('GET /api/mcp/connect enforces super_admin or ops RBAC', async () => {
    const studentJwt = signDemoToken({
      sub: studentUser.id,
      role: 'student',
      campusId: studentUser.campus_id,
      name: studentUser.name,
    });
    const res = await request(app)
      .get('/api/mcp/connect')
      .set('Authorization', `Bearer ${studentJwt}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toMatch(/FORBIDDEN/);

    const statusDenied = await request(app)
      .get('/api/mcp/status')
      .set('Authorization', `Bearer ${studentJwt}`);
    expect(statusDenied.status).toBe(403);
  });

  test('GET /api/mcp/status works for super_admin and ops', async () => {
    const opsJwt = signDemoToken({
      sub: opsUser.id,
      role: 'ops',
      campusId: opsUser.campus_id,
      name: opsUser.name,
    });
    const res = await request(app)
      .get('/api/mcp/status')
      .set('Authorization', `Bearer ${opsJwt}`);
    expect(res.status).toBe(200);
    expect(res.body.callbackUrl).toBe('http://localhost:4000/api/mcp/callback');
  });

  test('beginMcpConnect & completeMcpCallback persist AES-256-GCM encrypted PKCE tokens in mcp_tokens', async () => {
    const rawVerifier = 'test-pkce-verifier-0123456789abcdef';
    const rawAccess = 'live-swiggy-access-token-secret';
    const rawRefresh = 'live-swiggy-refresh-token-secret';

    const mockSdkOps = {
      async discoverOAuthServerInfo() {
        return {
          authorizationServerUrl: 'https://mcp.swiggy.com/auth',
          authorizationServerMetadata: {
            issuer: 'https://mcp.swiggy.com/auth',
            authorization_endpoint: 'https://mcp.swiggy.com/auth/authorize',
            token_endpoint: 'https://mcp.swiggy.com/auth/token',
          },
          resourceMetadata: { resource: 'https://mcp.swiggy.com' },
        };
      },
      async registerClient() {
        return { client_id: 'campus-gate-client-id' };
      },
      async startAuthorization(_url, { state, redirectUrl }) {
        const authUrl = new URL('https://mcp.swiggy.com/auth/authorize');
        authUrl.searchParams.set('client_id', 'campus-gate-client-id');
        authUrl.searchParams.set('redirect_uri', String(redirectUrl));
        authUrl.searchParams.set('code_challenge', 'mock-s256-challenge');
        authUrl.searchParams.set('code_challenge_method', 'S256');
        authUrl.searchParams.set('state', state);
        return { authorizationUrl: authUrl, codeVerifier: rawVerifier };
      },
      async exchangeAuthorization(_url, { authorizationCode, codeVerifier }) {
        expect(authorizationCode).toBe('auth-code-999');
        expect(codeVerifier).toBe(rawVerifier);
        return {
          access_token: rawAccess,
          refresh_token: rawRefresh,
          token_type: 'Bearer',
          scope: 'mcp:tools',
          expires_in: 3600,
        };
      },
    };

    const connectInfo = await beginMcpConnect({
      userId: adminUser.id,
      sdkOps: mockSdkOps,
    });
    expect(connectInfo.codeChallengeMethod).toBe('S256');
    expect(connectInfo.redirectUri).toBe('http://localhost:4000/api/mcp/callback');

    const [[pendingRow]] = await pool.query(
      "SELECT code_verifier_enc, oauth_state FROM mcp_tokens WHERE provider = 'swiggy_food' LIMIT 1"
    );
    expect(pendingRow.code_verifier_enc).toMatch(/^v1:/);
    expect(pendingRow.code_verifier_enc).not.toContain(rawVerifier);

    const summary = await completeMcpCallback({
      code: 'auth-code-999',
      state: connectInfo.state,
      sdkOps: mockSdkOps,
    });
    expect(summary.connected).toBe(true);
    expect(summary.hasRefreshToken).toBe(true);

    const [[savedRow]] = await pool.query(
      "SELECT access_token_enc, refresh_token_enc, code_verifier_enc FROM mcp_tokens WHERE provider = 'swiggy_food' LIMIT 1"
    );
    expect(savedRow.access_token_enc).toMatch(/^v1:/);
    expect(savedRow.access_token_enc).not.toContain(rawAccess);
    expect(savedRow.refresh_token_enc).toMatch(/^v1:/);
    expect(savedRow.refresh_token_enc).not.toContain(rawRefresh);
    expect(savedRow.code_verifier_enc).toBeNull();

    // Clean up fake test token row so it doesn't interfere with real/mock checks
    await pool.query("DELETE FROM mcp_tokens WHERE provider = 'swiggy_food'");
  });

  test('GET /api/campus/1/restaurants & /menu with MOCK_MCP=false gracefully fall back with demoData=true', async () => {
    const prev = process.env.MOCK_MCP;
    process.env.MOCK_MCP = 'false';

    const studentJwt = signDemoToken({
      sub: studentUser.id,
      role: 'student',
      campusId: studentUser.campus_id,
      name: studentUser.name,
    });

    const listRes = await request(app)
      .get('/api/campus/1/restaurants')
      .set('Authorization', `Bearer ${studentJwt}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.source).toBe('mock_fallback');
    expect(listRes.body.demoData).toBe(true);
    expect(listRes.body.restaurants.length).toBeGreaterThan(0);

    const menuRes = await request(app)
      .get('/api/restaurants/1/menu')
      .set('Authorization', `Bearer ${studentJwt}`);
    expect(menuRes.status).toBe(200);
    expect(menuRes.body.source).toBe('mock_fallback');
    expect(menuRes.body.demoData).toBe(true);
    expect(menuRes.body.items.length).toBeGreaterThan(0);

    process.env.MOCK_MCP = prev ?? 'true';
  });
});
