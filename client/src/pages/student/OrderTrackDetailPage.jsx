import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  Circle,
  Clock,
  MapPin,
  PackageCheck,
  ShieldAlert,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useTranslation } from 'react-i18next';
import { http } from '../../api/http';
import { useSocket } from '../../hooks/useSocket';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PriceText,
  Skeleton,
  StatusChip,
  useToast,
} from '../../components/ui';

function formatTimer(seconds) {
  if (seconds <= 0) return '00:00';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function OrderTrackDetailPage() {
  const { id } = useParams();
  const orderId = String(id || '');
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const { socket, connected } = useSocket();
  const [nowMs, setNowMs] = useState(() => Date.now());

  const { data: track, isLoading, error } = useQuery({
    queryKey: ['order-track', orderId],
    enabled: Boolean(orderId),
    queryFn: async () => (await http.get(`/orders/${orderId}/track`)).data,
  });

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!socket || !orderId) return;
    const onOrderUpdate = (payload) => {
      if (!payload?.orderId || String(payload.orderId) === orderId) {
        queryClient.invalidateQueries({ queryKey: ['order-track', orderId] });
        queryClient.invalidateQueries({ queryKey: ['my-orders-list'] });
        if (payload?.status === 'at_gate') {
          showToast(`Order #${orderId} is now at the Gate Desk!`, 'success');
        } else if (payload?.reminder === 'uncollected_15m') {
          showToast(`Order #${orderId} moved to Gate Locker (>15m uncollected)`, 'error');
        } else if (payload?.reminder === '20m_second_reminder' && payload?.message) {
          showToast(payload.message, 'warning');
        }
      }
    };
    socket.on('order:updated', onOrderUpdate);
    return () => socket.off('order:updated', onOrderUpdate);
  }, [socket, orderId, queryClient, showToast]);

  const rateMut = useMutation({
    mutationFn: async (rating) => (await http.post(`/orders/${orderId}/rate`, { rating })).data,
    onSuccess: (res) => {
      queryClient.setQueryData(['order-track', orderId], (old) =>
        old ? { ...old, rating: res.rating } : old
      );
      showToast('Rating saved', 'success');
    },
    onError: (err) => showToast(err?.response?.data?.error?.message || 'Rating failed', 'error'),
  });

  const missingMut = useMutation({
    mutationFn: async () => (await http.post(`/orders/${orderId}/missing-item`, {})).data,
    onSuccess: (res) => {
      queryClient.setQueryData(['order-track', orderId], (old) =>
        old ? { ...old, missingItemReported: true, refundPolicy: res.refundPolicy } : old
      );
      showToast('Missing item reported to Ops & Gate Staff', 'info');
    },
    onError: (err) => showToast(err?.response?.data?.error?.message || 'Report failed', 'error'),
  });

  const fallbackMut = useMutation({
    mutationFn: async (choice) =>
      (await http.post(`/orders/${orderId}/fallback-choice`, { choice })).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['order-track', orderId] });
      queryClient.invalidateQueries({ queryKey: ['my-orders-list'] });
      showToast('Order updated!', 'success');
    },
    onError: (err) =>
      showToast(err?.response?.data?.error?.message || 'Could not update order', 'error'),
  });

  if (isLoading) {
    return (
      <div className="p-4 space-y-3">
        <Skeleton className="h-24 w-full rounded-[18px]" />
        <Skeleton className="h-56 w-full rounded-[18px]" />
      </div>
    );
  }

  if (error || !track) {
    return (
      <div className="p-4">
        <EmptyState
          icon={PackageCheck}
          title="Order not found"
          hint={error?.response?.data?.error?.message || 'Check your order list.'}
          action={<Button onClick={() => navigate('/app/track')}>My Orders</Button>}
        />
      </div>
    );
  }

  const collectByMs = track.collectBy ? new Date(track.collectBy).getTime() : 0;
  const collectRemainingSec = collectByMs
    ? Math.max(0, Math.floor((collectByMs - nowMs) / 1000))
    : 900;

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate('/app/track')}
            aria-label="Back to orders"
            className="w-10 h-10 rounded-xl border border-line bg-white hover:bg-[#F3F4F5] grid place-items-center"
          >
            <ChevronLeft className="w-5 h-5 text-ink" />
          </button>
          <h1 className="text-[22px] font-extrabold tracking-[-0.6px] text-ink">
            Order #{track.orderId}
          </h1>
        </div>
        <StatusChip color={connected ? 'green' : 'grey'}>
          {connected ? 'Live' : 'Sync'}
        </StatusChip>
      </div>

      {/* Header Summary Card */}
      <Card className="p-4 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[13px] text-muted font-medium">{track.windowLabel}</p>
          <StatusChip
            color={
              ['collected', 'at_gate', 'batched'].includes(track.status)
                ? 'green'
                : track.status === 'fallback' || track.status === 'uncollected'
                ? 'red'
                : 'amber'
            }
          >
            {track.status.replace('_', ' ')}
          </StatusChip>
        </div>

        <div className="flex items-center justify-between text-[12px] text-muted">
          <span className="inline-flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
            {track.gateLocation}
          </span>
          {track.runNo && (
            <Badge tone="neutral">
              Run {track.runNo}
              {track.totalRuns ? ` of ${track.totalRuns}` : ''}
            </Badge>
          )}
        </div>
      </Card>

      {/* Fallback Alert Card (underfilled <4 parcels) */}
      {track.status === 'fallback' && (
        <Card className="p-4 bg-waitSoft border-warning/30 space-y-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-warning shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <div className="text-[15px] font-bold text-ink">{t('track.fallbackTitle')}</div>
              <p className="text-[12px] text-muted">{t('track.fallbackHint')}</p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2">
            <Button
              disabled={fallbackMut.isPending}
              onClick={() => fallbackMut.mutate('normal_delivery')}
              className="w-full"
            >
              Normal delivery (+Rs 40)
            </Button>
            <Button
              variant="secondary"
              disabled={fallbackMut.isPending}
              onClick={() => fallbackMut.mutate('next_window')}
              className="w-full"
            >
              Move to next window
            </Button>
          </div>
        </Card>
      )}

      {/* Uncollected 15m+ Gate Locker & Second Reminder Card */}
      {track.status === 'uncollected' && (
        <div className="p-4 rounded-[14px] bg-dangerSoft text-danger space-y-2">
          <div className="flex items-center justify-between gap-2 font-bold text-[14px]">
            <span className="inline-flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              {t('track.lockerTitle')}
            </span>
            {track.shelfNo && <Badge tone="warning">Shelf {track.shelfNo}</Badge>}
          </div>
          <p className="text-[13px] font-medium text-ink">
            {track.lockerMessage || t('track.lockerFallback')}
          </p>
          <div className="flex flex-wrap gap-1.5 pt-1">
            <StatusChip color="red">Warden alerted</StatusChip>
            {track.reminded20m && <StatusChip color="amber">20m reminder sent</StatusChip>}
          </div>
        </div>
      )}

      {/* At Gate Handover Card matching Campus-Gate-UI */}
      {(track.status === 'at_gate' || track.status === 'uncollected') && (
        <Card className="p-5 space-y-3 text-center">
          <h2 className="text-[18px] font-extrabold text-ink">
            Show this code at {track.gateLocation}
          </h2>

          <div className="text-[36px] font-extrabold tracking-[6px] text-ink font-mono">
            {track.otp}
          </div>

          <div className="flex justify-center">
            <div className="p-3 bg-white rounded-2xl border border-line inline-block">
              <QRCodeSVG value={track.qrToken || String(track.orderId)} size={160} level="M" />
            </div>
          </div>

          {track.shelfNo && (
            <div className="text-[14px] font-bold text-ink">Rack {track.shelfNo}</div>
          )}

          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-tint text-accentText text-[13px] font-bold">
            <Clock className="w-4 h-4" aria-hidden="true" />
            Collect within {formatTimer(collectRemainingSec)}
          </div>
        </Card>
      )}

      {/* Vertical Step List matching Campus-Gate-UI */}
      {track.status !== 'fallback' && (
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[16px] font-bold text-ink">{t('track.timelineTitle')}</h2>
            {track.eta && (
              <span className="text-[12px] text-muted">
                Gate ETA{' '}
                {new Intl.DateTimeFormat('en-IN', {
                  hour: 'numeric',
                  minute: '2-digit',
                  hour12: true,
                  timeZone: 'Asia/Kolkata',
                }).format(new Date(track.eta))}
              </span>
            )}
          </div>

          <div className="divide-y divide-[#F3F4F5]">
            {track.timeline.map((step) => (
              <div
                key={step.key}
                className={`py-2.5 flex items-center justify-between gap-2 ${
                  step.done || step.active ? 'text-success' : 'text-muted'
                }`}
              >
                <div className="inline-flex items-center gap-3 min-w-0">
                  {step.done ? (
                    <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Circle
                      className={`w-5 h-5 shrink-0 ${step.active ? 'text-accent' : ''}`}
                      aria-hidden="true"
                    />
                  )}
                  <span
                    className={`text-[14px] font-semibold truncate ${
                      step.done ? 'text-success' : step.active ? 'text-ink' : 'text-muted'
                    }`}
                  >
                    {step.label}
                  </span>
                </div>
                {step.time && (
                  <span className="text-[11px] text-muted shrink-0">
                    {new Intl.DateTimeFormat('en-IN', {
                      hour: 'numeric',
                      minute: '2-digit',
                      hour12: true,
                      timeZone: 'Asia/Kolkata',
                    }).format(new Date(step.time))}
                  </span>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Post-Collection: 1-5 Star Rating + Report Missing Item */}
      {track.status === 'collected' && (
        <Card className="p-4 text-center space-y-4">
          <div className="space-y-2">
            <h2 className="text-[16px] font-bold text-ink">{t('track.rateTitle')}</h2>
            <div className="flex items-center justify-center gap-1.5">
              {[1, 2, 3, 4, 5].map((star) => {
                const filled = (track.rating || 0) >= star;
                return (
                  <button
                    key={star}
                    type="button"
                    aria-label={`Rate ${star} stars`}
                    disabled={rateMut.isPending}
                    onClick={() => rateMut.mutate(star)}
                    className={`px-2 py-1 rounded-xl text-[26px] leading-none transition-colors hover:bg-[#F3F4F5] ${
                      filled ? 'text-accent' : 'text-muted'
                    }`}
                  >
                    {filled ? '★' : '☆'}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-3 border-t border-[#EAEBEC] space-y-2">
            {track.missingItemReported ? (
              <div className="p-3 rounded-[14px] bg-waitSoft text-left space-y-1">
                <div className="flex items-center gap-1.5 text-[13px] font-bold text-warningText">
                  <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                  Missing item alert logged
                </div>
                <p className="text-[12px] text-ink">{track.refundPolicy}</p>
              </div>
            ) : (
              <Button
                variant="secondary"
                className="w-full"
                disabled={missingMut.isPending}
                onClick={() => missingMut.mutate()}
              >
                <ShieldAlert className="w-4 h-4 text-warning" aria-hidden="true" />
                Report missing item
              </Button>
            )}
          </div>
        </Card>
      )}

      {/* Items & Fee Summary */}
      <Card className="p-4 space-y-2">
        <h3 className="text-[15px] font-bold text-ink">Parcel Contents</h3>
        <div className="divide-y divide-[#EEEEEE]">
          {track.items.map((it) => (
            <div key={it.id} className="py-2 flex items-center justify-between gap-2 text-[13px]">
              <span className="text-ink truncate">
                {it.qty} × {it.name} <span className="text-muted">({it.restaurantName})</span>
              </span>
              <PriceText value={it.price * it.qty} className="text-[13px] shrink-0" />
            </div>
          ))}
        </div>
        <div className="pt-2 border-t border-[#EAEBEC] flex items-center justify-between text-[15px] font-extrabold text-ink">
          <span>Total Paid</span>
          <PriceText value={track.total} />
        </div>
      </Card>
    </div>
  );
}
