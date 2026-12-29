import { generateUuid } from '../../core/crypto.ts';
import {
  getNairobiClock,
  isNairobiQuietHours,
  type ParentNotificationChannel,
  type ParentPreferredLanguage,
} from '../parent/index.ts';
import type { AttendanceRepository } from './attendance.repository.ts';
import type {
  AttendanceAlertDispatchResult,
  AttendanceSessionRecord,
} from './attendance.types.ts';

function resolveActiveParentUserIdsForStudent(
  repo: AttendanceRepository,
  schoolId: string,
  studentId: string
): string[] {
  const db = repo.getDb();
  const explicitLinks = db.tables.parentStudentLinks.filter(
    (l) => l.schoolId === schoolId && l.studentId === studentId && l.status === 'active'
  );
  const userIds = new Set<string>(explicitLinks.map((l) => l.parentUserId));

  if (userIds.size === 0) {
    const guardianLinks = db.tables.studentGuardians.filter(
      (sg) => sg.schoolId === schoolId && sg.studentId === studentId && sg.deletedAt === null
    );
    for (const sg of guardianLinks) {
      const guardian = db.tables.guardians.find(
        (g) =>
          g.id === sg.guardianId &&
          g.schoolId === schoolId &&
          g.deletedAt === null &&
          Boolean(g.userId)
      );
      if (guardian?.userId) userIds.add(guardian.userId);
    }
  }

  return Array.from(userIds);
}

function buildAbsenceLateMessage(input: {
  language: ParentPreferredLanguage;
  schoolName: string;
  studentName: string;
  className: string;
  status: 'absent' | 'late';
  sessionDate: string;
  arrivalTime: string | null;
}): { subject: string; body: string } {
  const isSw = input.language === 'sw';
  if (input.status === 'absent') {
    return isSw
      ? {
          subject: `${input.schoolName}: Taarifa ya Kutohudhuria — ${input.studentName}`,
          body: `${input.studentName} (${input.className}) amewekwa alama ya KUTOKUWEPO darasani tarehe ${input.sessionDate}. Tafadhali wasiliana na ofisi ya shule au utume ujumbe wa ruhusa.`,
        }
      : {
          subject: `${input.schoolName}: Absence Alert — ${input.studentName}`,
          body: `${input.studentName} (${input.className}) was marked ABSENT during roll call on ${input.sessionDate}. Please contact the school office or submit a leave note in the Parent Portal.`,
        };
  }
  const timeText = input.arrivalTime ? ` at ${input.arrivalTime} EAT` : '';
  return isSw
    ? {
        subject: `${input.schoolName}: Taarifa ya Kuchelewa — ${input.studentName}`,
        body: `${input.studentName} (${input.className}) alifika shuleni akiwa amechelewa${input.arrivalTime ? ` saa ${input.arrivalTime} EAT` : ''} tarehe ${input.sessionDate}.`,
      }
    : {
        subject: `${input.schoolName}: Late Arrival — ${input.studentName}`,
        body: `${input.studentName} (${input.className}) was marked LATE${timeText} on ${input.sessionDate}.`,
      };
}

export class AttendanceAlertsWorker {
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastEscalationYmdBySchool = new Map<string, string>();

  constructor(private readonly repo: AttendanceRepository) {}

