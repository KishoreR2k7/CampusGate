export function Skeleton({ className = 'h-4 w-full' }) {
  return <div className={`animate-pulse rounded-lg bg-[#E9ECEF] ${className}`} aria-hidden="true" />;
}
