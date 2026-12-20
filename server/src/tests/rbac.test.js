import request from 'supertest';
import { createApp } from '../app.js';
import { pool } from '../db/pool.js';
import { can } from '../auth/permissions.js';

const app = createApp();

let tokens = {};

beforeAll(async () => {
  // Authenticate seeded demo users via real API endpoints
  const staffAccounts = [
    ['admin', 'admin@demo.com'],
    ['ops', 'ops@demo.com'],
    ['warden', 'warden@demo.com'],
    ['gate_staff', 'gate@demo.com'],
  ];

  for (const [key, email] of staffAccounts) {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email, password: 'demo1234' });
    expect(res.status).toBe(200);
    tokens[key] = res.body.accessToken;
  }

  const otpReq = await request(app)
    .post('/api/auth/student/otp/request')
    .send({ phone: '+919840100001' });
  expect(otpReq.status).toBe(200);
  expect(otpReq.body.otp).toBe('123456');

  const otpVerify = await request(app)
    .post('/api/auth/student/otp/verify')
    .send({ phone: '+919840100001', otp: '123456' });
  expect(otpVerify.status).toBe(200);
  tokens.student = otpVerify.body.accessToken;
});

afterAll(async () => {
  await pool.end();
});

describe('Phase 2 RBAC, Campus Scoping & Audit Tests', () => {
  test('permission helper can() enforces single-source-of-truth rules', () => {
    expect(can({ sub: 1, role: 'super_admin' }, 'campus.manage')).toBe(true);
    expect(can({ sub: 3, role: 'warden' }, 'restaurants.approve')).toBe(true);
    expect(can({ sub: 3, role: 'warden' }, 'order.items.view', { ownerId: 99 })).toBe(false);
    expect(can({ sub: 5, role: 'student' }, 'order.items.view', { ownerId: 5 })).toBe(true);
    expect(can({ sub: 5, role: 'student' }, 'order.items.view', { ownerId: 6 })).toBe(false);
    expect(can({ sub: 4, role: 'gate_staff' }, 'handoff.perform')).toBe(true);
    expect(can({ sub: 4, role: 'gate_staff' }, 'ops.view')).toBe(false);
  });

  test('warden of campus A gets 403 on campus B and 200 on own campus without food items', async () => {
    const forbidden = await request(app)
      .get('/api/warden/parcels?campusId=2')
      .set('Authorization', `Bearer ${tokens.warden}`);
    expect(forbidden.status).toBe(403);

    const allowed = await request(app)
      .get('/api/warden/parcels')
      .set('Authorization', `Bearer ${tokens.warden}`);
    expect(allowed.status).toBe(200);
    expect(allowed.body.campusId).toBe(1);
    expect(Array.isArray(allowed.body.parcels)).toBe(true);
    if (allowed.body.parcels.length > 0) {
      expect(allowed.body.parcels[0]).not.toHaveProperty('name_snapshot');
      expect(allowed.body.parcels[0]).not.toHaveProperty('total');
    }
  });

  test('student gets 403 on /api/warden/* and other staff routes', async () => {
    const resWarden = await request(app)
      .get('/api/warden/parcels')
      .set('Authorization', `Bearer ${tokens.student}`);
    expect(resWarden.status).toBe(403);

    const resGate = await request(app)
      .get('/api/gate/handoffs')
      .set('Authorization', `Bearer ${tokens.student}`);
    expect(resGate.status).toBe(403);

    const resOps = await request(app)
      .get('/api/ops/runs')
      .set('Authorization', `Bearer ${tokens.student}`);
    expect(resOps.status).toBe(403);
  });

  test('student ownOnly middleware blocks accessing another student userId', async () => {
    const own = await request(app)
      .get('/api/student/orders')
      .set('Authorization', `Bearer ${tokens.student}`);
    expect(own.status).toBe(200);

    const other = await request(app)
      .get('/api/student/orders?userId=9999')
      .set('Authorization', `Bearer ${tokens.student}`);
    expect(other.status).toBe(403);
  });

  test('gate_staff cannot call ops or warden or admin routes', async () => {
    const resOps = await request(app)
      .get('/api/ops/runs')
      .set('Authorization', `Bearer ${tokens.gate_staff}`);
    expect(resOps.status).toBe(403);

    const resWarden = await request(app)
      .get('/api/warden/parcels')
      .set('Authorization', `Bearer ${tokens.gate_staff}`);
    expect(resWarden.status).toBe(403);

    const resAdmin = await request(app)
      .get('/api/admin/campuses')
      .set('Authorization', `Bearer ${tokens.gate_staff}`);
    expect(resAdmin.status).toBe(403);
  });

  test('staff login writes an audit_logs entry and refresh token cookie works', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'warden@demo.com', password: 'demo1234' });
    expect(loginRes.status).toBe(200);

    const cookies = loginRes.headers['set-cookie'] || [];
    expect(cookies.some((c) => c.startsWith('cg_refresh=') && c.includes('HttpOnly'))).toBe(true);

    const refreshRes = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', cookies);
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.accessToken).toBeTruthy();

    const [auditRows] = await pool.query(
      `SELECT * FROM audit_logs WHERE action = 'auth.login' ORDER BY id DESC LIMIT 1`
    );
    expect(auditRows.length).toBe(1);
    expect(auditRows[0].actor_role).toBe('warden');
  });
});
