import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, ChevronLeft, Clock, Info, Loader2, ShieldCheck, Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { http } from '../../api/http';
import { useAuth } from '../../context/AuthContext';
import { getCartSummary, useCartStore } from '../../store/cartStore';
import { Button, Card, PriceText, Sheet, Skeleton, StatusChip, useToast } from '../../components/ui';

function formatSlotTime(iso) {
  return new Intl.DateTimeFormat('en-IN', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));
}

export function CheckoutPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const initialMode = searchParams.get('mode') === 'combo_run' ? 'combo_run' : 'window';
  const [mode, setMode] = useState(initialMode);
  const [selectedSlotId, setSelectedSlotId] = useState(null);
  const [upiSheetOpen, setUpiSheetOpen] = useState(false);
  const [upiApp, setUpiApp] = useState('GPay • karthik@okaxis');
  const [simulatingSpinner, setSimulatingSpinner] = useState(false);
  const [createdOrder, setCreatedOrder] = useState(null);
  const [cutoffSuggestion, setCutoffSuggestion] = useState(null);

  const items = useCartStore((s) => s.items);
  const clearCart = useCartStore((s) => s.clearCart);
  const { totalItems } = getCartSummary(items);
  const campusId = user?.campusId || 1;

  const { data: slotsData, isLoading: slotsLoading } = useQuery({
    queryKey: ['campus-window-slots', campusId],
    enabled: mode === 'window',
    queryFn: async () => (await http.get(`/campus/${campusId}/windows/slots`)).data,
  });

  const { data: quoteData } = useQuery({
    queryKey: ['checkout-quote', items],
    enabled: items.length > 0,
    queryFn: async () =>
      (
        await http.post('/cart/combo/quote', {
          items: items.map((it) => ({
            restaurantId: it.restaurantId,
            itemId: it.itemId,
            qty: it.qty,
          })),
        })
      ).data,
  });

  const slots = slotsData?.slots || [];

  useEffect(() => {
    if (mode === 'window' && !selectedSlotId && slots.length > 0) {
      const firstEligible = slots.find((s) => s.eligible);
      if (firstEligible) setSelectedSlotId(firstEligible.id);
    }
  }, [mode, slots, selectedSlotId]);

  const placeOrderMut = useMutation({
    mutationFn: async () => {
      const res = await http.post('/orders', {
        mode,
        windowInstanceId: mode === 'window' ? selectedSlotId : undefined,
        paymentMethod: 'upi_simulated',
        items: items.map((it) => ({
          restaurantId: it.restaurantId,
          itemId: it.itemId,
          qty: it.qty,
        })),
      });
      return res.data;
    },
    onSuccess: (data) => {
      setCreatedOrder(data.order);
      clearCart();
      showToast(t('checkout.successTitle'), 'success');
    },
    onError: (err) => {
      setUpiSheetOpen(false);
      const errData = err?.response?.data?.error;
      if (errData?.code === 'WINDOW_CUTOFF_PASSED') {
        setCutoffSuggestion({
          message: errData.message,
          nextWindow: errData.details?.nextWindow || null,
        });
      }
      showToast(errData?.message || 'Could not place order', 'error');
    },
  });

  const handleConfirmUpi = async () => {
    setSimulatingSpinner(true);
    await new Promise((r) => setTimeout(r, 2000));
    setSimulatingSpinner(false);
    placeOrderMut.mutate();
  };

  if (createdOrder) {
    return (
      <div className="p-4 space-y-4">
        <Card className="p-5 text-center space-y-3 bg-successSoft/70 border-success/25">
          <CheckCircle2 className="w-11 h-11 text-success mx-auto" aria-hidden="true" />
          <h1 className="text-[22px] font-extrabold text-ink">{t('checkout.successTitle')}</h1>
          <div className="text-[13px] text-muted">
            Order #{createdOrder.id} • {createdOrder.legsCount} parcel leg(s) • {createdOrder.paymentRef}
          </div>
          <div className="p-4 rounded-[14px] bg-white border border-line">
            <div className="text-[12px] text-muted font-medium">Gate Pickup OTP</div>
            <div className="text-[28px] font-extrabold tracking-widest text-accent mt-0.5">
              {createdOrder.otp}
            </div>
          </div>
          <Button
            className="w-full"
            onClick={() => navigate(`/app/track/${createdOrder.id}`, { replace: true })}
          >
            {t('checkout.viewOrders')}
          </Button>
        </Card>
      </div>
    );
  }

  if (totalItems === 0) {
    return (
      <div className="p-4">
        <Card className="p-5 text-center space-y-3">
          <div className="text-[16px] font-semibold text-ink">{t('cart.emptyTitle')}</div>
          <Button onClick={() => navigate('/app/home')}>{t('cart.browseBtn')}</Button>
        </Card>
      </div>
    );
  }

  const activeQuote = quoteData?.[mode];

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => navigate('/app/cart')}
          aria-label={t('common.back')}
          className="w-10 h-10 rounded-xl border border-line bg-white hover:bg-[#F3F4F5] grid place-items-center"
        >
          <ChevronLeft className="w-5 h-5 text-ink" />
        </button>
        <h1 className="text-[22px] font-extrabold tracking-[-0.6px] text-ink">
          {t('checkout.title')}
        </h1>
      </div>

      {/* 4-parcel notice styled as .hint */}
      <div className="p-3.5 rounded-[14px] bg-tint flex items-start gap-2.5">
        <Info className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
        <p className="text-[13px] font-medium text-ink">{t('checkout.ruleNotice')}</p>
      </div>

      {cutoffSuggestion && (
        <Card className="p-4 bg-waitSoft border-warning/30 space-y-2.5">
          <div className="text-[13px] font-bold text-warningText">{cutoffSuggestion.message}</div>
          <div className="flex flex-wrap gap-2">
            {cutoffSuggestion.nextWindow && (
              <Button
                size="sm"
                onClick={() => {
                  setSelectedSlotId(cutoffSuggestion.nextWindow.id);
                  setCutoffSuggestion(null);
                }}
              >
                {t('checkout.useNextWindow')}
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setMode('combo_run');
                setCutoffSuggestion(null);
              }}
            >
              {t('cart.modeCombo')}
            </Button>
          </div>
        </Card>
      )}

      {mode === 'window' && (
        <Card className="p-4 space-y-3">
          <h2 className="text-[16px] font-bold text-ink">{t('checkout.slotTitle')}</h2>
          {slotsLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : (
            <div className="space-y-2">
              {slots.map((slot) => {
                const selected = Number(selectedSlotId) === Number(slot.id);
                return (
                  <button
                    key={slot.id}
                    type="button"
                    disabled={!slot.eligible}
                    onClick={() => setSelectedSlotId(slot.id)}
                    className={`w-full text-left p-3.5 rounded-[14px] border transition-colors ${
                      !slot.eligible
                        ? 'bg-[#F6F7F9] border-line opacity-55 cursor-not-allowed'
                        : selected
                        ? 'bg-dark text-white border-dark'
                        : 'bg-white border-line hover:bg-[#F3F4F5]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[14px] font-bold">{slot.label}</span>
                      <StatusChip color={slot.eligible ? 'green' : 'amber'}>
                        {slot.eligible ? 'Open' : 'Closed'}
                      </StatusChip>
                    </div>
                    <div
                      className={`text-[12px] mt-1 flex items-center gap-1.5 ${
                        selected ? 'text-gray-300' : 'text-muted'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                      <span>{formatSlotTime(slot.startsAt)}</span>
                    </div>
                    {slot.disabledReason && (
                      <div className="text-[12px] text-warningText font-semibold mt-1">
                        {slot.disabledReason}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {activeQuote && (
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[15px] font-bold text-ink">{t('cart.total')}</span>
            <PriceText value={activeQuote.total} className="text-[20px] font-extrabold" />
          </div>
          <p className="text-[12px] text-muted">
            Simulated UPI payment · No money will be charged.
          </p>
          <Button
            className="w-full"
            disabled={!activeQuote.eligible || (mode === 'window' && !selectedSlotId)}
            onClick={() => setUpiSheetOpen(true)}
          >
            <Wallet className="w-4 h-4" aria-hidden="true" />
            {t('checkout.payUpi', { total: activeQuote.total })}
          </Button>
        </Card>
      )}

      <Sheet
        open={upiSheetOpen}
        onClose={() => {
          if (!simulatingSpinner && !placeOrderMut.isPending) setUpiSheetOpen(false);
        }}
        title={t('checkout.upiSheetTitle')}
      >
        <div className="space-y-4">
          <div className="p-3.5 rounded-[14px] bg-tint flex items-center justify-between">
            <span className="text-[14px] font-semibold text-ink">{t('cart.total')}</span>
            <PriceText value={activeQuote?.total || 0} className="text-[20px] font-extrabold" />
          </div>

          <div className="space-y-2">
            {['GPay • karthik@okaxis', 'PhonePe • karthik@ybl', 'Paytm • 9840100001@paytm'].map(
              (opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setUpiApp(opt)}
                  className={`w-full text-left px-3.5 py-3 rounded-xl border text-[14px] font-semibold ${
                    upiApp === opt
                      ? 'border-dark bg-dark text-white'
                      : 'border-line text-ink hover:bg-[#F3F4F5]'
                  }`}
                >
                  {opt}
                </button>
              )
            )}
          </div>

          <div className="flex items-center gap-1.5 text-[12px] text-muted">
            <ShieldCheck className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
            <span>Simulated UPI only — never places a real Swiggy order</span>
          </div>

          <Button
            className="w-full"
            disabled={simulatingSpinner || placeOrderMut.isPending}
            onClick={handleConfirmUpi}
          >
            {simulatingSpinner || placeOrderMut.isPending ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                {t('checkout.processing')}
              </>
            ) : (
              t('checkout.confirmPay')
            )}
          </Button>
        </div>
      </Sheet>
    </div>
  );
}
