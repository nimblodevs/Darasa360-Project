import { generateUuid } from './crypto.ts';
import type { DarasaDatabase } from './db.ts';
import type { SessionAttendanceStatus } from '../modules/attendance/index.ts';

function toNairobiYmd(date: Date): string {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function seedAttendanceDataIfEmpty(db: DarasaDatabase): number {
  let inserted = 0;
  const now = new Date();
  const nowIso = now.toISOString();

  db.transaction(() => {
    for (const school of db.tables.schools) {
      if (school.deletedAt !== null) continue;

      const hasSettings = db.tables.attendanceSettings.some((s) => s.schoolId === school.id);
      if (!hasSettings) {
        db.upsertAttendanceSettings({
          schoolId: school.id,
          organizationId: school.organizationId,
          attendanceMode: 'morning_afternoon',
          morningCutoffTime: '08:30',
          autoNotifyParentOnAbsent: true,
          autoNotifyParentOnLate: true,
          lockEditsAfterHours: 24,
          chronicAbsenceThresholdPct: 80,
          updatedBy: null,
          updatedAt: nowIso,
        });
        inserted += 1;
      }

      const hasExceptions = db.tables.schoolCalendarExceptions.some(
        (e) => e.schoolId === school.id
      );
      if (!hasExceptions) {
        const year = new Date().getUTCFullYear();
        db.insertCalendarException({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: null,
          exceptionDate: `${year}-06-01`,
          title: 'Madaraka Day Public Holiday',
          isInstructionalDay: false,
          createdBy: null,
          createdAt: nowIso,
        });
        db.insertCalendarException({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: null,
          exceptionDate: `${year}-10-20`,
          title: 'Mashujaa Day Public Holiday',
          isInstructionalDay: false,
          createdBy: null,
          createdAt: nowIso,
        });
        inserted += 2;
      }

      const hasSessions = db.tables.attendanceSessions.some((s) => s.schoolId === school.id);
      if (hasSessions) continue;

      const currentTerm =
        db.tables.terms.find(
          (t) => t.schoolId === school.id && t.isCurrent && t.deletedAt === null
        ) ?? db.tables.terms.find((t) => t.schoolId === school.id && t.deletedAt === null);
      if (!currentTerm) continue;

      const activeClasses = db.tables.classes.filter(
        (c) => c.schoolId === school.id && c.deletedAt === null && c.status === 'ACTIVE'
      );
      if (activeClasses.length === 0) continue;

      // Seed previous 5 weekday instructional days (excluding today so morning monitor has "Pending" + "Submitted" realism)
      const pastWeekdays: string[] = [];
      for (let offset = 1; offset <= 12 && pastWeekdays.length < 5; offset++) {
        const d = new Date(now.getTime() - offset * 86_400_000);
        const dow = d.getUTCDay();
        if (dow === 0 || dow === 6) continue;
        pastWeekdays.push(toNairobiYmd(d));
      }

      for (const cls of activeClasses.slice(0, 4)) {
        const studentIds = new Set<string>();
        for (const p of db.tables.placements) {
          if (
            p.schoolId === school.id &&
            p.classId === cls.id &&
            p.status === 'ASSIGNED' &&
            p.endedAt === null
          ) {
            studentIds.add(p.studentId);
          }
        }
        for (const e of db.tables.studentEnrollments) {
          if (e.schoolId === school.id && e.classId === cls.id && e.status === 'ENROLLED') {
            studentIds.add(e.studentId);
          }
        }
        const roster = Array.from(studentIds);
        if (roster.length === 0) continue;

        const classTeacherAssign = db.tables.teacherAssignments.find(
          (ta) =>
            ta.schoolId === school.id &&
            ta.classId === cls.id &&
            ta.deletedAt === null &&
            ta.roleType === 'CLASS_TEACHER'
        );
        const teacherStaff = classTeacherAssign
          ? db.tables.staffProfiles.find((st) => st.id === classTeacherAssign.staffId)
          : null;

        for (const ymd of pastWeekdays) {
          const session = db.upsertAttendanceSession({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: cls.campusId,
            academicTermId: currentTerm.id,
            classSectionId: cls.id,
            subjectId: null,
            sessionDate: ymd,
            sessionType: 'morning',
            periodNumber: 0,
            takenByTeacherId: teacherStaff?.userId ?? null,
            status: 'submitted',
            submittedAt: `${ymd}T05:15:00.000Z`,
            createdAt: `${ymd}T05:00:00.000Z`,
            updatedAt: `${ymd}T05:15:00.000Z`,
          });
          inserted += 1;

          roster.forEach((studentId, index) => {
            // Make last student in first class have recurring absences for realistic chronic analytics preview
            let status: SessionAttendanceStatus = 'present';
            if (index === roster.length - 1 && roster.length >= 2 && pastWeekdays.indexOf(ymd) < 3) {
              status = 'absent';
            } else if ((index + pastWeekdays.indexOf(ymd)) % 9 === 0) {
              status = 'late';
            }
            db.upsertAttendanceRecord({
              id: generateUuid(),
              organizationId: school.organizationId,
              schoolId: school.id,
              sessionId: session.id,
              studentId,
              status,
              arrivalTime: status === 'late' ? '08:15' : null,
              leaveRequestId: null,
              remarks:
                status === 'late'
                  ? 'Arrived during morning assembly'
                  : status === 'absent'
                    ? 'Unexcused absence'
                    : null,
              markedByUserId: teacherStaff?.userId ?? null,
              parentNotifiedAt: status === 'absent' || status === 'late' ? `${ymd}T05:16:00.000Z` : null,
              createdAt: `${ymd}T05:15:00.000Z`,
              updatedAt: `${ymd}T05:15:00.000Z`,
            });
          });
        }
      }
    }
  });

  return inserted;
}
