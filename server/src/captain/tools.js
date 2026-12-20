import { z } from 'zod';
import { pool } from '../db/pool.js';
import {
  getApprovedCampusRestaurants,
  getCampusNextWindowSummary,
  getRestaurantMenuWithFallback,
} from '../services/campusService.js';
import { loadPricingConfigForCampus, resolveAndValidateCartItems } from '../services/orderService.js';
import { quote } from '../services/pricingService.js';
import { haversine } from '../utils/geo.js';

export const MAX_CAPTAIN_TOOL_CALLS = 6;

export const CAPTAIN_TOOL_SCHEMAS = [
  {
    name: 'search_restaurants',
    description:
      'Search approved campus kitchens near the hostel gate. Use empty query "" to list all approved kitchens, or a cuisine/name keyword.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Optional restaurant name or cuisine keyword, e.g. "biryani", "juice", "parotta", or "" for all',
        },
        veg_only: {
          type: 'boolean',
          description: 'If true, only return 100% pure-veg kitchens',
        },
      },
      required: [],
    },
  },
  {
    name: 'get_menu',
    description: 'Fetch the live menu items and prices for an approved restaurant id.',
    parameters: {
      type: 'object',
      properties: {
        restaurant_id: {
          type: 'integer',
          description: 'Numeric restaurant id returned by search_restaurants',
        },
      },
      required: ['restaurant_id'],
    },
  },
  {
    name: 'get_window',
    description: 'Get the next Campus Gate delivery window timing, cut-off countdown, and open/cutoff status.',
    parameters: {
      type: 'object',
      properties: {
        campus_id: {
          type: 'integer',
          description: 'Student campus id',
        },
      },
      required: [],
    },
  },
  {
    name: 'check_combo_distance',
    description: 'Check pairwise walking/rider distances (in km) between 1-3 restaurants to confirm all pairs are within 1.5 km.',
    parameters: {
      type: 'object',
      properties: {
        restaurant_ids: {
          type: 'array',
          items: { type: 'integer' },
          description: 'Array of 1 to 3 restaurant IDs',
        },
      },
      required: ['restaurant_ids'],
    },
  },
  {
    name: 'budget_fit',
    description: 'Compute authoritative Campus Gate fee quote (delivery fee, GST platform fee, nudge discount) and check if total fits budget.',
    parameters: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              restaurantId: { type: 'integer' },
              itemId: { type: 'integer' },
              qty: { type: 'integer' },
            },
            required: ['restaurantId', 'itemId', 'qty'],
          },
          description: 'Items to quote',
        },
        budget: {
          type: 'number',
          description: 'Student max budget in Rupees',
        },
        mode: {
          type: 'string',
          enum: ['window', 'combo_run'],
          description: 'Delivery mode (prefer "window" when open before cut-off)',
        },
      },
      required: ['items', 'budget'],
    },
  },
];

const searchArgsSchema = z.object({
  query: z.string().max(120).optional().default(''),
  veg_only: z.boolean().optional().default(false),
});

const getMenuArgsSchema = z.object({
  restaurant_id: z.coerce.number().int().positive(),
});

const getWindowArgsSchema = z.object({
  campus_id: z.coerce.number().int().positive().optional(),
});

const checkDistanceArgsSchema = z.object({
  restaurant_ids: z.array(z.coerce.number().int().positive()).min(1).max(6),
});

const budgetFitArgsSchema = z.object({
  items: z
    .array(
      z.object({
        restaurantId: z.coerce.number().int().positive(),
        itemId: z.coerce.number().int().positive(),
        qty: z.coerce.number().int().min(1).max(20).default(1),
      })
    )
    .min(1)
    .max(20),
  budget: z.coerce.number().min(1).max(10000),
  mode: z.enum(['window', 'combo_run']).optional().default('window'),
});