  public dispatchSessionSubmittedAlerts(input: {
    organizationId: string;
    schoolId: string;
    session: AttendanceSessionRecord;
    now?: Date;
  }): AttendanceAlertDispatchResult {
    const db = this.repo.getDb();
    const now = input.now ?? new Date();
    const nowIso = now.toISOString();
    const settings = this.repo.getOrDefaultSettings(input.schoolId, input.organizationId);
    const school = this.repo.findSchoolById(input.schoolId);
    const schoolName = school?.name ?? 'Darasa360 School';
    const cls = db.tables.classes.find((c) => c.id === input.session.classSectionId);
    const className = cls?.name ?? 'Class';
    const records = this.repo.listRecordsForSession(input.schoolId, input.session.id);

    let dispatchedCount = 0;
    let skippedAlreadyNotifiedCount = 0;
    let skippedExcusedCount = 0;
    let skippedDisabledCount = 0;

    for (const record of records) {
      if (record.status === 'excused' || record.leaveRequestId) {
        if (record.status === 'excused') skippedExcusedCount += 1;
        continue;
      }
      if (record.status !== 'absent' && record.status !== 'late') {
        continue;
      }
      if (record.status === 'absent' && !settings.autoNotifyParentOnAbsent) {
        skippedDisabledCount += 1;
        continue;
      }
      if (record.status === 'late' && !settings.autoNotifyParentOnLate) {
        skippedDisabledCount += 1;
        continue;
      }
      if (record.parentNotifiedAt) {
        skippedAlreadyNotifiedCount += 1;
        continue;
      }

      const student = db.tables.students.find(
        (s) => s.id === record.studentId && s.schoolId === input.schoolId && s.deletedAt === null
      );
      if (!student) continue;
      const studentName = [student.firstName, student.middleName, student.lastName]
        .filter(Boolean)
        .join(' ');
      const parentUserIds = resolveActiveParentUserIdsForStudent(
        this.repo,
        input.schoolId,
        student.id
      );

      let sentAnyForRecord = false;
      for (const parentUserId of parentUserIds) {
        const profile = db.tables.parentProfiles.find(
          (p) => p.schoolId === input.schoolId && p.userId === parentUserId
        );
        const language: ParentPreferredLanguage = profile?.preferredLanguage ?? 'en';
        const prefs = profile?.notificationPreferences ?? {
          sms: true,
          push: true,
          email: false,
          quietHours: true,
        };
        const channels: ParentNotificationChannel[] = [];
        if (prefs.sms) channels.push('sms');
        if (prefs.push) channels.push('push');
        if (prefs.email) channels.push('email');
        if (channels.length === 0) channels.push('in_app');

        const msg = buildAbsenceLateMessage({
          language,
          schoolName,
          studentName,
          className,
          status: record.status,
          sessionDate: input.session.sessionDate,
          arrivalTime: record.arrivalTime,
        });

        for (const channel of channels) {
          db.insertParentNotificationLog({
            id: generateUuid(),
            organizationId: input.organizationId,
            schoolId: input.schoolId,
            recipientUserId: parentUserId,
            notificationType: `attendance_${record.status}`,
            channel,
            language,
            subject: msg.subject,
            body: msg.body,
            status: 'sent',
            metadataJson: {
              sessionId: input.session.id,
              sessionDate: input.session.sessionDate,
              studentId: student.id,
              attendanceStatus: record.status,
              arrivalTime: record.arrivalTime,
            },
            dedupeKey: `att:${input.session.id}:${student.id}:${parentUserId}:${channel}`,
            createdAt: nowIso,
          });
          dispatchedCount += 1;
          sentAnyForRecord = true;
        }
      }

      if (sentAnyForRecord || parentUserIds.length === 0) {
        this.repo.upsertRecord({
          ...record,
          parentNotifiedAt: nowIso,
          updatedAt: nowIso,
        });
      }
    }

    return {
      dispatchedCount,
      skippedAlreadyNotifiedCount,
      skippedExcusedCount,
      skippedDisabledCount,
    };
  }

  public dispatchGateSafeArrivalAlert(input: {
    organizationId: string;
    schoolId: string;
    studentId: string;
    sessionDate: string;
    arrivalTime: string;
    now?: Date;
  }): number {
    const db = this.repo.getDb();
    const nowIso = (input.now ?? new Date()).toISOString();
    const student = db.tables.students.find(
      (s) => s.id === input.studentId && s.schoolId === input.schoolId && s.deletedAt === null
    );
    if (!student) return 0;
    const school = this.repo.findSchoolById(input.schoolId);
    const schoolName = school?.name ?? 'Darasa360 School';
    const studentName = [student.firstName, student.middleName, student.lastName]
      .filter(Boolean)
      .join(' ');
    const parentUserIds = resolveActiveParentUserIdsForStudent(
      this.repo,
      input.schoolId,
      student.id
    );
    let sent = 0;

    for (const parentUserId of parentUserIds) {
      const profile = db.tables.parentProfiles.find(
        (p) => p.schoolId === input.schoolId && p.userId === parentUserId
      );
      const language: ParentPreferredLanguage = profile?.preferredLanguage ?? 'en';
      const isSw = language === 'sw';
      const subject = isSw
        ? `${schoolName}: Mtoto Amefika Langoni — ${studentName}`
        : `${schoolName}: Gate Safe Arrival — ${studentName}`;
      const body = isSw
        ? `${studentName} amefika salama langoni saa ${input.arrivalTime} EAT tarehe ${input.sessionDate} na kusajiliwa kuwa amechelewa.`
        : `${studentName} checked in safely at the school gate at ${input.arrivalTime} EAT on ${input.sessionDate} (status updated to Late).`;

      db.insertParentNotificationLog({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        recipientUserId: parentUserId,
        notificationType: 'attendance_gate_safe_arrival',
        channel: 'sms',
        language,
        subject,
        body,
        status: 'sent',
        metadataJson: {
          studentId: student.id,
          sessionDate: input.sessionDate,
          arrivalTime: input.arrivalTime,
        },
        dedupeKey: `gate-late:${input.schoolId}:${student.id}:${input.sessionDate}:${parentUserId}`,
        createdAt: nowIso,
      });
      sent += 1;
    }

    return sent;
  }

