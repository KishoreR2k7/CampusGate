import { pool } from '../db/pool.js';
import { processUncollectedOrders } from '../jobs/scheduler.js';
import { emitToRoom } from '../realtime/socket.js';
import { audit } from '../utils/audit.js';
import { clearDemoClock, getDemoClockState, getNow, setDemoClock } from '../utils/demoClock.js';
import { buildRuns } from './batchingService.js';
import { getCampusNextWindowSummary } from './campusService.js';
import { assignShelvesForOrders } from './gateService.js';
import { simulateWindowRuns, stopAllSimulators } from './simulationService.js';
import { computeSlotTimestamps } from './windowService.js';

export class DemoServiceError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

async function resolveActiveWindowInstance(campusId = 1, explicitId = null) {
  if (explicitId) {
    const [rows] = await pool.query(
      `SELECT wi.*, w.campus_id, w.label, w.start_time, w.end_time, w.cutoff_minutes
       FROM window_instances wi
       INNER JOIN windows w ON w.id = wi.window_id
       WHERE wi.id = ? LIMIT 1`,
      [explicitId]
    );
    if (rows.length > 0) return rows[0];
  }

  const [rows] = await pool.query(
    `SELECT wi.*, w.campus_id, w.label, w.start_time, w.end_time, w.cutoff_minutes,
            (SELECT COUNT(*) FROM orders o WHERE o.window_instance_id = wi.id) AS ord_cnt
     FROM window_instances wi
     INNER JOIN windows w ON w.id = wi.window_id
     WHERE w.campus_id = ?
     ORDER BY CASE WHEN (SELECT COUNT(*) FROM orders o WHERE o.window_instance_id = wi.id) >= 10 THEN 0 ELSE 1 END,
              CASE wi.status WHEN 'open' THEN 1 WHEN 'cutoff' THEN 2 WHEN 'dispatched' THEN 3 WHEN 'closed' THEN 4 ELSE 5 END,
              wi.id ASC
     LIMIT 1`,
    [campusId]
  );
  if (rows.length === 0) {
    throw new DemoServiceError(404, 'NO_WINDOW', 'No window instance found for campus');
  }
  return rows[0];
}

export async function resetTonightDemo(campusId = 1, req = null) {
  stopAllSimulators();
  clearDemoClock();

  const wi = await resolveActiveWindowInstance(campusId);
  const wiId = Number(wi.id);

  // Clean transient demo mutations while restoring seeded baseline cleanly
  await pool.query(
    `DELETE FROM handoffs WHERE order_id IN (SELECT id FROM orders WHERE campus_id = ?)`,
    [campusId]
  );
  await pool.query(`DELETE FROM alerts WHERE campus_id = ?`, [campusId]);
  await pool.query(
    `DELETE FROM orders WHERE campus_id = ? AND (payment_ref IS NULL OR payment_ref NOT LIKE 'UPI-SEED-%')`,
    [campusId]
  );
  await pool.query(
    `UPDATE combo_legs cl
     SET run_id = NULL, ready_by = NULL, prep_start_at = NULL, status = 'pending'
     FROM orders o
     WHERE o.id = cl.order_id AND o.window_instance_id = ?`,
    [wiId]
  );
  await pool.query(`DELETE FROM runs WHERE window_instance_id = ?`, [wiId]);
  await pool.query(
    `UPDATE orders
     SET status = 'paid', shelf_no = NULL, otp_attempts = 0, otp_locked_until = NULL,
         at_gate_at = NULL, reminded_20m = FALSE, rating = NULL
     WHERE window_instance_id = ?`,
    [wiId]
  );
  await pool.query(`UPDATE window_instances SET status = 'open' WHERE id = ?`, [wiId]);
  await pool.query(`UPDATE campus_restaurants SET approved = TRUE WHERE campus_id = ?`, [campusId]);
  await pool.query(`DELETE FROM economics_config WHERE campus_id = ?`, [campusId]);
  await pool.query(
    `UPDATE economics_config
     SET basket_avg = 150.00, platform_fee_net = 14.90, commission_pct = 15.00,
         rider_cost_per_run = 100.00, desk_cost_per_order = 2.50, nudge_discount = 10.00,
         min_parcels_per_run = 4, max_parcels_per_run = 8
     WHERE campus_id IS NULL`
  );

  emitToRoom(`campus:${campusId}:ops`, 'runs:built', { windowInstanceId: wiId, reset: true });
  emitToRoom(`campus:${campusId}:warden`, 'warden:updated', { windowInstanceId: wiId, reset: true });
  emitToRoom(`campus:${campusId}:gate`, 'run:updated', { windowInstanceId: wiId, reset: true });

  if (req) {
    await audit(req, 'demo.reset', 'window_instances', String(wiId), null, { campusId, wiId });
  }

  return {
    ok: true,
    windowInstanceId: wiId,
    clock: getDemoClockState(),
  };
}

export async function setDemoClockBeforeWindow(
  { campusId = 1, minutesBeforeWindow = 38, pastCutoff = false, reset = false } = {},
  req = null
) {
  if (reset) {
    const state = clearDemoClock();
    const summary = await getCampusNextWindowSummary(campusId, getNow());
    return { ok: true, clock: state, windowSummary: summary };
  }

  const wi = await resolveActiveWindowInstance(campusId);
  const { startsAt, cutoffAt } = computeSlotTimestamps(
    wi.date,
    wi.start_time,
    wi.end_time,
    wi.cutoff_minutes
  );

  const fixedNow = pastCutoff
    ? new Date(cutoffAt.getTime() + 2 * 60_000)
    : new Date(startsAt.getTime() - Number(minutesBeforeWindow) * 60_000);

  const state = setDemoClock({
    fixedNow,
    label: pastCutoff ? 'Past cut-off demo clock' : `${minutesBeforeWindow} min before window`,
    targetWindowInstanceId: wi.id,
  });

  const summary = await getCampusNextWindowSummary(campusId, getNow());
  if (req) {
    await audit(req, 'demo.clock', 'window_instances', String(wi.id), null, state);
  }

  return { ok: true, clock: state, windowSummary: summary };
}

