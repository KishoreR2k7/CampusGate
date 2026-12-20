import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  demoBuildRuns,
  demoJumpKarthikAtGate,
  demoSimulateRuns,
  demoTriggerUncollected,
  resetTonightDemo,
  setDemoClockBeforeWindow,
} from '../services/demoService.js';
import { getDemoClockState, isDemoModeEnabled } from '../utils/demoClock.js';

export const demoRouter = Router();

function requireDemoMode(_req, res, next) {
  if (!isDemoModeEnabled()) {
    return res.status(403).json({
      error: {
        code: 'DEMO_MODE_DISABLED',
        message: 'Demo endpoints are disabled when DEMO_MODE=false',
      },
    });
  }
  return next();
}

demoRouter.use(requireDemoMode, authenticate, requireRole('super_admin'));

demoRouter.get('/status', (_req, res) => {
  res.json({
    demoMode: true,
    clock: getDemoClockState(),
  });
});

demoRouter.post('/reset', async (req, res, next) => {
  try {
    const campusId = req.body?.campusId ? Number(req.body.campusId) : 1;
    const result = await resetTonightDemo(campusId, req);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

demoRouter.post(
  '/clock',
  validate({
    body: z.object({
      campusId: z.coerce.number().int().positive().optional().default(1),
      minutesBeforeWindow: z.coerce.number().min(1).max(720).optional().default(38),
      pastCutoff: z.boolean().optional().default(false),
      reset: z.boolean().optional().default(false),
    }),
  }),
  async (req, res, next) => {
    try {
      const result = await setDemoClockBeforeWindow(req.body, req);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

demoRouter.post('/build-runs', async (req, res, next) => {
  try {
    const result = await demoBuildRuns(
      {
        campusId: req.body?.campusId ? Number(req.body.campusId) : 1,
        windowInstanceId: req.body?.windowInstanceId ? Number(req.body.windowInstanceId) : null,
      },
      req
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

demoRouter.post('/simulate', async (req, res, next) => {
  try {
    const result = await demoSimulateRuns(
      {
        campusId: req.body?.campusId ? Number(req.body.campusId) : 1,
        windowInstanceId: req.body?.windowInstanceId ? Number(req.body.windowInstanceId) : null,
        speed: req.body?.speed ? Number(req.body.speed) : 10,
      },
      req
    );
    res.status(202).json(result);
  } catch (err) {
    next(err);
  }
});

demoRouter.post('/jump-karthik', async (req, res, next) => {
  try {
    const result = await demoJumpKarthikAtGate(
      { campusId: req.body?.campusId ? Number(req.body.campusId) : 1 },
      req
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

demoRouter.post('/trigger-uncollected', async (req, res, next) => {
  try {
    const result = await demoTriggerUncollected(
      {
        campusId: req.body?.campusId ? Number(req.body.campusId) : 1,
        orderId: req.body?.orderId ? Number(req.body.orderId) : null,
        minutesAgo: req.body?.minutesAgo ? Number(req.body.minutesAgo) : 21,
      },
      req
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});
