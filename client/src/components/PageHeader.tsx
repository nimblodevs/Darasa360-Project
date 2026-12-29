import type { ReactNode } from 'react';
import { ArrowLeft, type LucideIcon } from 'lucide-react';

export type PageHeaderVariant = 'brand' | 'surface' | 'archived';

export interface PageHeaderBreadcrumbItem {
  label: string;
  onClick?: () => void;
}

export interface PageHeaderBackAction {
  label: string;
  onClick: () => void;
}

export interface PageHeaderAside {
  label?: string;
  value: ReactNode;
  hint?: ReactNode;
}

export interface PageHeaderProps {
  /** Main page heading rendered inside the header band */
  title: ReactNode;
  /** Optional suffix / badge text inline after the title (rendered cleanly without pills) */
  titleSuffix?: ReactNode;
  /** Concise subtitle or page summary */
  subtitle?: ReactNode;
  /** Optional secondary line below subtitle (e.g. quote/motto or helper text) */
  caption?: ReactNode;
  /** Eyebrow label above the title when no breadcrumbs are provided */
  eyebrow?: ReactNode;
  /** Optional breadcrumb trail rendered cleanly inside the header */
  breadcrumbs?: PageHeaderBreadcrumbItem[];
  /** Optional back link/button rendered at the start of the breadcrumb row */
  backAction?: PageHeaderBackAction;
  /** Inline metadata fragments separated cleanly with · (zero pills) */
  meta?: Array<ReactNode | null | undefined | false>;
  /** Custom media element (e.g., UserAvatar or custom tile) */
  media?: ReactNode;
  /** Built-in media helpers when you want a logo image, initials, or Lucide icon tile */
  logoUrl?: string | null;
  logoAlt?: string;
  initials?: string;
  icon?: LucideIcon;
  mediaSize?: 'md' | 'lg';
  /** Right-aligned contextual summary (e.g. "Your scope", "Selected 4 / 24") */
  aside?: PageHeaderAside;
  /** Action buttons, selectors, or controls docked cleanly on the right */
  actions?: ReactNode;
  /** Optional bottom band docked seamlessly inside the same card (InfoCardStrip, StepWizardNav, detail summary grid, tabs) */
  footer?: ReactNode;
  /** Visual surface style */
  variant?: PageHeaderVariant;
  /** Optional extra classes on the outer container */
  className?: string;
}

/** Standard button classes for controls placed inside PageHeader (`brand` / `archived` vs `surface`) */
export const PAGE_HEADER_PRIMARY_BTN =
  'h-9 px-3.5 rounded-lg bg-white text-[#1B6E1B] hover:bg-emerald-50 dark:bg-white dark:text-[#143d1d] dark:hover:bg-emerald-50 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed';

export const PAGE_HEADER_SECONDARY_BTN =
  'h-9 px-3.5 rounded-lg border border-white/25 bg-white/12 hover:bg-white/20 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed';

export const PAGE_HEADER_SELECT =
  'h-9 px-3 rounded-lg border border-white/25 bg-white/15 hover:bg-white/20 text-xs font-medium text-white transition-colors focus:outline-none focus:ring-2 focus:ring-white/40 whitespace-nowrap shrink-0';

export const PAGE_HEADER_SURFACE_PRIMARY_BTN =
  'h-9 px-3.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed';

export const PAGE_HEADER_SURFACE_SECONDARY_BTN =
  'h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed';

