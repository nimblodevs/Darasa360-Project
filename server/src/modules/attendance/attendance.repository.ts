import type { DarasaDatabase } from '../../core/db.ts';
import type {
  AttendanceAuditLogRecord,
  AttendanceRecordItem,
  AttendanceSessionRecord,
  AttendanceSessionType,
  AttendanceSettingsRecord,
  SchoolCalendarExceptionRecord,
} from './attendance.types.ts';

export class AttendanceRepository {
  constructor(private readonly db: DarasaDatabase) {}

  public getDb(): DarasaDatabase {
    return this.db;
  }

  public findSchoolById(schoolId: string) {
    return (
      this.db.tables.schools.find((s) => s.id === schoolId && s.deletedAt === null) ?? null
    );
  }

  public getOrDefaultSettings(
    schoolId: string,
    organizationId: string
  ): AttendanceSettingsRecord {
    const existing = this.db.tables.attendanceSettings.find((s) => s.schoolId === schoolId);
    if (existing) return existing;
    return {
      schoolId,
      organizationId,
      attendanceMode: 'morning_afternoon',
      morningCutoffTime: '08:30',
      autoNotifyParentOnAbsent: true,
      autoNotifyParentOnLate: true,
      lockEditsAfterHours: 24,
      chronicAbsenceThresholdPct: 80,
      updatedBy: null,
      updatedAt: new Date(0).toISOString(),
    };
  }

  public upsertSettings(row: AttendanceSettingsRecord): AttendanceSettingsRecord {
    return this.db.upsertAttendanceSettings(row);
  }

  public listCalendarExceptions(
    schoolId: string,
    filters?: {
      campusId?: string;
      month?: string;
      fromDate?: string;
      toDate?: string;
    }
  ): SchoolCalendarExceptionRecord[] {
    return this.db.tables.schoolCalendarExceptions
      .filter((e) => {
        if (e.schoolId !== schoolId) return false;
        if (filters?.campusId && e.campusId !== null && e.campusId !== filters.campusId) {
          return false;
        }
        if (filters?.month && !e.exceptionDate.startsWith(filters.month)) return false;
        if (filters?.fromDate && e.exceptionDate < filters.fromDate) return false;
        if (filters?.toDate && e.exceptionDate > filters.toDate) return false;
        return true;
      })
      .sort((a, b) => a.exceptionDate.localeCompare(b.exceptionDate));
  }

  public findNonInstructionalExceptionForDate(
    schoolId: string,
    campusId: string | null,
    date: string
  ): SchoolCalendarExceptionRecord | null {
    // Campus-specific overrides school-wide on the same date if present
    if (campusId) {
      const campusMatch = this.db.tables.schoolCalendarExceptions.find(
        (e) =>
          e.schoolId === schoolId &&
          e.campusId === campusId &&
          e.exceptionDate === date
      );
      if (campusMatch) {
        return campusMatch.isInstructionalDay ? null : campusMatch;
      }
    }
    const schoolWideMatch = this.db.tables.schoolCalendarExceptions.find(
      (e) =>
        e.schoolId === schoolId &&
        e.campusId === null &&
        e.exceptionDate === date
    );
    if (schoolWideMatch && !schoolWideMatch.isInstructionalDay) {
      return schoolWideMatch;
    }
    return null;
  }

  public insertCalendarException(
    row: SchoolCalendarExceptionRecord
  ): SchoolCalendarExceptionRecord {
    return this.db.insertCalendarException(row);
  }

  public findCalendarExceptionById(
    schoolId: string,
    id: string
  ): SchoolCalendarExceptionRecord | null {
    return (
      this.db.tables.schoolCalendarExceptions.find(
        (e) => e.id === id && e.schoolId === schoolId
      ) ?? null
    );
  }

  public deleteCalendarException(id: string, schoolId: string): boolean {
    return this.db.deleteCalendarException(id, schoolId);
  }

  public findSessionBySlot(input: {
    schoolId: string;
    classSectionId: string;
    sessionDate: string;
    sessionType: AttendanceSessionType;
    periodNumber: number;
  }): AttendanceSessionRecord | null {
    return (
      this.db.tables.attendanceSessions.find(
        (s) =>
          s.schoolId === input.schoolId &&
          s.classSectionId === input.classSectionId &&
          s.sessionDate === input.sessionDate &&
          s.sessionType === input.sessionType &&
          s.periodNumber === input.periodNumber
      ) ?? null
    );
  }

  public findSessionById(
    schoolId: string,
    sessionId: string
  ): AttendanceSessionRecord | null {
    return (
      this.db.tables.attendanceSessions.find(
        (s) => s.id === sessionId && s.schoolId === schoolId
      ) ?? null
    );
  }

