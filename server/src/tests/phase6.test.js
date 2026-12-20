import request from 'supertest';
import { createApp } from '../app.js';
import { pool } from '../db/pool.js';
import { haversine } from '../utils/geo.js';
import { createCaptainToolRunner, MAX_CAPTAIN_TOOL_CALLS } from '../captain/tools.js';
import { extractJsonPayload, runCaptainChat } from '../captain/llm.js';

const app = createApp();
let studentToken = '';
let wardenToken = '';

beforeAll(async () => {
  const sVerify = await request(app)
    .post('/api/auth/student/otp/verify')
    .send({ phone: '+919840100001', otp: '123456' });
  expect(sVerify.status).toBe(200);
  studentToken = sVerify.body.accessToken;

  const wLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'warden@demo.com', password: 'demo1234' });
  expect(wLogin.status).toBe(200);
  wardenToken = wLogin.body.accessToken;
});

afterAll(async () => {
  await pool.query(`UPDATE campus_restaurants SET approved = TRUE WHERE campus_id = 1`);
  await pool.end();
});

describe('Phase 6: Captain tools & guards', () => {
  test('createCaptainToolRunner enforces max 6 tool calls cap', async () => {
    const runner = createCaptainToolRunner({ campusId: 1, maxCalls: 6 });
    for (let i = 0; i < 6; i++) {
      const r = await runner.executeTool('get_window', { campus_id: 1 });
      expect(r.error).toBeUndefined();
    }
    const capped = await runner.executeTool('get_window', { campus_id: 1 });
    expect(capped.error).toMatch(/Tool call limit/i);
    expect(runner.getCallCount()).toBe(MAX_CAPTAIN_TOOL_CALLS);
  });

  test('extractJsonPayload handles fenced markdown JSON cleanly', () => {
    const raw = 'Here is your plan:\n```json\n{"message":"hi","combos":[]}\n```';
    expect(extractJsonPayload(raw)).toEqual({ message: 'hi', combos: [] });
  });
});