export async function demoBuildRuns({ campusId = 1, windowInstanceId = null } = {}, req = null) {
  const wi = await resolveActiveWindowInstance(campusId, windowInstanceId);
  const res = await buildRuns(wi.id);
  if (req) {
    await audit(req, 'demo.build_runs', 'window_instances', String(wi.id), null, {
      confirmedRuns: res.confirmedRuns,
      fallbackRuns: res.fallbackRuns,
    });
  }
  return res;
}

export async function demoSimulateRuns(
  { campusId = 1, windowInstanceId = null, speed = 10 } = {},
  req = null
) {
  const wi = await resolveActiveWindowInstance(campusId, windowInstanceId);
  const [runRows] = await pool.query(
    `SELECT COUNT(*) AS cnt FROM runs WHERE window_instance_id = ? AND status IN ('confirmed', 'picked_up')`,
    [wi.id]
  );
  if (Number(runRows[0]?.cnt || 0) === 0) {
    await buildRuns(wi.id);
  }
  const sim = await simulateWindowRuns(wi.id, campusId, { speed });
  if (req) {
    await audit(req, 'demo.simulate', 'window_instances', String(wi.id), null, { speed });
  }
  return sim;
}

export async function demoJumpKarthikAtGate({ campusId = 1 } = {}, req = null) {
  const [karthikRows] = await pool.query(
    `SELECT id, name FROM users WHERE phone = '+919840100001' OR email = 'karthik@demo.com' LIMIT 1`
  );
  if (karthikRows.length === 0) {
    throw new DemoServiceError(404, 'KARTHIK_NOT_FOUND', 'Hero student Karthik not found');
  }
  const karthik = karthikRows[0];

  const [orders] = await pool.query(
    `SELECT id, otp, status FROM orders
     WHERE user_id = ? AND campus_id = ? AND status != 'cancelled'
     ORDER BY (status != 'collected') DESC, id DESC LIMIT 1`,
    [karthik.id, campusId]
  );
  if (orders.length === 0) {
    throw new DemoServiceError(404, 'ORDER_NOT_FOUND', 'Karthik has no order in this campus');
  }

  const orderId = Number(orders[0].id);
  const now = new Date();
  await pool.query(
    `UPDATE orders
     SET status = 'at_gate', at_gate_at = ?, otp_attempts = 0, otp_locked_until = NULL, reminded_20m = FALSE
     WHERE id = ?`,
    [now, orderId]
  );
  await pool.query(`UPDATE combo_legs SET status = 'at_gate' WHERE order_id = ?`, [orderId]);
  const shelfMap = await assignShelvesForOrders(pool, [orderId]);
  const shelfNo = shelfMap.get(orderId) || 'G-01';

  const collectBy = new Date(now.getTime() + 15 * 60_000).toISOString();
  emitToRoom(`user:${karthik.id}`, 'order:updated', {
    orderId,
    status: 'at_gate',
    atGateAt: now.toISOString(),
    collectBy,
    shelfNo,
  });
  emitToRoom(`campus:${campusId}:warden`, 'warden:updated', { orderId, status: 'at_gate' });
  emitToRoom(`campus:${campusId}:gate`, 'run:updated', { orderId, status: 'at_gate', shelfNo });

  if (req) {
    await audit(req, 'demo.jump_karthik', 'orders', String(orderId), null, { shelfNo });
  }

  return {
    ok: true,
    orderId,
    otp: orders[0].otp,
    shelfNo,
    status: 'at_gate',
  };
}

export async function demoTriggerUncollected(
  { campusId = 1, orderId = null, minutesAgo = 21 } = {},
  req = null
) {
  let targetId = orderId ? Number(orderId) : null;
  if (!targetId) {
    const [rows] = await pool.query(
      `SELECT o.id FROM orders o
       INNER JOIN users u ON u.id = o.user_id
       WHERE o.campus_id = ? AND o.status != 'collected' AND o.status != 'cancelled'
       ORDER BY (u.phone = '+919840100001') DESC, (o.status = 'at_gate') DESC, o.id DESC LIMIT 1`,
      [campusId]
    );
    targetId = rows[0]?.id ? Number(rows[0].id) : null;
  }

  if (!targetId) {
    throw new DemoServiceError(404, 'NO_ORDER', 'No eligible active order found to mark uncollected');
  }

  await pool.query(
    `UPDATE orders
     SET status = 'at_gate',
         at_gate_at = NOW() - (?::numeric * INTERVAL '1 minute'),
         reminded_20m = FALSE,
         shelf_no = COALESCE(shelf_no, 'G-01')
     WHERE id = ?`,
    [minutesAgo, targetId]
  );

  const cronRes = await processUncollectedOrders(new Date());
  if (req) {
    await audit(req, 'demo.trigger_uncollected', 'orders', String(targetId), null, cronRes);
  }

  return {
    ok: true,
    targetOrderId: targetId,
    ...cronRes,
  };
}
