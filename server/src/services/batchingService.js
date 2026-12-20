import { pool } from '../db/pool.js';
import { emitToRoom } from '../realtime/socket.js';
import { clusterByDistance, haversine } from '../utils/geo.js';
import { computeSlotTimestamps } from './windowService.js';

export const DEFAULT_BATCHING_CONFIG = {
  minParcelsPerRun: 4,
  maxParcelsPerRun: 8,
  maxRestaurantsPerRun: 3,
  maxDistanceKm: 1.5,
  riderCostPerRun: 100,
  speedKmh: 20,
  stopMinutes: 3,
};

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

/**
 * Pure step (d) & (e): Compute nearest-next TSP route from first restaurant -> gate,
 * stop ETAs (20 km/h + 3 min/stop), and per-leg ready_by / prep_start_at timestamps.
 */
export function buildRunRouteAndPrep({
  runLegs,
  restaurantById,
  gate,
  routeStartAt = new Date(),
  speedKmh = 20,
  stopMinutes = 3,
}) {
  const uniqueRestIds = [];
  for (const leg of runLegs) {
    const rId = Number(leg.restaurantId);
    if (!uniqueRestIds.includes(rId)) uniqueRestIds.push(rId);
  }

  // Nearest-next TSP starting from the first restaurant in the run
  const orderedIds = [];
  const remaining = new Set(uniqueRestIds);
  if (uniqueRestIds.length > 0) {
    let currId = uniqueRestIds[0];
    orderedIds.push(currId);
    remaining.delete(currId);

    while (remaining.size > 0) {
      const curr = restaurantById.get(currId);
      let nearestId = null;
      let nearestDist = Infinity;
      for (const candId of remaining) {
        const cand = restaurantById.get(candId);
        const d = haversine(curr.lat, curr.lng, cand.lat, cand.lng);
        if (d < nearestDist) {
          nearestDist = d;
          nearestId = candId;
        }
      }
      orderedIds.push(nearestId);
      remaining.delete(nearestId);
      currId = nearestId;
    }
  }

  const parcelsByRest = new Map();
  for (const leg of runLegs) {
    const rId = Number(leg.restaurantId);
    parcelsByRest.set(rId, (parcelsByRest.get(rId) || 0) + 1);
  }

  const stops = [];
  const timingByRestId = new Map();
  let cursorMs = new Date(routeStartAt).getTime();
  let prevLat = null;
  let prevLng = null;
  let totalDistanceKm = 0;

  for (let i = 0; i < orderedIds.length; i++) {
    const rId = orderedIds[i];
    const rest = restaurantById.get(rId);
    const distKm = i === 0 ? 0 : haversine(prevLat, prevLng, rest.lat, rest.lng);
    const travelMin = distKm > 0 ? round2((distKm / speedKmh) * 60) : 0;
    cursorMs += Math.round(travelMin * 60_000);

    const readyBy = new Date(cursorMs);
    const avgPrepMin = Number(rest.avgPrepMin ?? 18);
    const prepStartAt = new Date(readyBy.getTime() - avgPrepMin * 60_000);
    const departMs = cursorMs + stopMinutes * 60_000;

    totalDistanceKm = round2(totalDistanceKm + distKm);
    stops.push({
      seq: i + 1,
      type: 'restaurant',
      restaurantId: rId,
      name: rest.name,
      lat: Number(rest.lat),
      lng: Number(rest.lng),
      distanceFromPrevKm: distKm,
      travelMin,
      eta: readyBy.toISOString(),
      pickupEta: readyBy.toISOString(),
      parcelCount: parcelsByRest.get(rId) || 1,
    });

    timingByRestId.set(rId, { readyBy, prepStartAt });
    prevLat = rest.lat;
    prevLng = rest.lng;
    cursorMs = departMs;
  }

  // Final leg to hostel main gate
  let gateEta = new Date(cursorMs);
  if (gate && prevLat !== null && prevLng !== null) {
    const gateDistKm = haversine(prevLat, prevLng, gate.lat, gate.lng);
    const gateTravelMin = gateDistKm > 0 ? round2((gateDistKm / speedKmh) * 60) : 0;
    cursorMs += Math.round(gateTravelMin * 60_000);
    gateEta = new Date(cursorMs);
    totalDistanceKm = round2(totalDistanceKm + gateDistKm);

    stops.push({
      seq: stops.length + 1,
      type: 'gate',
      name: gate.name || 'Campus Gate Desk',
      lat: Number(gate.lat),
      lng: Number(gate.lng),
      distanceFromPrevKm: gateDistKm,
      travelMin: gateTravelMin,
      eta: gateEta.toISOString(),
    });
  }

  const legTimings = runLegs.map((leg) => {
    const t = timingByRestId.get(Number(leg.restaurantId));
    return {
      legId: leg.id,
      orderId: leg.orderId,
      restaurantId: Number(leg.restaurantId),
      readyBy: t?.readyBy || new Date(routeStartAt),
      prepStartAt: t?.prepStartAt || new Date(routeStartAt),
    };
  });

  return {
    routeJson: {
      stops,
      totalDistanceKm,
      estimatedGateEta: gateEta.toISOString(),
    },
    legTimings,
    gateEta,
  };
}

