import http from 'node:http';
import request from 'supertest';
import { io as ioClient } from 'socket.io-client';
import { createApp } from '../app.js';
import { pool } from '../db/pool.js';
import { initSocket } from '../realtime/socket.js';

const app = createApp();
let httpServer;
let baseUrl = '';

let karthikToken = '';
let priyaToken = '';
let wardenToken = '';
let openWindowInstanceId = null;

const createdSquadIds = [];
const createdOrderIds = [];
let tempCampusId = null;
let tempUserId = null;

function waitForEvent(socket, eventName, timeoutMs = 2000) {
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

  const kRes = await request(app)
    .post('/api/auth/student/otp/verify')
    .send({ phone: '+919840100001', otp: '123456' });
  expect(kRes.status).toBe(200);
  karthikToken = kRes.body.accessToken;

  const pRes = await request(app)
    .post('/api/auth/student/otp/verify')
    .send({ phone: '+919840100002', otp: '123456' });
  expect(pRes.status).toBe(200);
  priyaToken = pRes.body.accessToken;

  const wRes = await request(app)
    .post('/api/auth/login')
    .send({ email: 'warden@demo.com', password: 'demo1234' });
  expect(wRes.status).toBe(200);
  wardenToken = wRes.body.accessToken;

  const slotsRes = await request(app)
    .get('/api/campus/1/windows/slots')
    .set('Authorization', `Bearer ${karthikToken}`);
  expect(slotsRes.status).toBe(200);
  const openSlot = slotsRes.body.slots.find((s) => s.eligible);
  expect(openSlot).toBeTruthy();
  openWindowInstanceId = openSlot.id;
});

afterAll(async () => {
  if (createdOrderIds.length > 0) {
    await pool.query(`DELETE FROM orders WHERE id IN (?)`, [createdOrderIds]);
  }
  if (createdSquadIds.length > 0) {
    await pool.query(`DELETE FROM squads WHERE id IN (?)`, [createdSquadIds]);
  }
  if (tempUserId) {
    await pool.query(`DELETE FROM users WHERE id = ?`, [tempUserId]);
  }
  if (tempCampusId) {
    await pool.query(`DELETE FROM campuses WHERE id = ?`, [tempCampusId]);
  }
  const io = app.get('io');
  if (io) {
    await new Promise((resolve) => io.close(() => resolve()));
  } else if (httpServer) {
    await new Promise((resolve) => httpServer.close(() => resolve()));
  }
  await pool.end();
});

