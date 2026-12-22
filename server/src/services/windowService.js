import { pool } from '../db/pool.js';
import { getNow } from '../utils/demoClock.js';

const IST_OFFSET_MIN = 330; // Asia/Kolkata (+05:30)

export function toCampusDateParts(date) {
  const shifted = new Date(date.getTime() + IST_OFFSET_MIN * 60_000);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth();
  const day = shifted.getUTCDate();
  const dayOfWeek = shifted.getUTCDay();
  const isoDate = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, dayOfWeek, isoDate };
}

export function makeUtcFromIst(year, month, day, timeStr) {
  const [hh, mm, ss = '0'] = String(timeStr).split(':');
  const utcMs =
    Date.UTC(year, month, day, Number(hh), Number(mm), Number(ss), 0) -
    IST_OFFSET_MIN * 60_000;
  return new Date(utcMs);
}

export function computeSlotTimestamps(dateValue, startTime, endTime, cutoffMinutes) {
  const dateStr =
    dateValue instanceof Date
      ? dateValue.toISOString().slice(0, 10)
      : String(dateValue).slice(0, 10);
  const [y, m, d] = dateStr.split('-').map(Number);
  const startsAt = makeUtcFromIst(y, m - 1, d, startTime);
  const endsAt = makeUtcFromIst(y, m - 1, d, endTime);
  const cutoffAt = new Date(startsAt.getTime() - Number(cutoffMinutes) * 60_000);
  return { dateStr, startsAt, endsAt, cutoffAt };
}

/**
 * Returns the next active or upcoming window_instance for a campus,
 * creating the date's window_instance row if it does not exist yet.
 */
