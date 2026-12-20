import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../app.js';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { quote } from '../services/pricingService.js';

const app = createApp();
let studentToken = '';
let createdOrderIds = [];
let tempWindowId = null;
let tempWiId = null;

beforeAll(async () => {
  const verify = await request(app)
    .post('/api/auth/student/otp/verify')
    .send({ phone: '+919840100001', otp: '123456' });
  expect(verify.status).toBe(200);
  studentToken = verify.body.accessToken;
});

afterAll(async () => {
  if (createdOrderIds.length > 0) {
    await pool.query(`DELETE FROM orders WHERE id IN (?)`, [createdOrderIds]);
  }
  if (tempWiId) {
    await pool.query(`DELETE FROM window_instances WHERE id = ?`, [tempWiId]);
  }
  if (tempWindowId) {
    await pool.query(`DELETE FROM windows WHERE id = ?`, [tempWindowId]);
  }
  await pool.end();
});

describe('Pricing Engine (pricingService.quote)', () => {
  const r1 = { id: 1, name: 'Annapoorna', lat: 11.4982, lng: 77.2784 };
  const r2 = { id: 2, name: 'Bun Parotta', lat: 11.4991, lng: 77.2792 };
  const r3 = { id: 3, name: 'Thalappakatti', lat: 11.4976, lng: 77.2798 };
  const rFar = { id: 8, name: 'Venu Biryani', lat: 11.491, lng: 77.2585 };
  const cfg = { baseDelivery: 40, platformFee: 17.58, nudgeDiscount: 10 };

  test('1 restaurant across window, combo_run, and normal modes', () => {
    const items = [{ restaurantId: 1, price: 100, qty: 1 }];
    const w = quote({ items, mode: 'window', restaurants: [r1], config: cfg });
    const c = quote({ items, mode: 'combo_run', restaurants: [r1], config: cfg });
    const n = quote({ items, mode: 'normal', restaurants: [r1], config: cfg });

    expect(w.deliveryFee).toBe(0);
    expect(w.platformFee).toBe(17.58);
    expect(w.discount).toBe(10);
    expect(w.total).toBe(107.58);
    expect(w.eligible).toBe(true);

    expect(c.deliveryFee).toBe(40);
    expect(c.platformFee).toBe(17.58);
    expect(c.total).toBe(157.58);

    expect(n.deliveryFee).toBe(40);
    expect(n.platformFee).toBe(17.58);
    expect(n.total).toBe(157.58);
    expect(w.savingsVsSeparate).toBe(50);
  });

  test('2 restaurants within 1.5 km: Rs 0 in window, Rs 60 (1.5x) in combo_run, vs 2x in normal', () => {
    const items = [
      { restaurantId: 1, price: 90, qty: 1 },
      { restaurantId: 2, price: 85, qty: 1 },
    ];
    const w = quote({ items, mode: 'window', restaurants: [r1, r2], config: cfg });
    const c = quote({ items, mode: 'combo_run', restaurants: [r1, r2], config: cfg });
    const n = quote({ items, mode: 'normal', restaurants: [r1, r2], config: cfg });

    expect(w.deliveryFee).toBe(0);
    expect(w.platformFee).toBe(17.58);
    expect(w.discount).toBe(10);
    expect(w.total).toBe(182.58);

    expect(c.deliveryFee).toBe(60); // 40 * (1 + 0.5 * 1)
    expect(c.platformFee).toBe(17.58);
    expect(c.total).toBe(252.58);
    expect(c.eligible).toBe(true);

    expect(n.deliveryFee).toBe(80);
    expect(n.platformFee).toBe(35.16);
    expect(n.total).toBe(290.16);
    expect(c.savingsVsSeparate).toBe(37.58);
    expect(w.savingsVsSeparate).toBe(107.58);
  });

  test('3 restaurants within 1.5 km: Rs 80 (2x) in combo_run vs Rs 120 in normal', () => {
    const items = [
      { restaurantId: 1, price: 90, qty: 1 },
      { restaurantId: 2, price: 85, qty: 1 },
      { restaurantId: 3, price: 135, qty: 1 },
    ];
    const c = quote({ items, mode: 'combo_run', restaurants: [r1, r2, r3], config: cfg });
    const n = quote({ items, mode: 'normal', restaurants: [r1, r2, r3], config: cfg });

    expect(c.deliveryFee).toBe(80); // 40 * (1 + 0.5 * 2)
    expect(c.platformFee).toBe(17.58);
    expect(c.eligible).toBe(true);
    expect(n.deliveryFee).toBe(120);
    expect(n.platformFee).toBe(52.74);
    expect(c.savingsVsSeparate).toBe(75.16);
  });

  test('distance fail (> 1.5 km) makes combo_run ineligible with reason, and supports nudge_discount = 0', () => {
    const items = [
      { restaurantId: 1, price: 90, qty: 1 },
      { restaurantId: 8, price: 175, qty: 1 },
    ];
    const c = quote({ items, mode: 'combo_run', restaurants: [r1, rFar], config: cfg });
    expect(c.eligible).toBe(false);
    expect(c.reasons[0]).toMatch(/1\.5 km/i);

    const wZeroNudge = quote({
      items,
      mode: 'window',
      restaurants: [r1, rFar],
      config: { ...cfg, nudgeDiscount: 0 },
    });
    expect(wZeroNudge.discount).toBe(0);
    expect(wZeroNudge.deliveryFee).toBe(0);
  });
});

