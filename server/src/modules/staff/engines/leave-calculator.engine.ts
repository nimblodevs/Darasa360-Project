import type {
  LeaveAccrualMethod,
  PublicHolidayRecord,
  StaffContractLeaveScheme,
  StaffStatus,
  WorkingDaysBasis,
} from '../staff.types.ts';

export const KENYA_FIXED_HOLIDAY_MONTH_DAYS: ReadonlyArray<{ monthDay: string; name: string }> = [
  { monthDay: '01-01', name: "New Year's Day" },
  { monthDay: '05-01', name: 'Labour Day' },
  { monthDay: '06-01', name: 'Madaraka Day' },
  { monthDay: '10-10', name: 'Utamaduni / Mazingira Day' },
  { monthDay: '10-20', name: 'Mashujaa Day' },
  { monthDay: '12-12', name: 'Jamhuri Day' },
  { monthDay: '12-25', name: 'Christmas Day' },
  { monthDay: '12-26', name: 'Boxing Day' },
];

/** Moveable Kenyan statutory holidays (seeded with estimated calendar dates per year when known, editable by HR) */
const KENYA_MOVEABLE_HOLIDAYS_BY_YEAR: Record<number, ReadonlyArray<{ date: string; name: string }>> = {
  2025: [
    { date: '2025-03-31', name: 'Eid al-Fitr (Observed)' },
    { date: '2025-04-18', name: 'Good Friday' },
    { date: '2025-04-21', name: 'Easter Monday' },
    { date: '2025-06-07', name: 'Eid al-Adha' },
  ],
  2026: [
    { date: '2026-03-20', name: 'Eid al-Fitr (Estimated)' },
    { date: '2026-04-03', name: 'Good Friday' },
    { date: '2026-04-06', name: 'Easter Monday' },
    { date: '2026-05-27', name: 'Eid al-Adha (Estimated)' },
  ],
  2027: [
    { date: '2027-03-10', name: 'Eid al-Fitr (Estimated)' },
    { date: '2027-03-26', name: 'Good Friday' },
    { date: '2027-03-29', name: 'Easter Monday' },
    { date: '2027-05-17', name: 'Eid al-Adha (Estimated)' },
  ],
};

function parseUtcDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function formatUtcDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function roundLeaveDays(value: number): number {
  return Math.round(value * 100) / 100;
}

export function buildDefaultKenyaHolidaysForYear(
  organizationId: string,
  schoolId: string,
  year: number,
  nowIso = new Date().toISOString()
): PublicHolidayRecord[] {
  const items: PublicHolidayRecord[] = [];
  for (const h of KENYA_FIXED_HOLIDAY_MONTH_DAYS) {
    items.push({
      id: `ke-fixed:${schoolId}:${year}-${h.monthDay}`,
      organizationId,
      schoolId,
      holidayDate: `${year}-${h.monthDay}`,
      name: h.name,
      isNationalKenya: true,
      isRecurring: true,
      createdAt: nowIso,
    });
  }
  const moveable = KENYA_MOVEABLE_HOLIDAYS_BY_YEAR[year] ?? [];
  for (const h of moveable) {
    items.push({
      id: `ke-moveable:${schoolId}:${h.date}`,
      organizationId,
      schoolId,
      holidayDate: h.date,
      name: h.name,
      isNationalKenya: true,
      isRecurring: false,
      createdAt: nowIso,
    });
  }
  return items.sort((a, b) => a.holidayDate.localeCompare(b.holidayDate));
}

export interface CalculateWorkingLeaveDaysInput {
  startDate: string;
  endDate: string;
  workingDaysBasis: WorkingDaysBasis;
  publicHolidays: ReadonlyArray<{ holidayDate: string; name: string }>;
  isHalfDay?: boolean;
  excludeWeekendsAndPublicHolidays?: boolean;
}

export interface CalculateWorkingLeaveDaysResult {
  calendarDays: number;
  weekendDaysExcluded: number;
  publicHolidaysExcluded: number;
  matchedHolidays: Array<{ date: string; name: string }>;
  chargeableLeaveDays: number;
}

