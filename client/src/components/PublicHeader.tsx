import type { ReactNode } from 'react';
import { Moon, Sun } from 'lucide-react';
import { BrandLogo } from './BrandLogo.tsx';
import { Tooltip } from './Tooltip.tsx';
import { useAuth } from '../lib/authContext.tsx';

interface PublicHeaderProps {
  rightSlot?: ReactNode;
  className?: string;
}

export function PublicHeader({ rightSlot, className = '' }: PublicHeaderProps) {
  const { theme, toggleTheme } = useAuth();
  const themeLabel = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';

  return (
    <header
      className={`relative z-10 flex items-center justify-between gap-6 px-6 sm:px-10 pt-6 pb-2 ${className}`}
    >
      <BrandLogo size={26} tone="light" />
      <div className="flex items-center gap-2.5 shrink-0">
        {rightSlot}
        <Tooltip label={themeLabel} placement="bottom">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={themeLabel}
            className="h-10 w-10 rounded-lg border border-white/25 bg-black/25 backdrop-blur-sm text-white hover:bg-black/40 inline-flex items-center justify-center transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white shrink-0"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </Tooltip>
      </div>
    </header>
  );
}
