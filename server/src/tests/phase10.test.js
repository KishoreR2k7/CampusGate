import request from 'supertest';
import { createApp } from '../app.js';
import { pool } from '../db/pool.js';
import { buildRuns } from '../services/batchingService.js';
import {
  DEFAULT_ECONOMICS_CONFIG,
  breakEvenParcels,
  exactBreakEvenParcels,
  monthly,
  perOrder,
} from '../services/economicsService.js';

const app = createApp();
let adminToken = '';
let opsToken = '';
let warden1Token = '';
let createdCampusId = null;
let createdWardenId = null;

beforeAll(async () => {
  const aRes = await request(app)
    .post('/api/auth/login')
    .send({ email: 'admin@demo.com', password: 'demo1234' });
  expect(aRes.status).toBe(200);
  adminToken = aRes.body.accessToken;

  const oRes = await request(app)
    .post('/api/auth/login')
    .send({ email: 'ops@demo.com', password: 'demo1234' });
  expect(oRes.status).toBe(200);
  opsToken = oRes.body.accessToken;

  const wRes = await request(app)
    .post('/api/auth/login')
    .send({ email: 'warden@demo.com', password: 'demo1234' });
  warden1Token = wRes.body.accessToken;
});

afterAll(async () => {
  // Restore defaults & cleanup temp campus/warden
  if (createdWardenId) {
    await pool.query(`DELETE FROM users WHERE id = ?`, [createdWardenId]);
  }
  if (createdCampusId) {
    await pool.query(`DELETE FROM campuses WHERE id = ?`, [createdCampusId]);
  }
  await pool.query(`DELETE FROM economics_config WHERE campus_id = 1`);
  await pool.query(
    `UPDATE economics_config
     SET basket_avg = 150.00, platform_fee_net = 14.90, commission_pct = 15.00,
         rider_cost_per_run = 100.00, desk_cost_per_order = 2.50, nudge_discount = 10.00
     WHERE campus_id IS NULL`
  );
  await pool.query(
    `UPDATE combo_legs cl
     INNER JOIN orders o ON o.id = cl.order_id
     SET cl.run_id = NULL, cl.ready_by = NULL, cl.prep_start_at = NULL, cl.status = 'pending'
     WHERE o.window_instance_id = 1`
  );
  await pool.query(`DELETE FROM alerts WHERE order_id IN (SELECT id FROM orders WHERE window_instance_id = 1)`);
  await pool.query(`DELETE FROM runs WHERE window_instance_id = 1`);
  await pool.query(`UPDATE orders SET status = 'paid' WHERE window_instance_id = 1`);
  await pool.query(`UPDATE window_instances SET status = 'open' WHERE id = 1`);
  await pool.end();
});

describe('Phase 10: Unit Economics Engine (shared/economics.js)', () => {
  test('matches blueprint numbers exactly: n=8 -> Rs 12.40, n=4 -> Rs -0.10, n=5 -> Rs 4.90', () => {
    const u8 = perOrder(DEFAULT_ECONOMICS_CONFIG, 8);
    expect(u8.revenue).toBe(37.4);
    expect(u8.riderCost).toBe(12.5);
    expect(u8.deskCost).toBe(2.5);
    expect(u8.discount).toBe(10);
    expect(u8.contribution).toBe(12.4);

    const u4 = perOrder(DEFAULT_ECONOMICS_CONFIG, 4);
    expect(u4.riderCost).toBe(25);
    expect(u4.contribution).toBe(-0.1);

    const u5 = perOrder(DEFAULT_ECONOMICS_CONFIG, 5);
    expect(u5.riderCost).toBe(20);
    expect(u5.contribution).toBe(4.9);

    expect(breakEvenParcels(DEFAULT_ECONOMICS_CONFIG)).toBe(5);
    expect(exactBreakEvenParcels(DEFAULT_ECONOMICS_CONFIG)).toBe(4.02);

    const m = monthly(DEFAULT_ECONOMICS_CONFIG, 150, 26, 8);
    expect(m.totalOrders).toBe(3900);
    expect(m.monthlyContribution).toBe(48360);
    expect(m.per25CampusesContribution).toBe(1209000);
  });
});

