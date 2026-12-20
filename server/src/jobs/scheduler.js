import cron from 'node-cron';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { emitToRoom } from '../realtime/socket.js';
import { buildRuns } from '../services/batchingService.js';
import { computeSlotTimestamps, getNextWindow } from '../services/windowService.js';

let scheduledTask = null;

/**
 * Checks orders sitting at the gate desk:
 * - >15 min at_gate -> mark 'uncollected', create 'uncollected' alert, emit to warden & student.
 * - >=20 min at_gate/uncollected without second reminder -> set reminded_20m=TRUE, emit reminder to student.
 */
export async function processUncollectedOrders(now = new Date()) {
  const cutoff15m = new Date(now.getTime() - 15 * 60_000);
  const cutoff20m = new Date(now.getTime() - 20 * 60_000);

  const [late15] = await pool.query(
    `SELECT o.id, o.user_id, o.campus_id, c.gate_name
     FROM orders o
     INNER JOIN campuses c ON c.id = o.campus_id
     WHERE o.status = 'at_gate' AND o.at_gate_at IS NOT NULL AND o.at_gate_at <= ?`,
    [cutoff15m]
  );

  const markedUncollectedIds = [];
  for (const ord of late15) {
    await pool.query(`UPDATE orders SET status = 'uncollected' WHERE id = ? AND status = 'at_gate'`, [
      ord.id,
    ]);
    const [existingAlert] = await pool.query(
      `SELECT id FROM alerts WHERE order_id = ? AND type = 'uncollected' AND resolved = FALSE LIMIT 1`,
      [ord.id]
    );
    let alertId = existingAlert[0]?.id;
    if (!alertId) {
      const [ins] = await pool.query(
        `INSERT INTO alerts (campus_id, order_id, type, resolved) VALUES (?, ?, 'uncollected', FALSE)`,
        [ord.campus_id, ord.id]
      );
      alertId = ins.insertId;
    }

    markedUncollectedIds.push(Number(ord.id));

    emitToRoom(`campus:${ord.campus_id}:warden`, 'alert:created', {
      id: Number(alertId),
      orderId: Number(ord.id),
      type: 'uncollected',
    });
    emitToRoom(`campus:${ord.campus_id}:warden`, 'warden:updated', {
      orderId: Number(ord.id),
      status: 'uncollected',
    });
    emitToRoom(`campus:${ord.campus_id}:gate`, 'run:updated', {
      orderId: Number(ord.id),
      status: 'uncollected',
    });
    emitToRoom(`campus:${ord.campus_id}:ops`, 'alert:created', {
      id: Number(alertId),
      orderId: Number(ord.id),
      type: 'uncollected',
    });
    emitToRoom(`user:${ord.user_id}`, 'order:updated', {
      orderId: Number(ord.id),
      status: 'uncollected',
      reminder: 'uncollected_15m',
    });
  }

  const [late20] = await pool.query(
    `SELECT o.id, o.user_id, o.campus_id, c.gate_name
     FROM orders o
     INNER JOIN campuses c ON c.id = o.campus_id
     WHERE o.status IN ('at_gate', 'uncollected')
       AND o.reminded_20m = FALSE
       AND o.at_gate_at IS NOT NULL
       AND o.at_gate_at <= ?`,
    [cutoff20m]
  );

  const secondRemindedIds = [];
  for (const ord of late20) {
    await pool.query(`UPDATE orders SET reminded_20m = TRUE WHERE id = ?`, [ord.id]);
    secondRemindedIds.push(Number(ord.id));
    emitToRoom(`user:${ord.user_id}`, 'order:updated', {
      orderId: Number(ord.id),
      reminder: '20m_second_reminder',
      message: `Final reminder: collect parcel #${ord.id} from ${ord.gate_name}`,
    });
  }

  return { markedUncollectedIds, secondRemindedIds };
}

/**
 * Runs one minute-level scheduler pass:
 * 1. Ensures active upcoming window instances exist ("open").
 * 2. Moves past-cutoff instances to "cutoff" -> runs buildRuns() -> marks "dispatched".
 * 3. Closes expired instances well past window end time.
 * 4. Runs 15m/20m uncollected checks.
 */
export async function runSchedulerTick(now = new Date()) {
  const [campuses] = await pool.query(`SELECT id FROM campuses`);
  for (const c of campuses) {
    await getNextWindow(c.id, now);
  }

  const [candidates] = await pool.query(
    `SELECT wi.id, wi.date, wi.status, w.start_time, w.end_time, w.cutoff_minutes,
            (SELECT COUNT(*) FROM runs r WHERE r.window_instance_id = wi.id) AS runs_count
     FROM window_instances wi
     INNER JOIN windows w ON w.id = wi.window_id
     WHERE wi.status IN ('open', 'cutoff', 'dispatched')`
  );

  const builtWindowIds = [];
  const closedWindowIds = [];

  for (const wi of candidates) {
    const { endsAt, cutoffAt } = computeSlotTimestamps(
      wi.date,
      wi.start_time,
      wi.end_time,
      wi.cutoff_minutes
    );

    const closeAfterMs = endsAt.getTime() + 2 * 3600_000;
    if (now.getTime() > closeAfterMs && wi.status !== 'closed') {
      await pool.query(`UPDATE window_instances SET status = 'closed' WHERE id = ?`, [wi.id]);
      closedWindowIds.push(wi.id);
      continue;
    }

    if (now.getTime() >= cutoffAt.getTime() && wi.status !== 'dispatched' && Number(wi.runs_count) === 0) {
      await pool.query(`UPDATE window_instances SET status = 'cutoff' WHERE id = ? AND status = 'open'`, [
        wi.id,
      ]);
      await buildRuns(wi.id);
      builtWindowIds.push(wi.id);
    }
  }

  const uncollected = await processUncollectedOrders(now);
  return { builtWindowIds, closedWindowIds, ...uncollected };
}

export function startScheduler() {
  if (env.nodeEnv === 'test' || scheduledTask) return scheduledTask;
  scheduledTask = cron.schedule('* * * * *', async () => {
    try {
      await runSchedulerTick(new Date());
    } catch (err) {
      console.error('[scheduler] tick error:', err.message);
    }
  });
  return scheduledTask;
}

export function stopScheduler() {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}
