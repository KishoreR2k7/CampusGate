import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ChevronRight, PackageCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { http } from '../../api/http';
import { useSocket } from '../../hooks/useSocket';
import { Card, EmptyState, PriceText, Skeleton, StatusChip } from '../../components/ui';

function statusTone(status) {
  if (['collected', 'at_gate', 'paid', 'batched'].includes(status)) return 'green';
  if (['picked_up'].includes(status)) return 'amber';
  if (['fallback', 'uncollected', 'cancelled'].includes(status)) return 'red';
  return 'grey';
}

export function StudentTrackPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { socket, connected } = useSocket();

  const { data, isLoading } = useQuery({
    queryKey: ['my-orders-list'],
    queryFn: async () => (await http.get('/orders')).data,
  });

  useEffect(() => {
    if (!socket) return;
    const onOrderUpdate = () => {
      queryClient.invalidateQueries({ queryKey: ['my-orders-list'] });
    };
    socket.on('order:updated', onOrderUpdate);
    return () => socket.off('order:updated', onOrderUpdate);
  }, [socket, queryClient]);

  const orders = data?.orders || [];

  return (
    <div className="p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h1 className="text-[20px] font-bold text-ink">{t('track.listTitle')}</h1>
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
            connected
              ? 'bg-emerald-50 text-success border-success/20'
              : 'bg-[#F6F7F9] text-muted border-line'
          }`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${connected ? 'bg-success animate-pulse' : 'bg-muted'}`} />
          {connected ? 'Live' : 'Sync'}
        </span>
      </div>

      {isLoading ? (
        <div className="space-y-2.5">
          <Skeleton className="h-24 w-full rounded-2xl" />
          <Skeleton className="h-24 w-full rounded-2xl" />
        </div>
      ) : orders.length === 0 ? (
        <EmptyState
          icon={PackageCheck}
          title={t('track.emptyTitle')}
          hint={t('track.emptyHint')}
        />
      ) : (
        orders.slice(0, 15).map((ord) => (
          <Link key={ord.id} to={`/app/track/${ord.id}`} className="block">
            <Card className="p-3.5 space-y-2 hover:border-accent transition-colors">
              <div className="flex items-center justify-between">
                <span className="text-[14px] font-bold text-ink">Order #{ord.id}</span>
                <StatusChip color={statusTone(ord.status)}>
                  {ord.status.replace('_', ' ')}
                </StatusChip>
              </div>
              <div className="flex items-center justify-between text-[12px] text-muted">
                <span>{ord.window_label || ord.mode}</span>
                <PriceText value={ord.total} />
              </div>
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-ink font-semibold">
                  OTP: <span className="text-accent tracking-wider font-mono">{ord.otp}</span>
                </span>
                <span className="inline-flex items-center gap-0.5 text-accent font-semibold">
                  {t('track.trackLive')}
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
              </div>
            </Card>
          </Link>
        ))
      )}
    </div>
  );
}
