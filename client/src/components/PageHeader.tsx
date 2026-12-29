import React, { type ReactNode } from 'react';
import { ArrowLeft, type LucideIcon } from 'lucide-react';
import { Tooltip } from './Tooltip.tsx';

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

/** Standard icon-button classes for controls placed inside PageHeader (`brand` / `archived` vs `surface`) */
export const PAGE_HEADER_PRIMARY_BTN =
  'h-9 w-9 p-0 rounded-lg bg-white text-[#1B6E1B] hover:bg-emerald-50 dark:bg-white dark:text-[#143d1d] dark:hover:bg-emerald-50 text-xs font-semibold inline-flex items-center justify-center transition-colors shrink-0 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

export const PAGE_HEADER_SECONDARY_BTN =
  'h-9 w-9 p-0 rounded-lg border border-white/25 bg-white/12 hover:bg-white/20 text-white text-xs font-medium inline-flex items-center justify-center transition-colors shrink-0 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

export const PAGE_HEADER_SELECT =
  'h-9 px-3 rounded-lg border border-white/25 bg-white/15 hover:bg-white/20 text-xs font-medium text-white transition-colors focus:outline-none focus:ring-2 focus:ring-white/40 whitespace-nowrap shrink-0';

export const PAGE_HEADER_SURFACE_PRIMARY_BTN =
  'h-9 w-9 p-0 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center justify-center transition-colors shrink-0 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]';

export const PAGE_HEADER_SURFACE_SECONDARY_BTN =
  'h-9 w-9 p-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center justify-center transition-colors shrink-0 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]';

function isIconElement(node: ReactNode): boolean {
  if (!React.isValidElement(node)) return false;
  if (typeof node.type === 'function' || typeof node.type === 'object') return true;
  if (node.type === 'svg') return true;
  return false;
}

