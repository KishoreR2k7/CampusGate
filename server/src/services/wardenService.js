import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { processUncollectedOrders } from '../jobs/scheduler.js';
import { emitToRoom } from '../realtime/socket.js';
import { audit } from '../utils/audit.js';
import { haversine } from '../utils/geo.js';
import { getNow } from '../utils/demoClock.js';
import { toCampusDateParts } from './windowService.js';

export class WardenServiceError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

function csvCell(val) {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Privacy-safe projection for W1 Tonight.
 * NEVER joins order_items, menu_items, or restaurants.
 */
export async function getWardenTonight(campusId) {
  const todayIst = toCampusDateParts(getNow()).isoDate;

  const [wiRows] = await pool.query(
    `SELECT wi.id, wi.date, wi.status, w.label, w.start_time, w.end_time
     FROM window_instances wi
     INNER JOIN windows w ON w.id = wi.window_id
     WHERE w.campus_id = ?
     ORDER BY CASE WHEN wi.date = ? THEN 0 ELSE 1 END, wi.date DESC, wi.id DESC
     LIMIT 1`,
    [campusId, todayIst]
  );

  const wi = wiRows[0] || null;
  const params = [campusId];
  let windowClause = '';
  if (wi) {
    windowClause = `AND (o.window_instance_id = ? OR (o.created_at AT TIME ZONE 'Asia/Kolkata')::date = ?)`;
    params.push(wi.id, todayIst);
  }

  // Strict column projection: student name, room, block, run no, status, arrived_at, collected_at only.
  const [parcelRows] = await pool.query(
    `SELECT o.id,
            u.name AS student_name,
            u.room_no AS room,
            hb.id AS block_id,
            hb.name AS block,
            MIN(r.run_no) AS run_no,
            o.status,
            o.at_gate_at AS arrived_at,
            MAX(h.handed_at) AS collected_at
     FROM orders o
     INNER JOIN users u ON u.id = o.user_id
     LEFT JOIN hostel_blocks hb ON hb.id = u.hostel_block_id
     LEFT JOIN combo_legs cl ON cl.order_id = o.id
     LEFT JOIN runs r ON r.id = cl.run_id
     LEFT JOIN handoffs h ON h.order_id = o.id
     WHERE o.campus_id = ? ${windowClause}
     GROUP BY o.id, u.name, u.room_no, hb.id, hb.name, o.status, o.at_gate_at
     ORDER BY CASE o.status
       WHEN 'uncollected' THEN 1
       WHEN 'at_gate' THEN 2
       WHEN 'collected' THEN 3
       WHEN 'picked_up' THEN 4
       WHEN 'batched' THEN 5
       WHEN 'paid' THEN 6
       WHEN 'fallback' THEN 7
       WHEN 'cancelled' THEN 8
       ELSE 9
     END, o.id DESC
     LIMIT 500`,
    params
  );

  const [blocks] = await pool.query(
    `SELECT id, name, access_enabled FROM hostel_blocks WHERE campus_id = ? ORDER BY id ASC`,
    [campusId]
  );

  let expected = 0;
  let arrived = 0;
  let collected = 0;
  let uncollected = 0;

  const parcels = parcelRows.map((p) => {
    if (!['cancelled', 'fallback'].includes(p.status)) expected += 1;
    if (p.arrived_at || ['at_gate', 'uncollected', 'collected'].includes(p.status)) arrived += 1;
    if (p.status === 'collected') collected += 1;
    if (p.status === 'uncollected') uncollected += 1;

    return {
      id: Number(p.id),
      studentName: p.student_name,
      room: p.room,
      blockId: p.block_id ? Number(p.block_id) : null,
      block: p.block || 'Unassigned',
      runNo: p.run_no ? Number(p.run_no) : null,
      status: p.status,
      arrivedAt: p.arrived_at ? new Date(p.arrived_at).toISOString() : null,
      collectedAt: p.collected_at ? new Date(p.collected_at).toISOString() : null,
    };
  });

  return {
    campusId: Number(campusId),
    window: wi
      ? {
          id: Number(wi.id),
          label: wi.label,
          date: wi.date instanceof Date ? wi.date.toISOString().slice(0, 10) : String(wi.date).slice(0, 10),
          status: wi.status,
          startTime: wi.start_time,
          endTime: wi.end_time,
        }
      : null,
    stats: { expected, arrived, collected, uncollected },
    blocks: blocks.map((b) => ({
      id: Number(b.id),
      name: b.name,
      accessEnabled: Boolean(b.access_enabled),
    })),
    parcels,
  };
}

export async function getWardenAlerts(campusId) {
  const [rows] = await pool.query(
    `SELECT a.id, a.campus_id, a.order_id, a.type, a.resolved, a.created_at,
            o.status AS order_status, o.at_gate_at,
            u.name AS student_name, u.room_no AS room, hb.name AS block
     FROM alerts a
     INNER JOIN orders o ON o.id = a.order_id
     INNER JOIN users u ON u.id = o.user_id
     LEFT JOIN hostel_blocks hb ON hb.id = u.hostel_block_id
     WHERE a.campus_id = ?
     ORDER BY a.resolved ASC, a.id DESC
     LIMIT 50`,
    [campusId]
  );

  return rows.map((r) => ({
    id: Number(r.id),
    campusId: Number(r.campus_id),
    orderId: Number(r.order_id),
    type: r.type,
    resolved: Boolean(r.resolved),
    orderStatus: r.order_status,
    studentName: r.student_name,
    room: r.room,
    block: r.block || 'Unassigned',
    createdAt: r.created_at,
  }));
}

export async function resolveWardenAlert(alertId, scopedCampusId, req) {
  const [rows] = await pool.query(`SELECT * FROM alerts WHERE id = ? LIMIT 1`, [alertId]);
  if (rows.length === 0) {
    throw new WardenServiceError(404, 'ALERT_NOT_FOUND', 'Alert not found');
  }
  const alert = rows[0];
  if (scopedCampusId && Number(alert.campus_id) !== Number(scopedCampusId)) {
    throw new WardenServiceError(403, 'FORBIDDEN_CAMPUS_ALERT', 'Alert belongs to another campus');
  }

  await pool.query(`UPDATE alerts SET resolved = TRUE WHERE id = ?`, [alertId]);
  if (req) {
    await audit(req, 'warden.alert.resolve', 'alerts', String(alertId), alert, {
      ...alert,
      resolved: true,
    });
  }
  emitToRoom(`campus:${alert.campus_id}:warden`, 'warden:updated', {
    alertId: Number(alertId),
    resolved: true,
  });
  return { ok: true, id: Number(alertId), resolved: true };
}

export async function getWardenWindows(campusId) {
  const [rows] = await pool.query(
    `SELECT id, campus_id, label, day_of_week, start_time, end_time, cutoff_minutes, active
     FROM windows WHERE campus_id = ? ORDER BY id ASC`,
    [campusId]
  );
  return rows.map((w) => ({
    id: Number(w.id),
    campusId: Number(w.campus_id),
    label: w.label,
    dayOfWeek: w.day_of_week === null ? null : Number(w.day_of_week),
    startTime: String(w.start_time),
    endTime: String(w.end_time),
    cutoffMinutes: Number(w.cutoff_minutes),
    active: Boolean(w.active),
  }));
}

export async function updateWardenWindow(campusId, payload, req) {
  const [beforeRows] = await pool.query(
    `SELECT * FROM windows WHERE id = ? AND campus_id = ? LIMIT 1`,
    [payload.windowId, campusId]
  );
  if (beforeRows.length === 0) {
    throw new WardenServiceError(404, 'WINDOW_NOT_FOUND', 'Window not found for campus');
  }
  const before = beforeRows[0];

  const nextStart = payload.startTime ?? String(before.start_time).slice(0, 8);
  const nextEnd = payload.endTime ?? String(before.end_time).slice(0, 8);
  const nextCutoff = payload.cutoffMinutes ?? Number(before.cutoff_minutes);
  const nextActive = payload.active !== undefined ? payload.active : Boolean(before.active);

  await pool.query(
    `UPDATE windows SET start_time = ?, end_time = ?, cutoff_minutes = ?, active = ? WHERE id = ?`,
    [nextStart, nextEnd, nextCutoff, nextActive, payload.windowId]
  );

  const after = { ...before, start_time: nextStart, end_time: nextEnd, cutoff_minutes: nextCutoff, active: nextActive };
  if (req) {
    await audit(req, 'warden.window.update', 'windows', String(payload.windowId), before, after);
  }
  return getWardenWindows(campusId);
}

export async function getWardenRestaurants(campusId) {
  const [campRows] = await pool.query(`SELECT gate_lat, gate_lng FROM campuses WHERE id = ? LIMIT 1`, [
    campusId,
  ]);
  const campus = campRows[0];
  if (!campus) {
    throw new WardenServiceError(404, 'CAMPUS_NOT_FOUND', 'Campus not found');
  }

  const [rows] = await pool.query(
    `SELECT r.id, r.name, r.cuisine, r.veg_only, r.lat, r.lng, r.rating,
            COALESCE(cr.approved, FALSE) AS approved, cr.approved_at
     FROM restaurants r
     LEFT JOIN campus_restaurants cr ON cr.restaurant_id = r.id AND cr.campus_id = ?
     ORDER BY r.id ASC`,
    [campusId]
  );

  return rows.map((r) => ({
    id: Number(r.id),
    name: r.name,
    cuisine: r.cuisine,
    vegOnly: Boolean(r.veg_only),
    rating: Number(r.rating),
    distanceKm: haversine(campus.gate_lat, campus.gate_lng, r.lat, r.lng),
    approved: Boolean(r.approved),
    approvedAt: r.approved_at,
  }));
}

export async function updateWardenRestaurant(campusId, { restaurantId, approved }, req) {
  const [restRows] = await pool.query(`SELECT id FROM restaurants WHERE id = ? LIMIT 1`, [restaurantId]);
  if (restRows.length === 0) {
    throw new WardenServiceError(404, 'RESTAURANT_NOT_FOUND', 'Restaurant not found');
  }
  const [beforeRows] = await pool.query(
    `SELECT * FROM campus_restaurants WHERE campus_id = ? AND restaurant_id = ? LIMIT 1`,
    [campusId, restaurantId]
  );
  await pool.query(
    `INSERT INTO campus_restaurants (campus_id, restaurant_id, approved, approved_by, approved_at)
     VALUES (?, ?, ?, ?, NOW())
     ON CONFLICT (campus_id, restaurant_id) DO UPDATE SET approved = EXCLUDED.approved, approved_by = EXCLUDED.approved_by, approved_at = NOW()`,
    [campusId, restaurantId, approved, req?.user?.sub || null]
  );
  if (req) {
    await audit(
      req,
      'warden.restaurant.approval',
      'campus_restaurants',
      `${campusId}:${restaurantId}`,
      beforeRows[0] || null,
      { campusId, restaurantId, approved }
    );
  }
  return getWardenRestaurants(campusId);
}

export async function getWardenBlocks(campusId) {
  const [rows] = await pool.query(
    `SELECT id, campus_id, name, access_enabled FROM hostel_blocks WHERE campus_id = ? ORDER BY id ASC`,
    [campusId]
  );
  return rows.map((b) => ({
    id: Number(b.id),
    campusId: Number(b.campus_id),
    name: b.name,
    accessEnabled: Boolean(b.access_enabled),
  }));
}

export async function updateWardenBlock(campusId, { blockId, accessEnabled }, req) {
  const [beforeRows] = await pool.query(
    `SELECT * FROM hostel_blocks WHERE id = ? AND campus_id = ? LIMIT 1`,
    [blockId, campusId]
  );
  if (beforeRows.length === 0) {
    throw new WardenServiceError(404, 'BLOCK_NOT_FOUND', 'Hostel block not found for campus');
  }
  await pool.query(`UPDATE hostel_blocks SET access_enabled = ? WHERE id = ?`, [accessEnabled, blockId]);
  if (req) {
    await audit(
      req,
      'warden.block.access',
      'hostel_blocks',
      String(blockId),
      beforeRows[0],
      { ...beforeRows[0], access_enabled: accessEnabled }
    );
  }
  return getWardenBlocks(campusId);
}

export async function listGateStaff(campusId) {
  const [rows] = await pool.query(
    `SELECT id, name, email, phone, status, created_at
     FROM users WHERE campus_id = ? AND role = 'gate_staff' ORDER BY id ASC`,
    [campusId]
  );
  return rows.map((u) => ({
    id: Number(u.id),
    name: u.name,
    email: u.email,
    phone: u.phone,
    status: u.status,
    createdAt: u.created_at,
  }));
}

export async function inviteGateStaff(campusId, { name, email, phone, password }, req) {
  const passwordHash = await bcrypt.hash(password || 'demo1234', 10);
  try {
    const [ins] = await pool.query(
      `INSERT INTO users (name, email, phone, password_hash, role, campus_id, status, verified_student)
       VALUES (?, ?, ?, ?, 'gate_staff', ?, 'active', FALSE)`,
      [name.trim(), email.trim().toLowerCase(), phone?.trim() || null, passwordHash, campusId]
    );
    const created = {
      id: Number(ins.insertId),
      name: name.trim(),
      email: email.trim().toLowerCase(),
      phone: phone?.trim() || null,
      role: 'gate_staff',
      campusId: Number(campusId),
      status: 'active',
    };
    if (req) {
      await audit(req, 'warden.gate_staff.invite', 'users', String(created.id), null, {
        name: created.name,
        email: created.email,
        campusId: created.campusId,
      });
    }
    return created;
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY' || err.code === '23505') {
      throw new WardenServiceError(409, 'USER_EXISTS', 'A user with this email or phone already exists');
    }
    throw err;
  }
}

