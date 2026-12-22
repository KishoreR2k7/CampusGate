import { pool } from '../db/pool.js';
import { emitToRoom } from '../realtime/socket.js';
import { computeSlotTimestamps, listWindowSlots } from './windowService.js';

export const REFUND_POLICY_TEXT =
  'Missing items reported at handover receive an automatic Swiggy Money / original UPI refund within 2 hours after Gate Staff verification.';

export class TrackServiceError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export async function getOrderTrackDetails(orderId, studentId) {
  const [ordRows] = await pool.query(
    `SELECT o.*, c.gate_name, c.gate_lat, c.gate_lng,
            wi.date AS window_date, w.label AS window_label, w.start_time, w.end_time, w.cutoff_minutes
     FROM orders o
     INNER JOIN campuses c ON c.id = o.campus_id
     LEFT JOIN window_instances wi ON wi.id = o.window_instance_id
     LEFT JOIN windows w ON w.id = wi.window_id
     WHERE o.id = ? LIMIT 1`,
    [orderId]
  );

  if (ordRows.length === 0) {
    throw new TrackServiceError(404, 'ORDER_NOT_FOUND', 'Order not found');
  }
  const order = ordRows[0];
  if (Number(order.user_id) !== Number(studentId)) {
    throw new TrackServiceError(403, 'FORBIDDEN_ORDER', 'You can only track your own orders');
  }

  const [itemRows] = await pool.query(
    `SELECT oi.id, oi.restaurant_id, oi.menu_item_id, oi.name_snapshot, oi.price_snapshot, oi.qty,
            r.name AS restaurant_name
     FROM order_items oi
     INNER JOIN restaurants r ON r.id = oi.restaurant_id
     WHERE oi.order_id = ?`,
    [orderId]
  );

  const [legRows] = await pool.query(
    `SELECT cl.*, r.name AS restaurant_name,
            rn.run_no, rn.status AS run_status, rn.route_json, rn.parcel_count
     FROM combo_legs cl
     INNER JOIN restaurants r ON r.id = cl.restaurant_id
     LEFT JOIN runs rn ON rn.id = cl.run_id
     WHERE cl.order_id = ?
     ORDER BY cl.id ASC`,
    [orderId]
  );

  let totalRuns = 0;
  if (order.window_instance_id) {
    const [cntRows] = await pool.query(
      `SELECT COUNT(*) AS "totalRuns" FROM runs WHERE window_instance_id = ? AND status != 'fallback'`,
      [order.window_instance_id]
    );
    totalRuns = Number(cntRows[0]?.totalRuns || 0);
  }

  const primaryLegWithRun = legRows.find((l) => l.run_no);
  const runNo = primaryLegWithRun ? Number(primaryLegWithRun.run_no) : null;
  let routeJson = null;
  if (primaryLegWithRun?.route_json) {
    routeJson =
      typeof primaryLegWithRun.route_json === 'string'
        ? JSON.parse(primaryLegWithRun.route_json)
        : primaryLegWithRun.route_json;
  }

  const [alertRows] = await pool.query(
    `SELECT id, type, resolved, created_at FROM alerts WHERE order_id = ? ORDER BY id DESC`,
    [orderId]
  );
  const missingItemReported = alertRows.some((a) => a.type === 'missing_item');

  const isPreparing = legRows.some((l) => ['preparing', 'ready'].includes(l.status));
  const status = order.status;

  let currentStep = 0;
  if (status === 'collected') currentStep = 4;
  else if (status === 'at_gate' || status === 'uncollected') currentStep = 3;
  else if (status === 'picked_up') currentStep = 2;
  else if (status === 'batched' || isPreparing) currentStep = 1;
  else currentStep = 0;

  const runPickupLabel =
    runNo && totalRuns > 0
      ? `Run ${runNo} of ${totalRuns} picked up`
      : runNo
      ? `Run ${runNo} picked up`
      : 'Run assigned & pickup';

  const atGateMs = order.at_gate_at ? new Date(order.at_gate_at).getTime() : null;
  const collectBy = atGateMs ? new Date(atGateMs + 15 * 60_000).toISOString() : null;

  let eta = routeJson?.estimatedGateEta || null;
  if (!eta && order.window_date && order.start_time) {
    const { startsAt } = computeSlotTimestamps(
      order.window_date,
      order.start_time,
      order.end_time,
      order.cutoff_minutes
    );
    eta = startsAt.toISOString();
  }

