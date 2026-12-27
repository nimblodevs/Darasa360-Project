import React, { useEffect, useState } from 'react';

export function getUserInitials(fullName?: string | null, email?: string | null): string {
  const raw = (fullName || email || 'U').trim();
  if (!raw) return 'U';
  const parts = raw.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  const emailBase = raw.includes('@') ? raw.split('@')[0] : raw;
  return emailBase.slice(0, 2).toUpperCase() || 'U';
}

interface UserAvatarProps {
  avatarUrl?: string | null;
  fullName?: string | null;
  email?: string | null;
  sizeClass?: string;
  textClass?: string;
  roundedClass?: string;
  className?: string;
}

/**
 * Renders a user's profile avatar strictly using either their uploaded
 * profile picture (`avatarUrl`) or their initials derived from `fullName` / `email`.
 */
export function UserAvatar({
  avatarUrl,
  fullName,
  email,
  sizeClass = 'w-9 h-9',
  textClass = 'text-xs',
  roundedClass = 'rounded-full',
  className = '',
}: UserAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const initials = getUserInitials(fullName, email);

  if (avatarUrl && !imgFailed) {
    return (
      <span
        className={`${sizeClass} ${roundedClass} overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 inline-flex items-center justify-center shrink-0 ${className}`}
      >
        <img
          src={avatarUrl}
          alt={fullName ? `${fullName} profile picture` : 'Profile picture'}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`${sizeClass} ${roundedClass} bg-[#228B22]/15 text-[#1B6E1B] dark:text-[#4ade80] font-display ${textClass} font-semibold inline-flex items-center justify-center shrink-0 select-none ${className}`}
    >
      {initials}
    </span>
  );
}
