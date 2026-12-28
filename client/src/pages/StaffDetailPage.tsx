import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  BookOpen,
  Briefcase,
  Check,
  Copy,
  HeartPulse,
  PauseCircle,
  Pencil,
  Plus,
  Power,
  PowerOff,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AcademicYearRecord,
  ClassRecord,
  EmploymentType,
  MedicalSummaryResponse,
  StaffStatus,
  StaffWithAssignments,
  SubjectRecord,
  TeacherAssignmentRole,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { FormModal } from '../components/FormModal.tsx';
import { MedicalTabPanel, summarizeMedical } from '../components/MedicalTabPanel.tsx';
import {
  ActivityTabPanel,
  type StudentActivityItem,
} from '../components/student-detail/StudentDetailTabPanels.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { VerifiedBadgeIcon } from '../components/VerifiedBadgeIcon.tsx';
import { VerifiedContactField } from '../components/VerifiedContactField.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import {
  useContactOtpVerification,
  useContactVerificationPolicy,
} from '../lib/useContactVerification.ts';

type StaffDetailRecord = StaffWithAssignments & {
  organizationName?: string;
  schoolName?: string;
};

type StaffDetailTab = 'overview' | 'assignments' | 'medical' | 'leave' | 'activity';

const VALID_TABS = new Set<StaffDetailTab>([
  'overview',
  'assignments',
  'medical',
  'leave',
  'activity',
]);

function readInitialTab(): StaffDetailTab {
  if (typeof window === 'undefined') return 'overview';
  const raw = new URLSearchParams(window.location.search).get('tab');
  if (raw && VALID_TABS.has(raw as StaffDetailTab)) {
    return raw as StaffDetailTab;
  }
  return 'overview';
}

const STATUS_LABEL: Record<StaffStatus, string> = {
  ACTIVE: 'Active',
  ON_LEAVE: 'On Leave',
  SUSPENDED: 'Suspended',
  INACTIVE: 'Inactive',
};

const EMPLOYMENT_LABEL: Record<EmploymentType, string> = {
  PERMANENT: 'Permanent',
  CONTRACT: 'Contract',
  PART_TIME: 'Part-Time',
  INTERN: 'Intern',
};

function statusTextClass(status: StaffStatus): string {
  if (status === 'ACTIVE') return 'text-[#228B22] dark:text-[#4ade80] font-medium';
  if (status === 'ON_LEAVE') return 'text-[#FF6347] dark:text-[#FF8A75] font-medium';
  if (status === 'SUSPENDED') return 'text-amber-700 dark:text-amber-400 font-medium';
  return 'text-slate-500 dark:text-slate-400 font-medium';
}