  const timeline = [
    {
      key: 'paid',
      label: 'Paid',
      done: status !== 'pending_payment' && status !== 'cancelled',
      active: currentStep === 0 && status !== 'fallback',
      time: order.created_at,
    },
    {
      key: 'preparing',
      label: 'Restaurant preparing',
      done: currentStep >= 2 || (currentStep === 1 && isPreparing),
      active: currentStep === 1 && status !== 'fallback',
      time: legRows[0]?.prep_start_at || null,
    },
    {
      key: 'picked_up',
      label: runPickupLabel,
      done: currentStep >= 3,
      active: currentStep === 2,
      time: legRows[0]?.ready_by || null,
    },
    {
      key: 'at_gate',
      label: 'At gate desk',
      done: currentStep >= 4,
      active: currentStep === 3,
      time: order.at_gate_at || null,
    },
    {
      key: 'collected',
      label: 'Collected',
      done: status === 'collected',
      active: status === 'collected',
      time: null,
    },
  ];

  return {
    orderId: Number(order.id),
    status,
    mode: order.mode,
    windowInstanceId: order.window_instance_id ? Number(order.window_instance_id) : null,
    windowLabel: order.window_label || (order.mode === 'normal' ? 'Standard Delivery' : 'Combo Run'),
    gateLocation: order.gate_name,
    subtotal: Number(order.subtotal),
    deliveryFee: Number(order.delivery_fee),
    platformFee: Number(order.platform_fee),
    discount: Number(order.discount),
    total: Number(order.total),
    otp: order.otp,
    qrToken: order.qr_token,
    paymentRef: order.payment_ref,
    atGateAt: order.at_gate_at ? new Date(order.at_gate_at).toISOString() : null,
    collectBy,
    eta,
    shelfNo: order.shelf_no || null,
    reminded20m: Boolean(order.reminded_20m),
    lockerMessage:
      status === 'uncollected'
        ? `Held in Gate Locker / Shelf ${order.shelf_no || 'G-01'} after 15 min — Warden has been alerted. Collect immediately at ${order.gate_name}.`
        : null,
    runNo,
    totalRuns,
    currentStep,
    timeline,
    rating: order.rating ? Number(order.rating) : null,
    missingItemReported,
    refundPolicy: missingItemReported ? REFUND_POLICY_TEXT : null,
    items: itemRows.map((i) => ({
      id: Number(i.id),
      restaurantId: Number(i.restaurant_id),
      restaurantName: i.restaurant_name,
      menuItemId: Number(i.menu_item_id),
      name: i.name_snapshot,
      price: Number(i.price_snapshot),
      qty: Number(i.qty),
    })),
    legs: legRows.map((l) => ({
      id: Number(l.id),
      restaurantId: Number(l.restaurant_id),
      restaurantName: l.restaurant_name,
      runId: l.run_id ? Number(l.run_id) : null,
      status: l.status,
      readyBy: l.ready_by,
      prepStartAt: l.prep_start_at,
    })),
  };
}

export async function rateOrder(orderId, studentId, rating) {
  const [rows] = await pool.query(`SELECT id, user_id, status FROM orders WHERE id = ? LIMIT 1`, [
    orderId,
  ]);
  if (rows.length === 0) throw new TrackServiceError(404, 'ORDER_NOT_FOUND', 'Order not found');
  if (Number(rows[0].user_id) !== Number(studentId)) {
    throw new TrackServiceError(403, 'FORBIDDEN_ORDER', 'You can only rate your own orders');
  }

  await pool.query(`UPDATE orders SET rating = ? WHERE id = ?`, [rating, orderId]);
  emitToRoom(`user:${studentId}`, 'order:updated', {
    orderId: Number(orderId),
    rating,
  });
  return { ok: true, orderId: Number(orderId), rating };
}