/**
 * Kenyan Employment Act working-day counter:
 * - Supports MON_FRI (excludes Sat & Sun) and MON_SAT (excludes Sun only).
 * - Excludes Kenyan & school-configured public holidays (without double-counting weekends).
 * - Supports single-day half-day leave (0.5 day deduction on a valid working day).
 */
export function calculateWorkingLeaveDays(
  input: CalculateWorkingLeaveDaysInput
): CalculateWorkingLeaveDaysResult {
  const exclude = input.excludeWeekendsAndPublicHolidays ?? true;
  const holidayMap = new Map<string, string>();
  for (const h of input.publicHolidays) {
    holidayMap.set(h.holidayDate, h.name);
  }

  const start = parseUtcDate(input.startDate);
  const end = parseUtcDate(input.endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return {
      calendarDays: 0,
      weekendDaysExcluded: 0,
      publicHolidaysExcluded: 0,
      matchedHolidays: [],
      chargeableLeaveDays: 0,
    };
  }

  let calendarDays = 0;
  let weekendDaysExcluded = 0;
  let publicHolidaysExcluded = 0;
  const matchedHolidays: Array<{ date: string; name: string }> = [];
  let workingDays = 0;

  for (let cursor = new Date(start.getTime()); cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    calendarDays += 1;
    if (!exclude) {
      workingDays += 1;
      continue;
    }
    const iso = formatUtcDate(cursor);
    const dayOfWeek = cursor.getUTCDay(); // 0 = Sun, 6 = Sat
    const isWeekend =
      input.workingDaysBasis === 'MON_SAT' ? dayOfWeek === 0 : dayOfWeek === 0 || dayOfWeek === 6;

    if (isWeekend) {
      weekendDaysExcluded += 1;
      continue;
    }

    const holidayName = holidayMap.get(iso);
    if (holidayName) {
      publicHolidaysExcluded += 1;
      matchedHolidays.push({ date: iso, name: holidayName });
      continue;
    }

    workingDays += 1;
  }

  const chargeableLeaveDays =
    input.isHalfDay && workingDays === 1
      ? 0.5
      : input.isHalfDay && workingDays > 1
        ? roundLeaveDays(workingDays - 0.5)
        : workingDays;

  return {
    calendarDays,
    weekendDaysExcluded,
    publicHolidaysExcluded,
    matchedHolidays,
    chargeableLeaveDays,
  };
}

export interface SickLeaveSplitResult {
  fullPayDays: number;
  halfPayDays: number;
  unpaidDays: number;
  /** Effective unpaid day-equivalents fed into payroll proration: unpaidDays + halfPayDays * 0.5 */
  effectiveUnpaidDays: number;
}

/**
 * Kenyan Employment Act Sec. 30 statutory sick leave rule:
 * After completing 2 months consecutive service (or per school policy thresholds):
 * - First `fullPayLimit` (default 7) days in cycle: 100% pay
 * - Next `halfPayLimit` (default 7) days in cycle: 50% pay (0.5 unpaid day eq per day)
 * - Beyond full+half limit (e.g. >14 days): 0% pay (1.0 unpaid day eq per day)
 */
export function splitSickLeaveDays(
  requestedDays: number,
  alreadyUsedSickDaysInCycle: number,
  fullPayLimit = 7,
  halfPayLimit = 7
): SickLeaveSplitResult {
  const req = Math.max(0, roundLeaveDays(requestedDays));
  const used = Math.max(0, roundLeaveDays(alreadyUsedSickDaysInCycle));

  const remainingFull = Math.max(0, roundLeaveDays(fullPayLimit - used));
  const fullPayDays = Math.min(req, remainingFull);

  const usedIntoHalf = Math.max(0, roundLeaveDays(used - fullPayLimit));
  const remainingHalf = Math.max(0, roundLeaveDays(halfPayLimit - usedIntoHalf));
  const afterFull = roundLeaveDays(req - fullPayDays);
  const halfPayDays = Math.min(afterFull, remainingHalf);

  const unpaidDays = Math.max(0, roundLeaveDays(afterFull - halfPayDays));
  const effectiveUnpaidDays = roundLeaveDays(unpaidDays + halfPayDays * 0.5);

  return {
    fullPayDays,
    halfPayDays,
    unpaidDays,
    effectiveUnpaidDays,
  };
}

