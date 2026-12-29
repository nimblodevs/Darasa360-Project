import { generateUuid } from '../../core/crypto.ts';
import type { ParentRepository } from './parent.repository.ts';
import type {
  ParentNotificationChannel,
  ParentNotificationLogRecord,
  ParentPreferredLanguage,
} from './parent.types.ts';

/**
 * Returns local hour (0..23) and weekday ('Mon'..'Sun') in Africa/Nairobi (EAT, UTC+3).
 */
export function getNairobiClock(date: Date = new Date()): {
  hour: number;
  minute: number;
  weekday: string;
  ymd: string;
} {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  const hour = Number(parts.hour ?? '12') % 24;
  const minute = Number(parts.minute ?? '0');
  const ymd = `${parts.year}-${parts.month}-${parts.day}`;
  return { hour, minute, weekday: parts.weekday ?? 'Fri', ymd };
}

/**
 * Quiet hours rule: 20:00 (8 PM) through 06:29 EAT.
 */
export function isNairobiQuietHours(date: Date = new Date()): boolean {
  const { hour, minute } = getNairobiClock(date);
  const totalMinutes = hour * 60 + minute;
  return totalMinutes >= 20 * 60 || totalMinutes < 6 * 60 + 30;
}

export function buildDigestMessage(input: {
  language: ParentPreferredLanguage;
  schoolName: string;
  parentName: string;
  childrenSummaries: Array<{
    childName: string;
    pendingAssignments: number;
    overdueAssignments: number;
    presentDays: number;
    totalAttendanceDays: number;
    outstandingBalance: number | null;
  }>;
}): { subject: string; body: string } {
  const isSw = input.language === 'sw';
  const subject = isSw
    ? `${input.schoolName}: Muhtasari wa Wiki wa Familia`
    : `${input.schoolName}: Weekly Family Summary`;

  const lines = input.childrenSummaries.map((c) => {
    const feePart =
      c.outstandingBalance === null
        ? isSw
          ? 'ada imefichwa'
          : 'fees restricted'
        : isSw
          ? `salio la ada KES ${c.outstandingBalance.toLocaleString('en-KE')}`
          : `fee balance KES ${c.outstandingBalance.toLocaleString('en-KE')}`;
    if (isSw) {
      return `• ${c.childName}: kazi ${c.pendingAssignments} (zilizochelewa ${c.overdueAssignments}), mahudhurio ${c.presentDays}/${c.totalAttendanceDays}, ${feePart}`;
    }
    return `• ${c.childName}: ${c.pendingAssignments} pending task(s) (${c.overdueAssignments} overdue), attendance ${c.presentDays}/${c.totalAttendanceDays}, ${feePart}`;
  });

  const greeting = isSw
    ? `Hujambo ${input.parentName}, huu ni muhtasari wa wiki hii kutoka ${input.schoolName}:`
    : `Hello ${input.parentName}, here is your weekly Darasa360 summary from ${input.schoolName}:`;

  return {
    subject,
    body: [greeting, ...lines].join('\n'),
  };
}

export class ParentWorkerService {
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastDigestYmdBySchool = new Map<string, string>();

  constructor(private readonly repo: ParentRepository) {}

