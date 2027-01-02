import type { ProrationBasis } from '../payroll.types.ts';

export interface ProrationInput {
  periodYear: number;
  periodMonth: number; // 1..12
  hireDate?: string | null; // YYYY-MM-DD
  exitDate?: string | null; // YYYY-MM-DD
  unpaidLeaveDays?: number;
  basis?: ProrationBasis;
}

export interface ProrationResult {
  totalPeriodDays: number;
  employedDays: number;
  unpaidLeaveDays: number;
  payableDays: number;
  isProrated: boolean;
}

export function getCalendarDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function parseIsoDateUtc(isoDate: string): Date {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

export function calculateProration(input: ProrationInput): ProrationResult {
  const basis = input.basis ?? 'ACTUAL_CALENDAR_DAYS';
  const unpaidLeaveDays = Math.max(0, Math.round((input.unpaidLeaveDays ?? 0) * 100) / 100);
  const calendarDays = getCalendarDaysInMonth(input.periodYear, input.periodMonth);
  const totalPeriodDays = basis === 'FIXED_30_DAYS' ? 30 : calendarDays;

  const periodStart = new Date(Date.UTC(input.periodYear, input.periodMonth - 1, 1));
  const periodEnd = new Date(Date.UTC(input.periodYear, input.periodMonth - 1, calendarDays));

  let activeStart = periodStart;
  let activeEnd = periodEnd;

  if (input.hireDate) {
    const parsedHire = parseIsoDateUtc(input.hireDate);
    if (parsedHire > periodEnd) {
      return { totalPeriodDays, employedDays: 0, unpaidLeaveDays, payableDays: 0, isProrated: true };
    }
    if (parsedHire > activeStart) activeStart = parsedHire;
  }

  if (input.exitDate) {
    const parsedExit = parseIsoDateUtc(input.exitDate);
    if (parsedExit < periodStart) {
      return { totalPeriodDays, employedDays: 0, unpaidLeaveDays, payableDays: 0, isProrated: true };
    }
    if (parsedExit < activeEnd) activeEnd = parsedExit;
  }

  if (activeEnd < activeStart) {
    return { totalPeriodDays, employedDays: 0, unpaidLeaveDays, payableDays: 0, isProrated: true };
  }

  const msPerDay = 86_400_000;
  const rawActiveDays = Math.floor((activeEnd.getTime() - activeStart.getTime()) / msPerDay) + 1;
  const employedDays =
    basis === 'FIXED_30_DAYS' && rawActiveDays === calendarDays
      ? 30
      : Math.min(totalPeriodDays, rawActiveDays);

  const payableDays = Math.max(0, Math.round((employedDays - unpaidLeaveDays) * 100) / 100);
  const isProrated = payableDays < totalPeriodDays;

  return { totalPeriodDays, employedDays, unpaidLeaveDays, payableDays, isProrated };
}

export function prorateAmountCents(amountCents: number, proration: ProrationResult): number {
  if (amountCents <= 0 || proration.payableDays <= 0 || proration.totalPeriodDays <= 0) return 0;
  if (!proration.isProrated && proration.payableDays === proration.totalPeriodDays) return amountCents;
  return Math.round((amountCents * proration.payableDays) / proration.totalPeriodDays);
}
