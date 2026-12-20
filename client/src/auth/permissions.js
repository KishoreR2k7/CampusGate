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
  'order.place': ['student'],
};

export function can(user, permission, context = {}) {
  if (!user || !user.role) return false;
  const allowed = PERMISSIONS[permission];
  if (!allowed) return false;
  if (allowed.includes(user.role)) return true;
  if (allowed.includes('owner') && context.ownerId !== undefined && context.ownerId !== null) {
    return Number(user.id ?? user.sub) === Number(context.ownerId);
  }
  return false;
}

export function roleHomePath(role) {
  switch (role) {
    case 'student':
      return '/app/home';
    case 'warden':
      return '/warden';
    case 'gate_staff':
      return '/gate';
    case 'ops':
      return '/ops';
    case 'super_admin':
      return '/admin';
    default:
      return '/login';
  }
}
