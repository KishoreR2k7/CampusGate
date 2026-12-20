import { Fragment, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChevronDown, ChevronUp, Layers, Play, Zap } from 'lucide-react';
import { http } from '../../api/http';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../hooks/useSocket';
import { Badge, Button, Card, EmptyState, PriceText, Skeleton, StatusChip, useToast } from '../../components/ui';

function runChip(status) {
  if (status === 'completed' || status === 'at_gate' || status === 'confirmed') return 'green';
  if (status === 'picked_up' || status === 'forming') return 'amber';
  if (status === 'fallback') return 'red';
  return 'grey';
}

export function OpsWindowBoardPage() {
  const { demoMode } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const { socket, connected } = useSocket();

  const [selectedWindowId, setSelectedWindowId] = useState(null);
  const [expandedRunId, setExpandedRunId] = useState(null);

  const { data: winData, isLoading: winLoading } = useQuery({
    queryKey: ['ops-windows'],
    queryFn: async () => (await http.get('/ops/windows')).data,
  });

  const windows = winData?.windows || [];
  const activeWindowId = selectedWindowId || windows[0]?.id || null;

  const { data: metrics, isLoading: metricsLoading } = useQuery({
    queryKey: ['ops-metrics', activeWindowId],
    enabled: Boolean(activeWindowId),
    queryFn: async () => (await http.get(`/ops/windows/${activeWindowId}/metrics`)).data,
  });

  const { data: runsData, isLoading: runsLoading } = useQuery({
    queryKey: ['ops-window-runs', activeWindowId],
    enabled: Boolean(activeWindowId),
    queryFn: async () => (await http.get(`/ops/windows/${activeWindowId}/runs`)).data,
  });

  useEffect(() => {
    if (!socket || !activeWindowId) return;
    const refresh = () => {
      queryClient.invalidateQueries({ queryKey: ['ops-windows'] });
      queryClient.invalidateQueries({ queryKey: ['ops-metrics', activeWindowId] });
      queryClient.invalidateQueries({ queryKey: ['ops-window-runs', activeWindowId] });
    };
    socket.on('runs:built', refresh);
    socket.on('run:updated', refresh);
    socket.on('parcel:handed_over', refresh);
    socket.on('alert:created', refresh);
    return () => {
      socket.off('runs:built', refresh);
      socket.off('run:updated', refresh);
      socket.off('parcel:handed_over', refresh);
      socket.off('alert:created', refresh);
    };
  }, [socket, activeWindowId, queryClient]);

  const buildMut = useMutation({
    mutationFn: async () =>
      (await http.post(`/ops/windows/${activeWindowId}/build-runs`)).data,
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['ops-windows'] });
      queryClient.invalidateQueries({ queryKey: ['ops-metrics', activeWindowId] });
      queryClient.invalidateQueries({ queryKey: ['ops-window-runs', activeWindowId] });
      showToast(`Built ${res.confirmedRuns} confirmed run(s), ${res.fallbackRuns} fallback`, 'success');
    },
    onError: (err) => showToast(err?.response?.data?.error?.message || 'Build runs failed', 'error'),
  });

  const resolveAlertMut = useMutation({
    mutationFn: async (alertId) => (await http.post(`/ops/alerts/${alertId}/resolve`)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ops-metrics', activeWindowId] });
      showToast('Alert resolved', 'success');
    },
    onError: (err) => showToast(err?.response?.data?.error?.message || 'Could not resolve alert', 'error'),
  });

  const simMut = useMutation({
    mutationFn: async () =>
      (await http.post(`/ops/windows/${activeWindowId}/simulate`, { speed: 10 })).data,
    onSuccess: () => {
      showToast('Simulation started (preparing -> picked_up -> at_gate)', 'info');
    },
    onError: (err) => showToast(err?.response?.data?.error?.message || 'Simulation failed', 'error'),
  });

  const runs = runsData?.runs || [];
  const chartData = runs.map((r) => ({
    name: `R${r.runNo}`,
    parcels: r.parcelCount,
    status: r.status,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold text-ink">O1 Ops Window Board</h1>
          <p className="text-[13px] text-muted">
            Monitor batching fill, parcel density per run, rider unit cost, and real-time dispatch.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={connected ? 'success' : 'neutral'}>
            {connected ? 'Live Socket' : 'Sync'}
          </Badge>

          <select
            value={activeWindowId || ''}
            onChange={(e) => setSelectedWindowId(Number(e.target.value))}
            aria-label="Select window instance"
            className="px-3 py-1.5 rounded-lg border border-line text-[13px] bg-white text-ink"
          >
            {windows.map((w) => (
              <option key={w.id} value={w.id}>
                {w.campusName} • {w.label} ({w.date}) [{w.status}]
              </option>
            ))}
          </select>

          <Button
            size="sm"
            disabled={!activeWindowId || buildMut.isPending}
            onClick={() => buildMut.mutate()}
          >
            <Layers className="w-4 h-4" />
            {buildMut.isPending ? 'Building...' : 'Build runs'}
          </Button>

          {demoMode && (
            <Button
              size="sm"
              variant="secondary"
              disabled={!activeWindowId || simMut.isPending}
              onClick={() => simMut.mutate()}
            >
              <Play className="w-4 h-4 text-accent" />
              Simulate
            </Button>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      {winLoading || metricsLoading ? (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-24 w-full rounded-2xl" />
          ))}
        </div>
      ) : metrics ? (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <Card className="p-4">
            <div className="text-[12px] font-semibold text-muted uppercase">Orders / Fill</div>
            <div className="text-[24px] font-bold text-ink mt-1">
              {metrics.orders}{' '}
              <span className="text-[13px] font-semibold text-accent">({metrics.fillPct}%)</span>
            </div>
            <div className="text-[12px] text-muted">{metrics.parcels} parcel legs</div>
          </Card>

          <Card className="p-4">
            <div className="text-[12px] font-semibold text-muted uppercase">Confirmed Runs</div>
            <div className="text-[24px] font-bold text-ink mt-1">
              {metrics.runs.confirmed}
              <span className="text-[13px] text-muted font-normal"> / {metrics.runs.total}</span>
            </div>
            <div className="text-[12px] text-muted">{metrics.runs.fallback} fallback run(s)</div>
          </Card>

          <Card className="p-4">
            <div className="text-[12px] font-semibold text-muted uppercase">Avg Parcels / Run</div>
            <div className="text-[24px] font-bold text-ink mt-1">{metrics.avgParcelsPerRun}</div>
            <div className="text-[12px] text-muted">{metrics.avgRestaurantsPerRun} kitchens/run</div>
          </Card>

          <Card className="p-4">
            <div className="text-[12px] font-semibold text-muted uppercase">Cost / Order</div>
            <div className="text-[24px] font-bold text-ink mt-1">
              <PriceText value={metrics.costPerOrder} className="text-[24px]" />
            </div>
            <div className="text-[12px] text-muted">Rev Rs {metrics.revenuePerOrder}/order</div>
          </Card>

          <Card className="p-4 bg-tint/40 border-accent/25">
            <div className="text-[12px] font-semibold text-muted uppercase">Contribution</div>
            <div
              className={`text-[24px] font-bold mt-1 ${
                metrics.contributionPerOrder >= 0 ? 'text-success' : 'text-red-600'
              }`}
            >
              Rs {metrics.contributionPerOrder.toFixed(2)}
              <span className="text-[12px] font-medium text-muted"> /ord</span>
            </div>
            <div className="text-[12px] font-semibold text-ink">
              Total: Rs {metrics.contributionTotal.toFixed(2)}
            </div>
          </Card>
        </div>
      ) : null}

      {/* Recharts BarChart: Parcels per Run with Dashed Lines at 4 & 8 */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[16px] font-bold text-ink">
            <Zap className="w-4 h-4 text-accent" />
            Parcels per Run vs Break-even (4) &amp; Target (8)
          </div>
          <div className="text-[12px] text-muted">
            Dashed lines: Amber = 4 parcels (min run), Green = 8 parcels (full run)
          </div>
        </div>

        {runsLoading ? (
          <Skeleton className="h-64 w-full" />
        ) : chartData.length === 0 ? (
          <EmptyState
            icon={Layers}
            title="No runs batched yet"
            hint='Click "Build runs" above to cluster and batch this window into rider runs.'
          />
        ) : (
          <div className="h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 16, right: 24, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#5B636B' }} />
                <YAxis domain={[0, 10]} ticks={[0, 2, 4, 6, 8, 10]} tick={{ fontSize: 11, fill: '#5B636B' }} />
                <Tooltip />
                <ReferenceLine
                  y={4}
                  stroke="#B7791F"
                  strokeDasharray="5 5"
                  label={{ value: 'Min / Break-even (4)', position: 'insideTopRight', fill: '#B7791F', fontSize: 11 }}
                />
                <ReferenceLine
                  y={8}
                  stroke="#1E7F4F"
                  strokeDasharray="5 5"
                  label={{ value: 'Target (8)', position: 'insideTopLeft', fill: '#1E7F4F', fontSize: 11 }}
                />
                <Bar dataKey="parcels" fill="#E8650A" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      {/* Ops Alerts Panel (missing_item, uncollected, underfilled) */}
      {metrics && (
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[16px] font-bold text-ink">
              Operations Alerts ({metrics.openAlertsCount || 0} open)
            </h2>
          </div>

          {(metrics.alerts || []).length === 0 ? (
            <div className="text-[13px] text-muted">No missing item, underfilled, or uncollected alerts.</div>
          ) : (
            <div className="space-y-2">
              {metrics.alerts.slice(0, 8).map((al) => (
                <div
                  key={al.id}
                  className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
                    al.resolved
                      ? 'bg-[#F8F9FA] border-line opacity-70'
                      : al.type === 'missing_item'
                      ? 'bg-amber-50 border-warning/30'
                      : 'bg-red-50 border-red-200'
                  }`}
                >
                  <div className="flex items-center gap-2.5 text-[13px]">
                    <StatusChip color={al.resolved ? 'grey' : al.type === 'missing_item' ? 'amber' : 'red'}>
                      {al.type.replace('_', ' ').toUpperCase()}
                    </StatusChip>
                    <span className="font-bold text-ink">Order #{al.orderId}</span>
                    <span className="text-muted">
                      {al.studentName} {al.room ? `(Room ${al.room})` : ''}
                    </span>
                  </div>
                  {!al.resolved && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={resolveAlertMut.isPending}
                      onClick={() => resolveAlertMut.mutate(al.id)}
                    >
                      Resolve
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Runs Table */}
      <Card className="p-4 space-y-3">
        <h2 className="text-[16px] font-bold text-ink">Rider Runs ({runs.length})</h2>
        {runs.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px] border-collapse">
              <thead>
                <tr className="border-b border-line text-[12px] text-muted uppercase">
                  <th className="py-2 pr-3">Run No</th>
                  <th className="py-2 px-3">Restaurants</th>
                  <th className="py-2 px-3">Parcels</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3">Rider Cost</th>
                  <th className="py-2 pl-3 text-right">Stops</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {runs.map((r) => {
                  const open = expandedRunId === r.id;
                  return (
                    <Fragment key={r.id}>
                      <tr className="hover:bg-[#F8F9FA]">
                        <td className="py-2.5 pr-3 font-bold text-ink">Run #{r.runNo}</td>
                        <td className="py-2.5 px-3 text-muted">
                          <span className="font-semibold text-ink">{r.restaurantCount}</span> —{' '}
                          {r.restaurantNames.join(', ')}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-ink">{r.parcelCount}/8</td>
                        <td className="py-2.5 px-3">
                          <StatusChip color={runChip(r.status)}>{r.status.replace('_', ' ')}</StatusChip>
                        </td>
                        <td className="py-2.5 px-3">
                          <PriceText value={r.riderCost} />
                        </td>
                        <td className="py-2.5 pl-3 text-right">
                          <button
                            type="button"
                            onClick={() => setExpandedRunId(open ? null : r.id)}
                            className="inline-flex items-center gap-1 text-[12px] font-semibold text-accent hover:underline"
                          >
                            {r.stops.length} stops
                            {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>
                        </td>
                      </tr>
                      {open && (
                        <tr>
                          <td colSpan={6} className="bg-[#F8F9FA] px-4 py-3 text-[12px] space-y-2">
                            <div className="font-semibold text-ink">
                              Route Distance: {r.totalDistanceKm} km • Stops:
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {r.stops.map((st) => (
                                <span
                                  key={st.seq}
                                  className="px-2.5 py-1 rounded-lg bg-white border border-line text-ink"
                                >
                                  {st.seq}. {st.name}{' '}
                                  {st.type === 'restaurant' ? `(${st.parcelCount}p)` : '(Gate)'}
                                </span>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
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
