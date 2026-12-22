import { CheckCircle2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export function FillBar({ ordersCount = 0, target = 150, runsConfirmed = 0, className = '' }) {
  const { t } = useTranslation();
  const safeTarget = Math.max(1, Number(target));
  const pct = Math.min(100, Math.round((Number(ordersCount) / safeTarget) * 100));

  return (
    <div className={`space-y-2 ${className}`}>
      <div
        className="h-2 w-full rounded-full bg-black/[0.08] overflow-hidden"
        role="progressbar"
        aria-valuenow={ordersCount}
        aria-valuemin={0}
        aria-valuemax={safeTarget}
      >
        <div
          className="h-full bg-success rounded-full transition-all duration-300"
          style={{ width: `${Math.max(4, pct)}%` }}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] font-semibold">
        <span className="text-ink">
          {t('home.fillLabel', {
            orders: ordersCount,
            target: safeTarget,
            runs: runsConfirmed,
          })}
        </span>
        <span className="inline-flex items-center gap-1 text-success">
          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
          {pct}% full
        </span>
      </div>
    </div>
  );
}
