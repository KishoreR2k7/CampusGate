import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { emitToRoom } from '../realtime/socket.js';
import { buildRuns } from './batchingService.js';
import { assignShelvesForOrders } from './gateService.js';

const activeTimersByWindow = new Map();

export function stopAllSimulators() {
  for (const timers of activeTimersByWindow.values()) {
    for (const t of timers) clearTimeout(t);
  }
  activeTimersByWindow.clear();
}

async function advanceWindowStage(windowInstanceId, campusId, stage) {
  const [runRows] = await pool.query(
    `SELECT id, run_no, status FROM runs WHERE window_instance_id = ? AND status != 'fallback' ORDER BY run_no ASC`,
    [windowInstanceId]
  );
  if (runRows.length === 0) return;

  const activeRunIds = runRows
    .filter((r) => ['confirmed', 'picked_up'].includes(r.status))
    .map((r) => Number(r.id));
  if (activeRunIds.length === 0) return;

  const [orderRows] = await pool.query(
    `SELECT DISTINCT o.id, o.user_id
     FROM orders o
     INNER JOIN combo_legs cl ON cl.order_id = o.id
     WHERE cl.run_id IN (?) AND o.status NOT IN ('cancelled', 'collected', 'fallback')`,
    [activeRunIds]
  );
  const orderIds = orderRows.map((o) => Number(o.id));

  let atGateAtIso = null;
  let collectByIso = null;

  if (stage === 'preparing') {
    await pool.query(
      `UPDATE combo_legs SET status = 'preparing' WHERE run_id IN (?) AND status IN ('pending','confirmed')`,
      [activeRunIds]
    );
  } else if (stage === 'picked_up') {
    await pool.query(
      `UPDATE runs SET status = 'picked_up' WHERE id IN (?) AND status = 'confirmed'`,
      [activeRunIds]
    );
    await pool.query(
      `UPDATE combo_legs SET status = 'picked_up' WHERE run_id IN (?) AND status IN ('pending','confirmed','preparing','ready')`,
      [activeRunIds]
    );
    if (orderIds.length > 0) {
      await pool.query(
        `UPDATE orders SET status = 'picked_up' WHERE id IN (?) AND status IN ('paid','batched')`,
        [orderIds]
      );
    }
  } else if (stage === 'at_gate') {
    const now = new Date();
    atGateAtIso = now.toISOString();
    collectByIso = new Date(now.getTime() + 15 * 60_000).toISOString();

    await pool.query(
      `UPDATE runs SET status = 'at_gate' WHERE id IN (?) AND status IN ('confirmed','picked_up')`,
      [activeRunIds]
    );
    await pool.query(
      `UPDATE combo_legs SET status = 'at_gate' WHERE run_id IN (?) AND status IN ('pending','confirmed','preparing','ready','picked_up')`,
      [activeRunIds]
    );
    if (orderIds.length > 0) {
      await pool.query(
        `UPDATE orders SET status = 'at_gate', at_gate_at = ? WHERE id IN (?) AND status IN ('paid','batched','picked_up')`,
        [now, orderIds]
      );
      await assignShelvesForOrders(pool, orderIds);
    }
  }

  for (const ord of orderRows) {
    emitToRoom(`user:${ord.user_id}`, 'order:updated', {
      orderId: Number(ord.id),
      windowInstanceId: Number(windowInstanceId),
      status: stage === 'preparing' ? 'batched' : stage,
      stage,
      atGateAt: atGateAtIso,
      collectBy: collectByIso,
    });
  }

  emitToRoom(`campus:${campusId}:ops`, 'run:updated', {
    windowInstanceId: Number(windowInstanceId),
    stage,
  });
  emitToRoom(`campus:${campusId}:gate`, 'run:updated', {
    windowInstanceId: Number(windowInstanceId),
    stage,
  });
  if (stage === 'at_gate') {
    emitToRoom(`campus:${campusId}:warden`, 'run:updated', {
      windowInstanceId: Number(windowInstanceId),
      stage,
    });
  }
}

export async function simulateWindowRuns(windowInstanceId, scopedCampusId, { speed = 10 } = {}) {
  if (!env.demoMode) {
    const err = new Error('Simulator is available only in DEMO_MODE=true');
    err.statusCode = 403;
    err.code = 'DEMO_MODE_DISABLED';
    throw err;
  }

  const [wiRows] = await pool.query(
    `SELECT wi.id, wi.status, w.campus_id
     FROM window_instances wi
     INNER JOIN windows w ON w.id = wi.window_id
     WHERE wi.id = ? LIMIT 1`,
    [windowInstanceId]
  );
  if (wiRows.length === 0) {
    const err = new Error('Window instance not found');
    err.statusCode = 404;
    err.code = 'WINDOW_NOT_FOUND';
    throw err;
  }
  const wi = wiRows[0];
  if (scopedCampusId && Number(wi.campus_id) !== Number(scopedCampusId)) {
    const err = new Error('Window belongs to another campus');
    err.statusCode = 403;
    err.code = 'FORBIDDEN_CAMPUS_WINDOW';
    throw err;
  }
  const campusId = Number(wi.campus_id);

  // Ensure runs exist before advancing simulation
  const [unbatched] = await pool.query(
    `SELECT COUNT(*) AS cnt FROM orders WHERE window_instance_id = ? AND status = 'paid'`,
    [windowInstanceId]
  );
  const [existingRuns] = await pool.query(
    `SELECT COUNT(*) AS cnt FROM runs WHERE window_instance_id = ?`,
    [windowInstanceId]
  );
  if (Number(existingRuns[0].cnt) === 0 || Number(unbatched[0].cnt) > 0) {
    await buildRuns(windowInstanceId);
  }

  // Cancel any earlier timers for this window
  const oldTimers = activeTimersByWindow.get(Number(windowInstanceId)) || [];
  for (const t of oldTimers) clearTimeout(t);

  const stepMs = Math.max(40, Math.round(3000 / Math.max(1, Number(speed))));
  const stages = ['preparing', 'picked_up', 'at_gate'];
  const timers = [];

  stages.forEach((stage, idx) => {
    const timer = setTimeout(() => {
      advanceWindowStage(Number(windowInstanceId), campusId, stage).catch((err) => {
        console.error(`[simulate] window=${windowInstanceId} stage=${stage} error:`, err.message);
      });
    }, stepMs * (idx + 1));
    timer.unref?.();
    timers.push(timer);
  });

  activeTimersByWindow.set(Number(windowInstanceId), timers);

  return {
    ok: true,
    windowInstanceId: Number(windowInstanceId),
    campusId,
    speed: Number(speed),
    stepMs,
    stages,
  };
}
