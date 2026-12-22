const COLORS = {
  green: 'bg-successSoft text-success border-success/20',
  amber: 'bg-waitSoft text-warningText border-warning/25',
  red: 'bg-dangerSoft text-danger border-danger/20',
  grey: 'bg-[#F3F4F5] text-muted border-line',
};

export function StatusChip({ color = 'grey', className = '', children }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[12px] font-semibold whitespace-nowrap ${COLORS[color] || COLORS.grey} ${className}`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          color === 'green'
            ? 'bg-success'
            : color === 'amber'
            ? 'bg-warning'
            : color === 'red'
            ? 'bg-danger'
            : 'bg-muted'
        }`}
        aria-hidden="true"
      />
      {children}
    </span>
  );
}
