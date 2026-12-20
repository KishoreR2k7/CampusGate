import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertToolSafeToInvoke, filterSafeTools } from './safety.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function resolveMocksDir() {
  const candidates = [
    path.resolve(process.cwd(), 'mocks', 'mcp'),
    path.resolve(process.cwd(), '..', 'mocks', 'mcp'),
    path.resolve(__dirname, '../../../mocks/mcp'),
  ];
  for (const dir of candidates) {
    if (existsSync(dir)) return dir;
  }
  return candidates[2];
}

export async function loadToolsCatalog(catalogPath = null) {
  const target = catalogPath || path.join(resolveMocksDir(), 'tools.json');
  if (!existsSync(target)) {
    return { tools: [], methodMap: {} };
  }
  try {
    const raw = await fs.readFile(target, 'utf-8');
    const parsed = JSON.parse(raw);
    return {
      tools: Array.isArray(parsed?.tools) ? parsed.tools : [],
      methodMap: parsed?.methodMap && typeof parsed.methodMap === 'object' ? parsed.methodMap : {},
    };
  } catch {
    return { tools: [], methodMap: {} };
  }
}

function stableNumericId(rawId, fallbackIndex = 1) {
  if (typeof rawId === 'number' && Number.isFinite(rawId) && rawId > 0) {
    return Math.trunc(rawId);
  }
  const asNum = Number(rawId);
  if (Number.isInteger(asNum) && asNum > 0) return asNum;

  const str = String(rawId || '');
  if (!str) return fallbackIndex;
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) % 900000;
  }
  return 10000 + Math.abs(hash);
}

function parseBool(v, fallback = false) {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    if (['true', '1', 'yes', 'veg'].includes(s)) return true;
    if (['false', '0', 'no', 'non-veg', 'non_veg'].includes(s)) return false;
  }
  return fallback;
}

