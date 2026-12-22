import { pool } from '../db/pool.js';
import { emitToRoom } from '../realtime/socket.js';
import { audit } from '../utils/audit.js';
import { breakEvenParcels, getEconomicsConfig, perOrder } from './economicsService.js';

export class OpsServiceError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

export async function listOpsWindows({ campusId = null, date = null } = {}) {
  const where = [];
  const params = [];
  if (campusId) {
    where.push('w.campus_id = ?');
    params.push(Number(campusId));
  }
  if (date) {
    where.push('wi.date = ?');
    params.push(date);
  }
  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const [rows] = await pool.query(
    `SELECT wi.id, wi.window_id, wi.date, wi.status,
            w.campus_id, w.label, w.start_time, w.end_time, w.cutoff_minutes,
            c.name AS campus_name,
            (SELECT COUNT(*) FROM orders o WHERE o.window_instance_id = wi.id AND o.status != 'cancelled') AS orders_count,
            (SELECT COUNT(*) FROM combo_legs cl INNER JOIN orders o2 ON o2.id = cl.order_id WHERE o2.window_instance_id = wi.id AND o2.status != 'cancelled' AND cl.status != 'cancelled') AS parcels_count,
            (SELECT COUNT(*) FROM runs r WHERE r.window_instance_id = wi.id) AS runs_count,
            (SELECT COUNT(*) FROM runs r2 WHERE r2.window_instance_id = wi.id AND r2.status != 'fallback') AS confirmed_runs,
            (SELECT COUNT(*) FROM runs r3 WHERE r3.window_instance_id = wi.id AND r3.status = 'fallback') AS fallback_runs
     FROM window_instances wi
     INNER JOIN windows w ON w.id = wi.window_id
     INNER JOIN campuses c ON c.id = w.campus_id
     ${whereClause}
     ORDER BY wi.date DESC, wi.id DESC
     LIMIT 30`,
    params
  );

  return rows.map((r) => ({
    id: Number(r.id),
    windowId: Number(r.window_id),
    campusId: Number(r.campus_id),
    campusName: r.campus_name,
    label: r.label,
    date: r.date instanceof Date ? r.date.toISOString().slice(0, 10) : String(r.date).slice(0, 10),
    status: r.status,
    startTime: String(r.start_time),
    endTime: String(r.end_time),
    cutoffMinutes: Number(r.cutoff_minutes),
    ordersCount: Number(r.orders_count || 0),
    parcelsCount: Number(r.parcels_count || 0),
    runsCount: Number(r.runs_count || 0),
    confirmedRuns: Number(r.confirmed_runs || 0),
    fallbackRuns: Number(r.fallback_runs || 0),
  }));
}

async function ensureWindowScoped(windowInstanceId, scopedCampusId) {
  const [wiRows] = await pool.query(
    `SELECT wi.id, wi.date, wi.status, w.campus_id, w.label, c.name AS campus_name
     FROM window_instances wi
     INNER JOIN windows w ON w.id = wi.window_id
     INNER JOIN campuses c ON c.id = w.campus_id
     WHERE wi.id = ? LIMIT 1`,
    [windowInstanceId]
  );
  if (wiRows.length === 0) {
    throw new OpsServiceError(404, 'WINDOW_NOT_FOUND', 'Window instance not found');
  }
  const wi = wiRows[0];
  if (scopedCampusId && Number(wi.campus_id) !== Number(scopedCampusId)) {
    throw new OpsServiceError(403, 'FORBIDDEN_CAMPUS_WINDOW', 'Window belongs to another campus');
  }
  return wi;
}

