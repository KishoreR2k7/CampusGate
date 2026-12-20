import { NavLink, Outlet } from 'react-router-dom';
import {
  BarChart3,
  Building2,
  ClipboardList,
  LogOut,
  MapPin,
  PackageCheck,
  Settings,
  Shield,
  SlidersHorizontal,
  Store,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { can } from '../auth/permissions';

const ALL_STAFF_NAV = [
  { to: '/admin', label: 'A1 Campuses', icon: Building2, permission: 'campus.manage' },
  { to: '/admin/users', label: 'A2 Users & Roles', icon: Users, permission: 'users.manage' },
  { to: '/admin/restaurants', label: 'A3 Restaurants', icon: Store, permission: 'campus.manage' },
  { to: '/admin/audit', label: 'A4 Audit Logs', icon: ClipboardList, permission: 'users.manage' },
  { to: '/ops', label: 'O1 Window Board', icon: BarChart3, permission: 'ops.view' },
  { to: '/ops/simulator', label: 'O2 Economics Sim', icon: SlidersHorizontal, permission: 'ops.view' },
  { to: '/warden', label: 'W1 Tonight Parcels', icon: Shield, permission: 'parcels.view', roles: ['warden', 'super_admin'] },
  { to: '/warden/settings', label: 'W2 Gate Settings', icon: Settings, permission: 'window.configure', roles: ['warden', 'super_admin'] },
  { to: '/gate', label: 'G1 Gate Handover', icon: PackageCheck, permission: 'handoff.perform' },
];

const ROLE_LABELS = {
  super_admin: 'Super Admin',
  ops: 'Ops Controller',
  warden: 'Hostel Warden',
  gate_staff: 'Gate Staff',
};

export function StaffLayout() {
  const { user, logout } = useAuth();

  const visibleNav = ALL_STAFF_NAV.filter((item) => {
    if (!can(user, item.permission)) return false;
    if (item.roles && !item.roles.includes(user?.role)) return false;
    return true;
  });

  return (
    <div className="min-h-screen bg-[#F6F7F9] flex justify-center">
      <div className="w-full max-w-[1280px] min-h-screen bg-white border-x border-line flex shadow-sm">
        {/* Left Sidebar: only items the role can use */}
        <aside className="w-60 shrink-0 border-r border-line bg-white flex flex-col justify-between p-4">
          <div>
            <div className="pb-4 border-b border-line flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-accent flex items-center justify-center text-white font-bold text-[12px]">
                CG
              </div>
              <div>
                <div className="text-[14px] font-bold text-ink leading-tight">Campus Gate</div>
                <div className="text-[12px] text-muted">Staff Portal</div>
              </div>
            </div>

            <nav className="mt-4 space-y-1">
              {visibleNav.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  end
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 px-3 py-2 rounded-lg text-[14px] font-medium transition-colors ${
                      isActive ? 'bg-tint text-accent font-semibold' : 'text-muted hover:text-ink hover:bg-[#F6F7F9]'
                    }`
                  }
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{label}</span>
                </NavLink>
              ))}
            </nav>
          </div>

          <button
            type="button"
            onClick={logout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-line text-[14px] font-medium text-ink hover:bg-[#F6F7F9]"
          >
            <LogOut className="w-4 h-4" />
            Sign out
          </button>
        </aside>

        {/* Main Panel + Top Bar */}
        <div className="flex-1 min-w-0 flex flex-col bg-[#F6F7F9]/50">
          <header className="bg-white border-b border-line px-6 py-3.5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-[14px] text-muted">
              <MapPin className="w-4 h-4 text-accent" />
              <span className="font-medium text-ink">
                {user?.campusName || 'All Campuses (Cross-Campus)'}
              </span>
            </div>

            <div className="flex items-center gap-3">
              <span className="text-[14px] font-semibold text-ink">{user?.name}</span>
              <span className="text-[12px] font-semibold px-2.5 py-1 rounded-full bg-tint text-accent border border-accent/20">
                {ROLE_LABELS[user?.role] || user?.role}
              </span>
            </div>
          </header>

          <main className="flex-1 p-6 overflow-y-auto">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}
