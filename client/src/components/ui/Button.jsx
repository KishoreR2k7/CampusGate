import React from 'react';

const VARIANTS = {
  primary: 'bg-accentSolid text-white hover:bg-accentHover border border-transparent',
  dark: 'bg-dark text-white hover:bg-[#2B333B] border border-transparent',
  secondary: 'bg-white text-ink border border-line hover:bg-[#F3F4F5] hover:border-ink/30',
  ghost: 'bg-transparent text-muted hover:text-ink hover:bg-[#F3F4F5] border border-transparent',
  danger: 'bg-dangerSoft text-danger border border-danger/20 hover:brightness-95',
};

const SIZES = {
  sm: 'px-3 py-1.5 text-[12px] rounded-xl min-h-[34px]',
  md: 'px-4 py-2.5 text-[14px] rounded-xl min-h-[42px]',
  lg: 'px-5 py-3 text-[14px] rounded-xl min-h-[46px]',
};

export const Button = React.forwardRef(function Button(
  { variant = 'primary', size = 'md', className = '', type = 'button', children, ...props },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      className={`inline-flex items-center justify-center gap-2 font-semibold transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#244F42] focus-visible:ring-offset-1 disabled:opacity-45 disabled:cursor-not-allowed ${VARIANTS[variant] || VARIANTS.primary} ${SIZES[size] || SIZES.md} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
});
