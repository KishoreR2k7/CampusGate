import { useTranslation } from 'react-i18next';

export function FillBar({ ordersCount = 0, target = 150, runsConfirmed = 0, className = '' }) {
  const { t } = useTranslation();
  const safeTarget = Math.max(1, Number(target));
  const pct = Math.min(100, Math.round((Number(ordersCount) / safeTarget) * 100));

  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex items-center justify-between text-[12px] font-semibold text-ink">
        <span>
          {t('home.fillLabel', {
            orders: ordersCount,
            target: safeTarget,
            runs: runsConfirmed,
          })}
        </span>
        <span className="text-accent">{pct}%</span>
      </div>
      <div
        className="h-2 w-full rounded-full bg-[#ECEEF2] overflow-hidden"
        role="progressbar"
        aria-valuenow={ordersCount}
        aria-valuemin={0}
        aria-valuemax={safeTarget}
      >
        <div
          className="h-full bg-accent rounded-full transition-all duration-300"
          style={{ width: `${Math.max(4, pct)}%` }}
        />
      </div>
    </div>
  );
}
