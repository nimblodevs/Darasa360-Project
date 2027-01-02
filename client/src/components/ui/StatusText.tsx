import React from 'react';

export type StatusTone = 'neutral' | 'positive' | 'warning' | 'danger' | 'info';

const TONE_CLS: Record<StatusTone, string> = {
  neutral: 'text-slate-600 dark:text-slate-300',
  positive: 'text-[#1B6E1B] dark:text-[#4ade80]',
  warning: 'text-amber-700 dark:text-amber-400',
  danger: 'text-rose-700 dark:text-rose-400',
  info: 'text-sky-700 dark:text-sky-400',
};

export function statusToneClass(tone: StatusTone): string {
  return TONE_CLS[tone];
}

export function toneFromStatus(raw: string | null | undefined): StatusTone {
  const key = (raw ?? '').trim().toUpperCase();
  if (!key) return 'neutral';
  if (
    [
      'HONOURED',
      'APPROVED',
      'PAID',
      'POSTED',
      'CLEARED',
      'COMPLETE',
      'COMPLETED',
      'ACTIVE',
      'ISSUED',
      'RECEIVED',
      'ENROLLED',
      'RETURNED',
      'RELEASED',
      'READY_FOR_PICKUP',
      'VERIFIED',
      'EE',
      'ME',
    ].includes(key)
  ) {
    return 'positive';
  }
  if (
    [
      'PENDING',
      'SUBMITTED',
      'UNDER_REVIEW',
      'INTERVIEW_SCHEDULED',
      'WAITLISTED',
      'IN_TRANSIT',
      'IN_PROGRESS',
      'SCHEDULED',
      'CHECKED_IN',
      'WAITING',
      'EXPIRING_SOON',
      'PARTIAL',
      'AE',
      'DRAFT',
    ].includes(key)
  ) {
    return 'warning';
  }
  if (
    [
      'OVERDUE',
      'REJECTED',
      'CANCELLED',
      'EXPIRED',
      'FAILED',
      'LOST',
      'FLAGGED',
      'VOIDED',
      'WITHDRAWN',
      'BE',
    ].includes(key)
  ) {
    return 'danger';
  }
  return 'neutral';
}

export function humanizeStatus(raw: string | null | undefined): string {
  if (!raw) return '—';
  const cleaned = raw.replace(/[._-]+/g, ' ').trim();
  if (!cleaned) return '—';
  return cleaned
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .replace(/\bLpo\b/gi, 'LPO')
    .replace(/\bRfq\b/gi, 'RFQ')
    .replace(/\bGrn\b/gi, 'GRN')
    .replace(/\bTcc\b/gi, 'TCC')
    .replace(/\bEe\b/g, 'EE')
    .replace(/\bMe\b/g, 'ME')
    .replace(/\bAe\b/g, 'AE')
    .replace(/\bBe\b/g, 'BE');
}

export interface StatusTextProps {
  status?: string | null;
  label?: string;
  tone?: StatusTone;
  mono?: boolean;
  className?: string;
}

/**
 * Zero-pill status label rendered as crisp inline text (never a rounded capsule).
 */
export function StatusText({
  status,
  label,
  tone,
  mono = false,
  className = '',
}: StatusTextProps) {
  const resolvedTone = tone ?? toneFromStatus(status);
  const text = label ?? humanizeStatus(status);

  return (
    <span
      className={`text-xs font-medium whitespace-nowrap ${
        mono ? 'font-mono tabular-nums' : ''
      } ${TONE_CLS[resolvedTone]} ${className}`}
    >
      {text}
    </span>
  );
}