describe('POST /api/cart/combo/quote & POST /api/orders', () => {
  test('POST /api/cart/combo/quote compares all 3 modes with Rs 0 window and Rs 60 combo_run', async () => {
    const res = await request(app)
      .post('/api/cart/combo/quote')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        items: [
          { restaurantId: 1, itemId: 1, qty: 1 },
          { restaurantId: 2, itemId: 11, qty: 1 },
        ],
      });

    expect(res.status).toBe(200);
    expect(res.body.window.deliveryFee).toBe(0);
    expect(res.body.combo_run.deliveryFee).toBe(60);
    expect(res.body.normal.deliveryFee).toBe(80);
    expect(res.body.combo_run.savingsVsSeparate).toBeGreaterThan(0);
  });

  test('POST /api/orders creates paid order with 2 combo_legs, 6-digit OTP, and signed JWT qr_token', async () => {
    const slotsRes = await request(app)
      .get('/api/campus/1/windows/slots')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(slotsRes.status).toBe(200);
    const openSlot = slotsRes.body.slots.find((s) => s.eligible);
    expect(openSlot).toBeTruthy();

    const createRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        mode: 'window',
        windowInstanceId: openSlot.id,
        items: [
          { restaurantId: 1, itemId: 1, qty: 1 },
          { restaurantId: 2, itemId: 11, qty: 1 },
        ],
      });

    expect(createRes.status).toBe(201);
    const order = createRes.body.order;
    createdOrderIds.push(order.id);

    expect(order.status).toBe('paid');
    expect(order.deliveryFee).toBe(0);
    expect(order.legsCount).toBe(2);
    expect(order.otp).toMatch(/^\d{6}$/);

    const decoded = jwt.verify(order.qrToken, env.jwtSecret);
    expect(decoded.orderId).toBe(order.id);

    const [legs] = await pool.query(`SELECT * FROM combo_legs WHERE order_id = ?`, [order.id]);
    expect(legs).toHaveLength(2);
  });

  test('POST /api/orders rejects orders after cut-off with 409', async () => {
    // Create temporary past-cutoff window_instance
    const [wRes] = await pool.query(
      `INSERT INTO windows (campus_id, label, day_of_week, start_time, end_time, cutoff_minutes, active)
       VALUES (1, 'Past Cutoff Test Slot', NULL, '00:15:00', '01:15:00', 30, FALSE)`
    );
    tempWindowId = wRes.insertId;
    const [wiRes] = await pool.query(
      `INSERT INTO window_instances (window_id, date, status) VALUES (?, '2026-12-19', 'cutoff')`,
      [tempWindowId]
    );
    tempWiId = wiRes.insertId;

    const failRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        mode: 'window',
        windowInstanceId: tempWiId,
        items: [{ restaurantId: 1, itemId: 1, qty: 1 }],
      });

    expect(failRes.status).toBe(409);
    expect(failRes.body.error.code).toBe('WINDOW_CUTOFF_PASSED');
  });
});