describe('Phase 6: POST /api/captain/chat RBAC & Combos', () => {
  test('rejects unauthenticated (401) and non-student staff roles (403)', async () => {
    const unauth = await request(app)
      .post('/api/captain/chat')
      .send({ message: 'Rs 180, biryani + juice' });
    expect(unauth.status).toBe(401);

    const forbidden = await request(app)
      .post('/api/captain/chat')
      .set('Authorization', `Bearer ${wardenToken}`)
      .send({ message: 'Rs 180, biryani + juice' });
    expect(forbidden.status).toBe(403);
  });

  test('"Rs 180, biryani + juice" returns 3 valid 2-restaurant combos within budget & 1.5 km in <10s', async () => {
    const started = Date.now();
    const res = await request(app)
      .post('/api/captain/chat')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ message: 'Rs 180, biryani + juice', history: [] });

    const elapsedMs = Date.now() - started;
    expect(res.status).toBe(200);
    expect(elapsedMs).toBeLessThan(10_000);
    expect(typeof res.body.message).toBe('string');
    expect(res.body.combos).toHaveLength(3);

    const [restRows] = await pool.query(`SELECT id, lat, lng FROM restaurants`);
    const restMap = new Map(restRows.map((r) => [Number(r.id), r]));

    for (const combo of res.body.combos) {
      expect(combo.restaurants).toHaveLength(2);
      expect(combo.total).toBeLessThanOrEqual(180);
      expect(combo.fitsBudget).toBe(true);
      expect(['window', 'combo_run']).toContain(combo.mode);
      expect(combo.items.length).toBeGreaterThanOrEqual(2);

      const itemNames = combo.items.map((it) => it.name.toLowerCase()).join(' | ');
      expect(itemNames).toMatch(/biryani/i);
      expect(itemNames).toMatch(/juice|milk|shake|sarbath|lassi/i);

      const rA = restMap.get(combo.restaurants[0].id);
      const rB = restMap.get(combo.restaurants[1].id);
      expect(haversine(rA.lat, rA.lng, rB.lat, rB.lng)).toBeLessThanOrEqual(1.5);

      // Verify combo items work directly with S5 Cart quote endpoint
      const qRes = await request(app)
        .post('/api/cart/combo/quote')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          items: combo.items.map((it) => ({
            restaurantId: it.restaurantId,
            itemId: it.itemId,
            qty: it.qty,
          })),
        });
      expect(qRes.status).toBe(200);
      expect(qRes.body[combo.mode].total).toBe(combo.total);
    }
  });

  test('handles Tamil chip "Rs 150 la nalla saapadu", "Rs 120 non-veg filling", and veg dinner for 2', async () => {
    const tamilRes = await request(app)
      .post('/api/captain/chat')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ message: 'Rs 150 la nalla saapadu' });
    expect(tamilRes.status).toBe(200);
    expect(/[\u0B80-\u0BFF]/.test(tamilRes.body.message)).toBe(true);
    expect(tamilRes.body.combos.some((c) => c.fitsBudget && c.total <= 150)).toBe(true);

    const nvRes = await request(app)
      .post('/api/captain/chat')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ message: 'Rs 120 non-veg filling' });
    expect(nvRes.status).toBe(200);
    expect(nvRes.body.combos.some((c) => c.fitsBudget && c.total <= 120)).toBe(true);

    const veg2Res = await request(app)
      .post('/api/captain/chat')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ message: 'veg dinner for 2 under Rs 250' });
    expect(veg2Res.status).toBe(200);
    expect(veg2Res.body.combos.some((c) => c.fitsBudget && c.total <= 250)).toBe(true);
  });

  test('handles edge cases: impossible budget, >1.5 km restaurant pair, and unapproved kitchen', async () => {
    // 1. Impossible budget
    const lowBudget = await request(app)
      .post('/api/captain/chat')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ message: 'Rs 30 biryani + juice' });
    expect(lowBudget.status).toBe(200);
    expect(lowBudget.body.combos.length).toBeGreaterThan(0);
    expect(lowBudget.body.combos.every((c) => c.fitsBudget === false)).toBe(true);
    expect(lowBudget.body.message).toMatch(/over|budget|cheapest/i);

    // 2. Two restaurants > 1.5 km apart (Cluster 1 + Cluster 3)
    const tooFar = await request(app)
      .post('/api/captain/chat')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ message: 'Kongu Biryani + Dindigul Venu under Rs 220' });
    expect(tooFar.status).toBe(200);
    expect(tooFar.body.message).toMatch(/1\.5 km|nearby/i);
    expect(tooFar.body.combos.length).toBeGreaterThan(0);

    // 3. Temporarily unapprove #4 and confirm Captain suggests nearby approved alternatives
    await pool.query(
      `UPDATE campus_restaurants SET approved = FALSE WHERE campus_id = 1 AND restaurant_id = 4`
    );
    const unapproved = await request(app)
      .post('/api/captain/chat')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ message: 'Kovai Juice under Rs 180' });
    await pool.query(
      `UPDATE campus_restaurants SET approved = TRUE WHERE campus_id = 1 AND restaurant_id = 4`
    );
    expect(unapproved.status).toBe(200);
    expect(unapproved.body.message).toMatch(/not approved|closed|nearby/i);
    for (const c of unapproved.body.combos) {
      expect(c.restaurants.every((r) => r.id !== 4)).toBe(true);
    }
  });

  test('runCaptainChat timeout guard rejects cleanly when exceeding timeoutMs', async () => {
    await expect(
      runCaptainChat({
        campusId: 1,
        campusName: 'BIT Sathy',
        userLanguage: 'en',
        message: 'Rs 180, biryani + juice',
        timeoutMs: 1,
      })
    ).rejects.toThrow(/timed out/i);
    // Allow any already-dispatched MCP/SQL promise to settle before pool.end()
    await new Promise((r) => setTimeout(r, 400));
  });
});
