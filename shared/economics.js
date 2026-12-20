export const DEFAULT_ECONOMICS_CONFIG = {
  basket_avg: 150,
  platform_fee_net: 14.9,
  commission_pct: 15,
  rider_cost_per_run: 100,
  desk_cost_per_order: 2.5,
  nudge_discount: 10,
  min_parcels_per_run: 4,
  max_parcels_per_run: 8,
};

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

export function normalizeEconomicsConfig(config = {}) {
  return {
    basket_avg: Number(config.basket_avg ?? config.basketAvg ?? DEFAULT_ECONOMICS_CONFIG.basket_avg),
    platform_fee_net: Number(
      config.platform_fee_net ?? config.platformFeeNet ?? DEFAULT_ECONOMICS_CONFIG.platform_fee_net
    ),
    commission_pct: Number(
      config.commission_pct ?? config.commissionPct ?? DEFAULT_ECONOMICS_CONFIG.commission_pct
    ),
    rider_cost_per_run: Number(
      config.rider_cost_per_run ??
        config.riderCostPerRun ??
        DEFAULT_ECONOMICS_CONFIG.rider_cost_per_run
    ),
    desk_cost_per_order: Number(
      config.desk_cost_per_order ??
        config.deskCostPerOrder ??
        DEFAULT_ECONOMICS_CONFIG.desk_cost_per_order
    ),
    nudge_discount: Number(
      config.nudge_discount ?? config.nudgeDiscount ?? DEFAULT_ECONOMICS_CONFIG.nudge_discount
    ),
    min_parcels_per_run: Number(
      config.min_parcels_per_run ??
        config.minParcelsPerRun ??
        DEFAULT_ECONOMICS_CONFIG.min_parcels_per_run
    ),
    max_parcels_per_run: Number(
      config.max_parcels_per_run ??
        config.maxParcelsPerRun ??
        DEFAULT_ECONOMICS_CONFIG.max_parcels_per_run
    ),
  };
}

/**
 * Computes unit economics per order for a given parcelsPerRun.
 * revenue = platform_fee_net + basket_avg * (commission_pct / 100)
 * riderCost = rider_cost_per_run / parcelsPerRun
 */
export function perOrder(config = {}, parcelsPerRun = 8) {
  const cfg = normalizeEconomicsConfig(config);
  const n = Math.max(1, Number(parcelsPerRun || 1));

  const revenue = round2(cfg.platform_fee_net + cfg.basket_avg * (cfg.commission_pct / 100));
  const riderCost = round2(cfg.rider_cost_per_run / n);
  const deskCost = round2(cfg.desk_cost_per_order);
  const discount = round2(cfg.nudge_discount);
  const contribution = round2(revenue - riderCost - deskCost - discount);

  return {
    parcelsPerRun: n,
    revenue,
    riderCost,
    deskCost,
    discount,
    contribution,
  };
}

/**
 * Smallest integer n (1..50) where contribution >= 0.
 */
export function breakEvenParcels(config = {}) {
  for (let n = 1; n <= 50; n++) {
    if (perOrder(config, n).contribution >= 0) {
      return n;
    }
  }
  return null;
}

/**
 * Continuous break-even parcels threshold (e.g. 100 / 24.90 = 4.02).
 */
export function exactBreakEvenParcels(config = {}) {
  const cfg = normalizeEconomicsConfig(config);
  const marginBeforeRider =
    cfg.platform_fee_net +
    cfg.basket_avg * (cfg.commission_pct / 100) -
    cfg.desk_cost_per_order -
    cfg.nudge_discount;
  if (marginBeforeRider <= 0) return null;
  return round2(cfg.rider_cost_per_run / marginBeforeRider);
}

/**
 * Computes monthly economics (defaults to 26 active hostel nights/month).
 */
export function monthly(config = {}, ordersPerNight = 150, nights = 26, parcelsPerRun = 8) {
  const unit = perOrder(config, parcelsPerRun);
  const orders = Math.max(0, Number(ordersPerNight || 0));
  const activeNights = Math.max(1, Number(nights || 26));
  const totalOrders = Math.round(orders * activeNights);

  const totalRevenue = round2(unit.revenue * totalOrders);
  const totalRiderCost = round2(unit.riderCost * totalOrders);
  const totalDeskCost = round2(unit.deskCost * totalOrders);
  const totalDiscount = round2(unit.discount * totalOrders);
  const monthlyContribution = round2(unit.contribution * totalOrders);

  return {
    ordersPerNight: orders,
    nights: activeNights,
    parcelsPerRun: unit.parcelsPerRun,
    totalOrders,
    perOrder: unit,
    totalRevenue,
    totalRiderCost,
    totalDeskCost,
    totalDiscount,
    monthlyContribution,
    per25CampusesContribution: round2(monthlyContribution * 25),
  };
}

export function contributionCurve(config = {}, maxParcels = 8) {
  const points = [];
  for (let n = 1; n <= maxParcels; n++) {
    const unit = perOrder(config, n);
    points.push({
      parcelsPerRun: n,
      contribution: unit.contribution,
      riderCost: unit.riderCost,
      revenue: unit.revenue,
    });
  }
  return points;
}
