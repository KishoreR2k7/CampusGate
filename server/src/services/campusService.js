import { pool } from '../db/pool.js';
import { getMcp } from '../mcp/index.js';
import { getNow } from '../utils/demoClock.js';
import { clusterByDistance, haversine } from '../utils/geo.js';
import { getFill, getNextWindow } from './windowService.js';

export class CampusServiceError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export async function getCampusById(campusId) {
  const [rows] = await pool.query(
    `SELECT id, name, city, gate_name, gate_lat, gate_lng, timezone FROM campuses WHERE id = ? LIMIT 1`,
    [campusId]
  );
  if (rows.length === 0) {
    throw new CampusServiceError(404, 'CAMPUS_NOT_FOUND', `Campus ${campusId} not found`);
  }
  return rows[0];
}

export async function getCampusNextWindowSummary(campusId, now = getNow()) {
  await getCampusById(campusId);
  const window = await getNextWindow(campusId, now);
  if (!window) {
    return {
      window: null,
      countdown: { secondsToCutoff: 0, isCutoffPassed: true, status: 'closed' },
      fill: { ordersCount: 0, parcelsCount: 0, target: 150 },
      runsConfirmed: 0,
    };
  }

  const fillData = await getFill(window.id);
  return {
    window,
    countdown: {
      secondsToCutoff: window.secondsToCutoff,
      isCutoffPassed: window.isCutoffPassed,
      status: window.status,
    },
    fill: {
      ordersCount: fillData.ordersCount,
      parcelsCount: fillData.parcelsCount,
      target: fillData.target,
    },
    runsConfirmed: fillData.runsConfirmed,
  };
}

export async function getApprovedCampusRestaurants(campusId, { query = '', vegOnly = false } = {}) {
  const campus = await getCampusById(campusId);
  const nextWindow = await getNextWindow(campusId, getNow());
  const inWindow = Boolean(nextWindow && nextWindow.status === 'open' && !nextWindow.isCutoffPassed);

  const mcp = getMcp();
  const mcpResult = await mcp.searchRestaurants({
    lat: Number(campus.gate_lat),
    lng: Number(campus.gate_lng),
    query,
    vegOnly,
  });

  const [approvedRows] = await pool.query(
    `SELECT r.id, r.mcp_restaurant_id, r.name, r.cuisine, r.veg_only, r.lat, r.lng, r.avg_prep_min, r.rating, r.image_url
     FROM campus_restaurants cr
     INNER JOIN restaurants r ON r.id = cr.restaurant_id
     WHERE cr.campus_id = ? AND cr.approved = TRUE`,
    [campusId]
  );

  const approvedByMcpId = new Map(approvedRows.map((r) => [r.mcp_restaurant_id, r]));
  const approvedById = new Map(approvedRows.map((r) => [Number(r.id), r]));

  const filtered = [];
  for (const mcpRest of mcpResult.restaurants || []) {
    const dbRest =
      approvedByMcpId.get(mcpRest.mcp_restaurant_id) ||
      approvedById.get(Number(mcpRest.id));
    if (!dbRest) continue;

    const lat = Number(mcpRest.lat ?? dbRest.lat);
    const lng = Number(mcpRest.lng ?? dbRest.lng);
    const distanceKm = haversine(campus.gate_lat, campus.gate_lng, lat, lng);

    filtered.push({
      id: Number(dbRest.id),
      mcpRestaurantId: dbRest.mcp_restaurant_id,
      name: mcpRest.name || dbRest.name,
      cuisine: mcpRest.cuisine || dbRest.cuisine,
      vegOnly: Boolean(mcpRest.veg_only ?? dbRest.veg_only),
      lat,
      lng,
      avgPrepMin: Number(mcpRest.avg_prep_min ?? dbRest.avg_prep_min),
      rating: Number(mcpRest.rating ?? dbRest.rating),
      imageUrl: mcpRest.image_url || dbRest.image_url,
      distanceKm,
      inWindow,
    });
  }

  const clusters = clusterByDistance(filtered, 1.5);
  const clustered = clusters.flatMap((c) => c.restaurants);
  clustered.sort((a, b) => a.distanceKm - b.distanceKm);

  return {
    campusId: Number(campusId),
    gateName: campus.gate_name,
    inWindow,
    source: mcpResult.source,
    demoData: Boolean(mcpResult.demoData ?? mcpResult.source !== 'live'),
    restaurants: clustered,
  };
}

