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
import {
  DEFAULT_ECONOMICS_CONFIG,
  breakEvenParcels,
  contributionCurve,
  exactBreakEvenParcels,
  monthly,
  perOrder,
} from '@shared/economics.js';
import { http } from '../../api/http';
import { Button, Card, PriceText, StatusChip, useToast } from '../../components/ui';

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
      showToast('Saved economics defaults', 'success');
    },
    onError: (err) => showToast(err?.response?.data?.error?.message || 'Save failed', 'error'),
  });

  const unit = perOrder(config, parcelsPerRun);
  const monthStats = monthly(config, ordersPerNight, 26, parcelsPerRun);
  const beStrict = breakEvenParcels(config);
  const beExact = exactBreakEvenParcels(config);
  const curve = contributionCurve(config, 8);
  const isBelowBreakEven = beExact ? parcelsPerRun < beExact : unit.contribution < 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] font-extrabold tracking-[-1px] text-ink">Economics</h1>
        <p className="text-[13px] text-muted">
          Interactive unit economics calculated live via shared <code>/shared/economics.js</code>.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Nightly Assumptions Card matching Campus-Gate-UI */}
        <Card className="lg:col-span-5 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[20px] font-extrabold tracking-[-0.5px] text-ink">
              Nightly assumptions
            </h2>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setOrdersPerNight(150);
                setParcelsPerRun(8);
                setConfig(DEFAULT_ECONOMICS_CONFIG);
              }}
            >
              Reset
            </Button>
          </div>

          <label className="block space-y-1.5">
            <div className="flex justify-between text-[14px]">
              <span className="font-medium text-ink">Orders per night</span>
              <b className="text-ink">{ordersPerNight}</b>
            </div>
            <input
              type="range"
              min={50}
              max={300}
              step={5}
              value={ordersPerNight}
              onChange={(e) => setOrdersPerNight(Number(e.target.value))}
              aria-label="Orders per night"
              className="w-full accent-success cursor-pointer"
            />
          </label>

          <label className="block space-y-1.5">
            <div className="flex justify-between text-[14px]">
              <span className="font-medium text-ink">Parcels per run</span>
              <b className="text-ink">{parcelsPerRun}</b>
            </div>
            <input
              type="range"
              min={1}
              max={8}
              step={1}
              value={parcelsPerRun}
              onChange={(e) => setParcelsPerRun(Number(e.target.value))}
              aria-label="Parcels per run"
              className="w-full accent-success cursor-pointer"
            />
          </label>

          <label className="block space-y-1.5">
            <div className="flex justify-between text-[14px]">
              <span className="font-medium text-ink">Rider cost (₹)</span>
              <b className="text-ink">{config.rider_cost_per_run}</b>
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
              className="w-full accent-success cursor-pointer"
            />
          </label>

          <label className="block space-y-1.5">
            <div className="flex justify-between text-[14px]">
              <span className="font-medium text-ink">Commission (%)</span>
              <b className="text-ink">{config.commission_pct}%</b>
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
              className="w-full accent-success cursor-pointer"
            />
          </label>

          <label className="block space-y-1.5">
            <div className="flex justify-between text-[14px]">
              <span className="font-medium text-ink">Discount per order (₹)</span>
              <b className="text-ink">{config.nudge_discount}</b>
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
              className="w-full accent-success cursor-pointer"
            />
          </label>

          <div className="pt-3 border-t border-[#EAEBEC] space-y-1.5 text-[12px] text-muted">
            <div className="flex justify-between">
              <span>
                Revenue (₹{config.platform_fee_net} + {config.commission_pct}% of ₹{config.basket_avg})
              </span>
              <PriceText value={unit.revenue} className="text-success" />
            </div>
            <div className="flex justify-between">
              <span>Rider cost (₹{config.rider_cost_per_run} ÷ {parcelsPerRun})</span>
              <span className="font-semibold text-ink">- ₹{unit.riderCost.toFixed(2)}</span>
            </div>
            <div className="flex justify-between">
              <span>Desk + nudge</span>
              <span className="font-semibold text-ink">
                - ₹{(unit.deskCost + unit.discount).toFixed(2)}
              </span>
            </div>
          </div>

          <Button className="w-full" disabled={saveMut.isPending} onClick={() => saveMut.mutate()}>
            Save defaults
          </Button>
        </Card>

        {/* Right: Hero Contribution + Break-even Chart matching Campus-Gate-UI */}
        <div className="lg:col-span-7 space-y-5">
          <Card className="p-5 cg-dash-kpi space-y-3">
            <p className="text-[13px] font-medium text-muted">Contribution per order</p>
            <div
              className={`text-[38px] font-extrabold tracking-[-1.2px] leading-none ${
                unit.contribution < 0 ? 'text-warning' : 'text-success'
              }`}
            >
              Rs {unit.contribution.toFixed(2)}
            </div>
            <div className="space-y-1.5 pt-2 border-t border-[#EAEBEC] text-[14px]">
              <div className="flex justify-between">
                <span className="text-muted">Per month (26 nights)</span>
                <b className="text-ink">
                  Rs {monthStats.monthlyContribution.toLocaleString('en-IN')}
                </b>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">25 campuses / month</span>
                <b className="text-ink">
                  Rs {monthStats.per25CampusesContribution.toLocaleString('en-IN')}
                </b>
              </div>
            </div>
          </Card>

          <Card className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[16px] font-bold text-ink">Contribution vs. parcels per run</h3>
              <StatusChip color={isBelowBreakEven ? 'amber' : 'green'}>
                {beExact
                  ? `Break-even ≈ ${beExact} · Positive at ${beStrict}`
                  : 'No break-even at this margin'}
              </StatusChip>
            </div>

            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={curve} margin={{ top: 16, right: 24, left: 4, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                  <XAxis
                    dataKey="parcelsPerRun"
                    tick={{ fontSize: 12, fill: '#5B636B' }}
                  />
                  <YAxis
                    tick={{ fontSize: 12, fill: '#5B636B' }}
                    tickFormatter={(v) => `₹${v}`}
                  />
                  <Tooltip formatter={(val) => [`Rs ${Number(val).toFixed(2)}`, 'Contribution']} />
                  <ReferenceLine y={0} stroke="#888888" strokeDasharray="4 4" />
                  <ReferenceLine
                    x={4}
                    stroke="#B7791F"
                    strokeDasharray="5 4"
                    label={{ value: '4 break-even', position: 'top', fill: '#B7791F', fontSize: 11 }}
                  />
                  {beStrict && (
                    <ReferenceLine
                      x={beStrict}
                      stroke="#1E7F4F"
                      strokeDasharray="4 4"
                      label={{
                        value: `${beStrict} (+ve)`,
                        position: 'insideTopRight',
                        fill: '#1E7F4F',
                        fontSize: 11,
                      }}
                    />
                  )}
                  <Line
                    type="monotone"
                    dataKey="contribution"
                    stroke="#1E7F4F"
                    strokeWidth={3}
                    dot={{ r: 4, fill: '#1F2328' }}
                    activeDot={{ r: 6, fill: '#E8650A' }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
