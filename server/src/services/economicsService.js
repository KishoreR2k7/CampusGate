import { pool } from '../db/pool.js';
import { audit } from '../utils/audit.js';
import {
  DEFAULT_ECONOMICS_CONFIG,
  breakEvenParcels,
  contributionCurve,
  exactBreakEvenParcels,
  monthly,
  normalizeEconomicsConfig,
  perOrder,
} from '../../../shared/economics.js';

export {
  DEFAULT_ECONOMICS_CONFIG,
  breakEvenParcels,
  contributionCurve,
  exactBreakEvenParcels,
  monthly,
  normalizeEconomicsConfig,
  perOrder,
};

export async function getEconomicsConfig(campusId = null) {
  const [rows] = await pool.query(
    `SELECT * FROM economics_config
     WHERE campus_id = ? OR campus_id IS NULL
     ORDER BY (campus_id IS NOT NULL) DESC, id ASC
     LIMIT 1`,
    [campusId || null]
  );
  const raw = rows[0] || DEFAULT_ECONOMICS_CONFIG;
  const config = normalizeEconomicsConfig(raw);
  return {
    id: rows[0]?.id ? Number(rows[0].id) : null,
    campusId: rows[0]?.campus_id ? Number(rows[0].campus_id) : null,
    ...config,
    breakEvenParcels: breakEvenParcels(config),
    exactBreakEvenParcels: exactBreakEvenParcels(config),
  };
}

export async function updateEconomicsConfig(campusId = null, patch = {}, req = null) {
  const [existingRows] = await pool.query(
    campusId
      ? `SELECT * FROM economics_config WHERE campus_id = ? LIMIT 1`
      : `SELECT * FROM economics_config WHERE campus_id IS NULL LIMIT 1`,
    campusId ? [campusId] : []
  );

  const before = existingRows[0] || null;
  const merged = normalizeEconomicsConfig({ ...(before || DEFAULT_ECONOMICS_CONFIG), ...patch });

  if (before) {
    await pool.query(
      `UPDATE economics_config
       SET basket_avg = ?, platform_fee_net = ?, commission_pct = ?,
           rider_cost_per_run = ?, desk_cost_per_order = ?, nudge_discount = ?,
           min_parcels_per_run = ?, max_parcels_per_run = ?
       WHERE id = ?`,
      [
        merged.basket_avg,
        merged.platform_fee_net,
        merged.commission_pct,
        merged.rider_cost_per_run,
        merged.desk_cost_per_order,
        merged.nudge_discount,
        merged.min_parcels_per_run,
        merged.max_parcels_per_run,
        before.id,
      ]
    );
  } else {
    await pool.query(
      `INSERT INTO economics_config
        (campus_id, basket_avg, platform_fee_net, commission_pct, rider_cost_per_run, desk_cost_per_order, nudge_discount, min_parcels_per_run, max_parcels_per_run)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        campusId || null,
        merged.basket_avg,
        merged.platform_fee_net,
        merged.commission_pct,
        merged.rider_cost_per_run,
        merged.desk_cost_per_order,
        merged.nudge_discount,
        merged.min_parcels_per_run,
        merged.max_parcels_per_run,
      ]
    );
  }

  if (req) {
    await audit(
      req,
      'ops.economics_config.update',
      'economics_config',
      String(before?.id || campusId || 'global'),
      before,
      merged
    );
  }

  return getEconomicsConfig(campusId);
}
