import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, ChevronLeft, Minus, Plus, ShoppingBag, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { http } from '../../api/http';
import { getCartSummary, useCartStore } from '../../store/cartStore';
import { Badge, Button, Card, EmptyState, PriceText, Skeleton, StatusChip } from '../../components/ui';

export function ComboCartPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const items = useCartStore((s) => s.items);
  const increment = useCartStore((s) => s.increment);
  const decrement = useCartStore((s) => s.decrement);
  const clearCart = useCartStore((s) => s.clearCart);

  const [mode, setMode] = useState('window');
  const [budget, setBudget] = useState(180);

  const { totalItems, distinctRestaurants } = getCartSummary(items);

  const { data: quoteData, isLoading: quoteLoading, error: quoteError } = useQuery({
    queryKey: ['combo-quote', items],
    enabled: items.length > 0,
    queryFn: async () => {
      const payload = {
        items: items.map((it) => ({
          restaurantId: it.restaurantId,
          itemId: it.itemId,
          qty: it.qty,
        })),
      };
      return (await http.post('/cart/combo/quote', payload)).data;
    },
  });

  if (totalItems === 0) {
    return (
      <div className="p-4 space-y-4">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate('/app/home')}
            aria-label={t('common.back')}
            className="w-10 h-10 rounded-xl border border-line bg-white hover:bg-[#F3F4F5] grid place-items-center"
          >
            <ChevronLeft className="w-5 h-5 text-ink" />
          </button>
          <h1 className="text-[22px] font-extrabold tracking-[-0.6px] text-ink">
            {t('cart.title')}
          </h1>
        </div>

        <EmptyState
          icon={ShoppingBag}
          title={t('cart.emptyTitle')}
          hint={t('cart.emptyHint')}
          action={<Button onClick={() => navigate('/app/home')}>{t('cart.browseBtn')}</Button>}
        />
      </div>
    );
  }

  const grouped = items.reduce((acc, it) => {
    const key = it.restaurantId;
    if (!acc[key]) {
      acc[key] = {
        restaurantId: it.restaurantId,
        restaurantName: it.restaurantName || `Kitchen #${it.restaurantId}`,
        items: [],
      };
    }
    acc[key].items.push(it);
    return acc;
  }, {});

  const quoteErrorMsg = quoteError?.response?.data?.error?.message;
  const quoteErrorAlternatives = quoteError?.response?.data?.error?.details?.alternatives || [];
  const alternatives =
    quoteData?.alternatives?.length > 0 ? quoteData.alternatives : quoteErrorAlternatives;

  const activeQuote = quoteData?.[mode];
  const comboQuote = quoteData?.combo_run;
  const windowQuote = quoteData?.window;
  const budgetRatio = activeQuote
    ? Math.min(100, Math.round((activeQuote.total / Math.max(1, budget)) * 100))
    : 0;
  const budgetExceeded = Boolean(activeQuote && activeQuote.total > budget);
  const switchSavings =
    comboQuote && windowQuote ? Math.round(comboQuote.deliveryFee) : 60;

  return (
    <div className="p-4 space-y-4">
      {/* Header matching Campus-Gate-UI */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => navigate('/app/home')}
            aria-label={t('common.back')}
            className="w-10 h-10 rounded-xl border border-line bg-white hover:bg-[#F3F4F5] grid place-items-center shrink-0"
          >
            <ChevronLeft className="w-5 h-5 text-ink" />
          </button>
          <div>
            <h1 className="text-[22px] font-extrabold tracking-[-0.6px] text-ink">
              {t('cart.title')}
            </h1>
            <p className="text-[12px] text-muted">
              {totalItems} items · {distinctRestaurants}/3 restaurants
            </p>
          </div>
        </div>
        <Button variant="secondary" size="sm" onClick={clearCart}>
          Clear
        </Button>
      </div>

      {/* Mode Switch (Dark active pill matching Campus-Gate-UI) */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => setMode('window')}
          className={`p-3 rounded-[14px] text-left transition-all border ${
            mode === 'window'
              ? 'bg-dark text-white border-dark'
              : 'bg-white text-ink border-line hover:bg-[#F3F4F5]'
          }`}
        >
          <div className="text-[13px] font-bold">{t('cart.modeWindow')}</div>
          <div
            className={`text-[12px] mt-0.5 font-semibold ${
              mode === 'window' ? 'text-emerald-300' : 'text-success'
            }`}
          >
            Rs 0 delivery · -Rs {windowQuote?.discount ?? 10}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setMode('combo_run')}
          className={`p-3 rounded-[14px] text-left transition-all border ${
            mode === 'combo_run'
              ? 'bg-dark text-white border-dark'
              : 'bg-white text-ink border-line hover:bg-[#F3F4F5]'
          }`}
        >
          <div className="text-[13px] font-bold">{t('cart.modeCombo')}</div>
          <div
            className={`text-[12px] mt-0.5 font-medium ${
              mode === 'combo_run' ? 'text-gray-300' : 'text-muted'
            }`}
          >
            {comboQuote ? `Rs ${comboQuote.deliveryFee} delivery` : '1.5 km check'}
          </div>
        </button>
      </div>

      {mode === 'combo_run' && (
        <div className="p-3.5 rounded-[14px] bg-tint flex items-center justify-between gap-2">
          <span className="text-[13px] font-semibold text-ink">
            {t('cart.windowNudge', { amount: switchSavings })}
          </span>
          <Button size="sm" onClick={() => setMode('window')}>
            {t('cart.switchBtn')}
          </Button>
        </div>
      )}

      {(quoteErrorMsg || (activeQuote && !activeQuote.eligible)) && (
        <div className="p-3.5 rounded-[14px] bg-waitSoft text-warningText text-[12px] space-y-2.5">
          <div className="flex items-start gap-2 font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{quoteErrorMsg || activeQuote?.reasons?.[0]}</span>
          </div>

          {alternatives.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-warning/20">
              <div className="text-[11px] font-bold text-ink">{t('cart.nearbyAlternatives')}</div>
              <div className="flex flex-wrap gap-1.5">
                {alternatives.map((alt) => (
                  <Link
                    key={alt.id}
                    to={`/app/restaurant/${alt.id}`}
                    className="px-2.5 py-1 rounded-xl bg-white border border-line text-[11px] font-semibold text-ink hover:border-accent"
                  >
                    {alt.name} ({Number(alt.distanceKm).toFixed(1)} km)
                  </Link>
                ))}
                <Link
                  to="/app/captain"
                  className="px-2.5 py-1 rounded-xl bg-tint border border-accent/25 text-[11px] font-semibold text-accentText"
                >
                  {t('home.banners.captainTitle')}
                </Link>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Grouped Restaurant Leg Cards */}
      <div className="space-y-3">
        {Object.values(grouped).map((group, idx) => (
          <Card key={group.restaurantId} className="p-4 space-y-2">
            <div className="flex items-center justify-between gap-2 pb-1">
              <h3 className="text-[16px] font-bold text-ink truncate">
                Leg {idx + 1}: {group.restaurantName}
              </h3>
              <Badge tone="neutral">1 parcel</Badge>
            </div>
            <div className="divide-y divide-[#EEEEEE]">
              {group.items.map((it) => (
                <div key={it.itemId} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[14px] font-medium text-ink truncate">{it.name}</div>
                    <PriceText value={it.price * it.qty} className="text-[14px] font-bold" />
                  </div>
                  <div className="inline-flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => decrement(it.itemId)}
                      aria-label={`Decrease ${it.name}`}
                      className="w-8 h-8 rounded-xl border border-line bg-white flex items-center justify-center hover:bg-[#F3F4F5]"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-[14px] font-bold w-4 text-center">{it.qty}</span>
                    <button
                      type="button"
                      onClick={() => increment(it.itemId)}
                      aria-label={`Increase ${it.name}`}
                      className="w-8 h-8 rounded-xl bg-accentSolid text-white flex items-center justify-center hover:bg-accentHover"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        ))}
      </div>

      {/* Fee Breakdown Card matching Campus-Gate-UI */}
      <Card className="p-4 space-y-3">
        <h3 className="text-[16px] font-bold text-ink">Price details</h3>
        {quoteLoading || !activeQuote ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-5 w-1/2" />
          </div>
        ) : (
          <div className="space-y-2 text-[14px]">
            <div className="flex justify-between text-ink">
              <span className="text-muted">{t('cart.subtotal')}</span>
              <PriceText value={activeQuote.subtotal} />
            </div>
            <div className="flex justify-between">
              <span className="text-muted">{t('cart.deliveryFee')}</span>
              <span className={activeQuote.deliveryFee === 0 ? 'text-success font-bold' : 'text-ink font-bold'}>
                {activeQuote.deliveryFee === 0 ? 'Rs 0 (FREE)' : `Rs ${activeQuote.deliveryFee}`}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">{t('cart.platformFee')}</span>
              <PriceText value={activeQuote.platformFee} />
            </div>
            {activeQuote.discount > 0 && (
              <div className="flex justify-between text-success font-semibold">
                <span>{t('cart.discount')}</span>
                <span>−Rs {activeQuote.discount}</span>
              </div>
            )}
            <hr className="border-[#EAEBEC]" />
            <div className="flex justify-between items-center text-[18px] font-extrabold text-ink">
              <span>{t('cart.total')}</span>
              <PriceText value={activeQuote.total} className="text-[18px]" />
            </div>

            {activeQuote.savingsVsSeparate > 0 && (
              <div className="text-[13px] font-bold text-success pt-0.5">
                {t('cart.savings', { amount: Math.round(activeQuote.savingsVsSeparate) })}
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Budget Meter + Range Slider + Ask Captain Cheaper Swap */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-[14px] font-bold text-ink">{t('cart.budgetTitle')} · Rs</span>
            <input
              type="number"
              min={50}
              max={2000}
              step={10}
              value={budget}
              onChange={(e) => setBudget(Math.max(1, Number(e.target.value)))}
              aria-label="Budget in Rupees"
              className="w-20 px-2.5 py-1 rounded-xl border border-line text-right font-bold text-[14px] text-ink bg-white focus:outline-none focus:ring-2 focus:ring-[#244F42]"
            />
          </div>

          {activeQuote && (
            <StatusChip color={budgetExceeded ? 'amber' : 'green'}>
              {budgetExceeded ? (
                <span>
                  Over budget by <PriceText value={activeQuote.total - budget} />
                </span>
              ) : (
                'Fits budget'
              )}
            </StatusChip>
          )}
        </div>

        <div className="h-2 w-full rounded-full bg-black/[0.08] overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${
              budgetExceeded ? 'bg-warning' : 'bg-success'
            }`}
            style={{ width: `${Math.max(5, budgetRatio)}%` }}
          />
        </div>

        <input
          type="range"
          aria-label="Adjust budget slider"
          min={50}
          max={1000}
          step={5}
          value={Math.min(1000, Math.max(50, budget))}
          onChange={(e) => setBudget(Number(e.target.value))}
          className="w-full accent-success cursor-pointer"
        />

        {budgetExceeded && (
          <Link
            to={`/app/captain?budget=${budget}`}
            className="w-full inline-flex items-center justify-center gap-2 p-3 rounded-[14px] bg-tint text-[13px] font-bold text-ink hover:brightness-95"
          >
            <Sparkles className="w-4 h-4 text-accent" aria-hidden="true" />
            {t('cart.budgetAskCaptain')}
          </Link>
        )}
      </Card>

      {activeQuote && (
        <Button
          className="w-full"
          disabled={!activeQuote.eligible}
          onClick={() => navigate(`/app/checkout?mode=${mode}`)}
        >
          {t('cart.proceedCheckout')} · Rs {activeQuote.total}
        </Button>
      )}
    </div>
  );
}
