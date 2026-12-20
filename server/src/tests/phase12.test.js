import request from 'supertest';
import { createApp } from '../app.js';
import { runCaptainChat } from '../captain/llm.js';
import { pool } from '../db/pool.js';
import { clearDemoClock } from '../utils/demoClock.js';

const app = createApp();
let adminToken = '';
let opsToken = '';
let wardenToken = '';
let karthikToken = '';

beforeAll(async () => {
  const [aRes, oRes, wRes, kRes] = await Promise.all([
    request(app).post('/api/auth/login').send({ email: 'admin@demo.com', password: 'demo1234' }),
    request(app).post('/api/auth/login').send({ email: 'ops@demo.com', password: 'demo1234' }),
    request(app).post('/api/auth/login').send({ email: 'warden@demo.com', password: 'demo1234' }),
    request(app).post('/api/auth/student/otp/verify').send({ phone: '+919840100001', otp: '123456' }),
  ]);
  adminToken = aRes.body.accessToken;
  opsToken = oRes.body.accessToken;
  wardenToken = wRes.body.accessToken;
  karthikToken = kRes.body.accessToken;
});

afterAll(async () => {
  clearDemoClock();
  process.env.DEMO_MODE = 'true';
  await request(app)
    .post('/api/demo/reset')
    .set('Authorization', `Bearer ${adminToken}`);
  await pool.end();
});

