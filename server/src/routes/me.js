import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { findUserById, sanitizeUser, signTokens } from '../services/authService.js';
import { env } from '../config/env.js';

export const meRouter = Router();

const updateProfileSchema = z.object({
  campusId: z.coerce.number().int().positive().optional(),
  hostelBlockId: z.coerce.number().int().positive().optional(),
  roomNo: z.string().min(1).max(32).optional(),
  language: z.enum(['en', 'ta']).optional(),
  verifiedStudent: z.boolean().optional(),
});

meRouter.get('/profile', authenticate, async (req, res, next) => {
  try {
    const row = await findUserById(req.user.sub);
    if (!row) {
      return res.status(404).json({ error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
    }
    res.json({ user: sanitizeUser(row) });
  } catch (err) {
    next(err);
  }
});

meRouter.patch('/profile', authenticate, validate({ body: updateProfileSchema }), async (req, res, next) => {
  try {
    const { campusId, hostelBlockId, roomNo, language, verifiedStudent } = req.body;
    const fields = [];
    const params = [];

    if (campusId !== undefined) {
      const [cRows] = await pool.query(`SELECT id FROM campuses WHERE id = ? LIMIT 1`, [campusId]);
      if (cRows.length === 0) {
        return res.status(404).json({ error: { code: 'CAMPUS_NOT_FOUND', message: 'Campus not found' } });
      }
      fields.push('campus_id = ?');
      params.push(campusId);
    }

    if (hostelBlockId !== undefined) {
      const [bRows] = await pool.query(`SELECT id, campus_id FROM hostel_blocks WHERE id = ? LIMIT 1`, [hostelBlockId]);
      if (bRows.length === 0) {
        return res.status(404).json({ error: { code: 'BLOCK_NOT_FOUND', message: 'Hostel block not found' } });
      }
      if (campusId !== undefined && Number(bRows[0].campus_id) !== Number(campusId)) {
        return res.status(400).json({ error: { code: 'BLOCK_CAMPUS_MISMATCH', message: 'Hostel block does not belong to selected campus' } });
      }
      fields.push('hostel_block_id = ?');
      params.push(hostelBlockId);
    }

    if (roomNo !== undefined) {
      fields.push('room_no = ?');
      params.push(roomNo.trim());
    }

    if (language !== undefined) {
      fields.push('language = ?');
      params.push(language);
    }

    if (verifiedStudent !== undefined) {
      fields.push('verified_student = ?');
      params.push(verifiedStudent);
    }

    if (fields.length > 0) {
      params.push(req.user.sub);
      await pool.query(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, params);
    }

    const updatedRow = await findUserById(req.user.sub);
    const tokens = signTokens(updatedRow);
    res.cookie('cg_refresh', tokens.refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.nodeEnv === 'production',
      path: '/api/auth',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.json({
      accessToken: tokens.accessToken,
      user: sanitizeUser(updatedRow),
    });
  } catch (err) {
    next(err);
  }
});
