import http from 'node:http';
import request from 'supertest';
import { io as ioClient } from 'socket.io-client';
import { createApp } from '../app.js';
import { pool } from '../db/pool.js';
import { processUncollectedOrders } from '../jobs/scheduler.js';
import { initSocket } from '../realtime/socket.js';
import { buildRuns } from '../services/batchingService.js';
import { assignShelvesForOrders } from '../services/gateService.js';

const app = createApp();
let httpServer;
let baseUrl = '';
let wardenToken = '';
let gateToken = '';
let karthikToken = '';
const tempStaffIds = [];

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

function waitForEvent(socket, eventName, timeoutMs = 1500) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, handler);
      reject(new Error(`Timed out waiting for socket event ${eventName}`));
    }, timeoutMs);
    function handler(payload) {
      clearTimeout(timer);
      resolve(payload);
    }
    socket.once(eventName, handler);
  });
}

beforeAll(async () => {
  httpServer = http.createServer(app);
  const io = initSocket(httpServer);
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  baseUrl = `http://127.0.0.1:${port}`;
  app.set('io', io);

  const wLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'warden@demo.com', password: 'demo1234' });
  expect(wLogin.status).toBe(200);
  wardenToken = wLogin.body.accessToken;

  const gLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'gate@demo.com', password: 'demo1234' });
  expect(gLogin.status).toBe(200);
  gateToken = gLogin.body.accessToken;

  const kLogin = await request(app)
    .post('/api/auth/student/otp/verify')
    .send({ phone: '+919840100001', otp: '123456' });
  karthikToken = kLogin.body.accessToken;
});

