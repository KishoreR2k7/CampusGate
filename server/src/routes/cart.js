import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { quoteComboAllModes } from '../services/orderService.js';

export const cartRouter = Router();

const quoteSchema = z.object({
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
  campusId: z.coerce.number().int().positive().optional(),
});

cartRouter.post('/combo/quote', authenticate, validate({ body: quoteSchema }), async (req, res, next) => {
  try {
    const campusId = req.user.campusId || req.body.campusId || 1;
    const data = await quoteComboAllModes(campusId, req.body.items);
    res.json(data);
  } catch (err) {
    next(err);
  }
});
