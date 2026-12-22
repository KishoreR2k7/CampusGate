import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { emitToRoom } from '../realtime/socket.js';
import { audit } from '../utils/audit.js';

export class GateServiceError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

function formatShelfCode(runNo, slotNumber) {
  const racks = ['A', 'B', 'C', 'D', 'E', 'F'];
  const rack = racks[Math.max(0, Number(runNo || 1) - 1) % racks.length];
  return `${rack}-${String(slotNumber).padStart(2, '0')}`;
}

/**
 * Auto-assigns readable shelf numbers (e.g. A-01, A-02) to orders arriving at the gate.
 */
export async function assignShelvesForOrders(conn, orderIds = []) {
  if (!orderIds || orderIds.length === 0) return new Map();

  const [rows] = await conn.query(
    `SELECT o.id, o.shelf_no, MIN(r.run_no) AS run_no
     FROM orders o
     LEFT JOIN combo_legs cl ON cl.order_id = o.id
     LEFT JOIN runs r ON r.id = cl.run_id
     WHERE o.id IN (?)
     GROUP BY o.id, o.shelf_no
     ORDER BY o.id ASC`,
    [orderIds]
  );

  const slotCounterByRun = new Map();
  const assigned = new Map();

  for (const row of rows) {
    if (row.shelf_no) {
      assigned.set(Number(row.id), row.shelf_no);
      continue;
    }
    const rNo = Number(row.run_no || 1);
    const nextSlot = (slotCounterByRun.get(rNo) || 0) + 1;
    slotCounterByRun.set(rNo, nextSlot);
    const shelfNo = formatShelfCode(rNo, nextSlot);
    await conn.query(`UPDATE orders SET shelf_no = ? WHERE id = ? AND shelf_no IS NULL`, [
      shelfNo,
      row.id,
    ]);
    assigned.set(Number(row.id), shelfNo);
  }

  return assigned;
}

/**
 * Lists parcels currently waiting at the gate desk for a campus (NO food items).
 */
export async function getPendingAtGate(campusId) {
  const params = [];
  let campusClause = '';
  if (campusId) {
    campusClause = 'AND o.campus_id = ?';
    params.push(campusId);
  }

  const [rows] = await pool.query(
    `SELECT o.id AS "orderId",
            o.status,
            o.shelf_no AS "shelfNo",
            o.at_gate_at AS "atGateAt",
            FLOOR(EXTRACT(EPOCH FROM (NOW() - COALESCE(o.at_gate_at, o.created_at))) / 60.0)::int AS "waitingMinutes",
            u.name AS "studentName",
            u.room_no AS room,
            hb.name AS "hostelBlock",
            MIN(r.run_no) AS "runNo"
     FROM orders o
     INNER JOIN users u ON u.id = o.user_id
     LEFT JOIN hostel_blocks hb ON hb.id = u.hostel_block_id
     LEFT JOIN combo_legs cl ON cl.order_id = o.id
     LEFT JOIN runs r ON r.id = cl.run_id
     WHERE o.status IN ('at_gate', 'uncollected') ${campusClause}
     GROUP BY o.id, o.status, o.shelf_no, o.at_gate_at, o.created_at, u.name, u.room_no, hb.name
     ORDER BY "waitingMinutes" DESC, COALESCE(o.at_gate_at, o.created_at) ASC, o.id ASC`,
    params
  );

  return rows.map((row) => ({
    orderId: Number(row.orderId),
    status: row.status,
    studentName: row.studentName,
    room: row.room,
    hostelBlock: row.hostelBlock,
    runNo: row.runNo ? Number(row.runNo) : null,
    shelfNo: row.shelfNo || formatShelfCode(row.runNo || 1, Number(row.orderId) % 99 || 1),
    atGateAt: row.atGateAt ? new Date(row.atGateAt).toISOString() : null,
    waitingMinutes: Math.max(0, Number(row.waitingMinutes || 0)),
  }));
}