export async function exportWardenCsv(campusId, dateStr) {
  const targetDate = dateStr || toCampusDateParts(new Date()).isoDate;

  // Strict privacy projection: never joins order_items
  const [rows] = await pool.query(
    `SELECT o.id,
            u.name AS student_name,
            hb.name AS block,
            u.room_no AS room,
            MIN(r.run_no) AS run_no,
            o.status,
            o.at_gate_at AS arrived_at,
            MAX(h.handed_at) AS collected_at
     FROM orders o
     INNER JOIN users u ON u.id = o.user_id
     LEFT JOIN hostel_blocks hb ON hb.id = u.hostel_block_id
     LEFT JOIN combo_legs cl ON cl.order_id = o.id
     LEFT JOIN runs r ON r.id = cl.run_id
     LEFT JOIN handoffs h ON h.order_id = o.id
     LEFT JOIN window_instances wi ON wi.id = o.window_instance_id
     WHERE o.campus_id = ? AND (wi.date = ? OR (o.created_at AT TIME ZONE 'Asia/Kolkata')::date = ?)
     GROUP BY o.id, u.name, hb.name, u.room_no, o.status, o.at_gate_at
     ORDER BY o.id ASC`,
    [campusId, targetDate, targetDate]
  );

  const lines = [
    ['Order ID', 'Student Name', 'Hostel Block', 'Room', 'Run No', 'Status', 'Arrived At', 'Collected At']
      .map(csvCell)
      .join(','),
  ];

  for (const r of rows) {
    lines.push(
      [
        r.id,
        r.student_name,
        r.block || '',
        r.room || '',
        r.run_no || '',
        r.status,
        r.arrived_at ? new Date(r.arrived_at).toISOString() : '',
        r.collected_at ? new Date(r.collected_at).toISOString() : '',
      ]
        .map(csvCell)
        .join(',')
    );
  }

  return {
    filename: `campus-gate-log-${targetDate}.csv`,
    csv: lines.join('\r\n'),
  };
}

export async function demoFastForwardUncollected(campusId) {
  if (!env.demoMode) {
    throw new WardenServiceError(403, 'DEMO_MODE_DISABLED', 'Available only in DEMO_MODE=true');
  }
  const [atGateRows] = await pool.query(
    `SELECT id FROM orders WHERE campus_id = ? AND status = 'at_gate' ORDER BY id ASC LIMIT 1`,
    [campusId]
  );
  if (atGateRows.length === 0) {
    throw new WardenServiceError(
      409,
      'NO_AT_GATE_PARCEL',
      'No parcel currently waiting at gate. Run simulation first.'
    );
  }
  const targetId = atGateRows[0].id;
  await pool.query(
    `UPDATE orders SET at_gate_at = NOW() - INTERVAL '16 minutes' WHERE id = ?`,
    [targetId]
  );
  const res = await processUncollectedOrders(new Date());
  return { ok: true, targetOrderId: Number(targetId), ...res };
}
