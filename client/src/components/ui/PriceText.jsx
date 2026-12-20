export function PriceText({ value, className = '' }) {
  const num = Number(value || 0);
  const formatted = num % 1 === 0 ? String(num) : num.toFixed(2);
  return <span className={`font-semibold text-ink tabular-nums ${className}`}>Rs {formatted}</span>;
}
