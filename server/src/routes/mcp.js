import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../config/env.js';
import { authenticate, requirePermission, requireRole } from '../middleware/auth.js';
import { audit } from '../utils/audit.js';
import {
  beginMcpConnect,
  completeMcpCallback,
  getMcpConnectionStatus,
} from '../mcp/oauth.js';

export const mcpRouter = Router();

const callbackQuerySchema = z.object({
  code: z.string().min(1).max(2048).optional(),
  state: z.string().min(1).max(256).optional(),
  error: z.string().max(128).optional(),
  error_description: z.string().max(512).optional(),
});

function authenticateConnectRequest(req, res, next) {
  if (req.headers.authorization?.startsWith('Bearer ')) {
    return authenticate(req, res, next);
  }
  const queryToken = req.query?.token ? String(req.query.token).trim() : '';
  if (queryToken) {
    try {
      const decoded = jwt.verify(queryToken, env.jwtSecret);
      req.user = {
        sub: decoded.sub,
        id: decoded.sub,
        role: decoded.role,
        campusId: decoded.campusId ?? null,
        name: decoded.name,
      };
      return next();
    } catch {
      return res
        .status(401)
        .json({ error: { code: 'INVALID_TOKEN', message: 'Access token invalid or expired' } });
    }
  }
  return authenticate(req, res, next);
}

mcpRouter.get(
  '/status',
  authenticate,
  requireRole('super_admin', 'ops'),
  requirePermission('mcp.connect'),
  async (_req, res, next) => {
    try {
      const status = await getMcpConnectionStatus();
      res.json({
        mockMode: env.mockMcp,
        swiggyMcpUrl: env.swiggyMcpUrl,
        callbackUrl: env.swiggyMcpCallbackUrl,
        ...status,
      });
    } catch (err) {
      next(err);
    }
  }
);

mcpRouter.get(
  '/connect',
  authenticateConnectRequest,
  requireRole('super_admin', 'ops'),
  requirePermission('mcp.connect'),
  async (req, res, next) => {
    try {
      const result = await beginMcpConnect({ userId: req.user.sub });
      await audit(req, 'mcp.oauth.connect_started', 'mcp_tokens', 'swiggy_food', null, {
        redirectUri: result.redirectUri,
        codeChallengeMethod: result.codeChallengeMethod,
      });

      if (String(req.query.format || '').toLowerCase() === 'json') {
        return res.json(result);
      }

      return res.redirect(302, result.authorizationUrl);
    } catch (err) {
      if (!err.statusCode) {
        err.statusCode = 502;
        err.code = 'MCP_OAUTH_INIT_FAILED';
      }
      next(err);
    }
  }
);

mcpRouter.get('/callback', async (req, res, next) => {
  try {
    const parsed = callbackQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Invalid OAuth callback parameters' },
      });
    }

    const { code, state, error, error_description: errorDescription } = parsed.data;
    if (error) {
      return res.status(400).json({
        error: {
          code: 'MCP_OAUTH_DENIED',
          message: errorDescription || error,
        },
      });
    }

    const summary = await completeMcpCallback({ code, state });
    await audit(req, 'mcp.oauth.connected', 'mcp_tokens', 'swiggy_food', null, {
      scope: summary.scope,
      hasRefreshToken: summary.hasRefreshToken,
      expiresAt: summary.expiresAt,
    });

    const wantsJson =
      String(req.query.format || '').toLowerCase() === 'json' ||
      req.headers.accept?.includes('application/json');

    if (wantsJson && !req.headers.accept?.includes('text/html')) {
      return res.json(summary);
    }

    const clientBase = env.clientOrigin.split(',')[0].trim() || 'http://localhost:5173';
    return res.redirect(302, `${clientBase}/admin/restaurants?mcp=connected`);
  } catch (err) {
    next(err);
  }
});
