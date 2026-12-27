import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface IconActionButtonProps {
  tooltip: string;
  ariaLabel: string;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  className: string;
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

export function IconActionButton({
  tooltip,
  ariaLabel,
  onClick,
  disabled,
  className,
  children,
}: IconActionButtonProps) {
  const tooltipId = useId();
  const wrapperRef = useRef<HTMLSpanElement | null>(null);
  const tooltipRef = useRef<HTMLSpanElement | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<TooltipCoords | null>(null);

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
    const placement: 'top' | 'bottom' = spaceAbove < tipHeight + TOOLTIP_GAP + 8 ? 'bottom' : 'top';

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
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    updatePosition();
  }, [open, tooltip, updatePosition]);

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

  return (
    <span
      ref={wrapperRef}
      className="relative inline-flex shrink-0"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={close}
      onFocus={() => setOpen(true)}
      onBlur={close}
    >
      <button
        type="button"
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          close();
          onClick(e);
        }}
        aria-label={ariaLabel}
        aria-describedby={open ? tooltipId : undefined}
        className={`w-8 h-8 rounded-md inline-flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] disabled:opacity-40 disabled:cursor-not-allowed shrink-0 ${className}`}
      >
        {children}
      </button>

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
            className={`pointer-events-none fixed z-[9999] whitespace-nowrap rounded-md bg-slate-900 dark:bg-slate-100 px-2.5 py-1 text-[11px] font-medium leading-tight text-white dark:text-slate-900 shadow-md transition-opacity duration-100 ${
              coords ? 'opacity-100' : 'opacity-0'
            }`}
          >
            {tooltip}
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

export const ICON_ACTION_CLASSES = {
  suspend:
    'text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40',
  deactivate:
    'text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40',
  activate:
    'text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/10 dark:hover:bg-[#228B22]/20',
} as const;
