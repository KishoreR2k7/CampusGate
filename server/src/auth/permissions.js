export const PERMISSIONS = {
  'campus.manage': ['super_admin'],
  'users.manage': ['super_admin'],
  'gate_staff.manage': ['super_admin', 'warden'],
  'window.configure': ['super_admin', 'warden'],
  'restaurants.approve': ['super_admin', 'warden'],
  'parcels.view': ['super_admin', 'ops', 'warden', 'gate_staff'],
  'order.items.view': ['super_admin', 'ops', 'owner'],
  'handoff.perform': ['super_admin', 'gate_staff'],
  'ops.view': ['super_admin', 'ops'],
  'mcp.connect': ['super_admin', 'ops'],
  'order.place': ['student'],
  'captain.chat': ['student'],
  'squad.manage': ['student'],
};

/**
 * Single source of truth permission check.
 * Supports special 'owner' entry when context.ownerId matches user.sub/user.id.
 */
export function can(user, permission, context = {}) {
  if (!user || !user.role) return false;
  const allowed = PERMISSIONS[permission];
  if (!allowed) return false;

  if (allowed.includes(user.role)) return true;

  if (allowed.includes('owner') && context.ownerId !== undefined && context.ownerId !== null) {
    const actorId = user.sub ?? user.id;
    return Number(actorId) === Number(context.ownerId);
  }

  return false;
}
