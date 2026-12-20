import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Home, Sparkles, ShoppingBag, MapPin, User } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { getCartSummary, useCartStore } from '../store/cartStore';
import { FloatingCartBar } from '../components/FloatingCartBar';
import { ActiveSquadSyncBar } from '../components/ActiveSquadSyncBar';

export function StudentLayout() {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const location = useLocation();
  const items = useCartStore((s) => s.items);
  const { totalItems } = getCartSummary(items);

  if (user && !user.verifiedStudent && location.pathname !== '/app/verify') {
    return <Navigate to="/app/verify" replace />;
  }

  const navItems = [
    { to: '/app/home', label: t('nav.home'), icon: Home },
    { to: '/app/captain', label: t('nav.captain'), icon: Sparkles },
    { to: '/app/cart', label: t('nav.cart'), icon: ShoppingBag, badge: totalItems },
    { to: '/app/track', label: t('nav.track'), icon: MapPin },
    { to: '/app/profile', label: t('nav.profile'), icon: User },
  ];

  const hideFloatingBar =
    location.pathname.startsWith('/app/cart') ||
    location.pathname.startsWith('/app/verify') ||
    location.pathname.startsWith('/app/captain') ||
    location.pathname.startsWith('/app/squad');

  return (
    <div className="min-h-screen bg-[#E2E6EB] flex justify-center items-start md:py-4">
      {/* 390px centered mobile frame (polished for 1920x1080 screen recording) */}
      <div className="w-full max-w-[390px] min-h-screen md:min-h-[calc(100vh-2rem)] md:rounded-3xl bg-white border border-line flex flex-col relative shadow-md overflow-hidden">
        <header className="sticky top-0 z-20 bg-white border-b border-line px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-accentSolid flex items-center justify-center text-white font-bold text-[12px]">
              CG
            </div>
            <div>
              <div className="text-[14px] font-bold text-ink leading-tight">
                {t('common.appName')}
              </div>
              <div className="text-[12px] text-muted">
                {user?.campusName || 'BIT Sathy'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={logout}
            className="text-[12px] font-semibold text-muted hover:text-accentText rounded px-1.5 py-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {t('common.signOut')}
          </button>
        </header>

        <ActiveSquadSyncBar />

        <main className={`flex-1 overflow-y-auto ${totalItems > 0 && !hideFloatingBar ? 'pb-20' : 'pb-6'}`}>
          <Outlet />
        </main>

        {!hideFloatingBar && <FloatingCartBar />}

        <nav
          aria-label="Student bottom navigation"
          className="sticky bottom-0 w-full z-30 bg-white border-t border-line px-2 py-1.5 grid grid-cols-5"
        >
          {navItems.map(({ to, label, icon: Icon, badge }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center py-1 rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  isActive ? 'text-accentText bg-tint' : 'text-muted hover:text-ink'
                }`
              }
            >
              <div className="relative">
                <Icon className="w-5 h-5" aria-hidden="true" />
                {badge !== undefined && badge > 0 && (
                  <span className="absolute -top-1.5 -right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-accentSolid text-white text-[10px] font-bold flex items-center justify-center">
                    {badge}
                  </span>
                )}
              </div>
              <span className="text-[12px] mt-0.5 font-medium truncate max-w-full">{label}</span>
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
  );
}
