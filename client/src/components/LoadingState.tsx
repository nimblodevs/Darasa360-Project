import React from 'react';

export type LoadingStateVariant = 'overlay' | 'inline' | 'table' | 'page';
export type LoadingStateSize = 'sm' | 'md' | 'lg';

export interface LoadingStateProps {
  /** Short accessible message shown beside or beneath the indicator. */
  label?: string;
  /** Optional secondary hint shown in `page`, `table`, and `overlay` variants. */
  description?: string;
  /** Visual layout variant matched to where loading occurs. */
  variant?: LoadingStateVariant;
  /** Controls indicator and text scale. */
  size?: LoadingStateSize;
  /** Optional extra class names for positioning overrides. */
  className?: string;
}

const SPINNER_PX: Record<LoadingStateSize, string> = {
  sm: 'w-3.5 h-3.5',
  md: 'w-4.5 h-4.5',
  lg: 'w-7 h-7',
};

const LABEL_SIZES: Record<LoadingStateSize, string> = {
  sm: 'text-xs',
  md: 'text-xs',
  lg: 'text-sm',
};

function SpinnerMark({ size }: { size: LoadingStateSize }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`${SPINNER_PX[size]} shrink-0 animate-spin`}
    >
      <circle
        cx="12"
        cy="12"
        r="9.5"
        stroke="currentColor"
        strokeWidth="2.5"
        className="text-slate-200 dark:text-slate-700"
      />
      <path
        d="M12 2.5a9.5 9.5 0 0 1 9.5 9.5"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        className="text-[#228B22] dark:text-[#4ade80]"
      />
    </svg>
  );
}

/**
 * Reusable Darasa360° loading indicator supporting frosted table/section overlays,
 * structured shimmer table placeholders, polished page loaders, and compact inline states.
 */
export function LoadingState({
  label = 'Loading…',
  description,
  variant = 'inline',
  size = variant === 'page' ? 'lg' : 'md',
  className = '',
}: LoadingStateProps) {
  if (variant === 'overlay') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label={label}
        className={`absolute inset-0 z-20 flex items-center justify-center bg-white/60 dark:bg-slate-900/60 backdrop-blur-[2px] animate-darasa-fade-in ${className}`}
      >
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-0.5 bg-[#228B22]/15 dark:bg-[#4ade80]/15 overflow-hidden"
        >
          <div className="h-full w-full bg-[#228B22] dark:bg-[#4ade80] animate-darasa-progress" />
        </div>

        <div className="inline-flex items-center gap-3 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg">
          <SpinnerMark size={size} />
          <div className="min-w-0 text-left">
            <p className={`${LABEL_SIZES[size]} font-semibold text-slate-900 dark:text-slate-100 leading-tight`}>
              {label}
            </p>
            {description && (
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-tight">
                {description}
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'table') {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`relative overflow-hidden py-10 px-6 ${className}`}
      >
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-0.5 bg-[#228B22]/12 dark:bg-[#4ade80]/12 overflow-hidden"
        >
          <div className="h-full w-full bg-[#228B22] dark:bg-[#4ade80] animate-darasa-progress" />
        </div>

        <div className="max-w-sm mx-auto flex flex-col items-center text-center">
          <div className="w-11 h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xs flex items-center justify-center mb-3">
            <SpinnerMark size="md" />
          </div>
          <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            {label}
          </p>
          {description && (
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {description}
            </p>
          )}
          <div aria-hidden="true" className="mt-5 w-full space-y-2">
            <div className="h-2.5 w-full rounded bg-slate-100 dark:bg-slate-800 darasa-skeleton" />
            <div className="h-2.5 w-5/6 mx-auto rounded bg-slate-100 dark:bg-slate-800 darasa-skeleton" />
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'page') {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`flex flex-col items-center justify-center min-h-[300px] py-16 px-6 text-center animate-darasa-fade-in ${className}`}
      >
        <div className="w-full max-w-xs flex flex-col items-center">
          <div className="w-14 h-14 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex items-center justify-center mb-4">
            <SpinnerMark size={size} />
          </div>
          <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            {label}
          </p>
          {description && (
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {description}
            </p>
          )}
          <div
            aria-hidden="true"
            className="mt-5 w-36 h-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
          >
            <div className="h-full w-full rounded-full bg-[#228B22] dark:bg-[#4ade80] animate-darasa-progress" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <span
      role="status"
      aria-live="polite"
      className={`inline-flex items-center gap-2 text-slate-600 dark:text-slate-300 ${LABEL_SIZES[size]} font-medium ${className}`}
    >
      <SpinnerMark size={size} />
      <span>{label}</span>
    </span>
  );
}

export interface TableSkeletonColumn {
  key: string;
  align?: 'left' | 'center' | 'right';
}

export interface TableSkeletonRowsProps {
  columns: TableSkeletonColumn[];
  rows?: number;
  cellPad?: string;
  rowHeight?: string;
}

const SKELETON_PRIMARY_WIDTHS = ['w-3/4', 'w-2/3', 'w-4/5', 'w-3/5', 'w-5/6'];
const SKELETON_SUB_WIDTHS = ['w-2/5', 'w-1/2', 'w-1/3', 'w-2/5', 'w-3/5'];

/**
 * Reusable shimmer skeleton rows matching the target DataTable column alignment
 * (including a two-line primary cell skeleton) so initial loads stay visually steady.
 */
export function TableSkeletonRows({
  columns,
  rows = 5,
  cellPad = 'px-4 py-3',
  rowHeight = 'h-12',
}: TableSkeletonRowsProps) {
  return (
    <>
      {Array.from({ length: rows }).map((_, rowIdx) => (
        <tr key={`skeleton-row-${rowIdx}`} className={rowHeight} aria-hidden="true">
          {columns.map((col, colIdx) => {
            if (col.align === 'right') {
              return (
                <td key={col.key} className={cellPad}>
                  <div className="ml-auto h-3.5 w-14 rounded-md bg-slate-100 dark:bg-slate-800 darasa-skeleton" />
                </td>
              );
            }
            if (col.align === 'center') {
              return (
                <td key={col.key} className={cellPad}>
                  <div className="mx-auto h-3.5 w-16 rounded-md bg-slate-100 dark:bg-slate-800 darasa-skeleton" />
                </td>
              );
            }
            if (colIdx === 0) {
              return (
                <td key={col.key} className={cellPad}>
                  <div className="space-y-1.5">
                    <div
                      className={`h-3.5 rounded-md bg-slate-200/80 dark:bg-slate-700/80 darasa-skeleton ${
                        SKELETON_PRIMARY_WIDTHS[rowIdx % SKELETON_PRIMARY_WIDTHS.length]
                      }`}
                    />
                    <div
                      className={`h-2.5 rounded bg-slate-100 dark:bg-slate-800 darasa-skeleton ${
                        SKELETON_SUB_WIDTHS[rowIdx % SKELETON_SUB_WIDTHS.length]
                      }`}
                    />
                  </div>
                </td>
              );
            }
            const widthClass = SKELETON_PRIMARY_WIDTHS[(rowIdx + colIdx) % SKELETON_PRIMARY_WIDTHS.length];
            return (
              <td key={col.key} className={cellPad}>
                <div className={`h-3.5 rounded-md bg-slate-100 dark:bg-slate-800 darasa-skeleton ${widthClass}`} />
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}
