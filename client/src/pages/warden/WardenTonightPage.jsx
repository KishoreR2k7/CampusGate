import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Clock, PackageCheck, Shield, ShieldCheck } from 'lucide-react';
import { http } from '../../api/http';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../hooks/useSocket';
import { Badge, Button, Card, EmptyState, Skeleton, StatusChip, useToast } from '../../components/ui';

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

  // Live updates within <1s via Socket.IO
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
          <h1 className="text-[22px] font-bold text-ink">W1 Tonight Dashboard</h1>
          <p className="text-[13px] text-muted">
            {tonight?.window
              ? `${tonight.window.label} • ${tonight.window.date} (${tonight.window.status})`
              : 'No active gate window loaded'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Badge tone={connected ? 'success' : 'neutral'}>
            {connected ? 'Live Updates On' : 'Syncing'}
          </Badge>
          {demoMode && (
            <Button
              size="sm"
              variant="secondary"
              disabled={demoUncollectedMut.isPending}
              onClick={() => demoUncollectedMut.mutate()}
            >
              <Clock className="w-3.5 h-3.5 text-warning" />
              Demo: Fast-forward 15m Uncollected
            </Button>
          )}
        </div>
      </div>

      {/* Explicit Student Privacy Guarantee Banner */}
      <Card className="p-3.5 bg-emerald-50 border-success/25 flex items-center gap-2.5 text-[13px] font-semibold text-success">
        <ShieldCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
        <span>Food items are private and never shown here. Only hostel parcel status is logged.</span>
      </Card>

      {/* Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="text-[12px] font-semibold text-muted uppercase">Expected</div>
          <div className="text-[28px] font-bold text-ink mt-1">{stats.expected}</div>
        </Card>
        <Card className="p-4">
          <div className="text-[12px] font-semibold text-muted uppercase">Arrived at Gate</div>
          <div className="text-[28px] font-bold text-warning mt-1">{stats.arrived}</div>
        </Card>
        <Card className="p-4">
          <div className="text-[12px] font-semibold text-muted uppercase">Collected</div>
          <div className="text-[28px] font-bold text-success mt-1">{stats.collected}</div>
        </Card>
        <Card className={`p-4 ${stats.uncollected > 0 ? 'border-red-300 bg-red-50/40' : ''}`}>
          <div className="text-[12px] font-semibold text-muted uppercase">Uncollected (&gt;15m)</div>
          <div
            className={`text-[28px] font-bold mt-1 ${
              stats.uncollected > 0 ? 'text-red-600' : 'text-ink'
            }`}
          >
            {stats.uncollected}
          </div>
        </Card>
      </div>

      {/* Alerts Panel */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-[15px] font-bold text-ink">
            <AlertTriangle
              className={`w-4 h-4 ${openAlerts.length > 0 ? 'text-red-600' : 'text-muted'}`}
              aria-hidden="true"
            />
            Hostel Alerts ({openAlerts.length} open)
          </div>
        </div>

        {openAlerts.length === 0 ? (
          <div className="text-[13px] text-muted flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-success" />
            All clear — no unresolved uncollected parcel alerts.
          </div>
        ) : (
          <div className="space-y-2">
            {openAlerts.map((al) => (
              <div
                key={al.id}
                className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
                  al.type === 'uncollected'
                    ? 'bg-red-50 border-red-200'
                    : 'bg-amber-50 border-warning/30'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <StatusChip color={al.type === 'uncollected' ? 'red' : 'amber'}>
                    {al.type.toUpperCase()}
                  </StatusChip>
                  <div className="text-[13px] text-ink">
                    <span className="font-bold">{al.studentName}</span> ({al.block} · Room{' '}
                    {al.room || '—'}) — Order #{al.orderId}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={resolveMut.isPending}
                  onClick={() => resolveMut.mutate(al.id)}
                >
                  Resolve
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Filter & Live Table */}
      <Card className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-accent" aria-hidden="true" />
            <h2 className="text-[16px] font-bold text-ink">
              Live Gate Log ({filteredParcels.length})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={blockFilter}
              onChange={(e) => setBlockFilter(e.target.value)}
              aria-label="Filter by hostel block"
              className="px-3 py-1.5 rounded-lg border border-line text-[13px] bg-white text-ink"
            >
              <option value="all">All Hostel Blocks</option>
              {blocks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>

            <div className="flex gap-1">
              {[
                { key: 'all', label: 'All' },
                { key: 'at_gate', label: 'Arrived' },
                { key: 'collected', label: 'Collected' },
                { key: 'uncollected', label: 'Uncollected' },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`px-2.5 py-1 rounded-lg border text-[12px] font-semibold ${
                    statusFilter === tab.key
                      ? 'bg-tint border-accent text-accent'
                      : 'bg-white border-line text-muted hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {tonightLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : filteredParcels.length === 0 ? (
          <EmptyState
            icon={PackageCheck}
            title="No parcels match your filter"
            hint="Try clearing the block or status filter."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px] border-collapse">
              <thead>
                <tr className="border-b border-line text-muted text-[12px] uppercase">
                  <th className="py-2 pr-3">Student</th>
                  <th className="py-2 px-3">Block</th>
                  <th className="py-2 px-3">Room</th>
                  <th className="py-2 px-3">Run #</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3">Arrived At</th>
                  <th className="py-2 pl-3">Collected At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filteredParcels.map((p) => {
                  const chip = parcelChip(p.status);
                  return (
                    <tr key={p.id} className="hover:bg-[#F8F9FA]">
                      <td className="py-2.5 pr-3 font-semibold text-ink">
                        {p.studentName}{' '}
                        <span className="text-[11px] font-normal text-muted">#{p.id}</span>
                      </td>
                      <td className="py-2.5 px-3 text-muted">{p.block}</td>
                      <td className="py-2.5 px-3 font-mono text-ink">{p.room || '—'}</td>
                      <td className="py-2.5 px-3 text-muted">{p.runNo ? `Run ${p.runNo}` : '—'}</td>
                      <td className="py-2.5 px-3">
                        <StatusChip color={chip.color}>{chip.label}</StatusChip>
                      </td>
                      <td className="py-2.5 px-3 text-muted">{formatShortTime(p.arrivedAt)}</td>
                      <td className="py-2.5 pl-3 text-muted">{formatShortTime(p.collectedAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
