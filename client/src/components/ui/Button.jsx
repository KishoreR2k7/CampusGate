import React from 'react';

const VARIANTS = {
  primary: 'bg-accentSolid text-white hover:bg-[#AD4600] border border-transparent',
  secondary: 'bg-white text-ink border border-line hover:border-accent',
  ghost: 'bg-transparent text-muted hover:text-ink hover:bg-tint/60 border border-transparent',
};

const SIZES = {
  sm: 'px-3 py-1.5 text-[12px] rounded-lg',
  md: 'px-4 py-2 text-[14px] rounded-xl',
  lg: 'px-5 py-2.5 text-[14px] rounded-xl',
};

export const Button = React.forwardRef(function Button(
  { variant = 'primary', size = 'md', className = '', type = 'button', children, ...props },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      className={`inline-flex items-center justify-center gap-1.5 font-semibold transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed ${VARIANTS[variant] || VARIANTS.primary} ${SIZES[size] || SIZES.md} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
});
