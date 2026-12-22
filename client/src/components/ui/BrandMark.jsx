import { Castle } from 'lucide-react';

export function BrandMark({ compact = false, subtitle = null }) {
  return (
    <div className="inline-flex items-center gap-2.5 whitespace-nowrap">
      <span
        className={`grid place-items-center bg-dark text-white shrink-0 ${
          compact ? 'w-[28px] h-[28px] rounded-[9px]' : 'w-[37px] h-[37px] rounded-[12px]'
        }`}
      >
        <Castle className={compact ? 'w-[17px] h-[17px]' : 'w-[22px] h-[22px]'} strokeWidth={1.9} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <div
          className={`font-extrabold text-ink tracking-[-0.7px] leading-tight ${
            compact ? 'text-[16px]' : 'text-[20px]'
          }`}
        >
          Campus Gate
        </div>
        {subtitle && (
          <div className="text-[11px] font-medium text-muted leading-tight truncate">{subtitle}</div>
        )}
      </div>
    </div>
  );
}
