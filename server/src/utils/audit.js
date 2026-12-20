import { pool } from '../db/pool.js';

/**
 * Writes a structured audit event into audit_logs.
 */
export async function audit(req, action, entity, entityId = null, before = null, after = null) {
  try {
    const actorId = req.user?.sub ?? req.user?.id ?? after?.actorIdOverride ?? null;
    const actorRole = req.user?.role ?? after?.actorRoleOverride ?? null;
    const ip =
      req.headers?.['x-forwarded-for']?.split(',')[0]?.trim() ||
      req.ip ||
      req.socket?.remoteAddress ||
      null;

    await pool.query(
      `INSERT INTO audit_logs (actor_id, actor_role, action, entity, entity_id, before_json, after_json, ip)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        actorId,
        actorRole,
        action,
        entity,
        entityId !== null && entityId !== undefined ? String(entityId) : null,
        before !== null ? JSON.stringify(before) : null,
        after !== null ? JSON.stringify(after) : null,
        ip,
      ]
    );
  } catch (err) {
    console.error('[audit] Failed to write audit log:', err.message);
  }
}