function getInitials(name: string): string {
  const parts = name
    .replace(/^(Dr\.|Mr\.|Mrs\.|Ms\.|Prof\.)\s+/i, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function CopyButton({
  value,
  label,
  copiedKey,
  copyKey,
  onCopy,
}: {
  value: string;
  label: string;
  copiedKey: string | null;
  copyKey: string;
  onCopy: (key: string, value: string) => void;
}) {
  const copied = copiedKey === copyKey;
  return (
    <button
      type="button"
      onClick={() => onCopy(copyKey, value)}
      aria-label={copied ? `${label} copied` : `Copy ${label}`}
      title={copied ? 'Copied' : `Copy ${label}`}
      className="inline-flex items-center justify-center p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
    >
      {copied ? (
        <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80]" />
      ) : (
        <Copy className="w-3.5 h-3.5" />
      )}
    </button>
  );
}

const EMPTY_MEDICAL: MedicalSummaryResponse = {
  medicalNotes: null,
  history: [],
  leaves: [],
};

export function StaffDetailPage({ staffId }: { staffId: string }) {
  const { user, activeContext, activeRoleKey, serverContext, contexts, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [staff, setStaff] = useState<StaffDetailRecord | null>(null);
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [subjects, setSubjects] = useState<SubjectRecord[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYearRecord[]>([]);
  const [medical, setMedical] = useState<MedicalSummaryResponse>(EMPTY_MEDICAL);
  const [medicalLoading, setMedicalLoading] = useState(false);
  const [activity, setActivity] = useState<StudentActivityItem[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeTab, setActiveTabState] = useState<StaffDetailTab>(readInitialTab);

  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState({
    fullName: '',
    phone: '',
    department: '',
    designation: '',
    employmentType: 'PERMANENT' as EmploymentType,
    status: 'ACTIVE' as StaffStatus,
    medicalNotes: '',
  });

  const [assignFormOpen, setAssignFormOpen] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [removingAssignmentId, setRemovingAssignmentId] = useState<string | null>(null);
  const [assignForm, setAssignForm] = useState({
    academicYearId: '',
    classId: '',
    subjectId: '',
    roleType: 'CLASS_TEACHER' as TeacherAssignmentRole,
  });

  const [statusTarget, setStatusTarget] = useState<'ACTIVE' | 'SUSPENDED' | 'INACTIVE' | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const setActiveTab = useCallback((tab: StaffDetailTab) => {
    setActiveTabState(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (tab === 'overview') {
        url.searchParams.delete('tab');
      } else {
        url.searchParams.set('tab', tab);
      }
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, []);

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const isDevRoleOverride = Boolean(serverContext?.isDevRoleOverride);
  const canManage = isPlatformAdmin || !activeContext || hasPermission('staff.manage');

  const canRestore = useMemo(() => {
    if (isPlatformAdmin) return true;
    const orgId = staff?.organizationId ?? activeContext?.organizationId;
    if (!orgId) return false;
    if (isDevRoleOverride) {
      return (
        activeContext?.scope === 'ORGANIZATION' &&
        (activeRoleKey === 'organization_admin' ||
          activeContext.roleKeys.includes('organization_admin') ||
          Boolean(serverContext?.roleKeys.includes('organization_admin')))
      );
    }
    return contexts.some(
      (c) =>
        c.organizationId === orgId &&
        c.scope === 'ORGANIZATION' &&
        c.roleKeys.includes('organization_admin')
    );
  }, [
    isPlatformAdmin,
    isDevRoleOverride,
    staff?.organizationId,
    activeContext,
    activeRoleKey,
    serverContext,
    contexts,
  ]);

  const verificationPolicy = useContactVerificationPolicy();
  const editPhoneOtp = useContactOtpVerification({
    kind: 'phone',
    value: editForm.phone,
    contextLabel: editForm.fullName.trim() || staff?.fullName || undefined,
    checkUnique: false,
    enabled: isEditing && Boolean(staff) && !staff?.deletedAt && canManage,
    onNotify: notify,
  });
  const originalPhoneNorm = (staff?.phone ?? '').trim().replace(/\s+/g, '');
  const editPhoneUnchanged =
    Boolean(originalPhoneNorm) && editForm.phone.trim().replace(/\s+/g, '') === originalPhoneNorm;
  const editPhoneAlreadyVerified = editPhoneUnchanged && Boolean(staff?.phoneVerifiedAt);

  const hydrateEditForm = useCallback((record: StaffDetailRecord) => {
    setEditForm({
      fullName: record.fullName,
      phone: record.phone ?? '',
      department: record.department ?? '',
      designation: record.designation,
      employmentType: record.employmentType,
      status: record.status,
      medicalNotes: record.medicalNotes ?? '',
    });
  }, []);

  const loadActivity = useCallback(async (id: string) => {
    setActivityLoading(true);
    try {
      const res = await apiFetch<{ items: StudentActivityItem[] }>(`/staff/${id}/activity`);
      setActivity(res.items ?? []);
    } catch {
      setActivity([]);
    } finally {
      setActivityLoading(false);
    }
  }, []);

  const loadMedical = useCallback(async (id: string, fallbackNotes: string | null) => {
    setMedicalLoading(true);
    try {
      const res = await apiFetch<MedicalSummaryResponse>(`/staff/${id}/medical`);
      setMedical({
        medicalNotes: res.medicalNotes ?? null,
        history: res.history ?? [],
        leaves: res.leaves ?? [],
      });
    } catch {
      setMedical({
        medicalNotes: fallbackNotes,
        history: [],
        leaves: [],
      });
    } finally {
      setMedicalLoading(false);
    }
  }, []);

  const loadStaff = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ staff: StaffDetailRecord }>(`/staff/${staffId}`);
      setStaff(res.staff);
      hydrateEditForm(res.staff);
      const acadRes = await apiFetch<{
        classes: ClassRecord[];
        subjects: SubjectRecord[];
        academicYears: AcademicYearRecord[];
      }>(`/schools/${res.staff.schoolId}/academics`).catch(() => ({
        classes: [] as ClassRecord[],
        subjects: [] as SubjectRecord[],
        academicYears: [] as AcademicYearRecord[],
      }));
      setClasses(acadRes.classes);
      setSubjects(acadRes.subjects);
      setAcademicYears(acadRes.academicYears);

      const currentYear =
        acadRes.academicYears.find((y) => y.isCurrent) ?? acadRes.academicYears[0];
      const campusClasses = acadRes.classes.filter((c) => c.campusId === res.staff.campusId);
      setAssignForm({
        academicYearId: currentYear?.id ?? '',
        classId: campusClasses[0]?.id ?? acadRes.classes[0]?.id ?? '',
        subjectId: acadRes.subjects[0]?.id ?? '',
        roleType: 'CLASS_TEACHER',
      });
      void loadActivity(res.staff.id);
      void loadMedical(res.staff.id, res.staff.medicalNotes ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load staff profile.');
      setStaff(null);
    } finally {
      setLoading(false);
    }
  }, [staffId, hydrateEditForm, loadActivity, loadMedical]);

  useEffect(() => {
    void loadStaff();
  }, [loadStaff]);

  const handleCopy = (key: string, value: string) => {
    void navigator.clipboard?.writeText(value).then(() => {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    });
  };

  const isArchived = Boolean(staff?.deletedAt);
  const effectiveCanManage = canManage && !isArchived;

  const availableClasses = useMemo(() => {
    if (!staff) return classes;
    const campusSpecific = classes.filter((c) => c.campusId === staff.campusId);
    return campusSpecific.length > 0 ? campusSpecific : classes;
  }, [classes, staff]);

  const classTeacherCount = staff
    ? staff.assignments.filter((a) => a.roleType === 'CLASS_TEACHER').length
    : 0;
  const subjectTeacherCount = staff
    ? staff.assignments.filter((a) => a.roleType === 'SUBJECT_TEACHER').length
    : 0;

  const medicalSummary = useMemo(() => summarizeMedical(medical), [medical]);

  const handleUpdateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staff || staff.deletedAt) return;
    if (
      verificationPolicy.requirePhone &&
      editForm.phone.trim() &&
      !editPhoneAlreadyVerified &&
      !editPhoneOtp.verified
    ) {
      notify('error', 'Please verify the updated phone number before saving.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{ staff: StaffDetailRecord }>(`/staff/${staff.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: editForm.fullName.trim(),
          phone: editForm.phone.trim() || null,
          department: editForm.department.trim() || null,
          designation: editForm.designation.trim(),
          employmentType: editForm.employmentType,
          status: editForm.status,
          medicalNotes: editForm.medicalNotes.trim() || null,
          ...(!editPhoneAlreadyVerified && editPhoneOtp.verificationToken
            ? { phoneVerificationToken: editPhoneOtp.verificationToken }
            : {}),
        }),
      });
      const updated = {
        ...res.staff,
        schoolName: staff.schoolName,
        organizationName: staff.organizationName,
      };
      setStaff(updated);
      setMedical((prev) => ({ ...prev, medicalNotes: updated.medicalNotes ?? null }));
      hydrateEditForm(updated);
      editPhoneOtp.reset();
      setIsEditing(false);
      void loadActivity(staff.id);
      notify('success', 'Staff profile updated.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update staff profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleAssignTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staff) return;
    setAssigning(true);
    try {
      const res = await apiFetch<{ staff: StaffDetailRecord }>(`/staff/${staff.id}/assignments`, {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: assignForm.academicYearId,
          classId: assignForm.classId,
          roleType: assignForm.roleType,
          ...(assignForm.roleType === 'SUBJECT_TEACHER' && assignForm.subjectId
            ? { subjectId: assignForm.subjectId }
            : {}),
        }),
      });
      setStaff((prev) => ({
        ...res.staff,
        schoolName: prev?.schoolName,
        organizationName: prev?.organizationName,
      }));
      setAssignFormOpen(false);
      void loadActivity(staff.id);
      notify('success', 'Teacher assigned successfully.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to assign teacher.');
    } finally {
      setAssigning(false);
    }
  };

  const handleRemoveAssignment = async (assignmentId: string) => {
    if (!staff) return;
    setRemovingAssignmentId(assignmentId);
    try {
      const res = await apiFetch<{ staff: StaffDetailRecord }>(
        `/staff/${staff.id}/assignments/${assignmentId}`,
        { method: 'DELETE' }
      );
      setStaff((prev) => ({
        ...res.staff,
        schoolName: prev?.schoolName,
        organizationName: prev?.organizationName,
      }));
      void loadActivity(staff.id);
      notify('success', 'Assignment removed.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to remove assignment.');
    } finally {
      setRemovingAssignmentId(null);
    }
  };

  const handleConfirmStatus = async (reason?: string) => {
    if (!staff || !statusTarget) return;
    setUpdatingStatus(true);
    try {
      const res = await apiFetch<{ staff: StaffDetailRecord }>(`/staff/${staff.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: statusTarget,
          ...(statusTarget !== 'ACTIVE' && reason ? { reason } : {}),
        }),
      });
      const updated = {
        ...res.staff,
        schoolName: staff.schoolName,
        organizationName: staff.organizationName,
      };
      setStaff(updated);
      hydrateEditForm(updated);
      void loadActivity(staff.id);
      notify(
        'success',
        statusTarget === 'SUSPENDED'
          ? `${staff.fullName} suspended.`
          : statusTarget === 'INACTIVE'
            ? `${staff.fullName} deactivated.`
            : `${staff.fullName} activated.`
      );
      setStatusTarget(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update staff status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleArchiveConfirm = async (reason?: string) => {
    if (!staff) return;
    setArchiving(true);
    try {
      await apiFetch(`/staff/${staff.id}`, {
        method: 'DELETE',
        body: JSON.stringify(reason ? { reason } : {}),
      });
      notify('success', `${staff.fullName} archived.`);
      setArchiveOpen(false);
      navigate('/app/staff');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to archive staff profile.');
    } finally {
      setArchiving(false);
    }
  };

  const handleRestoreConfirm = async () => {
    if (!staff) return;
    setRestoring(true);
    try {
      const res = await apiFetch<{ staff: StaffDetailRecord }>(`/staff/${staff.id}/restore`, {
        method: 'POST',
      });
      const updated = {
        ...res.staff,
        schoolName: staff.schoolName,
        organizationName: staff.organizationName,
      };
      setStaff(updated);
      hydrateEditForm(updated);
      setRestoreOpen(false);
      void loadActivity(staff.id);
      notify('success', `${staff.fullName} reactivated.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to reactivate staff profile.');
    } finally {
      setRestoring(false);
    }
  };

  const tabs: Array<{ id: StaffDetailTab; label: string; count?: number }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'assignments', label: 'Assignments', count: staff?.assignments.length ?? 0 },
    { id: 'medical', label: 'Medical', count: medical.history.length },
    { id: 'leave', label: 'Sick Off & Leave', count: medical.leaves.length },
    { id: 'activity', label: 'Activity', count: activity.length },
  ];

  return (
    <AppShell title="Staff Details" flushTop>
      {loading ? (
        <div className="px-4 sm:px-5 lg:px-6 pt-4 space-y-6 animate-pulse">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-900">
            <div className="h-28 bg-[#1B6E1B]/25 dark:bg-[#143d1d]/60" />
            <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-slate-200 dark:border-slate-800">
              {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                <div key={idx} className="p-4">
                  <div className="h-2.5 w-16 rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="mt-2 h-4 w-28 rounded bg-slate-200 dark:bg-slate-800" />
                </div>
              ))}
            </div>
            <div className="h-11 border-t border-slate-200 dark:border-slate-800" />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
            <div className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
          </div>
        </div>
      ) : error || !staff ? (
        <div className="px-4 sm:px-5 lg:px-6 pt-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
            <Briefcase className="w-8 h-8 text-slate-400 mx-auto" />
            <h2 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Staff profile unavailable
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              {error ?? 'This staff profile could not be found or is outside your current scope.'}
            </p>
            <button
              type="button"
              onClick={() => navigate('/app/staff')}
              className="mt-5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors"
            >
              Return to Staff
            </button>
          </div>
        </div>
      ) : (
        <div className="px-4 sm:px-5 lg:px-6 pt-4 space-y-6">
          {/* Upper Section: Unified Identity Banner, Comprehensive Details Grid & Tab Bar */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            {/* Hero Banner */}
            <div className="px-5 sm:px-6 py-4 sm:py-5 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229]">
              <div className="mb-3 flex items-center gap-2 text-xs text-emerald-100/85">
                <button
                  type="button"
                  onClick={() => navigate('/app/staff')}
                  className="inline-flex items-center gap-1 font-medium text-white/95 hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Staff</span>
                </button>
                <span aria-hidden="true" className="text-emerald-200/60">
                  /
                </span>
                <span className="text-emerald-100/90 truncate">{staff.fullName}</span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-14 h-14 rounded-xl bg-white/95 dark:bg-slate-900 ring-1 ring-white/25 flex items-center justify-center shrink-0">
                    <span className="font-display text-lg font-bold text-[#1B6E1B] dark:text-[#4ade80]">
                      {getInitials(staff.fullName)}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white truncate">
                      {staff.fullName}
                    </h2>
                    <p className="mt-1 text-xs text-emerald-100/90 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-mono tabular-nums">{staff.staffNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span>{staff.designation}</span>
                      {staff.department && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{staff.department}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{staff.deletedAt ? 'Archived' : STATUS_LABEL[staff.status]}</span>
                      {staff.campusName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{staff.campusName}</span>
                        </>
                      )}
                      {staff.schoolName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{staff.schoolName}</span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {isArchived ? (
                    canRestore && (
                      <button
                        type="button"
                        onClick={() => setRestoreOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-white text-[#1B6E1B] hover:bg-emerald-50 transition-colors whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reactivate</span>
                      </button>
                    )
                  ) : (
                    <>
                      {effectiveCanManage && (
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditing) {
                              hydrateEditForm(staff);
                              editPhoneOtp.reset();
                              setIsEditing(false);
                            } else {
                              setActiveTab('overview');
                              setIsEditing(true);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-white text-[#1B6E1B] hover:bg-emerald-50 transition-colors whitespace-nowrap shrink-0"
                        >
                          {isEditing ? (
                            <X className="w-3.5 h-3.5" />
                          ) : (
                            <Pencil className="w-3.5 h-3.5" />
                          )}
                          <span>{isEditing ? 'Cancel edit' : 'Edit profile'}</span>
                        </button>
                      )}
                      {effectiveCanManage &&
                        (staff.status === 'SUSPENDED' || staff.status === 'INACTIVE') && (
                          <button
                            type="button"
                            onClick={() => setStatusTarget('ACTIVE')}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 text-white transition-colors whitespace-nowrap shrink-0"
                          >
                            <Power className="w-3.5 h-3.5" />
                            <span>Activate</span>
                          </button>
                        )}
                      {effectiveCanManage && staff.status !== 'SUSPENDED' && (
                        <button
                          type="button"
                          onClick={() => setStatusTarget('SUSPENDED')}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 text-white transition-colors whitespace-nowrap shrink-0"
                        >
                          <PauseCircle className="w-3.5 h-3.5" />
                          <span>Suspend</span>
                        </button>
                      )}
                      {effectiveCanManage && staff.status !== 'INACTIVE' && (
                        <button
                          type="button"
                          onClick={() => setStatusTarget('INACTIVE')}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 text-white transition-colors whitespace-nowrap shrink-0"
                        >
                          <PowerOff className="w-3.5 h-3.5" />
                          <span>Deactivate</span>
                        </button>
                      )}
                      {effectiveCanManage && (
                        <button
                          type="button"
                          onClick={() => setArchiveOpen(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-red-200/40 bg-red-500/20 hover:bg-red-500/30 text-white transition-colors whitespace-nowrap shrink-0"
                        >
                          <Archive className="w-3.5 h-3.5" />
                          <span>Archive</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Comprehensive Staff Details Grid */}
            <dl className="grid grid-cols-2 lg:grid-cols-4 border-b border-slate-200 dark:border-slate-800">
              <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800/80 lg:border-b-0">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Staff number
                </dt>
                <dd className="mt-1 flex items-center gap-1 font-mono text-sm font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  <span className="truncate">{staff.staffNumber}</span>
                  <CopyButton
                    value={staff.staffNumber}
                    label="staff number"
                    copiedKey={copiedKey}
                    copyKey="upper-staff-no"
                    onCopy={handleCopy}
                  />
                </dd>
              </div>

              <div className="px-5 py-3.5 border-l border-b border-slate-100 dark:border-slate-800/80 lg:border-b-0">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Designation
                </dt>
                <dd className="mt-1 text-sm text-slate-900 dark:text-slate-100 truncate">
                  {staff.designation}
                </dd>
              </div>

              <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800/80 lg:border-l lg:border-b-0">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Department
                </dt>
                <dd className="mt-1 text-sm text-slate-900 dark:text-slate-100 truncate">
                  {staff.department ?? 'General faculty'}
                </dd>
              </div>

              <div className="px-5 py-3.5 border-l border-b border-slate-100 dark:border-slate-800/80 lg:border-b-0">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Employment type
                </dt>
                <dd className="mt-1 text-sm text-slate-900 dark:text-slate-100">
                  {EMPLOYMENT_LABEL[staff.employmentType]}
                </dd>
              </div>

              <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800/80 lg:border-b-0 lg:border-t lg:border-slate-100 lg:dark:border-slate-800/80">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Campus & status
                </dt>
                <dd className="mt-1 text-sm truncate">
                  <span className={statusTextClass(staff.status)}>
                    {staff.deletedAt ? 'Archived' : STATUS_LABEL[staff.status]}
                  </span>
                  {staff.campusName && (
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {' '}
                      · {staff.campusName}
                    </span>
                  )}
                </dd>
              </div>

              <div className="px-5 py-3.5 border-l border-b border-slate-100 dark:border-slate-800/80 lg:border-b-0 lg:border-t lg:border-slate-100 lg:dark:border-slate-800/80">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Email
                </dt>
                <dd className="mt-1 flex items-center gap-1 text-sm text-slate-900 dark:text-slate-100 min-w-0">
                  <span className="truncate">{staff.email}</span>
                  {staff.emailVerifiedAt && (
                    <VerifiedBadgeIcon
                      label="Verified email"
                      verifiedAt={staff.emailVerifiedAt}
                      className="w-3.5 h-3.5 shrink-0"
                    />
                  )}
                  <CopyButton
                    value={staff.email}
                    label="email"
                    copiedKey={copiedKey}
                    copyKey="upper-email"
                    onCopy={handleCopy}
                  />
                </dd>
              </div>

              <div className="px-5 py-3.5 lg:border-l lg:border-t border-slate-100 dark:border-slate-800/80">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Phone
                </dt>
                <dd className="mt-1 flex items-center gap-1 text-sm text-slate-900 dark:text-slate-100">
                  {staff.phone ? (
                    <>
                      <span className="font-mono tabular-nums truncate">{staff.phone}</span>
                      {staff.phoneVerifiedAt && (
                        <VerifiedBadgeIcon
                          label="Verified phone"
                          verifiedAt={staff.phoneVerifiedAt}
                          className="w-3.5 h-3.5 shrink-0"
                        />
                      )}
                      <CopyButton
                        value={staff.phone}
                        label="phone"
                        copiedKey={copiedKey}
                        copyKey="upper-phone"
                        onCopy={handleCopy}
                      />
                    </>
                  ) : (
                    <span className="text-slate-500 dark:text-slate-400">Not provided</span>
                  )}
                </dd>
              </div>

              <div className="px-5 py-3.5 border-l lg:border-t border-slate-100 dark:border-slate-800/80">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Teaching assignments
                </dt>
                <dd className="mt-1 text-sm truncate">
                  <button
                    type="button"
                    onClick={() => setActiveTab('assignments')}
                    className="text-left text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] transition-colors truncate max-w-full"
                  >
                    <span className="font-mono font-medium tabular-nums">
                      {staff.assignments.length}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 ml-1">
                      active
                    </span>
                    {staff.assignments.length > 0 && (
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                        {classTeacherCount} class · {subjectTeacherCount} subject
                      </span>
                    )}
                  </button>
                </dd>
              </div>
            </dl>

            {/* Primary Navigation Tabs */}
            <nav
              aria-label="Staff record sections"
              role="tablist"
              className="flex items-center gap-1 px-3 sm:px-5 overflow-x-auto bg-white dark:bg-slate-900"
            >
              {tabs.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative px-3 py-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                      isActive
                        ? 'border-[#228B22] dark:border-[#4ade80] text-[#1B6E1B] dark:text-[#4ade80]'
                        : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {typeof tab.count === 'number' && tab.count > 0 && (
                      <span className="ml-1.5 font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </section>

          {/* Tab Panels */}
          <div role="tabpanel">
            {activeTab === 'overview' && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
                <div className="lg:col-span-2 space-y-6">
                  {/* Editable Profile Details */}
                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                      <div>
                        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Staff Profile
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          Role, department, employment contract, and contact information
                        </p>
                      </div>
                      {effectiveCanManage && !isEditing && (
                        <button
                          type="button"
                          onClick={() => setIsEditing(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                      )}
                    </div>

                    {isEditing ? (
                      <form onSubmit={handleUpdateStaff} className="p-5 space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <FormFieldLabel htmlFor="st-name" label="Full name" required />
                            <input
                              id="st-name"
                              type="text"
                              required
                              value={editForm.fullName}
                              onChange={(e) =>
                                setEditForm((f) => ({ ...f, fullName: e.target.value }))
                              }
                              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                            />
                          </div>
                          <div>
                            <FormFieldLabel htmlFor="st-designation" label="Designation" required />
                            <input
                              id="st-designation"
                              type="text"
                              required
                              value={editForm.designation}
                              onChange={(e) =>
                                setEditForm((f) => ({ ...f, designation: e.target.value }))
                              }
                              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          <div>
                            <FormFieldLabel htmlFor="st-dept" label="Department" optional />
                            <input
                              id="st-dept"
                              type="text"
                              value={editForm.department}
                              onChange={(e) =>
                                setEditForm((f) => ({ ...f, department: e.target.value }))
                              }
                              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                            />
                          </div>
                          <div>
                            <FormFieldLabel htmlFor="st-emp" label="Employment type" required />
                            <select
                              id="st-emp"
                              value={editForm.employmentType}
                              onChange={(e) =>
                                setEditForm((f) => ({
                                  ...f,
                                  employmentType: e.target.value as EmploymentType,
                                }))
                              }
                              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                            >
                              {(Object.keys(EMPLOYMENT_LABEL) as EmploymentType[]).map((key) => (
                                <option key={key} value={key}>
                                  {EMPLOYMENT_LABEL[key]}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <FormFieldLabel htmlFor="st-status" label="Status" required />
                            <select
                              id="st-status"
                              value={editForm.status}
                              onChange={(e) =>
                                setEditForm((f) => ({
                                  ...f,
                                  status: e.target.value as StaffStatus,
                                }))
                              }
                              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                            >
                              {(Object.keys(STATUS_LABEL) as StaffStatus[]).map((key) => (
                                <option key={key} value={key}>
                                  {STATUS_LABEL[key]}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <VerifiedContactField
                          id="st-phone"
                          label="Phone number"
                          type="tel"
                          placeholder="+254 712 345 678"
                          maxLength={24}
                          required={false}
                          showVerify={
                            verificationPolicy.requirePhone &&
                            Boolean(editForm.phone.trim()) &&
                            !editPhoneAlreadyVerified
                          }
                          canVerify={editPhoneOtp.canVerify}
                          verified={editPhoneAlreadyVerified || editPhoneOtp.verified}
                          otpSent={editPhoneOtp.otpSent}
                          otp={editPhoneOtp.otp}
                          otpSending={editPhoneOtp.otpSending}
                          otpVerifying={editPhoneOtp.otpVerifying}
                          otpError={editPhoneOtp.otpError}
                          otpPreview={editPhoneOtp.otpPreview}
                          previewHint="Use preview code for testing"
                          cooldownRemaining={editPhoneOtp.cooldownRemaining}
                          checking={editPhoneOtp.checking}
                          availabilityError={editPhoneOtp.availabilityError}
                          otpAriaLabel="Staff phone verification code"
                          verifiedLabel="Phone verified"
                          value={editForm.phone}
                          onChange={(val) => setEditForm((f) => ({ ...f, phone: val }))}
                          onSendOtp={editPhoneOtp.sendOtp}
                          onOtpChange={editPhoneOtp.setOtp}
                          onConfirmOtp={editPhoneOtp.confirmOtp}
                        />

                        <div>
                          <FormFieldLabel
                            htmlFor="st-medical"
                            label="Medical & support notes"
                            optional
                          />
                          <textarea
                            id="st-medical"
                            rows={3}
                            maxLength={2000}
                            value={editForm.medicalNotes}
                            onChange={(e) =>
                              setEditForm((f) => ({ ...f, medicalNotes: e.target.value }))
                            }
                            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                            placeholder="Allergies, accessibility considerations, or emergency guidance..."
                          />
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <button
                            type="button"
                            onClick={() => {
                              hydrateEditForm(staff);
                              editPhoneOtp.reset();
                              setIsEditing(false);
                            }}
                            className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={saving}
                            className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60"
                          >
                            {saving ? 'Saving…' : 'Save changes'}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <dl className="grid grid-cols-1 sm:grid-cols-2">
                        {[
                          { label: 'Full name', value: staff.fullName },
                          { label: 'Designation', value: staff.designation },
                          { label: 'Department', value: staff.department ?? 'Not assigned' },
                          { label: 'Employment type', value: EMPLOYMENT_LABEL[staff.employmentType] },
                          { label: 'School', value: staff.schoolName ?? '—' },
                          { label: 'Campus', value: staff.campusName ?? '—' },
                          { label: 'Email', value: staff.email },
                          {
                            label: 'Status',
                            value: staff.deletedAt ? 'Archived' : STATUS_LABEL[staff.status],
                            className: statusTextClass(staff.status),
                          },
                        ].map((item, idx) => (
                          <div
                            key={item.label}
                            className={`px-5 py-3.5 ${
                              idx >= 1
                                ? 'border-t border-slate-100 dark:border-slate-800/80 sm:border-t-0'
                                : ''
                            } ${
                              idx >= 2
                                ? 'sm:border-t sm:border-slate-100 sm:dark:border-slate-800/80'
                                : ''
                            } ${
                              idx % 2 === 1
                                ? 'sm:border-l sm:border-slate-100 sm:dark:border-slate-800/80'
                                : ''
                            }`}
                          >
                            <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              {item.label}
                            </dt>
                            <dd
                              className={`mt-1 text-sm text-slate-900 dark:text-slate-100 break-words ${
                                item.className ?? ''
                              }`}
                            >
                              {item.value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </section>

                  {/* Teaching Assignments Snapshot */}
                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Teaching Assignments
                      </h3>
                      <button
                        type="button"
                        onClick={() => setActiveTab('assignments')}
                        className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap"
                      >
                        Manage all
                      </button>
                    </div>
                    {staff.assignments.length === 0 ? (
                      <p className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400">
                        No active class or subject assignments yet.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {staff.assignments.slice(0, 4).map((a) => (
                          <div
                            key={a.id}
                            className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                                {a.className ?? 'Class'}
                                {a.subjectName ? ` · ${a.subjectName}` : ''}
                              </p>
                              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                {a.roleType === 'CLASS_TEACHER'
                                  ? 'Class Teacher'
                                  : 'Subject Teacher'}
                                {a.academicYearName ? ` · ${a.academicYearName}` : ''}
                              </p>
                            </div>
                            {a.campusName && (
                              <span className="text-xs text-slate-500 dark:text-slate-400">
                                {a.campusName}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>

                {/* Right Rail */}
                <aside className="space-y-6">
                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <HeartPulse className="w-4 h-4 text-slate-400 shrink-0" />
                        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          Medical & Support Notes
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('medical')}
                        className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap shrink-0"
                      >
                        Open medical
                      </button>
                    </div>
                    <div className="px-5 py-4 space-y-3">
                      <div className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                        {medical.medicalNotes || staff.medicalNotes ? (
                          <p className="whitespace-pre-wrap">
                            {medical.medicalNotes ?? staff.medicalNotes}
                          </p>
                        ) : (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            No medical or support notes recorded for this staff member.
                          </p>
                        )}
                      </div>
                      <dl className="pt-3 border-t border-slate-100 dark:border-slate-800/80 grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <dt className="text-slate-500 dark:text-slate-400">History entries</dt>
                          <dd className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                            {medicalSummary.historyTotal}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-slate-500 dark:text-slate-400">Active leave</dt>
                          <dd className="mt-0.5">
                            <button
                              type="button"
                              onClick={() => setActiveTab('leave')}
                              className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] transition-colors"
                            >
                              {medicalSummary.activeLeavesCount}
                              <span className="font-sans font-normal text-slate-500 dark:text-slate-400 ml-1">
                                ({medical.leaves.length} total)
                              </span>
                            </button>
                          </dd>
                        </div>
                      </dl>
                    </div>
                  </section>

                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Record Summary
                      </h3>
                    </div>
                    <dl className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                      {staff.schoolName && (
                        <div className="px-5 py-3 flex items-center justify-between gap-3">
                          <dt className="text-slate-500 dark:text-slate-400">School</dt>
                          <dd className="font-medium text-slate-900 dark:text-slate-100 text-right truncate">
                            {staff.schoolName}
                          </dd>
                        </div>
                      )}
                      {staff.organizationName && (
                        <div className="px-5 py-3 flex items-center justify-between gap-3">
                          <dt className="text-slate-500 dark:text-slate-400">Organization</dt>
                          <dd className="text-slate-700 dark:text-slate-300 text-right truncate">
                            {staff.organizationName}
                          </dd>
                        </div>
                      )}
                      <div className="px-5 py-3 flex items-center justify-between gap-3">
                        <dt className="text-slate-500 dark:text-slate-400">Created</dt>
                        <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300 text-right">
                          {formatDateTime(staff.createdAt)}
                        </dd>
                      </div>
                      <div className="px-5 py-3 flex items-center justify-between gap-3">
                        <dt className="text-slate-500 dark:text-slate-400">Updated</dt>
                        <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300 text-right">
                          {formatDateTime(staff.updatedAt)}
                        </dd>
                      </div>
                      {staff.deletedAt && (
                        <div className="px-5 py-3 flex items-center justify-between gap-3">
                          <dt className="text-red-600 dark:text-red-400">Archived</dt>
                          <dd className="font-mono tabular-nums text-red-600 dark:text-red-400 text-right">
                            {formatDateTime(staff.deletedAt)}
                          </dd>
                        </div>
                      )}
                    </dl>
                  </section>

                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Quick Actions
                      </h3>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                      <button
                        type="button"
                        onClick={() => navigate('/app/academics')}
                        className="w-full px-5 py-3 flex items-center justify-between gap-2 text-left text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                      >
                        <span>Open school Academics</span>
                        <BookOpen className="w-3.5 h-3.5 text-slate-400" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('activity')}
                        className="w-full px-5 py-3 flex items-center justify-between gap-2 text-left text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                      >
                        <span>Inspect Activity & Audit Trail</span>
                        <span className="font-mono tabular-nums text-slate-400">
                          {activity.length}
                        </span>
                      </button>
                    </div>
                  </section>
                </aside>
              </div>
            )}

            {activeTab === 'assignments' && (
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Teaching Assignments
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {staff.assignments.length === 0
                        ? 'No class or subject assignments yet'
                        : `${classTeacherCount} class teacher · ${subjectTeacherCount} subject teacher`}
                    </p>
                  </div>
                  {effectiveCanManage &&
                    availableClasses.length > 0 &&
                    academicYears.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setAssignFormOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/5 transition-colors whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Assign teacher</span>
                      </button>
                    )}
                </div>

                {staff.assignments.length === 0 ? (
                  <p className="px-5 py-10 text-sm text-slate-500 dark:text-slate-400 text-center">
                    No active class or subject assignments for this staff member.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {staff.assignments.map((a) => (
                      <div
                        key={a.id}
                        className="px-5 py-4 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                            {a.className ?? 'Class'}
                            {a.subjectName ? ` · ${a.subjectName}` : ''}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {a.roleType === 'CLASS_TEACHER' ? 'Class Teacher' : 'Subject Teacher'}
                            {a.academicYearName ? ` · ${a.academicYearName}` : ''}
                            {a.campusName ? ` · ${a.campusName}` : ''}
                          </p>
                        </div>
                        {effectiveCanManage && (
                          <button
                            type="button"
                            disabled={removingAssignmentId === a.id}
                            onClick={() => void handleRemoveAssignment(a.id)}
                            aria-label="Remove assignment"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>
                              {removingAssignmentId === a.id ? 'Removing…' : 'Remove'}
                            </span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {activeTab === 'medical' && (
              <MedicalTabPanel
                subjectType="STAFF"
                subjectId={staff.id}
                subjectName={staff.fullName}
                medical={medical}
                loading={medicalLoading}
                canEdit={effectiveCanManage}
                sections="medical"
                onMedicalChange={(next) => {
                  setMedical(next);
                  setStaff((prev) =>
                    prev ? { ...prev, medicalNotes: next.medicalNotes } : prev
                  );
                  setEditForm((prev) => ({
                    ...prev,
                    medicalNotes: next.medicalNotes ?? '',
                  }));
                }}
                onActivityChanged={() => void loadActivity(staff.id)}
              />
            )}

            {activeTab === 'leave' && (
              <MedicalTabPanel
                subjectType="STAFF"
                subjectId={staff.id}
                subjectName={staff.fullName}
                medical={medical}
                loading={medicalLoading}
                canEdit={effectiveCanManage}
                sections="leave"
                onMedicalChange={(next) => {
                  setMedical(next);
                  setStaff((prev) =>
                    prev ? { ...prev, medicalNotes: next.medicalNotes } : prev
                  );
                  setEditForm((prev) => ({
                    ...prev,
                    medicalNotes: next.medicalNotes ?? '',
                  }));
                }}
                onActivityChanged={() => void loadActivity(staff.id)}
              />
            )}

            {activeTab === 'activity' && (
              <ActivityTabPanel items={activity} loading={activityLoading} variant="staff" />
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={archiveOpen}
        title={`Archive ${staff?.fullName ?? 'staff member'}?`}
        description="This soft-deletes the staff profile and ends active class/subject assignments while preserving audit history."
        confirmLabel="Archive"
        destructive
        showReason
        reasonLabel="Reason for archiving"
        reasonPlaceholder="Provide the reason for archiving this staff profile..."
        busy={archiving}
        onCancel={() => setArchiveOpen(false)}
        onConfirm={handleArchiveConfirm}
      />

      <ConfirmDialog
        open={restoreOpen}
        title={`Reactivate ${staff?.fullName ?? 'staff member'}?`}
        description="This restores the staff profile to active directories with status set to Active. Previous class and subject assignments remain ended and can be reassigned."
        confirmLabel="Reactivate staff"
        busy={restoring}
        onCancel={() => setRestoreOpen(false)}
        onConfirm={handleRestoreConfirm}
      />

      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={
          statusTarget === 'SUSPENDED'
            ? `Suspend ${staff?.fullName ?? 'staff member'}?`
            : statusTarget === 'INACTIVE'
              ? `Deactivate ${staff?.fullName ?? 'staff member'}?`
              : `Activate ${staff?.fullName ?? 'staff member'}?`
        }
        description={
          statusTarget === 'SUSPENDED'
            ? 'The staff member will be marked as Suspended while keeping their profile and assignment history intact.'
            : statusTarget === 'INACTIVE'
              ? 'The staff member will be marked as Inactive while keeping their profile and history intact. You can reactivate them later.'
              : 'The staff member will be restored to Active status.'
        }
        confirmLabel={
          statusTarget === 'SUSPENDED'
            ? 'Suspend'
            : statusTarget === 'INACTIVE'
              ? 'Deactivate'
              : 'Activate'
        }
        destructive={statusTarget === 'INACTIVE'}
        showReason={statusTarget === 'SUSPENDED' || statusTarget === 'INACTIVE'}
        reasonLabel={
          statusTarget === 'SUSPENDED' ? 'Reason for suspension' : 'Reason for deactivation'
        }
        reasonPlaceholder={
          statusTarget === 'SUSPENDED'
            ? 'Provide the reason for suspending this staff member...'
            : 'Provide the reason for deactivating this staff member...'
        }
        busy={updatingStatus}
        onCancel={() => setStatusTarget(null)}
        onConfirm={handleConfirmStatus}
      />
      <FormModal
        open={assignFormOpen}
        title="Assign teacher"
        subtitle={staff?.fullName}
        maxWidthClass="max-w-lg"
        busy={assigning}
        onClose={() => setAssignFormOpen(false)}
      >
        <form onSubmit={handleAssignTeacher} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FormFieldLabel htmlFor="as-year" label="Academic year" required />
              <select
                id="as-year"
                required
                value={assignForm.academicYearId}
                onChange={(e) =>
                  setAssignForm((f) => ({ ...f, academicYearId: e.target.value }))
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {academicYears.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FormFieldLabel htmlFor="as-role" label="Role type" required />
              <select
                id="as-role"
                value={assignForm.roleType}
                onChange={(e) =>
                  setAssignForm((f) => ({
                    ...f,
                    roleType: e.target.value as TeacherAssignmentRole,
                  }))
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="CLASS_TEACHER">Class Teacher</option>
                <option value="SUBJECT_TEACHER">Subject Teacher</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FormFieldLabel htmlFor="as-class" label="Class / Stream" required />
              <select
                id="as-class"
                required
                value={assignForm.classId}
                onChange={(e) =>
                  setAssignForm((f) => ({ ...f, classId: e.target.value }))
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {availableClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            {assignForm.roleType === 'SUBJECT_TEACHER' && (
              <div>
                <FormFieldLabel htmlFor="as-subject" label="Subject" required />
                <select
                  id="as-subject"
                  required
                  value={assignForm.subjectId}
                  onChange={(e) =>
                    setAssignForm((f) => ({ ...f, subjectId: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={assigning}
              onClick={() => setAssignFormOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={assigning}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60"
            >
              {assigning ? 'Assigning…' : 'Save assignment'}
            </button>
          </div>
        </form>
      </FormModal>
    </AppShell>
  );
}
