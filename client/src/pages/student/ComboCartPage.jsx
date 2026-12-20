import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, Minus, Plus, ShoppingBag, Sparkles, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { http } from '../../api/http';
import { getCartSummary, useCartStore } from '../../store/cartStore';
import { Badge, Button, Card, EmptyState, PriceText, Skeleton } from '../../components/ui';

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
      <div className="p-4">
        <EmptyState
          icon={ShoppingBag}
          title={t('cart.emptyTitle')}
          hint={t('cart.emptyHint')}
          action={
            <Button onClick={() => navigate('/app/home')}>{t('cart.browseBtn')}</Button>
          }
        />
      </div>
    );
  }

  // Group items by restaurant card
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
  const budgetRatio = activeQuote ? Math.min(100, Math.round((activeQuote.total / Math.max(1, budget)) * 100)) : 0;
  const budgetExceeded = Boolean(activeQuote && activeQuote.total > budget);
  const switchSavings =
    comboQuote && windowQuote ? Math.round(comboQuote.deliveryFee) : 60;

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-[20px] font-bold text-ink">{t('cart.title')}</h1>
          <div className="text-[12px] text-muted">
            {totalItems} items • {distinctRestaurants}/3 restaurants
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={clearCart}>
          <Trash2 className="w-3.5 h-3.5" />
          Clear
        </Button>
      </div>

      {/* Grouped Restaurant Cards */}
      <div className="space-y-3">
        {Object.values(grouped).map((group, idx) => (
          <Card key={group.restaurantId} className="overflow-hidden">
            <div className="px-3.5 py-2 bg-[#F6F7F9] border-b border-line flex items-center justify-between">
              <span className="text-[13px] font-bold text-ink">
                Leg {idx + 1}: {group.restaurantName}
              </span>
              <Badge tone="neutral">1 parcel</Badge>
            </div>
            <div className="divide-y divide-line">
              {group.items.map((it) => (
                <div key={it.itemId} className="p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[14px] font-medium text-ink truncate">{it.name}</div>
                    <PriceText value={it.price * it.qty} className="text-[13px]" />
                  </div>
                  <div className="inline-flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => decrement(it.itemId)}
                      aria-label={`Decrease ${it.name}`}
                      className="w-7 h-7 rounded-lg border border-line bg-white flex items-center justify-center hover:border-accent"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-[13px] font-bold w-4 text-center">{it.qty}</span>
                    <button
                      type="button"
                      onClick={() => increment(it.itemId)}
                      aria-label={`Increase ${it.name}`}
                      className="w-7 h-7 rounded-lg border border-line bg-white flex items-center justify-center hover:border-accent"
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

      {/* Mode Switch */}
      <Card className="p-3 space-y-2.5">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setMode('window')}
            className={`p-2.5 rounded-xl border text-left transition-colors ${
              mode === 'window'
                ? 'border-accent bg-tint/70'
                : 'border-line bg-white hover:border-accent/50'
            }`}
          >
            <div className="text-[13px] font-bold text-ink">{t('cart.modeWindow')}</div>
            <div className="text-[12px] text-success font-semibold mt-0.5">
              Rs 0 delivery • -Rs {windowQuote?.discount ?? 10}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setMode('combo_run')}
            className={`p-2.5 rounded-xl border text-left transition-colors ${
              mode === 'combo_run'
                ? 'border-accent bg-tint/70'
                : 'border-line bg-white hover:border-accent/50'
            }`}
          >
            <div className="text-[13px] font-bold text-ink">{t('cart.modeCombo')}</div>
            <div className="text-[12px] text-muted mt-0.5">
              {comboQuote ? `Rs ${comboQuote.deliveryFee} delivery` : '1.5 km check'}
            </div>
          </button>
        </div>

        {mode === 'combo_run' && (
          <div className="p-2.5 rounded-xl bg-tint border border-accent/25 flex items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-accentText">
              {t('cart.windowNudge', { amount: switchSavings })}
            </span>
            <Button size="sm" onClick={() => setMode('window')}>
              {t('cart.switchBtn')}
            </Button>
          </div>
        )}

        {(quoteErrorMsg || (activeQuote && !activeQuote.eligible)) && (
          <div className="p-3 rounded-xl bg-amber-50 border border-warning/30 text-warningText text-[12px] space-y-2">
            <div className="flex items-start gap-2 font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{quoteErrorMsg || activeQuote?.reasons?.[0]}</span>
            </div>

            {alternatives.length > 0 && (
              <div className="space-y-1.5 pt-1 border-t border-warning/20">
                <div className="text-[11px] font-bold text-ink">
                  {t('cart.nearbyAlternatives')}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {alternatives.map((alt) => (
                    <Link
                      key={alt.id}
                      to={`/app/restaurant/${alt.id}`}
                      className="px-2.5 py-1 rounded-lg bg-white border border-line text-[11px] font-semibold text-accentText hover:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      {alt.name} ({Number(alt.distanceKm).toFixed(1)} km)
                    </Link>
                  ))}
                  <Link
                    to="/app/captain"
                    className="px-2.5 py-1 rounded-lg bg-tint border border-accent/25 text-[11px] font-semibold text-accentText hover:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    {t('home.banners.captainTitle')}
                  </Link>
                </div>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Budget Meter */}
      <Card className="p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[14px] font-semibold text-ink">{t('cart.budgetTitle')}</span>
          <div className="flex items-center gap-1.5 text-[13px]">
            <span className="text-muted">Rs</span>
            <input
              type="number"
              min={50}
              max={2000}
              step={10}
              value={budget}
              onChange={(e) => setBudget(Math.max(1, Number(e.target.value)))}
              aria-label="Budget in Rupees"
              className="w-20 px-2 py-1 rounded-lg border border-line text-right font-semibold text-ink focus:outline-none focus:border-accent"
            />
          </div>
        </div>

        <div className="h-2 w-full rounded-full bg-[#ECEEF2] overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${
              budgetExceeded ? 'bg-warning' : 'bg-success'
            }`}
            style={{ width: `${Math.max(5, budgetRatio)}%` }}
          />
        </div>

        {budgetExceeded && (
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[12px] font-semibold text-warningText">
              Over budget by <PriceText value={activeQuote.total - budget} className="text-warningText" />
            </span>
            <Link
              to={`/app/captain?budget=${budget}`}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 border border-warning/30 text-warningText text-[12px] font-semibold hover:bg-tint focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              {t('cart.budgetAskCaptain')}
            </Link>
          </div>
        )}
      </Card>

      {/* Fee Breakdown Table */}
      <Card className="p-3.5 space-y-2">
        {quoteLoading || !activeQuote ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-5 w-1/2" />
          </div>
        ) : (
          <>
            <div className="space-y-1.5 text-[13px]">
              <div className="flex justify-between text-muted">
                <span>{t('cart.subtotal')}</span>
                <PriceText value={activeQuote.subtotal} />
              </div>
              <div className="flex justify-between text-muted">
                <span>{t('cart.deliveryFee')}</span>
                <span className={activeQuote.deliveryFee === 0 ? 'text-success font-semibold' : 'text-ink font-semibold'}>
                  {activeQuote.deliveryFee === 0 ? 'Rs 0 (FREE)' : `Rs ${activeQuote.deliveryFee}`}
                </span>
              </div>
              <div className="flex justify-between text-muted">
                <span>{t('cart.platformFee')}</span>
                <PriceText value={activeQuote.platformFee} />
              </div>
              {activeQuote.discount > 0 && (
                <div className="flex justify-between text-success font-semibold">
                  <span>{t('cart.discount')}</span>
                  <span>- Rs {activeQuote.discount}</span>
                </div>
              )}
              <div className="pt-2 border-t border-line flex justify-between text-[16px] font-bold text-ink">
                <span>{t('cart.total')}</span>
                <PriceText value={activeQuote.total} className="text-[16px]" />
              </div>
            </div>

            {activeQuote.savingsVsSeparate > 0 && (
              <div className="p-2 rounded-lg bg-emerald-50 border border-success/20 text-success text-[12px] font-semibold text-center">
                {t('cart.savings', { amount: Math.round(activeQuote.savingsVsSeparate) })}
              </div>
            )}

            <Button
              className="w-full mt-2"
              disabled={!activeQuote.eligible}
              onClick={() => navigate(`/app/checkout?mode=${mode}`)}
            >
              {t('cart.proceedCheckout')}
            </Button>
          </>
        )}
      </Card>
    </div>
  );
}
