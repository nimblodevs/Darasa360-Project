import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CalendarCheck2,
  CalendarX2,
  CheckCircle2,
  Clock,
  Download,
  Lock,
  Phone,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserCheck,
} from 'lucide-react';
import type {
  AttendanceAnalyticsOverviewPayload,
  AttendanceDailyMonitorPayload,
  AttendanceMode,
  AttendanceSessionType,
  AttendanceSettingsRecord,
  CampusRecord,
  ChronicAbsenteeismPayload,
  ClassRecord,
  PrepareAttendanceSessionPayload,
  SchoolCalendarExceptionRecord,
  SessionAttendanceStatus,
  StudentRecord,
  SubjectRecord,
} from '@shared/types.ts';
import { AppShell } from '../../components/AppShell.tsx';
import { InfoCardStrip } from '../../components/InfoCard.tsx';
import { LoadingState } from '../../components/LoadingState.tsx';
import {
  PAGE_HEADER_PRIMARY_BTN,
  PAGE_HEADER_SECONDARY_BTN,
  PageHeader,
} from '../../components/PageHeader.tsx';
import { useToast } from '../../components/ToastProvider.tsx';
import { DatePicker, TimePicker } from '../../components/ui/index.ts';
import { apiFetch } from '../../lib/api.ts';
import { useAuth } from '../../lib/authContext.tsx';
import { useRouter } from '../../lib/router.tsx';
import {
  createCalendarException,
  deleteCalendarException,
  downloadTermRegisterCsv,
  fetchAttendanceAnalyticsOverview,
  fetchAttendanceAuditLogs,
  fetchAttendanceSettings,
  fetchCalendarExceptions,
  fetchChronicAbsenteeism,
  fetchDailyMonitor,
  getStatusBadgeClass,
  getStatusLabel,
  prepareAttendanceSession,
  recordGateCheckout,
  recordGateLateArrival,
  runCutoffEscalation,
  submitAttendanceSession,
  updateAttendanceSettings,
} from './attendanceApi.ts';

export type AttendanceHubSection = 'register' | 'monitor' | 'gate' | 'analytics' | 'settings';

export interface AttendanceHubPageProps {
  section?: AttendanceHubSection;
}

const DEFAULT_SETTINGS: AttendanceSettingsRecord = {
  schoolId: '',
  organizationId: '',
  attendanceMode: 'morning_afternoon',
  morningCutoffTime: '08:30',
  autoNotifyParentOnAbsent: true,
  autoNotifyParentOnLate: true,
  lockEditsAfterHours: 24,
  chronicAbsenceThresholdPct: 80,
  updatedBy: null,
  updatedAt: '',
};

const ALL_STATUSES: SessionAttendanceStatus[] = [
  'present',
  'absent',
  'late',
  'excused',
  'sick_bay',
  'sent_home',
];

function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

function nowEatHhmm(): string {
  try {
    const fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Nairobi',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    return fmt.format(new Date()).slice(0, 5);
  } catch {
    return '08:45';
  }
}

