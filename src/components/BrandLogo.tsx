import { useState } from 'react';

interface BrandLogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

export function BrandLogo({ size = 32, showWordmark = true, className = '' }: BrandLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className={`inline-flex items-center gap-2.5 shrink-0 ${className}`}>
      {!imgFailed ? (
        <img
          src="/assets/aistudio/Darasa360_67846fbb.png"
          alt="Darasa360 emblem"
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
      {showWordmark && (
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
          Darasa<span className="text-[#228B22] dark:text-[#4ade80]">360</span>
        </span>
      )}
    </div>
  );
}
