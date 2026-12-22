import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import {
  authenticate,
  ownOnly,
  requirePermission,
  requireRole,
  scopeCampus,
} from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { audit } from '../utils/audit.js';
import { buildRuns } from '../services/batchingService.js';
import { simulateWindowRuns } from '../services/simulationService.js';
import { getEconomicsConfig, updateEconomicsConfig } from '../services/economicsService.js';
import {
  getOpsWindowMetrics,
  getOpsWindowRunsDetailed,
  listOpsAlerts,
  listOpsWindows,
  resolveOpsAlert,
} from '../services/opsService.js';
import {
  addBlockAdmin,
  createCampusAdmin,
  createRestaurantAdmin,
  createUserAdmin,
  deleteBlockAdmin,
  deleteCampusAdmin,
  importRestaurantsFromMcp,
  listAuditLogsAdmin,
  listCampusesAdmin,
  listRestaurantsAdmin,
  listUsersAdmin,
  updateBlockAdmin,
  updateCampusAdmin,
  updateRestaurantAdmin,
  updateUserAdmin,
} from '../services/adminService.js';
import {
  getPendingAtGate,
  performGateHandoff,
  verifyGateParcel,
} from '../services/gateService.js';
import {
  demoFastForwardUncollected,
  exportWardenCsv,
  getWardenAlerts,
  getWardenBlocks,
  getWardenRestaurants,
  getWardenTonight,
  getWardenWindows,
  inviteGateStaff,
  listGateStaff,
  resolveWardenAlert,
  updateWardenBlock,
  updateWardenRestaurant,
  updateWardenWindow,
} from '../services/wardenService.js';

export const wardenRouter = Router();
wardenRouter.use(authenticate, requireRole('warden', 'super_admin'), scopeCampus);
wardenRouter.param('campusId', (req, res, next) => scopeCampus(req, res, next));

wardenRouter.get('/parcels', requirePermission('parcels.view'), async (req, res, next) => {
  try {
    const campusId = req.scopedCampusId;
    const params = [];
    let campusWhere = '';
    if (campusId) {
      campusWhere = 'WHERE o.campus_id = ?';
      params.push(campusId);
    }

    // Strict privacy projection: student name, room, status only — never food items
    const [rows] = await pool.query(
      `SELECT o.id, o.status, o.created_at, u.name AS "studentName", u.room_no AS "roomNo", hb.name AS "hostelBlock"
       FROM orders o
       INNER JOIN users u ON u.id = o.user_id
       LEFT JOIN hostel_blocks hb ON hb.id = u.hostel_block_id
       ${campusWhere}
       ORDER BY o.id DESC
       LIMIT 50`,
      params
    );
    res.json({ campusId, parcels: rows });
  } catch (err) {
    next(err);
  }
});

wardenRouter.post(
  '/restaurants/:restaurantId/approve',
  requirePermission('restaurants.approve'),
  validate({ body: z.object({ approved: z.boolean() }) }),
  async (req, res, next) => {
    try {
      const campusId = req.scopedCampusId;
      if (!campusId) {
        return res.status(400).json({ error: { code: 'CAMPUS_REQUIRED', message: 'campusId required' } });
      }
      const restaurantId = Number(req.params.restaurantId);
      const [beforeRows] = await pool.query(
        `SELECT * FROM campus_restaurants WHERE campus_id = ? AND restaurant_id = ? LIMIT 1`,
        [campusId, restaurantId]
      );
      await pool.query(
        `INSERT INTO campus_restaurants (campus_id, restaurant_id, approved, approved_by, approved_at)
         VALUES (?, ?, ?, ?, NOW())
         ON CONFLICT (campus_id, restaurant_id) DO UPDATE SET approved = EXCLUDED.approved, approved_by = EXCLUDED.approved_by, approved_at = NOW()`,
        [campusId, restaurantId, req.body.approved, req.user.sub]
      );
      await audit(req, 'restaurant.approval.update', 'campus_restaurants', `${campusId}:${restaurantId}`, beforeRows[0] || null, {
        campusId,
        restaurantId,
        approved: req.body.approved,
      });
      res.json({ ok: true, campusId, restaurantId, approved: req.body.approved });
    } catch (err) {
      next(err);
    }
  }
);