function parsePriceInr(raw) {
  if (raw === null || raw === undefined) return 0;
  if (typeof raw === 'object') {
    if (raw.priceInr !== undefined) return Number(raw.priceInr) || 0;
    if (raw.price_inr !== undefined) return Number(raw.price_inr) || 0;
    if (raw.price !== undefined) return parsePriceInr(raw.price);
    if (raw.defaultPrice !== undefined) return Math.round((Number(raw.defaultPrice) / 100) * 100) / 100;
    if (raw.finalPrice !== undefined) return Math.round((Number(raw.finalPrice) / 100) * 100) / 100;
    return 0;
  }
  const n = Number(raw);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function scoreToolForCapability(capability, tool) {
  const name = String(tool?.name || '').toLowerCase();
  const desc = String(tool?.description || '').toLowerCase();
  const text = `${name} ${desc}`;
  const props = Object.keys(tool?.inputSchema?.properties || {}).map((k) => k.toLowerCase());

  if (capability === 'searchRestaurants') {
    let score = 0;
    if (/restaurant|kitchen|outlet|vendor|food_search|discover/.test(text)) score += 4;
    if (/search|find|list|nearby|browse|fetch/.test(text)) score += 3;
    if (/menu|coupon|offer|cart|track/.test(name)) score -= 5;
    if (props.some((p) => ['lat', 'latitude', 'query', 'search', 'location'].includes(p))) score += 2;
    return score;
  }

  if (capability === 'getMenu') {
    let score = 0;
    if (/menu|dish|dishes|catalog|catalogue/.test(text)) score += 5;
    if (/restaurant_id|restaurantid|res_id|outlet_id/.test(props.join(','))) score += 3;
    if (/cart|coupon|offer|track/.test(name)) score -= 4;
    return score;
  }

  if (capability === 'buildCart') {
    let score = 0;
    if (/cart|basket|bag/.test(text)) score += 4;
    if (/add|create|build|update|manage|prepare|preview|get|view/.test(text)) score += 3;
    if (props.some((p) => ['items', 'cart_items', 'menu_items', 'dishes'].includes(p))) score += 3;
    return score;
  }

  if (capability === 'getCoupons') {
    let score = 0;
    if (/coupon|offer|promo|discount|voucher/.test(text)) score += 6;
    if (/search|menu|track/.test(name)) score -= 4;
    return score;
  }

  if (capability === 'trackOrder') {
    let score = 0;
    if (/track|status|eta|delivery_status|order_status/.test(text)) score += 5;
    if (/order/.test(text)) score += 2;
    if (/coupon|offer|menu|cart/.test(name)) score -= 4;
    if (props.some((p) => ['order_id', 'orderid', 'id'].includes(p))) score += 2;
    return score;
  }

  return 0;
}

/**
 * Resolves a Campus Gate capability to a real discovered MCP tool from tools/list
 * or /mocks/mcp/tools.json. Never guesses unverified names.
 */
export function resolveToolForCapability(capability, toolsCatalog = { tools: [], methodMap: {} }) {
  const rawTools = Array.isArray(toolsCatalog)
    ? toolsCatalog
    : Array.isArray(toolsCatalog?.tools)
      ? toolsCatalog.tools
      : [];
  const methodMap = !Array.isArray(toolsCatalog) ? toolsCatalog?.methodMap || {} : {};
  const explicitName = methodMap?.[capability];
  if (explicitName) {
    assertToolSafeToInvoke(explicitName);
  }

  const safeTools = filterSafeTools(rawTools);
  if (safeTools.length === 0) return null;

  if (explicitName) {
    const exact = safeTools.find((t) => t.name === explicitName);
    if (exact) return exact;
  }

  let best = null;
  let bestScore = 2; // require positive heuristic threshold
  for (const tool of safeTools) {
    const score = scoreToolForCapability(capability, tool);
    if (score > bestScore) {
      bestScore = score;
      best = tool;
    }
  }

  if (!best) return null;
  assertToolSafeToInvoke(best.name);
  return best;
}

/**
 * Maps internal parameters onto the discovered JSON Schema properties of the live MCP tool.
 */
export function buildArgsForSchema(capability, tool, params = {}) {
  const properties = tool?.inputSchema?.properties || {};
  const propKeys = Object.keys(properties);
  const args = {};

  const assignIfAccepted = (candidates, value) => {
    if (value === undefined || value === null || value === '') return;
    if (propKeys.length === 0) {
      args[candidates[0]] = value;
      return;
    }
    for (const candidate of candidates) {
      const exactKey = propKeys.find((k) => k === candidate);
      if (exactKey) {
        args[exactKey] = value;
        return;
      }
      const caseKey = propKeys.find((k) => k.toLowerCase() === candidate.toLowerCase());
      if (caseKey) {
        args[caseKey] = value;
        return;
      }
    }
  };

  if (capability === 'searchRestaurants') {
    assignIfAccepted(['lat', 'latitude'], params.lat);
    assignIfAccepted(['lng', 'lon', 'longitude'], params.lng);
    assignIfAccepted(['query', 'search', 'keyword', 'q', 'searchText'], params.query);
    if (params.vegOnly !== undefined) {
      assignIfAccepted(['vegOnly', 'veg_only', 'isVeg', 'is_veg'], Boolean(params.vegOnly));
    }
    return args;
  }

  if (capability === 'getMenu') {
    const restKey = params.mcpRestaurantId || params.restaurantId;
    assignIfAccepted(['restaurant_id', 'restaurantId', 'res_id', 'outlet_id', 'id'], String(restKey));
    return args;
  }

  if (capability === 'buildCart') {
    const normalizedItems = (params.items || []).map((it) => ({
      itemId: it.mcp_item_id || it.mcpItemId || String(it.itemId || it.id || ''),
      restaurantId: String(it.mcp_restaurant_id || it.restaurantId || ''),
      quantity: Number(it.qty || it.quantity || 1),
    }));
    assignIfAccepted(['items', 'cart_items', 'menu_items', 'dishes'], normalizedItems);
    const firstRestaurant = params.items?.[0]?.mcp_restaurant_id || params.items?.[0]?.restaurantId;
    if (firstRestaurant) {
      assignIfAccepted(['restaurant_id', 'restaurantId', 'res_id'], String(firstRestaurant));
    }
    return args;
  }

  if (capability === 'getCoupons') {
    assignIfAccepted(['subtotal', 'cart_value', 'order_value', 'amount'], params?.cart?.subtotal);
    assignIfAccepted(['restaurant_id', 'restaurantId'], params?.cart?.restaurantId);
    return args;
  }

  if (capability === 'trackOrder') {
    assignIfAccepted(['order_id', 'orderId', 'id'], String(params.orderId || ''));
    return args;
  }

  return params;
}

export function extractMcpPayload(toolResult) {
  if (!toolResult) {
    throw new Error('Empty response from MCP tool');
  }
  if (toolResult.isError) {
    const errText = (toolResult.content || [])
      .map((c) => c?.text || '')
      .filter(Boolean)
      .join('; ');
    throw new Error(errText || 'MCP tool returned isError=true');
  }

  if (toolResult.structuredContent && typeof toolResult.structuredContent === 'object') {
    return toolResult.structuredContent;
  }

  const textParts = (toolResult.content || [])
    .filter((c) => c && (c.type === 'text' || typeof c.text === 'string'))
    .map((c) => c.text.trim())
    .filter(Boolean);

  if (textParts.length === 0) {
    return {};
  }

  for (const part of textParts) {
    const unfenced = part
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    try {
      return JSON.parse(unfenced);
    } catch {
      // try next part or combined
    }
  }

  const combined = textParts.join('\n');
  try {
    return JSON.parse(combined);
  } catch {
    return { rawText: combined };
  }
}

export function normalizeRestaurantRecord(raw, idx = 0) {
  const info = raw?.info || raw?.card?.card?.info || raw || {};
  const mcpId = String(
    info.mcp_restaurant_id ||
      info.mcpRestaurantId ||
      info.restaurantId ||
      info.id ||
      `swiggy-ext-${idx + 1}`
  );
  const id = stableNumericId(info.id ?? mcpId, idx + 1);

  let lat = Number(info.lat ?? info.latitude ?? info.location?.lat);
  let lng = Number(info.lng ?? info.lon ?? info.longitude ?? info.location?.lng);
  if ((!Number.isFinite(lat) || !Number.isFinite(lng)) && typeof info.latLong === 'string') {
    const [la, lo] = info.latLong.split(',').map(Number);
    if (Number.isFinite(la) && Number.isFinite(lo)) {
      lat = la;
      lng = lo;
    }
  }

  const cuisines = Array.isArray(info.cuisines)
    ? info.cuisines.join(', ')
    : String(info.cuisine || info.category || 'South Indian');

  const name = String(info.name || info.title || `Kitchen ${id}`);

  return {
    id,
    mcp_restaurant_id: mcpId,
    name,
    cuisine: cuisines,
    veg_only: parseBool(info.veg_only ?? info.vegOnly ?? info.veg, false),
    lat: Number.isFinite(lat) ? lat : 11.4985,
    lng: Number.isFinite(lng) ? lng : 77.2788,
    avg_prep_min: Number(
      info.avg_prep_min ?? info.avgPrepMin ?? info.sla?.deliveryTime ?? info.prepTimeMin ?? 20
    ),
    rating: Number(info.rating ?? info.avgRating ?? info.avg_rating ?? 4.2),
    image_url:
      info.image_url ||
      info.imageUrl ||
      `https://placehold.co/320x200/FFF3EA/E8650A?text=${encodeURIComponent(name.slice(0, 16))}`,
    availabilityStatus: String(
      info.availabilityStatus || (info.isOpen === false ? 'CLOSED' : 'OPEN')
    ).toUpperCase(),
  };
}

export function normalizeSearchRestaurants(
  rawPayload,
  { lat, lng, query = '', vegOnly = false, meta = { source: 'live', demoData: false } } = {}
) {
  let rawList = [];
  if (Array.isArray(rawPayload)) {
    rawList = rawPayload;
  } else if (Array.isArray(rawPayload?.restaurants)) {
    rawList = rawPayload.restaurants;
  } else if (Array.isArray(rawPayload?.data?.restaurants)) {
    rawList = rawPayload.data.restaurants;
  } else if (Array.isArray(rawPayload?.results)) {
    rawList = rawPayload.results;
  } else if (Array.isArray(rawPayload?.data)) {
    rawList = rawPayload.data;
  }

  let restaurants = rawList.map((r, i) => normalizeRestaurantRecord(r, i));

  if (vegOnly) {
    restaurants = restaurants.filter((r) => Boolean(r.veg_only));
  }
  const q = String(query || '').trim().toLowerCase();
  if (q) {
    restaurants = restaurants.filter((r) => `${r.name} ${r.cuisine}`.toLowerCase().includes(q));
  }

  return {
    source: meta.source,
    demoData: Boolean(meta.demoData),
    center: { lat, lng },
    restaurants,
  };
}

export function normalizeMenuItemRecord(raw, restaurantId, fallbackCategory = 'Mains', idx = 0) {
  const info = raw?.card?.info || raw?.info || raw || {};
  const mcpItemId = String(info.mcp_item_id || info.mcpItemId || info.id || `item-${idx + 1}`);
  const id = stableNumericId(info.id ?? mcpItemId, idx + 1);
  const price =
    info.price !== undefined
      ? parsePriceInr(info.price)
      : info.priceInr !== undefined
        ? Number(info.priceInr)
        : info.defaultPrice !== undefined
          ? Math.round((Number(info.defaultPrice) / 100) * 100) / 100
          : 0;

  return {
    id,
    restaurant_id: stableNumericId(info.restaurant_id ?? restaurantId, 1),
    mcp_item_id: mcpItemId,
    name: String(info.name || info.title || `Item ${id}`),
    price: Number.isFinite(price) ? price : 0,
    is_veg: parseBool(
      info.is_veg ?? info.isVeg ?? info.veg ?? (info.itemAttribute?.vegClassifier === 'VEG'),
      true
    ),
    category: String(info.category || fallbackCategory || 'Mains'),
    available: parseBool(
      info.available ?? info.inStock ?? (info.isEnabled !== undefined ? info.isEnabled : true),
      true
    ),
  };
}

export function normalizeGetMenu(
  rawPayload,
  { restaurantId, meta = { source: 'live', demoData: false } } = {}
) {
  const rawRestaurant =
    rawPayload?.restaurant || rawPayload?.data?.restaurant || rawPayload?.outlet || { id: restaurantId };
  const restaurant = normalizeRestaurantRecord(rawRestaurant, 0);
  if (restaurantId !== undefined && restaurantId !== null) {
    restaurant.id = stableNumericId(restaurantId, restaurant.id);
  }

  let items = [];
  if (Array.isArray(rawPayload?.items)) {
    items = rawPayload.items.map((it, idx) =>
      normalizeMenuItemRecord(it, restaurant.id, it.category, idx)
    );
  } else if (Array.isArray(rawPayload?.menu)) {
    items = rawPayload.menu.map((it, idx) =>
      normalizeMenuItemRecord(it, restaurant.id, it.category, idx)
    );
  } else if (Array.isArray(rawPayload?.categories)) {
    let idx = 0;
    for (const cat of rawPayload.categories) {
      const catName = cat.name || cat.title || 'Mains';
      for (const it of cat.items || cat.itemCards || []) {
        items.push(normalizeMenuItemRecord(it, restaurant.id, catName, idx));
        idx += 1;
      }
    }
  } else if (Array.isArray(rawPayload?.data?.items)) {
    items = rawPayload.data.items.map((it, idx) =>
      normalizeMenuItemRecord(it, restaurant.id, it.category, idx)
    );
  }

  return {
    source: meta.source,
    demoData: Boolean(meta.demoData),
    restaurant,
    items,
  };
}

export function normalizeBuildCart(
  rawPayload,
  { items = [], meta = { source: 'live', demoData: false } } = {}
) {
  const normalizedItems = Array.isArray(rawPayload?.items) ? rawPayload.items : items;
  const computedSubtotal = normalizedItems.reduce(
    (sum, it) => sum + Number(it.price || 0) * Number(it.qty || it.quantity || 1),
    0
  );
  const subtotal =
    rawPayload?.subtotal !== undefined
      ? Number(rawPayload.subtotal)
      : Math.round(computedSubtotal * 100) / 100;

  return {
    cartId: String(rawPayload?.cartId || rawPayload?.cart_id || rawPayload?.id || 'mcp-live-cart'),
    currency: String(rawPayload?.currency || 'INR'),
    status: String(rawPayload?.status || 'ACTIVE'),
    simulated: true, // NEVER allow live payment flag
    source: meta.source,
    demoData: Boolean(meta.demoData),
    items: normalizedItems,
    subtotal: Math.round(subtotal * 100) / 100,
  };
}

export function normalizeGetCoupons(
  rawPayload,
  { cart = {}, meta = { source: 'live', demoData: false } } = {}
) {
  const rawList = Array.isArray(rawPayload?.coupons)
    ? rawPayload.coupons
    : Array.isArray(rawPayload?.offers)
      ? rawPayload.offers
      : Array.isArray(rawPayload)
        ? rawPayload
        : [];

  const subtotal = Number(cart?.subtotal || 0);
  const coupons = rawList
    .map((c) => ({
      code: String(c.code || c.couponCode || 'OFFER'),
      title: String(c.title || c.description || c.header || 'Swiggy Offer'),
      discountAmount: Number(c.discountAmount ?? c.discount ?? c.amount ?? 0),
      minOrderValue: Number(c.minOrderValue ?? c.minOrder ?? c.minCartValue ?? 0),
      mode: String(c.mode || 'window'),
    }))
    .filter((c) => subtotal === 0 || subtotal >= c.minOrderValue);

  return {
    source: meta.source,
    demoData: Boolean(meta.demoData),
    coupons,
  };
}

export function normalizeTrackOrder(
  rawPayload,
  { orderId, meta = { source: 'live', demoData: false } } = {}
) {
  return {
    source: meta.source,
    demoData: Boolean(meta.demoData),
    orderId: rawPayload?.orderId ?? rawPayload?.order_id ?? orderId,
    riderStatus: String(
      rawPayload?.riderStatus || rawPayload?.status || rawPayload?.orderStatus || 'IN_PROGRESS'
    ),
    etaMinutes: Number(rawPayload?.etaMinutes ?? rawPayload?.eta_minutes ?? rawPayload?.eta ?? 15),
  };
}
