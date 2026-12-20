import http from 'node:http';
import request from 'supertest';
import { io as ioClient } from 'socket.io-client';
import { createApp } from '../app.js';
import { pool } from '../db/pool.js';
import { initSocket } from '../realtime/socket.js';
import { buildRunRouteAndPrep, planBatchRuns } from '../services/batchingService.js';
import { stopAllSimulators } from '../services/simulationService.js';

const app = createApp();
let httpServer;
let baseUrl = '';
let opsToken = '';
let karthikToken = '';
let priyaToken = '';
const createdOrderIds = [];

function connectSocket(token) {
  return new Promise((resolve, reject) => {
    const client = ioClient(baseUrl, {
      path: '/socket.io',
      auth: { token },
      transports: ['websocket'],
      forceNew: true,
    });
    const timer = setTimeout(() => {
      client.disconnect();
      reject(new Error('Socket connect timeout'));
    }, 3000);
    client.once('connect', () => {
      clearTimeout(timer);
      resolve(client);
    });
    client.once('connect_error', (err) => {
      clearTimeout(timer);
      client.disconnect();
      reject(err);
    });
  });
}

beforeAll(async () => {
  httpServer = http.createServer(app);
  const io = initSocket(httpServer);
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  baseUrl = `http://127.0.0.1:${port}`;
  app.set('io', io);

  const opsRes = await request(app)
    .post('/api/auth/login')
    .send({ email: 'ops@demo.com', password: 'demo1234' });
  expect(opsRes.status).toBe(200);
  opsToken = opsRes.body.accessToken;

  const kRes = await request(app)
    .post('/api/auth/student/otp/verify')
    .send({ phone: '+919840100001', otp: '123456' });
  karthikToken = kRes.body.accessToken;

  const pRes = await request(app)
    .post('/api/auth/student/otp/verify')
    .send({ phone: '+919840100002', otp: '123456' });
  priyaToken = pRes.body.accessToken;
});

afterAll(async () => {
  stopAllSimulators();

  // Clean temp test orders created by fallback test
  if (createdOrderIds.length > 0) {
    await pool.query(`DELETE FROM orders WHERE id IN (?)`, [createdOrderIds]);
  }

  // Restore seeded window_instance 1 cleanly so other suites remain order-independent
  await pool.query(
    `UPDATE combo_legs cl
     INNER JOIN orders o ON o.id = cl.order_id
     SET cl.run_id = NULL, cl.ready_by = NULL, cl.prep_start_at = NULL, cl.status = 'pending'
     WHERE o.window_instance_id = 1`
  );
  await pool.query(`DELETE FROM alerts WHERE order_id IN (SELECT id FROM orders WHERE window_instance_id = 1)`);
  await pool.query(`DELETE FROM runs WHERE window_instance_id = 1`);
  await pool.query(
    `UPDATE orders SET status = 'paid', at_gate_at = NULL, rating = NULL WHERE window_instance_id = 1`
  );
  await pool.query(`UPDATE window_instances SET status = 'open' WHERE id = 1`);

  const io = app.get('io');
  if (io) {
    await new Promise((resolve) => io.close(() => resolve()));
  } else if (httpServer) {
    await new Promise((resolve) => httpServer.close(() => resolve()));
  }
  await pool.end();
});

