import React from 'react';

export const INPUT_CLS =
  'h-10 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]/30 focus-visible:border-[#228B22] disabled:opacity-60 disabled:cursor-not-allowed';

export const SELECT_CLS = `${INPUT_CLS} pr-8`;

export const TEXTAREA_CLS =
  'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]/30 focus-visible:border-[#228B22] disabled:opacity-60 disabled:cursor-not-allowed';

export const LABEL_CLS =
  'block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5';

const INVALID_CLS =
  'border-rose-500 dark:border-rose-500 focus-visible:ring-rose-500/25 focus-visible:border-rose-500';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  mono?: boolean;
  invalid?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(
  { mono = false, invalid = false, className = '', ...rest },
  ref
) {
  return (
    <input
      ref={ref}
      aria-invalid={invalid || rest['aria-invalid'] || undefined}
      className={`${INPUT_CLS} ${mono ? 'font-mono tabular-nums' : ''} ${invalid ? INVALID_CLS : ''} ${className}`}
      {...rest}
    />
  );
});

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  invalid?: boolean;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { invalid = false, className = '', children, ...rest },
  ref
) {
  return (
    <select
      ref={ref}
      aria-invalid={invalid || rest['aria-invalid'] || undefined}
      className={`${SELECT_CLS} ${invalid ? INVALID_CLS : ''} ${className}`}
      {...rest}
    >
      {children}
    </select>
  );
});

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { invalid = false, rows = 3, className = '', ...rest },
  ref
) {
  return (
    <textarea
      ref={ref}
      rows={rows}
      aria-invalid={invalid || rest['aria-invalid'] || undefined}
      className={`${TEXTAREA_CLS} ${invalid ? INVALID_CLS : ''} ${className}`}
      {...rest}
    />
  );
});

export interface FieldProps {
  label: string;
  htmlFor?: string;
  required?: boolean;
  hint?: string;
  error?: string | null;
  className?: string;
  children: React.ReactNode;
}

export function Field({
  label,
  htmlFor,
  required = false,
  hint,
  error,
  className = '',
  children,
}: FieldProps) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className={LABEL_CLS}>
        {label}
        {required && (
          <span className="ml-0.5 text-rose-600 dark:text-rose-400" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {children}
      {error ? (
        <p role="alert" className="mt-1 text-xs text-rose-600 dark:text-rose-400">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">{hint}</p>
      ) : null}
    </div>
  );
}
