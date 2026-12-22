import request from 'supertest';
import { env } from '../config/env.js';
import { createApp } from '../app.js';
import { pool } from '../db/pool.js';
import { isOriginAllowed, parseAllowedOrigins } from '../utils/cors.js';

const app = createApp();

afterAll(async () => {
  await pool.end();
});

describe('Cloud Deployment Readiness (Vercel + Render CORS & Cookies)', () => {
  test('parseAllowedOrigins strips trailing slashes and matches wildcard Vercel previews cleanly', () => {
    const allowed = parseAllowedOrigins(
      'https://campus-gate.vercel.app/, https://campus-gate-*.vercel.app/'
    );
    expect(allowed).toEqual([
      'https://campus-gate.vercel.app',
      'https://campus-gate-*.vercel.app',
    ]);

    expect(isOriginAllowed('https://campus-gate.vercel.app', allowed, 'api.onrender.com')).toBe(
      true
    );
    expect(
      isOriginAllowed('https://campus-gate-pr42.vercel.app', allowed, 'api.onrender.com')
    ).toBe(true);
    expect(isOriginAllowed('https://evil.example.com', allowed, 'api.onrender.com')).toBe(false);
    expect(
      isOriginAllowed('http://10.185.235.117:5173', ['http://localhost:5173'], '10.185.235.117:5173')
    ).toBe(true);
  });

  test('sets and clears SameSite=None; Secure refresh cookies on cross-origin HTTPS requests', async () => {
    const originalOrigin = env.clientOrigin;
    env.clientOrigin = 'https://campus-gate.vercel.app';

    try {
      const loginRes = await request(app)
        .post('/api/auth/login')
        .set('Origin', 'https://campus-gate.vercel.app')
        .set('Host', 'campusgate-api.onrender.com')
        .set('X-Forwarded-Host', 'campusgate-api.onrender.com')
        .set('X-Forwarded-Proto', 'https')
        .send({ email: 'warden@demo.com', password: 'demo1234' });

      expect(loginRes.status).toBe(200);
      expect(loginRes.headers['access-control-allow-origin']).toBe(
        'https://campus-gate.vercel.app'
      );

      const cookies = loginRes.headers['set-cookie'] || [];
      const refreshCookie = cookies.find((c) => c.startsWith('cg_refresh='));
      expect(refreshCookie).toBeTruthy();
      expect(refreshCookie).toMatch(/SameSite=None/i);
      expect(refreshCookie).toMatch(/Secure/i);

      const logoutRes = await request(app)
        .post('/api/auth/logout')
        .set('Origin', 'https://campus-gate.vercel.app')
        .set('Host', 'campusgate-api.onrender.com')
        .set('X-Forwarded-Host', 'campusgate-api.onrender.com')
        .set('X-Forwarded-Proto', 'https');

      expect(logoutRes.status).toBe(200);
      const clearCookie = (logoutRes.headers['set-cookie'] || []).find((c) =>
        c.startsWith('cg_refresh=')
      );
      expect(clearCookie).toBeTruthy();
      expect(clearCookie).toMatch(/SameSite=None/i);
      expect(clearCookie).toMatch(/Secure/i);
    } finally {
      env.clientOrigin = originalOrigin;
    }
  });
});