describe('Phase 10: Ops Windows, Metrics, Runs & Economics Config', () => {
  test('GET /api/ops/windows, /metrics, /runs, and PUT /economics-config work with RBAC', async () => {
    // Non-ops (warden) gets 403
    const forbidden = await request(app)
      .get('/api/ops/windows')
      .set('Authorization', `Bearer ${warden1Token}`);
    expect(forbidden.status).toBe(403);

    await buildRuns(1);

    const winRes = await request(app)
      .get('/api/ops/windows')
      .set('Authorization', `Bearer ${opsToken}`);
    expect(winRes.status).toBe(200);
    expect(winRes.body.windows.length).toBeGreaterThanOrEqual(1);

    const metRes = await request(app)
      .get('/api/ops/windows/1/metrics')
      .set('Authorization', `Bearer ${opsToken}`);
    expect(metRes.status).toBe(200);
    expect(metRes.body.orders).toBe(150);
    expect(metRes.body.runs.confirmed).toBeGreaterThan(0);
    expect(metRes.body.avgParcelsPerRun).toBeGreaterThanOrEqual(4);
    expect(metRes.body.fillPct).toBe(100);

    const runsRes = await request(app)
      .get('/api/ops/windows/1/runs')
      .set('Authorization', `Bearer ${opsToken}`);
    expect(runsRes.status).toBe(200);
    expect(runsRes.body.runs.length).toBeGreaterThan(0);
    expect(runsRes.body.runs[0].stops.length).toBeGreaterThan(0);
    expect(runsRes.body.runs[0].parcels.length).toBeGreaterThan(0);

    const cfgUpd = await request(app)
      .put('/api/ops/economics-config')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ rider_cost_per_run: 96 });
    expect(cfgUpd.status).toBe(200);
    expect(cfgUpd.body.config.rider_cost_per_run).toBe(96);
  });
});

describe('Phase 10: Admin A1-A4 & Cross-Campus Isolation', () => {
  test('only super_admin accesses /api/admin/* and cannot disable/demote last super_admin', async () => {
    const opsDenied = await request(app)
      .get('/api/admin/campuses')
      .set('Authorization', `Bearer ${opsToken}`);
    expect(opsDenied.status).toBe(403);

    const usersRes = await request(app)
      .get('/api/admin/users?role=super_admin')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(usersRes.status).toBe(200);
    const adminUser = usersRes.body.users[0];

    const lastAdminDisable = await request(app)
      .put(`/api/admin/users/${adminUser.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'disabled' });
    expect(lastAdminDisable.status).toBe(409);
    expect(lastAdminDisable.body.error.code).toBe('LAST_SUPER_ADMIN');
  });

  test('Admin creates second campus + warden for it; second warden gets 403 on campus 1 data', async () => {
    // A1: create second campus
    const cRes = await request(app)
      .post('/api/admin/campuses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'PSG Tech Demo Campus',
        city: 'Coimbatore',
        gateName: 'Peelamedu Main Gate',
        gateLat: 11.0247,
        gateLng: 77.0028,
        blocks: ['Nehru Block'],
      });
    expect(cRes.status).toBe(201);
    createdCampusId = cRes.body.campus.id;

    // A2: create warden scoped to second campus
    const uRes = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'PSG Warden',
        email: 'warden.psg@demo.com',
        password: 'demo1234',
        role: 'warden',
        campusId: createdCampusId,
      });
    expect(uRes.status).toBe(201);
    createdWardenId = uRes.body.user.id;

    // Login as second campus warden and prove strict isolation from campus 1
    const w2Login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'warden.psg@demo.com', password: 'demo1234' });
    expect(w2Login.status).toBe(200);
    const w2Token = w2Login.body.accessToken;

    const crossCampus = await request(app)
      .get('/api/warden/1/tonight')
      .set('Authorization', `Bearer ${w2Token}`);
    expect(crossCampus.status).toBe(403);

    const ownCampus = await request(app)
      .get(`/api/warden/${createdCampusId}/tonight`)
      .set('Authorization', `Bearer ${w2Token}`);
    expect(ownCampus.status).toBe(200);
    expect(ownCampus.body.campusId).toBe(createdCampusId);
  });

  test('A3 MCP import & edit prep time, plus A4 Audit Logs with diff filters', async () => {
    const impRes = await request(app)
      .post('/api/admin/restaurants/import-mcp')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ query: '' });
    expect(impRes.status).toBe(200);
    expect(impRes.body.source).toBe('mock');
    expect(impRes.body.totalFetched).toBeGreaterThanOrEqual(10);

    const updRest = await request(app)
      .put('/api/admin/restaurants/1')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ avgPrepMin: 16 });
    expect(updRest.status).toBe(200);
    expect(updRest.body.restaurant.avgPrepMin).toBe(16);

    const auditRes = await request(app)
      .get('/api/admin/audit-logs?entity=campuses')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.logs.length).toBeGreaterThan(0);
    expect(auditRes.body.logs[0].afterJson).toBeTruthy();
  });
});
