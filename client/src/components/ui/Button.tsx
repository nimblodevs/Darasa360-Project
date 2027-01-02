import React from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export const BUTTON_BASE_CLS =
  'inline-flex items-center justify-center rounded-lg font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-[#228B22]/50 dark:focus-visible:ring-offset-slate-950';

export const BUTTON_VARIANT_CLS: Record<ButtonVariant, string> = {
  primary: 'bg-[#228B22] hover:bg-[#1B6E1B] text-white',
  secondary:
    'bg-slate-900 hover:bg-slate-800 text-white dark:bg-slate-100 dark:hover:bg-white dark:text-slate-900',
  outline:
    'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800',
  ghost:
    'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100',
  danger:
    'bg-rose-600 hover:bg-rose-700 text-white focus-visible:ring-rose-500/50',
};

export const BUTTON_SIZE_CLS: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-9 px-3.5 text-sm gap-1.5',
  lg: 'h-10 px-4 text-sm gap-2',
};

export const BTN_PRIMARY = `${BUTTON_BASE_CLS} ${BUTTON_SIZE_CLS.lg} ${BUTTON_VARIANT_CLS.primary}`;
export const BTN_SECONDARY = `${BUTTON_BASE_CLS} ${BUTTON_SIZE_CLS.lg} ${BUTTON_VARIANT_CLS.secondary}`;
export const BTN_OUTLINE = `${BUTTON_BASE_CLS} ${BUTTON_SIZE_CLS.lg} ${BUTTON_VARIANT_CLS.outline}`;
export const BTN_GHOST = `${BUTTON_BASE_CLS} ${BUTTON_SIZE_CLS.md} ${BUTTON_VARIANT_CLS.ghost}`;
export const BTN_DANGER = `${BUTTON_BASE_CLS} ${BUTTON_SIZE_CLS.lg} ${BUTTON_VARIANT_CLS.danger}`;

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'md',
    type = 'button',
    loading = false,
    disabled,
    leftIcon,
    rightIcon,
    className = '',
    children,
    ...rest
  },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`${BUTTON_BASE_CLS} ${BUTTON_SIZE_CLS[size]} ${BUTTON_VARIANT_CLS[variant]} ${className}`}
      {...rest}
    >
      {loading ? <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" /> : leftIcon}
      <span>{children}</span>
      {!loading && rightIcon}
    </button>
  );
});
