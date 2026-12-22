import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { audit } from '../utils/audit.js';
import {
  findUserById,
  loginStaff,
  refreshSession,
  requestStudentOtp,
  sanitizeUser,
  verifyStudentOtp,
} from '../services/authService.js';

export const authRouter = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many authentication attempts, please try again later.',
    },
  },
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(4),
});

const otpRequestSchema = z.object({
  phone: z.string().min(8).max(20),
});

const otpVerifySchema = z.object({
  phone: z.string().min(8).max(20),
  otp: z.string().length(6),
});

function getRefreshCookieOptions(req, { forClear = false } = {}) {
  const forceBool = String(env.cookieSecure || '').toLowerCase();
  const isHttps =
    forceBool === 'true'
      ? true
      : forceBool === 'false'
      ? false
      : Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https');

  const forcedSameSite = String(env.cookieSameSite || 'auto').toLowerCase();
  let sameSite = ['lax', 'strict', 'none'].includes(forcedSameSite) ? forcedSameSite : null;
  if (!sameSite) {
    const origin = req.headers.origin;
    const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim();
    let crossSite = false;
    if (origin && reqHost) {
      try {
        crossSite = new URL(origin).host !== reqHost;
      } catch {
        crossSite = false;
      }
    }
    sameSite = isHttps && crossSite ? 'none' : 'lax';
  }

  const base = {
    httpOnly: true,
    sameSite,
    secure: sameSite === 'none' ? true : isHttps,
    path: '/api/auth',
  };
  return forClear ? base : { ...base, maxAge: 7 * 24 * 60 * 60 * 1000 };
}

function setRefreshCookie(req, res, refreshToken) {
  res.cookie('cg_refresh', refreshToken, getRefreshCookieOptions(req));
}

authRouter.get('/config', (_req, res) => {
  res.json({
    demoMode: env.demoMode,
    demoAccounts: env.demoMode
      ? [
          { role: 'student', label: 'Student (Karthik)', phone: '+919840100001', otp: '123456' },
          { role: 'warden', label: 'Warden (BIT Sathy)', email: 'warden@demo.com' },
          { role: 'gate_staff', label: 'Gate Staff (BIT Sathy)', email: 'gate@demo.com' },
          { role: 'ops', label: 'Ops Controller', email: 'ops@demo.com' },
          { role: 'super_admin', label: 'Super Admin', email: 'admin@demo.com' },
        ]
      : [],
  });
});

authRouter.post('/login', authLimiter, validate({ body: loginSchema }), async (req, res, next) => {
  try {
    const result = await loginStaff(req.body.email, req.body.password);
    setRefreshCookie(req, res, result.refreshToken);

    if (result.user.role !== 'student') {
      await audit(req, 'auth.login', 'users', result.user.id, null, {
        role: result.user.role,
        email: result.user.email,
        actorIdOverride: result.user.id,
        actorRoleOverride: result.user.role,
      });
    }

    res.json({ accessToken: result.accessToken, user: result.user });
  } catch (err) {
    next(err);
  }
});

authRouter.post(
  '/student/otp/request',
  authLimiter,
  validate({ body: otpRequestSchema }),
  async (req, res, next) => {
    try {
      const result = await requestStudentOtp(req.body.phone);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

authRouter.post(
  '/student/otp/verify',
  authLimiter,
  validate({ body: otpVerifySchema }),
  async (req, res, next) => {
    try {
      const result = await verifyStudentOtp(req.body.phone, req.body.otp);
      setRefreshCookie(req, res, result.refreshToken);
      res.json({ accessToken: result.accessToken, user: result.user });
    } catch (err) {
      next(err);
    }
  }
);

authRouter.get('/me', authenticate, async (req, res, next) => {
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

authRouter.post('/refresh', async (req, res, next) => {
  try {
    const token = req.cookies?.cg_refresh;
    const result = await refreshSession(token);
    setRefreshCookie(req, res, result.refreshToken);
    res.json({ accessToken: result.accessToken, user: result.user });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', async (req, res) => {
  res.clearCookie('cg_refresh', getRefreshCookieOptions(req, { forClear: true }));
  res.json({ ok: true });
});
