import { Router } from 'express';
import { checkDbHealth } from '../db/pool.js';

export const healthRouter = Router();

healthRouter.get('/', async (_req, res) => {
  const db = await checkDbHealth();
  res.json({ status: 'ok', db });
});
