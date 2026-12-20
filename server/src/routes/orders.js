import { Router } from 'express';
import { z } from 'zod';
import {
  authenticate,
  ownOnly,
  requirePermission,
  requireRole,
} from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { pool } from '../db/pool.js';
import { createOrder, getOrderByIdForStudent } from '../services/orderService.js';
import {
  getOrderTrackDetails,
  rateOrder,
  reportMissingItem,
  resolveFallbackChoice,
} from '../services/trackService.js';

export const ordersRouter = Router();

ordersRouter.use(authenticate);

const createOrderSchema = z.object({
  mode: z.enum(['window', 'combo_run']),
  windowInstanceId: z.coerce.number().int().positive().optional(),
  squadId: z.coerce.number().int().positive().optional(),
  paymentMethod: z.enum(['upi_simulated']).default('upi_simulated'),
  items: z
    .array(
      z.object({
        restaurantId: z.coerce.number().int().positive(),
        itemId: z.coerce.number().int().positive(),
        qty: z.coerce.number().int().min(1).max(20),
      })
    )
    .min(1)
    .max(30),
});

ordersRouter.post(
  '/',
  requireRole('student'),
  requirePermission('order.place'),
  validate({ body: createOrderSchema }),
  async (req, res, next) => {
    try {
      const campusId = req.user.campusId;
      if (!campusId) {
        return res.status(400).json({ error: { code: 'CAMPUS_REQUIRED', message: 'Complete campus verification first' } });
      }
      const result = await createOrder(req.user.sub, campusId, req.body);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

const orderIdParams = z.object({
  id: z.coerce.number().int().positive(),
});

ordersRouter.get('/', requireRole('student'), ownOnly, async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT o.*, wi.date AS window_date, w.label AS window_label
       FROM orders o
       LEFT JOIN window_instances wi ON wi.id = o.window_instance_id
       LEFT JOIN windows w ON w.id = wi.window_id
       WHERE o.user_id = ?
       ORDER BY o.id DESC
       LIMIT 30`,
      [req.ownUserId]
    );
    res.json({ orders: rows });
  } catch (err) {
    next(err);
  }
});

ordersRouter.get(
  '/:id/track',
  requireRole('student'),
  ownOnly,
  validate({ params: orderIdParams }),
  async (req, res, next) => {
    try {
      const data = await getOrderTrackDetails(Number(req.params.id), req.ownUserId);
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

ordersRouter.post(
  '/:id/rate',
  requireRole('student'),
  ownOnly,
  validate({
    params: orderIdParams,
    body: z.object({ rating: z.coerce.number().int().min(1).max(5) }),
  }),
  async (req, res, next) => {
    try {
      const data = await rateOrder(Number(req.params.id), req.ownUserId, req.body.rating);
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

ordersRouter.post(
  '/:id/missing-item',
  requireRole('student'),
  ownOnly,
  validate({ params: orderIdParams }),
  async (req, res, next) => {
    try {
      const data = await reportMissingItem(Number(req.params.id), req.ownUserId);
      res.status(201).json(data);
    } catch (err) {
      next(err);
    }
  }
);

ordersRouter.post(
  '/:id/fallback-choice',
  requireRole('student'),
  ownOnly,
  validate({
    params: orderIdParams,
    body: z.object({
      choice: z.enum(['normal_delivery', 'next_window']),
      windowInstanceId: z.coerce.number().int().positive().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const data = await resolveFallbackChoice(Number(req.params.id), req.ownUserId, req.body);
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

ordersRouter.get(
  '/:id',
  requireRole('student'),
  ownOnly,
  validate({ params: orderIdParams }),
  async (req, res, next) => {
    try {
      const data = await getOrderByIdForStudent(Number(req.params.id), req.ownUserId);
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);