describe('Phase 7: Socket.IO JWT & Squad Live Flow', () => {
  test('Socket.IO rejects unauthenticated connections and accepts JWT users', async () => {
    await expect(connectSocket('invalid.jwt.token')).rejects.toThrow();

    const wSocket = await connectSocket(wardenToken);
    expect(wSocket.connected).toBe(true);
    wSocket.disconnect();
  });

  test('non-student role gets 403 on squad routes', async () => {
    const res = await request(app)
      .post('/api/squads')
      .set('Authorization', `Bearer ${wardenToken}`)
      .send({ name: 'Staff Attempt', windowInstanceId: openWindowInstanceId });
    expect(res.status).toBe(403);
  });

  test('two students join, add items with <1s live squad:updated broadcasts, and pay separate orders with squad_id', async () => {
    const createRes = await request(app)
      .post('/api/squads')
      .set('Authorization', `Bearer ${karthikToken}`)
      .send({ name: 'Test Hostel Room 204', windowInstanceId: openWindowInstanceId });

    expect(createRes.status).toBe(201);
    const { id: squadId, inviteCode, lockAt } = createRes.body;
    createdSquadIds.push(squadId);
    expect(inviteCode).toBeTruthy();
    expect(new Date(lockAt).getTime()).toBeGreaterThan(Date.now());

    const karthikSock = await connectSocket(karthikToken);
    const priyaSock = await connectSocket(priyaToken);

    try {
      await new Promise((resolve) => {
        karthikSock.emit('squad:join', { squadId }, (ack) => {
          expect(ack.ok).toBe(true);
          resolve();
        });
      });

      // Priya joins -> Karthik receives squad:updated within 1s
      const joinBroadcastPromise = waitForEvent(karthikSock, 'squad:updated', 1000);
      const joinRes = await request(app)
        .post(`/api/squads/${inviteCode}/join`)
        .set('Authorization', `Bearer ${priyaToken}`);
      expect(joinRes.status).toBe(200);
      expect(joinRes.body.squad.members).toHaveLength(2);

      const joinEvt = await joinBroadcastPromise;
      expect(joinEvt.reason).toBe('member_joined');
      expect(joinEvt.squad.members).toHaveLength(2);

      await new Promise((resolve) => {
        priyaSock.emit('squad:join', { squadId }, (ack) => {
          expect(ack.ok).toBe(true);
          resolve();
        });
      });

      // Priya updates her items -> Karthik gets squad:updated within 1s
      const itemBroadcastPromise = waitForEvent(karthikSock, 'squad:updated', 1000);
      const priyaItemsRes = await request(app)
        .put(`/api/squads/${squadId}/my-items`)
        .set('Authorization', `Bearer ${priyaToken}`)
        .send({ items: [{ restaurantId: 1, itemId: 1, qty: 1 }] });
      expect(priyaItemsRes.status).toBe(200);

      const itemEvt = await itemBroadcastPromise;
      const priyaInEvt = itemEvt.squad.members.find((m) => m.items.length === 1);
      expect(priyaInEvt).toBeTruthy();
      expect(priyaInEvt.shareAmount).toBeGreaterThan(0);
      expect(priyaInEvt.paid).toBe(false);

      // Karthik updates his items -> Priya gets squad:updated within 1s
      const karthikItemPromise = waitForEvent(priyaSock, 'squad:updated', 1000);
      const kItemsRes = await request(app)
        .put(`/api/squads/${squadId}/my-items`)
        .set('Authorization', `Bearer ${karthikToken}`)
        .send({ items: [{ restaurantId: 2, itemId: 11, qty: 1 }] });
      expect(kItemsRes.status).toBe(200);
      await karthikItemPromise;

      // Both pay their own share -> creates 2 separate orders in same window with squad_id set
      const payBroadcastPromise = waitForEvent(priyaSock, 'squad:updated', 1000);
      const kPayRes = await request(app)
        .post(`/api/squads/${squadId}/pay`)
        .set('Authorization', `Bearer ${karthikToken}`)
        .send({});
      expect(kPayRes.status).toBe(201);
      createdOrderIds.push(kPayRes.body.order.id);
      await payBroadcastPromise;

      const pPayRes = await request(app)
        .post(`/api/squads/${squadId}/pay`)
        .set('Authorization', `Bearer ${priyaToken}`)
        .send({});
      expect(pPayRes.status).toBe(201);
      createdOrderIds.push(pPayRes.body.order.id);

      expect(kPayRes.body.order.id).not.toBe(pPayRes.body.order.id);

      const [dbOrders] = await pool.query(
        `SELECT id, user_id, window_instance_id, squad_id, status FROM orders WHERE squad_id = ? ORDER BY id ASC`,
        [squadId]
      );
      expect(dbOrders).toHaveLength(2);
      expect(dbOrders.every((o) => Number(o.window_instance_id) === Number(openWindowInstanceId))).toBe(true);
      expect(dbOrders.every((o) => Number(o.squad_id) === Number(squadId))).toBe(true);
    } finally {
      karthikSock.disconnect();
      priyaSock.disconnect();
    }
  });

  test('enforces max 8 members, same campus only, and rejects joining after lockAt', async () => {
    const createRes = await request(app)
      .post('/api/squads')
      .set('Authorization', `Bearer ${karthikToken}`)
      .send({ name: 'Capacity & Lock Test Squad', windowInstanceId: openWindowInstanceId });
    expect(createRes.status).toBe(201);
    const { id: squadId, inviteCode } = createRes.body;
    createdSquadIds.push(squadId);

    // 1. Same campus only check
    const [campRes] = await pool.query(
      `INSERT INTO campuses (name, city, gate_name, gate_lat, gate_lng) VALUES ('Other Campus', 'Salem', 'Gate 2', 11.66, 78.14)`
    );
    tempCampusId = campRes.insertId;
    const [userRes] = await pool.query(
      `INSERT INTO users (name, phone, role, campus_id, status, verified_student) VALUES ('Outsider', '+919900112233', 'student', ?, 'active', TRUE)`,
      [tempCampusId]
    );
    tempUserId = userRes.insertId;

    const outLogin = await request(app)
      .post('/api/auth/student/otp/verify')
      .send({ phone: '+919900112233', otp: '123456' });
    expect(outLogin.status).toBe(200);

    const wrongCampusJoin = await request(app)
      .post(`/api/squads/${inviteCode}/join`)
      .set('Authorization', `Bearer ${outLogin.body.accessToken}`);
    expect(wrongCampusJoin.status).toBe(403);
    expect(wrongCampusJoin.body.error.code).toBe('FORBIDDEN_CAMPUS_SQUAD');

    // 2. Max 8 members check (owner is #1, fill #2..#8 directly, then #9 gets 409 SQUAD_FULL)
    const [students] = await pool.query(
      `SELECT id, phone FROM users WHERE campus_id = 1 AND role = 'student' AND phone != '+919840100001' ORDER BY id ASC LIMIT 9`
    );
    for (let i = 0; i < 7; i++) {
      await pool.query(
        `INSERT INTO squad_members (squad_id, user_id) VALUES (?, ?) ON CONFLICT (squad_id, user_id) DO NOTHING`,
        [squadId, students[i].id]
      );
    }
    const ninthLogin = await request(app)
      .post('/api/auth/student/otp/verify')
      .send({ phone: students[7].phone, otp: '123456' });
    const fullRes = await request(app)
      .post(`/api/squads/${inviteCode}/join`)
      .set('Authorization', `Bearer ${ninthLogin.body.accessToken}`);
    expect(fullRes.status).toBe(409);
    expect(fullRes.body.error.code).toBe('SQUAD_FULL');

    // 3. Join after lockAt is rejected with 409 SQUAD_LOCKED
    await pool.query(
      `UPDATE squads SET lock_at = NOW() - INTERVAL '10 minutes' WHERE id = ?`,
      [squadId]
    );
    const lateLogin = await request(app)
      .post('/api/auth/student/otp/verify')
      .send({ phone: students[8].phone, otp: '123456' });
    const lateRes = await request(app)
      .post(`/api/squads/${inviteCode}/join`)
      .set('Authorization', `Bearer ${lateLogin.body.accessToken}`);
    expect(lateRes.status).toBe(409);
    expect(lateRes.body.error.code).toBe('SQUAD_LOCKED');
  });
});