/**
 * Pure steps (b)-(g): Clusters restaurants within 1.5 km, packs runs greedily
 * (max 8 parcels, max 3 distinct restaurants, keeping legs of the same order together when possible),
 * merges underfilled (< minParcels) runs inside the same cluster when possible else marks 'fallback',
 * and generates route_json & per-leg prep timings.
 */
export function planBatchRuns({
  legs = [],
  restaurants = [],
  gate = { name: 'Main Gate', lat: 11.497, lng: 77.277 },
  routeStartAt = new Date(),
  config = {},
}) {
  const cfg = { ...DEFAULT_BATCHING_CONFIG, ...config };
  const restaurantById = new Map(
    restaurants.map((r) => [
      Number(r.id),
      {
        id: Number(r.id),
        name: r.name,
        lat: Number(r.lat),
        lng: Number(r.lng),
        avgPrepMin: Number(r.avgPrepMin ?? r.avg_prep_min ?? 18),
      },
    ])
  );

  if (legs.length === 0) {
    return {
      runs: [],
      fallbackOrderIds: [],
      confirmedOrderIds: [],
    };
  }

  // Step b: cluster active restaurants <= 1.5 km
  const activeRestIds = Array.from(new Set(legs.map((l) => Number(l.restaurantId))));
  const activeRestaurants = activeRestIds.map((id) => restaurantById.get(id)).filter(Boolean);
  const clusters = clusterByDistance(activeRestaurants, cfg.maxDistanceKm);

  const clusterByRestId = new Map();
  for (const cl of clusters) {
    for (const r of cl.restaurants) {
      clusterByRestId.set(Number(r.id), cl.clusterId);
    }
  }

  // Group legs by cluster + orderId so combo legs in the same cluster stay together when possible
  const groupsByCluster = new Map();
  for (const leg of legs) {
    const rId = Number(leg.restaurantId);
    const clusterId = clusterByRestId.get(rId) || 'cluster-default';
    if (!groupsByCluster.has(clusterId)) groupsByCluster.set(clusterId, new Map());
    const byOrder = groupsByCluster.get(clusterId);
    const oId = Number(leg.orderId);
    if (!byOrder.has(oId)) {
      byOrder.set(oId, { orderId: oId, legs: [], restIds: new Set() });
    }
    const g = byOrder.get(oId);
    g.legs.push({ id: leg.id, orderId: oId, restaurantId: rId });
    g.restIds.add(rId);
  }

  function canAddGroupToRun(run, group) {
    if (run.legs.length + group.legs.length > cfg.maxParcelsPerRun) return false;
    const unionRests = new Set(run.restIds);
    for (const rId of group.restIds) unionRests.add(rId);
    return unionRests.size <= cfg.maxRestaurantsPerRun;
  }

  function appendGroupToRun(run, group) {
    for (const l of group.legs) {
      run.legs.push(l);
      run.restIds.add(Number(l.restaurantId));
    }
  }

  function canMergeRuns(target, source) {
    if (target.legs.length + source.legs.length > cfg.maxParcelsPerRun) return false;
    const unionRests = new Set([...target.restIds, ...source.restIds]);
    return unionRests.size <= cfg.maxRestaurantsPerRun;
  }

  const allPlannedRuns = [];

  for (const [clusterId, orderGroupMap] of groupsByCluster.entries()) {
    // Larger multi-leg combo orders placed first, then ascending orderId
    const groups = Array.from(orderGroupMap.values()).sort(
      (a, b) => b.legs.length - a.legs.length || a.orderId - b.orderId
    );

    // Step c: greedy pack within cluster
    const clusterRuns = [];

    for (const group of groups) {
      // Prefer a run that already visits all or most of this order's restaurants, else first fit
      let bestRun = null;
      let bestOverlap = -1;

      for (const run of clusterRuns) {
        if (!canAddGroupToRun(run, group)) continue;
        let overlap = 0;
        for (const rId of group.restIds) {
          if (run.restIds.has(rId)) overlap += 1;
        }
        if (overlap > bestOverlap) {
          bestOverlap = overlap;
          bestRun = run;
        }
      }

      if (bestRun) {
        appendGroupToRun(bestRun, group);
      } else if (group.legs.length <= cfg.maxParcelsPerRun && group.restIds.size <= cfg.maxRestaurantsPerRun) {
        const newRun = { clusterId, legs: [], restIds: new Set() };
        appendGroupToRun(newRun, group);
        clusterRuns.push(newRun);
      } else {
        // Rare oversized group fallback: place leg by leg
        for (const singleLeg of group.legs) {
          const singleGroup = { orderId: group.orderId, legs: [singleLeg], restIds: new Set([singleLeg.restaurantId]) };
          const fit = clusterRuns.find((r) => canAddGroupToRun(r, singleGroup));
          if (fit) {
            appendGroupToRun(fit, singleGroup);
          } else {
            const newRun = { clusterId, legs: [], restIds: new Set() };
            appendGroupToRun(newRun, singleGroup);
            clusterRuns.push(newRun);
          }
        }
      }
    }

    // Step f (part 1): merge any run with < minParcelsPerRun into another compatible run in same cluster
    let mergedSomething = true;
    while (mergedSomething) {
      mergedSomething = false;
      for (let i = clusterRuns.length - 1; i >= 0; i--) {
        const under = clusterRuns[i];
        if (under.legs.length >= cfg.minParcelsPerRun) continue;

        // First prefer another underfilled run (to form a confirmed run >= minParcels)
        // Otherwise merge into a confirmed run that still has room
        const underTargetIdx = clusterRuns.findIndex(
          (cand, idx) =>
            idx !== i &&
            cand.legs.length < cfg.minParcelsPerRun &&
            canMergeRuns(cand, under)
        );
        const anyTargetIdx =
          underTargetIdx >= 0
            ? underTargetIdx
            : clusterRuns.findIndex((cand, idx) => idx !== i && canMergeRuns(cand, under));

        if (anyTargetIdx >= 0) {
          const target = clusterRuns[anyTargetIdx];
          for (const l of under.legs) {
            target.legs.push(l);
            target.restIds.add(Number(l.restaurantId));
          }
          clusterRuns.splice(i, 1);
          mergedSomething = true;
          break;
        }
      }
    }

    for (const run of clusterRuns) {
      allPlannedRuns.push(run);
    }
  }

  // Assign run_no sequentially to confirmed runs (1..M) first, then fallback runs (M+1..)
  const fallbackOrderSet = new Set();
  const confirmedOrderCandidateSet = new Set();

  const preliminary = allPlannedRuns.map((run) => {
    const isConfirmed = run.legs.length >= cfg.minParcelsPerRun;
    const status = isConfirmed ? 'confirmed' : 'fallback';

    for (const l of run.legs) {
      if (isConfirmed) confirmedOrderCandidateSet.add(Number(l.orderId));
      else fallbackOrderSet.add(Number(l.orderId));
    }

    const { routeJson, legTimings, gateEta } = buildRunRouteAndPrep({
      runLegs: run.legs,
      restaurantById,
      gate,
      routeStartAt,
      speedKmh: cfg.speedKmh,
      stopMinutes: cfg.stopMinutes,
    });

    return {
      clusterId: run.clusterId,
      status,
      parcelCount: run.legs.length,
      restaurantCount: run.restIds.size,
      riderCost: isConfirmed ? cfg.riderCostPerRun : 0,
      routeJson: { ...routeJson, clusterId: run.clusterId },
      legTimings,
      gateEta,
    };
  });

  preliminary.sort((a, b) => {
    if (a.status === b.status) return 0;
    return a.status === 'confirmed' ? -1 : 1;
  });

  let runNo = 1;
  const finalizedRuns = preliminary.map((run) => ({
    runNo: runNo++,
    ...run,
  }));

  // Ensure an order stays in fallback if ANY of its legs could not be placed in a confirmed run
  const confirmedOrderIds = Array.from(confirmedOrderCandidateSet).filter((id) => !fallbackOrderSet.has(id));
  const fallbackOrderIds = Array.from(fallbackOrderSet);

  return {
    runs: finalizedRuns,
    confirmedOrderIds,
    fallbackOrderIds,
  };
}