function extractReadableText(children: ReactNode): string {
  const parts: string[] = [];
  let capturedHiddenMobile = false;

  const walk = (node: ReactNode) => {
    React.Children.forEach(node, (child) => {
      if (child === null || child === undefined || typeof child === 'boolean') return;
      if (typeof child === 'string' || typeof child === 'number') {
        const text = String(child).trim();
        if (text) parts.push(text);
        return;
      }
      if (!React.isValidElement<{ children?: ReactNode; className?: string; role?: string }>(child)) {
        return;
      }
      const elem = child as React.ReactElement<{
        children?: ReactNode;
        className?: string;
        role?: string;
      }>;
      // Skip icons and nested menus
      if (isIconElement(elem)) return;
      if (elem.props.role === 'menu' || elem.props.role === 'listbox') return;
      const cls = elem.props.className ?? '';
      // Avoid duplicating responsive pairs like `<span className="hidden sm:inline">Download A4 PDF</span><span className="sm:hidden">A4 PDF</span>`
      if (cls.includes('hidden sm:inline') || cls.includes('hidden md:inline')) {
        capturedHiddenMobile = true;
        walk(elem.props.children);
        return;
      }
      if ((cls.includes('sm:hidden') || cls.includes('md:hidden')) && capturedHiddenMobile) {
        return;
      }
      walk(elem.props.children);
    });
  };

  walk(children);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function normalizeHeaderActionButton(
  el: React.ReactElement<{
    children?: ReactNode;
    className?: string;
    title?: string;
    'aria-label'?: string;
    role?: string;
  }>,
  keyPrefix: string
): ReactNode {
  // Never alter dropdown menu items inside header action menus
  if (el.props.role === 'menuitem' || el.props.role === 'option') {
    return el;
  }

  const icons: React.ReactElement<{ className?: string; 'aria-hidden'?: boolean }>[] = [];
  React.Children.forEach(el.props.children, (child) => {
    if (isIconElement(child)) {
      icons.push(child as React.ReactElement<{ className?: string; 'aria-hidden'?: boolean }>);
    }
  });

  const labelText = extractReadableText(el.props.children);
  const ariaLabel = el.props['aria-label']?.trim() || labelText || el.props.title?.trim() || '';
  const nativeTitle = el.props.title?.trim() || '';
  const tooltipText =
    nativeTitle && labelText && nativeTitle.toLowerCase() !== labelText.toLowerCase()
      ? `${labelText} — ${nativeTitle}`
      : nativeTitle || labelText || ariaLabel;

  const origClass = el.props.className ?? '';
  const responsiveHiddenMatch = /\bhidden\s+(sm|md|lg):inline(?:-flex)?\b/.exec(origClass);
  const wrapperVisibilityClass = responsiveHiddenMatch ? `hidden ${responsiveHiddenMatch[1]}:inline-flex` : '';

  if (icons.length === 0) {
    if (!tooltipText) return el;
    const withoutTitle = React.cloneElement(el, {
      title: undefined,
      'aria-label': ariaLabel || undefined,
    });
    return (
      <Tooltip key={keyPrefix} label={tooltipText} className={wrapperVisibilityClass}>
        {withoutTitle}
      </Tooltip>
    );
  }

  // Keep the primary icon (ignore trailing ChevronDown when paired with a leading action icon)
  const primaryIcon = icons[0];
  const iconCls = primaryIcon.props.className ?? '';
  const scaledIconCls = iconCls
    .replace(/\bw-3\.5\b/g, 'w-4')
    .replace(/\bh-3\.5\b/g, 'h-4')
    .trim();
  const normalizedIcon = React.cloneElement(primaryIcon, {
    className: scaledIconCls || 'w-4 h-4',
    'aria-hidden': true,
  });

  const normalizedClass = `${origClass} !h-9 !w-9 !p-0 !px-0 !py-0 !gap-0 inline-flex items-center justify-center`.trim();

  const iconButton = React.cloneElement(el, {
    className: normalizedClass,
    title: undefined,
    'aria-label': ariaLabel || tooltipText || undefined,
    children: normalizedIcon,
  });

  return (
    <Tooltip key={keyPrefix} label={tooltipText} className={wrapperVisibilityClass}>
      {iconButton}
    </Tooltip>
  );
}

function transformHeaderActions(node: ReactNode, keyPrefix = 'hdr-act'): ReactNode {
  return React.Children.map(node, (child, index) => {
    if (child === null || child === undefined || typeof child === 'boolean') return child;
    if (!React.isValidElement(child)) return child;

    const childKey = child.key !== null ? String(child.key) : `${keyPrefix}-${index}`;

    if (child.type === React.Fragment) {
      const frag = child as React.ReactElement<{ children?: ReactNode }>;
      return (
        <React.Fragment key={childKey}>
          {transformHeaderActions(frag.props.children, childKey)}
        </React.Fragment>
      );
    }

    if (child.type === 'button') {
      return normalizeHeaderActionButton(
        child as React.ReactElement<{
          children?: ReactNode;
          className?: string;
          title?: string;
          'aria-label'?: string;
          role?: string;
        }>,
        childKey
      );
    }

    if (child.type === 'div') {
      const div = child as React.ReactElement<{
        children?: ReactNode;
        role?: string;
        className?: string;
      }>;
      if (div.props.role === 'menu' || div.props.role === 'listbox') {
        return div;
      }
      return React.cloneElement(div, {
        children: transformHeaderActions(div.props.children, childKey),
      });
    }

    return child;
  });
}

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
  const normalizedActions = actions ? transformHeaderActions(actions) : null;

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
              <Tooltip label={`Back to ${backAction.label}`}>
                <button
                  type="button"
                  onClick={backAction.onClick}
                  aria-label={`Back to ${backAction.label}`}
                  className={`h-7 w-7 rounded-md inline-flex items-center justify-center transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 ${
                    isSurface
                      ? 'text-slate-700 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-200 dark:hover:text-white dark:hover:bg-slate-800 focus-visible:outline-[#228B22]'
                      : 'text-white/95 hover:text-white hover:bg-white/15 focus-visible:outline-white'
                  }`}
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                </button>
              </Tooltip>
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
                  <Tooltip label={`Go to ${crumb.label}`}>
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
                  </Tooltip>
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

          {(aside || normalizedActions) && (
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

              {normalizedActions && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {normalizedActions}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {footer && <div>{footer}</div>}
    </section>
  );
}
