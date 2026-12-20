import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Clock,
  MapPin,
  PackageCheck,
  ShieldAlert,
  Star,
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

  // Live 1s countdown for 15:00 gate collection window
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Socket.IO live listener for order:updated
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
      showToast('Thanks for rating your order!', 'success');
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
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-56 w-full rounded-2xl" />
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
    <div className="p-4 space-y-4 pb-24">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => navigate('/app/track')}
          className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          All Orders
        </button>
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
            connected
              ? 'bg-emerald-50 text-success border-success/20'
              : 'bg-[#F6F7F9] text-muted border-line'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              connected ? 'bg-success animate-pulse' : 'bg-muted'
            }`}
          />
          {connected ? 'Live' : 'Sync'}
        </span>
      </div>

      {/* Header Summary */}
      <Card className="p-4 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h1 className="text-[18px] font-bold text-ink">Order #{track.orderId}</h1>
            <p className="text-[12px] text-muted">{track.windowLabel}</p>
          </div>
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

        <div className="flex items-center justify-between text-[12px] text-muted pt-1">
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
        <Card className="p-4 bg-amber-50 border-warning/30 space-y-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-warning shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <div className="text-[14px] font-bold text-ink">{t('track.fallbackTitle')}</div>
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
        <Card className="p-4 bg-red-50 border-red-200 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[14px] font-bold text-red-800">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t('track.lockerTitle')}</span>
            </div>
            {track.shelfNo && <Badge tone="warning">Shelf {track.shelfNo}</Badge>}
          </div>
          <p className="text-[12px] font-medium text-ink">
            {track.lockerMessage || t('track.lockerFallback')}
          </p>
          <div className="flex flex-wrap gap-1.5 pt-1">
            <StatusChip color="red">Warden alerted</StatusChip>
            {track.reminded20m && <StatusChip color="amber">20m reminder sent</StatusChip>}
          </div>
        </Card>
      )}

      {/* At Gate Handover Card (OTP + QR + 15:00 Countdown + Gate Location) */}
      {(track.status === 'at_gate' || track.status === 'uncollected') && (
        <Card className="p-4 bg-tint border-accent/30 space-y-3 text-center">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-accent/25 text-accent text-[12px] font-bold">
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            Collect within {formatTimer(collectRemainingSec)}
          </div>

          <div>
            <div className="text-[12px] text-muted font-medium">Show OTP at {track.gateLocation}</div>
            <div className="text-[32px] font-mono font-bold tracking-[0.22em] text-accent mt-0.5">
              {track.otp}
            </div>
          </div>

          <div className="flex justify-center">
            <div className="p-2.5 bg-white rounded-xl border border-line inline-block">
              <QRCodeSVG value={track.qrToken || String(track.orderId)} size={148} level="M" />
            </div>
          </div>

          <div className="text-[12px] text-muted flex items-center justify-center gap-1">
            <MapPin className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
            <span>{track.gateLocation}</span>
          </div>
        </Card>
      )}

      {/* Vertical Timeline Stepper */}
      {track.status !== 'fallback' && (
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-bold text-ink">{t('track.timelineTitle')}</h2>
            {track.eta && (
              <span className="text-[11px] text-muted">
                Gate ETA:{' '}
                {new Intl.DateTimeFormat('en-IN', {
                  hour: 'numeric',
                  minute: '2-digit',
                  hour12: true,
                  timeZone: 'Asia/Kolkata',
                }).format(new Date(track.eta))}
              </span>
            )}
          </div>

          <div className="space-y-0">
            {track.timeline.map((step, idx) => {
              const isLast = idx === track.timeline.length - 1;
              return (
                <div key={step.key} className="flex gap-3">
                  <div className="flex flex-col items-center">
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center border-2 shrink-0 ${
                        step.done
                          ? 'bg-success border-success text-white'
                          : step.active
                          ? 'bg-tint border-accent text-accent ring-4 ring-accent/15'
                          : 'bg-white border-line text-muted'
                      }`}
                    >
                      {step.done ? (
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <span className="w-2 h-2 rounded-full bg-current" />
                      )}
                    </div>
                    {!isLast && (
                      <div
                        className={`w-0.5 flex-1 min-h-[26px] ${
                          step.done ? 'bg-success' : 'bg-line'
                        }`}
                      />
                    )}
                  </div>

                  <div className={`pb-4 min-w-0 ${isLast ? 'pb-0' : ''}`}>
                    <div
                      className={`text-[14px] leading-tight ${
                        step.done || step.active ? 'font-bold text-ink' : 'font-medium text-muted'
                      }`}
                    >
                      {step.label}
                    </div>
                    {step.time && (
                      <div className="text-[11px] text-muted mt-0.5">
                        {new Intl.DateTimeFormat('en-IN', {
                          hour: 'numeric',
                          minute: '2-digit',
                          hour12: true,
                          timeZone: 'Asia/Kolkata',
                        }).format(new Date(step.time))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Post-Collection: 1-5 Star Rating + Report Missing Item */}
      {track.status === 'collected' && (
        <Card className="p-4 space-y-4">
          <div className="space-y-2">
            <h2 className="text-[14px] font-bold text-ink">{t('track.rateTitle')}</h2>
            <div className="flex items-center gap-2">
              {[1, 2, 3, 4, 5].map((star) => {
                const filled = (track.rating || 0) >= star;
                return (
                  <button
                    key={star}
                    type="button"
                    aria-label={`Rate ${star} stars`}
                    disabled={rateMut.isPending}
                    onClick={() => rateMut.mutate(star)}
                    className={`p-1.5 rounded-lg border transition-colors ${
                      filled
                        ? 'bg-tint border-accent text-accent'
                        : 'bg-white border-line text-muted hover:border-accent'
                    }`}
                  >
                    <Star
                      className={`w-5 h-5 ${filled ? 'fill-accent' : ''}`}
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-3 border-t border-line space-y-2.5">
            {track.missingItemReported ? (
              <div className="p-3 rounded-xl bg-amber-50 border border-warning/30 space-y-1">
                <div className="flex items-center gap-1.5 text-[13px] font-bold text-warning">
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
        <h2 className="text-[14px] font-bold text-ink">Parcel Contents</h2>
        <div className="divide-y divide-line">
          {track.items.map((it) => (
            <div key={it.id} className="py-1.5 flex items-center justify-between gap-2 text-[12px]">
              <span className="text-ink truncate">
                {it.qty} × {it.name} <span className="text-muted">({it.restaurantName})</span>
              </span>
              <PriceText value={it.price * it.qty} className="text-[12px] shrink-0" />
            </div>
          ))}
        </div>
        <div className="pt-2 border-t border-line flex items-center justify-between text-[14px] font-bold text-ink">
          <span>Total Paid</span>
          <PriceText value={track.total} />
        </div>
      </Card>
    </div>
  );
}
