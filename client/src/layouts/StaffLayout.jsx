import { NavLink, Outlet } from 'react-router-dom';
import {
  BarChart3,
  Calculator,
  History,
  LayoutDashboard,
  LogOut,
  ScanLine,
  School,
  Settings2,
  Users,
  Utensils,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { can } from '../auth/permissions';
import { BrandMark, StatusChip } from '../components/ui';

const ALL_STAFF_NAV = [
  { to: '/admin', label: 'Campuses', icon: School, permission: 'campus.manage' },
  { to: '/admin/users', label: 'Users', icon: Users, permission: 'users.manage' },
  { to: '/admin/restaurants', label: 'Restaurants', icon: Utensils, permission: 'campus.manage' },
  { to: '/admin/audit', label: 'Audit log', icon: History, permission: 'users.manage' },
  { to: '/ops', label: 'Window board', icon: BarChart3, permission: 'ops.view' },
  { to: '/ops/simulator', label: 'Economics', icon: Calculator, permission: 'ops.view' },
  {
    to: '/warden',
    label: 'Tonight',
    icon: LayoutDashboard,
    permission: 'parcels.view',
    roles: ['warden', 'super_admin'],
  },
  {
    to: '/warden/settings',
    label: 'Settings',
    icon: Settings2,
    permission: 'window.configure',
    roles: ['warden', 'super_admin'],
  },
  { to: '/gate', label: 'Handoff', icon: ScanLine, permission: 'handoff.perform' },
];

const ROLE_LABELS = {
  super_admin: 'Super admin',
  ops: 'Swiggy ops',
  warden: 'Warden',
  gate_staff: 'Gate desk',
};

export function StaffLayout() {
  const { user, logout } = useAuth();

  const visibleNav = ALL_STAFF_NAV.filter((item) => {
    if (!can(user, item.permission)) return false;
    if (item.roles && !item.roles.includes(user?.role)) return false;
    return true;
  });

  return (
    <div className="min-h-screen bg-[#FAFBFB] flex flex-col md:flex-row">
      {/* Left Sidebar matching Campus-Gate-UI */}
      <aside className="w-full md:w-[226px] md:fixed md:inset-y-0 md:left-0 bg-white border-b md:border-b-0 md:border-r border-[#EEEEEE] px-4 py-4 md:py-6 flex flex-col justify-between z-20">
        <div>
          <BrandMark />
          <hr className="my-4 border-[#EAEBEC]" />
          <div className="text-[12px] font-medium text-muted px-2 mb-2">
            {ROLE_LABELS[user?.role] || user?.role}
          </div>

          <nav
            aria-label="Staff navigation"
            className="flex md:flex-col gap-1.5 overflow-x-auto no-scrollbar"
          >
            {visibleNav.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end
                className={({ isActive }) =>
                  `shrink-0 flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-[14px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#244F42] ${
                    isActive
                      ? 'bg-tint text-ink [&_svg]:text-accent'
                      : 'text-muted hover:text-ink hover:bg-[#F3F4F5]'
                  }`
                }
              >
                <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={1.9} aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </div>

        <button
          type="button"
          onClick={logout}
          className="hidden md:flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-line text-[14px] font-semibold text-ink hover:bg-[#F3F4F5] mt-6"
        >
          <LogOut className="w-4 h-4" aria-hidden="true" />
          Sign out
        </button>
      </aside>

      {/* Main Content Panel */}
      <div className="flex-1 md:ml-[226px] min-w-0 flex flex-col">
        <header className="min-h-[76px] bg-white border-b border-[#ECECEE] px-4 md:px-[4%] py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 text-[14px] font-semibold text-ink">
            <School className="w-[18px] h-[18px] text-ink shrink-0" aria-hidden="true" />
            <span>{user?.campusName || 'All Campuses (Cross-Campus)'}</span>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden sm:inline text-[13px] font-semibold text-muted">{user?.name}</span>
            <StatusChip color="green">{ROLE_LABELS[user?.role] || user?.role}</StatusChip>
            <button
              type="button"
              onClick={logout}
              aria-label="Sign out"
              className="md:hidden p-2 rounded-xl hover:bg-[#F3F4F5] text-ink"
            >
              <LogOut className="w-[18px] h-[18px]" aria-hidden="true" />
            </button>
          </div>
        </header>

        <main className="w-[92%] max-w-[1140px] mx-auto my-6 pb-24 flex-1">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
