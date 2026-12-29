export interface FinanceCronJob {
  name: string;
  cron: string;
  timezone: string;
  description: string;
}

/**
 * Scheduled job definitions for the Finance module (ready for pg-boss worker registration
 * when running with a live PostgreSQL job queue).
 */
export const FINANCE_CRON_JOBS: readonly FinanceCronJob[] = [
  {
    name: 'finance.fee_balance_reminders',
    cron: '0 8 1,15 * *',
    timezone: 'Africa/Nairobi',
    description:
      'Sends consolidated fee balance reminders on the 1st and 15th at 08:00 EAT, skipping active M-Pesa Ratiba payers and accounts below threshold.',
  },
  {
    name: 'finance.daily_eod_reconciliation',
    cron: '0 18 * * *',
    timezone: 'Africa/Nairobi',
    description:
      'Compiles daily End-of-Day collection summaries grouped by campus, payment method, and status.',
  },
] as const;

export const FINANCE_QUEUE_NAMES = {
  FEE_REMINDERS: 'finance.fee_balance_reminders',
  EOD_SUMMARY: 'finance.daily_eod_reconciliation',
} as const;
