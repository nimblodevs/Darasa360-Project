import { ASSIGNMENT_QUEUE_NAMES } from './assignment.events.ts';
import type { AssignmentWorkerDispatcher } from './assignment.workers.ts';

export interface AssignmentCronSchedule {
  queue: string;
  cron: string;
  timezone: 'Africa/Nairobi';
  description: string;
}

export const ASSIGNMENT_CRON_SCHEDULES: readonly AssignmentCronSchedule[] = [
  {
    queue: ASSIGNMENT_QUEUE_NAMES.DUE_REMINDER_CRON,
    cron: '0 * * * *',
    timezone: 'Africa/Nairobi',
    description: 'Hourly reminder check for assignments due within school reminderHoursBeforeDue.',
  },
  {
    queue: ASSIGNMENT_QUEUE_NAMES.OVERDUE_DIGEST_CRON,
    cron: '30 7 * * *',
    timezone: 'Africa/Nairobi',
    description: 'Daily 07:30 EAT consolidated overdue digest sent to parents.',
  },
  {
    queue: ASSIGNMENT_QUEUE_NAMES.ORPHAN_STORAGE_CLEANUP,
    cron: '0 2 * * 0',
    timezone: 'Africa/Nairobi',
    description: 'Weekly Sunday 02:00 EAT cleanup of orphaned attachment keys.',
  },
];

export class AssignmentScheduler {
  private timers: NodeJS.Timeout[] = [];

  constructor(private readonly dispatcher: AssignmentWorkerDispatcher) {}

  public getSchedules(): readonly AssignmentCronSchedule[] {
    return ASSIGNMENT_CRON_SCHEDULES;
  }

  public start(): void {
    if (this.timers.length > 0) return;
    // Hourly due reminder check; unref prevents timers from blocking test/process exit
    const hourly = setInterval(() => {
      try {
        this.dispatcher.runDueReminderCron();
      } catch {
        // Worker failures must not crash the HTTP process
      }
    }, 60 * 60 * 1000);
    hourly.unref();
    this.timers.push(hourly);

    // Daily overdue digest polling every 24h
    const daily = setInterval(() => {
      try {
        this.dispatcher.runOverdueDigestCron();
      } catch {
        // Isolated background failure
      }
    }, 24 * 60 * 60 * 1000);
    daily.unref();
    this.timers.push(daily);
  }

  public stop(): void {
    for (const timer of this.timers) {
      clearInterval(timer);
    }
    this.timers = [];
  }
}