async function fetchOrderSummaryForGate(connOrPool, orderId) {
  const [rows] = await connOrPool.query(
    `SELECT o.id, o.user_id, o.campus_id, o.status, o.otp, o.qr_token,
            o.shelf_no, o.otp_attempts, o.otp_locked_until, o.at_gate_at,
            u.name AS student_name, u.room_no AS room, hb.name AS hostel_block,
            MIN(r.run_no) AS run_no
     FROM orders o
     INNER JOIN users u ON u.id = o.user_id
     LEFT JOIN hostel_blocks hb ON hb.id = u.hostel_block_id
     LEFT JOIN combo_legs cl ON cl.order_id = o.id
     LEFT JOIN runs r ON r.id = cl.run_id
     WHERE o.id = ?
     GROUP BY o.id, o.user_id, o.campus_id, o.status, o.otp, o.qr_token, o.shelf_no, o.otp_attempts, o.otp_locked_until, o.at_gate_at, u.name, u.room_no, hb.name
     LIMIT 1`,
    [orderId]
  );
  return rows[0] || null;
}

async function resolveAndValidateOrder({ campusId, otp, qrToken, orderId }) {
  let method = 'otp';
  let order = null;

  if (qrToken) {
    method = 'qr';
    let decoded;
    try {
      decoded = jwt.verify(qrToken, env.jwtSecret);
    } catch {
      throw new GateServiceError(400, 'INVALID_QR_TOKEN', 'QR code signature is invalid or expired');
    }
    const targetOrderId = Number(decoded?.orderId);
    if (!targetOrderId) {
      throw new GateServiceError(400, 'INVALID_QR_TOKEN', 'QR code does not contain a valid order');
    }
    order = await fetchOrderSummaryForGate(pool, targetOrderId);
    if (!order) {
      throw new GateServiceError(404, 'ORDER_NOT_FOUND', `Order #${targetOrderId} not found`);
    }
  } else {
    if (orderId) {
      order = await fetchOrderSummaryForGate(pool, Number(orderId));
      if (!order) {
        throw new GateServiceError(404, 'ORDER_NOT_FOUND', `Order #${orderId} not found`);
      }
    } else {
      // Lookup pending/locked order by OTP inside campus first (or detect cross-campus/already-collected cleanly)
      const [candidates] = await pool.query(
        `SELECT id, campus_id, status
         FROM orders
         WHERE otp = ?
         ORDER BY CASE WHEN campus_id = ? THEN 0 ELSE 1 END,
                  CASE WHEN status IN ('at_gate', 'uncollected') THEN 0 ELSE 1 END,
                  id DESC
         LIMIT 1`,
        [otp, campusId || 0]
      );
      if (candidates.length === 0) {
        throw new GateServiceError(404, 'INVALID_OTP', `No parcel waiting at gate matches OTP ${otp}`);
      }
      order = await fetchOrderSummaryForGate(pool, candidates[0].id);
    }
  }

  if (campusId && Number(order.campus_id) !== Number(campusId)) {
    throw new GateServiceError(403, 'FORBIDDEN_CAMPUS_ORDER', 'This parcel belongs to a different campus');
  }

  if (order.otp_locked_until && new Date(order.otp_locked_until).getTime() > Date.now()) {
    const minsLeft = Math.max(
      1,
      Math.ceil((new Date(order.otp_locked_until).getTime() - Date.now()) / 60_000)
    );
    throw new GateServiceError(
      423,
      'OTP_LOCKED',
      `Order #${order.id} is locked for ${minsLeft} min due to 5 wrong OTP attempts`
    );
  }

  if (order.status === 'collected') {
    throw new GateServiceError(409, 'ALREADY_COLLECTED', `Order #${order.id} was already handed over`);
  }

  if (!['at_gate', 'uncollected'].includes(order.status)) {
    throw new GateServiceError(
      409,
      'NOT_AT_GATE',
      `Order #${order.id} is not at the gate desk yet (status: ${order.status})`
    );
  }

  if (method === 'otp' && String(order.otp) !== String(otp)) {
    const nextAttempts = Number(order.otp_attempts || 0) + 1;
    if (nextAttempts >= 5) {
      await pool.query(
        `UPDATE orders SET otp_attempts = ?, otp_locked_until = NOW() + INTERVAL '5 minutes' WHERE id = ?`,
        [nextAttempts, order.id]
      );
      throw new GateServiceError(
        423,
        'OTP_LOCKED',
        `Wrong OTP entered 5 times. Order #${order.id} locked for 5 minutes.`
      );
    }
    await pool.query(`UPDATE orders SET otp_attempts = ? WHERE id = ?`, [nextAttempts, order.id]);
    throw new GateServiceError(
      400,
      'INVALID_OTP',
      `Wrong OTP for Order #${order.id}. ${5 - nextAttempts} attempt(s) remaining.`
    );
  }

  return { order, method };
}

