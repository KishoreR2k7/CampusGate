import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requirePermission, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  createSquad,
  getSquadDetails,
  joinSquadByCode,
  listMySquads,
  payMySquadShare,
  updateMySquadItems,
} from '../services/squadService.js';

export const squadsRouter = Router();

squadsRouter.use(authenticate, requireRole('student'), requirePermission('squad.manage'));

const squadIdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

const joinCodeParamSchema = z.object({
  code: z.string().trim().min(3).max(24),
});

const createSquadSchema = z.object({
  name: z.string().trim().min(2, 'Squad name must be at least 2 characters').max(100),
  windowInstanceId: z.coerce.number().int().positive(),
});

const cartItemSchema = z.object({
  restaurantId: z.coerce.number().int().positive(),
  itemId: z.coerce.number().int().positive(),
  qty: z.coerce.number().int().min(1).max(20),
});

const myItemsSchema = z.object({
  items: z.array(cartItemSchema).max(30),
});

const payShareSchema = z.object({
  items: z.array(cartItemSchema).max(30).optional(),
});

function ensureCampus(req, res) {
  if (!req.user.campusId) {
    res.status(400).json({
      error: { code: 'CAMPUS_REQUIRED', message: 'Complete campus verification first' },
    });
    return null;
  }
  return Number(req.user.campusId);
}

squadsRouter.get('/', async (req, res, next) => {
  try {
    const campusId = ensureCampus(req, res);
    if (!campusId) return;
    const squads = await listMySquads(req.user.sub, campusId);
    res.json({ squads });
  } catch (err) {
    next(err);
  }
});

squadsRouter.post('/', validate({ body: createSquadSchema }), async (req, res, next) => {
  try {
    const campusId = ensureCampus(req, res);
    if (!campusId) return;
    const result = await createSquad(req.user.sub, campusId, req.body);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

squadsRouter.post('/:code/join', validate({ params: joinCodeParamSchema }), async (req, res, next) => {
  try {
    const campusId = ensureCampus(req, res);
    if (!campusId) return;
    const result = await joinSquadByCode(req.params.code, req.user.sub, campusId);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

squadsRouter.get('/:id', validate({ params: squadIdParamSchema }), async (req, res, next) => {
  try {
    const campusId = ensureCampus(req, res);
    if (!campusId) return;
    const squad = await getSquadDetails(req.params.id, req.user.sub, campusId);
    res.json({ squad });
  } catch (err) {
    next(err);
  }
});

squadsRouter.put(
  '/:id/my-items',
  validate({ params: squadIdParamSchema, body: myItemsSchema }),
  async (req, res, next) => {
    try {
      const campusId = ensureCampus(req, res);
      if (!campusId) return;
      const result = await updateMySquadItems(req.params.id, req.user.sub, campusId, req.body.items);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

squadsRouter.post(
  '/:id/pay',
  validate({ params: squadIdParamSchema, body: payShareSchema }),
  async (req, res, next) => {
    try {
      const campusId = ensureCampus(req, res);
      if (!campusId) return;
      const result = await payMySquadShare(req.params.id, req.user.sub, campusId, req.body.items);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);
