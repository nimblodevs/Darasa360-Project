import { generateUuid } from '../../../core/crypto.ts';
import type { DarasaDatabase } from '../../../core/db.ts';
import type {
  AssignmentRecord,
  DispatchedNotificationRecord,
  NotificationChannel,
  NotificationType,
} from '../assignments.types.ts';
import type { AssignmentSettingsService } from '../settings.service.ts';
import {
  ASSIGNMENT_QUEUE_NAMES,
  type AssignmentJobSummary,
  type AssignmentPublishedJobPayload,
  type SubmissionReviewedJobPayload,
} from './assignment.events.ts';

export const SCHOOL_TIMEZONE = 'Africa/Nairobi';
const EAT_OFFSET_MS = 3 * 60 * 60 * 1000; // Africa/Nairobi is UTC+3 with no DST

export function toEatDateString(input: string | Date): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: SCHOOL_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function getEatMinutesOfDay(date: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: SCHOOL_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return hour * 60 + minute;
}

function parseHhmmToMinutes(value: string | null): number | null {
  if (!value) return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function isWithinQuietHours(
  date: Date,
  quietHoursStart: string | null,
  quietHoursEnd: string | null
): boolean {
  const start = parseHhmmToMinutes(quietHoursStart);
  const end = parseHhmmToMinutes(quietHoursEnd);
  if (start === null || end === null || start === end) return false;

  const current = getEatMinutesOfDay(date);
  if (start > end) {
    // Overnight window, e.g. 20:00 -> 06:30
    return current >= start || current < end;
  }
  return current >= start && current < end;
}

export function nextAllowedDispatchTime(
  date: Date,
  quietHoursStart: string | null,
  quietHoursEnd: string | null
): { scheduledFor: string; deferredForQuietHours: boolean } {
  if (!isWithinQuietHours(date, quietHoursStart, quietHoursEnd)) {
    return { scheduledFor: date.toISOString(), deferredForQuietHours: false };
  }

  const endMinutes = parseHhmmToMinutes(quietHoursEnd) ?? 6 * 60 + 30;
  const currentMinutes = getEatMinutesOfDay(date);
  let deltaMinutes = endMinutes - currentMinutes;
  if (deltaMinutes <= 0) {
    deltaMinutes += 24 * 60;
  }

  const targetMs = date.getTime() + deltaMinutes * 60 * 1000;
  // Align seconds/milliseconds to the exact quiet-hours end minute in EAT
  const eatShifted = new Date(targetMs + EAT_OFFSET_MS);
  eatShifted.setUTCSeconds(0, 0);
  const alignedUtc = new Date(eatShifted.getTime() - EAT_OFFSET_MS);
  return { scheduledFor: alignedUtc.toISOString(), deferredForQuietHours: true };
}

export class AssignmentWorkerDispatcher {
  public readonly dispatchedNotifications: DispatchedNotificationRecord[] = [];

  constructor(
    private readonly db: DarasaDatabase,
    private readonly settingsService: AssignmentSettingsService
  ) {}

  public clearDispatchedForTests(): void {
    this.dispatchedNotifications.length = 0;
  }

  private resolveStudentUserIdsAndParents(
    schoolId: string,
    organizationId: string,
    studentIds: string[]
  ): {
    studentUsers: Map<string, string>;
    parentToChildren: Map<string, Array<{ studentId: string; studentName: string }>>;
    studentToParentUsers: Map<string, string[]>;
  } {
    const studentUsers = new Map<string, string>();
    const parentToChildren = new Map<string, Array<{ studentId: string; studentName: string }>>();
    const studentToParentUsers = new Map<string, string[]>();

    const targetStudents = new Set(studentIds);
    const guardiansById = new Map(
      this.db.tables.guardians
        .filter(
          (g) =>
            g.schoolId === schoolId &&
            g.organizationId === organizationId &&
            g.deletedAt === null &&
            Boolean(g.userId)
        )
        .map((g) => [g.id, g])
    );

    const studentsById = new Map<string, { name: string; userId: string | null }>();
    for (const s of this.db.tables.students) {
      if (
        s.schoolId === schoolId &&
        s.organizationId === organizationId &&
        s.deletedAt === null &&
        targetStudents.has(s.id)
      ) {
        const name = [s.firstName, s.lastName].filter(Boolean).join(' ').trim() || s.admissionNumber;
        studentsById.set(s.id, { name, userId: s.userId ?? null });
        if (s.userId) {
          studentUsers.set(s.id, s.userId);
        }
      }
    }

    for (const sg of this.db.tables.studentGuardians) {
      if (
        sg.schoolId !== schoolId ||
        sg.organizationId !== organizationId ||
        sg.deletedAt !== null ||
        !targetStudents.has(sg.studentId)
      ) {
        continue;
      }
      const guardian = guardiansById.get(sg.guardianId);
      if (!guardian?.userId) continue;
      const parentUserId = guardian.userId;

      const list = studentToParentUsers.get(sg.studentId) ?? [];
      if (!list.includes(parentUserId)) {
        list.push(parentUserId);
        studentToParentUsers.set(sg.studentId, list);
      }

      const info = studentsById.get(sg.studentId);
      if (info) {
        const children = parentToChildren.get(parentUserId) ?? [];
        if (!children.some((c) => c.studentId === sg.studentId)) {
          children.push({ studentId: sg.studentId, studentName: info.name });
          parentToChildren.set(parentUserId, children);
        }
      }
    }

    return { studentUsers, parentToChildren, studentToParentUsers };
  }

  private recordAndDispatch(input: {
    schoolId: string;
    organizationId: string;
    assignmentId: string;
    recipientUserId: string;
    notificationType: NotificationType;
    channel: NotificationChannel;
    title: string;
    body: string;
    now: Date;
    quietHoursStart: string | null;
    quietHoursEnd: string | null;
    metadata?: Record<string, unknown>;
  }): { sent: boolean; deferred: boolean; duplicate: boolean } {
    const inserted = this.db.insertAssignmentNotificationLogIfMissing({
      id: generateUuid(),
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      assignmentId: input.assignmentId,
      recipientUserId: input.recipientUserId,
      notificationType: input.notificationType,
      channel: input.channel,
      sentAt: input.now.toISOString(),
    });
    if (!inserted) {
      return { sent: false, deferred: false, duplicate: true };
    }

    const timing = nextAllowedDispatchTime(input.now, input.quietHoursStart, input.quietHoursEnd);
    this.dispatchedNotifications.push({
      id: generateUuid(),
      schoolId: input.schoolId,
      assignmentId: input.assignmentId,
      recipientUserId: input.recipientUserId,
      notificationType: input.notificationType,
      channel: input.channel,
      title: input.title,
      body: input.body,
      scheduledFor: timing.scheduledFor,
      deferredForQuietHours: timing.deferredForQuietHours,
      metadata: input.metadata,
    });
    return { sent: true, deferred: timing.deferredForQuietHours, duplicate: false };
  }

  public enqueueAssignmentPublished(payload: AssignmentPublishedJobPayload): AssignmentJobSummary {
    const now = payload.nowIso ? new Date(payload.nowIso) : new Date();
    const assignment = this.db.tables.assignments.find(
      (a) =>
        a.id === payload.assignmentId &&
        a.schoolId === payload.schoolId &&
        a.organizationId === payload.organizationId
    );
    if (!assignment || assignment.status !== 'published') {
      return {
        queue: ASSIGNMENT_QUEUE_NAMES.PUBLISHED,
        processedCount: 0,
        notificationsSent: 0,
        deferredCount: 0,
        skippedDuplicates: 0,
      };
    }

    const settings = this.settingsService.getOrDefault(payload.schoolId, payload.organizationId);
    const submissions = this.db.tables.assignmentSubmissions.filter(
      (s) =>
        s.schoolId === payload.schoolId &&
        s.organizationId === payload.organizationId &&
        s.assignmentId === assignment.id
    );
    const studentIds = submissions.map((s) => s.studentId);
    const { studentUsers, parentToChildren } = this.resolveStudentUserIdsAndParents(
      payload.schoolId,
      payload.organizationId,
      studentIds
    );

    const isHighlighted =
      assignment.category === 'holiday_work' || assignment.category === 'project';
    const label =
      assignment.category === 'holiday_work'
        ? 'Holiday Work'
        : assignment.category === 'project'
          ? 'Project'
          : 'Assignment';
    const dueLabel = toEatDateString(assignment.dueAt);

    let notificationsSent = 0;
    let deferredCount = 0;
    let skippedDuplicates = 0;

    for (const userId of studentUsers.values()) {
      const res = this.recordAndDispatch({
        schoolId: payload.schoolId,
        organizationId: payload.organizationId,
        assignmentId: assignment.id,
        recipientUserId: userId,
        notificationType: 'published',
        channel: 'in_app',
        title: `New ${label}: ${assignment.title}`,
        body: `Due on ${dueLabel} (EAT).`,
        now,
        quietHoursStart: settings.quietHoursStart,
        quietHoursEnd: settings.quietHoursEnd,
        metadata: { category: assignment.category, highlighted: isHighlighted },
      });
      if (res.sent) notificationsSent += 1;
      if (res.deferred) deferredCount += 1;
      if (res.duplicate) skippedDuplicates += 1;
    }

    if (settings.notifyParentsOnPublish) {
      for (const [parentUserId, children] of parentToChildren.entries()) {
        const names = children.map((c) => c.studentName).join(', ');
        const res = this.recordAndDispatch({
          schoolId: payload.schoolId,
          organizationId: payload.organizationId,
          assignmentId: assignment.id,
          recipientUserId: parentUserId,
          notificationType: 'published',
          channel: 'in_app',
          title: `${label} Published for ${names}`,
          body: `${assignment.title} is due on ${dueLabel} (EAT).`,
          now,
          quietHoursStart: settings.quietHoursStart,
          quietHoursEnd: settings.quietHoursEnd,
          metadata: {
            category: assignment.category,
            highlighted: isHighlighted,
            childCount: children.length,
          },
        });
        if (res.sent) notificationsSent += 1;
        if (res.deferred) deferredCount += 1;
        if (res.duplicate) skippedDuplicates += 1;
      }
    }

    return {
      queue: ASSIGNMENT_QUEUE_NAMES.PUBLISHED,
      processedCount: studentUsers.size + (settings.notifyParentsOnPublish ? parentToChildren.size : 0),
      notificationsSent,
      deferredCount,
      skippedDuplicates,
    };
  }

  public enqueueSubmissionReviewed(payload: SubmissionReviewedJobPayload): AssignmentJobSummary {
    const now = payload.nowIso ? new Date(payload.nowIso) : new Date();
    const assignment = this.db.tables.assignments.find(
      (a) =>
        a.id === payload.assignmentId &&
        a.schoolId === payload.schoolId &&
        a.organizationId === payload.organizationId
    );
    const submission = this.db.tables.assignmentSubmissions.find(
      (s) =>
        s.id === payload.submissionId &&
        s.schoolId === payload.schoolId &&
        s.organizationId === payload.organizationId
    );
    if (!assignment || !submission) {
      return {
        queue: ASSIGNMENT_QUEUE_NAMES.SUBMISSION_REVIEWED,
        processedCount: 0,
        notificationsSent: 0,
        deferredCount: 0,
        skippedDuplicates: 0,
      };
    }

    const settings = this.settingsService.getOrDefault(payload.schoolId, payload.organizationId);
    const { studentUsers, studentToParentUsers } = this.resolveStudentUserIdsAndParents(
      payload.schoolId,
      payload.organizationId,
      [submission.studentId]
    );

    const notificationType: NotificationType =
      payload.status === 'returned' ? 'returned' : 'reviewed';
    const title =
      notificationType === 'returned'
        ? `Resubmission Requested: ${assignment.title}`
        : `Feedback Available: ${assignment.title}`;
    const body =
      submission.teacherFeedback ??
      (notificationType === 'returned'
        ? 'Your teacher returned this work for revision.'
        : 'Your submission has been reviewed.');

    const recipients = new Set<string>();
    const studentUserId = studentUsers.get(submission.studentId);
    if (studentUserId) recipients.add(studentUserId);
    for (const parentUserId of studentToParentUsers.get(submission.studentId) ?? []) {
      recipients.add(parentUserId);
    }

    let notificationsSent = 0;
    let deferredCount = 0;
    let skippedDuplicates = 0;

    for (const recipientUserId of recipients) {
      const res = this.recordAndDispatch({
        schoolId: payload.schoolId,
        organizationId: payload.organizationId,
        assignmentId: assignment.id,
        recipientUserId,
        notificationType,
        channel: 'in_app',
        title,
        body,
        now,
        quietHoursStart: settings.quietHoursStart,
        quietHoursEnd: settings.quietHoursEnd,
        metadata: {
          submissionId: submission.id,
          status: payload.status,
          score: submission.score,
          rubricRating: submission.rubricRating,
        },
      });
      if (res.sent) notificationsSent += 1;
      if (res.deferred) deferredCount += 1;
      if (res.duplicate) skippedDuplicates += 1;
    }

    return {
      queue: ASSIGNMENT_QUEUE_NAMES.SUBMISSION_REVIEWED,
      processedCount: recipients.size,
      notificationsSent,
      deferredCount,
      skippedDuplicates,
    };
  }

  public runDueReminderCron(now: Date = new Date()): AssignmentJobSummary {
    const nowMs = now.getTime();
    let processedCount = 0;
    let notificationsSent = 0;
    let deferredCount = 0;
    let skippedDuplicates = 0;

    for (const assignment of this.db.tables.assignments) {
      if (assignment.status !== 'published') continue;
      const settings = this.settingsService.getOrDefault(
        assignment.schoolId,
        assignment.organizationId
      );
      const dueMs = Date.parse(assignment.dueAt);
      if (!Number.isFinite(dueMs) || dueMs <= nowMs) continue;

      const windowMs = settings.reminderHoursBeforeDue * 60 * 60 * 1000;
      if (dueMs - nowMs > windowMs) continue;

      const pendingSubs = this.db.tables.assignmentSubmissions.filter(
        (s) =>
          s.schoolId === assignment.schoolId &&
          s.organizationId === assignment.organizationId &&
          s.assignmentId === assignment.id &&
          s.status === 'pending'
      );
      if (pendingSubs.length === 0) continue;

      const { studentUsers } = this.resolveStudentUserIdsAndParents(
        assignment.schoolId,
        assignment.organizationId,
        pendingSubs.map((s) => s.studentId)
      );

      for (const userId of studentUsers.values()) {
        processedCount += 1;
        const res = this.recordAndDispatch({
          schoolId: assignment.schoolId,
          organizationId: assignment.organizationId,
          assignmentId: assignment.id,
          recipientUserId: userId,
          notificationType: 'due_reminder',
          channel: 'in_app',
          title: `Reminder: ${assignment.title}`,
          body: `This ${assignment.category.replace('_', ' ')} is due on ${toEatDateString(assignment.dueAt)} (EAT).`,
          now,
          quietHoursStart: settings.quietHoursStart,
          quietHoursEnd: settings.quietHoursEnd,
        });
        if (res.sent) notificationsSent += 1;
        if (res.deferred) deferredCount += 1;
        if (res.duplicate) skippedDuplicates += 1;
      }
    }

    return {
      queue: ASSIGNMENT_QUEUE_NAMES.DUE_REMINDER_CRON,
      processedCount,
      notificationsSent,
      deferredCount,
      skippedDuplicates,
    };
  }

  /**
   * Batched daily parent digest (07:30 EAT): groups all overdue pending items
   * across a parent's linked children into ONE consolidated notification per school.
   */
  public runOverdueDigestCron(now: Date = new Date()): AssignmentJobSummary {
    const nowMs = now.getTime();
    let processedCount = 0;
    let notificationsSent = 0;
    let deferredCount = 0;
    let skippedDuplicates = 0;

    // Group by schoolId|organizationId
    const bySchool = new Map<string, AssignmentRecord[]>();
    for (const assignment of this.db.tables.assignments) {
      if (assignment.status !== 'published') continue;
      const dueMs = Date.parse(assignment.dueAt);
      if (!Number.isFinite(dueMs) || dueMs >= nowMs) continue;
      const key = `${assignment.schoolId}|${assignment.organizationId}`;
      const list = bySchool.get(key) ?? [];
      list.push(assignment);
      bySchool.set(key, list);
    }

    for (const [key, overdueAssignments] of bySchool.entries()) {
      const [schoolId, organizationId] = key.split('|');
      const settings = this.settingsService.getOrDefault(schoolId, organizationId);
      if (!settings.notifyParentsOnOverdue) continue;

      const parentDigests = new Map<
        string,
        Array<{ assignmentId: string; title: string; studentName: string; dueDate: string }>
      >();

      for (const assignment of overdueAssignments) {
        const pendingSubs = this.db.tables.assignmentSubmissions.filter(
          (s) =>
            s.schoolId === schoolId &&
            s.organizationId === organizationId &&
            s.assignmentId === assignment.id &&
            s.status === 'pending'
        );
        if (pendingSubs.length === 0) continue;

        const { parentToChildren } = this.resolveStudentUserIdsAndParents(
          schoolId,
          organizationId,
          pendingSubs.map((s) => s.studentId)
        );

        for (const [parentUserId, children] of parentToChildren.entries()) {
          const entries = parentDigests.get(parentUserId) ?? [];
          for (const child of children) {
            entries.push({
              assignmentId: assignment.id,
              title: assignment.title,
              studentName: child.studentName,
              dueDate: toEatDateString(assignment.dueAt),
            });
          }
          parentDigests.set(parentUserId, entries);
        }
      }

      for (const [parentUserId, items] of parentDigests.entries()) {
        if (items.length === 0) continue;
        processedCount += 1;

        // Deduplicate per distinct (assignmentId, recipientUserId, 'overdue', 'in_app')
        // so multiple children sharing the same overdue assignment are all included in ONE digest.
        const freshAssignmentIds = new Set<string>();
        const uniqueAssignmentIds = Array.from(new Set(items.map((i) => i.assignmentId)));
        for (const assignmentId of uniqueAssignmentIds) {
          const logged = this.db.insertAssignmentNotificationLogIfMissing({
            id: generateUuid(),
            organizationId,
            schoolId,
            assignmentId,
            recipientUserId: parentUserId,
            notificationType: 'overdue',
            channel: 'in_app',
            sentAt: now.toISOString(),
          });
          if (logged) {
            freshAssignmentIds.add(assignmentId);
          } else {
            skippedDuplicates += 1;
          }
        }

        const freshItems = items.filter((item) => freshAssignmentIds.has(item.assignmentId));
        if (freshItems.length === 0) continue;

        const timing = nextAllowedDispatchTime(
          now,
          settings.quietHoursStart,
          settings.quietHoursEnd
        );
        const childNames = Array.from(new Set(freshItems.map((i) => i.studentName))).join(', ');
        const lines = freshItems.map((i) => `${i.studentName}: ${i.title} (due ${i.dueDate})`);

        this.dispatchedNotifications.push({
          id: generateUuid(),
          schoolId,
          assignmentId: freshItems[0].assignmentId,
          recipientUserId: parentUserId,
          notificationType: 'overdue',
          channel: 'in_app',
          title: `Overdue Assignments Digest (${freshItems.length})`,
          body: `${childNames} — ${lines.join('; ')}`,
          scheduledFor: timing.scheduledFor,
          deferredForQuietHours: timing.deferredForQuietHours,
          metadata: {
            consolidated: true,
            itemCount: freshItems.length,
            items: freshItems,
          },
        });
        notificationsSent += 1;
        if (timing.deferredForQuietHours) deferredCount += 1;
      }
    }

    return {
      queue: ASSIGNMENT_QUEUE_NAMES.OVERDUE_DIGEST_CRON,
      processedCount,
      notificationsSent,
      deferredCount,
      skippedDuplicates,
    };
  }

  public runOrphanStorageCleanup(
    now: Date = new Date(),
    options?: { schoolId?: string | null; maxAgeMs?: number }
  ): AssignmentJobSummary {
    const maxAgeMs = options?.maxAgeMs ?? 0;
    const cutoffMs = now.getTime() - maxAgeMs;
    const eligibleCount = this.db.tables.orphanedStorageKeys.filter((k) => {
      if (k.deletedAt !== null) return false;
      if (options?.schoolId && k.schoolId !== options.schoolId) return false;
      return Date.parse(k.queuedAt) <= cutoffMs;
    }).length;

    let deleted = 0;
    if (eligibleCount > 0) {
      if (maxAgeMs <= 0) {
        deleted = this.db.markOrphanedStorageKeysDeleted(
          options?.schoolId ?? null,
          now.toISOString()
        );
      } else {
        for (const item of this.db.tables.orphanedStorageKeys) {
          if (item.deletedAt !== null) continue;
          if (options?.schoolId && item.schoolId !== options.schoolId) continue;
          if (Date.parse(item.queuedAt) <= cutoffMs) {
            item.deletedAt = now.toISOString();
            deleted += 1;
          }
        }
      }
    }

    return {
      queue: ASSIGNMENT_QUEUE_NAMES.ORPHAN_STORAGE_CLEANUP,
      processedCount: deleted,
      notificationsSent: 0,
      deferredCount: 0,
      skippedDuplicates: 0,
    };
  }
}
