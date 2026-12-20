import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { healthRouter } from './routes/health.js';
import { authRouter } from './routes/auth.js';
import {
  adminRouter,
  gateRouter,
  opsRouter,
  studentRouter,
  wardenRouter,
} from './routes/rbac.js';
import { campusRouter, restaurantsRouter } from './routes/campus.js';
import { meRouter } from './routes/me.js';
import { cartRouter } from './routes/cart.js';
import { ordersRouter } from './routes/orders.js';
import { captainRouter } from './routes/captain.js';
import { squadsRouter } from './routes/squads.js';
import { mcpRouter } from './routes/mcp.js';
import { demoRouter } from './routes/demo.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: false,
      hsts: process.env.COOKIE_SECURE === 'true',
    })
  );
  const allowedOrigins = env.clientOrigin.split(',').map((s) => s.trim());
  app.use(
    cors((req, cb) => {
      const origin = req.headers.origin;
      if (!origin || allowedOrigins.includes(origin)) {
        return cb(null, { origin: true, credentials: true });
      }
      try {
        const originHost = new URL(origin).host;
        const forwardedHost = String(
          req.headers['x-forwarded-host'] || req.headers.host || ''
        )
          .split(',')[0]
          .trim();
        if (forwardedHost && originHost === forwardedHost) {
          return cb(null, { origin: true, credentials: true });
        }
      } catch {
        // invalid Origin URL falls through to reject
      }
      return cb(new Error('CORS origin not allowed'));
    })
  );
  if (env.nodeEnv !== 'test') {
    app.use(morgan('dev'));
  }
  app.use(express.json());
  app.use(cookieParser());

  app.use('/api/health', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/warden', wardenRouter);
  app.use('/api/gate', gateRouter);
  app.use('/api/ops', opsRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/student', studentRouter);
  app.use('/api/campus', campusRouter);
  app.use('/api/restaurants', restaurantsRouter);
  app.use('/api/me', meRouter);
  app.use('/api/cart', cartRouter);
  app.use('/api/orders', ordersRouter);
  app.use('/api/captain', captainRouter);
  app.use('/api/squads', squadsRouter);
  app.use('/api/mcp', mcpRouter);
  app.use('/api/demo', demoRouter);

  app.use((err, _req, res, _next) => {
    const status = err.statusCode || 500;
    res.status(status).json({
      error: {
        code: err.code || 'INTERNAL_SERVER_ERROR',
        message: err.message || 'Internal server error',
        ...(err.details ? { details: err.details } : {}),
      },
    });
  });

  return app;
}