export async function searchRestaurantsTool(campusId, rawArgs = {}) {
  const args = searchArgsSchema.parse(rawArgs);
  const rawQuery = args.query.trim();

  let result = await getApprovedCampusRestaurants(campusId, {
    query: rawQuery,
    vegOnly: args.veg_only,
  });

  // If query contained multiple dish/cuisine keywords (e.g. "biryani + juice") or yielded no restaurant-name hits,
  // re-query all approved kitchens via MCP so the assistant still sees every eligible campus restaurant.
  if (rawQuery && result.restaurants.length === 0) {
    const tokens = rawQuery
      .toLowerCase()
      .split(/[\s+,/|]+/)
      .filter((t) => t.length >= 3);
    const allRes = await getApprovedCampusRestaurants(campusId, {
      query: '',
      vegOnly: args.veg_only,
    });
    const tokenHits = tokens.length
      ? allRes.restaurants.filter((r) =>
          tokens.some((tok) => `${r.name} ${r.cuisine}`.toLowerCase().includes(tok))
        )
      : [];
    result = {
      ...allRes,
      restaurants: tokenHits.length > 0 ? tokenHits : allRes.restaurants,
    };
  }

  return {
    campusId: result.campusId,
    gateName: result.gateName,
    inWindow: result.inWindow,
    source: result.source,
    demoData: Boolean(result.demoData),
    restaurants: result.restaurants
      .filter((r) => (r.availabilityStatus || 'OPEN') === 'OPEN')
      .map((r) => ({
        id: r.id,
        name: r.name,
        cuisine: r.cuisine,
        vegOnly: r.vegOnly,
        distanceKm: r.distanceKm,
        clusterId: r.clusterId,
        inWindow: r.inWindow,
        avgPrepMin: r.avgPrepMin,
        rating: r.rating,
      })),
  };
}

export async function getMenuTool(campusId, rawArgs = {}) {
  const args = getMenuArgsSchema.parse(rawArgs);
  const data = await getRestaurantMenuWithFallback(args.restaurant_id, {
    campusId,
    role: 'student',
  });
  const restId = Number(data.restaurantId ?? data.restaurant?.id ?? args.restaurant_id);
  const restName = data.restaurantName ?? data.restaurant?.name ?? `Kitchen #${restId}`;
  return {
    source: data.source,
    demoData: Boolean(data.demoData),
    restaurant: {
      id: restId,
      name: restName,
    },
    items: (data.items || [])
      .filter((it) => it.available !== false && it.available !== 0)
      .map((it) => ({
        id: Number(it.id),
        restaurantId: Number(it.restaurant_id ?? restId),
        name: it.name,
        price: Number(it.price),
        isVeg: Boolean(it.is_veg),
        category: it.category,
      })),
  };
}

export async function getWindowTool(campusId, rawArgs = {}) {
  const args = getWindowArgsSchema.parse(rawArgs);
  if (args.campus_id && Number(args.campus_id) !== Number(campusId)) {
    throw new Error('Cannot access window for another campus');
  }
  return getCampusNextWindowSummary(campusId);
}

export async function checkComboDistanceTool(campusId, rawArgs = {}) {
  const args = checkDistanceArgsSchema.parse(rawArgs);
  const uniqueIds = Array.from(new Set(args.restaurant_ids.map(Number)));

  if (uniqueIds.length > 3) {
    return {
      withinLimit: false,
      maxAllowedKm: 1.5,
      maxDistanceKm: null,
      reason: 'Maximum 3 restaurants allowed per combo',
      pairs: [],
    };
  }

  const [rows] = await pool.query(
    `SELECT r.id, r.name, r.lat, r.lng, cr.approved
     FROM restaurants r
     LEFT JOIN campus_restaurants cr ON cr.restaurant_id = r.id AND cr.campus_id = ?
     WHERE r.id IN (?)`,
    [campusId, uniqueIds]
  );

  const byId = new Map(rows.map((r) => [Number(r.id), r]));
  const unapprovedOrMissing = uniqueIds.filter((id) => {
    const row = byId.get(id);
    return !row || !row.approved;
  });

  if (unapprovedOrMissing.length > 0) {
    return {
      withinLimit: false,
      maxAllowedKm: 1.5,
      maxDistanceKm: null,
      unapprovedOrMissingIds: unapprovedOrMissing,
      reason: `Restaurants [${unapprovedOrMissing.join(', ')}] are unavailable or not approved for this campus`,
      pairs: [],
    };
  }

  const pairs = [];
  let maxDist = 0;
  for (let i = 0; i < uniqueIds.length; i++) {
    for (let j = i + 1; j < uniqueIds.length; j++) {
      const a = byId.get(uniqueIds[i]);
      const b = byId.get(uniqueIds[j]);
      const distKm = haversine(a.lat, a.lng, b.lat, b.lng);
      maxDist = Math.max(maxDist, distKm);
      pairs.push({
        fromId: Number(a.id),
        fromName: a.name,
        toId: Number(b.id),
        toName: b.name,
        distanceKm: distKm,
        withinLimit: distKm <= 1.5,
      });
    }
  }

  return {
    withinLimit: maxDist <= 1.5,
    maxAllowedKm: 1.5,
    maxDistanceKm: Math.round(maxDist * 100) / 100,
    pairs,
    reason:
      maxDist <= 1.5
        ? 'All restaurants are within 1.5 km'
        : `Distance ${maxDist.toFixed(2)} km exceeds 1.5 km limit`,
  };
}