export async function getOpsWindowMetrics(windowInstanceId, scopedCampusId) {
  const wi = await ensureWindowScoped(windowInstanceId, scopedCampusId);
  const campusId = Number(wi.campus_id);
  const config = await getEconomicsConfig(campusId);

  const [[orderAgg]] = await pool.query(
    `SELECT COUNT(*) AS "ordersCount",
            COALESCE(SUM(subtotal), 0) AS "grossMerchandise",
            COALESCE(SUM(platform_fee), 0) AS "platformFeeCollected",
            COALESCE(SUM(discount), 0) AS "discountsGiven"
     FROM orders
     WHERE window_instance_id = ? AND status != 'cancelled'`,
    [windowInstanceId]
  );

  const [[parcelAgg]] = await pool.query(
    `SELECT COUNT(*) AS "parcelsCount"
     FROM combo_legs cl
     INNER JOIN orders o ON o.id = cl.order_id
     WHERE o.window_instance_id = ? AND o.status != 'cancelled' AND cl.status != 'cancelled'`,
    [windowInstanceId]
  );

  const [runRows] = await pool.query(
    `SELECT id, run_no, status, parcel_count, restaurant_count, rider_cost
     FROM runs WHERE window_instance_id = ? ORDER BY run_no ASC`,
    [windowInstanceId]
  );

  const ordersCount = Number(orderAgg?.ordersCount || 0);
  const parcelsCount = Number(parcelAgg?.parcelsCount || 0);
  const confirmedRuns = runRows.filter((r) => r.status !== 'fallback');
  const fallbackRuns = runRows.filter((r) => r.status === 'fallback');

  const confirmedParcels = confirmedRuns.reduce((s, r) => s + Number(r.parcel_count || 0), 0);
  const confirmedRestaurants = confirmedRuns.reduce((s, r) => s + Number(r.restaurant_count || 0), 0);
  const totalRiderCost = confirmedRuns.reduce((s, r) => s + Number(r.rider_cost || 0), 0);

  const avgParcelsPerRun = confirmedRuns.length > 0 ? round2(confirmedParcels / confirmedRuns.length) : 0;
  const avgRestaurantsPerRun =
    confirmedRuns.length > 0 ? round2(confirmedRestaurants / confirmedRuns.length) : 0;

  // Economics breakdown using actual order count + run rider cost (or modeled when runs not yet built)
  const effectiveParcelsPerRun =
    avgParcelsPerRun > 0 ? avgParcelsPerRun : config.max_parcels_per_run || 8;
  const modeledUnit = perOrder(config, effectiveParcelsPerRun);

  const actualRiderCostPerOrder =
    ordersCount > 0 && confirmedRuns.length > 0
      ? round2(totalRiderCost / ordersCount)
      : modeledUnit.riderCost;

  const costPerOrder = round2(actualRiderCostPerOrder + config.desk_cost_per_order + config.nudge_discount);
  const revenuePerOrder = modeledUnit.revenue;
  const contributionPerOrder = round2(revenuePerOrder - costPerOrder);
  const contributionTotal = round2(contributionPerOrder * ordersCount);

  const target = Number(process.env.WINDOW_FILL_TARGET || 150);
  const fillPct = target > 0 ? round2((ordersCount / target) * 100) : 0;

  const [alertRows] = await pool.query(
    `SELECT a.id, a.order_id, a.type, a.resolved, a.created_at,
            u.name AS student_name, u.room_no AS room, o.status AS order_status
     FROM alerts a
     INNER JOIN orders o ON o.id = a.order_id
     INNER JOIN users u ON u.id = o.user_id
     WHERE a.campus_id = ?
     ORDER BY a.resolved ASC, a.id DESC
     LIMIT 30`,
    [campusId]
  );

  const alerts = alertRows.map((a) => ({
    id: Number(a.id),
    orderId: Number(a.order_id),
    type: a.type,
    resolved: Boolean(a.resolved),
    studentName: a.student_name,
    room: a.room,
    orderStatus: a.order_status,
    createdAt: a.created_at,
  }));

  return {
    windowInstanceId: Number(wi.id),
    campusId,
    campusName: wi.campus_name,
    label: wi.label,
    date: wi.date instanceof Date ? wi.date.toISOString().slice(0, 10) : String(wi.date).slice(0, 10),
    status: wi.status,
    orders: ordersCount,
    parcels: parcelsCount,
    targetOrders: target,
    fillPct,
    runs: {
      total: runRows.length,
      confirmed: confirmedRuns.length,
      fallback: fallbackRuns.length,
    },
    avgParcelsPerRun,
    avgRestaurantsPerRun,
    revenuePerOrder,
    costPerOrder,
    contributionPerOrder,
    contributionTotal,
    totalRiderCost: round2(totalRiderCost),
    breakEvenParcels: breakEvenParcels(config),
    economicsConfig: config,
    alerts,
    openAlertsCount: alerts.filter((a) => !a.resolved).length,
  };
}

