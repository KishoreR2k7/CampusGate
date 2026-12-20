import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { authenticate, requirePermission, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { runCaptainChat } from '../captain/llm.js';

export const captainRouter = Router();

const chatSchema = z.object({
  message: z.string().trim().min(1, 'Message is required').max(500),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(1500),
      })
    )
    .max(12)
    .optional()
    .default([]),
});

captainRouter.post(
  '/chat',
  authenticate,
  requireRole('student'),
  requirePermission('captain.chat'),
  validate({ body: chatSchema }),
  async (req, res, next) => {
    try {
      const campusId = req.user.campusId;
      if (!campusId) {
        return res.status(400).json({
          error: {
            code: 'CAMPUS_REQUIRED',
            message: 'Complete campus verification first',
          },
        });
      }

      const [[userRow]] = await pool.query(
        `SELECT u.language, c.name AS campus_name
         FROM users u
         LEFT JOIN campuses c ON c.id = u.campus_id
         WHERE u.id = ? LIMIT 1`,
        [req.user.sub]
      );

      const campusName = userRow?.campus_name || 'BIT Sathy';
      const userLanguage = userRow?.language || 'en';

      const result = await runCaptainChat({
        campusId,
        campusName,
        userLanguage,
        message: req.body.message,
        history: req.body.history,
      });

      res.json({
        message: result.message,
        combos: result.combos,
        demoData: Boolean(result.demoData),
      });
    } catch (err) {
      next(err);
    }
  }
);
