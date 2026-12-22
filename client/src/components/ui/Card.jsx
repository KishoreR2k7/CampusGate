export function Card({ className = '', children, ...props }) {
  return (
    <div
      className={`bg-white border border-cardLine rounded-[18px] shadow-card min-w-0 ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}
