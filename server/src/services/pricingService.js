import { haversine } from '../utils/geo.js';

export const DEFAULT_PRICING_CONFIG = {
  baseDelivery: 40,
  platformFee: 17.58, // 14.90 + 18% GST
  nudgeDiscount: 10,
  maxRestaurants: 3,
  maxComboDistanceKm: 1.5,
};

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function resolveConfig(config = {}) {
  const baseDelivery =
    config.baseDelivery !== undefined
      ? Number(config.baseDelivery)
      : config.base_delivery_fee !== undefined
      ? Number(config.base_delivery_fee)
      : DEFAULT_PRICING_CONFIG.baseDelivery;

  const platformFee =
    config.platformFee !== undefined
      ? Number(config.platformFee)
      : config.platform_fee_gross !== undefined
      ? Number(config.platform_fee_gross)
      : config.platform_fee_net !== undefined
      ? round2(Number(config.platform_fee_net) * 1.18)
      : DEFAULT_PRICING_CONFIG.platformFee;

  const nudgeDiscount =
    config.nudgeDiscount !== undefined
      ? Number(config.nudgeDiscount)
      : config.nudge_discount !== undefined
      ? Number(config.nudge_discount)
      : DEFAULT_PRICING_CONFIG.nudgeDiscount;

  return {
    baseDelivery,
    platformFee,
    nudgeDiscount,
    maxRestaurants: Number(config.maxRestaurants ?? DEFAULT_PRICING_CONFIG.maxRestaurants),
    maxComboDistanceKm: Number(config.maxComboDistanceKm ?? DEFAULT_PRICING_CONFIG.maxComboDistanceKm),
  };
}

/**
 * Pure pricing quote engine for Campus Gate modes: 'window', 'combo_run', 'normal'.
 */
export function quote({ items = [], mode = 'window', restaurants = [], config = {} }) {
  const cfg = resolveConfig(config);
  const reasons = [];

  if (!['window', 'combo_run', 'normal'].includes(mode)) {
    throw new Error(`Unsupported pricing mode: ${mode}`);
  }

  const subtotal = round2(
    items.reduce((sum, it) => sum + Number(it.price || 0) * Number(it.qty ?? it.quantity ?? 1), 0)
  );

  // Deduplicate restaurants present in items (or fallback to restaurants array)
  const itemRestIds = Array.from(new Set(items.map((it) => Number(it.restaurantId ?? it.restaurant_id))));
  const restMap = new Map(restaurants.map((r) => [Number(r.id), r]));
  const activeRestaurants =
    itemRestIds.length > 0
      ? itemRestIds.map((id) => restMap.get(id)).filter(Boolean)
      : restaurants;

  const n = Math.max(itemRestIds.length, activeRestaurants.length);
  let eligible = true;

  if (items.length === 0 || n === 0) {
    eligible = false;
    reasons.push('Cart has no items');
  }

  // Normal baseline (n separate orders)
  const normalDelivery = round2(cfg.baseDelivery * n);
  const normalPlatform = round2(cfg.platformFee * n);
  const normalTotal = round2(subtotal + normalDelivery + normalPlatform);

  let deliveryFee = 0;
  let platformFee = cfg.platformFee;
  let discount = 0;

  if (mode === 'window') {
    if (n > cfg.maxRestaurants) {
      eligible = false;
      reasons.push(`Maximum ${cfg.maxRestaurants} restaurants allowed in a Campus Gate order`);
    }
    deliveryFee = 0;
    platformFee = cfg.platformFee;
    discount = round2(Math.min(subtotal, Math.max(0, cfg.nudgeDiscount)));
  } else if (mode === 'combo_run') {
    if (n > cfg.maxRestaurants) {
      eligible = false;
      reasons.push(`Combo Run allows at most ${cfg.maxRestaurants} restaurants`);
    }
    if (n > 1) {
      for (let i = 0; i < activeRestaurants.length; i++) {
        for (let j = i + 1; j < activeRestaurants.length; j++) {
          const rA = activeRestaurants[i];
          const rB = activeRestaurants[j];
          const dist = haversine(rA.lat, rA.lng, rB.lat, rB.lng);
          if (dist > cfg.maxComboDistanceKm) {
            eligible = false;
            reasons.push(
              `${rA.name} and ${rB.name} are ${dist.toFixed(2)} km apart (max ${cfg.maxComboDistanceKm.toFixed(1)} km for Combo Run)`
            );
          }
        }
      }
      if (activeRestaurants.length < n) {
        eligible = false;
        reasons.push('Missing coordinates for one or more selected restaurants');
      }
    }
    deliveryFee = n > 0 ? round2(cfg.baseDelivery * (1 + 0.5 * (n - 1))) : 0;
    platformFee = cfg.platformFee;
    discount = 0;
  } else {
    // 'normal' — n separate deliveries and n platform fees
    deliveryFee = normalDelivery;
    platformFee = normalPlatform;
    discount = 0;
  }

  const total = Math.max(0, round2(subtotal + deliveryFee + platformFee - discount));
  const savingsVsSeparate = mode === 'normal' ? 0 : round2(normalTotal - total);

  return {
    mode,
    restaurantCount: n,
    subtotal,
    deliveryFee,
    platformFee,
    discount,
    total,
    savingsVsSeparate,
    eligible,
    reasons,
  };
}

export function quoteAllModes({ items = [], restaurants = [], config = {} }) {
  return {
    window: quote({ items, mode: 'window', restaurants, config }),
    combo_run: quote({ items, mode: 'combo_run', restaurants, config }),
    normal: quote({ items, mode: 'normal', restaurants, config }),
  };
}
