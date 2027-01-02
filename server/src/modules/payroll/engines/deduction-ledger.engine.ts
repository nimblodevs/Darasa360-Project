import type { StaffLoanRecord } from '../payroll.types.ts';

export interface ScheduledInstallment {
  loanId: string;
  installmentCents: number;
  projectedBalanceAfterCents: number;
}

/**
 * Computes scheduled monthly installments for a staff member's ACTIVE loans.
 * Never exceeds the remaining loan balance.
 */
export function computeScheduledLoanInstallments(
  loans: readonly StaffLoanRecord[]
): { items: ScheduledInstallment[]; totalCents: number } {
  const items: ScheduledInstallment[] = [];
  let totalCents = 0;

  for (const loan of loans) {
    if (loan.status !== 'ACTIVE' || loan.remainingBalanceCents <= 0) continue;
    const installmentCents = Math.min(loan.monthlyInstallmentCents, loan.remainingBalanceCents);
    if (installmentCents <= 0) continue;
    items.push({
      loanId: loan.id,
      installmentCents,
      projectedBalanceAfterCents: loan.remainingBalanceCents - installmentCents,
    });
    totalCents += installmentCents;
  }

  return { items, totalCents };
}

/**
 * Applies a repayment to a loan record when a payroll run transitions to PAID.
 */
export function applyLoanRepayment(
  loan: StaffLoanRecord,
  repaymentCents: number
): { updatedLoan: StaffLoanRecord; appliedCents: number; balanceBeforeCents: number; balanceAfterCents: number } {
  const balanceBeforeCents = loan.remainingBalanceCents;
  const appliedCents = Math.max(0, Math.min(balanceBeforeCents, Math.round(repaymentCents)));
  const balanceAfterCents = balanceBeforeCents - appliedCents;
  const status = balanceAfterCents === 0 ? 'PAID_OFF' : loan.status;
  const updatedLoan: StaffLoanRecord = {
    ...loan,
    remainingBalanceCents: balanceAfterCents,
    status,
    updatedAt: new Date().toISOString(),
  };
  return { updatedLoan, appliedCents, balanceBeforeCents, balanceAfterCents };
}