  public startWeeklyScheduler(): void {
    if (this.timer) return;
    // Check every 15 minutes whether it is Friday 17:00 EAT
    this.timer = setInterval(() => {
      const clock = getNairobiClock(new Date());
      if (clock.weekday === 'Fri' && clock.hour >= 17) {
        const db = this.repo.getDb();
        for (const school of db.tables.schools) {
          if (school.deletedAt !== null) continue;
          if (this.lastDigestYmdBySchool.get(school.id) === clock.ymd) continue;
          this.lastDigestYmdBySchool.set(school.id, clock.ymd);
          this.runWeeklyFamilyDigestForSchool(school.id, { now: new Date() });
        }
      }
    }, 15 * 60_000);
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public enqueueLeaveSubmissionAlerts(input: {
    organizationId: string;
    schoolId: string;
    campusId: string;
    studentId: string;
    studentName: string;
    leaveRequestId: string;
    leaveType: string;
    startDate: string;
    endDate: string;
    now?: Date;
  }): ParentNotificationLogRecord[] {
    const db = this.repo.getDb();
    const now = input.now ?? new Date();
    const nowIso = now.toISOString();
    const recipients = new Set<string>();

    // Find assigned class teacher(s) for student's active class
    const currentYear = db.tables.academicYears.find(
      (y) => y.schoolId === input.schoolId && y.isCurrent && y.deletedAt === null
    );
    const activePlacement = db.tables.placements.find(
      (p) =>
        p.schoolId === input.schoolId &&
        p.studentId === input.studentId &&
        p.status === 'ASSIGNED' &&
        p.endedAt === null &&
        (!currentYear || p.academicYearId === currentYear.id)
    );
    const activeEnrollment = activePlacement
      ? null
      : db.tables.studentEnrollments.find(
          (e) =>
            e.schoolId === input.schoolId &&
            e.studentId === input.studentId &&
            e.status === 'ENROLLED' &&
            (!currentYear || e.academicYearId === currentYear.id)
        );
    const classId = activePlacement?.classId ?? activeEnrollment?.classId ?? null;
    if (classId) {
      const teacherAssigns = db.tables.teacherAssignments.filter(
        (ta) =>
          ta.schoolId === input.schoolId &&
          ta.classId === classId &&
          ta.deletedAt === null &&
          ta.roleType === 'CLASS_TEACHER'
      );
      for (const ta of teacherAssigns) {
        const staff = db.tables.staffProfiles.find(
          (st) => st.id === ta.staffId && st.deletedAt === null && Boolean(st.userId)
        );
        if (staff?.userId) recipients.add(staff.userId);
      }
    }

    // Also include Campus Admins assigned to student's campus
    const campusAdminRole = db.tables.roles.find((r) => r.key === 'campus_admin');
    if (campusAdminRole) {
      const schoolMemberships = db.tables.schoolMemberships.filter(
        (m) => m.schoolId === input.schoolId && m.status === 'ACTIVE' && m.deletedAt === null
      );
      for (const mem of schoolMemberships) {
        const hasRole = db.tables.membershipRoles.some(
          (mr) => mr.schoolMembershipId === mem.id && mr.roleId === campusAdminRole.id
        );
        if (!hasRole) continue;
        const onCampus =
          mem.scope === 'SCHOOL' ||
          db.tables.campusMemberships.some(
            (cm) =>
              cm.schoolMembershipId === mem.id &&
              cm.campusId === input.campusId &&
              cm.deletedAt === null
          );
        if (onCampus) recipients.add(mem.userId);
      }
    }

    const created: ParentNotificationLogRecord[] = [];
    for (const userId of recipients) {
      created.push(
        this.repo.insertNotificationLog({
          id: generateUuid(),
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          recipientUserId: userId,
          notificationType: 'leave_request_submitted',
          channel: 'in_app',
          language: 'en',
          subject: `Leave Request: ${input.studentName}`,
          body: `A ${input.leaveType.replace(/_/g, ' ')} note (${input.startDate} to ${input.endDate}) was submitted for ${input.studentName}.`,
          status: 'sent',
          metadataJson: {
            leaveRequestId: input.leaveRequestId,
            studentId: input.studentId,
            campusId: input.campusId,
          },
          dedupeKey: `leave:${input.leaveRequestId}:${userId}`,
          createdAt: nowIso,
        })
      );
    }
    return created;
  }

  public runWeeklyFamilyDigestForSchool(
    schoolId: string,
    options?: { now?: Date; forceIgnoreQuietHours?: boolean }
  ): {
    sentCount: number;
    deferredQuietHoursCount: number;
    logs: ParentNotificationLogRecord[];
  } {
    const db = this.repo.getDb();
    const school = this.repo.findSchoolById(schoolId);
    if (!school) {
      return { sentCount: 0, deferredQuietHoursCount: 0, logs: [] };
    }
    const now = options?.now ?? new Date();
    const nowIso = now.toISOString();
    const clock = getNairobiClock(now);
    const quietNow = !options?.forceIgnoreQuietHours && isNairobiQuietHours(now);

    const activeLinks = db.tables.parentStudentLinks.filter(
      (l) => l.schoolId === schoolId && l.status === 'active'
    );
    const linksByParent = new Map<string, typeof activeLinks>();
    for (const link of activeLinks) {
      const arr = linksByParent.get(link.parentUserId) ?? [];
      arr.push(link);
      linksByParent.set(link.parentUserId, arr);
    }

    const logs: ParentNotificationLogRecord[] = [];
    let sentCount = 0;
    let deferredQuietHoursCount = 0;

    for (const [parentUserId, links] of linksByParent.entries()) {
      const parentUser = this.repo.findUserById(parentUserId);
      if (!parentUser) continue;

      const profile = this.repo.getParentProfile(schoolId, parentUserId);
      const language: ParentPreferredLanguage = profile?.preferredLanguage ?? 'en';
      const prefs = profile?.notificationPreferences ?? {
        sms: true,
        push: true,
        email: false,
        quietHours: true,
      };

      const childrenSummaries = links
        .map((link) => {
          const student = this.repo.findStudentInSchool(schoolId, link.studentId);
          if (!student) return null;
          const childName = [student.firstName, student.middleName, student.lastName]
            .filter(Boolean)
            .join(' ');

          let pendingAssignments = 0;
          let overdueAssignments = 0;
          if (link.canViewAcademics) {
            const subs = db.tables.assignmentSubmissions.filter(
              (s) => s.schoolId === schoolId && s.studentId === student.id && s.status === 'pending'
            );
            for (const sub of subs) {
              const asg = db.tables.assignments.find(
                (a) => a.id === sub.assignmentId && a.status === 'published'
              );
              if (!asg) continue;
              pendingAssignments += 1;
              if (Date.parse(asg.dueAt) < now.getTime()) overdueAssignments += 1;
            }
          }

          const attendanceRows = db.tables.studentAttendance.filter(
            (a) => a.schoolId === schoolId && a.studentId === student.id
          );
          const presentDays = attendanceRows.filter(
            (a) => a.status === 'present' || a.status === 'late'
          ).length;

          let outstandingBalance: number | null = null;
          if (link.canViewFinance) {
            const invoices = db.tables.invoices.filter(
              (inv) =>
                inv.schoolId === schoolId &&
                inv.studentId === student.id &&
                inv.status !== 'VOID' &&
                inv.status !== 'DRAFT'
            );
            outstandingBalance = invoices.reduce((acc, inv) => acc + inv.outstandingBalance, 0);
          }

          return {
            childName,
            pendingAssignments,
            overdueAssignments,
            presentDays,
            totalAttendanceDays: attendanceRows.length,
            outstandingBalance,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      if (childrenSummaries.length === 0) continue;

      const msg = buildDigestMessage({
        language,
        schoolName: school.name,
        parentName: parentUser.fullName,
        childrenSummaries,
      });

      const channels: ParentNotificationChannel[] = [];
      if (prefs.sms) channels.push('sms');
      if (prefs.push) channels.push('push');
      if (prefs.email) channels.push('email');
      if (channels.length === 0) channels.push('in_app');

      for (const channel of channels) {
        const isDeferred = quietNow && prefs.quietHours && (channel === 'sms' || channel === 'push');
        const status = isDeferred ? 'deferred_quiet_hours' : 'sent';
        if (isDeferred) deferredQuietHoursCount += 1;
        else sentCount += 1;

        logs.push(
          this.repo.insertNotificationLog({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId,
            recipientUserId: parentUserId,
            notificationType: 'weekly_family_digest',
            channel,
            language,
            subject: msg.subject,
            body: msg.body,
            status,
            metadataJson: {
              ymd: clock.ymd,
              childCount: childrenSummaries.length,
            },
            dedupeKey: `digest:${schoolId}:${parentUserId}:${clock.ymd}:${channel}`,
            createdAt: nowIso,
          })
        );
      }
    }

    return { sentCount, deferredQuietHoursCount, logs };
  }
}
