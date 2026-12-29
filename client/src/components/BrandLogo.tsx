import { useState } from 'react';

interface BrandLogoProps {
  size?: number;
  showWordmark?: boolean;
  tone?: 'auto' | 'light';
  className?: string;
}

export function BrandLogo({
  size = 32,
  showWordmark = true,
  tone = 'auto',
  className = '',
}: BrandLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const isLight = tone === 'light';

  return (
    <div className={`inline-flex items-center gap-2.5 shrink-0 ${className}`}>
      <div
        className={`shrink-0 flex items-center justify-center ${
          isLight ? 'bg-white/95 p-1 rounded-lg shadow-xs' : ''
        }`}
      >
        {!imgFailed ? (
          <img
            src="/assets/aistudio/Darasa360°_67846fbb.png"
            alt="Darasa360° emblem"
            referrerPolicy="no-referrer"
            width={size}
            height={size}
            onError={() => setImgFailed(true)}
            className="object-contain shrink-0 rounded-sm"
            style={{ width: size, height: size }}
          />
        ) : (
          <svg
            width={size}
            height={size}
            viewBox="0 0 40 40"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <path d="M4 4h11a5 5 0 0 1 5 5v11H9a5 5 0 0 1-5-5V4Z" fill="#228B22" />
            <path d="M25 4h11v11a5 5 0 0 1-5 5H20V9a5 5 0 0 1 5-5Z" fill="#FF8C00" />
            <path d="M4 20h11a5 5 0 0 1 5 5v11H9a5 5 0 0 1-5-5V20Z" fill="#228B22" />
            <path d="M20 20h11a5 5 0 0 1 5 5v11H25a5 5 0 0 1-5-5V20Z" fill="#00A8A8" />
          </svg>
        )}
      </div>
      {showWordmark && (
        <span
          className={`font-display text-lg font-bold tracking-tight whitespace-nowrap ${
            isLight ? 'text-white' : 'text-slate-900 dark:text-slate-100'
          }`}
        >
          Darasa
          <span className={isLight ? 'text-[#86efac]' : 'text-[#228B22] dark:text-[#4ade80]'}>
            360°
          </span>
        </span>
      )}
    </div>
  );
}
