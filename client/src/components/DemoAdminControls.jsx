import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Clock,
  Layers,
  Play,
  RotateCcw,
  Sliders,
  UserCheck,
  X,
} from 'lucide-react';
import { http } from '../api/http';
import { useAuth } from '../context/AuthContext';
import { useToast } from './ui';

export function DemoAdminControls() {
  const { demoMode, user } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busyKey, setBusyKey] = useState(null);

  if (!demoMode || user?.role !== 'super_admin') {
    return null;
  }

  const runAction = async (key, endpoint, payload, successMsg) => {
    setBusyKey(key);
    try {
      const res = await http.post(endpoint, payload || {});
      await queryClient.invalidateQueries();
      showToast(typeof successMsg === 'function' ? successMsg(res.data) : successMsg, 'success');
    } catch (err) {
      showToast(err?.response?.data?.error?.message || `Action ${key} failed`, 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const actions = [
    {
      key: 'reset',
      label: "Reset tonight's data",
      icon: RotateCcw,
      onClick: () => runAction('reset', '/demo/reset', {}, "Tonight's demo data reset cleanly"),
    },
    {
      key: 'clock',
      label: 'Set clock: 38 min before window',
      icon: Clock,
      onClick: () =>
        runAction(
          'clock',
          '/demo/clock',
          { minutesBeforeWindow: 38 },
          'Demo clock set to 38 min before window'
        ),
    },
    {
      key: 'build',
      label: 'Build runs',
      icon: Layers,
      onClick: () =>
        runAction(
          'build',
          '/demo/build-runs',
          {},
          (d) => `Built ${d.confirmedRuns} confirmed run(s), ${d.fallbackRuns} fallback`
        ),
    },
    {
      key: 'simulate',
      label: 'Simulate runs (10x)',
      icon: Play,
      onClick: () =>
        runAction('simulate', '/demo/simulate', { speed: 10 }, 'Simulating runs at 10x speed'),
    },
    {
      key: 'jump',
      label: "Jump Karthik's order to at_gate",
      icon: UserCheck,
      onClick: () =>
        runAction(
          'jump',
          '/demo/jump-karthik',
          {},
          (d) => `Karthik Order #${d.orderId} is at_gate (OTP ${d.otp}, Shelf ${d.shelfNo})`
        ),
    },
    {
      key: 'uncollected',
      label: 'Trigger uncollected alert (15m+)',
      icon: AlertTriangle,
      onClick: () =>
        runAction(
          'uncollected',
          '/demo/trigger-uncollected',
          { minutesAgo: 21 },
          (d) => `Triggered 15m uncollected alert & 20m reminder for Order #${d.targetOrderId}`
        ),
    },
  ];

  return (
    <div className="fixed bottom-20 left-4 md:bottom-5 md:left-5 z-50">
      {open && (
        <div
          role="dialog"
          aria-label="Super Admin Demo Controls"
          className="mb-2 w-72 bg-white border border-line rounded-xl shadow-xl p-3 space-y-2"
        >
          <div className="flex items-center justify-between pb-1.5 border-b border-line">
            <span className="text-[12px] font-bold uppercase tracking-wider text-ink">
              Demo Controls
            </span>
            <button
              type="button"
              aria-label="Close Demo Controls"
              onClick={() => setOpen(false)}
              className="text-muted hover:text-ink p-0.5 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-1.5">
            {actions.map((act) => {
              const Icon = act.icon;
              const isBusy = busyKey === act.key;
              return (
                <button
                  key={act.key}
                  type="button"
                  disabled={busyKey !== null}
                  onClick={act.onClick}
                  className="w-full text-left px-3 py-2 rounded-lg border border-line bg-white hover:border-accent hover:bg-tint/50 text-[12px] font-semibold text-ink transition-colors flex items-center gap-2 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <Icon className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
                  <span className="flex-1 truncate">{isBusy ? 'Running...' : act.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-accentSolid text-white text-[12px] font-semibold shadow-md hover:bg-[#AD4600] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ink"
      >
        <Sliders className="w-3.5 h-3.5" aria-hidden="true" />
        Demo Controls
      </button>
    </div>
  );
}