export async function listOpsAlerts({ campusId = null, type = null } = {}) {
  const where = [];
  const params = [];
  if (campusId) {
    where.push('a.campus_id = ?');
    params.push(Number(campusId));
  }
  if (type) {
    where.push('a.type = ?');
    params.push(type);
  }
  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const [rows] = await pool.query(
    `SELECT a.id, a.campus_id, a.order_id, a.type, a.resolved, a.created_at,
            u.name AS student_name, u.room_no AS room, o.status AS order_status,
            STRING_AGG(DISTINCT oi.name_snapshot, ', ') AS item_summary
     FROM alerts a
     INNER JOIN orders o ON o.id = a.order_id
     INNER JOIN users u ON u.id = o.user_id
     LEFT JOIN order_items oi ON oi.order_id = o.id
     ${whereClause}
     GROUP BY a.id, a.campus_id, a.order_id, a.type, a.resolved, a.created_at, u.name, u.room_no, o.status
     ORDER BY a.resolved ASC, a.id DESC
     LIMIT 50`,
    params
  );

  return rows.map((a) => ({
    id: Number(a.id),
    campusId: Number(a.campus_id),
    orderId: Number(a.order_id),
    type: a.type,
    resolved: Boolean(a.resolved),
    studentName: a.student_name,
    room: a.room,
    orderStatus: a.order_status,
    itemSummary: a.item_summary || null,
    createdAt: a.created_at,
  }));
}

export async function resolveOpsAlert(alertId, scopedCampusId, req) {
  const [rows] = await pool.query(`SELECT * FROM alerts WHERE id = ? LIMIT 1`, [alertId]);
  if (rows.length === 0) {
    throw new OpsServiceError(404, 'ALERT_NOT_FOUND', 'Alert not found');
  }
  const alert = rows[0];
  if (scopedCampusId && Number(alert.campus_id) !== Number(scopedCampusId)) {
    throw new OpsServiceError(403, 'FORBIDDEN_CAMPUS_ALERT', 'Alert belongs to another campus');
  }
  await pool.query(`UPDATE alerts SET resolved = TRUE WHERE id = ?`, [alertId]);
  if (req) {
    await audit(req, 'ops.alert.resolve', 'alerts', String(alertId), alert, {
      ...alert,
      resolved: true,
    });
  }
  emitToRoom(`campus:${alert.campus_id}:ops`, 'ops:updated', { alertId: Number(alertId), resolved: true });
  emitToRoom(`campus:${alert.campus_id}:warden`, 'warden:updated', {
    alertId: Number(alertId),
    resolved: true,
  });
  return { ok: true, id: Number(alertId), resolved: true };
}

export async function getOpsWindowRunsDetailed(windowInstanceId, scopedCampusId) {
  const wi = await ensureWindowScoped(windowInstanceId, scopedCampusId);

  const [runRows] = await pool.query(
    `SELECT * FROM runs WHERE window_instance_id = ? ORDER BY run_no ASC`,
    [windowInstanceId]
  );

  const [legRows] = await pool.query(
    `SELECT cl.id AS leg_id, cl.run_id, cl.order_id, cl.restaurant_id, cl.status AS leg_status,
            cl.ready_by, cl.prep_start_at,
            r.name AS restaurant_name,
            o.status AS order_status, u.name AS student_name
     FROM combo_legs cl
     INNER JOIN restaurants r ON r.id = cl.restaurant_id
     INNER JOIN orders o ON o.id = cl.order_id
     INNER JOIN users u ON u.id = o.user_id
     WHERE cl.run_id IN (SELECT id FROM runs WHERE window_instance_id = ?)
     ORDER BY cl.id ASC`,
    [windowInstanceId]
  );

  const legsByRunId = new Map();
  for (const l of legRows) {
    const rid = Number(l.run_id);
    if (!legsByRunId.has(rid)) legsByRunId.set(rid, []);
    legsByRunId.get(rid).push({
      legId: Number(l.leg_id),
      orderId: Number(l.order_id),
      studentName: l.student_name,
      restaurantId: Number(l.restaurant_id),
      restaurantName: l.restaurant_name,
      status: l.leg_status,
      orderStatus: l.order_status,
      readyBy: l.ready_by,
      prepStartAt: l.prep_start_at,
    });
  }

  const runs = runRows.map((r) => {
    let routeJson = null;
    if (r.route_json) {
      routeJson = typeof r.route_json === 'string' ? JSON.parse(r.route_json) : r.route_json;
    }
    const parcels = legsByRunId.get(Number(r.id)) || [];
    const restaurantNames = Array.from(new Set(parcels.map((p) => p.restaurantName)));

    return {
      id: Number(r.id),
      windowInstanceId: Number(r.window_instance_id),
      runNo: Number(r.run_no),
      status: r.status,
      parcelCount: Number(r.parcel_count),
      restaurantCount: Number(r.restaurant_count),
      riderCost: Number(r.rider_cost),
      restaurantNames,
      stops: routeJson?.stops || [],
      estimatedGateEta: routeJson?.estimatedGateEta || null,
      totalDistanceKm: routeJson?.totalDistanceKm || 0,
      parcels,
    };
  });

  return {
    windowInstanceId: Number(wi.id),
    campusId: Number(wi.campus_id),
    status: wi.status,
    runs,
  };
}