export async function reportMissingItem(orderId, studentId) {
  const [rows] = await pool.query(
    `SELECT id, user_id, campus_id, status FROM orders WHERE id = ? LIMIT 1`,
    [orderId]
  );
  if (rows.length === 0) throw new TrackServiceError(404, 'ORDER_NOT_FOUND', 'Order not found');
  const order = rows[0];
  if (Number(order.user_id) !== Number(studentId)) {
    throw new TrackServiceError(403, 'FORBIDDEN_ORDER', 'You can only report on your own orders');
  }

  const [ins] = await pool.query(
    `INSERT INTO alerts (campus_id, order_id, type, resolved) VALUES (?, ?, 'missing_item', FALSE)`,
    [order.campus_id, orderId]
  );

  emitToRoom(`campus:${order.campus_id}:ops`, 'alert:created', {
    id: Number(ins.insertId),
    orderId: Number(orderId),
    type: 'missing_item',
  });
  emitToRoom(`campus:${order.campus_id}:warden`, 'alert:created', {
    id: Number(ins.insertId),
    orderId: Number(orderId),
    type: 'missing_item',
  });
  emitToRoom(`campus:${order.campus_id}:warden`, 'warden:updated', {
    orderId: Number(orderId),
    alertType: 'missing_item',
  });
  emitToRoom(`user:${studentId}`, 'order:updated', {
    orderId: Number(orderId),
    missingItemReported: true,
  });

  return {
    ok: true,
    alertId: Number(ins.insertId),
    orderId: Number(orderId),
    refundPolicy: REFUND_POLICY_TEXT,
  };
}

export async function resolveFallbackChoice(orderId, studentId, { choice, windowInstanceId }) {
  const [rows] = await pool.query(`SELECT * FROM orders WHERE id = ? LIMIT 1`, [orderId]);
  if (rows.length === 0) throw new TrackServiceError(404, 'ORDER_NOT_FOUND', 'Order not found');
  const order = rows[0];
  if (Number(order.user_id) !== Number(studentId)) {
    throw new TrackServiceError(403, 'FORBIDDEN_ORDER', 'You can only update your own orders');
  }
  if (order.status !== 'fallback') {
    throw new TrackServiceError(409, 'NOT_IN_FALLBACK', 'Order is not waiting on a fallback decision');
  }

  if (choice === 'normal_delivery') {
    const newDelivery = Number(order.delivery_fee) + 40;
    const newTotal = Math.round((Number(order.total) + 40) * 100) / 100;
    await pool.query(
      `UPDATE orders
       SET mode = 'normal', window_instance_id = NULL, delivery_fee = ?, total = ?, status = 'picked_up'
       WHERE id = ?`,
      [newDelivery, newTotal, orderId]
    );
    await pool.query(
      `UPDATE combo_legs SET run_id = NULL, status = 'picked_up' WHERE order_id = ?`,
      [orderId]
    );
    await pool.query(
      `UPDATE alerts SET resolved = TRUE WHERE order_id = ? AND type = 'underfilled'`,
      [orderId]
    );
    emitToRoom(`user:${studentId}`, 'order:updated', {
      orderId: Number(orderId),
      status: 'picked_up',
      mode: 'normal',
    });
    return {
      ok: true,
      orderId: Number(orderId),
      choice,
      status: 'picked_up',
      total: newTotal,
    };
  }

  // 'next_window'
  const slots = await listWindowSlots(order.campus_id, new Date());
  const nextSlot = windowInstanceId
    ? slots.find((s) => Number(s.id) === Number(windowInstanceId) && s.eligible)
    : slots.find((s) => s.eligible && Number(s.id) !== Number(order.window_instance_id));

  if (!nextSlot) {
    throw new TrackServiceError(409, 'NO_OPEN_WINDOW', 'No upcoming open window slot available');
  }

  await pool.query(
    `UPDATE orders SET window_instance_id = ?, status = 'paid' WHERE id = ?`,
    [nextSlot.id, orderId]
  );
  await pool.query(
    `UPDATE combo_legs SET run_id = NULL, ready_by = NULL, prep_start_at = NULL, status = 'pending' WHERE order_id = ?`,
    [orderId]
  );
  await pool.query(
    `UPDATE alerts SET resolved = TRUE WHERE order_id = ? AND type = 'underfilled'`,
    [orderId]
  );

  emitToRoom(`user:${studentId}`, 'order:updated', {
    orderId: Number(orderId),
    status: 'paid',
    windowInstanceId: nextSlot.id,
  });

  return {
    ok: true,
    orderId: Number(orderId),
    choice,
    status: 'paid',
    windowInstanceId: nextSlot.id,
    windowLabel: nextSlot.label,
  };
}