describe('Phase 8 Pure Batching Engine (steps b-g)', () => {
  const gate = { name: 'Main Security Gate', lat: 11.497, lng: 77.277 };
  const restaurants = [
    { id: 1, name: 'R1', lat: 11.4982, lng: 77.2784, avgPrepMin: 15 },
    { id: 2, name: 'R2', lat: 11.4991, lng: 77.2792, avgPrepMin: 20 },
    { id: 3, name: 'R3', lat: 11.4976, lng: 77.2798, avgPrepMin: 18 },
    { id: 4, name: 'R4', lat: 11.4986, lng: 77.2775, avgPrepMin: 10 },
    { id: 8, name: 'R8 Far', lat: 11.491, lng: 77.2585, avgPrepMin: 22 },
  ];

  test('3 parcels -> single fallback run and 3 fallback orders', () => {
    const legs = [
      { id: 1, orderId: 101, restaurantId: 1 },
      { id: 2, orderId: 102, restaurantId: 1 },
      { id: 3, orderId: 103, restaurantId: 2 },
    ];
    const plan = planBatchRuns({ legs, restaurants, gate, routeStartAt: new Date('2026-12-19T13:35:00Z') });
    expect(plan.runs).toHaveLength(1);
    expect(plan.runs[0].status).toBe('fallback');
    expect(plan.runs[0].parcelCount).toBe(3);
    expect(plan.fallbackOrderIds).toEqual([101, 102, 103]);
    expect(plan.confirmedOrderIds).toHaveLength(0);
  });

  test('9 parcels same restaurant -> 2 runs (8 confirmed + 1 fallback)', () => {
    const legs = Array.from({ length: 9 }, (_, i) => ({
      id: i + 1,
      orderId: 200 + i,
      restaurantId: 1,
    }));
    const plan = planBatchRuns({ legs, restaurants, gate });
    expect(plan.runs).toHaveLength(2);
    expect(plan.runs[0].parcelCount).toBe(8);
    expect(plan.runs[0].status).toBe('confirmed');
    expect(plan.runs[0].riderCost).toBe(100);
    expect(plan.runs[1].parcelCount).toBe(1);
    expect(plan.runs[1].status).toBe('fallback');
  });

  test('route TSP, ETAs (20 km/h + 3 min/stop), and prep_start_at = ready_by - avg_prep_min', () => {
    const restMap = new Map(restaurants.map((r) => [r.id, r]));
    const start = new Date('2026-12-19T13:35:00Z');
    const { routeJson, legTimings } = buildRunRouteAndPrep({
      runLegs: [
        { id: 10, orderId: 1, restaurantId: 1 },
        { id: 11, orderId: 1, restaurantId: 2 },
      ],
      restaurantById: restMap,
      gate,
      routeStartAt: start,
    });

    expect(routeJson.stops).toHaveLength(3); // R1 -> R2 -> Gate
    expect(routeJson.stops[0].type).toBe('restaurant');
    expect(routeJson.stops[2].type).toBe('gate');
    expect(routeJson.estimatedGateEta).toBeTruthy();

    const r1Leg = legTimings.find((l) => l.restaurantId === 1);
    const r2Leg = legTimings.find((l) => l.restaurantId === 2);
    expect(r1Leg.readyBy.getTime() - r1Leg.prepStartAt.getTime()).toBe(15 * 60_000);
    expect(r2Leg.readyBy.getTime() - r2Leg.prepStartAt.getTime()).toBe(20 * 60_000);
  });

  test('separates >1.5 km clusters cleanly and keeps multi-leg order in same run', () => {
    const legs = [
      { id: 1, orderId: 301, restaurantId: 1 },
      { id: 2, orderId: 301, restaurantId: 2 },
      { id: 3, orderId: 302, restaurantId: 1 },
      { id: 4, orderId: 303, restaurantId: 2 },
      { id: 5, orderId: 304, restaurantId: 8 },
      { id: 6, orderId: 305, restaurantId: 8 },
      { id: 7, orderId: 306, restaurantId: 8 },
      { id: 8, orderId: 307, restaurantId: 8 },
    ];
    const plan = planBatchRuns({ legs, restaurants, gate });
    expect(plan.runs).toHaveLength(2);
    expect(plan.runs.every((r) => r.status === 'confirmed')).toBe(true);
    expect(plan.runs[0].parcelCount).toBe(4);
    expect(plan.runs[1].parcelCount).toBe(4);
  });
});

