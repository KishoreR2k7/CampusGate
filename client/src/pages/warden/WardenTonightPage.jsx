import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Clock, LockKeyhole, PackageCheck } from 'lucide-react';
import { http } from '../../api/http';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../hooks/useSocket';
import { Button, Card, EmptyState, Skeleton, StatusChip, useToast } from '../../components/ui';

function formatShortTime(iso) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));
}

function parcelChip(status) {
  if (status === 'collected') return { color: 'green', label: 'Collected' };
  if (status === 'at_gate') return { color: 'amber', label: 'Arrived' };
  if (status === 'uncollected') return { color: 'red', label: 'Uncollected' };
  return { color: 'grey', label: status.replace('_', ' ') };
}

export function WardenTonightPage() {
  const { user, demoMode } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const { socket, connected } = useSocket();
  const campusId = user?.campusId || 1;

  const [blockFilter, setBlockFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const { data: tonight, isLoading: tonightLoading } = useQuery({
    queryKey: ['warden-tonight', campusId],
    queryFn: async () => (await http.get(`/warden/${campusId}/tonight`)).data,
  });

  const { data: alertsData } = useQuery({
    queryKey: ['warden-alerts', campusId],
    queryFn: async () => (await http.get(`/warden/${campusId}/alerts`)).data,
  });

  useEffect(() => {
    if (!socket) return;
    const refresh = () => {
      queryClient.invalidateQueries({ queryKey: ['warden-tonight', campusId] });
      queryClient.invalidateQueries({ queryKey: ['warden-alerts', campusId] });
    };
    socket.on('warden:updated', refresh);
    socket.on('parcel:handed_over', refresh);
    socket.on('alert:created', (evt) => {
      refresh();
      if (evt?.type === 'uncollected') {
        showToast(`Red alert: Order #${evt.orderId} uncollected >15 min`, 'error');
      }
    });
    socket.on('run:updated', refresh);
    return () => {
      socket.off('warden:updated', refresh);
      socket.off('parcel:handed_over', refresh);
      socket.off('alert:created');
      socket.off('run:updated', refresh);
    };
  }, [socket, campusId, queryClient, showToast]);

  const resolveMut = useMutation({
    mutationFn: async (alertId) => (await http.post(`/warden/alerts/${alertId}/resolve`)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warden-alerts', campusId] });
      showToast('Alert resolved', 'success');
    },
    onError: (err) => showToast(err?.response?.data?.error?.message || 'Failed to resolve alert', 'error'),
  });

  const demoUncollectedMut = useMutation({
    mutationFn: async () => (await http.post(`/warden/${campusId}/demo-uncollected`)).data,
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['warden-tonight', campusId] });
      queryClient.invalidateQueries({ queryKey: ['warden-alerts', campusId] });
      showToast(`Fast-forwarded Order #${res.targetOrderId} past 15 min`, 'info');
    },
    onError: (err) => showToast(err?.response?.data?.error?.message || 'Demo trigger failed', 'error'),
  });

  const stats = tonight?.stats || { expected: 0, arrived: 0, collected: 0, uncollected: 0 };
  const blocks = tonight?.blocks || [];
  const parcels = tonight?.parcels || [];
  const alerts = alertsData?.alerts || [];
  const openAlerts = alerts.filter((a) => !a.resolved);

  const filteredParcels = parcels.filter((p) => {
    if (blockFilter !== 'all' && String(p.blockId) !== String(blockFilter)) return false;
    if (statusFilter !== 'all' && p.status !== statusFilter) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-extrabold tracking-[-1px] text-ink">Tonight</h1>
          <p className="text-[13px] text-muted">
            {tonight?.window
              ? `${tonight.window.label} · ${tonight.window.date} (${tonight.window.status})`
              : 'No active gate window loaded'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <StatusChip color={connected ? 'green' : 'grey'}>
            {connected ? 'Live Updates On' : 'Syncing'}
          </StatusChip>
          {demoMode && (
            <Button
              size="sm"
              variant="secondary"
              disabled={demoUncollectedMut.isPending}
              onClick={() => demoUncollectedMut.mutate()}
            >
              <Clock className="w-3.5 h-3.5 text-warning" aria-hidden="true" />
              Fast-forward 15 min
            </Button>
          )}
        </div>
      </div>

      {/* Stat KPI Cards with Campus-Gate-UI top green accent */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-5 cg-dash-kpi">
          <p className="text-[13px] text-muted font-medium">Expected</p>
          <div className="text-[28px] font-extrabold tracking-[-1px] text-ink mt-2">
            {stats.expected}
          </div>
        </Card>
        <Card className="p-5 cg-dash-kpi">
          <p className="text-[13px] text-muted font-medium">Arrived</p>
          <div className="text-[28px] font-extrabold tracking-[-1px] text-ink mt-2">
            {stats.arrived}
          </div>
        </Card>
        <Card className="p-5 cg-dash-kpi">
          <p className="text-[13px] text-muted font-medium">Collected</p>
          <div className="text-[28px] font-extrabold tracking-[-1px] text-success mt-2">
            {stats.collected}
          </div>
        </Card>
        <Card className="p-5 cg-dash-kpi">
          <p className="text-[13px] text-muted font-medium">Uncollected</p>
          <div
            className={`text-[28px] font-extrabold tracking-[-1px] mt-2 ${
              stats.uncollected > 0 ? 'text-danger' : 'text-ink'
            }`}
          >
            {stats.uncollected}
          </div>
        </Card>
      </div>

      {/* Privacy Notice matching Campus-Gate-UI .hint */}
      <div className="p-4 rounded-[14px] bg-tint flex items-center gap-2.5 text-[14px] font-medium text-ink">
        <LockKeyhole className="w-[18px] h-[18px] text-accent shrink-0" aria-hidden="true" />
        <span>Food items are private and never shown here. Only hostel parcel status is logged.</span>
      </div>

      {/* 2-Column Log & Alerts matching .grid.cols */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <Card className="lg:col-span-8 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[20px] font-extrabold tracking-[-0.5px] text-ink">
              Pickup log ({filteredParcels.length})
            </h2>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={blockFilter}
                onChange={(e) => setBlockFilter(e.target.value)}
                aria-label="Filter by hostel block"
                className="px-3 py-2 rounded-xl border border-line text-[13px] bg-white text-ink"
              >
                <option value="all">All blocks</option>
                {blocks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter by status"
                className="px-3 py-2 rounded-xl border border-line text-[13px] bg-white text-ink"
              >
                <option value="all">All statuses</option>
                <option value="at_gate">Arrived</option>
                <option value="collected">Collected</option>
                <option value="uncollected">Uncollected</option>
              </select>
            </div>
          </div>

          {tonightLoading ? (
            <Skeleton className="h-48 w-full" />
          ) : filteredParcels.length === 0 ? (
            <EmptyState
              icon={PackageCheck}
              title="No matching records"
              hint="Try clearing the block or status filter."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[14px] border-collapse">
                <thead>
                  <tr className="border-b border-[#EEEEEE] text-muted text-[12px]">
                    <th className="py-3 pr-3 font-semibold">Student</th>
                    <th className="py-3 px-3 font-semibold">Room</th>
                    <th className="py-3 px-3 font-semibold">Block</th>
                    <th className="py-3 px-3 font-semibold">Run</th>
                    <th className="py-3 px-3 font-semibold">Status</th>
                    <th className="py-3 px-3 font-semibold">Arrived</th>
                    <th className="py-3 pl-3 font-semibold">Collected</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEEEEE]">
                  {filteredParcels.map((p) => {
                    const chip = parcelChip(p.status);
                    return (
                      <tr key={p.id} className="hover:bg-[#FAFBFB]">
                        <td className="py-3.5 pr-3 font-semibold text-ink whitespace-nowrap">
                          {p.studentName}{' '}
                          <span className="text-[12px] font-normal text-muted">#{p.id}</span>
                        </td>
                        <td className="py-3.5 px-3 font-mono text-ink whitespace-nowrap">
                          {p.room || '—'}
                        </td>
                        <td className="py-3.5 px-3 text-muted whitespace-nowrap">{p.block}</td>
                        <td className="py-3.5 px-3 text-muted whitespace-nowrap">
                          {p.runNo ? `#${p.runNo}` : '—'}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <StatusChip color={chip.color}>{chip.label}</StatusChip>
                        </td>
                        <td className="py-3.5 px-3 text-muted whitespace-nowrap">
                          {formatShortTime(p.arrivedAt)}
                        </td>
                        <td className="py-3.5 pl-3 text-muted whitespace-nowrap">
                          {formatShortTime(p.collectedAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="lg:col-span-4 p-5 space-y-3">
          <div className="flex items-center gap-2">
            <AlertTriangle
              className={`w-4 h-4 ${openAlerts.length > 0 ? 'text-danger' : 'text-muted'}`}
              aria-hidden="true"
            />
            <h2 className="text-[20px] font-extrabold tracking-[-0.5px] text-ink">
              Open alerts ({openAlerts.length})
            </h2>
          </div>

          {openAlerts.length === 0 ? (
            <p className="text-[13px] text-muted flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
              All clear — pickup reminder after 15 minutes.
            </p>
          ) : (
            <div className="space-y-2.5">
              {openAlerts.map((al) => (
                <div
                  key={al.id}
                  className="p-3.5 rounded-[14px] bg-tint space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <StatusChip color={al.type === 'uncollected' ? 'red' : 'amber'}>
                      {al.type.toUpperCase()}
                    </StatusChip>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={resolveMut.isPending}
                      onClick={() => resolveMut.mutate(al.id)}
                    >
                      Resolve
                    </Button>
                  </div>
                  <div className="text-[13px] text-ink">
                    <b>{al.studentName}</b> · {al.block} · Room {al.room || '—'} · #{al.orderId}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