export async function verifyGateParcel({ campusId, otp, qrToken, orderId }) {
  const { order, method } = await resolveAndValidateOrder({ campusId, otp, qrToken, orderId });
  let shelfNo = order.shelf_no;
  if (!shelfNo) {
    shelfNo = formatShelfCode(order.run_no || 1, Number(order.id) % 99 || 1);
    await pool.query(`UPDATE orders SET shelf_no = ? WHERE id = ? AND shelf_no IS NULL`, [
      shelfNo,
      order.id,
    ]);
  }

  return {
    method,
    order: {
      id: Number(order.id),
      studentName: order.student_name,
      room: order.room,
      hostelBlock: order.hostel_block,
      runNo: order.run_no ? Number(order.run_no) : null,
      shelfNo,
      status: order.status,
    },
  };
}

export async function performGateHandoff({
  campusId,
  gateStaffId,
  otp,
  qrToken,
  orderId,
  req,
}) {
  const { order, method } = await resolveAndValidateOrder({ campusId, otp, qrToken, orderId });

  const shelfNo = order.shelf_no || formatShelfCode(order.run_no || 1, Number(order.id) % 99 || 1);
  const handedAt = new Date();

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    await conn.query(
      `UPDATE orders
       SET status = 'collected', shelf_no = ?, otp_attempts = 0, otp_locked_until = NULL
       WHERE id = ?`,
      [shelfNo, order.id]
    );
    await conn.query(`UPDATE combo_legs SET status = 'collected' WHERE order_id = ?`, [order.id]);
    await conn.query(
      `INSERT INTO handoffs (order_id, gate_staff_id, method, shelf_no, handed_at)
       VALUES (?, ?, ?, ?, ?)`,
      [order.id, gateStaffId, method, shelfNo, handedAt]
    );
    await conn.query(
      `UPDATE alerts SET resolved = TRUE WHERE order_id = ? AND type = 'uncollected'`,
      [order.id]
    );

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  if (req) {
    await audit(
      req,
      'gate.handoff',
      'orders',
      String(order.id),
      { status: order.status, shelfNo: order.shelf_no },
      { status: 'collected', shelfNo, method }
    );
  }

  const orderCampusId = Number(order.campus_id);
  emitToRoom(`user:${order.user_id}`, 'order:updated', {
    orderId: Number(order.id),
    status: 'collected',
    shelfNo,
    handedAt: handedAt.toISOString(),
  });

  const staffPayload = {
    orderId: Number(order.id),
    status: 'collected',
    shelfNo,
    handedAt: handedAt.toISOString(),
    method,
  };
  emitToRoom(`campus:${orderCampusId}:warden`, 'parcel:handed_over', staffPayload);
  emitToRoom(`campus:${orderCampusId}:warden`, 'warden:updated', staffPayload);
  emitToRoom(`campus:${orderCampusId}:gate`, 'parcel:handed_over', staffPayload);
  emitToRoom(`campus:${orderCampusId}:ops`, 'parcel:handed_over', staffPayload);

  return {
    ok: true,
    order: {
      id: Number(order.id),
      status: 'collected',
      studentName: order.student_name,
      room: order.room,
      hostelBlock: order.hostel_block,
      runNo: order.run_no ? Number(order.run_no) : null,
      shelfNo,
      method,
      handedAt: handedAt.toISOString(),
    },
  };
}