export async function getNextWindow(campusId, now = getNow()) {
  const [windowRows] = await pool.query(
    `SELECT id, campus_id, label, day_of_week, start_time, end_time, cutoff_minutes, active
     FROM windows
     WHERE campus_id = ? AND active = TRUE
     ORDER BY start_time ASC`,
    [campusId]
  );

  if (windowRows.length === 0) {
    return null;
  }

  const candidates = [];
  for (let offsetDays = 0; offsetDays <= 7; offsetDays++) {
    const probe = new Date(now.getTime() + offsetDays * 86_400_000);
    const parts = toCampusDateParts(probe);

    for (const w of windowRows) {
      if (w.day_of_week !== null && Number(w.day_of_week) !== parts.dayOfWeek) {
        continue;
      }
      const startsAt = makeUtcFromIst(parts.year, parts.month, parts.day, w.start_time);
      const endsAt = makeUtcFromIst(parts.year, parts.month, parts.day, w.end_time);
      const cutoffAt = new Date(startsAt.getTime() - Number(w.cutoff_minutes) * 60_000);

      if (endsAt.getTime() > now.getTime()) {
        candidates.push({
          window: w,
          date: parts.isoDate,
          startsAt,
          endsAt,
          cutoffAt,
        });
      }
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const chosen =
    candidates.find((c) => c.cutoffAt.getTime() > now.getTime()) || candidates[0];

  const isCutoffPassed = now.getTime() > chosen.cutoffAt.getTime();
  const defaultStatus = isCutoffPassed ? 'cutoff' : 'open';

  await pool.query(
    `INSERT INTO window_instances (window_id, date, status) VALUES (?, ?, ?)
     ON CONFLICT (window_id, date) DO NOTHING`,
    [chosen.window.id, chosen.date, defaultStatus]
  );

  const [instRows] = await pool.query(
    `SELECT id, window_id, date, status FROM window_instances WHERE window_id = ? AND date = ? LIMIT 1`,
    [chosen.window.id, chosen.date]
  );
  const inst = instRows[0];

  const secondsToCutoff = Math.max(
    0,
    Math.floor((chosen.cutoffAt.getTime() - now.getTime()) / 1000)
  );
  const secondsToStart = Math.max(
    0,
    Math.floor((chosen.startsAt.getTime() - now.getTime()) / 1000)
  );

  const dateStr =
    inst.date instanceof Date
      ? inst.date.toISOString().slice(0, 10)
      : String(inst.date).slice(0, 10);

  return {
    id: inst.id,
    windowId: chosen.window.id,
    campusId: Number(campusId),
    label: chosen.window.label,
    date: dateStr,
    startsAt: chosen.startsAt.toISOString(),
    endsAt: chosen.endsAt.toISOString(),
    cutoffAt: chosen.cutoffAt.toISOString(),
    cutoffMinutes: Number(chosen.window.cutoff_minutes),
    secondsToCutoff,
    secondsToStart,
    isCutoffPassed,
    status: inst.status,
  };
}

/**
 * Lists upcoming window slots for S7 Checkout (including any past-cutoff slots from today as disabled).
 */
export async function listWindowSlots(campusId, now = getNow()) {
  const [windowRows] = await pool.query(
    `SELECT id, campus_id, label, day_of_week, start_time, end_time, cutoff_minutes, active
     FROM windows
     WHERE campus_id = ? AND active = TRUE
     ORDER BY start_time ASC`,
    [campusId]
  );

  const slots = [];
  for (let offsetDays = 0; offsetDays <= 3; offsetDays++) {
    const probe = new Date(now.getTime() + offsetDays * 86_400_000);
    const parts = toCampusDateParts(probe);

    for (const w of windowRows) {
      if (w.day_of_week !== null && Number(w.day_of_week) !== parts.dayOfWeek) {
        continue;
      }
      const startsAt = makeUtcFromIst(parts.year, parts.month, parts.day, w.start_time);
      const endsAt = makeUtcFromIst(parts.year, parts.month, parts.day, w.end_time);
      const cutoffAt = new Date(startsAt.getTime() - Number(w.cutoff_minutes) * 60_000);

      // Keep today's slots even if past cutoff (until endsAt), plus future days' slots
      if (offsetDays === 0 || endsAt.getTime() > now.getTime()) {
        const isTimePassed = now.getTime() > cutoffAt.getTime();
        const defaultStatus = isTimePassed ? 'cutoff' : 'open';

        await pool.query(
          `INSERT INTO window_instances (window_id, date, status) VALUES (?, ?, ?)
           ON CONFLICT (window_id, date) DO NOTHING`,
          [w.id, parts.isoDate, defaultStatus]
        );
        const [instRows] = await pool.query(
          `SELECT id, status FROM window_instances WHERE window_id = ? AND date = ? LIMIT 1`,
          [w.id, parts.isoDate]
        );
        const inst = instRows[0];
        const isCutoffPassed = inst.status !== 'open' || isTimePassed;

        slots.push({
          id: inst.id,
          windowId: w.id,
          campusId: Number(campusId),
          label: w.label,
          date: parts.isoDate,
          startsAt: startsAt.toISOString(),
          endsAt: endsAt.toISOString(),
          cutoffAt: cutoffAt.toISOString(),
          cutoffMinutes: Number(w.cutoff_minutes),
          secondsToCutoff: Math.max(0, Math.floor((cutoffAt.getTime() - now.getTime()) / 1000)),
          status: inst.status,
          isCutoffPassed,
          eligible: !isCutoffPassed,
          disabledReason: isCutoffPassed
            ? `Order cut-off passed (${w.cutoff_minutes} min before window start)`
            : null,
        });
      }
    }
  }

  slots.sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
  return slots;
}

/**
 * Computes current fill metrics for a window_instance.
 */
export async function getFill(windowInstanceId) {
  const [orderRows] = await pool.query(
    `SELECT COUNT(*) AS "ordersCount"
     FROM orders
     WHERE window_instance_id = ? AND status != 'cancelled'`,
    [windowInstanceId]
  );

  const [parcelRows] = await pool.query(
    `SELECT COUNT(*) AS "parcelsCount"
     FROM combo_legs cl
     INNER JOIN orders o ON o.id = cl.order_id
     WHERE o.window_instance_id = ? AND o.status != 'cancelled' AND cl.status != 'cancelled'`,
    [windowInstanceId]
  );

  const [runRows] = await pool.query(
    `SELECT COUNT(*) AS "runsConfirmed"
     FROM runs
     WHERE window_instance_id = ? AND status = 'confirmed'`,
    [windowInstanceId]
  );

  const target = Number(process.env.WINDOW_FILL_TARGET || 150);

  return {
    ordersCount: Number(orderRows[0].ordersCount || 0),
    parcelsCount: Number(parcelRows[0].parcelsCount || 0),
    target,
    runsConfirmed: Number(runRows[0].runsConfirmed || 0),
  };
}