  public dispatchGateCheckoutAlert(input: {
    organizationId: string;
    schoolId: string;
    studentId: string;
    sessionDate: string;
    status: 'sick_bay' | 'sent_home';
    remarks: string;
    now?: Date;
  }): number {
    const db = this.repo.getDb();
    const now = input.now ?? new Date();
    const nowIso = now.toISOString();
    const student = db.tables.students.find(
      (s) => s.id === input.studentId && s.schoolId === input.schoolId && s.deletedAt === null
    );
    if (!student) return 0;
    const school = this.repo.findSchoolById(input.schoolId);
    const schoolName = school?.name ?? 'Darasa360 School';
    const studentName = [student.firstName, student.middleName, student.lastName]
      .filter(Boolean)
      .join(' ');
    const parentUserIds = resolveActiveParentUserIdsForStudent(
      this.repo,
      input.schoolId,
      student.id
    );
    const quiet = isNairobiQuietHours(now);
    let sent = 0;

    for (const parentUserId of parentUserIds) {
      const profile = db.tables.parentProfiles.find(
        (p) => p.schoolId === input.schoolId && p.userId === parentUserId
      );
      const language: ParentPreferredLanguage = profile?.preferredLanguage ?? 'en';
      const label = input.status === 'sick_bay' ? 'admitted to Sick Bay' : 'cleared to be Sent Home';
      db.insertParentNotificationLog({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        recipientUserId: parentUserId,
        notificationType: `attendance_${input.status}`,
        channel: 'sms',
        language,
        subject: `${schoolName}: Student Welfare Update — ${studentName}`,
        body: `${studentName} has been ${label} on ${input.sessionDate}. Notes: ${input.remarks}`,
        status: quiet && profile?.notificationPreferences?.quietHours ? 'deferred_quiet_hours' : 'sent',
        metadataJson: {
          studentId: student.id,
          sessionDate: input.sessionDate,
          status: input.status,
        },
        dedupeKey: `gate-checkout:${input.schoolId}:${student.id}:${input.sessionDate}:${input.status}:${parentUserId}`,
        createdAt: nowIso,
      });
      sent += 1;
    }
    return sent;
  }

