import type { AuthzContext } from '../../../common/types/authz-context.ts';
import { generateUuid } from '../../../core/crypto.ts';
import { assertCampusScope, canSeeCampus, resolveFinanceActor } from '../finance.policy.ts';
import type { FinanceRepository } from '../finance.repository.ts';
import { fromCents, toCents, type FinanceReminderLogRecord } from '../finance.types.ts';

function isWithinQuietHours(hhmm: string, start: string, end: string): boolean {
  if (start === end) return false;
  if (start < end) return hhmm >= start && hhmm < end;
  return hhmm >= start || hhmm < end; // Overnight window e.g. 20:00 -> 06:30
}

function getEatHhmm(now = new Date()): string {
  const eatMs = now.getTime() + 3 * 3_600_000;
  const d = new Date(eatMs);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

export class FinanceReminderWorker {
  constructor(private readonly repo: FinanceRepository) {}

  /**
   * Batched fee balance reminder campaign:
   * - Skips zero-balance accounts and balances <= minReminderThreshold.
   * - Automatically skips students with an active M-Pesa Ratiba standing order.
   * - Consolidates multiple linked children under one guardian into a single message.
   * - Respects Kenyan quiet hours (Africa/Nairobi EAT).
   */
  public sendFeeReminders(
    ctx: AuthzContext,
    input: { campusId?: string; gradeLevelId?: string; minBalance?: number } = {},
    referenceDate = new Date()
  ): {
    queuedCount: number;
    skippedRatibaCount: number;
    skippedBelowThresholdCount: number;
    deferredForQuietHours: boolean;
    reminders: FinanceReminderLogRecord[];
  } {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    if (input.campusId) assertCampusScope(actor, input.campusId);

    const settings = this.repo.getSettings(actor.schoolId, actor.organizationId);
    const minCents = toCents(input.minBalance ?? settings.minReminderThreshold);
    const eatHhmm = getEatHhmm(referenceDate);
    const deferred = isWithinQuietHours(eatHhmm, settings.quietHoursStart, settings.quietHoursEnd);

    const balancesByStudent = new Map<string, number>();
    for (const inv of this.repo.store.studentInvoices) {
      if (inv.schoolId !== actor.schoolId) continue;
      if (inv.status !== 'issued' && inv.status !== 'partially_paid') continue;
      if (!canSeeCampus(actor, inv.campusId)) continue;
      if (input.campusId && inv.campusId !== input.campusId) continue;
      const due = toCents(inv.totalAmount) - toCents(inv.amountPaid);
      if (due <= 0) continue;
      balancesByStudent.set(inv.studentId, (balancesByStudent.get(inv.studentId) ?? 0) + due);
    }

    const db = this.repo.getDb();
    const studentsMap = this.repo.getStudentNameMap(actor.schoolId);
    const targetGradeName = input.gradeLevelId
      ? db.tables.gradeLevels
          .find(
            (g) => g.schoolId === actor.schoolId && g.id === input.gradeLevelId && g.deletedAt === null
          )
          ?.name?.trim()
          .toLowerCase() ?? '__missing__'
      : null;
    const byGuardian = new Map<string, Array<{ studentId: string; name: string; balanceCents: number }>>();
    let skippedRatibaCount = 0;
    let skippedBelowThresholdCount = 0;

    for (const [studentId, balanceCents] of balancesByStudent.entries()) {
      const studentMeta = studentsMap.get(studentId);
      if (
        targetGradeName &&
        (studentMeta?.gradeLevel ?? '').trim().toLowerCase() !== targetGradeName
      ) {
        continue;
      }
      if (balanceCents <= minCents) {
        skippedBelowThresholdCount += 1;
        continue;
      }
      if (this.repo.hasActiveStandingOrder(actor.schoolId, studentId)) {
        skippedRatibaCount += 1;
        continue;
      }

      const links = db.tables.studentGuardians.filter(
        (sg) => sg.schoolId === actor.schoolId && sg.studentId === studentId && sg.deletedAt === null
      );
      const stu = studentsMap.get(studentId);
      const stuName = stu?.fullName ?? 'Student';

      for (const link of links) {
        const guardian = db.tables.guardians.find(
          (g) => g.id === link.guardianId && g.deletedAt === null
        );
        const key = guardian?.userId ?? guardian?.id ?? link.guardianId;
        const arr = byGuardian.get(key) ?? [];
        if (!arr.some((x) => x.studentId === studentId)) {
          arr.push({ studentId, name: stuName, balanceCents });
        }
        byGuardian.set(key, arr);
      }
    }

    const reminders: FinanceReminderLogRecord[] = [];
    const currency = settings.currency || 'KES';
    const scheduledFor = deferred
      ? new Date(referenceDate.getTime() + 8 * 3_600_000).toISOString()
      : referenceDate.toISOString();

    for (const [guardianKey, children] of byGuardian.entries()) {
      const totalCents = children.reduce((acc, c) => acc + c.balanceCents, 0);
      const summary = children
        .map((c) => `${c.name}: ${currency} ${fromCents(c.balanceCents).toFixed(2)}`)
        .join('; ');
      const message =
        children.length > 1
          ? `Fee balance reminder for ${children.length} learners (${summary}). Total due: ${currency} ${fromCents(totalCents).toFixed(2)}. View & pay: /app/my-fees`
          : `Fee balance reminder: ${summary}. View & pay: /app/my-fees`;

      const row = this.repo.insertReminderLog({
        id: generateUuid(),
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        guardianUserId: guardianKey,
        studentIds: children.map((c) => c.studentId),
        totalBalance: fromCents(totalCents),
        message,
        deferredForQuietHours: deferred,
        scheduledFor,
        sentAt: referenceDate.toISOString(),
      });
      reminders.push(row);
    }

    this.repo.appendAuditLog({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: input.campusId ?? null,
      actorUserId: actor.userId,
      actorRole: actor.roleKey,
      action: 'reminder_campaign_sent',
      entityType: 'reminder_campaign',
      entityId: generateUuid(),
      metadataJson: {
        queuedCount: reminders.length,
        skippedRatibaCount,
        skippedBelowThresholdCount,
        deferredForQuietHours: deferred,
      },
    });

    return {
      queuedCount: reminders.length,
      skippedRatibaCount,
      skippedBelowThresholdCount,
      deferredForQuietHours: deferred,
      reminders,
    };
  }
}
