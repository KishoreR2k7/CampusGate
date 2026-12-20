import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { RotateCcw, Save, SlidersHorizontal } from 'lucide-react';
import {
  DEFAULT_ECONOMICS_CONFIG,
  breakEvenParcels,
  contributionCurve,
  exactBreakEvenParcels,
  monthly,
  perOrder,
} from '@shared/economics.js';
import { http } from '../../api/http';
import { Badge, Button, Card, PriceText, useToast } from '../../components/ui';

export function OpsSimulatorPage() {
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [ordersPerNight, setOrdersPerNight] = useState(150);
  const [parcelsPerRun, setParcelsPerRun] = useState(8);
  const [config, setConfig] = useState(DEFAULT_ECONOMICS_CONFIG);
  const [hydrated, setHydrated] = useState(false);

  const { data } = useQuery({
    queryKey: ['ops-economics-config'],
    queryFn: async () => (await http.get('/ops/economics-config')).data,
  });

  useEffect(() => {
    if (data?.config && !hydrated) {
      setConfig({
        basket_avg: Number(data.config.basket_avg),
        platform_fee_net: Number(data.config.platform_fee_net),
        commission_pct: Number(data.config.commission_pct),
        rider_cost_per_run: Number(data.config.rider_cost_per_run),
        desk_cost_per_order: Number(data.config.desk_cost_per_order),
        nudge_discount: Number(data.config.nudge_discount),
        min_parcels_per_run: Number(data.config.min_parcels_per_run),
        max_parcels_per_run: Number(data.config.max_parcels_per_run),
      });
      setHydrated(true);
    }
  }, [data, hydrated]);

  const saveMut = useMutation({
    mutationFn: async () => (await http.put('/ops/economics-config', config)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ops-economics-config'] });
      showToast('Saved economics defaults to server config', 'success');
    },
    onError: (err) => showToast(err?.response?.data?.error?.message || 'Save failed', 'error'),
  });

  const unit = perOrder(config, parcelsPerRun);
  const monthStats = monthly(config, ordersPerNight, 26, parcelsPerRun);
  const beStrict = breakEvenParcels(config);
  const beExact = exactBreakEvenParcels(config);
  const curve = contributionCurve(config, 8);
  const isNearBreakEven = Math.abs(unit.contribution) <= 0.5;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold text-ink">O2 Economics Simulator</h1>
          <p className="text-[13px] text-muted">
            Interactive unit economics calculated live in-browser via shared <code>/shared/economics.js</code>.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setOrdersPerNight(150);
              setParcelsPerRun(8);
              setConfig(DEFAULT_ECONOMICS_CONFIG);
            }}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Blueprint Defaults
          </Button>
          <Button size="sm" disabled={saveMut.isPending} onClick={() => saveMut.mutate()}>
            <Save className="w-3.5 h-3.5" />
            Save Defaults
          </Button>
        </div>
      </div>

      {/* Live Output KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-4 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-muted uppercase">
              Contribution / Order
            </span>
            {isNearBreakEven ? (
              <Badge tone="warning">Break-even (~4 parcels)</Badge>
            ) : unit.contribution >= 0 ? (
              <Badge tone="success">Profitable</Badge>
            ) : (
              <Badge tone="neutral">Below break-even</Badge>
            )}
          </div>
          <div
            className={`text-[28px] font-bold ${
              isNearBreakEven
                ? 'text-warning'
                : unit.contribution >= 0
                ? 'text-success'
                : 'text-red-600'
            }`}
          >
            Rs {unit.contribution.toFixed(2)}
          </div>
          <div className="text-[12px] text-muted">
            Break-even: {beExact ? `${beExact} parcels exact` : 'N/A'} (
            {beStrict ? `>= Rs 0 at ${beStrict} parcels` : 'loss at <=50'})
          </div>
        </Card>

        <Card className="p-4 space-y-1">
          <div className="text-[12px] font-semibold text-muted uppercase">
            1 Campus / Month (26 nights)
          </div>
          <div
            className={`text-[28px] font-bold ${
              monthStats.monthlyContribution >= 0 ? 'text-ink' : 'text-red-600'
            }`}
          >
            Rs {monthStats.monthlyContribution.toLocaleString('en-IN')}
          </div>
          <div className="text-[12px] text-muted">
            {monthStats.totalOrders.toLocaleString('en-IN')} orders/month @ {parcelsPerRun} parcels/run
          </div>
        </Card>

        <Card className="p-4 space-y-1 bg-tint/50 border-accent/25">
          <div className="text-[12px] font-semibold text-accent uppercase">
            25 Campuses Scale / Month
          </div>
          <div className="text-[28px] font-bold text-ink">
            Rs {monthStats.per25CampusesContribution.toLocaleString('en-IN')}
          </div>
          <div className="text-[12px] text-muted">
            {(monthStats.totalOrders * 25).toLocaleString('en-IN')} campus gate orders/month
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Sliders */}
        <Card className="lg:col-span-5 p-4 space-y-4">
          <div className="flex items-center gap-2 text-[15px] font-bold text-ink">
            <SlidersHorizontal className="w-4 h-4 text-accent" />
            Unit &amp; Scale Levers
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-[13px]">
              <span className="font-medium text-ink">Orders per night</span>
              <span className="font-bold text-accent">{ordersPerNight}</span>
            </div>
            <input
              type="range"
              min={50}
              max={300}
              step={5}
              value={ordersPerNight}
              onChange={(e) => setOrdersPerNight(Number(e.target.value))}
              aria-label="Orders per night"
              className="w-full accent-[#E8650A]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-[13px]">
              <span className="font-medium text-ink">Parcels per run</span>
              <span className="font-bold text-accent">{parcelsPerRun}</span>
            </div>
            <input
              type="range"
              min={1}
              max={8}
              step={1}
              value={parcelsPerRun}
              onChange={(e) => setParcelsPerRun(Number(e.target.value))}
              aria-label="Parcels per run"
              className="w-full accent-[#E8650A]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-[13px]">
              <span className="font-medium text-ink">Rider cost per run</span>
              <span className="font-bold text-accent">Rs {config.rider_cost_per_run}</span>
            </div>
            <input
              type="range"
              min={40}
              max={200}
              step={5}
              value={config.rider_cost_per_run}
              onChange={(e) =>
                setConfig((c) => ({ ...c, rider_cost_per_run: Number(e.target.value) }))
              }
              aria-label="Rider cost per run"
              className="w-full accent-[#E8650A]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-[13px]">
              <span className="font-medium text-ink">Commission %</span>
              <span className="font-bold text-accent">{config.commission_pct}%</span>
            </div>
            <input
              type="range"
              min={5}
              max={25}
              step={0.5}
              value={config.commission_pct}
              onChange={(e) =>
                setConfig((c) => ({ ...c, commission_pct: Number(e.target.value) }))
              }
              aria-label="Commission percentage"
              className="w-full accent-[#E8650A]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-[13px]">
              <span className="font-medium text-ink">Nudge discount</span>
              <span className="font-bold text-accent">Rs {config.nudge_discount}</span>
            </div>
            <input
              type="range"
              min={0}
              max={25}
              step={1}
              value={config.nudge_discount}
              onChange={(e) =>
                setConfig((c) => ({ ...c, nudge_discount: Number(e.target.value) }))
              }
              aria-label="Nudge discount"
              className="w-full accent-[#E8650A]"
            />
          </label>

          {/* Per-order math summary */}
          <div className="pt-3 border-t border-line space-y-1.5 text-[12px]">
            <div className="flex justify-between">
              <span className="text-muted">
                Revenue (Rs {config.platform_fee_net} fee + {config.commission_pct}% of Rs{' '}
                {config.basket_avg})
              </span>
              <PriceText value={unit.revenue} className="text-[12px] text-success" />
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Rider cost ({config.rider_cost_per_run} / {parcelsPerRun})</span>
              <span className="font-semibold text-ink">- Rs {unit.riderCost.toFixed(2)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Desk cost per order</span>
              <span className="font-semibold text-ink">- Rs {unit.deskCost.toFixed(2)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Window nudge discount</span>
              <span className="font-semibold text-ink">- Rs {unit.discount.toFixed(2)}</span>
            </div>
            <div className="pt-1.5 border-t border-line flex justify-between font-bold text-[13px]">
              <span>Contribution / Order</span>
              <span>Rs {unit.contribution.toFixed(2)}</span>
            </div>
          </div>
        </Card>

        {/* Line Chart: Contribution vs Parcels per Run */}
        <Card className="lg:col-span-7 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold text-ink">
              Contribution vs Parcels per Run (1 to 8)
            </h2>
            <Badge tone="accent">
              Break-even ~{beExact || 'N/A'} parcels
            </Badge>
          </div>

          <div className="h-[340px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={curve} margin={{ top: 16, right: 24, left: 4, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                <XAxis
                  dataKey="parcelsPerRun"
                  tick={{ fontSize: 12, fill: '#5B636B' }}
                  label={{ value: 'Parcels per Run', position: 'insideBottom', offset: -2, fontSize: 12 }}
                />
                <YAxis
                  tick={{ fontSize: 12, fill: '#5B636B' }}
                  tickFormatter={(v) => `Rs ${v}`}
                />
                <Tooltip formatter={(val) => [`Rs ${Number(val).toFixed(2)}`, 'Contribution']} />
                <ReferenceLine y={0} stroke="#5B636B" strokeDasharray="5 5" />
                <ReferenceLine
                  x={4}
                  stroke="#B7791F"
                  strokeDasharray="4 4"
                  label={{ value: '4 (Break-even)', position: 'top', fill: '#B7791F', fontSize: 11 }}
                />
                {beStrict && (
                  <ReferenceLine
                    x={beStrict}
                    stroke="#1E7F4F"
                    strokeDasharray="4 4"
                    label={{
                      value: `${beStrict} (>=Rs 0)`,
                      position: 'insideTopRight',
                      fill: '#1E7F4F',
                      fontSize: 11,
                    }}
                  />
                )}
                <Line
                  type="monotone"
                  dataKey="contribution"
                  stroke="#E8650A"
                  strokeWidth={3}
                  dot={{ r: 4, fill: '#E8650A' }}
                  activeDot={{ r: 6 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
    </div>
  );
}
