import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface TooltipProps {
  label: string;
  placement?: 'auto' | 'top' | 'bottom';
  className?: string;
  children: React.ReactNode;
}

interface TooltipCoords {
  left: number;
  top: number;
  arrowOffset: number;
  placement: 'top' | 'bottom';
}

const VIEWPORT_PADDING = 8;
const TOOLTIP_GAP = 8;

/**
 * Portal-rendered tooltip wrapper that never clips inside `overflow-hidden` cards
 * or sticky headers. Shows on mouse hover and keyboard focus, and dismisses on
 * blur, click, scroll, resize, or Escape.
 */
export function Tooltip({
  label,
  placement: preferredPlacement = 'auto',
  className = '',
  children,
}: TooltipProps) {
  const tooltipId = useId();
  const wrapperRef = useRef<HTMLSpanElement | null>(null);
  const tooltipRef = useRef<HTMLSpanElement | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<TooltipCoords | null>(null);

  const trimmed = label.trim();

  const close = useCallback(() => {
    setOpen(false);
  }, []);

  const updatePosition = useCallback(() => {
    const anchor = wrapperRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const tipEl = tooltipRef.current;
    const tipWidth = tipEl?.offsetWidth ?? 0;
    const tipHeight = tipEl?.offsetHeight ?? 24;

    const anchorCenterX = rect.left + rect.width / 2;
    const spaceAbove = rect.top;
    const spaceBelow = window.innerHeight - rect.bottom;

    let placement: 'top' | 'bottom';
    if (preferredPlacement === 'bottom') {
      placement = spaceBelow < tipHeight + TOOLTIP_GAP + 8 && spaceAbove > spaceBelow ? 'top' : 'bottom';
    } else if (preferredPlacement === 'top') {
      placement = spaceAbove < tipHeight + TOOLTIP_GAP + 8 && spaceBelow > spaceAbove ? 'bottom' : 'top';
    } else {
      placement = spaceAbove < tipHeight + TOOLTIP_GAP + 8 ? 'bottom' : 'top';
    }

    const rawLeft = anchorCenterX - tipWidth / 2;
    const maxLeft = Math.max(VIEWPORT_PADDING, window.innerWidth - tipWidth - VIEWPORT_PADDING);
    const clampedLeft = Math.min(Math.max(VIEWPORT_PADDING, rawLeft), maxLeft);

    const rawArrow = anchorCenterX - clampedLeft;
    const arrowOffset = tipWidth > 0 ? Math.min(Math.max(10, rawArrow), tipWidth - 10) : 0;

    const top =
      placement === 'top'
        ? Math.max(VIEWPORT_PADDING, rect.top - tipHeight - TOOLTIP_GAP)
        : Math.min(window.innerHeight - tipHeight - VIEWPORT_PADDING, rect.bottom + TOOLTIP_GAP);

    setCoords({ left: clampedLeft, top, arrowOffset, placement });
  }, [preferredPlacement]);

  useLayoutEffect(() => {
    if (!open || !trimmed) {
      setCoords(null);
      return;
    }
    updatePosition();
  }, [open, trimmed, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handleScrollOrResize = () => close();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, close]);

  if (!trimmed) {
    return <>{children}</>;
  }

  const childWithAria = React.isValidElement<{ 'aria-describedby'?: string; onClick?: (e: React.MouseEvent) => void }>(children)
    ? React.cloneElement(children, {
        'aria-describedby': open ? tooltipId : children.props['aria-describedby'],
        onClick: (e: React.MouseEvent) => {
          close();
          children.props.onClick?.(e);
        },
      })
    : children;

  return (
    <span
      ref={wrapperRef}
      className={`relative inline-flex shrink-0 ${className}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={close}
      onFocus={() => setOpen(true)}
      onBlur={close}
    >
      {childWithAria}

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <span
            ref={tooltipRef}
            id={tooltipId}
            role="tooltip"
            style={{
              left: coords ? `${coords.left}px` : '-9999px',
              top: coords ? `${coords.top}px` : '-9999px',
            }}
            className={`pointer-events-none fixed z-[9999] max-w-[260px] truncate rounded-md bg-slate-900 dark:bg-slate-100 px-2.5 py-1 text-[11px] font-medium leading-tight text-white dark:text-slate-900 shadow-md transition-opacity duration-100 ${
              coords ? 'opacity-100' : 'opacity-0'
            }`}
          >
            {trimmed}
            {coords && (
              <span
                aria-hidden="true"
                style={{ left: `${coords.arrowOffset}px` }}
                className={`absolute w-2 h-2 -translate-x-1/2 rotate-45 bg-slate-900 dark:bg-slate-100 ${
                  coords.placement === 'top' ? '-bottom-1' : '-top-1'
                }`}
              />
            )}
          </span>,
          document.body
        )}
    </span>
  );
}
