import React from 'react';
import { ArrowRight } from 'lucide-react';

export type InfoCardTone = 'default' | 'positive' | 'warning' | 'danger';

export interface InfoCardItem {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: InfoCardTone;
  valueVariant?: 'numeric' | 'text';
  icon?: React.ComponentType<{ className?: string }>;
  active?: boolean;
  onClick?: () => void;
}

const VALUE_TONE_CLASS: Record<InfoCardTone, string> = {
  default: 'text-slate-900 dark:text-slate-100',
  positive: 'text-[#1B6E1B] dark:text-[#4ade80]',
  warning: 'text-amber-700 dark:text-amber-400',
  danger: 'text-red-600 dark:text-red-400',
};

const ICON_TONE_CLASS: Record<InfoCardTone, string> = {
  default: 'text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800',
  positive: 'text-[#1B6E1B] dark:text-[#4ade80] bg-[#228B22]/10 dark:bg-[#228B22]/20',
  warning: 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-500/15',
  danger: 'text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-500/15',
};

const ACTIVE_BAR_CLASS: Record<InfoCardTone, string> = {
  default: 'bg-[#1B6E1B] dark:bg-[#4ade80]',
  positive: 'bg-[#1B6E1B] dark:bg-[#4ade80]',
  warning: 'bg-amber-600 dark:bg-amber-400',
  danger: 'bg-red-600 dark:bg-red-400',
};

/**
 * Single-elevation KPI / info card following Darasa360° SaaS design rules:
 * hairline border, tabular numerals, zero pill clutter, optional click affordance.
 */
export function InfoCard({
  label,
  value,
  hint,
  tone = 'default',
  valueVariant = 'numeric',
  icon: Icon,
  onClick,
  loading = false,
  className = '',
}: InfoCardItem & { loading?: boolean; className?: string }) {
  const interactive = Boolean(onClick);
  const content = (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400 leading-snug">
          {label}
        </span>
        {interactive ? (
          <ArrowRight
            className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 group-hover:text-[#228B22] dark:group-hover:text-[#4ade80] group-hover:translate-x-0.5 transition-all duration-150 shrink-0 mt-0.5"
            aria-hidden="true"
          />
        ) : Icon ? (
          <span
            className={`w-7 h-7 rounded-lg inline-flex items-center justify-center shrink-0 -mt-0.5 ${ICON_TONE_CLASS[tone]}`}
            aria-hidden="true"
          >
            <Icon className="w-3.5 h-3.5" />
          </span>
        ) : null}
      </div>

      {loading ? (
        <div className="mt-3 h-7 w-16 rounded-md bg-slate-100 dark:bg-slate-800 animate-pulse" />
      ) : valueVariant === 'text' ? (
        <div
          className={`mt-2.5 font-display text-lg font-semibold tracking-tight leading-snug truncate ${VALUE_TONE_CLASS[tone]}`}
        >
          {value}
        </div>
      ) : (
        <p
          className={`mt-2.5 font-mono text-2xl sm:text-[26px] font-semibold tracking-tight leading-none tabular-nums ${VALUE_TONE_CLASS[tone]}`}
        >
          {value}
        </p>
      )}

      {hint !== undefined && hint !== null && hint !== '' && (
        <p className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400 leading-snug truncate">
          {hint}
        </p>
      )}
    </>
  );

  const baseClasses =
    'flex flex-col justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 text-left transition-colors duration-150';

  if (interactive) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`group ${baseClasses} hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50/50 dark:hover:bg-slate-800/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22] cursor-pointer ${className}`}
      >
        {content}
      </button>
    );
  }

  return <div className={`${baseClasses} ${className}`}>{content}</div>;
}

/**
 * Compact hairline-divided stat strip for embedding inside a hero panel
 * or rendering standalone without nested card clutter.
 */