export function PageHeader({
  title,
  titleSuffix,
  subtitle,
  caption,
  eyebrow,
  breadcrumbs,
  backAction,
  meta,
  media,
  logoUrl,
  logoAlt,
  initials,
  icon: Icon,
  mediaSize = 'md',
  aside,
  actions,
  footer,
  variant = 'brand',
  className = '',
}: PageHeaderProps) {
  const isSurface = variant === 'surface';
  const isArchived = variant === 'archived';
  const isDarkBand = !isSurface;

  const bandStyle = isSurface
    ? 'bg-white dark:bg-slate-900'
    : isArchived
      ? 'bg-slate-700 dark:bg-slate-800'
      : 'bg-[#1B6E1B] dark:bg-[#143d1d]';

  const bandBottomBorder = footer
    ? isSurface
      ? 'border-b border-slate-200 dark:border-slate-800'
      : isArchived
        ? 'border-b border-slate-600 dark:border-slate-700'
        : 'border-b border-[#165916] dark:border-[#1e5229]'
    : '';

  const filteredMeta = (meta ?? []).filter(
    (item): item is ReactNode => item !== null && item !== undefined && item !== false && item !== ''
  );

  const hasBuiltInMedia = Boolean(logoUrl || initials || Icon);
  const sizeClass =
    mediaSize === 'lg' ? 'w-14 h-14' : 'w-11 h-11 sm:w-12 sm:h-12';

  const renderMedia = () => {
    if (media) return <div className="shrink-0">{media}</div>;
    if (!hasBuiltInMedia) return null;

    if (logoUrl) {
      return (
        <div
          className={`${sizeClass} rounded-xl bg-white/95 dark:bg-slate-900 ring-1 ${
            isDarkBand ? 'ring-white/25' : 'ring-slate-200 dark:ring-slate-700'
          } flex items-center justify-center shrink-0 overflow-hidden`}
        >
          <img
            src={logoUrl}
            alt={logoAlt ?? 'Workspace logo'}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
      );
    }

    if (initials) {
      return (
        <div
          className={`${sizeClass} rounded-xl ${
            isSurface
              ? 'bg-[#228B22]/10 dark:bg-[#228B22]/20 border border-[#228B22]/20'
              : 'bg-white/95 dark:bg-slate-900 ring-1 ring-white/25'
          } flex items-center justify-center shrink-0`}
        >
          <span
            className={`font-display ${
              mediaSize === 'lg' ? 'text-lg' : 'text-sm sm:text-base'
            } font-bold ${
              isArchived
                ? 'text-slate-700 dark:text-slate-300'
                : 'text-[#1B6E1B] dark:text-[#4ade80]'
            }`}
          >
            {initials}
          </span>
        </div>
      );
    }

    if (Icon) {
      return (
        <div
          className={`${sizeClass} rounded-xl flex items-center justify-center shrink-0 ${
            isSurface
              ? 'bg-[#228B22]/10 dark:bg-[#228B22]/20 text-[#1B6E1B] dark:text-[#4ade80]'
              : 'bg-white/15 border border-white/15 text-white'
          }`}
        >
          <Icon className={mediaSize === 'lg' ? 'w-6 h-6' : 'w-5 h-5'} aria-hidden="true" />
        </div>
      );
    }

    return null;
  };

  const hasTopNav = Boolean(backAction || (breadcrumbs && breadcrumbs.length > 0));

  return (
    <section
      className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden ${className}`}
    >
      <div className={`px-5 sm:px-6 py-4 sm:py-5 ${bandStyle} ${bandBottomBorder}`}>
        {hasTopNav && (
          <nav
            aria-label="Page breadcrumb"
            className={`mb-3 flex flex-wrap items-center gap-2 text-xs ${
              isSurface
                ? 'text-slate-500 dark:text-slate-400'
                : isArchived
                  ? 'text-slate-200/85'
                  : 'text-emerald-100/85'
            }`}
          >
            {backAction && (
              <button
                type="button"
                onClick={backAction.onClick}
                className={`inline-flex items-center gap-1 font-medium hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${
                  isSurface
                    ? 'text-slate-700 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white'
                    : 'text-white/95 hover:text-white'
                }`}
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{backAction.label}</span>
              </button>
            )}

            {backAction && breadcrumbs && breadcrumbs.length > 0 && (
              <span
                aria-hidden="true"
                className={isSurface ? 'text-slate-300 dark:text-slate-700' : 'text-white/40'}
              >
                /
              </span>
            )}

            {breadcrumbs?.map((crumb, idx) => (
              <span key={`${crumb.label}-${idx}`} className="inline-flex items-center gap-2 min-w-0">
                {idx > 0 && (
                  <span
                    aria-hidden="true"
                    className={isSurface ? 'text-slate-300 dark:text-slate-700' : 'text-white/40'}
                  >
                    /
                  </span>
                )}
                {crumb.onClick ? (
                  <button
                    type="button"
                    onClick={crumb.onClick}
                    className={`font-medium hover:underline underline-offset-4 transition-colors truncate ${
                      isSurface
                        ? 'text-slate-700 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white'
                        : 'text-white/90 hover:text-white'
                    }`}
                  >
                    {crumb.label}
                  </button>
                ) : (
                  <span
                    className={`truncate ${
                      idx === breadcrumbs.length - 1
                        ? isSurface
                          ? 'text-slate-700 dark:text-slate-200 font-medium'
                          : 'text-white/95 font-medium'
                        : ''
                    }`}
                  >
                    {crumb.label}
                  </span>
                )}
              </span>
            ))}
          </nav>
        )}

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5 sm:gap-4 min-w-0">
            {renderMedia()}
            <div className="min-w-0">
              {eyebrow && (
                <p
                  className={`text-[11px] font-medium mb-0.5 truncate ${
                    isSurface
                      ? 'text-slate-500 dark:text-slate-400'
                      : isArchived
                        ? 'text-slate-200/80'
                        : 'text-emerald-100/85'
                  }`}
                >
                  {eyebrow}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
                <h2
                  className={`font-display text-lg sm:text-xl font-bold tracking-tight truncate ${
                    isSurface ? 'text-slate-900 dark:text-slate-100' : 'text-white'
                  }`}
                >
                  {title}
                </h2>
                {titleSuffix && <div className="inline-flex items-center shrink-0">{titleSuffix}</div>}
              </div>

              {subtitle && (
                <p
                  className={`mt-0.5 text-xs sm:text-sm leading-relaxed max-w-3xl ${
                    isSurface
                      ? 'text-slate-600 dark:text-slate-400'
                      : isArchived
                        ? 'text-slate-200/90'
                        : 'text-emerald-100/90'
                  }`}
                >
                  {subtitle}
                </p>
              )}

              {filteredMeta.length > 0 && (
                <div
                  className={`mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs ${
                    isSurface
                      ? 'text-slate-500 dark:text-slate-400'
                      : isArchived
                        ? 'text-slate-200/85'
                        : 'text-emerald-100/85'
                  }`}
                >
                  {filteredMeta.map((item, idx) => (
                    <span key={idx} className="inline-flex items-center gap-2">
                      {idx > 0 && (
                        <span
                          aria-hidden="true"
                          className={
                            isSurface ? 'text-slate-300 dark:text-slate-700' : 'text-white/40'
                          }
                        >
                          ·
                        </span>
                      )}
                      <span>{item}</span>
                    </span>
                  ))}
                </div>
              )}

              {caption && (
                <p
                  className={`mt-1.5 text-xs italic ${
                    isSurface
                      ? 'text-slate-500 dark:text-slate-400'
                      : isArchived
                        ? 'text-slate-200/80'
                        : 'text-emerald-100/80'
                  }`}
                >
                  {caption}
                </p>
              )}
            </div>
          </div>

          {(aside || actions) && (
            <div className="flex flex-wrap items-center gap-3 shrink-0 md:justify-end">
              {aside && (
                <div className="hidden sm:block text-left md:text-right pr-1">
                  {aside.label && (
                    <p
                      className={`text-[11px] font-medium ${
                        isSurface
                          ? 'text-slate-500 dark:text-slate-400'
                          : isArchived
                            ? 'text-slate-300'
                            : 'text-emerald-100/80'
                      }`}
                    >
                      {aside.label}
                    </p>
                  )}
                  <p
                    className={`text-xs font-semibold tabular-nums ${
                      isSurface ? 'text-slate-900 dark:text-slate-100' : 'text-white'
                    }`}
                  >
                    {aside.value}
                  </p>
                  {aside.hint && (
                    <p
                      className={`mt-0.5 text-[11px] ${
                        isSurface
                          ? 'text-slate-500 dark:text-slate-400'
                          : isArchived
                            ? 'text-slate-300/90'
                            : 'text-emerald-100/80'
                      }`}
                    >
                      {aside.hint}
                    </p>
                  )}
                </div>
              )}

              {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
            </div>
          )}
        </div>
      </div>

      {footer && <div>{footer}</div>}
    </section>
  );
}
