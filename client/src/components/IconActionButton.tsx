import React from 'react';
import { Tooltip } from './Tooltip.tsx';

interface IconActionButtonProps {
  tooltip: string;
  ariaLabel: string;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  className: string;
  children: React.ReactNode;
}

export function IconActionButton({
  tooltip,
  ariaLabel,
  onClick,
  disabled,
  className,
  children,
}: IconActionButtonProps) {
  return (
    <Tooltip label={tooltip}>
      <button
        type="button"
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          onClick(e);
        }}
        aria-label={ariaLabel}
        className={`w-8 h-8 rounded-md inline-flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] disabled:opacity-40 disabled:cursor-not-allowed shrink-0 ${className}`}
      >
        {children}
      </button>
    </Tooltip>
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