  public dispatchMorningCutoffEscalationForSchool(input: {
    schoolId: string;
    date?: string;
    now?: Date;
    forceIgnoreTime?: boolean;
  }): {
    skippedReason: string | null;
    date: string;
    missingClassCount: number;
    notificationsSent: number;
    missingClassIds: string[];
  } {
    const db = this.repo.getDb();
    const school = this.repo.findSchoolById(input.schoolId);
    if (!school) {
      return {
        skippedReason: 'school_not_found',
        date: input.date ?? getNairobiClock().ymd,
        missingClassCount: 0,
        notificationsSent: 0,
        missingClassIds: [],
      };
    }

    const now = input.now ?? new Date();
    const clock = getNairobiClock(now);
    const targetDate = input.date ?? clock.ymd;
    const settings = this.repo.getOrDefaultSettings(input.schoolId, school.organizationId);

    // Determine weekday for targetDate in EAT (noon UTC corresponds to 15:00 EAT same calendar day)
    const targetWeekday = getNairobiClock(new Date(`${targetDate}T12:00:00+03:00`)).weekday;
    if (targetWeekday === 'Sat' || targetWeekday === 'Sun') {
      return {
        skippedReason: 'weekend',
        date: targetDate,
        missingClassCount: 0,
        notificationsSent: 0,
        missingClassIds: [],
      };
    }

    // Check school-wide non-instructional exception
    const schoolWideHoliday = this.repo.findNonInstructionalExceptionForDate(
      input.schoolId,
      null,
      targetDate
    );
    if (schoolWideHoliday) {
      return {
        skippedReason: `non_instructional_day:${schoolWideHoliday.title}`,
        date: targetDate,
        missingClassCount: 0,
        notificationsSent: 0,
        missingClassIds: [],
      };
    }

    // Check cutoff + 15 minutes in Africa/Nairobi
    if (!input.forceIgnoreTime) {
      const [hStr, mStr] = settings.morningCutoffTime.split(':');
      const cutoffMinutes = Number(hStr ?? '8') * 60 + Number(mStr ?? '30') + 15;
      const nowMinutes = clock.hour * 60 + clock.minute;
      if (targetDate === clock.ymd && nowMinutes < cutoffMinutes) {
        return {
          skippedReason: 'before_cutoff_window',
          date: targetDate,
          missingClassCount: 0,
          notificationsSent: 0,
          missingClassIds: [],
        };
      }
    }

    const currentYear = db.tables.academicYears.find(
      (y) => y.schoolId === input.schoolId && y.isCurrent && y.deletedAt === null
    );
    const activeClasses = db.tables.classes.filter(
      (c) =>
        c.schoolId === input.schoolId &&
        c.deletedAt === null &&
        c.status === 'ACTIVE'
    );

    const campusAdminRole = db.tables.roles.find((r) => r.key === 'campus_admin');
    const schoolAdminRole = db.tables.roles.find((r) => r.key === 'school_admin');
    const nowIso = now.toISOString();

    const missingClassIds: string[] = [];
    let notificationsSent = 0;

    for (const cls of activeClasses) {
      const campusHoliday = this.repo.findNonInstructionalExceptionForDate(
        input.schoolId,
        cls.campusId,
        targetDate
      );
      if (campusHoliday) continue;

      const session = this.repo.findSessionBySlot({
        schoolId: input.schoolId,
        classSectionId: cls.id,
        sessionDate: targetDate,
        sessionType: 'morning',
        periodNumber: 0,
      });

      if (session && (session.status === 'submitted' || session.status === 'locked')) {
        continue;
      }

      missingClassIds.push(cls.id);
      const recipients = new Set<string>();

      // Notify assigned class teacher(s)
      const teacherAssigns = db.tables.teacherAssignments.filter(
        (ta) =>
          ta.schoolId === input.schoolId &&
          ta.classId === cls.id &&
          ta.deletedAt === null &&
          ta.roleType === 'CLASS_TEACHER'
      );
      for (const ta of teacherAssigns) {
        const staff = db.tables.staffProfiles.find(
          (st) => st.id === ta.staffId && st.deletedAt === null && Boolean(st.userId)
        );
        if (staff?.userId) recipients.add(staff.userId);
      }

      // Notify Campus Admins & School Admins for this campus
      for (const mem of db.tables.schoolMemberships) {
        if (
          mem.schoolId !== input.schoolId ||
          mem.status !== 'ACTIVE' ||
          mem.deletedAt !== null
        ) {
          continue;
        }
        const isCampusAdmin =
          campusAdminRole &&
          db.tables.membershipRoles.some(
            (mr) => mr.schoolMembershipId === mem.id && mr.roleId === campusAdminRole.id
          );
        const isSchoolAdmin =
          schoolAdminRole &&
          db.tables.membershipRoles.some(
            (mr) => mr.schoolMembershipId === mem.id && mr.roleId === schoolAdminRole.id
          );
        if (!isCampusAdmin && !isSchoolAdmin) continue;
        const onCampus =
          isSchoolAdmin ||
          mem.scope === 'SCHOOL' ||
          db.tables.campusMemberships.some(
            (cm) =>
              cm.schoolMembershipId === mem.id &&
              cm.campusId === cls.campusId &&
              cm.deletedAt === null
          );
        if (onCampus) recipients.add(mem.userId);
      }

      for (const userId of recipients) {
        db.insertParentNotificationLog({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: input.schoolId,
          recipientUserId: userId,
          notificationType: 'attendance_cutoff_escalation',
          channel: 'in_app',
          language: 'en',
          subject: `Pending Morning Roll Call: ${cls.name} (${targetDate})`,
          body: `Morning attendance register for ${cls.name} has not been submitted past the ${settings.morningCutoffTime} EAT cutoff on ${targetDate}.`,
          status: 'sent',
          metadataJson: {
            classSectionId: cls.id,
            campusId: cls.campusId,
            date: targetDate,
            cutoffTime: settings.morningCutoffTime,
          },
          dedupeKey: `cutoff:${input.schoolId}:${cls.id}:${targetDate}:${userId}`,
          createdAt: nowIso,
        });
        notificationsSent += 1;
      }
    }

    return {
      skippedReason: null,
      date: targetDate,
      missingClassCount: missingClassIds.length,
      notificationsSent,
      missingClassIds,
    };
  }

  public startScheduler(): void {
    if (this.timer) return;
    // Check every 5 minutes after morning_cutoff_time + 15m EAT
    this.timer = setInterval(() => {
      try {
        const now = new Date();
        const clock = getNairobiClock(now);
        const db = this.repo.getDb();
        for (const school of db.tables.schools) {
          if (school.deletedAt !== null) continue;
          if (this.lastEscalationYmdBySchool.get(school.id) === clock.ymd) continue;
          const res = this.dispatchMorningCutoffEscalationForSchool({
            schoolId: school.id,
            date: clock.ymd,
            now,
            forceIgnoreTime: false,
          });
          if (
            res.skippedReason !== 'before_cutoff_window' &&
            res.skippedReason !== 'school_not_found'
          ) {
            this.lastEscalationYmdBySchool.set(school.id, clock.ymd);
          }
        }
      } catch {
        // Worker failures must not crash the HTTP server
      }
    }, 5 * 60_000);
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  public stopScheduler(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
