import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { can } from '../auth/permissions.js';

export function authenticate(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Missing Bearer token' } });
  }

  const token = header.slice(7).trim();
  try {
    const decoded = jwt.verify(token, env.jwtSecret);
    req.user = {
      sub: decoded.sub,
      id: decoded.sub,
      role: decoded.role,
      campusId: decoded.campusId ?? null,
      name: decoded.name,
    };
    return next();
  } catch {
    return res.status(401).json({ error: { code: 'INVALID_TOKEN', message: 'Access token invalid or expired' } });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        error: {
          code: 'FORBIDDEN_ROLE',
          message: `Role '${req.user.role}' is not permitted for this endpoint`,
        },
      });
    }
    return next();
  };
}

export function scopeCampus(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } });
  }

  const requestedRaw =
    req.params?.campusId ??
    req.query?.campusId ??
    req.query?.campus_id ??
    req.body?.campusId ??
    req.body?.campus_id;

  if (req.user.role === 'super_admin') {
    req.scopedCampusId =
      requestedRaw !== undefined && requestedRaw !== null && requestedRaw !== ''
        ? Number(requestedRaw)
        : null;
    return next();
  }

  if (['warden', 'gate_staff', 'ops'].includes(req.user.role)) {
    if (!req.user.campusId) {
      return res.status(403).json({
        error: { code: 'MISSING_CAMPUS_SCOPE', message: 'Account has no assigned campus' },
      });
    }
    if (requestedRaw !== undefined && requestedRaw !== null && requestedRaw !== '') {
      if (Number(requestedRaw) !== Number(req.user.campusId)) {
        return res.status(403).json({
          error: {
            code: 'FORBIDDEN_CAMPUS_SCOPE',
            message: `Access denied for campus ${requestedRaw}; scoped to campus ${req.user.campusId}`,
          },
        });
      }
    }
    req.scopedCampusId = Number(req.user.campusId);
    if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
      req.body.campusId = req.scopedCampusId;
    }
    return next();
  }

  if (requestedRaw !== undefined && requestedRaw !== null && requestedRaw !== '') {
    if (Number(requestedRaw) !== Number(req.user.campusId)) {
      return res.status(403).json({
        error: { code: 'FORBIDDEN_CAMPUS_SCOPE', message: 'Campus mismatch' },
      });
    }
  }
  req.scopedCampusId = req.user.campusId ? Number(req.user.campusId) : null;
  return next();
}

export function ownOnly(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } });
  }
  if (req.user.role === 'student') {
    const requestedUser =
      req.params?.userId ??
      req.query?.userId ??
      req.query?.user_id ??
      req.body?.userId ??
      req.body?.user_id;

    if (requestedUser !== undefined && requestedUser !== null && requestedUser !== '') {
      if (Number(requestedUser) !== Number(req.user.sub)) {
        return res.status(403).json({
          error: { code: 'FORBIDDEN_OWN_ONLY', message: 'Students can only access their own records' },
        });
      }
    }
    req.ownUserId = Number(req.user.sub);
  }
  return next();
}

export function requirePermission(permission, getContext) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } });
    }
    const ctx = typeof getContext === 'function' ? getContext(req) : {};
    if (!can(req.user, permission, ctx)) {
      return res.status(403).json({
        error: {
          code: 'FORBIDDEN_PERMISSION',
          message: `Missing permission: ${permission}`,
        },
      });
    }
    return next();
  };
}
