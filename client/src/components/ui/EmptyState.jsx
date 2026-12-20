export function EmptyState({ icon: Icon, title, hint, action }) {
  return (
    <div className="p-6 rounded-xl border border-line bg-white text-center space-y-2">
      {Icon && (
        <div className="w-10 h-10 rounded-full bg-tint text-accent mx-auto flex items-center justify-center">
          <Icon className="w-5 h-5" aria-hidden="true" />
        </div>
      )}
      <div className="text-[16px] font-semibold text-ink">{title}</div>
      {hint && <p className="text-[12px] text-muted">{hint}</p>}
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}