export function AttendanceHubPage({ section = 'register' }: AttendanceHubPageProps) {
  const { user, activeContext, activeRoleKey, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const schoolId = activeContext?.schoolId ?? '';
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const roleKeys = new Set((activeContext?.roleKeys ?? []).map((r) => r.toLowerCase()));
  const effectiveRole = (activeRoleKey ?? activeContext?.roleKeys?.[0] ?? user?.roleKey ?? '').toLowerCase();

  const isSchoolAdmin =
    isPlatformAdmin ||
    roleKeys.has('platform_admin') ||
    roleKeys.has('organization_admin') ||
    roleKeys.has('school_admin') ||
    roleKeys.has('academic_head');
  const isCampusAdmin = roleKeys.has('campus_admin') || (hasPermission('attendance.monitor.read') && activeContext?.scope === 'CAMPUS');
  const isTeacher = roleKeys.has('teacher') || effectiveRole === 'teacher';
  const isGateOrNurse = roleKeys.has('gate_security') || roleKeys.has('nurse');

  const canTakeRegister = isSchoolAdmin || isCampusAdmin || isTeacher || hasPermission('attendance.take');
  const canMonitorAndExport = isSchoolAdmin || isCampusAdmin || hasPermission('attendance.monitor.read');
  const canOperateGate = isSchoolAdmin || isCampusAdmin || isGateOrNurse || hasPermission('attendance.override');
  const canEditSettings = isSchoolAdmin;
  const canManageExceptions = isSchoolAdmin || isCampusAdmin;

  // Reference lists
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [subjects, setSubjects] = useState<SubjectRecord[]>([]);
  const [settings, setSettings] = useState<AttendanceSettingsRecord>(DEFAULT_SETTINGS);
  const [settingsDraft, setSettingsDraft] = useState<AttendanceSettingsRecord>(DEFAULT_SETTINGS);
  const [exceptions, setExceptions] = useState<SchoolCalendarExceptionRecord[]>([]);

  // Roll-Call Register state
  const [campusFilter, setCampusFilter] = useState('');
  const [selectedClassId, setSelectedClassId] = useState('');
  const [sessionDate, setSessionDate] = useState<string>(todayYmd);
  const [sessionType, setSessionType] = useState<AttendanceSessionType>('morning');
  const [subjectId, setSubjectId] = useState('');
  const [periodNumber, setPeriodNumber] = useState<number>(1);
  const [prepared, setPrepared] = useState<PrepareAttendanceSessionPayload | null>(null);
  const [draftRows, setDraftRows] = useState<
    Record<
      string,
      {
        status: SessionAttendanceStatus;
        arrivalTime: string;
        leaveRequestId: string | null;
        remarks: string;
      }
    >
  >({});
  const [overrideReason, setOverrideReason] = useState('');
  const [lockAfterSubmit, setLockAfterSubmit] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [rosterSearch, setRosterSearch] = useState('');

  // Monitor state
  const [monitorDate, setMonitorDate] = useState<string>(todayYmd);
  const [monitorSessionType, setMonitorSessionType] = useState<AttendanceSessionType>('morning');
  const [monitorCampusId, setMonitorCampusId] = useState('');
  const [monitorData, setMonitorData] = useState<AttendanceDailyMonitorPayload | null>(null);
  const [monitorLoading, setMonitorLoading] = useState(false);
  const [escalating, setEscalating] = useState(false);

  // Gate Desk state
  const [studentQuery, setStudentQuery] = useState('');
  const [studentMatches, setStudentMatches] = useState<StudentRecord[]>([]);
  const [selectedGateStudent, setSelectedGateStudent] = useState<StudentRecord | null>(null);
  const [gateActionMode, setGateActionMode] = useState<'late_arrival' | 'sick_bay' | 'sent_home'>('late_arrival');
  const [gateDate, setGateDate] = useState<string>(todayYmd);
  const [gateTime, setGateTime] = useState<string>(nowEatHhmm);
  const [gateRemarks, setGateRemarks] = useState('');
  const [gateBusy, setGateBusy] = useState(false);
  const [auditLogs, setAuditLogs] = useState<
    Array<{
      id: string;
      sessionId: string;
      studentId: string | null;
      actorRole: string;
      action: string;
      reason: string | null;
      createdAt: string;
    }>
  >([]);

  // Analytics & CSV Export state
  const [analyticsCampusId, setAnalyticsCampusId] = useState('');
  const [analyticsOverview, setAnalyticsOverview] = useState<AttendanceAnalyticsOverviewPayload | null>(null);
  const [chronicData, setChronicData] = useState<ChronicAbsenteeismPayload | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);

  // Calendar Exception form
  const [newExDate, setNewExDate] = useState<string>(todayYmd);
  const [newExTitle, setNewExTitle] = useState('');
  const [newExCampusId, setNewExCampusId] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingException, setSavingException] = useState(false);

  const loadReferences = useCallback(async () => {
    if (!schoolId) return;
    try {
      const [acadRes, campusRes, settingsRes, exRes] = await Promise.all([
        apiFetch<{ classes: ClassRecord[]; subjects: SubjectRecord[] }>(
          `/schools/${encodeURIComponent(schoolId)}/academics`
        ).catch(() => ({ classes: [] as ClassRecord[], subjects: [] as SubjectRecord[] })),
        apiFetch<{ campuses: CampusRecord[] }>(
          `/schools/${encodeURIComponent(schoolId)}/campuses`
        ).catch(() => ({ campuses: [] as CampusRecord[] })),
        fetchAttendanceSettings().catch(() => null),
        fetchCalendarExceptions().catch(() => ({ exceptions: [] as SchoolCalendarExceptionRecord[] })),
      ]);
      const activeClasses = (acadRes.classes ?? []).filter((c) => c.status === 'ACTIVE');
      setClasses(activeClasses);
      setSubjects((acadRes.subjects ?? []).filter((s) => s.status === 'ACTIVE'));
      setCampuses((campusRes.campuses ?? []).filter((c) => c.status === 'ACTIVE'));
      if (settingsRes?.settings) {
        setSettings(settingsRes.settings);
        setSettingsDraft(settingsRes.settings);
      }
      setExceptions(exRes.exceptions ?? []);
      if (activeClasses.length > 0 && !selectedClassId) {
        setSelectedClassId(activeClasses[0].id);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load school attendance data.');
    }
  }, [schoolId, notify, selectedClassId]);

  useEffect(() => {
    void loadReferences();
  }, [loadReferences]);

  const filteredClasses = useMemo(() => {
    if (!campusFilter) return classes;
    return classes.filter((c) => c.campusId === campusFilter);
  }, [classes, campusFilter]);

  useEffect(() => {
    if (filteredClasses.length > 0 && !filteredClasses.some((c) => c.id === selectedClassId)) {
      setSelectedClassId(filteredClasses[0].id);
    }
  }, [filteredClasses, selectedClassId]);

  const handlePrepare = useCallback(
    async (overrideClassId?: string, overrideDate?: string, overrideType?: AttendanceSessionType) => {
      const targetClassId = overrideClassId ?? selectedClassId;
      const targetDate = overrideDate ?? sessionDate;
      const targetType = overrideType ?? sessionType;
      if (!targetClassId) return;
      setPreparing(true);
      try {
        const res = await prepareAttendanceSession({
          classSectionId: targetClassId,
          sessionDate: targetDate,
          sessionType: targetType,
          subjectId: targetType === 'lesson' && subjectId ? subjectId : null,
          periodNumber: targetType === 'lesson' ? periodNumber : 0,
        });
        setPrepared(res);
        const nextDraft: typeof draftRows = {};
        for (const r of res.roster) {
          nextDraft[r.studentId] = {
            status: r.status,
            arrivalTime: r.arrivalTime ?? '',
            leaveRequestId: r.leaveRequestId ?? null,
            remarks: r.remarks ?? '',
          };
        }
        setDraftRows(nextDraft);
        setOverrideReason('');
      } catch (err) {
        setPrepared(null);
        notify('error', err instanceof Error ? err.message : 'Unable to open class register.');
      } finally {
        setPreparing(false);
      }
    },
    [selectedClassId, sessionDate, sessionType, subjectId, periodNumber, notify]
  );

  useEffect(() => {
    if (section === 'register' && selectedClassId && canTakeRegister) {
      void handlePrepare();
    }
  }, [section, selectedClassId, sessionDate, sessionType, subjectId, periodNumber, canTakeRegister]);

  const loadMonitor = useCallback(async () => {
    if (!schoolId || !canMonitorAndExport) return;
    setMonitorLoading(true);
    try {
      const res = await fetchDailyMonitor({
        date: monitorDate,
        sessionType: monitorSessionType,
        campusId: monitorCampusId || undefined,
      });
      setMonitorData(res);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load daily monitor.');
    } finally {
      setMonitorLoading(false);
    }
  }, [schoolId, canMonitorAndExport, monitorDate, monitorSessionType, monitorCampusId, notify]);

  useEffect(() => {
    if (section === 'monitor') {
      void loadMonitor();
    }
  }, [section, loadMonitor]);

  const loadAnalytics = useCallback(async () => {
    if (!schoolId || !canMonitorAndExport) return;
    setAnalyticsLoading(true);
    try {
      const params = { campusId: analyticsCampusId || undefined };
      const [ov, ch] = await Promise.all([
        fetchAttendanceAnalyticsOverview(params),
        fetchChronicAbsenteeism(params),
      ]);
      setAnalyticsOverview(ov);
      setChronicData(ch);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load analytics.');
    } finally {
      setAnalyticsLoading(false);
    }
  }, [schoolId, canMonitorAndExport, analyticsCampusId, notify]);

  useEffect(() => {
    if (section === 'analytics') {
      void loadAnalytics();
    }
  }, [section, loadAnalytics]);

  const loadAuditFeed = useCallback(async () => {
    if (!schoolId || !canMonitorAndExport) return;
    try {
      const res = await fetchAttendanceAuditLogs();
      setAuditLogs((res.auditLogs ?? []).slice(0, 20));
    } catch {
      // Optional audit feed
    }
  }, [schoolId, canMonitorAndExport]);

  useEffect(() => {
    if (section === 'gate') {
      void loadAuditFeed();
    }
  }, [section, loadAuditFeed]);

  // Student search for Gate Check-in Desk
  useEffect(() => {
    if (section !== 'gate' || !schoolId) return;
    const trimmed = studentQuery.trim();
    if (trimmed.length < 2) {
      setStudentMatches([]);
      return;
    }
    const handle = setTimeout(() => {
      apiFetch<{ items?: StudentRecord[]; students?: StudentRecord[] }>(
        `/schools/${encodeURIComponent(schoolId)}/students?search=${encodeURIComponent(trimmed)}&limit=10`
      )
        .then((res) => {
          setStudentMatches((res.students ?? res.items ?? []).filter((s) => s.status === 'ACTIVE'));
        })
        .catch(() => setStudentMatches([]));
    }, 200);
    return () => clearTimeout(handle);
  }, [section, schoolId, studentQuery]);

  const setStudentDraftStatus = (studentId: string, status: SessionAttendanceStatus) => {
    setDraftRows((prev) => {
      const current = prev[studentId] ?? {
        status: 'present',
        arrivalTime: '',
        leaveRequestId: null,
        remarks: '',
      };
      return {
        ...prev,
        [studentId]: {
          ...current,
          status,
          arrivalTime: status === 'late' ? current.arrivalTime || nowEatHhmm() : '',
        },
      };
    });
  };

  const handleMarkAllPresent = () => {
    if (!prepared) return;
    setDraftRows((prev) => {
      const next = { ...prev };
      for (const row of prepared.roster) {
        // Keep approved parent leave notes excused unless explicitly overridden
        if (row.leaveRequestId && prev[row.studentId]?.status === 'excused') continue;
        next[row.studentId] = {
          ...(next[row.studentId] ?? { arrivalTime: '', leaveRequestId: null, remarks: '' }),
          status: 'present',
          arrivalTime: '',
        };
      }
      return next;
    });
  };

  const sessionWindowExpired = useMemo(() => {
    if (!prepared?.session) return false;
    if (prepared.session.status === 'locked') return true;
    if (!prepared.session.submittedAt) return false;
    return Date.now() - Date.parse(prepared.session.submittedAt) > settings.lockEditsAfterHours * 3_600_000;
  }, [prepared, settings.lockEditsAfterHours]);

  const handleSubmitRegister = async () => {
    if (!prepared || prepared.roster.length === 0) return;
    setSubmitting(true);
    try {
      const records = prepared.roster.map((r) => {
        const d = draftRows[r.studentId] ?? {
          status: r.status,
          arrivalTime: r.arrivalTime ?? '',
          leaveRequestId: r.leaveRequestId ?? null,
          remarks: r.remarks ?? '',
        };
        return {
          studentId: r.studentId,
          status: d.status,
          arrivalTime: d.status === 'late' && d.arrivalTime ? d.arrivalTime : null,
          leaveRequestId: d.leaveRequestId,
          remarks: d.remarks.trim() || null,
        };
      });
      const res = await submitAttendanceSession(prepared.session.id, {
        records,
        overrideReason: sessionWindowExpired ? overrideReason.trim() : null,
        lockAfterSubmit,
      });
      notify(
        'success',
        `Register saved. ${res.alertSummary.dispatchedCount} parent alert(s) dispatched (${res.alertSummary.skippedAlreadyNotifiedCount} deduplicated).`
      );
      await handlePrepare();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to submit roll-call register.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTriggerEscalation = async () => {
    setEscalating(true);
    try {
      const res = await runCutoffEscalation({ date: monitorDate, forceIgnoreTime: true });
      if (res.skippedReason) {
        notify('success', `Escalation skipped (${res.skippedReason.replace(/_/g, ' ')}).`);
      } else {
        notify(
          'success',
          `Escalation checked ${res.date}: ${res.missingClassCount} missing register(s), ${res.notificationsSent} alert(s) sent.`
        );
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to run cutoff escalation.');
    } finally {
      setEscalating(false);
    }
  };

  const handleGateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGateStudent) {
      notify('error', 'Select a student from search results first.');
      return;
    }
    setGateBusy(true);
    try {
      if (gateActionMode === 'late_arrival') {
        const res = await recordGateLateArrival({
          studentId: selectedGateStudent.id,
          sessionDate: gateDate,
          arrivalTime: gateTime,
          remarks: gateRemarks.trim() || null,
        });
        notify(
          'success',
          `Late arrival checked in (${res.previousStatus} -> late). ${res.safeArrivalAlertsSent} parent safe-arrival SMS queued.`
        );
      } else {
        const res = await recordGateCheckout({
          studentId: selectedGateStudent.id,
          sessionDate: gateDate,
          status: gateActionMode,
          remarks: gateRemarks.trim(),
        });
        notify(
          'success',
          `Student updated to ${getStatusLabel(gateActionMode)}. ${res.alertsSent} guardian notification(s) sent.`
        );
      }
      setGateRemarks('');
      await loadAuditFeed();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gate check-in failed.');
    } finally {
      setGateBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await updateAttendanceSettings({
        attendanceMode: settingsDraft.attendanceMode,
        morningCutoffTime: settingsDraft.morningCutoffTime,
        autoNotifyParentOnAbsent: settingsDraft.autoNotifyParentOnAbsent,
        autoNotifyParentOnLate: settingsDraft.autoNotifyParentOnLate,
        lockEditsAfterHours: Number(settingsDraft.lockEditsAfterHours),
        chronicAbsenceThresholdPct: Number(settingsDraft.chronicAbsenceThresholdPct),
      });
      setSettings(res.settings);
      setSettingsDraft(res.settings);
      notify('success', 'Attendance settings saved.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save attendance settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddException = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newExTitle.trim()) return;
    setSavingException(true);
    try {
      await createCalendarException({
        exceptionDate: newExDate,
        title: newExTitle.trim(),
        campusId: newExCampusId || null,
        isInstructionalDay: false,
      });
      setNewExTitle('');
      const exRes = await fetchCalendarExceptions();
      setExceptions(exRes.exceptions ?? []);
      notify('success', 'Calendar exception added.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save calendar exception.');
    } finally {
      setSavingException(false);
    }
  };

  const handleDeleteException = async (id: string) => {
    try {
      await deleteCalendarException(id);
      setExceptions((prev) => prev.filter((e) => e.id !== id));
      notify('success', 'Calendar exception removed.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to delete exception.');
    }
  };

  const handleExportCsv = async () => {
    setExportingCsv(true);
    try {
      await downloadTermRegisterCsv({
        campusId: analyticsCampusId || undefined,
      });
      notify('success', 'Term attendance register CSV downloaded.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to export CSV.');
    } finally {
      setExportingCsv(false);
    }
  };

  const visibleRoster = useMemo(() => {
    if (!prepared) return [];
    const q = rosterSearch.trim().toLowerCase();
    if (!q) return prepared.roster;
    return prepared.roster.filter(
      (r) =>
        r.fullName.toLowerCase().includes(q) ||
        r.admissionNumber.toLowerCase().includes(q)
    );
  }, [prepared, rosterSearch]);

  const registerSummary = useMemo(() => {
    if (!prepared) {
      return { total: 0, present: 0, absent: 0, late: 0, excused: 0 };
    }
    const vals = prepared.roster.map((r) => draftRows[r.studentId]?.status ?? r.status);
    return {
      total: vals.length,
      present: vals.filter((v) => v === 'present').length,
      absent: vals.filter((v) => v === 'absent').length,
      late: vals.filter((v) => v === 'late').length,
      excused: vals.filter((v) => v === 'excused' || v === 'sick_bay' || v === 'sent_home').length,
    };
  }, [prepared, draftRows]);

  const availableTabs = useMemo(() => {
    const list: Array<{
      id: AttendanceHubSection;
      label: string;
      path: string;
      icon: React.ComponentType<{ className?: string }>;
    }> = [];
    if (canTakeRegister) {
      list.push({ id: 'register', label: 'Roll-Call Register', path: '/app/attendance', icon: CalendarCheck2 });
    }
    if (canMonitorAndExport) {
      list.push({ id: 'monitor', label: 'Campus Monitor', path: '/app/attendance/monitor', icon: ShieldCheck });
    }
    if (canOperateGate) {
      list.push({ id: 'gate', label: 'Gate & Welfare', path: '/app/attendance/gate', icon: UserCheck });
    }
    if (canMonitorAndExport) {
      list.push({ id: 'analytics', label: 'Chronic & Exports', path: '/app/attendance/analytics', icon: BarChart3 });
    }
    if (canTakeRegister || canEditSettings || canManageExceptions) {
      list.push({ id: 'settings', label: 'Settings & Holidays', path: '/app/attendance/settings', icon: SlidersHorizontal });
    }
    return list;
  }, [canTakeRegister, canMonitorAndExport, canOperateGate, canEditSettings, canManageExceptions]);

  const headerConfig: Record<AttendanceHubSection, { title: string; subtitle: string }> = {
    register: {
      title: 'Roll-Call Register',
      subtitle: 'Pre-populated class rosters with automatic approved parent leave notes and instant guardian SMS/Push alerts.',
    },
    monitor: {
      title: 'Campus Roll-Call Monitor',
      subtitle: `Track live morning and lesson roll-call completion against the ${settings.morningCutoffTime} EAT cutoff.`,
    },
    gate: {
      title: 'Gate Check-In & Welfare Desk',
      subtitle: 'Check in late arrivals safely at the school gate or update sick bay and sent-home welfare records.',
    },
    analytics: {
      title: 'Chronic Absenteeism & Term Register',
      subtitle: `Identify learners below ${settings.chronicAbsenceThresholdPct}% or with 3+ consecutive unexcused absences and export MoE term CSVs.`,
    },
    settings: {
      title: 'Attendance Rules & School Holidays',
      subtitle: 'Configure attendance mode, morning cutoff escalation timing, edit lock window, and non-instructional holidays.',
    },
  };

  return (
    <AppShell title={headerConfig[section].title} breadcrumb="Operations">
      <div className="space-y-6">
        <PageHeader
          eyebrow="Attendance & Child Safety"
          title={headerConfig[section].title}
          subtitle={headerConfig[section].subtitle}
          icon={CalendarCheck2}
          actions={
            <div className="flex items-center gap-2">
              {section === 'analytics' && canMonitorAndExport && (
                <button
                  type="button"
                  onClick={() => void handleExportCsv()}
                  disabled={exportingCsv}
                  className={PAGE_HEADER_PRIMARY_BTN}
                  aria-label="Export Term Register CSV"
                >
                  <Download className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (section === 'register') void handlePrepare();
                  else if (section === 'monitor') void loadMonitor();
                  else if (section === 'analytics') void loadAnalytics();
                  else void loadReferences();
                }}
                className={PAGE_HEADER_SECONDARY_BTN}
                aria-label="Refresh view"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          }
          footer={
            section === 'register' ? (
              <InfoCardStrip
                embedded
                loading={preparing}
                items={[
                  {
                    label: 'Class Roster',
                    value: registerSummary.total,
                    hint: prepared?.classInfo.name ?? 'Select class',
                  },
                  {
                    label: 'Present',
                    value: registerSummary.present,
                    hint: 'Marked in class',
                    tone: 'positive',
                  },
                  {
                    label: 'Absent',
                    value: registerSummary.absent,
                    hint: 'Triggers SMS/Push alert',
                    tone: registerSummary.absent > 0 ? 'danger' : 'default',
                  },
                  {
                    label: 'Late / Excused',
                    value: `${registerSummary.late} / ${registerSummary.excused}`,
                    hint: `Mode: ${settings.attendanceMode.replace(/_/g, ' ')}`,
                    tone: registerSummary.late > 0 ? 'warning' : 'default',
                  },
                ]}
              />
            ) : section === 'monitor' && monitorData ? (
              <InfoCardStrip
                embedded
                loading={monitorLoading}
                items={[
                  {
                    label: 'Roll-Call Completion',
                    value: `${monitorData.summary.completionPct}%`,
                    hint: `${monitorData.summary.submittedClasses}/${monitorData.summary.totalClasses} classes submitted`,
                    tone: monitorData.summary.completionPct >= 90 ? 'positive' : 'warning',
                  },
                  {
                    label: 'Present Headcount',
                    value: monitorData.summary.presentCount,
                    hint: `${monitorData.summary.totalStudents} active learners`,
                    tone: 'positive',
                  },
                  {
                    label: 'Unexcused Absent',
                    value: monitorData.summary.absentCount,
                    hint: `${monitorData.summary.lateCount} late · ${monitorData.summary.excusedCount} excused`,
                    tone: monitorData.summary.absentCount > 0 ? 'danger' : 'default',
                  },
                  {
                    label: 'Pending / Draft',
                    value: monitorData.summary.notStartedClasses + monitorData.summary.draftClasses,
                    hint: `Cutoff ${monitorData.cutoffTime} EAT`,
                    tone:
                      monitorData.summary.notStartedClasses + monitorData.summary.draftClasses > 0
                        ? 'warning'
                        : 'positive',
                  },
                ]}
              />
            ) : section === 'analytics' && analyticsOverview ? (
              <InfoCardStrip
                embedded
                loading={analyticsLoading}
                items={[
                  {
                    label: 'Term Attendance Rate',
                    value: `${analyticsOverview.overallAttendanceRate}%`,
                    hint: analyticsOverview.term.name,
                    tone:
                      analyticsOverview.overallAttendanceRate >= analyticsOverview.thresholdPct
                        ? 'positive'
                        : 'warning',
                  },
                  {
                    label: 'Instructional Days Open',
                    value: analyticsOverview.openSessionDaysCount,
                    hint: `${analyticsOverview.studentsTrackedCount} learners tracked`,
                  },
                  {
                    label: 'Chronic Flagged',
                    value: analyticsOverview.chronicFlaggedCount,
                    hint: `< ${analyticsOverview.thresholdPct}% or 3+ consecutive absences`,
                    tone: analyticsOverview.chronicFlaggedCount > 0 ? 'danger' : 'positive',
                  },
                  {
                    label: 'Sick Bay / Sent Home',
                    value: `${analyticsOverview.totals.sickBay} / ${analyticsOverview.totals.sentHome}`,
                    hint: `${analyticsOverview.totals.excused} approved leave marks`,
                  },
                ]}
              />
            ) : undefined
          }
        />

        {/* Sub-navigation bar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
          {availableTabs.map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => navigate(tab.path)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#228B22] text-white'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* SECTION 1: ROLL-CALL REGISTER */}
        {section === 'register' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                {campuses.length > 1 && (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      Campus
                    </label>
                    <select
                      value={campusFilter}
                      onChange={(e) => setCampusFilter(e.target.value)}
                      className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs"
                    >
                      <option value="">All Authorized Campuses</option>
                      {campuses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Class Section
                  </label>
                  <select
                    value={selectedClassId}
                    onChange={(e) => setSelectedClassId(e.target.value)}
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs"
                  >
                    {filteredClasses.length === 0 && <option value="">No active classes</option>}
                    {filteredClasses.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Session Date
                  </label>
                  <DatePicker
                    size="md"
                    value={sessionDate}
                    onChange={setSessionDate}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Session Type
                  </label>
                  <select
                    value={sessionType}
                    onChange={(e) => setSessionType(e.target.value as AttendanceSessionType)}
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs"
                  >
                    <option value="morning">Morning Roll Call</option>
                    <option value="afternoon">Afternoon Roll Call</option>
                    <option value="lesson">Subject Lesson</option>
                    <option value="evening_prep">Evening Prep</option>
                    <option value="dormitory">Dormitory Lights-Out</option>
                  </select>
                </div>

                {sessionType === 'lesson' ? (
                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2">
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Subject
                      </label>
                      <select
                        value={subjectId}
                        onChange={(e) => setSubjectId(e.target.value)}
                        className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-xs"
                      >
                        <option value="">General</option>
                        {subjects.map((sub) => (
                          <option key={sub.id} value={sub.id}>
                            {sub.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Period
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={12}
                        value={periodNumber}
                        onChange={(e) => setPeriodNumber(Number(e.target.value) || 1)}
                        className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-xs font-mono"
                      />
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      Search Learner
                    </label>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                      <input
                        type="text"
                        value={rosterSearch}
                        onChange={(e) => setRosterSearch(e.target.value)}
                        placeholder="Name or admission no..."
                        className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-2.5 text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {prepared?.nonInstructionalException && (
              <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3.5 flex items-center gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                <CalendarX2 className="w-4 h-4 shrink-0" />
                <div>
                  <strong>Non-Instructional Day:</strong> {prepared.nonInstructionalException.title} (
                  {prepared.nonInstructionalException.exceptionDate}). This date is excluded from term attendance calculations and cutoff escalations.
                </div>
              </div>
            )}

            {sessionWindowExpired && (
              <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/80 dark:bg-sky-950/30 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-sky-900 dark:text-sky-200">
                <div className="flex items-center gap-2">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>
                    {prepared?.isLockedForActor
                      ? `This register is locked past the ${settings.lockEditsAfterHours}h edit window. Contact your Campus or School Administrator to override.`
                      : `Register is past the ${settings.lockEditsAfterHours}h window. Enter a mandatory audit reason below to override.`}
                  </span>
                </div>
                {!prepared?.isLockedForActor && (
                  <input
                    type="text"
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder="Admin override reason (min 5 chars)..."
                    className="h-8 sm:w-72 rounded-lg border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-950 px-2.5 text-xs text-slate-900 dark:text-slate-100"
                  />
                )}
              </div>
            )}

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-3 text-xs">
                  <span className="font-display font-semibold text-slate-900 dark:text-slate-100">
                    {prepared?.classInfo.name ?? 'Class Register'}
                  </span>
                  {prepared && (
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-medium capitalize ${getStatusBadgeClass(
                        prepared.session.status
                      )}`}
                    >
                      {prepared.session.status}
                    </span>
                  )}
                  {prepared?.session.submittedAt && (
                    <span className="text-[11px] text-slate-500 font-mono">
                      Submitted {prepared.session.submittedAt.slice(0, 16).replace('T', ' ')} UTC
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleMarkAllPresent}
                    disabled={!prepared || prepared.isLockedForActor}
                    className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    Mark Remaining Present
                  </button>
                  {(isSchoolAdmin || isCampusAdmin) && (
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 px-2">
                      <input
                        type="checkbox"
                        checked={lockAfterSubmit}
                        onChange={(e) => setLockAfterSubmit(e.target.checked)}
                        className="rounded border-slate-300 text-[#228B22] focus:ring-[#228B22]"
                      />
                      <span>Lock on submit</span>
                    </label>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleSubmitRegister()}
                    disabled={submitting || !prepared || prepared.roster.length === 0 || prepared.isLockedForActor}
                    className="h-8 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{submitting ? 'Submitting...' : 'Submit Register'}</span>
                  </button>
                </div>
              </div>

              {preparing ? (
                <div className="p-8">
                  <LoadingState label="Preparing class roster & checking approved parent leave notes..." />
                </div>
              ) : !prepared || visibleRoster.length === 0 ? (
                <p className="text-xs text-slate-500 py-10 text-center">
                  No enrolled learners found for the selected class section.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 bg-slate-50/70 dark:bg-slate-950/50">
                        <th className="py-2.5 px-3">Learner</th>
                        <th className="py-2.5 px-3">Roll-Call Status</th>
                        <th className="py-2.5 px-3">Arrival / Remarks</th>
                        <th className="py-2.5 px-3">Parent Alert</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {visibleRoster.map((student) => {
                        const draft = draftRows[student.studentId] ?? {
                          status: student.status,
                          arrivalTime: student.arrivalTime ?? '',
                          leaveRequestId: student.leaveRequestId ?? null,
                          remarks: student.remarks ?? '',
                        };
                        return (
                          <tr
                            key={student.studentId}
                            className="hover:bg-slate-50/60 dark:hover:bg-slate-800/35"
                          >
                            <td className="py-2.5 px-3 min-w-[200px]">
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {student.fullName}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500">
                                {student.admissionNumber} · {student.boardingPreference}
                              </div>
                              {student.leaveRequestId && (
                                <div className="mt-1 text-[11px] text-sky-700 dark:text-sky-300">
                                  Approved leave note: {student.leaveReason ?? 'Parent note on file'}
                                </div>
                              )}
                            </td>

                            <td className="py-2.5 px-3">
                              <div className="flex flex-wrap gap-1">
                                {ALL_STATUSES.map((st) => {
                                  const selected = draft.status === st;
                                  return (
                                    <button
                                      key={st}
                                      type="button"
                                      disabled={prepared.isLockedForActor}
                                      onClick={() => setStudentDraftStatus(student.studentId, st)}
                                      className={`px-2 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                                        selected
                                          ? getStatusBadgeClass(st) + ' ring-1 ring-current'
                                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                                      } disabled:opacity-50`}
                                    >
                                      {getStatusLabel(st)}
                                    </button>
                                  );
                                })}
                              </div>
                            </td>

                            <td className="py-2.5 px-3 min-w-[220px]">
                              <div className="flex items-center gap-2">
                                {draft.status === 'late' && (
                                  <div className="w-[122px] shrink-0">
                                    <TimePicker
                                      size="sm"
                                      minuteStep={1}
                                      hideSecondaryPreview
                                      ariaLabel={`Arrival time for ${student.fullName}`}
                                      value={draft.arrivalTime}
                                      disabled={prepared.isLockedForActor}
                                      onChange={(val) =>
                                        setDraftRows((prev) => ({
                                          ...prev,
                                          [student.studentId]: { ...draft, arrivalTime: val },
                                        }))
                                      }
                                      presets={[
                                        { label: '07:45', value: '07:45' },
                                        { label: '08:00', value: '08:00' },
                                        { label: '08:15', value: '08:15' },
                                        { label: '08:30', value: '08:30' },
                                        { label: '09:00', value: '09:00' },
                                      ]}
                                    />
                                  </div>
                                )}
                                <input
                                  type="text"
                                  value={draft.remarks}
                                  disabled={prepared.isLockedForActor}
                                  onChange={(e) =>
                                    setDraftRows((prev) => ({
                                      ...prev,
                                      [student.studentId]: { ...draft, remarks: e.target.value },
                                    }))
                                  }
                                  placeholder="Optional remark..."
                                  className="h-8 flex-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs"
                                />
                              </div>
                            </td>

                            <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500">
                              {student.parentNotifiedAt ? (
                                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Sent
                                </span>
                              ) : draft.status === 'absent' || draft.status === 'late' ? (
                                <span className="text-amber-600 dark:text-amber-400">Will notify</span>
                              ) : (
                                '—'
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* SECTION 2: CAMPUS DAILY MONITOR */}
        {section === 'monitor' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Date
                  </label>
                  <div className="w-[152px]">
                    <DatePicker
                      size="md"
                      value={monitorDate}
                      onChange={setMonitorDate}
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Session Type
                  </label>
                  <select
                    value={monitorSessionType}
                    onChange={(e) => setMonitorSessionType(e.target.value as AttendanceSessionType)}
                    className="h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs"
                  >
                    <option value="morning">Morning Roll Call</option>
                    <option value="afternoon">Afternoon Roll Call</option>
                    <option value="evening_prep">Evening Prep</option>
                    <option value="dormitory">Dormitory</option>
                  </select>
                </div>
                {campuses.length > 1 && (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      Campus
                    </label>
                    <select
                      value={monitorCampusId}
                      onChange={(e) => setMonitorCampusId(e.target.value)}
                      className="h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs"
                    >
                      <option value="">All Authorized Campuses</option>
                      {campuses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => void handleTriggerEscalation()}
                disabled={escalating}
                className="h-9 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                <span>{escalating ? 'Checking...' : 'Run Cutoff Escalation'}</span>
              </button>
            </div>

            {monitorData?.isNonInstructionalDay && (
              <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 p-3.5 text-xs text-sky-900 dark:text-sky-200">
                <strong>Non-Instructional Day:</strong> {monitorData.nonInstructionalReason ?? 'Holiday / Weekend'}. Cutoff escalation skips this date.
              </div>
            )}

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              {monitorLoading ? (
                <div className="p-8">
                  <LoadingState label="Loading campus roll-call status..." />
                </div>
              ) : !monitorData || monitorData.rows.length === 0 ? (
                <p className="text-xs text-slate-500 py-10 text-center">
                  No active classes found within your authorized campus scope.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 bg-slate-50/70 dark:bg-slate-950/50">
                        <th className="py-2.5 px-3">Class & Campus</th>
                        <th className="py-2.5 px-3">Class Teacher</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3 text-right">Headcount (P/A/L/E)</th>
                        <th className="py-2.5 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {monitorData.rows.map((row) => (
                        <tr key={row.classSectionId} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/35">
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {row.className}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {row.campusName} · {row.gradeLevelName}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                            {row.teacherName ?? 'Unassigned'}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-medium capitalize ${getStatusBadgeClass(
                                  row.submissionStatus
                                )}`}
                              >
                                {row.submissionStatus.replace(/_/g, ' ')}
                              </span>
                              {row.pastCutoffMissing && (
                                <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                                  Past cutoff
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                            {row.submissionStatus === 'not_started'
                              ? `0 / ${row.totalStudents}`
                              : `${row.presentCount}P · ${row.absentCount}A · ${row.lateCount}L · ${row.excusedCount}E`}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedClassId(row.classSectionId);
                                setSessionDate(monitorDate);
                                setSessionType(monitorSessionType);
                                navigate('/app/attendance');
                              }}
                              className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              Open Register
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* SECTION 3: GATE CHECK-IN & WELFARE DESK */}
        {section === 'gate' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <form
              onSubmit={(e) => void handleGateSubmit(e)}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
            >
              <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                Record Gate Late Arrival or Welfare Checkout
              </h3>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Search Learner (Name or Admission No)
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={studentQuery}
                    onChange={(e) => setStudentQuery(e.target.value)}
                    placeholder="Type at least 2 characters..."
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 text-xs"
                  />
                </div>
                {studentMatches.length > 0 && (
                  <div className="mt-2 rounded-lg border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800 max-h-44 overflow-y-auto">
                    {studentMatches.map((stu) => (
                      <button
                        key={stu.id}
                        type="button"
                        onClick={() => {
                          setSelectedGateStudent(stu);
                          setStudentMatches([]);
                          setStudentQuery(`${stu.firstName} ${stu.lastName} (${stu.admissionNumber})`);
                        }}
                        className="w-full text-left px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between"
                      >
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {[stu.firstName, stu.middleName, stu.lastName].filter(Boolean).join(' ')}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">
                          {stu.admissionNumber} · {stu.gradeLevel}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {selectedGateStudent && (
                <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 text-xs flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-emerald-900 dark:text-emerald-200">
                      {[selectedGateStudent.firstName, selectedGateStudent.lastName].join(' ')}
                    </div>
                    <div className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                      {selectedGateStudent.admissionNumber} · {selectedGateStudent.gradeLevel}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedGateStudent(null);
                      setStudentQuery('');
                    }}
                    className="text-[11px] underline text-emerald-700 dark:text-emerald-300"
                  >
                    Clear
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Update Type
                  </label>
                  <select
                    value={gateActionMode}
                    onChange={(e) =>
                      setGateActionMode(e.target.value as 'late_arrival' | 'sick_bay' | 'sent_home')
                    }
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs"
                  >
                    <option value="late_arrival">Gate Late Check-In</option>
                    <option value="sick_bay">Admit to Sick Bay</option>
                    <option value="sent_home">Sent Home Checkout</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Date
                  </label>
                  <DatePicker
                    size="md"
                    value={gateDate}
                    onChange={setGateDate}
                  />
                </div>
                {gateActionMode === 'late_arrival' && (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      Arrival Time
                    </label>
                    <TimePicker
                      size="md"
                      required
                      minuteStep={1}
                      showTimezoneBadge="EAT"
                      value={gateTime}
                      onChange={setGateTime}
                      presets={[
                        { label: '07:30', value: '07:30' },
                        { label: '07:45', value: '07:45' },
                        { label: '08:00', value: '08:00' },
                        { label: '08:15', value: '08:15' },
                        { label: '08:30', value: '08:30' },
                        { label: '09:00', value: '09:00' },
                      ]}
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Remarks {gateActionMode === 'late_arrival' ? '(Optional)' : '(Required)'}
                </label>
                <input
                  type="text"
                  value={gateRemarks}
                  onChange={(e) => setGateRemarks(e.target.value)}
                  required={gateActionMode !== 'late_arrival'}
                  placeholder={
                    gateActionMode === 'late_arrival'
                      ? 'e.g. Matatu traffic along Mombasa Rd'
                      : 'e.g. Fever check with school nurse, parent contacted'
                  }
                  className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs"
                />
              </div>

              <button
                type="submit"
                disabled={gateBusy || !selectedGateStudent}
                className="h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>
                  {gateBusy
                    ? 'Recording...'
                    : gateActionMode === 'late_arrival'
                      ? 'Check In Late & Notify Parent'
                      : 'Save Welfare Update & Notify Parent'}
                </span>
              </button>
            </form>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                Recent Attendance & Gate Audit Trail
              </h3>
              {auditLogs.length === 0 ? (
                <p className="text-xs text-slate-500 py-8 text-center">
                  No gate check-ins or register audit events recorded yet.
                </p>
              ) : (
                <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                  {auditLogs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {log.action.replace(/_/g, ' ')}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">
                          {log.createdAt.slice(0, 16).replace('T', ' ')}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Role: {log.actorRole} {log.reason ? `· ${log.reason}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* SECTION 4: CHRONIC ABSENTEEISM & TERM EXPORTS */}
        {section === 'analytics' && (
          <div className="space-y-5">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                {campuses.length > 1 && (
                  <select
                    value={analyticsCampusId}
                    onChange={(e) => setAnalyticsCampusId(e.target.value)}
                    className="h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs"
                  >
                    <option value="">All Campuses</option>
                    {campuses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
                <span className="text-xs text-slate-500">
                  Chronic threshold: <strong className="font-mono">&lt; {settings.chronicAbsenceThresholdPct}%</strong> or{' '}
                  <strong className="font-mono">&ge; 3</strong> consecutive unexcused absences
                </span>
              </div>

              <button
                type="button"
                onClick={() => void handleExportCsv()}
                disabled={exportingCsv}
                className="h-9 px-3.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{exportingCsv ? 'Streaming CSV...' : 'Export Term Register CSV'}</span>
              </button>
            </div>

            {analyticsLoading ? (
              <LoadingState label="Computing term attendance analytics..." />
            ) : (
              <>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                      Chronic Absenteeism Outreach List ({chronicData?.count ?? 0})
                    </h3>
                    <span className="text-[11px] font-mono text-slate-500">
                      {chronicData?.term.name ?? 'Active Term'}
                    </span>
                  </div>

                  {!chronicData || chronicData.students.length === 0 ? (
                    <p className="text-xs text-slate-500 py-8 text-center">
                      No students currently breach the chronic absenteeism threshold or consecutive-absence limit.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 bg-slate-50/70 dark:bg-slate-950/50">
                            <th className="py-2.5 px-3">Learner</th>
                            <th className="py-2.5 px-3">Class & Campus</th>
                            <th className="py-2.5 px-3 text-right">Attendance %</th>
                            <th className="py-2.5 px-3 text-right">Max Streak</th>
                            <th className="py-2.5 px-3">Flag Reason</th>
                            <th className="py-2.5 px-3">Guardian Contact</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                          {chronicData.students.map((stu) => (
                            <tr key={stu.studentId} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/35">
                              <td className="py-2.5 px-3">
                                <div className="font-medium text-slate-900 dark:text-slate-100">
                                  {stu.fullName}
                                </div>
                                <div className="font-mono text-[11px] text-slate-500">
                                  {stu.admissionNumber}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                                {stu.className} · {stu.campusName}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400">
                                {stu.attendanceRate}% ({stu.present + stu.late}/{stu.daysOpen})
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                {stu.maxConsecutiveAbsent} days
                              </td>
                              <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                                {stu.flagReasons.join(' · ')}
                              </td>
                              <td className="py-2.5 px-3">
                                {stu.guardianContacts.length === 0 ? (
                                  <span className="text-slate-400">No guardian phone</span>
                                ) : (
                                  <div className="space-y-0.5">
                                    {stu.guardianContacts.map((gc, idx) => (
                                      <div key={idx} className="flex items-center gap-1.5 font-mono text-[11px]">
                                        <Phone className="w-3 h-3 text-[#228B22]" />
                                        <span>
                                          {gc.phone} ({gc.fullName})
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {analyticsOverview && analyticsOverview.classBreakdown.length > 0 && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                      <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                        Attendance Rate by Class Section
                      </h3>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                            <th className="py-2 px-3">Class</th>
                            <th className="py-2 px-3">Campus</th>
                            <th className="py-2 px-3 text-right">Learners</th>
                            <th className="py-2 px-3 text-right">Absences</th>
                            <th className="py-2 px-3 text-right">Rate</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                          {analyticsOverview.classBreakdown.map((cls) => (
                            <tr key={cls.classSectionId}>
                              <td className="py-2.5 px-3 font-medium">{cls.className}</td>
                              <td className="py-2.5 px-3 text-slate-500">{cls.campusName}</td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">{cls.studentCount}</td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">{cls.absentCount}</td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                                {cls.attendanceRate}%
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* SECTION 5: SETTINGS & CALENDAR EXCEPTIONS */}
        {section === 'settings' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <form
              onSubmit={(e) => void handleSaveSettings(e)}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
            >
              <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                School Attendance Configuration
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Attendance Mode
                  </label>
                  <select
                    value={settingsDraft.attendanceMode}
                    disabled={!canEditSettings}
                    onChange={(e) =>
                      setSettingsDraft((prev) => ({
                        ...prev,
                        attendanceMode: e.target.value as AttendanceMode,
                      }))
                    }
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs"
                  >
                    <option value="daily_once">Daily Once</option>
                    <option value="morning_afternoon">Morning & Afternoon</option>
                    <option value="lesson_based">Lesson-Based</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Morning Cutoff Time
                  </label>
                  <TimePicker
                    size="md"
                    minuteStep={5}
                    showTimezoneBadge="EAT"
                    value={settingsDraft.morningCutoffTime}
                    disabled={!canEditSettings}
                    onChange={(val) =>
                      setSettingsDraft((prev) => ({
                        ...prev,
                        morningCutoffTime: val,
                      }))
                    }
                    presets={[
                      { label: '07:30', value: '07:30' },
                      { label: '07:45', value: '07:45' },
                      { label: '08:00', value: '08:00' },
                      { label: '08:15', value: '08:15' },
                      { label: '08:30', value: '08:30' },
                    ]}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Lock Register Edits After (Hours)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={720}
                    value={settingsDraft.lockEditsAfterHours}
                    disabled={!canEditSettings}
                    onChange={(e) =>
                      setSettingsDraft((prev) => ({
                        ...prev,
                        lockEditsAfterHours: Number(e.target.value) || 24,
                      }))
                    }
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Chronic Absenteeism Threshold (%)
                  </label>
                  <input
                    type="number"
                    min={40}
                    max={99}
                    value={settingsDraft.chronicAbsenceThresholdPct}
                    disabled={!canEditSettings}
                    onChange={(e) =>
                      setSettingsDraft((prev) => ({
                        ...prev,
                        chronicAbsenceThresholdPct: Number(e.target.value) || 80,
                      }))
                    }
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={settingsDraft.autoNotifyParentOnAbsent}
                    disabled={!canEditSettings}
                    onChange={(e) =>
                      setSettingsDraft((prev) => ({
                        ...prev,
                        autoNotifyParentOnAbsent: e.target.checked,
                      }))
                    }
                    className="rounded border-slate-300 text-[#228B22] focus:ring-[#228B22]"
                  />
                  <span>Dispatch instant SMS/Push alert when marked unexcused Absent</span>
                </label>

                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={settingsDraft.autoNotifyParentOnLate}
                    disabled={!canEditSettings}
                    onChange={(e) =>
                      setSettingsDraft((prev) => ({
                        ...prev,
                        autoNotifyParentOnLate: e.target.checked,
                      }))
                    }
                    className="rounded border-slate-300 text-[#228B22] focus:ring-[#228B22]"
                  />
                  <span>Dispatch instant SMS/Push alert when marked Late</span>
                </label>
              </div>

              {canEditSettings && (
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingSettings ? 'Saving...' : 'Save Settings'}</span>
                </button>
              )}
            </form>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                Non-School Calendar Exceptions (Holidays & Breaks)
              </h3>

              {canManageExceptions && (
                <form onSubmit={(e) => void handleAddException(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <DatePicker
                    size="md"
                    required
                    ariaLabel="Exception date"
                    value={newExDate}
                    onChange={setNewExDate}
                  />
                  <input
                    type="text"
                    value={newExTitle}
                    onChange={(e) => setNewExTitle(e.target.value)}
                    required
                    placeholder="e.g. Madaraka Day"
                    className="h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs"
                  />
                  <div className="flex gap-2">
                    {campuses.length > 0 && (
                      <select
                        value={newExCampusId}
                        onChange={(e) => setNewExCampusId(e.target.value)}
                        className="h-9 flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-xs"
                      >
                        {isSchoolAdmin && <option value="">All Campuses</option>}
                        {campuses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="submit"
                      disabled={savingException}
                      className="h-9 px-3 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add</span>
                    </button>
                  </div>
                </form>
              )}

              {exceptions.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">
                  No holidays or non-instructional dates configured.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                  {exceptions.map((ex) => {
                    const campusName = ex.campusId
                      ? campuses.find((c) => c.id === ex.campusId)?.name ?? 'Campus'
                      : 'All Campuses';
                    return (
                      <div key={ex.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div>
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {ex.title}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {ex.exceptionDate} · {campusName}
                          </div>
                        </div>
                        {canManageExceptions && (isSchoolAdmin || ex.campusId !== null) && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteException(ex.id)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            aria-label={`Delete ${ex.title}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
