import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { Layers, MapPin, Search, Sparkles, Star, Users, Utensils } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { http } from '../../api/http';
import { useAuth } from '../../context/AuthContext';
import {
  Badge,
  Card,
  CountdownPill,
  EmptyState,
  FillBar,
  Skeleton,
} from '../../components/ui';

export function StudentHomePage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();

  const campusId = user?.campusId || 1;
  const [search, setSearch] = useState('');
  const [vegOnly, setVegOnly] = useState(false);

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

  return (
    <div className="p-4 space-y-4">
      {/* Live Countdown + FillBar */}
      <Card className="p-3.5 space-y-3 bg-tint/50 border-accent/20">
        {winLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-7 w-full rounded-full" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        ) : (
          <>
            <CountdownPill windowData={winSummary?.window} className="w-full justify-center" />
            <FillBar
              ordersCount={winSummary?.fill?.ordersCount || 0}
              target={winSummary?.fill?.target || 150}
              runsConfirmed={winSummary?.runsConfirmed || 0}
            />
            <div className="text-[12px] text-muted">{t('home.gateHint')}</div>
          </>
        )}
      </Card>

      {/* Feature Banner Cards */}
      <div className="grid grid-cols-3 gap-2">
        <Link
          to="/app/captain"
          className="p-2.5 rounded-xl border border-line bg-white hover:border-accent transition-colors space-y-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <div className="w-7 h-7 rounded-lg bg-tint text-accent flex items-center justify-center">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="text-[12px] font-bold text-ink leading-tight">
            {t('home.banners.captainTitle')}
          </div>
          <div className="text-[11px] text-muted leading-snug">
            {t('home.banners.captainDesc')}
          </div>
        </Link>

        <button
          type="button"
          onClick={() => navigate(restaurants[0] ? `/app/restaurant/${restaurants[0].id}` : '/app/home')}
          className="text-left p-2.5 rounded-xl border border-line bg-white hover:border-accent transition-colors space-y-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <div className="w-7 h-7 rounded-lg bg-tint text-accent flex items-center justify-center">
            <Layers className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="text-[12px] font-bold text-ink leading-tight">
            {t('home.banners.comboTitle')}
          </div>
          <div className="text-[11px] text-muted leading-snug">
            {t('home.banners.comboDesc')}
          </div>
        </button>

        <Link
          to="/app/squad"
          className="p-2.5 rounded-xl border border-line bg-white hover:border-accent transition-colors space-y-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <div className="w-7 h-7 rounded-lg bg-tint text-accent flex items-center justify-center">
            <Users className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="text-[12px] font-bold text-ink leading-tight">
            {t('home.banners.squadTitle')}
          </div>
          <div className="text-[11px] text-muted leading-snug">
            {t('home.banners.squadDesc')}
          </div>
        </Link>
      </div>

      {/* Search & Veg Filter */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-[16px] font-bold text-ink truncate">{t('home.restaurantsTitle')}</h1>
            {(restData?.demoData || restData?.source === 'mock_fallback') && (
              <Badge tone="warning" className="text-[10px] shrink-0">
                Demo data
              </Badge>
            )}
          </div>
          <button
            type="button"
            onClick={() => setVegOnly((v) => !v)}
            aria-pressed={vegOnly}
            className={`px-3 py-1 rounded-full border text-[12px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              vegOnly
                ? 'bg-emerald-50 border-success text-success'
                : 'bg-white border-line text-muted'
            }`}
          >
            {t('home.vegOnly')} {vegOnly ? '✓' : ''}
          </button>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-muted absolute left-3 top-2.5" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('home.searchPlaceholder')}
            aria-label={t('home.searchPlaceholder')}
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-line bg-white text-[14px] focus:outline-none focus:border-accent"
          />
        </div>

        {/* Restaurant List */}
        {restLoading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((k) => (
              <Card key={k} className="p-3 flex gap-3">
                <Skeleton className="w-20 h-20 rounded-xl shrink-0" />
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
          <div className="space-y-2.5">
            {restaurants.map((r) => (
              <Link
                key={r.id}
                to={`/app/restaurant/${r.id}`}
                className="block rounded-xl border border-line bg-white hover:border-accent transition-colors p-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <div className="flex gap-3">
                  <img
                    src={r.imageUrl}
                    alt={r.name}
                    className="w-20 h-20 rounded-xl object-cover border border-line shrink-0 bg-tint"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="text-[14px] font-bold text-ink leading-snug truncate">
                        {r.name}
                      </h2>
                      <span className="inline-flex items-center gap-0.5 text-[12px] font-semibold text-ink shrink-0">
                        <Star className="w-3.5 h-3.5 text-accent fill-accent" aria-hidden="true" />
                        {Number(r.rating).toFixed(1)}
                      </span>
                    </div>

                    <div className="text-[12px] text-muted truncate">{r.cuisine}</div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="inline-flex items-center gap-1 text-[12px] text-muted mr-1">
                        <MapPin className="w-3 h-3 text-accent" aria-hidden="true" />
                        {Number(r.distanceKm).toFixed(2)} km
                      </span>

                      {r.inWindow ? (
                        <Badge tone="accent">{t('home.inWindow')}</Badge>
                      ) : (
                        <Badge tone="neutral">{t('home.outsideWindow')}</Badge>
                      )}

                      {r.vegOnly && <Badge tone="success">{t('menu.veg')}</Badge>}
                    </div>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