export async function budgetFitTool(campusId, rawArgs = {}) {
  const args = budgetFitArgsSchema.parse(rawArgs);
  const { resolvedItems, restaurants } = await resolveAndValidateCartItems(campusId, args.items);
  const config = await loadPricingConfigForCampus(campusId);
  const q = quote({
    items: resolvedItems,
    mode: args.mode,
    restaurants,
    config,
  });

  const fits = Boolean(q.eligible && q.total <= args.budget);
  const overBy = q.total > args.budget ? Math.round((q.total - args.budget) * 100) / 100 : 0;

  return {
    ...q,
    budget: args.budget,
    fits,
    overBy,
    items: resolvedItems,
    restaurants: restaurants.map((r) => ({ id: r.id, name: r.name })),
  };
}

export function createCaptainToolRunner({ campusId, maxCalls = MAX_CAPTAIN_TOOL_CALLS, signal }) {
  const logs = [];
  let callCount = 0;
  let usedDemoData = false;

  async function executeTool(name, args = {}) {
    if (signal?.aborted) {
      return { error: 'Captain request timed out' };
    }
    if (callCount >= maxCalls) {
      const msg = `Tool call limit (${maxCalls}) reached for this turn. Respond with final JSON now.`;
      logs.push({ tool: name, args, ms: 0, ok: false, error: msg });
      if (!signal?.aborted) {
        console.log(`[captain:tool] tool=${name} capped=true count=${callCount}`);
      }
      return { error: msg };
    }

    callCount += 1;
    const startedAt = Date.now();
    try {
      let result;
      switch (name) {
        case 'search_restaurants':
          result = await searchRestaurantsTool(campusId, args);
          break;
        case 'get_menu':
          result = await getMenuTool(campusId, args);
          break;
        case 'get_window':
          result = await getWindowTool(campusId, args);
          break;
        case 'check_combo_distance':
          result = await checkComboDistanceTool(campusId, args);
          break;
        case 'budget_fit':
          result = await budgetFitTool(campusId, args);
          break;
        default:
          throw new Error(`Unknown tool: ${name}`);
      }
      const ms = Date.now() - startedAt;
      if (
        result?.demoData ||
        ['mock', 'mock_fallback', 'db_fallback'].includes(result?.source)
      ) {
        usedDemoData = true;
      }
      logs.push({ tool: name, args, ms, ok: true });
      if (!signal?.aborted) {
        console.log(`[captain:tool] tool=${name} ms=${ms} ok=true call=${callCount}/${maxCalls}`);
      }
      return result;
    } catch (err) {
      const ms = Date.now() - startedAt;
      logs.push({ tool: name, args, ms, ok: false, error: err.message });
      if (!signal?.aborted) {
        console.log(`[captain:tool] tool=${name} ms=${ms} ok=false error=${err.message}`);
      }
      return { error: err.message };
    }
  }

  return {
    executeTool,
    getLogs: () => [...logs],
    getCallCount: () => callCount,
    hasDemoData: () => usedDemoData,
  };
}