  public listSessions(
    schoolId: string,
    filters?: {
      campusId?: string;
      classSectionId?: string;
      sessionDate?: string;
      sessionType?: AttendanceSessionType;
      academicTermId?: string;
      fromDate?: string;
      toDate?: string;
    }
  ): AttendanceSessionRecord[] {
    return this.db.tables.attendanceSessions
      .filter((s) => {
        if (s.schoolId !== schoolId) return false;
        if (filters?.campusId && s.campusId !== filters.campusId) return false;
        if (filters?.classSectionId && s.classSectionId !== filters.classSectionId) return false;
        if (filters?.sessionDate && s.sessionDate !== filters.sessionDate) return false;
        if (filters?.sessionType && s.sessionType !== filters.sessionType) return false;
        if (filters?.academicTermId && s.academicTermId !== filters.academicTermId) return false;
        if (filters?.fromDate && s.sessionDate < filters.fromDate) return false;
        if (filters?.toDate && s.sessionDate > filters.toDate) return false;
        return true;
      })
      .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
  }

  public upsertSession(row: AttendanceSessionRecord): AttendanceSessionRecord {
    return this.db.upsertAttendanceSession(row);
  }

  public updateSession(
    sessionId: string,
    schoolId: string,
    patch: Partial<AttendanceSessionRecord>
  ): AttendanceSessionRecord | null {
    return this.db.updateAttendanceSession(sessionId, schoolId, patch);
  }

  public listRecordsForSession(
    schoolId: string,
    sessionId: string
  ): AttendanceRecordItem[] {
    return this.db.tables.attendanceRecords.filter(
      (r) => r.schoolId === schoolId && r.sessionId === sessionId
    );
  }

  public findRecordBySessionStudent(
    schoolId: string,
    sessionId: string,
    studentId: string
  ): AttendanceRecordItem | null {
    return (
      this.db.tables.attendanceRecords.find(
        (r) =>
          r.schoolId === schoolId &&
          r.sessionId === sessionId &&
          r.studentId === studentId
      ) ?? null
    );
  }

  public upsertRecord(row: AttendanceRecordItem): AttendanceRecordItem {
    return this.db.upsertAttendanceRecord(row);
  }

  public insertAuditLog(row: AttendanceAuditLogRecord): AttendanceAuditLogRecord {
    return this.db.insertAttendanceAuditLog(row);
  }

  public listAuditLogs(
    schoolId: string,
    filters?: { sessionId?: string; studentId?: string }
  ): AttendanceAuditLogRecord[] {
    return this.db.tables.attendanceAuditLogs
      .filter((a) => {
        if (a.schoolId !== schoolId) return false;
        if (filters?.sessionId && a.sessionId !== filters.sessionId) return false;
        if (filters?.studentId && a.studentId !== filters.studentId) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public resolveActiveClassRosterStudentIds(
    schoolId: string,
    classSectionId: string,
    academicTermId?: string | null
  ): string[] {
    const db = this.db;
    const studentIds = new Set<string>();
    const cls = db.tables.classes.find(
      (c) => c.id === classSectionId && c.schoolId === schoolId && c.deletedAt === null
    );
    for (const p of db.tables.placements) {
      if (
        p.schoolId === schoolId &&
        p.classId === classSectionId &&
        p.status === 'ASSIGNED' &&
        p.endedAt === null
      ) {
        studentIds.add(p.studentId);
      }
    }

    for (const e of db.tables.studentEnrollments) {
      if (
        e.schoolId === schoolId &&
        e.classId === classSectionId &&
        e.status === 'ENROLLED'
      ) {
        studentIds.add(e.studentId);
      }
    }

    if (academicTermId) {
      for (const te of db.tables.termEnrollments) {
        const placement = db.tables.placements.find((p) => p.id === te.placementId);
        if (
          te.schoolId === schoolId &&
          te.termId === academicTermId &&
          placement &&
          placement.classId === classSectionId &&
          te.status === 'ENROLLED'
        ) {
          studentIds.add(te.studentId);
        }
      }
    }

    return Array.from(studentIds).filter((sid) =>
      db.tables.students.some(
        (s) => s.id === sid && s.schoolId === schoolId && s.deletedAt === null && s.status === 'ACTIVE'
      )
    );
  }

  public resolveActiveStudentClassSectionId(
    schoolId: string,
    studentId: string
  ): string | null {
    const db = this.db;
    const currentYear = db.tables.academicYears.find(
      (y) => y.schoolId === schoolId && y.isCurrent && y.deletedAt === null
    );
    const activePlacement = db.tables.placements.find(
      (p) =>
        p.schoolId === schoolId &&
        p.studentId === studentId &&
        p.status === 'ASSIGNED' &&
        p.endedAt === null &&
        (!currentYear || p.academicYearId === currentYear.id)
    );
    if (activePlacement) return activePlacement.classId;

    const enrollment = db.tables.studentEnrollments.find(
      (e) =>
        e.schoolId === schoolId &&
        e.studentId === studentId &&
        e.status === 'ENROLLED' &&
        (!currentYear || e.academicYearId === currentYear.id)
    );
    return enrollment?.classId ?? null;
  }

  public findApprovedLeaveForStudentOnDate(
    schoolId: string,
    studentId: string,
    ymd: string
  ) {
    return (
      this.db.tables.parentLeaveRequests.find(
        (lr) =>
          lr.schoolId === schoolId &&
          lr.studentId === studentId &&
          lr.status === 'approved' &&
          lr.startDate <= ymd &&
          lr.endDate >= ymd
      ) ?? null
    );
  }
}