const campusIdParams = z.object({ campusId: z.coerce.number().int().positive() });
const idParams = z.object({ id: z.coerce.number().int().positive() });

wardenRouter.get(
  '/:campusId/tonight',
  requirePermission('parcels.view'),
  validate({ params: campusIdParams }),
  async (req, res, next) => {
    try {
      const targetCampusId = req.scopedCampusId || Number(req.params.campusId);
      const data = await getWardenTonight(targetCampusId);
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

wardenRouter.get(
  '/:campusId/alerts',
  requirePermission('parcels.view'),
  validate({ params: campusIdParams }),
  async (req, res, next) => {
    try {
      const targetCampusId = req.scopedCampusId || Number(req.params.campusId);
      const alerts = await getWardenAlerts(targetCampusId);
      res.json({ campusId: targetCampusId, alerts });
    } catch (err) {
      next(err);
    }
  }
);

wardenRouter.post(
  '/alerts/:id/resolve',
  requirePermission('window.configure'),
  validate({ params: idParams }),
  async (req, res, next) => {
    try {
      const data = await resolveWardenAlert(req.params.id, req.scopedCampusId, req);
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

wardenRouter.get(
  '/:campusId/windows',
  requirePermission('parcels.view'),
  validate({ params: campusIdParams }),
  async (req, res, next) => {
    try {
      const targetCampusId = req.scopedCampusId || Number(req.params.campusId);
      const windows = await getWardenWindows(targetCampusId);
      res.json({ campusId: targetCampusId, windows });
    } catch (err) {
      next(err);
    }
  }
);

wardenRouter.put(
  '/:campusId/windows',
  requirePermission('window.configure'),
  validate({
    params: campusIdParams,
    body: z.object({
      windowId: z.coerce.number().int().positive(),
      startTime: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).optional(),
      endTime: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).optional(),
      cutoffMinutes: z.coerce.number().int().min(5).max(180).optional(),
      active: z.boolean().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const targetCampusId = req.scopedCampusId || Number(req.params.campusId);
      const windows = await updateWardenWindow(targetCampusId, req.body, req);
      res.json({ campusId: targetCampusId, windows });
    } catch (err) {
      next(err);
    }
  }
);

wardenRouter.get(
  '/:campusId/restaurants',
  requirePermission('parcels.view'),
  validate({ params: campusIdParams }),
  async (req, res, next) => {
    try {
      const targetCampusId = req.scopedCampusId || Number(req.params.campusId);
      const restaurants = await getWardenRestaurants(targetCampusId);
      res.json({ campusId: targetCampusId, restaurants });
    } catch (err) {
      next(err);
    }
  }
);

wardenRouter.put(
  '/:campusId/restaurants',
  requirePermission('restaurants.approve'),
  validate({
    params: campusIdParams,
    body: z.object({
      restaurantId: z.coerce.number().int().positive(),
      approved: z.boolean(),
    }),
  }),
  async (req, res, next) => {
    try {
      const targetCampusId = req.scopedCampusId || Number(req.params.campusId);
      const restaurants = await updateWardenRestaurant(targetCampusId, req.body, req);
      res.json({ campusId: targetCampusId, restaurants });
    } catch (err) {
      next(err);
    }
  }
);

wardenRouter.get(
  '/:campusId/blocks',
  requirePermission('parcels.view'),
  validate({ params: campusIdParams }),
  async (req, res, next) => {
    try {
      const targetCampusId = req.scopedCampusId || Number(req.params.campusId);
      const blocks = await getWardenBlocks(targetCampusId);
      res.json({ campusId: targetCampusId, blocks });
    } catch (err) {
      next(err);
    }
  }
);

wardenRouter.put(
  '/:campusId/blocks',
  requirePermission('window.configure'),
  validate({
    params: campusIdParams,
    body: z.object({
      blockId: z.coerce.number().int().positive(),
      accessEnabled: z.boolean(),
    }),
  }),
  async (req, res, next) => {
    try {
      const targetCampusId = req.scopedCampusId || Number(req.params.campusId);
      const blocks = await updateWardenBlock(targetCampusId, req.body, req);
      res.json({ campusId: targetCampusId, blocks });
    } catch (err) {
      next(err);
    }
  }
);

wardenRouter.get(
  '/:campusId/gate-staff',
  requirePermission('gate_staff.manage'),
  validate({ params: campusIdParams }),
  async (req, res, next) => {
    try {
      const targetCampusId = req.scopedCampusId || Number(req.params.campusId);
      const staff = await listGateStaff(targetCampusId);
      res.json({ campusId: targetCampusId, staff });
    } catch (err) {
      next(err);
    }
  }
);

wardenRouter.post(
  '/:campusId/gate-staff',
  requirePermission('gate_staff.manage'),
  validate({
    params: campusIdParams,
    body: z.object({
      name: z.string().trim().min(2).max(120),
      email: z.string().trim().email(),
      phone: z.string().trim().min(8).max(20).optional(),
      password: z.string().min(4).max(80).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const targetCampusId = req.scopedCampusId || Number(req.params.campusId);
      const staff = await inviteGateStaff(targetCampusId, req.body, req);
      res.status(201).json({ staff });
    } catch (err) {
      next(err);
    }
  }
);

wardenRouter.get(
  '/:campusId/export',
  requirePermission('parcels.view'),
  validate({
    params: campusIdParams,
    query: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }),
  }),
  async (req, res, next) => {
    try {
      const targetCampusId = req.scopedCampusId || Number(req.params.campusId);
      const { filename, csv } = await exportWardenCsv(targetCampusId, req.query.date);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(csv);
    } catch (err) {
      next(err);
    }
  }
);

wardenRouter.post(
  '/:campusId/demo-uncollected',
  requirePermission('window.configure'),
  validate({ params: campusIdParams }),
  async (req, res, next) => {
    try {
      const targetCampusId = req.scopedCampusId || Number(req.params.campusId);
      const data = await demoFastForwardUncollected(targetCampusId);
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

export const gateRouter = Router();
gateRouter.use(authenticate, requireRole('gate_staff', 'super_admin'), scopeCampus);

const gateLookupBody = z
  .object({
    otp: z.string().regex(/^\d{6}$/, 'OTP must be 6 digits').optional(),
    qrToken: z.string().min(6).optional(),
    orderId: z.coerce.number().int().positive().optional(),
  })
  .refine((v) => Boolean(v.otp || v.qrToken), {
    message: 'Provide either 6-digit otp or qrToken',
  });

gateRouter.get('/pending', requirePermission('parcels.view'), async (req, res, next) => {
  try {
    const campusId = req.scopedCampusId;
    const pending = await getPendingAtGate(campusId);
    res.json({ campusId, pending });
  } catch (err) {
    next(err);
  }
});

gateRouter.post(
  '/verify',
  requirePermission('handoff.perform'),
  validate({ body: gateLookupBody }),
  async (req, res, next) => {
    try {
      const data = await verifyGateParcel({
        campusId: req.scopedCampusId,
        otp: req.body.otp,
        qrToken: req.body.qrToken,
        orderId: req.body.orderId,
      });
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

gateRouter.post(
  '/handoff',
  requirePermission('handoff.perform'),
  validate({ body: gateLookupBody }),
  async (req, res, next) => {
    try {
      const data = await performGateHandoff({
        campusId: req.scopedCampusId,
        gateStaffId: req.user.sub,
        otp: req.body.otp,
        qrToken: req.body.qrToken,
        orderId: req.body.orderId,
        req,
      });
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

gateRouter.get('/handoffs', requirePermission('parcels.view'), async (req, res, next) => {
  try {
    const campusId = req.scopedCampusId;
    const params = [];
    let where = '';
    if (campusId) {
      where = 'WHERE o.campus_id = ?';
      params.push(campusId);
    }
    const [rows] = await pool.query(
      `SELECT o.id, o.status, o.otp, u.name AS "studentName", u.room_no AS "roomNo"
       FROM orders o
       INNER JOIN users u ON u.id = o.user_id
       ${where}
       ORDER BY o.id DESC LIMIT 25`,
      params
    );
    res.json({ campusId, orders: rows });
  } catch (err) {
    next(err);
  }
});

export const opsRouter = Router();
opsRouter.use(authenticate, requireRole('ops', 'super_admin'), scopeCampus);

opsRouter.get('/runs', requirePermission('ops.view'), async (req, res, next) => {
  try {
    const campusId = req.scopedCampusId;
    const config = await getEconomicsConfig(campusId);
    res.json({ campusId, economics: config });
  } catch (err) {
    next(err);
  }
});

opsRouter.get(
  '/windows',
  requirePermission('ops.view'),
  validate({
    query: z.object({
      campusId: z.coerce.number().int().positive().optional(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const targetCampusId = req.scopedCampusId || req.query.campusId || null;
      const windows = await listOpsWindows({ campusId: targetCampusId, date: req.query.date || null });
      res.json({ campusId: targetCampusId, windows });
    } catch (err) {
      next(err);
    }
  }
);

opsRouter.get(
  '/windows/:id/metrics',
  requirePermission('ops.view'),
  validate({ params: z.object({ id: z.coerce.number().int().positive() }) }),
  async (req, res, next) => {
    try {
      const data = await getOpsWindowMetrics(req.params.id, req.scopedCampusId);
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

opsRouter.get(
  '/windows/:id/runs',
  requirePermission('ops.view'),
  validate({ params: z.object({ id: z.coerce.number().int().positive() }) }),
  async (req, res, next) => {
    try {
      const data = await getOpsWindowRunsDetailed(req.params.id, req.scopedCampusId);
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

opsRouter.get('/alerts', requirePermission('ops.view'), async (req, res, next) => {
  try {
    const alerts = await listOpsAlerts({
      campusId: req.scopedCampusId || (req.query.campusId ? Number(req.query.campusId) : null),
      type: req.query.type || null,
    });
    res.json({ alerts });
  } catch (err) {
    next(err);
  }
});

opsRouter.post(
  '/alerts/:id/resolve',
  requirePermission('ops.view'),
  validate({ params: z.object({ id: z.coerce.number().int().positive() }) }),
  async (req, res, next) => {
    try {
      const result = await resolveOpsAlert(req.params.id, req.scopedCampusId, req);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

opsRouter.get('/economics-config', requirePermission('ops.view'), async (req, res, next) => {
  try {
    const config = await getEconomicsConfig(req.scopedCampusId);
    res.json({ config });
  } catch (err) {
    next(err);
  }
});

opsRouter.put(
  '/economics-config',
  requirePermission('ops.view'),
  validate({
    body: z.object({
      basket_avg: z.coerce.number().min(20).max(5000).optional(),
      platform_fee_net: z.coerce.number().min(0).max(500).optional(),
      commission_pct: z.coerce.number().min(0).max(60).optional(),
      rider_cost_per_run: z.coerce.number().min(10).max(1000).optional(),
      desk_cost_per_order: z.coerce.number().min(0).max(100).optional(),
      nudge_discount: z.coerce.number().min(0).max(100).optional(),
      min_parcels_per_run: z.coerce.number().int().min(1).max(20).optional(),
      max_parcels_per_run: z.coerce.number().int().min(1).max(20).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const config = await updateEconomicsConfig(req.scopedCampusId, req.body, req);
      res.json({ config });
    } catch (err) {
      next(err);
    }
  }
);

opsRouter.post(
  '/windows/:id/build-runs',
  requirePermission('ops.view'),
  validate({ params: z.object({ id: z.coerce.number().int().positive() }) }),
  async (req, res, next) => {
    try {
      const [wiRows] = await pool.query(
        `SELECT wi.id, w.campus_id FROM window_instances wi INNER JOIN windows w ON w.id = wi.window_id WHERE wi.id = ? LIMIT 1`,
        [req.params.id]
      );
      if (wiRows.length === 0) {
        return res.status(404).json({ error: { code: 'WINDOW_NOT_FOUND', message: 'Window instance not found' } });
      }
      if (req.scopedCampusId && Number(wiRows[0].campus_id) !== Number(req.scopedCampusId)) {
        return res.status(403).json({ error: { code: 'FORBIDDEN_CAMPUS_WINDOW', message: 'Window belongs to another campus' } });
      }
      const result = await buildRuns(req.params.id);
      await audit(req, 'ops.build_runs', 'window_instances', String(req.params.id), null, {
        confirmedRuns: result.confirmedRuns,
        fallbackRuns: result.fallbackRuns,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

opsRouter.post(
  '/windows/:id/simulate',
  requirePermission('ops.view'),
  validate({
    params: z.object({ id: z.coerce.number().int().positive() }),
    body: z.object({ speed: z.coerce.number().min(1).max(200).optional().default(10) }),
  }),
  async (req, res, next) => {
    try {
      const result = await simulateWindowRuns(req.params.id, req.scopedCampusId, {
        speed: req.body.speed,
      });
      await audit(req, 'ops.simulate', 'window_instances', String(req.params.id), null, {
        speed: req.body.speed,
        stepMs: result.stepMs,
      });
      res.status(202).json(result);
    } catch (err) {
      next(err);
    }
  }
);

export const adminRouter = Router();
adminRouter.use(authenticate, requireRole('super_admin'));

adminRouter.get('/campuses', requirePermission('campus.manage'), async (_req, res, next) => {
  try {
    const campuses = await listCampusesAdmin();
    res.json({ campuses });
  } catch (err) {
    next(err);
  }
});

adminRouter.post(
  '/campuses',
  requirePermission('campus.manage'),
  validate({
    body: z.object({
      name: z.string().trim().min(2).max(120),
      city: z.string().trim().min(2).max(80),
      gateName: z.string().trim().min(2).max(120),
      gateLat: z.coerce.number().min(-90).max(90),
      gateLng: z.coerce.number().min(-180).max(180),
      timezone: z.string().trim().optional(),
      blocks: z.array(z.string().trim().min(1)).max(15).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const campus = await createCampusAdmin(req.body, req);
      res.status(201).json({ campus });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.put(
  '/campuses/:id',
  requirePermission('campus.manage'),
  validate({
    params: idParams,
    body: z.object({
      name: z.string().trim().min(2).max(120).optional(),
      city: z.string().trim().min(2).max(80).optional(),
      gateName: z.string().trim().min(2).max(120).optional(),
      gateLat: z.coerce.number().min(-90).max(90).optional(),
      gateLng: z.coerce.number().min(-180).max(180).optional(),
      timezone: z.string().trim().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const campus = await updateCampusAdmin(req.params.id, req.body, req);
      res.json({ campus });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.delete(
  '/campuses/:id',
  requirePermission('campus.manage'),
  validate({ params: idParams }),
  async (req, res, next) => {
    try {
      const result = await deleteCampusAdmin(req.params.id, req);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.post(
  '/campuses/:id/blocks',
  requirePermission('campus.manage'),
  validate({
    params: idParams,
    body: z.object({ name: z.string().trim().min(1).max(80) }),
  }),
  async (req, res, next) => {
    try {
      const block = await addBlockAdmin(req.params.id, req.body.name, req);
      res.status(201).json({ block });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.put(
  '/blocks/:blockId',
  requirePermission('campus.manage'),
  validate({
    params: z.object({ blockId: z.coerce.number().int().positive() }),
    body: z.object({
      name: z.string().trim().min(1).max(80).optional(),
      accessEnabled: z.boolean().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const block = await updateBlockAdmin(req.params.blockId, req.body, req);
      res.json({ block });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.delete(
  '/blocks/:blockId',
  requirePermission('campus.manage'),
  validate({ params: z.object({ blockId: z.coerce.number().int().positive() }) }),
  async (req, res, next) => {
    try {
      const result = await deleteBlockAdmin(req.params.blockId, req);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.get(
  '/users',
  requirePermission('users.manage'),
  validate({
    query: z.object({
      search: z.string().optional(),
      role: z.string().optional(),
      campusId: z.string().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const users = await listUsersAdmin(req.query);
      res.json({ users });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.post(
  '/users',
  requirePermission('users.manage'),
  validate({
    body: z.object({
      name: z.string().trim().min(2).max(120),
      email: z.string().trim().email().optional(),
      phone: z.string().trim().min(8).max(20).optional(),
      password: z.string().min(4).max(80).optional(),
      role: z.enum(['super_admin', 'ops', 'warden', 'gate_staff', 'student']),
      campusId: z.coerce.number().int().positive().nullable().optional(),
      hostelBlockId: z.coerce.number().int().positive().nullable().optional(),
      roomNo: z.string().trim().max(32).nullable().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const user = await createUserAdmin(req.body, req);
      res.status(201).json({ user });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.put(
  '/users/:id',
  requirePermission('users.manage'),
  validate({
    params: idParams,
    body: z.object({
      name: z.string().trim().min(2).max(120).optional(),
      role: z.enum(['super_admin', 'ops', 'warden', 'gate_staff', 'student']).optional(),
      campusId: z.coerce.number().int().positive().nullable().optional(),
      status: z.enum(['active', 'disabled']).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const user = await updateUserAdmin(req.params.id, req.body, req);
      res.json({ user });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.get('/restaurants', requirePermission('campus.manage'), async (_req, res, next) => {
  try {
    const restaurants = await listRestaurantsAdmin();
    res.json({ restaurants });
  } catch (err) {
    next(err);
  }
});

adminRouter.post(
  '/restaurants',
  requirePermission('campus.manage'),
  validate({
    body: z.object({
      mcpRestaurantId: z.string().trim().optional(),
      name: z.string().trim().min(2).max(120),
      cuisine: z.string().trim().min(2).max(120),
      vegOnly: z.boolean().optional(),
      lat: z.coerce.number().min(-90).max(90),
      lng: z.coerce.number().min(-180).max(180),
      avgPrepMin: z.coerce.number().int().min(3).max(90).optional(),
      rating: z.coerce.number().min(1).max(5).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const restaurant = await createRestaurantAdmin(req.body, req);
      res.status(201).json({ restaurant });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.put(
  '/restaurants/:id',
  requirePermission('campus.manage'),
  validate({
    params: idParams,
    body: z.object({
      name: z.string().trim().min(2).max(120).optional(),
      cuisine: z.string().trim().min(2).max(120).optional(),
      vegOnly: z.boolean().optional(),
      lat: z.coerce.number().min(-90).max(90).optional(),
      lng: z.coerce.number().min(-180).max(180).optional(),
      avgPrepMin: z.coerce.number().int().min(3).max(90).optional(),
      rating: z.coerce.number().min(1).max(5).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const restaurant = await updateRestaurantAdmin(req.params.id, req.body, req);
      res.json({ restaurant });
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.post(
  '/restaurants/import-mcp',
  requirePermission('campus.manage'),
  validate({
    body: z.object({
      query: z.string().max(100).optional(),
      vegOnly: z.boolean().optional(),
      campusId: z.coerce.number().int().positive().nullable().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const result = await importRestaurantsFromMcp(req.body, req);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

adminRouter.get(
  '/audit-logs',
  requirePermission('users.manage'),
  validate({
    query: z.object({
      actor: z.string().optional(),
      action: z.string().optional(),
      entity: z.string().optional(),
      date: z.string().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const logs = await listAuditLogsAdmin(req.query);
      res.json({ logs });
    } catch (err) {
      next(err);
    }
  }
);

export const studentRouter = Router();
studentRouter.use(authenticate, requireRole('student'), ownOnly);

studentRouter.get('/orders', async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, user_id, campus_id, window_instance_id, mode, status, subtotal, delivery_fee, platform_fee, discount, total, otp, qr_token, created_at
       FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 20`,
      [req.ownUserId]
    );
    res.json({ orders: rows });
  } catch (err) {
    next(err);
  }
});