describe('Phase 12 - Demo controls, RBAC/DEMO_MODE guard, and edge cases', () => {
  test('POST /api/demo/* enforces super_admin role and refuses when DEMO_MODE=false', async () => {
    const opsDenied = await request(app)
      .post('/api/demo/clock')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ minutesBeforeWindow: 38 });
    expect(opsDenied.status).toBe(403);

    const studentDenied = await request(app)
      .post('/api/demo/reset')
      .set('Authorization', `Bearer ${karthikToken}`);
    expect(studentDenied.status).toBe(403);

    process.env.DEMO_MODE = 'false';
    const disabledRes = await request(app)
      .post('/api/demo/reset')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(disabledRes.status).toBe(403);
    expect(disabledRes.body.error.code).toBe('DEMO_MODE_DISABLED');
    process.env.DEMO_MODE = 'true';
  });

  test('Demo clock "38 min before window", build-runs, jump-karthik, trigger-uncollected & reset work end-to-end', async () => {
    const clockRes = await request(app)
      .post('/api/demo/clock')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ minutesBeforeWindow: 38 });
    expect(clockRes.status).toBe(200);
    expect(clockRes.body.clock.active).toBe(true);
    expect(clockRes.body.windowSummary.window.secondsToStart).toBeGreaterThanOrEqual(37 * 60);
    expect(clockRes.body.windowSummary.window.secondsToStart).toBeLessThanOrEqual(38 * 60);

    // Build runs & jump Karthik to at_gate
    const buildRes = await request(app)
      .post('/api/demo/build-runs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(buildRes.status).toBe(200);
    expect(buildRes.body.confirmedRuns).toBeGreaterThan(0);

    const jumpRes = await request(app)
      .post('/api/demo/jump-karthik')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(jumpRes.status).toBe(200);
    expect(jumpRes.body.status).toBe('at_gate');

    // Trigger 15m uncollected + 20m second reminder
    const trigRes = await request(app)
      .post('/api/demo/trigger-uncollected')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ orderId: jumpRes.body.orderId, minutesAgo: 21 });
    expect(trigRes.status).toBe(200);
    expect(trigRes.body.markedUncollectedIds).toContain(jumpRes.body.orderId);
    expect(trigRes.body.secondRemindedIds).toContain(jumpRes.body.orderId);

    // Student S8 track shows Gate Locker message, shelfNo & reminded20m
    const trackRes = await request(app)
      .get(`/api/orders/${jumpRes.body.orderId}/track`)
      .set('Authorization', `Bearer ${karthikToken}`);
    expect(trackRes.status).toBe(200);
    expect(trackRes.body.status).toBe('uncollected');
    expect(trackRes.body.lockerMessage).toMatch(/Gate Locker/i);
    expect(trackRes.body.reminded20m).toBe(true);

    // Missing item reported from S8 shows in Ops & Warden alerts (no items leaked to Warden)
    const missRes = await request(app)
      .post(`/api/orders/${jumpRes.body.orderId}/missing-item`)
      .set('Authorization', `Bearer ${karthikToken}`)
      .send({});
    expect(missRes.status).toBe(201);

    const opsAlertsRes = await request(app)
      .get('/api/ops/alerts?type=missing_item')
      .set('Authorization', `Bearer ${opsToken}`);
    expect(opsAlertsRes.status).toBe(200);
    expect(opsAlertsRes.body.alerts.some((a) => a.orderId === jumpRes.body.orderId)).toBe(true);

    const wardenAlertsRes = await request(app)
      .get('/api/warden/1/alerts')
      .set('Authorization', `Bearer ${wardenToken}`);
    expect(wardenAlertsRes.status).toBe(200);
    const wAlert = wardenAlertsRes.body.alerts.find(
      (a) => a.orderId === jumpRes.body.orderId && a.type === 'missing_item'
    );
    expect(wAlert).toBeTruthy();
    expect(JSON.stringify(wAlert).toLowerCase()).not.toContain('biryani');

    // Reset restores clean baseline
    const resetRes = await request(app)
      .post('/api/demo/reset')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.clock.active).toBe(false);
  });

  test('Edge cases: >1.5 km combo quote returns alternatives; past-cutoff checkout suggests nextWindow; Captain suggests nearby alternative', async () => {
    // >1.5 km combo (restaurant 1 in Cluster 1 + restaurant 8 in Cluster 3)
    const quoteRes = await request(app)
      .post('/api/cart/combo/quote')
      .set('Authorization', `Bearer ${karthikToken}`)
      .send({
        items: [
          { restaurantId: 1, itemId: 1, qty: 1 },
          { restaurantId: 8, itemId: 71, qty: 1 },
        ],
      });
    expect(quoteRes.status).toBe(200);
    expect(quoteRes.body.combo_run.eligible).toBe(false);
    expect(quoteRes.body.alternatives.length).toBeGreaterThan(0);

    // Order after cut-off -> 409 WINDOW_CUTOFF_PASSED with nextWindow suggestion
    const clockPast = await request(app)
      .post('/api/demo/clock')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ pastCutoff: true });
    expect(clockPast.status).toBe(200);

    const slotsRes = await request(app)
      .get('/api/campus/1/windows/slots')
      .set('Authorization', `Bearer ${karthikToken}`);
    const closedSlot = slotsRes.body.slots.find((s) => !s.eligible);
    expect(closedSlot).toBeTruthy();

    const failOrder = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${karthikToken}`)
      .send({
        mode: 'window',
        windowInstanceId: closedSlot.id,
        items: [{ restaurantId: 1, itemId: 1, qty: 1 }],
      });
    expect(failOrder.status).toBe(409);
    expect(failOrder.body.error.code).toBe('WINDOW_CUTOFF_PASSED');
    expect(failOrder.body.error.details.nextWindow).toBeTruthy();

    await request(app)
      .post('/api/demo/clock')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reset: true });

    // Captain warns & suggests nearby Cluster 1 alternatives when naming far-apart restaurants
    const capRes = await runCaptainChat({
      campusId: 1,
      campusName: 'BIT Sathy (Demo)',
      userLanguage: 'en',
      message: 'Annapoorna + Dindigul Venu Biryani under Rs 250',
      providerOverride: 'none',
    });
    expect(capRes.message).toMatch(/1\.5 km/i);
    expect(capRes.combos.length).toBeGreaterThan(0);
  });
});