export function InfoCardStrip({
  items,
  embedded = false,
  compact = false,
  loading = false,
  className = '',
}: {
  items: InfoCardItem[];
  embedded?: boolean;
  compact?: boolean;
  loading?: boolean;
  className?: string;
}) {
  const isFive = items.length === 5;
  const gridColsClass = isFive
    ? 'grid-cols-2 sm:grid-cols-5'
    : compact
      ? 'grid-cols-2 sm:grid-cols-4 xl:grid-cols-8'
      : 'grid-cols-2 sm:grid-cols-4';
  const wrapperClasses = embedded
    ? `border-t border-slate-200/80 dark:border-slate-800 grid ${gridColsClass} ${className}`
    : `rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid ${gridColsClass} overflow-hidden ${className}`;

  return (
    <div className={wrapperClasses}>
      {items.map((item, idx) => {
        const tone = item.tone ?? 'default';
        const Icon = item.icon;
        const borderClasses = isFive
          ? [
              idx === 4 ? 'col-span-2 sm:col-span-1' : '',
              idx % 2 === 1 && idx < 4 ? 'border-l border-slate-100 dark:border-slate-800' : '',
              idx >= 2 ? 'border-t border-slate-100 dark:border-slate-800 sm:border-t-0' : '',
              idx > 0 ? 'sm:border-l sm:border-slate-100 sm:dark:border-slate-800' : '',
            ]
              .filter(Boolean)
              .join(' ')
          : [
              idx % 2 === 1 ? 'border-l border-slate-100 dark:border-slate-800' : '',
              idx >= 2 ? 'border-t border-slate-100 dark:border-slate-800' : '',
              idx < 4 ? 'sm:border-t-0' : 'sm:border-t sm:border-slate-100 sm:dark:border-slate-800',
              idx % 4 === 0
                ? 'sm:border-l-0'
                : 'sm:border-l sm:border-slate-100 sm:dark:border-slate-800',
              compact ? 'xl:border-t-0' : '',
              compact
                ? idx === 0
                  ? 'xl:border-l-0'
                  : 'xl:border-l xl:border-slate-100 xl:dark:border-slate-800'
                : '',
            ]
              .filter(Boolean)
              .join(' ');

        const inner = compact ? (
          <>
            <div className="w-full min-w-0">
              <div className="flex items-center justify-between gap-1.5 min-w-0">
                <p
                  className="text-[11px] font-medium tracking-[0.01em] text-slate-500 dark:text-slate-400 leading-snug truncate"
                  title={item.label}
                >
                  {item.label}
                </p>
                {Icon && (
                  <span
                    className={`w-6 h-6 rounded-md inline-flex items-center justify-center shrink-0 transition-transform duration-150 ${
                      item.onClick ? 'group-hover:scale-105' : ''
                    } ${ICON_TONE_CLASS[tone]}`}
                    aria-hidden="true"
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                )}
              </div>
              {loading ? (
                <div className="mt-1.5 h-6 w-10 rounded-md bg-slate-100 dark:bg-slate-800 animate-pulse" />
              ) : item.valueVariant === 'text' ? (
                <p
                  className={`mt-1.5 font-display text-sm font-semibold tracking-tight leading-snug truncate ${VALUE_TONE_CLASS[tone]}`}
                >
                  {item.value}
                </p>
              ) : (
                <p
                  className={`mt-1.5 font-mono text-xl font-semibold tracking-tight leading-none tabular-nums ${VALUE_TONE_CLASS[tone]}`}
                >
                  {item.value}
                </p>
              )}
              {item.hint !== undefined && item.hint !== null && item.hint !== '' && (
                <p className="mt-1.5 text-[10px] text-slate-500 dark:text-slate-400 truncate leading-none tabular-nums">
                  {item.hint}
                </p>
              )}
            </div>
            {item.active && (
              <span
                aria-hidden="true"
                className={`absolute inset-x-0 bottom-0 h-[2px] ${ACTIVE_BAR_CLASS[tone]}`}
              />
            )}
          </>
        ) : (
          <>
            <div className="flex items-center gap-3.5 min-w-0">
              {Icon && (
                <span
                  className={`w-9 h-9 rounded-lg inline-flex items-center justify-center shrink-0 transition-transform duration-150 ${
                    item.onClick ? 'group-hover:scale-105' : ''
                  } ${ICON_TONE_CLASS[tone]}`}
                  aria-hidden="true"
                >
                  <Icon className="w-4 h-4" />
                </span>
              )}
              <div className="min-w-0">
                <p className="text-[11px] font-medium tracking-[0.01em] text-slate-500 dark:text-slate-400 leading-snug truncate">
                  {item.label}
                </p>
                {loading ? (
                  <div className="mt-1.5 h-6 w-12 rounded-md bg-slate-100 dark:bg-slate-800 animate-pulse" />
                ) : item.valueVariant === 'text' ? (
                  <p
                    className={`mt-1 font-display text-base font-semibold tracking-tight leading-snug truncate ${VALUE_TONE_CLASS[tone]}`}
                  >
                    {item.value}
                  </p>
                ) : (
                  <p
                    className={`mt-1 font-mono text-2xl font-semibold tracking-tight leading-none tabular-nums ${VALUE_TONE_CLASS[tone]}`}
                  >
                    {item.value}
                  </p>
                )}
                {item.hint !== undefined && item.hint !== null && item.hint !== '' && (
                  <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 truncate leading-none tabular-nums">
                    {item.hint}
                  </p>
                )}
              </div>
            </div>
            {item.active && (
              <span
                aria-hidden="true"
                className={`absolute inset-x-0 bottom-0 h-[2px] ${ACTIVE_BAR_CLASS[tone]}`}
              />
            )}
          </>
        );

        const activeSurface = item.active
          ? 'bg-slate-50/90 dark:bg-slate-800/50'
          : 'bg-white dark:bg-slate-900';
        const paddingClass = compact ? 'px-3 py-3' : 'px-5 py-4';

        if (item.onClick) {
          return (
            <button
              key={item.label}
              type="button"
              aria-pressed={item.active}
              onClick={item.onClick}
              className={`group relative flex items-center ${paddingClass} text-left transition-colors duration-150 cursor-pointer hover:bg-slate-50/90 dark:hover:bg-slate-800/45 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#228B22] ${activeSurface} ${borderClasses}`}
            >
              {inner}
            </button>
          );
        }

        return (
          <div
            key={item.label}
            className={`relative flex ${compact ? 'items-start' : 'items-center'} ${paddingClass} ${activeSurface} ${borderClasses}`}
          >
            {inner}
          </div>
        );
      })}
    </div>
  );
}
