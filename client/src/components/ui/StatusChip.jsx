const COLORS = {
  green: 'bg-emerald-50 text-success border-success/25',
  amber: 'bg-amber-50 text-warningText border-warning/30',
  red: 'bg-red-50 text-red-700 border-red-200',
  grey: 'bg-[#F6F7F9] text-muted border-line',
};

export function StatusChip({ color = 'grey', className = '', children }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[12px] font-semibold ${COLORS[color] || COLORS.grey} ${className}`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          color === 'green'
            ? 'bg-success'
            : color === 'amber'
            ? 'bg-warning'
            : color === 'red'
            ? 'bg-red-600'
            : 'bg-muted'
        }`}
        aria-hidden="true"
      />
      {children}
    </span>
  );
}
