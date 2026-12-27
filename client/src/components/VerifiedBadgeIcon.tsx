import React from 'react';
import { BadgeCheck } from 'lucide-react';

interface VerifiedBadgeIconProps {
  /** Accessible label & tooltip prefix, e.g. "Verified phone number" or "Verified email". */
  label?: string;
  /** Optional ISO timestamp when contact was verified, appended to tooltip. */
  verifiedAt?: string | null;
  className?: string;
}

function formatVerifiedTooltipDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function VerifiedBadgeIcon({
  label = 'Verified',
  verifiedAt,
  className = 'w-4 h-4',
}: VerifiedBadgeIconProps) {
  const dateText = formatVerifiedTooltipDate(verifiedAt);
  const titleText = dateText ? `${label} · ${dateText}` : label;

  return (
    <span
      role="img"
      aria-label={label}
      title={titleText}
      className="inline-flex items-center justify-center shrink-0 text-[#228B22] dark:text-[#4ade80]"
    >
      <BadgeCheck aria-hidden="true" className={className} />
    </span>
  );
}
