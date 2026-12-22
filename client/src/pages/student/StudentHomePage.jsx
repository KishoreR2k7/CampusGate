import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { Heart, MapPin, Search, Sparkles, Star, Users, Utensils } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { http } from '../../api/http';
import { useAuth } from '../../context/AuthContext';
import {
  getFoodSpritePosition,
  readFavoriteIds,
  writeFavoriteIds,
} from '../../utils/foodSprites';
import {
  Badge,
  Card,
  CountdownPill,
  EmptyState,
  FillBar,
  Skeleton,
  StatusChip,
} from '../../components/ui';

function formatWindowClock(iso) {
  if (!iso) return '7:00 PM';
  return new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));
}

export function StudentHomePage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();

  const campusId = user?.campusId || 1;
  const [search, setSearch] = useState('');
  const [vegOnly, setVegOnly] = useState(false);
  const [favIds, setFavIds] = useState(() => readFavoriteIds());

  const { data: winSummary, isLoading: winLoading } = useQuery({
    queryKey: ['campus-next-window', campusId],
    queryFn: async () => (await http.get(`/campus/${campusId}/windows/next`)).data,
    refetchInterval: 15_000,
  });

  const { data: restData, isLoading: restLoading } = useQuery({
    queryKey: ['campus-restaurants', campusId, search, vegOnly],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (search.trim()) params.set('query', search.trim());
      if (vegOnly) params.set('vegOnly', 'true');
      return (await http.get(`/campus/${campusId}/restaurants?${params.toString()}`)).data;
    },
  });

  const restaurants = restData?.restaurants || [];
  const firstName = (user?.name || 'Student').split(' ')[0];
  const winObj = winSummary?.window;

  const toggleFavorite = (restaurantId) => {
    setFavIds((prev) => {
      const idNum = Number(restaurantId);
      const next = prev.includes(idNum)
        ? prev.filter((x) => x !== idNum)
        : [...prev, idNum];
      writeFavoriteIds(next);
      return next;
    });
  };

  return (
    <div className="p-4 space-y-5">
      {/* Greeting & Hostel Location */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-[23px] font-extrabold tracking-[-0.8px] text-ink leading-tight">
            {user?.language === 'ta' ? `வணக்கம், ${firstName}` : `Hi, ${firstName}`}
          </h1>
          <p className="text-[12px] text-muted mt-1 inline-flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5 text-ink shrink-0" aria-hidden="true" />
            <span className="truncate">
              {user?.campusName || 'BIT Sathy'} · {user?.hostelBlockName || 'Hostel'} · Room{' '}
              {user?.roomNo || '—'}
            </span>
          </p>
        </div>
        {(restData?.demoData || restData?.source === 'mock_fallback') && (
          <StatusChip color="green">Demo data</StatusChip>
        )}
      </div>

      {/* Warm Peach Hero Window Card with Masked Rider Art */}
      <section className="relative rounded-[19px] bg-hero overflow-hidden p-4 isolate">
        <img
          src="/rider.png"
          alt=""
          className="cg-hero-art-student absolute top-1 right-0 w-[50%] h-[136px] object-cover object-[62%_center] -z-10 pointer-events-none select-none opacity-90"
        />

        {winLoading ? (
          <div className="space-y-3 py-2">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-8 w-44" />
            <Skeleton className="h-2 w-full" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <div className="text-[11px] font-bold tracking-[1.4px] uppercase text-ink">
                {user?.language === 'ta' ? 'இன்றைய நேரம்' : "Tonight's window"}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="text-[28px] font-extrabold tracking-[-1.2px] leading-none text-ink">
                  {formatWindowClock(winObj?.startsAt)}
                </span>
                <CountdownPill windowData={winObj} compact />
              </div>
              <div className="mt-1.5 w-[52%] text-[12px] text-muted leading-snug">
                <CountdownPill
                  windowData={winObj}
                  className="!bg-transparent !border-0 !p-0 !text-[12px] !text-ink !font-medium !rounded-none"
                />
              </div>
            </div>

            <FillBar
              ordersCount={winSummary?.fill?.ordersCount || 0}
              target={winSummary?.fill?.target || 150}
              runsConfirmed={winSummary?.runsConfirmed || 0}
            />

            <div className="text-[12px] font-medium text-muted">{t('home.gateHint')}</div>
          </div>
        )}
      </section>

      {/* 3-Column Pastel Quick Actions */}
      <div className="grid grid-cols-3 gap-2">
        <Link
          to="/app/captain"
          className="rounded-[17px] bg-[#F2EFFF] p-2.5 flex flex-col items-center text-center gap-2 hover:-translate-y-0.5 hover:shadow-lift transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#244F42]"
        >
          <span className="w-11 h-11 rounded-[15px] bg-white/75 text-[#7046BC] grid place-items-center shrink-0">
            <Sparkles className="w-5 h-5" aria-hidden="true" />
          </span>
          <span className="text-[12px] font-bold text-ink leading-tight">
            {t('home.banners.captainTitle')}
          </span>
        </Link>

        <button
          type="button"
          onClick={() => navigate(restaurants[0] ? `/app/restaurant/${restaurants[0].id}` : '/app/home')}
          className="rounded-[17px] bg-[#FFF1E4] p-2.5 flex flex-col items-center text-center gap-2 hover:-translate-y-0.5 hover:shadow-lift transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#244F42]"
        >
          <span className="w-11 h-11 rounded-[15px] bg-white/75 text-[#A45128] grid place-items-center shrink-0">
            <Utensils className="w-5 h-5" aria-hidden="true" />
          </span>
          <span className="text-[12px] font-bold text-ink leading-tight">
            {t('home.banners.comboTitle')}
          </span>
        </button>

        <Link
          to="/app/squad"
          className="rounded-[17px] bg-[#E7F6EE] p-2.5 flex flex-col items-center text-center gap-2 hover:-translate-y-0.5 hover:shadow-lift transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#244F42]"
        >
          <span className="w-11 h-11 rounded-[15px] bg-white/75 text-[#217353] grid place-items-center shrink-0">
            <Users className="w-5 h-5" aria-hidden="true" />
          </span>
          <span className="text-[12px] font-bold text-ink leading-tight">
            {t('home.banners.squadTitle')}
          </span>
        </Link>
      </div>

      {/* Campus Kitchens Header + Search + Toggle */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[18px] font-bold tracking-[-0.5px] text-ink truncate">
            {t('home.restaurantsTitle')}
          </h2>

          <button
            type="button"
            onClick={() => setVegOnly((v) => !v)}
            aria-pressed={vegOnly}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-line bg-white text-[12px] font-semibold text-ink hover:bg-[#F3F4F5] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#244F42]"
          >
            <span className={`cg-toggle ${vegOnly ? 'on' : ''}`} aria-hidden="true">
              <span className="cg-toggle-knob" />
            </span>
            <span>{t('home.vegOnly')}</span>
          </button>
        </div>

        <div className="flex items-center gap-2 px-3 rounded-xl border border-line bg-white focus-within:ring-2 focus-within:ring-[#244F42]">
          <Search className="w-4 h-4 text-muted shrink-0" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('home.searchPlaceholder')}
            aria-label={t('home.searchPlaceholder')}
            className="w-full py-2.5 bg-transparent text-[14px] text-ink focus:outline-none"
          />
        </div>

        {/* Horizontal Restaurant Cards matching Campus-Gate-UI */}
        {restLoading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((k) => (
              <Card key={k} className="p-3 flex gap-3">
                <Skeleton className="w-24 h-24 rounded-xl shrink-0" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3 w-1/2" />
                  <Skeleton className="h-5 w-24" />
                </div>
              </Card>
            ))}
          </div>
        ) : restaurants.length === 0 ? (
          <EmptyState
            icon={Utensils}
            title={t('home.noRestaurants')}
            hint={t('home.noRestaurantsHint')}
          />
        ) : (
          <div className="space-y-3">
            {restaurants.map((r) => {
              const spritePos = getFoodSpritePosition(r);
              const isFav = favIds.includes(Number(r.id));
              return (
                <div key={r.id} className="relative group">
                  <Link
                    to={`/app/restaurant/${r.id}`}
                    className="flex rounded-[18px] border border-cardLine bg-white shadow-card hover:-translate-y-0.5 hover:shadow-lift overflow-hidden transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#244F42]"
                  >
                    <div
                      className="w-[33%] min-h-[108px] cg-food-sprite shrink-0 relative bg-hero"
                      style={{ backgroundPosition: spritePos }}
                      aria-hidden="true"
                    />

                    <div className="flex-1 min-w-0 p-3 flex flex-col justify-between gap-1.5">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-[14px] font-bold text-ink leading-snug truncate">
                            {r.name}
                          </h3>
                          <span className="inline-flex items-center gap-0.5 text-[12px] font-bold text-success shrink-0">
                            <Star className="w-3.5 h-3.5 fill-success text-success" aria-hidden="true" />
                            {Number(r.rating).toFixed(1)}
                          </span>
                        </div>
                        <p className="text-[12px] text-muted mt-0.5 truncate">
                          {r.cuisine} · {Number(r.distanceKm).toFixed(2)} km
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {r.inWindow ? (
                          <StatusChip color="green" className="!py-0.5 !px-2 !text-[11px]">
                            {t('home.inWindow')}
                          </StatusChip>
                        ) : (
                          <Badge tone="neutral" className="!py-0.5 !px-2 !text-[11px]">
                            {t('home.outsideWindow')}
                          </Badge>
                        )}
                        {r.vegOnly && (
                          <Badge tone="success" className="!py-0.5 !px-2 !text-[11px]">
                            {t('menu.veg')}
                          </Badge>
                        )}
                      </div>
                    </div>
                  </Link>

                  <button
                    type="button"
                    onClick={() => toggleFavorite(r.id)}
                    aria-label={`Save ${r.name}`}
                    className={`absolute top-2 left-2 w-8 h-8 rounded-full grid place-items-center shadow-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#244F42] ${
                      isFav
                        ? 'bg-[#FFE3EB] text-[#A92F47]'
                        : 'bg-white/95 text-muted hover:text-ink'
                    }`}
                  >
                    <Heart
                      className={`w-4 h-4 ${isFav ? 'fill-[#A92F47]' : ''}`}
                      aria-hidden="true"
                    />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