afterAll(async () => {
  // Restore seeded database cleanly
  if (tempStaffIds.length > 0) {
    await pool.query(`DELETE FROM users WHERE id IN (?)`, [tempStaffIds]);
  }
  await pool.query(`UPDATE campus_restaurants SET approved = TRUE WHERE campus_id = 1`);
  await pool.query(`UPDATE hostel_blocks SET access_enabled = TRUE WHERE campus_id = 1`);
  await pool.query(
    `UPDATE windows SET start_time = '19:00:00', end_time = '20:15:00', cutoff_minutes = 30, active = TRUE WHERE campus_id = 1 AND day_of_week IS NULL`
  );
  await pool.query(
    `DELETE FROM handoffs WHERE order_id IN (SELECT id FROM orders WHERE window_instance_id = 1)`
  );
  await pool.query(
    `DELETE FROM alerts WHERE order_id IN (SELECT id FROM orders WHERE window_instance_id = 1)`
  );
  await pool.query(
    `UPDATE combo_legs cl
     INNER JOIN orders o ON o.id = cl.order_id
     SET cl.run_id = NULL, cl.ready_by = NULL, cl.prep_start_at = NULL, cl.status = 'pending'
     WHERE o.window_instance_id = 1`
  );
  await pool.query(`DELETE FROM runs WHERE window_instance_id = 1`);
  await pool.query(
    `UPDATE orders
     SET status = 'paid', shelf_no = NULL, otp_attempts = 0, otp_locked_until = NULL, at_gate_at = NULL, reminded_20m = FALSE
     WHERE window_instance_id = 1`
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

describe('Phase 9: Gate Desk, Uncollected Cron, and Privacy-Safe Warden', () => {
  test('Warden /tonight returns strict parcel fields and NEVER exposes food items', async () => {
    // Campus scope guard
    const crossCampus = await request(app)
      .get('/api/warden/2/tonight')
      .set('Authorization', `Bearer ${wardenToken}`);
    expect(crossCampus.status).toBe(403);

    const res = await request(app)
      .get('/api/warden/1/tonight')
      .set('Authorization', `Bearer ${wardenToken}`);
    expect(res.status).toBe(200);
    expect(res.body.stats).toHaveProperty('expected');
    expect(res.body.parcels.length).toBeGreaterThan(0);

    const allowedKeys = [
      'id',
      'studentName',
      'room',
      'blockId',
      'block',
      'runNo',
      'status',
      'arrivedAt',
      'collectedAt',
    ].sort();

    for (const p of res.body.parcels) {
      expect(Object.keys(p).sort()).toEqual(allowedKeys);
      expect(p).not.toHaveProperty('items');
      expect(p).not.toHaveProperty('orderItems');
      expect(p).not.toHaveProperty('subtotal');
      expect(p).not.toHaveProperty('total');
      expect(p).not.toHaveProperty('menuItemId');
    }

    const raw = JSON.stringify(res.body).toLowerCase();
    expect(raw).not.toContain('biryani');
    expect(raw).not.toContain('dosa');
    expect(raw).not.toContain('parotta');
    expect(raw).not.toContain('name_snapshot');
  });

  test('Gate wrong OTP 5 times locks order 5 min; valid handoff marks collected and updates Warden <1s', async () => {
    await buildRuns(1);

    const [kRows] = await pool.query(
      `SELECT o.id, o.otp, o.qr_token FROM orders o
       INNER JOIN users u ON u.id = o.user_id
       WHERE u.phone = '+919840100001' AND o.window_instance_id = 1 AND o.status = 'batched'
       ORDER BY o.id ASC LIMIT 2`
    );
    expect(kRows.length).toBeGreaterThanOrEqual(1);
    const targetOrder = kRows[0];

    // Move target order to gate with auto shelf assignment
    await pool.query(
      `UPDATE orders SET status = 'at_gate', at_gate_at = NOW() WHERE id = ?`,
      [targetOrder.id]
    );
    await assignShelvesForOrders(pool, [targetOrder.id]);

    // Check /api/gate/pending contains parcel with shelfNo & no items
    const pendRes = await request(app)
      .get('/api/gate/pending')
      .set('Authorization', `Bearer ${gateToken}`);
    expect(pendRes.status).toBe(200);
    const match = pendRes.body.pending.find((p) => p.orderId === targetOrder.id);
    expect(match).toBeTruthy();
    expect(match.shelfNo).toBeTruthy();
    expect(match).not.toHaveProperty('items');

    // Wrong OTP 5 times locks that order for 5 min
    for (let attempt = 1; attempt <= 4; attempt++) {
      const fail = await request(app)
        .post('/api/gate/handoff')
        .set('Authorization', `Bearer ${gateToken}`)
        .send({ otp: '000000', orderId: targetOrder.id });
      expect(fail.status).toBe(400);
    }
    const fifth = await request(app)
      .post('/api/gate/handoff')
      .set('Authorization', `Bearer ${gateToken}`)
      .send({ otp: '000000', orderId: targetOrder.id });
    expect(fifth.status).toBe(423);
    expect(fifth.body.error.code).toBe('OTP_LOCKED');

    // Even valid OTP is rejected while locked
    const whileLocked = await request(app)
      .post('/api/gate/handoff')
      .set('Authorization', `Bearer ${gateToken}`)
      .send({ otp: targetOrder.otp, orderId: targetOrder.id });
    expect(whileLocked.status).toBe(423);

    // Clear test lock cleanly to test valid OTP/QR handover -> W1 live update
    await pool.query(`UPDATE orders SET otp_attempts = 0, otp_locked_until = NULL WHERE id = ?`, [
      targetOrder.id,
    ]);

    const wardenSock = await connectSocket(wardenToken);
    const studentSock = await connectSocket(karthikToken);

    try {
      const wardenEvtPromise = waitForEvent(wardenSock, 'parcel:handed_over', 1000);
      const studentEvtPromise = waitForEvent(studentSock, 'order:updated', 1000);

      const handoffRes = await request(app)
        .post('/api/gate/handoff')
        .set('Authorization', `Bearer ${gateToken}`)
        .send({ otp: targetOrder.otp, orderId: targetOrder.id });
      expect(handoffRes.status).toBe(200);
      expect(handoffRes.body.order.status).toBe('collected');

      const [wEvt, sEvt] = await Promise.all([wardenEvtPromise, studentEvtPromise]);
      expect(wEvt.orderId).toBe(targetOrder.id);
      expect(sEvt.status).toBe('collected');

      const [handoffRows] = await pool.query(`SELECT * FROM handoffs WHERE order_id = ?`, [
        targetOrder.id,
      ]);
      expect(handoffRows).toHaveLength(1);
      expect(handoffRows[0].method).toBe('otp');
    } finally {
      wardenSock.disconnect();
      studentSock.disconnect();
    }
  });

  test('15m uncollected cron marks uncollected + notifies warden; 20m sends second student reminder', async () => {
    const [kRow] = await pool.query(
      `SELECT o.id, o.user_id FROM orders o
       INNER JOIN users u ON u.id = o.user_id
       WHERE u.phone = '+919840100001' AND o.window_instance_id = 1 AND o.status != 'collected'
       ORDER BY o.id DESC LIMIT 1`
    );
    const lateOrderId = kRow[0].id;

    await pool.query(
      `UPDATE orders SET status = 'at_gate', at_gate_at = DATE_SUB(NOW(), INTERVAL 16 MINUTE), reminded_20m = FALSE WHERE id = ?`,
      [lateOrderId]
    );

    const wardenSock = await connectSocket(wardenToken);
    const alertPromise = waitForEvent(wardenSock, 'alert:created', 1500);

    try {
      const res15 = await processUncollectedOrders(new Date());
      expect(res15.markedUncollectedIds).toContain(lateOrderId);

      const alertEvt = await alertPromise;
      expect(alertEvt.type).toBe('uncollected');
      expect(alertEvt.orderId).toBe(lateOrderId);

      const alertsRes = await request(app)
        .get('/api/warden/1/alerts')
        .set('Authorization', `Bearer ${wardenToken}`);
      expect(alertsRes.status).toBe(200);
      const foundAlert = alertsRes.body.alerts.find(
        (a) => a.orderId === lateOrderId && a.type === 'uncollected' && !a.resolved
      );
      expect(foundAlert).toBeTruthy();

      // Resolve alert
      const resolveRes = await request(app)
        .post(`/api/warden/alerts/${foundAlert.id}/resolve`)
        .set('Authorization', `Bearer ${wardenToken}`);
      expect(resolveRes.status).toBe(200);
      expect(resolveRes.body.resolved).toBe(true);

      // 20-minute second reminder check
      await pool.query(
        `UPDATE orders SET at_gate_at = DATE_SUB(NOW(), INTERVAL 21 MINUTE), reminded_20m = FALSE WHERE id = ?`,
        [lateOrderId]
      );
      const res20 = await processUncollectedOrders(new Date());
      expect(res20.secondRemindedIds).toContain(lateOrderId);
    } finally {
      wardenSock.disconnect();
    }
  });

  test('Warden W2 settings (windows, restaurants, blocks, gate-staff) and CSV export work cleanly', async () => {
    const winList = await request(app)
      .get('/api/warden/1/windows')
      .set('Authorization', `Bearer ${wardenToken}`);
    expect(winList.status).toBe(200);
    const firstWinId = winList.body.windows[0].id;

    const updWin = await request(app)
      .put('/api/warden/1/windows')
      .set('Authorization', `Bearer ${wardenToken}`)
      .send({ windowId: firstWinId, cutoffMinutes: 25 });
    expect(updWin.status).toBe(200);
    expect(updWin.body.windows[0].cutoffMinutes).toBe(25);

    const restRes = await request(app)
      .put('/api/warden/1/restaurants')
      .set('Authorization', `Bearer ${wardenToken}`)
      .send({ restaurantId: 5, approved: false });
    expect(restRes.status).toBe(200);
    expect(restRes.body.restaurants.find((r) => r.id === 5).approved).toBe(false);

    const blocksRes = await request(app)
      .get('/api/warden/1/blocks')
      .set('Authorization', `Bearer ${wardenToken}`);
    expect(blocksRes.status).toBe(200);
    const bId = blocksRes.body.blocks[0].id;

    const togBlock = await request(app)
      .put('/api/warden/1/blocks')
      .set('Authorization', `Bearer ${wardenToken}`)
      .send({ blockId: bId, accessEnabled: false });
    expect(togBlock.status).toBe(200);
    expect(togBlock.body.blocks[0].accessEnabled).toBe(false);

    const inviteRes = await request(app)
      .post('/api/warden/1/gate-staff')
      .set('Authorization', `Bearer ${wardenToken}`)
      .send({
        name: 'Night Shift Security',
        email: 'nightgate.test@demo.com',
        phone: '+919840999888',
      });
    expect(inviteRes.status).toBe(201);
    tempStaffIds.push(inviteRes.body.staff.id);

    const csvRes = await request(app)
      .get('/api/warden/1/export')
      .set('Authorization', `Bearer ${wardenToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toMatch(/text\/csv/i);
    expect(csvRes.text).toContain('Order ID,Student Name,Hostel Block,Room');
    expect(csvRes.text.toLowerCase()).not.toContain('biryani');
  });
});
