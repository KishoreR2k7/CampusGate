export function Card({ className = '', children, ...props }) {
  return (
    <div
      className={`bg-white border border-line rounded-xl shadow-xs ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}