/**
 * Loads paid/batchable orders & legs for windowInstanceId, builds runs transactionally,
 * persists runs + combo_legs timings + order statuses, marks window_instance 'dispatched',
 * and emits real-time Socket.IO notifications.
 */
export async function buildRuns(windowInstanceId) {
  const [wiRows] = await pool.query(
    `SELECT wi.id, wi.window_id, wi.date, wi.status,
            w.campus_id, w.label, w.start_time, w.end_time, w.cutoff_minutes,
            c.gate_name, c.gate_lat, c.gate_lng
     FROM window_instances wi
     INNER JOIN windows w ON w.id = wi.window_id
     INNER JOIN campuses c ON c.id = w.campus_id
     WHERE wi.id = ?
     LIMIT 1`,
    [windowInstanceId]
  );

  if (wiRows.length === 0) {
    const err = new Error(`Window instance ${windowInstanceId} not found`);
    err.statusCode = 404;
    err.code = 'WINDOW_INSTANCE_NOT_FOUND';
    throw err;
  }
  const wi = wiRows[0];
  const campusId = Number(wi.campus_id);

  // Economics config for campus
  const [econRows] = await pool.query(
    `SELECT * FROM economics_config WHERE campus_id = ? OR campus_id IS NULL ORDER BY campus_id DESC LIMIT 1`,
    [campusId]
  );
  const econ = econRows[0] || {};
  const config = {
    minParcelsPerRun: Number(econ.min_parcels_per_run || 4),
    maxParcelsPerRun: Number(econ.max_parcels_per_run || 8),
    maxRestaurantsPerRun: 3,
    maxDistanceKm: 1.5,
    riderCostPerRun: Number(econ.rider_cost_per_run || 100),
    speedKmh: 20,
    stopMinutes: 3,
  };

  const { cutoffAt } = computeSlotTimestamps(wi.date, wi.start_time, wi.end_time, wi.cutoff_minutes);
  const routeStartAt = new Date(Math.max(Date.now(), cutoffAt.getTime() + 5 * 60_000));

  const conn = await pool.getConnection();
  let planResult;
  let insertedRuns = [];
  let affectedOrders = [];

  try {
    await conn.beginTransaction();

    // Check if any runs are already in flight (picked_up / at_gate / completed)
    const [inFlightRows] = await conn.query(
      `SELECT COUNT(*) AS cnt FROM runs WHERE window_instance_id = ? AND status IN ('picked_up','at_gate','completed')`,
      [windowInstanceId]
    );
    const hasInFlight = Number(inFlightRows[0].cnt) > 0;

    if (!hasInFlight) {
      // Safe idempotent rebuild: detach legs from unstarted runs and clear those draft runs
      await conn.query(
        `UPDATE combo_legs cl
         INNER JOIN orders o ON o.id = cl.order_id
         SET cl.run_id = NULL, cl.ready_by = NULL, cl.prep_start_at = NULL, cl.status = 'pending'
         WHERE o.window_instance_id = ? AND o.status IN ('paid','batched')`,
        [windowInstanceId]
      );
      await conn.query(
        `DELETE FROM runs WHERE window_instance_id = ? AND status IN ('forming','confirmed','merged','fallback')`,
        [windowInstanceId]
      );
    }

    const eligibleStatuses = hasInFlight ? ['paid'] : ['paid', 'batched'];
    const [legRows] = await conn.query(
      `SELECT cl.id, cl.order_id, cl.restaurant_id, o.user_id
       FROM combo_legs cl
       INNER JOIN orders o ON o.id = cl.order_id
       WHERE o.window_instance_id = ?
         AND o.status IN (?)
         AND cl.run_id IS NULL
         AND cl.status != 'cancelled'
       ORDER BY o.id ASC, cl.id ASC`,
      [windowInstanceId, eligibleStatuses]
    );

    if (legRows.length === 0) {
      await conn.query(
        `UPDATE window_instances SET status = 'dispatched' WHERE id = ? AND status IN ('open','cutoff')`,
        [windowInstanceId]
      );
      const [existingRuns] = await conn.query(
        `SELECT * FROM runs WHERE window_instance_id = ? ORDER BY run_no ASC`,
        [windowInstanceId]
      );
      await conn.commit();
      return {
        windowInstanceId: Number(windowInstanceId),
        campusId,
        runsCreated: 0,
        confirmedRuns: existingRuns.filter((r) => r.status !== 'fallback').length,
        fallbackRuns: existingRuns.filter((r) => r.status === 'fallback').length,
        confirmedOrders: 0,
        fallbackOrders: 0,
        runs: existingRuns,
      };
    }

    const [restRows] = await conn.query(
      `SELECT id, name, lat, lng, avg_prep_min FROM restaurants`
    );

    // Determine starting run_no if appending to existing runs
    const [maxRunRow] = await conn.query(
      `SELECT COALESCE(MAX(run_no), 0) AS maxRunNo FROM runs WHERE window_instance_id = ?`,
      [windowInstanceId]
    );
    const runNoOffset = Number(maxRunRow[0].maxRunNo || 0);

    planResult = planBatchRuns({
      legs: legRows.map((l) => ({
        id: Number(l.id),
        orderId: Number(l.order_id),
        restaurantId: Number(l.restaurant_id),
      })),
      restaurants: restRows,
      gate: {
        name: wi.gate_name,
        lat: Number(wi.gate_lat),
        lng: Number(wi.gate_lng),
      },
      routeStartAt,
      config,
    });

    const userByOrderId = new Map();
    for (const l of legRows) {
      userByOrderId.set(Number(l.order_id), Number(l.user_id));
    }

    for (const run of planResult.runs) {
      const assignedRunNo = run.runNo + runNoOffset;
      const [insRun] = await conn.query(
        `INSERT INTO runs (window_instance_id, run_no, status, parcel_count, restaurant_count, rider_cost, route_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          windowInstanceId,
          assignedRunNo,
          run.status,
          run.parcelCount,
          run.restaurantCount,
          run.riderCost,
          JSON.stringify(run.routeJson),
        ]
      );
      const runId = insRun.insertId;

      for (const lt of run.legTimings) {
        await conn.query(
          `UPDATE combo_legs
           SET run_id = ?, ready_by = ?, prep_start_at = ?, status = ?
           WHERE id = ?`,
          [
            runId,
            lt.readyBy,
            lt.prepStartAt,
            run.status === 'confirmed' ? 'confirmed' : 'pending',
            lt.legId,
          ]
        );
      }

      insertedRuns.push({
        id: Number(runId),
        windowInstanceId: Number(windowInstanceId),
        runNo: assignedRunNo,
        status: run.status,
        parcelCount: run.parcelCount,
        restaurantCount: run.restaurantCount,
        riderCost: run.riderCost,
        routeJson: run.routeJson,
      });
    }

    if (planResult.confirmedOrderIds.length > 0) {
      await conn.query(
        `UPDATE orders SET status = 'batched' WHERE id IN (?)`,
        [planResult.confirmedOrderIds]
      );
    }

    if (planResult.fallbackOrderIds.length > 0) {
      await conn.query(
        `UPDATE orders SET status = 'fallback' WHERE id IN (?)`,
        [planResult.fallbackOrderIds]
      );
      for (const fOrderId of planResult.fallbackOrderIds) {
        await conn.query(
          `INSERT INTO alerts (campus_id, order_id, type, resolved) VALUES (?, ?, 'underfilled', FALSE)`,
          [campusId, fOrderId]
        );
      }
    }

    await conn.query(
      `UPDATE window_instances SET status = 'dispatched' WHERE id = ? AND status IN ('open','cutoff')`,
      [windowInstanceId]
    );

    await conn.commit();

    for (const oId of planResult.confirmedOrderIds) {
      affectedOrders.push({ orderId: oId, userId: userByOrderId.get(oId), status: 'batched' });
    }
    for (const oId of planResult.fallbackOrderIds) {
      affectedOrders.push({ orderId: oId, userId: userByOrderId.get(oId), status: 'fallback' });
    }
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  for (const item of affectedOrders) {
    if (item.userId) {
      emitToRoom(`user:${item.userId}`, 'order:updated', {
        orderId: item.orderId,
        status: item.status,
        windowInstanceId: Number(windowInstanceId),
      });
    }
  }
  emitToRoom(`campus:${campusId}:ops`, 'runs:built', {
    windowInstanceId: Number(windowInstanceId),
    runsCount: insertedRuns.length,
  });

  return {
    windowInstanceId: Number(windowInstanceId),
    campusId,
    runsCreated: insertedRuns.length,
    confirmedRuns: insertedRuns.filter((r) => r.status === 'confirmed').length,
    fallbackRuns: insertedRuns.filter((r) => r.status === 'fallback').length,
    confirmedOrders: planResult.confirmedOrderIds.length,
    fallbackOrders: planResult.fallbackOrderIds.length,
    runs: insertedRuns,
  };
}
