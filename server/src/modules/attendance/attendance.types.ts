export type AttendanceMode = 'daily_once' | 'morning_afternoon' | 'lesson_based';

export type AttendanceSessionType =
  | 'morning'
  | 'afternoon'
  | 'lesson'
  | 'evening_prep'
  | 'dormitory';

export type AttendanceSessionStatus = 'draft' | 'submitted' | 'locked';

export type SessionAttendanceStatus =
  | 'present'
  | 'absent'
  | 'late'
  | 'excused'
  | 'sick_bay'
  | 'sent_home';

export interface AttendanceSettingsRecord {
  schoolId: string;
  organizationId: string;
  attendanceMode: AttendanceMode;
  morningCutoffTime: string; // HH:MM EAT
  autoNotifyParentOnAbsent: boolean;
  autoNotifyParentOnLate: boolean;
  lockEditsAfterHours: number;
  chronicAbsenceThresholdPct: number;
  updatedBy: string | null;
  updatedAt: string;
}

export interface SchoolCalendarExceptionRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string | null;
  exceptionDate: string; // YYYY-MM-DD
  title: string;
  isInstructionalDay: boolean;
  createdBy: string | null;
  createdAt: string;
}

export interface AttendanceSessionRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  academicTermId: string;
  classSectionId: string;
  subjectId: string | null;
  sessionDate: string; // YYYY-MM-DD
  sessionType: AttendanceSessionType;
  periodNumber: number;
  takenByTeacherId: string | null;
  status: AttendanceSessionStatus;
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceRecordItem {
  id: string;
  organizationId: string;
  schoolId: string;
  sessionId: string;
  studentId: string;
  status: SessionAttendanceStatus;
  arrivalTime: string | null;
  leaveRequestId: string | null;
  remarks: string | null;
  markedByUserId: string | null;
  parentNotifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceAuditLogRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  sessionId: string;
  studentId: string | null;
  actorUserId: string;
  actorRole: string;
  action: string;
  changesJson: Record<string, unknown>;
  reason: string | null;
  createdAt: string;
}

export interface AttendanceRosterStudentRow {
  studentId: string;
  admissionNumber: string;
  fullName: string;
  firstName: string;
  lastName: string;
  stream: string | null;
  boardingPreference: 'DAY' | 'BOARDING';
  status: SessionAttendanceStatus;
  arrivalTime: string | null;
  leaveRequestId: string | null;
  leaveReason: string | null;
  remarks: string | null;
  parentNotifiedAt: string | null;
}

export interface AttendanceDailyMonitorRow {
  classSectionId: string;
  className: string;
  gradeLevelName: string;
  streamName: string | null;
  campusId: string;
  campusName: string;
  teacherId: string | null;
  teacherName: string | null;
  sessionId: string | null;
  submissionStatus: 'submitted' | 'draft' | 'locked' | 'not_started';
  submittedAt: string | null;
  totalStudents: number;
  presentCount: number;
  absentCount: number;
  lateCount: number;
  excusedCount: number;
  sickBayCount: number;
  sentHomeCount: number;
  pastCutoffMissing: boolean;
}

export interface AttendanceSummaryCounts {
  present: number;
  late: number;
  absent: number;
  excused: number;
  sickBay: number;
  sentHome: number;
  daysOpen: number;
  total: number;
  attendanceRate: number;
}

export interface AttendanceAlertDispatchResult {
  dispatchedCount: number;
  skippedAlreadyNotifiedCount: number;
  skippedExcusedCount: number;
  skippedDisabledCount: number;
}
