const TONES = {
  accent: 'bg-tint text-accentText border-accent/25',
  success: 'bg-successSoft text-success border-success/20',
  warning: 'bg-waitSoft text-warningText border-warning/25',
  danger: 'bg-dangerSoft text-danger border-danger/20',
  dark: 'bg-dark text-white border-transparent',
  neutral: 'bg-[#F3F4F5] text-muted border-line',
};

export function Badge({ tone = 'accent', className = '', children }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[12px] font-semibold whitespace-nowrap ${TONES[tone] || TONES.accent} ${className}`}
    >
      {children}
    </span>
  );
}
