const TONES = {
  accent: 'bg-tint text-accentText border-accent/25',
  success: 'bg-emerald-50 text-success border-success/25',
  warning: 'bg-amber-50 text-warningText border-warning/30',
  neutral: 'bg-[#F6F7F9] text-muted border-line',
};

export function Badge({ tone = 'accent', className = '', children }) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[12px] font-semibold ${TONES[tone] || TONES.accent} ${className}`}
    >
      {children}
    </span>
  );
}
