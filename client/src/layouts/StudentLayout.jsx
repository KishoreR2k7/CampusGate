import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Home, LogOut, MapPin, ShoppingBag, Sparkles, User } from 'lucide-react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { http } from '../api/http';
import { useAuth } from '../context/AuthContext';
import { getCartSummary, useCartStore } from '../store/cartStore';
import { BrandMark } from '../components/ui';
import { FloatingCartBar } from '../components/FloatingCartBar';
import { ActiveSquadSyncBar } from '../components/ActiveSquadSyncBar';

export function StudentLayout() {
  const { t } = useTranslation();
  const { user, updateUserSession, logout } = useAuth();
  const location = useLocation();
  const items = useCartStore((s) => s.items);
  const { totalItems } = getCartSummary(items);

  const langMut = useMutation({
    mutationFn: async (nextLang) => {
      const res = await http.patch('/me/profile', { language: nextLang });
      return res.data;
    },
    onSuccess: (data) => {
      updateUserSession({ user: data.user, accessToken: data.accessToken });
    },
  });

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
    location.pathname.startsWith('/app/squad') ||
    location.pathname.startsWith('/app/checkout');

  const isTamil = user?.language === 'ta';

  return (
    <div className="min-h-screen bg-canvas flex justify-center items-start">
      {/* Centered 390px phone container matching Campus-Gate-UI ui.css */}
      <div className="w-full max-w-[390px] min-h-[100dvh] bg-white flex flex-col relative shadow-phone pb-[76px]">
        <header className="sticky top-0 z-20 h-[72px] bg-white border-b border-[#ECECEE] px-4 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <BrandMark compact subtitle={user?.campusName || 'BIT Sathy'} />
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => langMut.mutate(isTamil ? 'en' : 'ta')}
              disabled={langMut.isPending}
              aria-label="Change language"
              className="px-2.5 py-1.5 rounded-xl text-[12px] font-semibold text-ink hover:bg-[#F3F4F5] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#244F42]"
            >
              {isTamil ? 'EN' : 'தமிழ்'}
            </button>
            <button
              type="button"
              onClick={logout}
              aria-label={t('common.signOut')}
              title={t('common.signOut')}
              className="p-2 rounded-xl text-ink hover:bg-[#F3F4F5] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#244F42]"
            >
              <LogOut className="w-[18px] h-[18px]" aria-hidden="true" />
            </button>
          </div>
        </header>

        <ActiveSquadSyncBar />

        <main className={`flex-1 ${totalItems > 0 && !hideFloatingBar ? 'pb-16' : 'pb-6'}`}>
          <Outlet />
        </main>

        {!hideFloatingBar && <FloatingCartBar />}

        <nav
          aria-label="Student bottom navigation"
          className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[390px] z-30 bg-white border-t border-[#EEEEEE] px-1 py-1.5 grid grid-cols-5"
        >
          {navItems.map(({ to, label, icon: Icon, badge }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center py-1.5 rounded-xl transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#244F42] ${
                  isActive
                    ? 'bg-tint text-ink font-semibold [&_svg]:text-accent'
                    : 'text-muted hover:text-ink hover:bg-[#F3F4F5]'
                }`
              }
            >
              <div className="relative">
                <Icon className="w-5 h-5" strokeWidth={1.9} aria-hidden="true" />
                {badge !== undefined && badge > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[17px] h-[17px] px-1 rounded-full bg-dark text-white text-[10px] font-bold flex items-center justify-center">
                    {badge}
                  </span>
                )}
              </div>
              <span className="text-[11px] mt-1 font-semibold truncate max-w-full">{label}</span>
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
  );
}
