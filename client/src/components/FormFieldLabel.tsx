import React from 'react';

interface RequiredAsteriskProps {
  className?: string;
}

export function RequiredAsterisk({ className = '' }: RequiredAsteriskProps) {
  return (
    <>
      <span
        className={`ml-0.5 text-red-600 dark:text-red-400 font-semibold ${className}`}
        aria-hidden="true"
      >
        *
      </span>
      <span className="sr-only"> (required)</span>
    </>
  );
}

interface FormFieldLabelProps {
  htmlFor?: string;
  label: string;
  required?: boolean;
  optional?: boolean;
  meta?: string;
  size?: 'sm' | 'md';
  tone?: 'default' | 'muted';
  className?: string;
}

export function FormFieldLabel({
  htmlFor,
  label,
  required = false,
  optional = false,
  meta,
  size = 'sm',
  tone = 'default',
  className = '',
}: FormFieldLabelProps) {
  const sizeClass = size === 'md' ? 'text-sm' : 'text-xs';
  const toneClass =
    tone === 'muted'
      ? 'text-slate-600 dark:text-slate-400'
      : 'text-slate-700 dark:text-slate-300';
  const baseClass = `${sizeClass} font-medium ${toneClass}`;

  const content = (
    <>
      {label}
      {required && <RequiredAsterisk />}
      {!required && optional && (
        <span className="ml-1.5 font-normal text-slate-400 dark:text-slate-500">
          optional
        </span>
      )}
    </>
  );

  if (meta) {
    return (
      <div className={`flex items-baseline justify-between gap-2 mb-1.5 ${className}`}>
        {htmlFor ? (
          <label htmlFor={htmlFor} className={baseClass}>
            {content}
          </label>
        ) : (
          <span className={baseClass}>{content}</span>
        )}
        <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
          {meta}
        </span>
      </div>
    );
  }

  return htmlFor ? (
    <label htmlFor={htmlFor} className={`block mb-1.5 ${baseClass} ${className}`}>
      {content}
    </label>
  ) : (
    <span className={`block mb-1.5 ${baseClass} ${className}`}>{content}</span>
  );
}

