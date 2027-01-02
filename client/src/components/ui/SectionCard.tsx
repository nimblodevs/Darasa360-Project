import React from 'react';

export const CARD_SURFACE_CLS =
  'rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden';

export interface SectionCardProps {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  count?: number | string;
  actions?: React.ReactNode;
  footer?: React.ReactNode;
  padded?: boolean;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}

/**
 * Single-elevation hairline container used for tables, lists, and forms.
 * Keeps headers, spacing, and dark/light borders uniform across the app.
 */
export function SectionCard({
  title,
  subtitle,
  count,
  actions,
  footer,
  padded = false,
  className = '',
  bodyClassName = '',
  children,
}: SectionCardProps) {
  const hasHeader = Boolean(title || subtitle || actions || count !== undefined);

  return (
    <section className={`${CARD_SURFACE_CLS} ${className}`}>
      {hasHeader && (
        <div className="px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            {title && (
              <div className="flex items-baseline gap-2 min-w-0">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {title}
                </h3>
                {count !== undefined && (
                  <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                    {count}
                  </span>
                )}
              </div>
            )}
            {subtitle && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                {subtitle}
              </p>
            )}
          </div>
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </div>
      )}

      <div className={`${padded ? 'p-5 sm:p-6' : ''} ${bodyClassName}`}>{children}</div>

      {footer && (
        <div className="px-5 sm:px-6 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60">
          {footer}
        </div>
      )}
    </section>
  );
}