export interface MonthlyAccrualInput {
  annualEntitlementDays: number;
  accrualMethod: LeaveAccrualMethod;
  leaveScheme: StaffContractLeaveScheme;
  staffStatus: StaffStatus;
  year: number;
  month: number; // 1..12
  hireDate?: string | null;
  exitDate?: string | null;
}

export interface MonthlyAccrualResult {
  accruedDays: number;
  proratedFactor: number;
  activeDaysInMonth: number;
  daysInMonth: number;
  skippedReason?: string;
}

/**
 * Kenyan statutory accrual = 21 / 12 = 1.75 days/month for active permanent/fixed-term staff.
 * - Skips staff on SCHOOL_TERM_RECESS leave scheme for monthly annual leave accrual.
 * - Prorates proportionally if hireDate or exitDate falls mid-month.
 */
export function calculateMonthlyLeaveAccrual(input: MonthlyAccrualInput): MonthlyAccrualResult {
  const daysInMonth = new Date(Date.UTC(input.year, input.month, 0)).getUTCDate();
  if (input.staffStatus === 'INACTIVE' || input.staffStatus === 'SUSPENDED') {
    return {
      accruedDays: 0,
      proratedFactor: 0,
      activeDaysInMonth: 0,
      daysInMonth,
      skippedReason: `Staff status is ${input.staffStatus}`,
    };
  }
  if (input.accrualMethod === 'SCHOOL_TERM_RECESS' || input.leaveScheme === 'SCHOOL_TERM_RECESS') {
    return {
      accruedDays: 0,
      proratedFactor: 0,
      activeDaysInMonth: 0,
      daysInMonth,
      skippedReason: 'Covered under school term recess scheme',
    };
  }

  const monthStartIso = `${input.year}-${String(input.month).padStart(2, '0')}-01`;
  const monthEndIso = `${input.year}-${String(input.month).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;

  if (input.hireDate && input.hireDate > monthEndIso) {
    return {
      accruedDays: 0,
      proratedFactor: 0,
      activeDaysInMonth: 0,
      daysInMonth,
      skippedReason: 'Hired after period end',
    };
  }
  if (input.exitDate && input.exitDate < monthStartIso) {
    return {
      accruedDays: 0,
      proratedFactor: 0,
      activeDaysInMonth: 0,
      daysInMonth,
      skippedReason: 'Exited before period start',
    };
  }

  const effectiveStart = input.hireDate && input.hireDate > monthStartIso ? input.hireDate : monthStartIso;
  const effectiveEnd = input.exitDate && input.exitDate < monthEndIso ? input.exitDate : monthEndIso;
  if (effectiveEnd < effectiveStart) {
    return {
      accruedDays: 0,
      proratedFactor: 0,
      activeDaysInMonth: 0,
      daysInMonth,
      skippedReason: 'No active days in month',
    };
  }

  const startMs = parseUtcDate(effectiveStart).getTime();
  const endMs = parseUtcDate(effectiveEnd).getTime();
  const activeDaysInMonth = Math.round((endMs - startMs) / 86_400_000) + 1;
  const proratedFactor = activeDaysInMonth / daysInMonth;
  const monthlyRate = input.annualEntitlementDays / 12;
  const accruedDays = roundLeaveDays(monthlyRate * proratedFactor);

  return {
    accruedDays,
    proratedFactor: roundLeaveDays(proratedFactor),
    activeDaysInMonth,
    daysInMonth,
  };
}

export interface PeriodOverlapInput {
  requestStartDate: string;
  requestEndDate: string;
  periodYear: number;
  periodMonth: number; // 1..12
  workingDaysBasis: WorkingDaysBasis;
  publicHolidays: ReadonlyArray<{ holidayDate: string; name: string }>;
  isHalfDay?: boolean;
  excludeWeekendsAndPublicHolidays?: boolean;
  totalChargeableDays: number;
  totalEffectiveUnpaidDays: number;
  totalHalfPayDays?: number;
}

export interface PeriodOverlapResult {
  overlaps: boolean;
  periodStartDate: string;
  periodEndDate: string;
  periodChargeableDays: number;
  periodEffectiveUnpaidDays: number;
  periodHalfPayDays: number;
}

/**
 * Splits a leave request that may span month boundaries (e.g., Jan 28 -> Feb 04)
 * proportionally across payroll periods based on chargeable working days in each period.
 */
export function calculateOverlappingLeavePortionForPeriod(
  input: PeriodOverlapInput
): PeriodOverlapResult {
  const daysInMonth = new Date(Date.UTC(input.periodYear, input.periodMonth, 0)).getUTCDate();
  const monthStart = `${input.periodYear}-${String(input.periodMonth).padStart(2, '0')}-01`;
  const monthEnd = `${input.periodYear}-${String(input.periodMonth).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;

  if (input.requestEndDate < monthStart || input.requestStartDate > monthEnd) {
    return {
      overlaps: false,
      periodStartDate: monthStart,
      periodEndDate: monthEnd,
      periodChargeableDays: 0,
      periodEffectiveUnpaidDays: 0,
      periodHalfPayDays: 0,
    };
  }

  const overlapStart = input.requestStartDate > monthStart ? input.requestStartDate : monthStart;
  const overlapEnd = input.requestEndDate < monthEnd ? input.requestEndDate : monthEnd;

  // When entirely within a single period, return exact totals without rounding drift.
  if (overlapStart === input.requestStartDate && overlapEnd === input.requestEndDate) {
    return {
      overlaps: true,
      periodStartDate: overlapStart,
      periodEndDate: overlapEnd,
      periodChargeableDays: roundLeaveDays(input.totalChargeableDays),
      periodEffectiveUnpaidDays: roundLeaveDays(input.totalEffectiveUnpaidDays),
      periodHalfPayDays: roundLeaveDays(input.totalHalfPayDays ?? 0),
    };
  }

  const periodCalc = calculateWorkingLeaveDays({
    startDate: overlapStart,
    endDate: overlapEnd,
    workingDaysBasis: input.workingDaysBasis,
    publicHolidays: input.publicHolidays,
    isHalfDay: input.isHalfDay && overlapStart === overlapEnd,
    excludeWeekendsAndPublicHolidays: input.excludeWeekendsAndPublicHolidays,
  });

  if (periodCalc.chargeableLeaveDays <= 0 || input.totalChargeableDays <= 0) {
    return {
      overlaps: false,
      periodStartDate: overlapStart,
      periodEndDate: overlapEnd,
      periodChargeableDays: 0,
      periodEffectiveUnpaidDays: 0,
      periodHalfPayDays: 0,
    };
  }

  const ratio = Math.min(1, periodCalc.chargeableLeaveDays / input.totalChargeableDays);
  return {
    overlaps: true,
    periodStartDate: overlapStart,
    periodEndDate: overlapEnd,
    periodChargeableDays: periodCalc.chargeableLeaveDays,
    periodEffectiveUnpaidDays: roundLeaveDays(input.totalEffectiveUnpaidDays * ratio),
    periodHalfPayDays: roundLeaveDays((input.totalHalfPayDays ?? 0) * ratio),
  };
}

export function computeLeaveEncashmentCents(input: {
  basicSalaryCents: number;
  totalPeriodDays: number;
  unusedAnnualLeaveDays: number;
}): number {
  if (input.basicSalaryCents <= 0 || input.totalPeriodDays <= 0 || input.unusedAnnualLeaveDays <= 0) {
    return 0;
  }
  return Math.round((input.basicSalaryCents * input.unusedAnnualLeaveDays) / input.totalPeriodDays);
}
