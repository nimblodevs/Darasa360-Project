import { ApiError } from '../../core/errors.ts';
import { generateUuid } from '../../core/crypto.ts';
import type { AuditService } from '../audit/index.ts';
import type { AuthzContext } from '../../common/types/authz-context.ts';
import { getNairobiClock } from '../parent/index.ts';
import {
  assertCanAccessCampusForAttendance,
  assertCanManageAttendanceSettings,
  assertCanManageCalendarExceptions,
  assertCanPerformGateOperation,
  assertCanReadOwnAttendance,
  assertCanViewMonitorOrAnalytics,
  assertTeacherCanAccessClass,
  resolveAttendanceScope,
  type AttendanceScopeContext,
} from './attendance.policy.ts';
import type { AttendanceRepository } from './attendance.repository.ts';
import type { AttendanceAlertsWorker } from './attendance-alerts.worker.ts';
import type {
  AnalyticsOverviewQueryInput,
  ChronicAbsenteeismQueryInput,
  CreateCalendarExceptionInput,
  DailyMonitorQueryInput,
  ExportTermRegisterQueryInput,
  GateCheckoutInput,
  GateLateArrivalInput,
  ListAttendanceAuditLogsQueryInput,
  ListAttendanceSessionsQueryInput,
  ListCalendarExceptionsQueryInput,
  PrepareAttendanceSessionInput,
  SubmitAttendanceSessionInput,
  UpdateAttendanceSettingsInput,
} from './attendance.schema.ts';
import type {
  AttendanceDailyMonitorRow,
  AttendanceRecordItem,
  AttendanceRosterStudentRow,
  AttendanceSessionRecord,
  AttendanceSettingsRecord,
  AttendanceSummaryCounts,
  SchoolCalendarExceptionRecord,
  SessionAttendanceStatus,
} from './attendance.types.ts';