export async function getRestaurantMenuWithFallback(restaurantId, user) {
  const [restRows] = await pool.query(
    `SELECT r.*, cr.campus_id AS "approvedCampusId", cr.approved
     FROM restaurants r
     LEFT JOIN campus_restaurants cr ON cr.restaurant_id = r.id AND cr.approved = TRUE
     WHERE r.id = ?
     LIMIT 1`,
    [restaurantId]
  );

  if (restRows.length === 0) {
    throw new CampusServiceError(404, 'RESTAURANT_NOT_FOUND', `Restaurant ${restaurantId} not found`);
  }
  const rest = restRows[0];

  if (user.role === 'student' && user.campusId) {
    const [check] = await pool.query(
      `SELECT approved FROM campus_restaurants WHERE campus_id = ? AND restaurant_id = ? AND approved = TRUE LIMIT 1`,
      [user.campusId, restaurantId]
    );
    if (check.length === 0) {
      throw new CampusServiceError(403, 'RESTAURANT_NOT_APPROVED', 'Restaurant is not approved for your campus');
    }
  }

  const mcp = getMcp();
  try {
    const mcpMenu = await mcp.getMenu({
      id: restaurantId,
      mcpRestaurantId: rest.mcp_restaurant_id,
    });
    if (mcpMenu && Array.isArray(mcpMenu.items) && mcpMenu.items.length > 0) {
      const source = mcpMenu.source || 'mock';
      return {
        restaurantId: Number(restaurantId),
        restaurantName: rest.name,
        source,
        demoData: Boolean(mcpMenu.demoData ?? source !== 'live'),
        items: mcpMenu.items,
      };
    }
  } catch (err) {
    if (err.code === 'MCP_NOT_CONFIGURED') {
      throw err;
    }
    console.warn(`[menu] MCP failed for restaurant ${restaurantId}, falling back to DB:`, err.message);
  }

  const [dbItems] = await pool.query(
    `SELECT id, restaurant_id, mcp_item_id, name, price, is_veg, category, available
     FROM menu_items WHERE restaurant_id = ? AND available = TRUE ORDER BY id ASC`,
    [restaurantId]
  );

  return {
    restaurantId: Number(restaurantId),
    restaurantName: rest.name,
    source: 'db_fallback',
    demoData: true,
    items: dbItems.map((m) => ({
      id: Number(m.id),
      restaurant_id: Number(m.restaurant_id),
      mcp_item_id: m.mcp_item_id,
      name: m.name,
      price: Number(m.price),
      is_veg: Boolean(m.is_veg),
      category: m.category,
      available: Boolean(m.available),
    })),
  };
}

export async function getComboPartners(restaurantId, campusId) {
  const [targetRows] = await pool.query(
    `SELECT id, name, lat, lng FROM restaurants WHERE id = ? LIMIT 1`,
    [restaurantId]
  );
  if (targetRows.length === 0) {
    throw new CampusServiceError(404, 'RESTAURANT_NOT_FOUND', `Restaurant ${restaurantId} not found`);
  }
  const target = targetRows[0];

  let effectiveCampusId = campusId;
  if (!effectiveCampusId) {
    const [cr] = await pool.query(
      `SELECT campus_id FROM campus_restaurants WHERE restaurant_id = ? AND approved = TRUE LIMIT 1`,
      [restaurantId]
    );
    effectiveCampusId = cr[0]?.campus_id;
  }

  if (!effectiveCampusId) {
    return { restaurantId: Number(restaurantId), maxKm: 1.5, partners: [] };
  }

  const [others] = await pool.query(
    `SELECT r.id, r.mcp_restaurant_id, r.name, r.cuisine, r.veg_only, r.lat, r.lng, r.avg_prep_min, r.rating, r.image_url
     FROM campus_restaurants cr
     INNER JOIN restaurants r ON r.id = cr.restaurant_id
     WHERE cr.campus_id = ? AND cr.approved = TRUE AND r.id != ?`,
    [effectiveCampusId, restaurantId]
  );

  const partners = others
    .map((r) => ({
      id: Number(r.id),
      mcpRestaurantId: r.mcp_restaurant_id,
      name: r.name,
      cuisine: r.cuisine,
      vegOnly: Boolean(r.veg_only),
      lat: Number(r.lat),
      lng: Number(r.lng),
      avgPrepMin: Number(r.avg_prep_min),
      rating: Number(r.rating),
      imageUrl: r.image_url,
      distanceKm: haversine(target.lat, target.lng, r.lat, r.lng),
    }))
    .filter((r) => r.distanceKm <= 1.5)
    .sort((a, b) => a.distanceKm - b.distanceKm);

  return {
    restaurantId: Number(restaurantId),
    restaurantName: target.name,
    campusId: Number(effectiveCampusId),
    maxKm: 1.5,
    partners,
  };
}
