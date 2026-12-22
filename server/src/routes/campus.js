import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { authenticate, scopeCampus } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { getNow } from '../utils/demoClock.js';
import {
  getApprovedCampusRestaurants,
  getCampusById,
  getCampusNextWindowSummary,
  getComboPartners,
  getRestaurantMenuWithFallback,
} from '../services/campusService.js';
import { listWindowSlots } from '../services/windowService.js';

export const campusRouter = Router();
export const restaurantsRouter = Router();

const campusParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
});

const restaurantQuerySchema = z.object({
  query: z.string().max(100).optional(),
  vegOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

const restaurantIdParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
});

function enforceCampusIdMatchesParam(req, res, next) {
  req.params.campusId = String(req.params.id);
  return scopeCampus(req, res, next);
}

campusRouter.get('/', authenticate, async (_req, res, next) => {
  try {
    const [campuses] = await pool.query(
      `SELECT id, name, city, gate_name AS "gateName", gate_lat AS "gateLat", gate_lng AS "gateLng", timezone FROM campuses ORDER BY id ASC`
    );
    const [blocks] = await pool.query(
      `SELECT id, campus_id AS "campusId", name FROM hostel_blocks ORDER BY id ASC`
    );
    const blocksByCampus = new Map();
    for (const b of blocks) {
      const list = blocksByCampus.get(b.campusId) || [];
      list.push({ id: b.id, name: b.name });
      blocksByCampus.set(b.campusId, list);
    }
    res.json({
      campuses: campuses.map((c) => ({
        ...c,
        blocks: blocksByCampus.get(c.id) || [],
      })),
    });
  } catch (err) {
    next(err);
  }
});

campusRouter.get(
  '/:id/windows/next',
  authenticate,
  validate({ params: campusParamsSchema }),
  enforceCampusIdMatchesParam,
  async (req, res, next) => {
    try {
      const data = await getCampusNextWindowSummary(req.params.id);
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

campusRouter.get(
  '/:id/windows/slots',
  authenticate,
  validate({ params: campusParamsSchema }),
  enforceCampusIdMatchesParam,
  async (req, res, next) => {
    try {
      await getCampusById(req.params.id);
      const slots = await listWindowSlots(req.params.id, getNow());
      res.json({ campusId: Number(req.params.id), slots });
    } catch (err) {
      next(err);
    }
  }
);

campusRouter.get(
  '/:id/restaurants',
  authenticate,
  validate({ params: campusParamsSchema, query: restaurantQuerySchema }),
  enforceCampusIdMatchesParam,
  async (req, res, next) => {
    try {
      const data = await getApprovedCampusRestaurants(req.params.id, {
        query: req.query.query || '',
        vegOnly: Boolean(req.query.vegOnly),
      });
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

restaurantsRouter.get(
  '/:id/menu',
  authenticate,
  validate({ params: restaurantIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await getRestaurantMenuWithFallback(req.params.id, req.user);
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

restaurantsRouter.get(
  '/:id/combo-partners',
  authenticate,
  validate({ params: restaurantIdParamsSchema }),
  async (req, res, next) => {
    try {
      const campusId =
        req.user.role === 'super_admin'
          ? req.query.campusId
            ? Number(req.query.campusId)
            : null
          : req.user.campusId;
      const data = await getComboPartners(req.params.id, campusId);
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);
