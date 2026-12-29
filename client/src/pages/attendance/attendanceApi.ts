import { apiFetch, apiFetchBlob, downloadBlob } from '../../lib/api.ts';
import type {
  AttendanceAnalyticsOverviewPayload,
  AttendanceDailyMonitorPayload,
  AttendanceMode,
  AttendanceSessionRecord,
  AttendanceSessionType,
  AttendanceSettingsRecord,
  ChronicAbsenteeismPayload,
  ParentAttendancePayload,
  PrepareAttendanceSessionPayload,
  SchoolCalendarExceptionRecord,
  SessionAttendanceStatus,
} from '@shared/types.ts';

export async function fetchAttendanceSettings(): Promise<{ settings: AttendanceSettingsRecord }> {
  return apiFetch('/v1/attendance/settings');
}

export async function updateAttendanceSettings(payload: {
  attendanceMode?: AttendanceMode;
  morningCutoffTime?: string;
  autoNotifyParentOnAbsent?: boolean;
  autoNotifyParentOnLate?: boolean;
  lockEditsAfterHours?: number;
  chronicAbsenceThresholdPct?: number;
}): Promise<{ settings: AttendanceSettingsRecord }> {
  return apiFetch('/v1/attendance/settings', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function fetchCalendarExceptions(params?: {
  campusId?: string;
  month?: string;
}): Promise<{ exceptions: SchoolCalendarExceptionRecord[] }> {
  const qs = new URLSearchParams();
  if (params?.campusId) qs.set('campusId', params.campusId);
  if (params?.month) qs.set('month', params.month);
  const query = qs.toString() ? `?${qs.toString()}` : '';
  return apiFetch(`/v1/attendance/calendar-exceptions${query}`);
}

export async function createCalendarException(payload: {
  campusId?: string | null;
  exceptionDate: string;
  title: string;
  isInstructionalDay?: boolean;
}): Promise<{ exception: SchoolCalendarExceptionRecord }> {
  return apiFetch('/v1/attendance/calendar-exceptions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deleteCalendarException(id: string): Promise<{ deleted: boolean }> {
  return apiFetch(`/v1/attendance/calendar-exceptions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function prepareAttendanceSession(payload: {
  classSectionId: string;
  academicTermId?: string;
  subjectId?: string | null;
  sessionDate: string;
  sessionType: AttendanceSessionType;
  periodNumber?: number;
}): Promise<PrepareAttendanceSessionPayload> {
  return apiFetch('/v1/attendance/sessions/prepare', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function submitAttendanceSession(
  sessionId: string,
  payload: {
    records: Array<{
      studentId: string;
      status: SessionAttendanceStatus;
      arrivalTime?: string | null;
      leaveRequestId?: string | null;
      remarks?: string | null;
    }>;
    overrideReason?: string | null;
    lockAfterSubmit?: boolean;
  }
): Promise<{
  session: AttendanceSessionRecord;
  records: unknown[];
  alertSummary: {
    dispatchedCount: number;
    skippedAlreadyNotifiedCount: number;
    skippedExcusedCount: number;
    skippedDisabledCount: number;
  };
}> {
  return apiFetch(`/v1/attendance/sessions/${encodeURIComponent(sessionId)}/submit`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchDailyMonitor(params?: {
  date?: string;
  sessionType?: AttendanceSessionType;
  campusId?: string;
}): Promise<AttendanceDailyMonitorPayload> {
  const qs = new URLSearchParams();
  if (params?.date) qs.set('date', params.date);
  if (params?.sessionType) qs.set('sessionType', params.sessionType);
  if (params?.campusId) qs.set('campusId', params.campusId);
  const query = qs.toString() ? `?${qs.toString()}` : '';
  return apiFetch(`/v1/attendance/monitor/daily${query}`);
}

export async function runCutoffEscalation(payload?: {
  date?: string;
  forceIgnoreTime?: boolean;
}): Promise<{
  skippedReason: string | null;
  date: string;
  missingClassCount: number;
  notificationsSent: number;
  missingClassIds: string[];
}> {
  return apiFetch('/v1/attendance/monitor/escalate-cutoff', {
    method: 'POST',
    body: JSON.stringify(payload ?? { forceIgnoreTime: true }),
  });
}

export async function recordGateLateArrival(payload: {
  studentId: string;
  sessionDate?: string;
  arrivalTime: string;
  remarks?: string | null;
}): Promise<{
  previousStatus: string;
  safeArrivalAlertsSent: number;
}> {
  return apiFetch('/v1/attendance/gate/late-arrival', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function recordGateCheckout(payload: {
  studentId: string;
  sessionDate?: string;
  status: 'sick_bay' | 'sent_home';
  remarks: string;
}): Promise<{
  previousStatus: string | null;
  alertsSent: number;
}> {
  return apiFetch('/v1/attendance/gate/checkout', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchAttendanceAnalyticsOverview(params?: {
  campusId?: string;
  classSectionId?: string;
  academicTermId?: string;
}): Promise<AttendanceAnalyticsOverviewPayload> {
  const qs = new URLSearchParams();
  if (params?.campusId) qs.set('campusId', params.campusId);
  if (params?.classSectionId) qs.set('classSectionId', params.classSectionId);
  if (params?.academicTermId) qs.set('academicTermId', params.academicTermId);
  const query = qs.toString() ? `?${qs.toString()}` : '';
  return apiFetch(`/v1/attendance/analytics/overview${query}`);
}

export async function fetchChronicAbsenteeism(params?: {
  campusId?: string;
  classSectionId?: string;
  thresholdPct?: number;
  minConsecutiveAbsences?: number;
}): Promise<ChronicAbsenteeismPayload> {
  const qs = new URLSearchParams();
  if (params?.campusId) qs.set('campusId', params.campusId);
  if (params?.classSectionId) qs.set('classSectionId', params.classSectionId);
  if (params?.thresholdPct !== undefined) qs.set('thresholdPct', String(params.thresholdPct));
  if (params?.minConsecutiveAbsences !== undefined) {
    qs.set('minConsecutiveAbsences', String(params.minConsecutiveAbsences));
  }
  const query = qs.toString() ? `?${qs.toString()}` : '';
  return apiFetch(`/v1/attendance/analytics/chronic-absenteeism${query}`);
}

export async function fetchAttendanceAuditLogs(params?: {
  sessionId?: string;
  studentId?: string;
}): Promise<{
  auditLogs: Array<{
    id: string;
    sessionId: string;
    studentId: string | null;
    actorUserId: string;
    actorRole: string;
    action: string;
    changesJson: Record<string, unknown>;
    reason: string | null;
    createdAt: string;
  }>;
}> {
  const qs = new URLSearchParams();
  if (params?.sessionId) qs.set('sessionId', params.sessionId);
  if (params?.studentId) qs.set('studentId', params.studentId);
  const query = qs.toString() ? `?${qs.toString()}` : '';
  return apiFetch(`/v1/attendance/audit-logs${query}`);
}

export async function downloadTermRegisterCsv(params?: {
  campusId?: string;
  classSectionId?: string;
  academicTermId?: string;
}): Promise<void> {
  const qs = new URLSearchParams();
  if (params?.campusId) qs.set('campusId', params.campusId);
  if (params?.classSectionId) qs.set('classSectionId', params.classSectionId);
  if (params?.academicTermId) qs.set('academicTermId', params.academicTermId);
  const query = qs.toString() ? `?${qs.toString()}` : '';
  const { blob, filename } = await apiFetchBlob(`/v1/attendance/exports/term-register.csv${query}`);
  downloadBlob(blob, filename ?? 'attendance-term-register.csv');
}

export async function fetchStudentOwnAttendance(month?: string): Promise<ParentAttendancePayload> {
  const qs = month ? `?month=${encodeURIComponent(month)}` : '';
  return apiFetch(`/v1/student/attendance${qs}`);
}

export function getStatusLabel(status: SessionAttendanceStatus): string {
  switch (status) {
    case 'present':
      return 'Present';
    case 'absent':
      return 'Absent';
    case 'late':
      return 'Late';
    case 'excused':
      return 'Excused';
    case 'sick_bay':
      return 'Sick Bay';
    case 'sent_home':
      return 'Sent Home';
    default:
      return status;
  }
}

export function getStatusBadgeClass(status: string): string {
  switch (status.toLowerCase()) {
    case 'present':
    case 'submitted':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800';
    case 'late':
    case 'draft':
      return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800';
    case 'absent':
    case 'not_started':
      return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800';
    case 'excused':
    case 'locked':
      return 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800';
    case 'sick_bay':
    case 'sent_home':
      return 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  }
}
