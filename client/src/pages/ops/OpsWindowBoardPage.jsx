import { Fragment, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChevronDown, ChevronUp, Layers, Play } from 'lucide-react';
import { http } from '../../api/http';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../hooks/useSocket';
import { Button, Card, EmptyState, PriceText, Skeleton, StatusChip, useToast } from '../../components/ui';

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
          <h1 className="text-[28px] font-extrabold tracking-[-1px] text-ink">Window board</h1>
          <p className="text-[13px] text-muted">
            Monitor batching fill, parcel density per run, rider unit cost, and real-time dispatch.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StatusChip color={connected ? 'green' : 'grey'}>
            {connected ? 'Live Socket' : 'Sync'}
          </StatusChip>

          <select
            value={activeWindowId || ''}
            onChange={(e) => setSelectedWindowId(Number(e.target.value))}
            aria-label="Select window instance"
            className="px-3 py-2 rounded-xl border border-line text-[13px] bg-white text-ink"
          >
            {windows.map((w) => (
              <option key={w.id} value={w.id}>
                {w.campusName} · {w.label} ({w.date}) [{w.status}]
              </option>
            ))}
          </select>

          <Button
            size="sm"
            variant="secondary"
            disabled={!activeWindowId || buildMut.isPending}
            onClick={() => buildMut.mutate()}
          >
            <Layers className="w-4 h-4" aria-hidden="true" />
            {buildMut.isPending ? 'Building...' : 'Build runs'}
          </Button>

          {demoMode && (
            <Button
              size="sm"
              disabled={!activeWindowId || simMut.isPending}
              onClick={() => simMut.mutate()}
            >
              <Play className="w-4 h-4" aria-hidden="true" />
              Simulate (10×)
            </Button>
          )}
        </div>
      </div>

      {/* KPI Cards matching Campus-Gate-UI */}
      {winLoading || metricsLoading ? (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-28 w-full rounded-[18px]" />
          ))}
        </div>
      ) : metrics ? (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <Card className="p-5 cg-dash-kpi">
            <p className="text-[13px] text-muted font-medium">Orders</p>
            <div className="text-[26px] font-extrabold tracking-[-0.8px] text-ink mt-2">
              {metrics.orders}
            </div>
            <div className="text-[12px] text-muted mt-1">{metrics.fillPct}% fill · {metrics.parcels} legs</div>
          </Card>

          <Card className="p-5 cg-dash-kpi">
            <p className="text-[13px] text-muted font-medium">Runs</p>
            <div className="text-[26px] font-extrabold tracking-[-0.8px] text-ink mt-2">
              {metrics.runs.confirmed}
              <span className="text-[14px] text-muted font-normal"> / {metrics.runs.total}</span>
            </div>
            <div className="text-[12px] text-muted mt-1">{metrics.runs.fallback} fallback</div>
          </Card>

          <Card className="p-5 cg-dash-kpi">
            <p className="text-[13px] text-muted font-medium">Parcels / run</p>
            <div className="text-[26px] font-extrabold tracking-[-0.8px] text-ink mt-2">
              {metrics.avgParcelsPerRun}
            </div>
            <div className="text-[12px] text-muted mt-1">{metrics.avgRestaurantsPerRun} kitchens/run</div>
          </Card>

          <Card className="p-5 cg-dash-kpi">
            <p className="text-[13px] text-muted font-medium">Cost / order</p>
            <div className="text-[26px] font-extrabold tracking-[-0.8px] text-ink mt-2">
              <PriceText value={metrics.costPerOrder} className="text-[26px]" />
            </div>
            <div className="text-[12px] text-muted mt-1">Rev Rs {metrics.revenuePerOrder}/ord</div>
          </Card>

          <Card className="p-5 cg-dash-kpi">
            <p className="text-[13px] text-muted font-medium">Contribution</p>
            <div
              className={`text-[26px] font-extrabold tracking-[-0.8px] mt-2 ${
                metrics.contributionPerOrder >= 0 ? 'text-success' : 'text-danger'
              }`}
            >
              Rs {metrics.contributionPerOrder.toFixed(2)}
            </div>
            <div className="text-[12px] text-muted mt-1">
              Total Rs {metrics.contributionTotal.toFixed(2)}
            </div>
          </Card>
        </div>
      ) : null}

      {/* Recharts BarChart matching Campus-Gate-UI emerald/amber threshold bars */}
      <Card className="p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[20px] font-extrabold tracking-[-0.5px] text-ink">Parcels per run</h2>
          <span className="text-[12px] text-muted font-medium">4 break-even · 8 target</span>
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
          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 16, right: 24, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#5B636B' }} />
                <YAxis domain={[0, 10]} ticks={[0, 2, 4, 6, 8, 10]} tick={{ fontSize: 11, fill: '#5B636B' }} />
                <Tooltip />
                <ReferenceLine
                  y={4}
                  stroke="#25343C"
                  strokeDasharray="6 4"
                  label={{ value: '4 break-even', position: 'insideTopRight', fill: '#B7791F', fontSize: 11 }}
                />
                <ReferenceLine
                  y={8}
                  stroke="#25343C"
                  strokeDasharray="6 4"
                  label={{ value: '8 target', position: 'insideTopLeft', fill: '#1E7F4F', fontSize: 11 }}
                />
                <Bar dataKey="parcels" radius={[5, 5, 0, 0]}>
                  {chartData.map((entry, idx) => (
                    <Cell
                      key={`bar-${idx}`}
                      fill={entry.parcels < 4 ? '#B7791F' : '#31805E'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      {/* Runs Table */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[20px] font-extrabold tracking-[-0.5px] text-ink">
            Delivery runs ({runs.length})
          </h2>
        </div>

        {runs.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[14px] border-collapse">
              <thead>
                <tr className="border-b border-[#EEEEEE] text-[12px] text-muted">
                  <th className="py-3 pr-3 font-semibold">Run</th>
                  <th className="py-3 px-3 font-semibold">Restaurants</th>
                  <th className="py-3 px-3 font-semibold">Parcels</th>
                  <th className="py-3 px-3 font-semibold">Rider cost</th>
                  <th className="py-3 px-3 font-semibold">Status</th>
                  <th className="py-3 pl-3 font-semibold text-right">Stops</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEEEEE]">
                {runs.map((r) => {
                  const open = expandedRunId === r.id;
                  return (
                    <Fragment key={r.id}>
                      <tr className="hover:bg-[#FAFBFB]">
                        <td className="py-3.5 pr-3 font-bold text-ink whitespace-nowrap">
                          #{r.runNo}
                        </td>
                        <td className="py-3.5 px-3 text-muted">
                          <span className="font-semibold text-ink">{r.restaurantCount}</span> —{' '}
                          {r.restaurantNames.join(', ')}
                        </td>
                        <td className="py-3.5 px-3 font-semibold text-ink whitespace-nowrap">
                          {r.parcelCount}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <PriceText value={r.riderCost} />
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <StatusChip color={runChip(r.status)}>{r.status.replace('_', ' ')}</StatusChip>
                        </td>
                        <td className="py-3.5 pl-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setExpandedRunId(open ? null : r.id)}
                            className="inline-flex items-center gap-1 text-[13px] font-semibold text-success hover:underline"
                          >
                            {r.stops.length} stops
                            {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          </button>
                        </td>
                      </tr>
                      {open && (
                        <tr>
                          <td colSpan={6} className="bg-[#FAFBFB] px-4 py-3 text-[12px] space-y-2">
                            <div className="font-semibold text-ink">
                              Route Distance: {r.totalDistanceKm} km · Stops:
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {r.stops.map((st) => (
                                <span
                                  key={st.seq}
                                  className="px-2.5 py-1 rounded-xl bg-white border border-line text-ink"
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

      {/* Open Alerts Panel */}
      {metrics && (
        <Card className="p-5 space-y-3">
          <h3 className="text-[16px] font-bold text-ink">
            Open alerts ({metrics.openAlertsCount || 0})
          </h3>
          {(metrics.alerts || []).length === 0 ? (
            <p className="text-[13px] text-muted">All clear — no missing item, underfilled, or uncollected alerts.</p>
          ) : (
            <div className="space-y-2">
              {metrics.alerts.slice(0, 8).map((al) => (
                <div
                  key={al.id}
                  className={`p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-2 ${
                    al.resolved ? 'bg-[#F3F4F5] opacity-65' : 'bg-tint'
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
    </div>
  );
}