function csvEscape(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function isWeekendYmd(ymd: string): boolean {
  const weekday = getNairobiClock(new Date(`${ymd}T12:00:00+03:00`)).weekday;
  return weekday === 'Sat' || weekday === 'Sun';
}

export class AttendanceService {
  constructor(
    private readonly repo: AttendanceRepository,
    private readonly worker: AttendanceAlertsWorker,
    private readonly audit: AuditService
  ) {}

  private resolveActiveTerm(schoolId: string, requestedTermId?: string | null) {
    const db = this.repo.getDb();
    if (requestedTermId) {
      const term = db.tables.terms.find(
        (t) => t.id === requestedTermId && t.schoolId === schoolId && t.deletedAt === null
      );
      if (!term) {
        throw new ApiError(404, 'TERM_NOT_FOUND', 'Academic term not found in this school.');
      }
      return term;
    }

    const activeTerm = db.tables.terms.find(
      (t) => t.schoolId === schoolId && t.isCurrent && t.deletedAt === null
    );
    if (activeTerm) return activeTerm;

    const currentYear = db.tables.academicYears.find(
      (y) => y.schoolId === schoolId && y.isCurrent && y.deletedAt === null
    );
    const yearTerm = currentYear
      ? db.tables.terms.find(
          (t) => t.schoolId === schoolId && t.academicYearId === currentYear.id && t.deletedAt === null
        )
      : null;
    if (yearTerm) return yearTerm;

    const anyTerm = db.tables.terms.find((t) => t.schoolId === schoolId && t.deletedAt === null);
    if (!anyTerm) {
      throw new ApiError(
        400,
        'ACTIVE_TERM_REQUIRED',
        'Configure an active academic term before taking attendance.'
      );
    }
    return anyTerm;
  }

  public getSettings(ctx: AuthzContext): { settings: AttendanceSettingsRecord } {
    const scope = resolveAttendanceScope(ctx);
    return {
      settings: this.repo.getOrDefaultSettings(scope.schoolId, scope.organizationId),
    };
  }

  public updateSettings(
    ctx: AuthzContext,
    input: UpdateAttendanceSettingsInput,
    meta?: { requestId?: string; ip?: string | null; userAgent?: string | null }
  ): { settings: AttendanceSettingsRecord } {
    const scope = resolveAttendanceScope(ctx);
    assertCanManageAttendanceSettings(scope);

    const current = this.repo.getOrDefaultSettings(scope.schoolId, scope.organizationId);
    const nowIso = new Date().toISOString();
    const updated: AttendanceSettingsRecord = {
      schoolId: scope.schoolId,
      organizationId: scope.organizationId,
      attendanceMode: input.attendanceMode ?? current.attendanceMode,
      morningCutoffTime: input.morningCutoffTime ?? current.morningCutoffTime,
      autoNotifyParentOnAbsent:
        input.autoNotifyParentOnAbsent ?? current.autoNotifyParentOnAbsent,
      autoNotifyParentOnLate: input.autoNotifyParentOnLate ?? current.autoNotifyParentOnLate,
      lockEditsAfterHours: input.lockEditsAfterHours ?? current.lockEditsAfterHours,
      chronicAbsenceThresholdPct:
        input.chronicAbsenceThresholdPct ?? current.chronicAbsenceThresholdPct,
      updatedBy: scope.userId,
      updatedAt: nowIso,
    };

    const saved = this.repo.upsertSettings(updated);
    this.audit.record({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: null,
      actorUserId: scope.userId,
      action: 'ATTENDANCE_SETTINGS_UPDATED',
      entityType: 'attendance_settings',
      entityId: scope.schoolId,
      requestId: meta?.requestId ?? 'api',
      ip: meta?.ip ?? null,
      userAgent: meta?.userAgent ?? null,
      metadata: {
        attendanceMode: saved.attendanceMode,
        morningCutoffTime: saved.morningCutoffTime,
        lockEditsAfterHours: saved.lockEditsAfterHours,
        chronicAbsenceThresholdPct: saved.chronicAbsenceThresholdPct,
      },
    });
    return { settings: saved };
  }

  public listCalendarExceptions(
    ctx: AuthzContext,
    query: ListCalendarExceptionsQueryInput
  ): { exceptions: SchoolCalendarExceptionRecord[] } {
    const scope = resolveAttendanceScope(ctx);
    if (query.campusId && scope.roleTier === 'campus_admin') {
      assertCanAccessCampusForAttendance(scope, query.campusId);
    }
    const all = this.repo.listCalendarExceptions(scope.schoolId, query);
    const filtered =
      scope.allowedCampusIds === null
        ? all
        : all.filter((e) => e.campusId === null || scope.allowedCampusIds!.includes(e.campusId));
    return { exceptions: filtered };
  }

  public createCalendarException(
    ctx: AuthzContext,
    input: CreateCalendarExceptionInput,
    meta?: { requestId?: string; ip?: string | null; userAgent?: string | null }
  ): { exception: SchoolCalendarExceptionRecord } {
    const scope = resolveAttendanceScope(ctx);
    const campusId = input.campusId ?? null;
    assertCanManageCalendarExceptions(scope, campusId);

    if (campusId) {
      const campus = this.repo
        .getDb()
        .tables.campuses.find(
          (c) => c.id === campusId && c.schoolId === scope.schoolId && c.deletedAt === null
        );
      if (!campus) {
        throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Campus not found in this school.');
      }
    }

    const row: SchoolCalendarExceptionRecord = {
      id: generateUuid(),
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId,
      exceptionDate: input.exceptionDate,
      title: input.title,
      isInstructionalDay: input.isInstructionalDay,
      createdBy: scope.userId,
      createdAt: new Date().toISOString(),
    };

    const saved = this.repo.insertCalendarException(row);
    this.audit.record({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId,
      actorUserId: scope.userId,
      action: 'ATTENDANCE_CALENDAR_EXCEPTION_SAVED',
      entityType: 'school_calendar_exception',
      entityId: saved.id,
      requestId: meta?.requestId ?? 'api',
      ip: meta?.ip ?? null,
      userAgent: meta?.userAgent ?? null,
      metadata: {
        exceptionDate: saved.exceptionDate,
        title: saved.title,
        isInstructionalDay: saved.isInstructionalDay,
      },
    });
    return { exception: saved };
  }

  public deleteCalendarException(ctx: AuthzContext, exceptionId: string): { deleted: boolean } {
    const scope = resolveAttendanceScope(ctx);
    const existing = this.repo.findCalendarExceptionById(scope.schoolId, exceptionId);
    if (!existing) {
      throw new ApiError(404, 'CALENDAR_EXCEPTION_NOT_FOUND', 'Calendar exception not found.');
    }
    assertCanManageCalendarExceptions(scope, existing.campusId);
    const deleted = this.repo.deleteCalendarException(exceptionId, scope.schoolId);
    return { deleted };
  }

  public listSessions(
    ctx: AuthzContext,
    query: ListAttendanceSessionsQueryInput
  ): { sessions: Array<AttendanceSessionRecord & { className: string; campusName: string; recordCount: number }> } {
    const scope = resolveAttendanceScope(ctx);
    const db = this.repo.getDb();

    if (query.campusId && scope.roleTier === 'campus_admin') {
      assertCanAccessCampusForAttendance(scope, query.campusId);
    }

    let sessions = this.repo.listSessions(scope.schoolId, query);
    if (scope.allowedCampusIds !== null) {
      sessions = sessions.filter((s) => scope.allowedCampusIds!.includes(s.campusId));
    }
    if (scope.roleTier === 'teacher') {
      const staff = db.tables.staffProfiles.find(
        (st) => st.schoolId === scope.schoolId && st.userId === scope.userId && st.deletedAt === null
      );
      const assignedClassIds = new Set(
        staff
          ? db.tables.teacherAssignments
              .filter(
                (ta) =>
                  ta.schoolId === scope.schoolId &&
                  ta.staffId === staff.id &&
                  ta.deletedAt === null
              )
              .map((ta) => ta.classId)
          : []
      );
      sessions = sessions.filter(
        (s) => assignedClassIds.has(s.classSectionId) || s.takenByTeacherId === scope.userId
      );
    }

    const enriched = sessions.map((s) => {
      const cls = db.tables.classes.find((c) => c.id === s.classSectionId);
      const campus = db.tables.campuses.find((c) => c.id === s.campusId);
      const recordCount = this.repo.listRecordsForSession(scope.schoolId, s.id).length;
      return {
        ...s,
        className: cls?.name ?? 'Class',
        campusName: campus?.name ?? 'Campus',
        recordCount,
      };
    });

    return { sessions: enriched };
  }

  public prepareSession(
    ctx: AuthzContext,
    input: PrepareAttendanceSessionInput
  ): {
    session: AttendanceSessionRecord;
    classInfo: { id: string; name: string; campusId: string; campusName: string; gradeLevelName: string };
    nonInstructionalException: SchoolCalendarExceptionRecord | null;
    isLockedForActor: boolean;
    roster: AttendanceRosterStudentRow[];
  } {
    const scope = resolveAttendanceScope(ctx);
    const db = this.repo.getDb();

    const cls = db.tables.classes.find(
      (c) =>
        c.id === input.classSectionId &&
        c.schoolId === scope.schoolId &&
        c.deletedAt === null
    );
    if (!cls) {
      throw new ApiError(404, 'CLASS_NOT_FOUND', 'Class section not found in this school.');
    }

    const subjectId = input.subjectId ?? null;
    if (subjectId) {
      const subject = db.tables.subjects.find(
        (sub) => sub.id === subjectId && sub.schoolId === scope.schoolId && sub.deletedAt === null
      );
      if (!subject) {
        throw new ApiError(404, 'SUBJECT_NOT_FOUND', 'Subject not found in this school.');
      }
    }

    assertTeacherCanAccessClass(db, scope, cls.id, cls.campusId, subjectId);

    const term = this.resolveActiveTerm(scope.schoolId, input.academicTermId);
    const periodNumber = input.sessionType === 'lesson' ? Math.max(1, input.periodNumber || 1) : 0;

    const nowIso = new Date().toISOString();
    let session = this.repo.findSessionBySlot({
      schoolId: scope.schoolId,
      classSectionId: cls.id,
      sessionDate: input.sessionDate,
      sessionType: input.sessionType,
      periodNumber,
    });

    if (!session) {
      session = this.repo.upsertSession({
        id: generateUuid(),
        organizationId: scope.organizationId,
        schoolId: scope.schoolId,
        campusId: cls.campusId,
        academicTermId: term.id,
        classSectionId: cls.id,
        subjectId,
        sessionDate: input.sessionDate,
        sessionType: input.sessionType,
        periodNumber,
        takenByTeacherId: scope.userId,
        status: 'draft',
        submittedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    const existingRecords = this.repo.listRecordsForSession(scope.schoolId, session.id);
    const recordByStudent = new Map(existingRecords.map((r) => [r.studentId, r]));

    const rosterStudentIds = this.repo.resolveActiveClassRosterStudentIds(
      scope.schoolId,
      cls.id,
      term.id
    );
    // Include any already-saved studentIds in case enrollment changed later
    for (const r of existingRecords) {
      if (!rosterStudentIds.includes(r.studentId)) {
        rosterStudentIds.push(r.studentId);
      }
    }

    const roster: AttendanceRosterStudentRow[] = [];
    for (const studentId of rosterStudentIds) {
      const student = db.tables.students.find(
        (s) => s.id === studentId && s.schoolId === scope.schoolId && s.deletedAt === null
      );
      if (!student) continue;

      const existing = recordByStudent.get(student.id);
      const approvedLeave = this.repo.findApprovedLeaveForStudentOnDate(
        scope.schoolId,
        student.id,
        input.sessionDate
      );

      let status: SessionAttendanceStatus = existing?.status ?? 'present';
      let leaveRequestId: string | null = existing?.leaveRequestId ?? null;
      let remarks: string | null = existing?.remarks ?? null;

      if (!existing && approvedLeave) {
        status = 'excused';
        leaveRequestId = approvedLeave.id;
        remarks = approvedLeave.reason;
      } else if (existing && !existing.leaveRequestId && approvedLeave && existing.status === 'present') {
        leaveRequestId = approvedLeave.id;
      }

      roster.push({
        studentId: student.id,
        admissionNumber: student.admissionNumber,
        fullName: [student.firstName, student.middleName, student.lastName]
          .filter(Boolean)
          .join(' '),
        firstName: student.firstName,
        lastName: student.lastName,
        stream: student.stream ?? null,
        boardingPreference: (student.boardingPreference === 'BOARDING' ? 'BOARDING' : 'DAY'),
        status,
        arrivalTime: existing?.arrivalTime ?? null,
        leaveRequestId,
        leaveReason: approvedLeave?.reason ?? null,
        remarks,
        parentNotifiedAt: existing?.parentNotifiedAt ?? null,
      });
    }

    roster.sort((a, b) => a.fullName.localeCompare(b.fullName));

    const settings = this.repo.getOrDefaultSettings(scope.schoolId, scope.organizationId);
    const isLockedForActor = this.isSessionLockedForScope(session, settings, scope);
    const nonInstructionalException = this.repo.findNonInstructionalExceptionForDate(
      scope.schoolId,
      cls.campusId,
      input.sessionDate
    );

    const campus = db.tables.campuses.find((c) => c.id === cls.campusId);
    const gradeLevel = db.tables.gradeLevels.find((g) => g.id === cls.gradeLevelId);

    return {
      session,
      classInfo: {
        id: cls.id,
        name: cls.name,
        campusId: cls.campusId,
        campusName: campus?.name ?? 'Campus',
        gradeLevelName: gradeLevel?.name ?? 'Grade',
      },
      nonInstructionalException,
      isLockedForActor,
      roster,
    };
  }

  private isSessionLockedForScope(
    session: AttendanceSessionRecord,
    settings: AttendanceSettingsRecord,
    scope: AttendanceScopeContext
  ): boolean {
    if (scope.roleTier === 'school_admin' || scope.roleTier === 'campus_admin') {
      return false;
    }
    if (session.status === 'locked') return true;
    if (!session.submittedAt) return false;
    const elapsedMs = Date.now() - Date.parse(session.submittedAt);
    return elapsedMs > settings.lockEditsAfterHours * 3_600_000;
  }

  private isSessionWindowExpired(
    session: AttendanceSessionRecord,
    settings: AttendanceSettingsRecord
  ): boolean {
    if (session.status === 'locked') return true;
    if (!session.submittedAt) return false;
    const elapsedMs = Date.now() - Date.parse(session.submittedAt);
    return elapsedMs > settings.lockEditsAfterHours * 3_600_000;
  }

  public submitSession(
    ctx: AuthzContext,
    sessionId: string,
    input: SubmitAttendanceSessionInput,
    meta?: { requestId?: string; ip?: string | null; userAgent?: string | null }
  ) {
    const scope = resolveAttendanceScope(ctx);
    const db = this.repo.getDb();

    const session = this.repo.findSessionById(scope.schoolId, sessionId);
    if (!session) {
      throw new ApiError(404, 'ATTENDANCE_SESSION_NOT_FOUND', 'Attendance session not found.');
    }

    assertTeacherCanAccessClass(
      db,
      scope,
      session.classSectionId,
      session.campusId,
      session.subjectId
    );

    const settings = this.repo.getOrDefaultSettings(scope.schoolId, scope.organizationId);
    const lockExpired = this.isSessionWindowExpired(session, settings);

    if (lockExpired) {
      if (scope.roleTier === 'teacher') {
        throw new ApiError(
          403,
          'ATTENDANCE_SESSION_LOCKED',
          `This register is locked past the ${settings.lockEditsAfterHours}h edit window. Contact your Campus or School Administrator to override.`
        );
      }
      if (!input.overrideReason || input.overrideReason.trim().length < 5) {
        throw new ApiError(
          400,
          'OVERRIDE_REASON_REQUIRED',
          'An override reason (at least 5 characters) is required when editing a locked attendance register.'
        );
      }
    }

    // Validate all studentIds exist in school & deduplicate request payload safely
    const dedupedRows = new Map<string, (typeof input.records)[number]>();
    for (const row of input.records) {
      const student = db.tables.students.find(
        (s) => s.id === row.studentId && s.schoolId === scope.schoolId && s.deletedAt === null
      );
      if (!student) {
        throw new ApiError(
          404,
          'STUDENT_NOT_FOUND',
          `Student "${row.studentId}" does not exist in this school.`
        );
      }
      dedupedRows.set(row.studentId, row);
    }

    const nowIso = new Date().toISOString();
    const isInitialSubmit = !session.submittedAt;

    const { savedSession, savedRecords, diffs } = db.transaction(() => {
      const existingList = this.repo.listRecordsForSession(scope.schoolId, session.id);
      const existingByStudent = new Map(existingList.map((r) => [r.studentId, r]));
      const nextRecords: AttendanceRecordItem[] = [];
      const changedRecords: Array<{
        studentId: string;
        fromStatus: string | null;
        toStatus: string;
      }> = [];

      for (const row of dedupedRows.values()) {
        const existing = existingByStudent.get(row.studentId);
        const approvedLeave =
          row.leaveRequestId || row.status === 'excused'
            ? this.repo.findApprovedLeaveForStudentOnDate(
                scope.schoolId,
                row.studentId,
                session.sessionDate
              )
            : null;
        const resolvedLeaveRequestId = row.leaveRequestId ?? existing?.leaveRequestId ?? approvedLeave?.id ?? null;

        if (!existing || existing.status !== row.status) {
          changedRecords.push({
            studentId: row.studentId,
            fromStatus: existing?.status ?? null,
            toStatus: row.status,
          });
        }

        const upserted = this.repo.upsertRecord({
          id: existing?.id ?? generateUuid(),
          organizationId: scope.organizationId,
          schoolId: scope.schoolId,
          sessionId: session.id,
          studentId: row.studentId,
          status: row.status,
          arrivalTime: row.arrivalTime ?? (row.status === 'late' ? existing?.arrivalTime ?? null : null),
          leaveRequestId: resolvedLeaveRequestId,
          remarks: row.remarks ?? existing?.remarks ?? null,
          markedByUserId: scope.userId,
          parentNotifiedAt: existing?.parentNotifiedAt ?? null,
          createdAt: existing?.createdAt ?? nowIso,
          updatedAt: nowIso,
        });
        nextRecords.push(upserted);

        // Sync primary morning/daily_once status into legacy studentAttendance for Parent summary parity
        if (session.sessionType === 'morning' && session.periodNumber === 0) {
          const legacyStatus =
            row.status === 'present' ||
            row.status === 'absent' ||
            row.status === 'late' ||
            row.status === 'excused'
              ? row.status
              : 'excused';
          db.upsertStudentAttendance({
            id: generateUuid(),
            organizationId: scope.organizationId,
            schoolId: scope.schoolId,
            campusId: session.campusId,
            studentId: row.studentId,
            classSectionId: session.classSectionId,
            attendanceDate: session.sessionDate,
            status: legacyStatus,
            remarks: upserted.remarks,
            recordedBy: scope.userId,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
        }
      }

      const nextStatus = input.lockAfterSubmit
        ? ('locked' as const)
        : lockExpired && session.status === 'locked'
          ? ('locked' as const)
          : ('submitted' as const);

      const updatedSession = this.repo.updateSession(session.id, scope.schoolId, {
        status: nextStatus,
        submittedAt: session.submittedAt ?? nowIso,
        takenByTeacherId: session.takenByTeacherId ?? scope.userId,
      })!;

      const action = lockExpired
        ? 'ADMIN_OVERRIDE'
        : isInitialSubmit
          ? 'REGISTER_SUBMITTED'
          : 'REGISTER_EDITED';

      if (changedRecords.length > 0 || isInitialSubmit || lockExpired) {
        this.repo.insertAuditLog({
          id: generateUuid(),
          organizationId: scope.organizationId,
          schoolId: scope.schoolId,
          sessionId: session.id,
          studentId: null,
          actorUserId: scope.userId,
          actorRole: scope.roleKey,
          action,
          changesJson: {
            totalSubmitted: nextRecords.length,
            changedCount: changedRecords.length,
            changes: changedRecords,
          },
          reason: input.overrideReason?.trim() ?? null,
          createdAt: nowIso,
        });
      }

      return {
        savedSession: updatedSession,
        savedRecords: nextRecords,
        diffs: changedRecords,
      };
    });

    const alertSummary = this.worker.dispatchSessionSubmittedAlerts({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      session: savedSession,
    });

    this.audit.record({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: savedSession.campusId,
      actorUserId: scope.userId,
      action: lockExpired ? 'ATTENDANCE_REGISTER_OVERRIDE' : 'ATTENDANCE_REGISTER_SUBMITTED',
      entityType: 'attendance_session',
      entityId: savedSession.id,
      requestId: meta?.requestId ?? 'api',
      ip: meta?.ip ?? null,
      userAgent: meta?.userAgent ?? null,
      metadata: {
        sessionDate: savedSession.sessionDate,
        sessionType: savedSession.sessionType,
        changedCount: diffs.length,
        dispatchedAlerts: alertSummary.dispatchedCount,
      },
    });

    // Reload records after notification timestamps updated
    const refreshedRecords = this.repo.listRecordsForSession(scope.schoolId, savedSession.id);
    return {
      session: savedSession,
      records: refreshedRecords.filter((r) => dedupedRows.has(r.studentId)),
      alertSummary,
    };
  }

  public recordGateLateArrival(
    ctx: AuthzContext,
    input: GateLateArrivalInput,
    meta?: { requestId?: string; ip?: string | null; userAgent?: string | null }
  ) {
    const scope = resolveAttendanceScope(ctx);
    const db = this.repo.getDb();
    const student = db.tables.students.find(
      (s) => s.id === input.studentId && s.schoolId === scope.schoolId && s.deletedAt === null
    );
    if (!student) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found in this school.');
    }

    assertCanPerformGateOperation(scope, student.campusId);

    const sessionDate = input.sessionDate ?? getNairobiClock().ymd;
    const classSectionId = this.repo.resolveActiveStudentClassSectionId(scope.schoolId, student.id);
    if (!classSectionId) {
      throw new ApiError(
        400,
        'STUDENT_CLASS_UNASSIGNED',
        'Student is not currently placed in an active class section.'
      );
    }

    const term = this.resolveActiveTerm(scope.schoolId);
    const nowIso = new Date().toISOString();

    const { session, record, previousStatus } = db.transaction(() => {
      let morningSession = this.repo.findSessionBySlot({
        schoolId: scope.schoolId,
        classSectionId,
        sessionDate,
        sessionType: 'morning',
        periodNumber: 0,
      });
      if (!morningSession) {
        morningSession = this.repo.upsertSession({
          id: generateUuid(),
          organizationId: scope.organizationId,
          schoolId: scope.schoolId,
          campusId: student.campusId,
          academicTermId: term.id,
          classSectionId,
          subjectId: null,
          sessionDate,
          sessionType: 'morning',
          periodNumber: 0,
          takenByTeacherId: scope.userId,
          status: 'submitted',
          submittedAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }

      const existing = this.repo.findRecordBySessionStudent(
        scope.schoolId,
        morningSession.id,
        student.id
      );
      const prevStatus = existing?.status ?? 'absent';
      const remarks =
        input.remarks?.trim() ||
        `Checked in late at gate (${input.arrivalTime} EAT)`;

      const savedRecord = this.repo.upsertRecord({
        id: existing?.id ?? generateUuid(),
        organizationId: scope.organizationId,
        schoolId: scope.schoolId,
        sessionId: morningSession.id,
        studentId: student.id,
        status: 'late',
        arrivalTime: input.arrivalTime,
        leaveRequestId: existing?.leaveRequestId ?? null,
        remarks,
        markedByUserId: scope.userId,
        parentNotifiedAt: existing?.parentNotifiedAt ?? nowIso,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      });

      db.upsertStudentAttendance({
        id: generateUuid(),
        organizationId: scope.organizationId,
        schoolId: scope.schoolId,
        campusId: student.campusId,
        studentId: student.id,
        classSectionId,
        attendanceDate: sessionDate,
        status: 'late',
        remarks,
        recordedBy: scope.userId,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      this.repo.insertAuditLog({
        id: generateUuid(),
        organizationId: scope.organizationId,
        schoolId: scope.schoolId,
        sessionId: morningSession.id,
        studentId: student.id,
        actorUserId: scope.userId,
        actorRole: scope.roleKey,
        action: 'GATE_LATE_ARRIVAL',
        changesJson: {
          fromStatus: prevStatus,
          toStatus: 'late',
          arrivalTime: input.arrivalTime,
        },
        reason: remarks,
        createdAt: nowIso,
      });

      return { session: morningSession, record: savedRecord, previousStatus: prevStatus };
    });

    const safeArrivalAlertsSent = this.worker.dispatchGateSafeArrivalAlert({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      studentId: student.id,
      sessionDate,
      arrivalTime: input.arrivalTime,
    });

    this.audit.record({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: student.campusId,
      actorUserId: scope.userId,
      action: 'ATTENDANCE_GATE_LATE_ARRIVAL',
      entityType: 'attendance_record',
      entityId: record.id,
      requestId: meta?.requestId ?? 'api',
      ip: meta?.ip ?? null,
      userAgent: meta?.userAgent ?? null,
      metadata: {
        studentId: student.id,
        previousStatus,
        arrivalTime: input.arrivalTime,
      },
    });

    return {
      session,
      record,
      previousStatus,
      safeArrivalAlertsSent,
    };
  }

  public recordGateCheckout(
    ctx: AuthzContext,
    input: GateCheckoutInput,
    meta?: { requestId?: string; ip?: string | null; userAgent?: string | null }
  ) {
    const scope = resolveAttendanceScope(ctx);
    const db = this.repo.getDb();
    const student = db.tables.students.find(
      (s) => s.id === input.studentId && s.schoolId === scope.schoolId && s.deletedAt === null
    );
    if (!student) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found in this school.');
    }

    assertCanPerformGateOperation(scope, student.campusId);

    const sessionDate = input.sessionDate ?? getNairobiClock().ymd;
    const classSectionId = this.repo.resolveActiveStudentClassSectionId(scope.schoolId, student.id);
    if (!classSectionId) {
      throw new ApiError(
        400,
        'STUDENT_CLASS_UNASSIGNED',
        'Student is not currently placed in an active class section.'
      );
    }

    const term = this.resolveActiveTerm(scope.schoolId);
    const nowIso = new Date().toISOString();

    const { session, record, previousStatus } = db.transaction(() => {
      let morningSession = this.repo.findSessionBySlot({
        schoolId: scope.schoolId,
        classSectionId,
        sessionDate,
        sessionType: 'morning',
        periodNumber: 0,
      });
      if (!morningSession) {
        morningSession = this.repo.upsertSession({
          id: generateUuid(),
          organizationId: scope.organizationId,
          schoolId: scope.schoolId,
          campusId: student.campusId,
          academicTermId: term.id,
          classSectionId,
          subjectId: null,
          sessionDate,
          sessionType: 'morning',
          periodNumber: 0,
          takenByTeacherId: scope.userId,
          status: 'submitted',
          submittedAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }

      const existing = this.repo.findRecordBySessionStudent(
        scope.schoolId,
        morningSession.id,
        student.id
      );
      const prevStatus = existing?.status ?? null;

      const savedRecord = this.repo.upsertRecord({
        id: existing?.id ?? generateUuid(),
        organizationId: scope.organizationId,
        schoolId: scope.schoolId,
        sessionId: morningSession.id,
        studentId: student.id,
        status: input.status,
        arrivalTime: existing?.arrivalTime ?? null,
        leaveRequestId: existing?.leaveRequestId ?? null,
        remarks: input.remarks.trim(),
        markedByUserId: scope.userId,
        parentNotifiedAt: existing?.parentNotifiedAt ?? nowIso,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      });

      this.repo.insertAuditLog({
        id: generateUuid(),
        organizationId: scope.organizationId,
        schoolId: scope.schoolId,
        sessionId: morningSession.id,
        studentId: student.id,
        actorUserId: scope.userId,
        actorRole: scope.roleKey,
        action: input.status === 'sick_bay' ? 'GATE_SICK_BAY' : 'GATE_SENT_HOME',
        changesJson: {
          fromStatus: prevStatus,
          toStatus: input.status,
        },
        reason: input.remarks.trim(),
        createdAt: nowIso,
      });

      return { session: morningSession, record: savedRecord, previousStatus: prevStatus };
    });

    const alertsSent = this.worker.dispatchGateCheckoutAlert({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      studentId: student.id,
      sessionDate,
      status: input.status,
      remarks: input.remarks.trim(),
    });

    this.audit.record({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: student.campusId,
      actorUserId: scope.userId,
      action: 'ATTENDANCE_GATE_CHECKOUT',
      entityType: 'attendance_record',
      entityId: record.id,
      requestId: meta?.requestId ?? 'api',
      ip: meta?.ip ?? null,
      userAgent: meta?.userAgent ?? null,
      metadata: {
        studentId: student.id,
        status: input.status,
        previousStatus,
      },
    });

    return { session, record, previousStatus, alertsSent };
  }

  public getStudentOwnAttendance(ctx: AuthzContext, month?: string) {
    const scope = resolveAttendanceScope(ctx);
    assertCanReadOwnAttendance(scope);
    const db = this.repo.getDb();

    const user = db.tables.users.find((u) => u.id === scope.userId && u.deletedAt === null);
    const student = db.tables.students.find(
      (s) =>
        s.schoolId === scope.schoolId &&
        s.deletedAt === null &&
        s.userId === scope.userId
    );
    if (!student) {
      throw new ApiError(
        404,
        'STUDENT_PROFILE_NOT_FOUND',
        'No active enrolled student profile is linked to this user account.'
      );
    }

    const targetMonth = month || getNairobiClock(new Date()).ymd.slice(0, 7);
    return this.buildStudentAttendanceCalendar(scope.schoolId, student.id, student.campusId, targetMonth);
  }

  public buildStudentAttendanceCalendar(
    schoolId: string,
    studentId: string,
    campusId: string,
    targetMonth: string
  ): {
    month: string;
    records: Array<{
      id: string;
      attendanceDate: string;
      status: SessionAttendanceStatus;
      sessionType: string;
      arrivalTime: string | null;
      leaveRequestId: string | null;
      remarks: string | null;
    }>;
    summary: AttendanceSummaryCounts;
    termSummary: AttendanceSummaryCounts;
    calendarExceptions: SchoolCalendarExceptionRecord[];
  } {
    const db = this.repo.getDb();
    const exceptions = this.repo.listCalendarExceptions(schoolId, {
      campusId,
      month: targetMonth,
    });

    // Combine attendanceSessions/attendanceRecords with fallback studentAttendance (session records take precedence per date)
    const sessionById = new Map(
      db.tables.attendanceSessions
        .filter((s) => s.schoolId === schoolId && s.status !== 'draft')
        .map((s) => [s.id, s])
    );

    const recordMapAllDates = new Map<
      string,
      {
        id: string;
        attendanceDate: string;
        status: SessionAttendanceStatus;
        sessionType: string;
        arrivalTime: string | null;
        leaveRequestId: string | null;
        remarks: string | null;
      }
    >();

    // First populate legacy studentAttendance rows
    for (const legacy of db.tables.studentAttendance) {
      if (legacy.schoolId !== schoolId || legacy.studentId !== studentId) continue;
      if (isWeekendYmd(legacy.attendanceDate)) continue;
      if (
        this.repo.findNonInstructionalExceptionForDate(schoolId, campusId, legacy.attendanceDate)
      ) {
        continue;
      }
      recordMapAllDates.set(legacy.attendanceDate, {
        id: legacy.id,
        attendanceDate: legacy.attendanceDate,
        status: legacy.status,
        sessionType: 'morning',
        arrivalTime: null,
        leaveRequestId: null,
        remarks: legacy.remarks,
      });
    }

    // Override/enrich with session-based attendance_records (prioritize morning)
    const studentSessionRecords = db.tables.attendanceRecords
      .filter((r) => r.schoolId === schoolId && r.studentId === studentId)
      .map((r) => ({ record: r, session: sessionById.get(r.sessionId) }))
      .filter(
        (pair): pair is { record: AttendanceRecordItem; session: AttendanceSessionRecord } =>
          Boolean(pair.session)
      )
      .sort((a, b) => {
        if (a.session.sessionDate !== b.session.sessionDate) {
          return a.session.sessionDate.localeCompare(b.session.sessionDate);
        }
        return a.session.sessionType === 'morning' ? -1 : 1;
      });

    for (const { record, session } of studentSessionRecords) {
      if (isWeekendYmd(session.sessionDate)) continue;
      if (this.repo.findNonInstructionalExceptionForDate(schoolId, campusId, session.sessionDate)) {
        continue;
      }
      const existing = recordMapAllDates.get(session.sessionDate);
      if (!existing || session.sessionType === 'morning') {
        recordMapAllDates.set(session.sessionDate, {
          id: record.id,
          attendanceDate: session.sessionDate,
          status: record.status,
          sessionType: session.sessionType,
          arrivalTime: record.arrivalTime,
          leaveRequestId: record.leaveRequestId,
          remarks: record.remarks,
        });
      }
    }

    const allRecords = Array.from(recordMapAllDates.values()).sort((a, b) =>
      a.attendanceDate.localeCompare(b.attendanceDate)
    );
    const monthRecords = allRecords.filter((r) => r.attendanceDate.startsWith(targetMonth));

    const summarize = (list: typeof allRecords): AttendanceSummaryCounts => {
      const present = list.filter((r) => r.status === 'present').length;
      const late = list.filter((r) => r.status === 'late').length;
      const absent = list.filter((r) => r.status === 'absent').length;
      const excused = list.filter((r) => r.status === 'excused').length;
      const sickBay = list.filter((r) => r.status === 'sick_bay').length;
      const sentHome = list.filter((r) => r.status === 'sent_home').length;
      const daysOpen = list.length;
      const attendanceRate =
        daysOpen > 0 ? Math.round(((present + late) / daysOpen) * 100) : 100;
      return {
        present,
        late,
        absent,
        excused,
        sickBay,
        sentHome,
        daysOpen,
        total: daysOpen,
        attendanceRate,
      };
    };

    const currentTerm = db.tables.terms.find(
      (t) => t.schoolId === schoolId && t.isCurrent && t.deletedAt === null
    );
    const termRecords = currentTerm
      ? allRecords.filter(
          (r) =>
            r.attendanceDate >= currentTerm.startDate &&
            r.attendanceDate <= currentTerm.endDate
        )
      : allRecords;

    return {
      month: targetMonth,
      records: monthRecords,
      summary: summarize(monthRecords),
      termSummary: summarize(termRecords),
      calendarExceptions: exceptions,
    };
  }

  public getDailyMonitor(ctx: AuthzContext, query: DailyMonitorQueryInput) {
    const scope = resolveAttendanceScope(ctx);
    assertCanViewMonitorOrAnalytics(scope);

    if (query.campusId && scope.roleTier === 'campus_admin') {
      assertCanAccessCampusForAttendance(scope, query.campusId);
    }

    const db = this.repo.getDb();
    const clock = getNairobiClock(new Date());
    const targetDate = query.date ?? clock.ymd;
    const settings = this.repo.getOrDefaultSettings(scope.schoolId, scope.organizationId);

    const [cutoffH, cutoffM] = settings.morningCutoffTime.split(':');
    const cutoffMinutes = Number(cutoffH ?? '8') * 60 + Number(cutoffM ?? '30');
    const currentMinutes = clock.hour * 60 + clock.minute;
    const pastCutoffWindow =
      targetDate < clock.ymd ||
      (targetDate === clock.ymd && currentMinutes >= cutoffMinutes);

    const currentYear = db.tables.academicYears.find(
      (y) => y.schoolId === scope.schoolId && y.isCurrent && y.deletedAt === null
    );
    const classes = db.tables.classes
      .filter((c) => {
        if (c.schoolId !== scope.schoolId || c.deletedAt !== null || c.status !== 'ACTIVE') {
          return false;
        }
        if (query.campusId && c.campusId !== query.campusId) return false;
        if (scope.allowedCampusIds !== null && !scope.allowedCampusIds.includes(c.campusId)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const weekend = isWeekendYmd(targetDate);
    const schoolWideHoliday = this.repo.findNonInstructionalExceptionForDate(
      scope.schoolId,
      null,
      targetDate
    );

    const rows: AttendanceDailyMonitorRow[] = [];
    for (const cls of classes) {
      const campus = db.tables.campuses.find((c) => c.id === cls.campusId);
      const gradeLevel = db.tables.gradeLevels.find((g) => g.id === cls.gradeLevelId);
      const rosterIds = this.repo.resolveActiveClassRosterStudentIds(scope.schoolId, cls.id);

      const classTeacherAssign = db.tables.teacherAssignments.find(
        (ta) =>
          ta.schoolId === scope.schoolId &&
          ta.classId === cls.id &&
          ta.deletedAt === null &&
          ta.roleType === 'CLASS_TEACHER'
      );
      const teacherStaff = classTeacherAssign
        ? db.tables.staffProfiles.find(
            (st) => st.id === classTeacherAssign.staffId && st.deletedAt === null
          )
        : null;

      const session = this.repo.findSessionBySlot({
        schoolId: scope.schoolId,
        classSectionId: cls.id,
        sessionDate: targetDate,
        sessionType: query.sessionType,
        periodNumber: query.sessionType === 'lesson' ? 1 : 0,
      });

      const records = session ? this.repo.listRecordsForSession(scope.schoolId, session.id) : [];
      const submissionStatus = session ? session.status : 'not_started';
      const campusHoliday = this.repo.findNonInstructionalExceptionForDate(
        scope.schoolId,
        cls.campusId,
        targetDate
      );
      const isHoliday = weekend || Boolean(campusHoliday);

      rows.push({
        classSectionId: cls.id,
        className: cls.name,
        gradeLevelName: gradeLevel?.name ?? 'Grade',
        streamName: cls.streamName ?? null,
        campusId: cls.campusId,
        campusName: campus?.name ?? 'Campus',
        teacherId: teacherStaff?.userId ?? null,
        teacherName: teacherStaff?.fullName ?? null,
        sessionId: session?.id ?? null,
        submissionStatus,
        submittedAt: session?.submittedAt ?? null,
        totalStudents: Math.max(rosterIds.length, records.length),
        presentCount: records.filter((r) => r.status === 'present').length,
        absentCount: records.filter((r) => r.status === 'absent').length,
        lateCount: records.filter((r) => r.status === 'late').length,
        excusedCount: records.filter((r) => r.status === 'excused').length,
        sickBayCount: records.filter((r) => r.status === 'sick_bay').length,
        sentHomeCount: records.filter((r) => r.status === 'sent_home').length,
        pastCutoffMissing:
          !isHoliday &&
          query.sessionType === 'morning' &&
          pastCutoffWindow &&
          (submissionStatus === 'not_started' || submissionStatus === 'draft'),
      });
    }

    const totalClasses = rows.length;
    const submittedClasses = rows.filter(
      (r) => r.submissionStatus === 'submitted' || r.submissionStatus === 'locked'
    ).length;
    const draftClasses = rows.filter((r) => r.submissionStatus === 'draft').length;
    const notStartedClasses = rows.filter((r) => r.submissionStatus === 'not_started').length;
    const completionPct =
      totalClasses > 0 ? Math.round((submittedClasses / totalClasses) * 100) : 100;

    return {
      date: targetDate,
      sessionType: query.sessionType,
      cutoffTime: settings.morningCutoffTime,
      isNonInstructionalDay: weekend || Boolean(schoolWideHoliday),
      nonInstructionalReason: weekend ? 'Weekend' : schoolWideHoliday?.title ?? null,
      summary: {
        totalClasses,
        submittedClasses,
        draftClasses,
        notStartedClasses,
        completionPct,
        totalStudents: rows.reduce((s, r) => s + r.totalStudents, 0),
        presentCount: rows.reduce((s, r) => s + r.presentCount, 0),
        absentCount: rows.reduce((s, r) => s + r.absentCount, 0),
        lateCount: rows.reduce((s, r) => s + r.lateCount, 0),
        excusedCount: rows.reduce((s, r) => s + r.excusedCount, 0),
      },
      rows,
    };
  }

  public runManualCutoffEscalation(
    ctx: AuthzContext,
    input: { date?: string; forceIgnoreTime?: boolean }
  ) {
    const scope = resolveAttendanceScope(ctx);
    assertCanViewMonitorOrAnalytics(scope);
    return this.worker.dispatchMorningCutoffEscalationForSchool({
      schoolId: scope.schoolId,
      date: input.date,
      forceIgnoreTime: input.forceIgnoreTime ?? true,
    });
  }

  public listAuditLogs(ctx: AuthzContext, query: ListAttendanceAuditLogsQueryInput) {
    const scope = resolveAttendanceScope(ctx);
    assertCanViewMonitorOrAnalytics(scope);
    const logs = this.repo.listAuditLogs(scope.schoolId, query);
    if (scope.allowedCampusIds === null) return { auditLogs: logs };

    const scopedSessionIds = new Set(
      this.repo
        .listSessions(scope.schoolId)
        .filter((s) => scope.allowedCampusIds!.includes(s.campusId))
        .map((s) => s.id)
    );
    return {
      auditLogs: logs.filter((l) => scopedSessionIds.has(l.sessionId)),
    };
  }

  private buildTermAttendanceAggregate(
    scope: AttendanceScopeContext,
    filters: {
      campusId?: string;
      classSectionId?: string;
      academicTermId?: string;
      fromDate?: string;
      toDate?: string;
    }
  ) {
    if (filters.campusId && scope.roleTier === 'campus_admin') {
      assertCanAccessCampusForAttendance(scope, filters.campusId);
    }

    const db = this.repo.getDb();
    const term = this.resolveActiveTerm(scope.schoolId, filters.academicTermId);
    const fromDate = filters.fromDate ?? term.startDate;
    const toDate = filters.toDate ?? term.endDate;

    // Collect open submitted/locked sessions excluding non-instructional calendar exceptions and weekends
    const validSessions = this.repo
      .listSessions(scope.schoolId, {
        campusId: filters.campusId,
        classSectionId: filters.classSectionId,
        academicTermId: term.id,
        fromDate,
        toDate,
      })
      .filter((s) => {
        if (s.status === 'draft') return false;
        if (scope.allowedCampusIds !== null && !scope.allowedCampusIds.includes(s.campusId)) {
          return false;
        }
        if (isWeekendYmd(s.sessionDate)) return false;
        if (this.repo.findNonInstructionalExceptionForDate(scope.schoolId, s.campusId, s.sessionDate)) {
          return false;
        }
        return true;
      });

    // For daily roll-call math per class+date, prefer morning period 0 session if multiple session types exist
    const bestSessionByClassDate = new Map<string, AttendanceSessionRecord>();
    for (const s of validSessions) {
      const key = `${s.classSectionId}::${s.sessionDate}`;
      const existing = bestSessionByClassDate.get(key);
      if (!existing || (existing.sessionType !== 'morning' && s.sessionType === 'morning')) {
        bestSessionByClassDate.set(key, s);
      }
    }

    const effectiveSessions = Array.from(bestSessionByClassDate.values()).sort((a, b) =>
      a.sessionDate.localeCompare(b.sessionDate)
    );
    const effectiveSessionById = new Map(effectiveSessions.map((s) => [s.id, s]));

    // Group student statuses per student ordered by date
    const studentMap = new Map<
      string,
      {
        studentId: string;
        admissionNumber: string;
        fullName: string;
        campusId: string;
        campusName: string;
        classSectionId: string | null;
        className: string;
        timeline: Array<{ date: string; status: SessionAttendanceStatus }>;
      }
    >();

    const activeStudents = db.tables.students.filter((st) => {
      if (st.schoolId !== scope.schoolId || st.deletedAt !== null || st.status !== 'ACTIVE') {
        return false;
      }
      if (filters.campusId && st.campusId !== filters.campusId) return false;
      if (scope.allowedCampusIds !== null && !scope.allowedCampusIds.includes(st.campusId)) {
        return false;
      }
      return true;
    });

    for (const st of activeStudents) {
      const classSectionId = this.repo.resolveActiveStudentClassSectionId(scope.schoolId, st.id);
      if (filters.classSectionId && classSectionId !== filters.classSectionId) continue;
      const cls = classSectionId
        ? db.tables.classes.find((c) => c.id === classSectionId)
        : null;
      const campus = db.tables.campuses.find((c) => c.id === st.campusId);

      studentMap.set(st.id, {
        studentId: st.id,
        admissionNumber: st.admissionNumber,
        fullName: [st.firstName, st.middleName, st.lastName].filter(Boolean).join(' '),
        campusId: st.campusId,
        campusName: campus?.name ?? 'Campus',
        classSectionId,
        className: cls?.name ?? st.gradeLevel,
        timeline: [],
      });
    }

    for (const rec of db.tables.attendanceRecords) {
      if (rec.schoolId !== scope.schoolId) continue;
      const sess = effectiveSessionById.get(rec.sessionId);
      if (!sess) continue;
      const entry = studentMap.get(rec.studentId);
      if (!entry) continue;
      entry.timeline.push({ date: sess.sessionDate, status: rec.status });
    }

    const rows = Array.from(studentMap.values()).map((entry) => {
      entry.timeline.sort((a, b) => a.date.localeCompare(b.date));
      const daysOpen = entry.timeline.length;
      const present = entry.timeline.filter((t) => t.status === 'present').length;
      const absent = entry.timeline.filter((t) => t.status === 'absent').length;
      const late = entry.timeline.filter((t) => t.status === 'late').length;
      const excused = entry.timeline.filter((t) => t.status === 'excused').length;
      const sickBay = entry.timeline.filter((t) => t.status === 'sick_bay').length;
      const sentHome = entry.timeline.filter((t) => t.status === 'sent_home').length;
      const attendanceRate =
        daysOpen > 0 ? Math.round(((present + late) / daysOpen) * 100) : 100;

      let currentConsecutiveAbsent = 0;
      let maxConsecutiveAbsent = 0;
      for (const item of entry.timeline) {
        if (item.status === 'absent') {
          currentConsecutiveAbsent += 1;
          if (currentConsecutiveAbsent > maxConsecutiveAbsent) {
            maxConsecutiveAbsent = currentConsecutiveAbsent;
          }
        } else {
          currentConsecutiveAbsent = 0;
        }
      }

      return {
        studentId: entry.studentId,
        admissionNumber: entry.admissionNumber,
        fullName: entry.fullName,
        campusId: entry.campusId,
        campusName: entry.campusName,
        classSectionId: entry.classSectionId,
        className: entry.className,
        daysOpen,
        present,
        absent,
        late,
        excused,
        sickBay,
        sentHome,
        attendanceRate,
        currentConsecutiveAbsent,
        maxConsecutiveAbsent,
      };
    });

    return {
      term,
      fromDate,
      toDate,
      openSessionDaysCount: new Set(effectiveSessions.map((s) => s.sessionDate)).size,
      rows,
    };
  }

  private resolveGuardianContactsForStudent(schoolId: string, studentId: string) {
    const db = this.repo.getDb();
    const contacts: Array<{
      fullName: string;
      phone: string;
      relationship: string;
      isPrimary: boolean;
    }> = [];
    const seenPhones = new Set<string>();

    const sgLinks = db.tables.studentGuardians.filter(
      (sg) => sg.schoolId === schoolId && sg.studentId === studentId && sg.deletedAt === null
    );
    for (const sg of sgLinks) {
      const g = db.tables.guardians.find(
        (row) => row.id === sg.guardianId && row.schoolId === schoolId && row.deletedAt === null
      );
      if (!g || !g.phone || seenPhones.has(g.phone)) continue;
      seenPhones.add(g.phone);
      contacts.push({
        fullName: g.fullName,
        phone: g.phone,
        relationship: sg.relationship,
        isPrimary: sg.isPrimary,
      });
    }

    // Fallback: inspect parent_student_links -> synthetic email phone if guardian row missing
    if (contacts.length === 0) {
      const links = db.tables.parentStudentLinks.filter(
        (l) => l.schoolId === schoolId && l.studentId === studentId && l.status === 'active'
      );
      for (const link of links) {
        const user = db.tables.users.find((u) => u.id === link.parentUserId && u.deletedAt === null);
        if (!user) continue;
        const phoneFromEmail = user.email.endsWith('@parent.darasa360.local')
          ? user.email.split('@')[0]
          : user.email;
        contacts.push({
          fullName: user.fullName,
          phone: phoneFromEmail,
          relationship: link.relationship,
          isPrimary: link.isPrimaryContact,
        });
      }
    }

    contacts.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
    return contacts;
  }

  public getAnalyticsOverview(ctx: AuthzContext, query: AnalyticsOverviewQueryInput) {
    const scope = resolveAttendanceScope(ctx);
    assertCanViewMonitorOrAnalytics(scope);

    const settings = this.repo.getOrDefaultSettings(scope.schoolId, scope.organizationId);
    const agg = this.buildTermAttendanceAggregate(scope, query);

    const rowsWithRecords = agg.rows.filter((r) => r.daysOpen > 0);
    const totalOpenStudentDays = rowsWithRecords.reduce((acc, r) => acc + r.daysOpen, 0);
    const totalPresentOrLate = rowsWithRecords.reduce((acc, r) => acc + r.present + r.late, 0);
    const overallAttendanceRate =
      totalOpenStudentDays > 0
        ? Math.round((totalPresentOrLate / totalOpenStudentDays) * 100)
        : 100;

    const chronicFlaggedCount = rowsWithRecords.filter(
      (r) =>
        r.attendanceRate < settings.chronicAbsenceThresholdPct ||
        r.maxConsecutiveAbsent >= 3
    ).length;

    // Class breakdown
    const classBuckets = new Map<
      string,
      {
        classSectionId: string;
        className: string;
        campusName: string;
        studentCount: number;
        presentOrLate: number;
        daysOpen: number;
        absentCount: number;
      }
    >();

    for (const r of rowsWithRecords) {
      const key = r.classSectionId ?? r.className;
      const cur = classBuckets.get(key) ?? {
        classSectionId: key,
        className: r.className,
        campusName: r.campusName,
        studentCount: 0,
        presentOrLate: 0,
        daysOpen: 0,
        absentCount: 0,
      };
      cur.studentCount += 1;
      cur.presentOrLate += r.present + r.late;
      cur.daysOpen += r.daysOpen;
      cur.absentCount += r.absent;
      classBuckets.set(key, cur);
    }

    const classBreakdown = Array.from(classBuckets.values())
      .map((b) => ({
        ...b,
        attendanceRate: b.daysOpen > 0 ? Math.round((b.presentOrLate / b.daysOpen) * 100) : 100,
      }))
      .sort((a, b) => a.attendanceRate - b.attendanceRate);

    return {
      term: {
        id: agg.term.id,
        name: agg.term.name,
        startDate: agg.term.startDate,
        endDate: agg.term.endDate,
      },
      fromDate: agg.fromDate,
      toDate: agg.toDate,
      thresholdPct: settings.chronicAbsenceThresholdPct,
      openSessionDaysCount: agg.openSessionDaysCount,
      studentsTrackedCount: rowsWithRecords.length,
      overallAttendanceRate,
      chronicFlaggedCount,
      totals: {
        present: rowsWithRecords.reduce((a, r) => a + r.present, 0),
        absent: rowsWithRecords.reduce((a, r) => a + r.absent, 0),
        late: rowsWithRecords.reduce((a, r) => a + r.late, 0),
        excused: rowsWithRecords.reduce((a, r) => a + r.excused, 0),
        sickBay: rowsWithRecords.reduce((a, r) => a + r.sickBay, 0),
        sentHome: rowsWithRecords.reduce((a, r) => a + r.sentHome, 0),
      },
      classBreakdown,
    };
  }

  public getChronicAbsenteeismList(
    ctx: AuthzContext,
    query: ChronicAbsenteeismQueryInput
  ) {
    const scope = resolveAttendanceScope(ctx);
    assertCanViewMonitorOrAnalytics(scope);

    const settings = this.repo.getOrDefaultSettings(scope.schoolId, scope.organizationId);
    const thresholdPct = query.thresholdPct ?? settings.chronicAbsenceThresholdPct;
    const minConsecutive = query.minConsecutiveAbsences ?? 3;
    const agg = this.buildTermAttendanceAggregate(scope, query);

    const flagged = agg.rows
      .filter((r) => {
        if (r.daysOpen === 0) return false;
        const belowThreshold = r.attendanceRate < thresholdPct;
        const consecutiveFlag = r.maxConsecutiveAbsent >= minConsecutive;
        return belowThreshold || consecutiveFlag;
      })
      .map((r) => {
        const reasons: string[] = [];
        if (r.attendanceRate < thresholdPct) {
          reasons.push(`Attendance ${r.attendanceRate}% (< ${thresholdPct}%)`);
        }
        if (r.maxConsecutiveAbsent >= minConsecutive) {
          reasons.push(`${r.maxConsecutiveAbsent} consecutive unexcused absences`);
        }
        return {
          ...r,
          flagReasons: reasons,
          guardianContacts: this.resolveGuardianContactsForStudent(scope.schoolId, r.studentId),
        };
      })
      .sort((a, b) => a.attendanceRate - b.attendanceRate || b.absent - a.absent);

    return {
      term: {
        id: agg.term.id,
        name: agg.term.name,
      },
      thresholdPct,
      minConsecutiveAbsences: minConsecutive,
      count: flagged.length,
      students: flagged,
    };
  }

  public *generateTermRegisterCsvChunks(
    ctx: AuthzContext,
    query: ExportTermRegisterQueryInput
  ): Generator<string> {
    const scope = resolveAttendanceScope(ctx);
    assertCanViewMonitorOrAnalytics(scope);

    const agg = this.buildTermAttendanceAggregate(scope, query);
    yield '\uFEFF' +
      [
        'Admission Number',
        'Student Name',
        'Campus',
        'Class',
        'Days Open',
        'Present',
        'Absent',
        'Late',
        'Excused',
        'Sick Bay',
        'Sent Home',
        'Attendance %',
      ].join(',') +
      '\r\n';

    const rows = agg.rows.slice().sort((a, b) => a.fullName.localeCompare(b.fullName));
    for (const row of rows) {
      yield [
        csvEscape(row.admissionNumber),
        csvEscape(row.fullName),
        csvEscape(row.campusName),
        csvEscape(row.className),
        csvEscape(row.daysOpen),
        csvEscape(row.present),
        csvEscape(row.absent),
        csvEscape(row.late),
        csvEscape(row.excused),
        csvEscape(row.sickBay),
        csvEscape(row.sentHome),
        csvEscape(`${row.attendanceRate}%`),
      ].join(',') + '\r\n';
    }
  }
}