describe('Phase 8 Integration: build-runs, simulate, live socket, track, rating, missing item & fallback', () => {
  test('build-runs on seeded 150 orders creates confirmed runs (4-8 parcels, <=3 restaurants)', async () => {
    const res = await request(app)
      .post('/api/ops/windows/1/build-runs')
      .set('Authorization', `Bearer ${opsToken}`);

    expect(res.status).toBe(200);
    expect(res.body.confirmedRuns).toBeGreaterThan(0);

    const [runs] = await pool.query(`SELECT * FROM runs WHERE window_instance_id = 1`);
    const confirmed = runs.filter((r) => r.status === 'confirmed');
    expect(confirmed.length).toBeGreaterThan(0);

    for (const r of confirmed) {
      expect(r.parcel_count).toBeGreaterThanOrEqual(4);
      expect(r.parcel_count).toBeLessThanOrEqual(8);
      expect(r.restaurant_count).toBeLessThanOrEqual(3);
      expect(Number(r.rider_cost)).toBe(100);
      expect(r.route_json).toBeTruthy();
    }
  });

  test('simulate advances Karthik order to at_gate with live socket order:updated, OTP, QR, collectBy & post-collection actions', async () => {
    // Pick Karthik's batched order in window 1
    const [kOrders] = await pool.query(
      `SELECT o.id FROM orders o
       INNER JOIN users u ON u.id = o.user_id
       WHERE u.phone = '+919840100001' AND o.window_instance_id = 1 AND o.status = 'batched'
       ORDER BY o.id ASC LIMIT 1`
    );
    expect(kOrders.length).toBe(1);
    const orderId = kOrders[0].id;

    // RBAC check: Priya cannot track Karthik's order
    const forbiddenTrack = await request(app)
      .get(`/api/orders/${orderId}/track`)
      .set('Authorization', `Bearer ${priyaToken}`);
    expect(forbiddenTrack.status).toBe(403);

    const karthikSock = await connectSocket(karthikToken);
    const seenStatuses = [];
    const atGatePromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for at_gate event')), 4000);
      karthikSock.on('order:updated', (payload) => {
        if (Number(payload.orderId) === Number(orderId)) {
          seenStatuses.push(payload.stage || payload.status);
          if (payload.status === 'at_gate') {
            clearTimeout(timer);
            resolve(payload);
          }
        }
      });
    });

    try {
      const simRes = await request(app)
        .post('/api/ops/windows/1/simulate')
        .set('Authorization', `Bearer ${opsToken}`)
        .send({ speed: 50 }); // ~60ms per step
      expect(simRes.status).toBe(202);

      const atGateEvt = await atGatePromise;
      expect(atGateEvt.collectBy).toBeTruthy();
      expect(seenStatuses).toContain('at_gate');

      const trackRes = await request(app)
        .get(`/api/orders/${orderId}/track`)
        .set('Authorization', `Bearer ${karthikToken}`);
      expect(trackRes.status).toBe(200);
      expect(trackRes.body.status).toBe('at_gate');
      expect(trackRes.body.currentStep).toBe(3);
      expect(trackRes.body.runNo).toBeGreaterThanOrEqual(1);
      expect(trackRes.body.runNo).toBeLessThanOrEqual(trackRes.body.totalRuns);
      expect(trackRes.body.timeline).toHaveLength(5);
      expect(trackRes.body.otp).toMatch(/^\d{6}$/);
      expect(trackRes.body.qrToken).toBeTruthy();
      expect(trackRes.body.collectBy).toBeTruthy();

      // Mark collected, then rate 5 stars and report missing item
      await pool.query(`UPDATE orders SET status = 'collected' WHERE id = ?`, [orderId]);
      const rateRes = await request(app)
        .post(`/api/orders/${orderId}/rate`)
        .set('Authorization', `Bearer ${karthikToken}`)
        .send({ rating: 5 });
      expect(rateRes.status).toBe(200);
      expect(rateRes.body.rating).toBe(5);

      const missingRes = await request(app)
        .post(`/api/orders/${orderId}/missing-item`)
        .set('Authorization', `Bearer ${karthikToken}`)
        .send({});
      expect(missingRes.status).toBe(201);
      expect(missingRes.body.refundPolicy).toMatch(/refund/i);

      const [alertRows] = await pool.query(
        `SELECT type FROM alerts WHERE order_id = ? AND type = 'missing_item'`,
        [orderId]
      );
      expect(alertRows).toHaveLength(1);
    } finally {
      karthikSock.disconnect();
    }
  });

  test('fallback order supports normal_delivery (+Rs 40) and next_window choices', async () => {
    const [kRow] = await pool.query(`SELECT id FROM users WHERE phone = '+919840100001' LIMIT 1`);
    const uid = kRow[0].id;

    const [insA] = await pool.query(
      `INSERT INTO orders (user_id, campus_id, window_instance_id, mode, status, subtotal, delivery_fee, platform_fee, discount, total, otp, qr_token, payment_ref)
       VALUES (?, 1, 1, 'window', 'fallback', 90, 0, 17.58, 10, 97.58, '111222', 'QR-FB-1', 'REF-FB-1')`,
      [uid]
    );
    const ordA = insA.insertId;
    createdOrderIds.push(ordA);
    await pool.query(`INSERT INTO combo_legs (order_id, restaurant_id, status) VALUES (?, 1, 'pending')`, [ordA]);

    const normRes = await request(app)
      .post(`/api/orders/${ordA}/fallback-choice`)
      .set('Authorization', `Bearer ${karthikToken}`)
      .send({ choice: 'normal_delivery' });
    expect(normRes.status).toBe(200);
    expect(normRes.body.total).toBe(137.58);
    expect(normRes.body.status).toBe('picked_up');

    const [insB] = await pool.query(
      `INSERT INTO orders (user_id, campus_id, window_instance_id, mode, status, subtotal, delivery_fee, platform_fee, discount, total, otp, qr_token, payment_ref)
       VALUES (?, 1, 1, 'window', 'fallback', 90, 0, 17.58, 10, 97.58, '333444', 'QR-FB-2', 'REF-FB-2')`,
      [uid]
    );
    const ordB = insB.insertId;
    createdOrderIds.push(ordB);
    await pool.query(`INSERT INTO combo_legs (order_id, restaurant_id, status) VALUES (?, 1, 'pending')`, [ordB]);

    const nextRes = await request(app)
      .post(`/api/orders/${ordB}/fallback-choice`)
      .set('Authorization', `Bearer ${karthikToken}`)
      .send({ choice: 'next_window' });
    expect(nextRes.status).toBe(200);
    expect(nextRes.body.status).toBe('paid');
    expect(nextRes.body.windowInstanceId).toBeTruthy();
  });
});
