import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  PauseCircle,
  Pencil,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  RotateCcw,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  AcademicYearRecord,
  CampusRecord,
  ClassRecord,
  EmploymentType,
  SchoolRecord,
  StaffStatus,
  StaffWithAssignments,
  SubjectRecord,
  TeacherAssignmentRole,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { DataTable, type ColumnDef, type ExportFormat } from '../components/DataTable.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { ICON_ACTION_CLASSES, IconActionButton } from '../components/IconActionButton.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { PageHeader, PAGE_HEADER_SELECT } from '../components/PageHeader.tsx';
import {
  StaffDetailModal,
  type StaffDetailRecord,
} from '../components/StaffDetailModal.tsx';
import {
  ComplianceAlertsPanel,
  StaffLeaveQueuePanel,
} from '../components/staff/ComplianceAndLeavePanels.tsx';
import {
  HrExitCasesPanel,
  HrPoliciesHolidaysAccrualPanel,
} from '../components/staff/HrLifecyclePanels.tsx';
import {
  QuickOnboardStaffModal,
  StaffAppraisalsPanel,
  StaffDisciplinaryPanel,
} from '../components/staff/HrPerformancePanels.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { VerifiedContactField } from '../components/VerifiedContactField.tsx';
import { apiFetch, apiFetchBlob, downloadBlob } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import {
  useContactOtpVerification,
  useContactVerificationPolicy,
} from '../lib/useContactVerification.ts';

function staffStatusClass(status: StaffStatus): string {
  if (status === 'ACTIVE') return 'text-[#228B22] dark:text-[#4ade80] font-medium';
  if (status === 'ON_LEAVE') return 'text-[#FF6347] dark:text-[#FF8A75] font-medium';
  if (status === 'SUSPENDED') return 'text-amber-700 dark:text-amber-400 font-medium';
  return 'text-slate-400 dark:text-slate-500 font-medium';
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

export function StaffPage() {
  const { user, activeContext, activeRoleKey, serverContext, contexts, hasPermission } = useAuth();
  const { search: routerSearch, navigate } = useRouter();
  const { notify } = useToast();

  const [schools, setSchools] = useState<SchoolRecord[]>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState('');
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);
  const [staffList, setStaffList] = useState<StaffDetailRecord[]>([]);
  const [archivedCount, setArchivedCount] = useState(0);
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [subjects, setSubjects] = useState<SubjectRecord[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYearRecord[]>([]);

  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | StaffStatus>(() => {
    try {
      const s = new URLSearchParams(window.location.search).get('status')?.toUpperCase();
      if (s === 'ACTIVE' || s === 'ON_LEAVE' || s === 'SUSPENDED' || s === 'INACTIVE') {
        return s;
      }
    } catch {
      // ignore invalid URL
    }
    return 'ALL';
  });
  const [campusFilter, setCampusFilter] = useState('ALL');
  const [archiveScope, setArchiveScope] = useState<'active' | 'archived' | 'all'>(() => {
    try {
      const a = new URLSearchParams(window.location.search).get('archive')?.toLowerCase();
      if (a === 'archived' || a === 'all') return a;
    } catch {
      // ignore invalid URL
    }
    return 'active';
  });

  type StaffViewTab =
    | 'directory'
    | 'alerts'
    | 'leaves'
    | 'policies'
    | 'appraisals'
    | 'disciplinary'
    | 'offboarding';

  const parseViewTab = (qs: string): StaffViewTab => {
    try {
      const t = new URLSearchParams(qs).get('tab')?.toLowerCase();
      if (
        t === 'alerts' ||
        t === 'leaves' ||
        t === 'policies' ||
        t === 'appraisals' ||
        t === 'disciplinary' ||
        t === 'offboarding'
      ) {
        return t;
      }
    } catch {
      // ignore invalid query string
    }
    return 'directory';
  };

  const [staffViewTab, setStaffViewTab] = useState<StaffViewTab>(() =>
    parseViewTab(typeof window !== 'undefined' ? window.location.search : '')
  );

  useEffect(() => {
    setStaffViewTab(parseViewTab(routerSearch));
  }, [routerSearch]);

  const handleSelectViewTab = (next: StaffViewTab) => {
    setStaffViewTab(next);
    const params = new URLSearchParams(window.location.search);
    if (next === 'directory') {
      params.delete('tab');
    } else {
      params.set('tab', next);
    }
    const qs = params.toString();
    navigate(qs ? `/app/staff/list?${qs}` : '/app/staff/list', true);
  };

  const [quickOnboardOpen, setQuickOnboardOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [selectedStaff, setSelectedStaff] = useState<StaffDetailRecord | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<StaffDetailRecord | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<StaffDetailRecord | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [statusTarget, setStatusTarget] = useState<{
    staff: StaffDetailRecord;
    nextStatus: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE';
  } | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const [createForm, setCreateForm] = useState({
    campusId: '',
    staffNumber: '',
    fullName: '',
    email: '',
    phone: '',
    department: '',
    designation: '',
    employmentType: 'PERMANENT' as EmploymentType,
  });
  const verificationPolicy = useContactVerificationPolicy();
  const staffEmailOtp = useContactOtpVerification({
    kind: 'email',
    value: createForm.email,
    contextLabel: createForm.fullName.trim() || undefined,
    enabled: addOpen,
    onNotify: notify,
  });
  const staffPhoneOtp = useContactOtpVerification({
    kind: 'phone',
    value: createForm.phone,
    contextLabel: createForm.fullName.trim() || undefined,
    checkUnique: false,
    enabled: addOpen,
    onNotify: notify,
  });

  const [editForm, setEditForm] = useState({
    fullName: '',
    phone: '',
    department: '',
    designation: '',
    employmentType: 'PERMANENT' as EmploymentType,
    status: 'ACTIVE' as StaffStatus,
  });

  const [assignForm, setAssignForm] = useState({
    academicYearId: '',
    classId: '',
    subjectId: '',
    roleType: 'CLASS_TEACHER' as TeacherAssignmentRole,
  });

  const activeOrganizationId = activeContext?.organizationId ?? null;
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const isPlatformAllMode = isPlatformAdmin && !activeOrganizationId;
  const isAllSchools = isPlatformAllMode && (!selectedSchoolId || selectedSchoolId === 'ALL');
  const isDevRoleOverride = Boolean(serverContext?.isDevRoleOverride);

  const canViewArchived = useMemo(() => {
    if (isPlatformAdmin) return true;
    const hasArchivePerm =
      serverContext?.permissions?.includes('student.archive.read') ||
      serverContext?.permissions?.includes('student.restore') ||
      activeContext?.permissions?.includes('student.archive.read') ||
      activeContext?.permissions?.includes('student.restore');
    if (isDevRoleOverride) return Boolean(hasArchivePerm);
    if (!activeOrganizationId) return Boolean(hasArchivePerm);
    return (
      Boolean(hasArchivePerm) ||
      contexts.some(
        (c) =>
          c.organizationId === activeOrganizationId &&
          (c.permissions.includes('student.archive.read') ||
            c.permissions.includes('student.restore'))
      )
    );
  }, [isPlatformAdmin, isDevRoleOverride, activeContext, serverContext, activeOrganizationId, contexts]);

  useEffect(() => {
    if (!canViewArchived && archiveScope !== 'active') {
      setArchiveScope('active');
    }
  }, [canViewArchived, archiveScope]);

  const canManage = isPlatformAdmin || !activeContext || hasPermission('staff.manage');
  const canViewHrTabs = canManage || hasPermission('audit.read');
  const canRestore = isPlatformAdmin || !activeContext || hasPermission('student.restore');
  const canManageAssignments =
    canManage || hasPermission('staff.assignment.manage');
  const editPhoneOtp = useContactOtpVerification({
    kind: 'phone',
    value: editForm.phone,
    contextLabel: editForm.fullName.trim() || selectedStaff?.fullName || undefined,
    checkUnique: false,
    enabled: Boolean(selectedStaff) && !selectedStaff?.deletedAt && canManage,
    onNotify: notify,
  });
  const originalStaffPhoneNorm = (selectedStaff?.phone ?? '').trim().replace(/\s+/g, '');
  const editPhoneUnchanged =
    Boolean(originalStaffPhoneNorm) &&
    editForm.phone.trim().replace(/\s+/g, '') === originalStaffPhoneNorm;
  const editPhoneAlreadyVerified = editPhoneUnchanged && Boolean(selectedStaff?.phoneVerifiedAt);

  useEffect(() => {
    let cancelled = false;
    async function loadSchools() {
      if (isPlatformAllMode) {
        try {
          const res = await apiFetch<{ schools: SchoolRecord[] }>('/platform/schools');
          if (cancelled) return;
          setSchools(res.schools);
          setSelectedSchoolId((prev) => {
            if (prev && (prev === 'ALL' || res.schools.some((s) => s.id === prev))) return prev;
            return 'ALL';
          });
        } catch (err) {
          if (!cancelled) {
            notify('error', err instanceof Error ? err.message : 'Unable to load schools.');
          }
        }
        return;
      }
      const organizationId = activeContext?.organizationId;
      if (!organizationId) {
        setSchools([]);
        setSelectedSchoolId('');
        return;
      }
      try {
        const res = await apiFetch<{ schools: SchoolRecord[] }>(`/organizations/${organizationId}/schools`);
        if (cancelled) return;
        setSchools(res.schools);
        setSelectedSchoolId((prev) => {
          if (activeContext.schoolId && res.schools.some((s) => s.id === activeContext.schoolId)) {
            return activeContext.schoolId;
          }
          if (prev && res.schools.some((s) => s.id === prev)) return prev;
          return res.schools[0]?.id ?? '';
        });
      } catch {
        const fallback = contexts
          .filter((c) => c.organizationId === organizationId && c.schoolId)
          .map((c) => ({
            id: c.schoolId!,
            organizationId,
            name: c.schoolName ?? 'School',
            code: '',
            operatingModel: c.operatingModel ?? 'STANDALONE',
            status: 'ACTIVE' as const,
            createdAt: '',
            updatedAt: '',
            deletedAt: null,
          }));
        const unique = Array.from(new Map(fallback.map((s) => [s.id, s])).values());
        if (!cancelled) {
          setSchools(unique);
          setSelectedSchoolId(unique[0]?.id ?? '');
        }
      }
    }
    loadSchools();
    return () => {
      cancelled = true;
    };
  }, [activeContext?.organizationId, activeContext?.schoolId, contexts, isPlatformAllMode, notify]);

  const selectedSchool = useMemo(
    () => (selectedSchoolId === 'ALL' ? null : schools.find((s) => s.id === selectedSchoolId) ?? null),
    [schools, selectedSchoolId]
  );
  const isStandalone = selectedSchool?.operatingModel === 'STANDALONE';

  const loadData = useCallback(async () => {
    const effectiveArchiveScope = canViewArchived ? archiveScope : 'active';
    if (isPlatformAllMode && (!selectedSchoolId || selectedSchoolId === 'ALL')) {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (search.trim()) params.set('search', search.trim());
        if (statusFilter !== 'ALL') params.set('status', statusFilter);
        if (effectiveArchiveScope !== 'active') params.set('archiveScope', effectiveArchiveScope);
        const staffRes = await apiFetch<{
          staff: StaffDetailRecord[];
          archivedCount?: number;
        }>(`/platform/staff?${params.toString()}`);
        setStaffList(staffRes.staff);
        setArchivedCount(staffRes.archivedCount ?? 0);
        setCampuses([]);
        setClasses([]);
        setSubjects([]);
        setAcademicYears([]);
        setSelectedStaff((prev) => (prev ? staffRes.staff.find((s) => s.id === prev.id) ?? null : null));
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Unable to load platform staff directory.');
      } finally {
        setLoading(false);
        setHasLoaded(true);
      }
      return;
    }
    if (!selectedSchoolId || selectedSchoolId === 'ALL') return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (campusFilter !== 'ALL') params.set('campusId', campusFilter);
      if (effectiveArchiveScope !== 'active') params.set('archiveScope', effectiveArchiveScope);

      const [staffRes, campusRes, acadRes] = await Promise.all([
        apiFetch<{ staff: StaffDetailRecord[]; archivedCount?: number }>(
          `/schools/${selectedSchoolId}/staff?${params.toString()}`
        ),
        apiFetch<{ campuses: CampusRecord[] }>(`/schools/${selectedSchoolId}/campuses`),
        apiFetch<{ classes: ClassRecord[]; subjects: SubjectRecord[]; academicYears: AcademicYearRecord[] }>(
          `/schools/${selectedSchoolId}/academics`
        ).catch(() => ({ classes: [], subjects: [], academicYears: [] })),
      ]);

      setStaffList(staffRes.staff);
      setArchivedCount(staffRes.archivedCount ?? 0);
      setCampuses(campusRes.campuses.filter((c) => c.status === 'ACTIVE'));
      setClasses(acadRes.classes);
      setSubjects(acadRes.subjects);
      setAcademicYears(acadRes.academicYears);
      setSelectedStaff((prev) => (prev ? staffRes.staff.find((s) => s.id === prev.id) ?? null : null));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load staff directory.');
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [selectedSchoolId, search, statusFilter, campusFilter, notify, isPlatformAllMode, canViewArchived, archiveScope]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const stats = useMemo(() => {
    let total = 0;
    let active = 0;
    let onLeave = 0;
    let suspended = 0;
    let inactive = 0;
    let unassigned = 0;
    let totalAssignments = 0;
    const classTeacherIds = new Set<string>();
    const subjectTeacherIds = new Set<string>();
    const departments = new Set<string>();
    for (const s of staffList) {
      if (s.deletedAt && archiveScope === 'all') continue;
      total += 1;
      if (s.status === 'ACTIVE') active += 1;
      else if (s.status === 'ON_LEAVE') onLeave += 1;
      else if (s.status === 'SUSPENDED') suspended += 1;
      else if (s.status === 'INACTIVE') inactive += 1;

      if (s.department?.trim()) departments.add(s.department.trim().toLowerCase());

      totalAssignments += s.assignments.length;
      if (s.assignments.length === 0) unassigned += 1;
      if (s.assignments.some((a) => a.roleType === 'CLASS_TEACHER')) classTeacherIds.add(s.id);
      if (s.assignments.some((a) => a.roleType === 'SUBJECT_TEACHER')) subjectTeacherIds.add(s.id);
    }
    return {
      total,
      active,
      onLeave,
      suspended,
      inactive,
      unassigned,
      departments: departments.size,
      classTeachers: classTeacherIds.size,
      subjectTeachers: subjectTeacherIds.size,
      totalAssignments,
    };
  }, [staffList, archiveScope]);

  const openDrawer = (member: StaffDetailRecord) => {
    setSelectedStaff(member);
    editPhoneOtp.reset();
    setEditForm({
      fullName: member.fullName,
      phone: member.phone ?? '',
      department: member.department ?? '',
      designation: member.designation,
      employmentType: member.employmentType,
      status: member.status,
    });
    const currentYear = academicYears.find((y) => y.isCurrent) ?? academicYears[0];
    const campusClasses = classes.filter((c) => c.campusId === member.campusId);
    setAssignForm({
      academicYearId: currentYear?.id ?? '',
      classId: campusClasses[0]?.id ?? '',
      subjectId: subjects[0]?.id ?? '',
      roleType: 'CLASS_TEACHER',
    });
  };

  const handleSeedSample = async () => {
    if (!selectedSchoolId) return;
    setSeeding(true);
    try {
      const res = await apiFetch<{ createdCount: number }>(`/schools/${selectedSchoolId}/staff/seed-sample`, {
        method: 'POST',
      });
      await loadData();
      notify('success', `Added ${res.createdCount} sample staff profiles.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to seed sample staff.');
    } finally {
      setSeeding(false);
    }
  };

  const handleExport = useCallback(
    async (format: ExportFormat) => {
      const effectiveArchiveScope = canViewArchived ? archiveScope : 'active';
      const params = new URLSearchParams({ format });
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (effectiveArchiveScope !== 'active') params.set('archiveScope', effectiveArchiveScope);

      const endpoint = isAllSchools
        ? `/platform/staff/export?${params.toString()}`
        : (() => {
            if (!selectedSchoolId) return null;
            if (!isStandalone && campusFilter !== 'ALL') params.set('campusId', campusFilter);
            return `/schools/${selectedSchoolId}/staff/export?${params.toString()}`;
          })();

      if (!endpoint) {
        notify('error', 'Select a school before exporting staff.');
        return;
      }

      setExportingFormat(format);
      try {
        const { blob, filename } = await apiFetchBlob(endpoint);
        downloadBlob(blob, filename ?? `staff.${format}`);
        notify('success', format === 'xlsx' ? 'Staff exported to Excel.' : 'Staff exported to CSV.');
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Unable to export staff directory.');
      } finally {
        setExportingFormat(null);
      }
    },
    [
      archiveScope,
      campusFilter,
      canViewArchived,
      isAllSchools,
      isStandalone,
      notify,
      search,
      selectedSchoolId,
      statusFilter,
    ]
  );

  const closeAddModal = () => {
    setAddOpen(false);
    staffEmailOtp.reset();
    staffPhoneOtp.reset();
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId) return;
    if (verificationPolicy.requireEmail && !staffEmailOtp.verified) {
      notify('error', 'Please verify the staff email address before creating the profile.');
      return;
    }
    if (verificationPolicy.requirePhone && createForm.phone.trim() && !staffPhoneOtp.verified) {
      notify('error', 'Please verify the staff phone number before creating the profile.');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch(`/schools/${selectedSchoolId}/staff`, {
        method: 'POST',
        body: JSON.stringify({
          ...(!isStandalone && createForm.campusId ? { campusId: createForm.campusId } : {}),
          staffNumber: createForm.staffNumber,
          fullName: createForm.fullName,
          email: createForm.email,
          phone: createForm.phone.trim() || null,
          department: createForm.department || null,
          designation: createForm.designation,
          employmentType: createForm.employmentType,
          ...(verificationPolicy.requireEmail && staffEmailOtp.verificationToken
            ? { emailVerificationToken: staffEmailOtp.verificationToken }
            : {}),
          ...(staffPhoneOtp.verificationToken
            ? { phoneVerificationToken: staffPhoneOtp.verificationToken }
            : {}),
        }),
      });
      setAddOpen(false);
      setCreateForm({
        campusId: campuses[0]?.id ?? '',
        staffNumber: '',
        fullName: '',
        email: '',
        phone: '',
        department: '',
        designation: '',
        employmentType: 'PERMANENT',
      });
      staffEmailOtp.reset();
      staffPhoneOtp.reset();
      await loadData();
      notify('success', `Added staff member ${createForm.fullName}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to add staff member.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateStaff = async (e: React.FormEvent): Promise<boolean> => {
    e.preventDefault();
    if (!selectedStaff || selectedStaff.deletedAt) return false;
    if (
      verificationPolicy.requirePhone &&
      editForm.phone.trim() &&
      !editPhoneAlreadyVerified &&
      !editPhoneOtp.verified
    ) {
      notify('error', 'Please verify the updated phone number before saving.');
      return false;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ staff: StaffWithAssignments }>(`/staff/${selectedStaff.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: editForm.fullName,
          phone: editForm.phone.trim() || null,
          department: editForm.department || null,
          designation: editForm.designation,
          employmentType: editForm.employmentType,
          status: editForm.status,
          ...(!editPhoneAlreadyVerified && editPhoneOtp.verificationToken
            ? { phoneVerificationToken: editPhoneOtp.verificationToken }
            : {}),
        }),
      });
      setSelectedStaff((prev) => ({
        ...res.staff,
        organizationName: prev?.organizationName,
        schoolName: prev?.schoolName,
      }));
      editPhoneOtp.reset();
      await loadData();
      notify('success', 'Staff profile updated.');
      return true;
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update staff profile.');
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssignTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStaff) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ staff: StaffWithAssignments }>(`/staff/${selectedStaff.id}/assignments`, {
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
      setSelectedStaff(res.staff);
      await loadData();
      notify('success', 'Teacher assigned successfully.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to assign teacher.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveAssignment = async (assignmentId: string) => {
    if (!selectedStaff) return;
    try {
      const res = await apiFetch<{ staff: StaffWithAssignments }>(
        `/staff/${selectedStaff.id}/assignments/${assignmentId}`,
        { method: 'DELETE' }
      );
      setSelectedStaff(res.staff);
      await loadData();
      notify('success', 'Assignment removed.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to remove assignment.');
    }
  };

  const handleArchiveStaff = async (reason?: string) => {
    if (!archiveTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(`/staff/${archiveTarget.id}`, {
        method: 'DELETE',
        body: JSON.stringify(reason ? { reason } : {}),
      });
      setArchiveTarget(null);
      setSelectedStaff(null);
      await loadData();
      notify('success', `${archiveTarget.fullName} archived.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to archive staff profile.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestoreStaff = async () => {
    if (!restoreTarget) return;
    setRestoring(true);
    try {
      const res = await apiFetch<{ staff: StaffWithAssignments }>(
        `/staff/${restoreTarget.id}/restore`,
        { method: 'POST' }
      );
      setRestoreTarget(null);
      if (selectedStaff?.id === restoreTarget.id) {
        if (archiveScope === 'archived') {
          setSelectedStaff(null);
        } else {
          setSelectedStaff((prev) => ({
            ...res.staff,
            organizationName: prev?.organizationName,
            schoolName: prev?.schoolName,
          }));
        }
      }
      await loadData();
      notify('success', `${restoreTarget.fullName} reactivated.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to reactivate staff profile.');
    } finally {
      setRestoring(false);
    }
  };

  const handleConfirmStaffStatus = async (reason?: string) => {
    if (!statusTarget) return;
    setUpdatingStatus(true);
    try {
      const { staff, nextStatus } = statusTarget;
      const res = await apiFetch<{ staff: StaffWithAssignments }>(`/staff/${staff.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          ...(nextStatus !== 'ACTIVE' && reason ? { reason } : {}),
        }),
      });
      setStatusTarget(null);
      if (selectedStaff?.id === staff.id) {
        setSelectedStaff((prev) =>
          prev ? { ...res.staff, organizationName: prev.organizationName, schoolName: prev.schoolName } : prev
        );
      }
      await loadData();
      notify(
        'success',
        nextStatus === 'SUSPENDED'
          ? `${staff.fullName} suspended.`
          : nextStatus === 'INACTIVE'
            ? `${staff.fullName} deactivated.`
            : `${staff.fullName} activated.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update staff status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const columns = useMemo<ColumnDef<StaffDetailRecord>[]>(() => {
    const cols: ColumnDef<StaffDetailRecord>[] = [
      {
        key: 'name',
        header: 'Staff Member',
        sortable: true,
        sortValue: (row) => row.fullName.toLowerCase(),
        render: (row) => (
          <div className={`flex items-center gap-3 min-w-0 ${row.deletedAt ? 'opacity-70' : ''}`}>
            <span
              aria-hidden="true"
              className="w-8 h-8 rounded-lg bg-[#228B22]/10 dark:bg-[#228B22]/20 text-[#1B6E1B] dark:text-[#4ade80] font-display text-[11px] font-bold inline-flex items-center justify-center shrink-0"
            >
              {getInitials(row.fullName)}
            </span>
            <div className="min-w-0">
              <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                {row.fullName}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                <span className="font-mono tabular-nums">{row.staffNumber}</span>
                <span> · {EMPLOYMENT_LABEL[row.employmentType] ?? row.employmentType}</span>
              </p>
            </div>
          </div>
        ),
      },
      {
        key: 'role',
        header: 'Role & Department',
        sortable: true,
        sortValue: (row) => row.designation.toLowerCase(),
        render: (row) => (
          <div className={`min-w-0 ${row.deletedAt ? 'opacity-70' : ''}`}>
            <p className="text-sm text-slate-900 dark:text-slate-100 truncate">{row.designation}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {row.department ?? 'General'}
            </p>
          </div>
        ),
      },
      {
        key: 'contact',
        header: 'Contact',
        render: (row) => (
          <div className={`min-w-0 space-y-0.5 ${row.deletedAt ? 'opacity-70' : ''}`}>
            <p className="text-xs text-slate-700 dark:text-slate-300 truncate">{row.email}</p>
            {row.phone ? (
              <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                {row.phone}
              </p>
            ) : (
              <p className="text-[11px] text-slate-400 dark:text-slate-500">No phone</p>
            )}
          </div>
        ),
      },
    ];
    if (isAllSchools || !isStandalone) {
      cols.push({
        key: 'school',
        header: 'School / Campus',
        sortable: true,
        sortValue: (row) =>
          `${row.schoolName ?? selectedSchool?.name ?? ''} ${row.campusName ?? ''}`.toLowerCase(),
        render: (row) => (
          <div className="min-w-0 whitespace-nowrap">
            <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
              {row.schoolName ?? selectedSchool?.name ?? '—'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {row.campusName ?? 'Default'}
            </p>
          </div>
        ),
      });
    }
    cols.push(
      {
        key: 'assignments',
        header: 'Assignments',
        align: 'right',
        sortable: true,
        sortValue: (row) => row.assignments.length,
        render: (row) => {
          const classTeacherCount = row.assignments.filter((a) => a.roleType === 'CLASS_TEACHER').length;
          return (
            <div className="text-right whitespace-nowrap">
              <span className="font-mono text-xs font-medium tabular-nums text-slate-800 dark:text-slate-200">
                {row.assignments.length}
              </span>
              {classTeacherCount > 0 && (
                <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {classTeacherCount} class
                </p>
              )}
            </div>
          );
        },
      },
      {
        key: 'status',
        header: 'Status',
        sortable: true,
        sortValue: (row) => row.status,
        render: (row) => (
          <span className="text-xs whitespace-nowrap">
            <span className={staffStatusClass(row.status)}>{STATUS_LABEL[row.status]}</span>
            {row.deletedAt && (
              <span className="text-slate-500 dark:text-slate-400"> · Archived</span>
            )}
          </span>
        ),
      }
    );
    if (canManage || canViewArchived) {
      cols.push({
        key: 'actions',
        header: 'Actions',
        align: 'right',
        render: (row) => (
          <div
            className="inline-flex items-center justify-end gap-1 whitespace-nowrap"
            onClick={(e) => e.stopPropagation()}
          >
            {row.deletedAt ? (
              canViewArchived ? (
                <IconActionButton
                  tooltip="Reactivate"
                  ariaLabel={`Reactivate ${row.fullName}`}
                  onClick={() => setRestoreTarget(row)}
                  className={ICON_ACTION_CLASSES.activate}
                >
                  <RotateCcw className="w-[15px] h-[15px]" />
                </IconActionButton>
              ) : null
            ) : canManage ? (
              <>
                <IconActionButton
                  tooltip="Edit"
                  ariaLabel={`Edit ${row.fullName}`}
                  onClick={() => navigate(`/app/staff/${encodeURIComponent(row.id)}/edit`)}
                  className={ICON_ACTION_CLASSES.activate}
                >
                  <Pencil className="w-[15px] h-[15px]" />
                </IconActionButton>
                {row.status !== 'ACTIVE' && row.status !== 'ON_LEAVE' && (
                  <IconActionButton
                    tooltip="Activate"
                    ariaLabel={`Activate ${row.fullName}`}
                    onClick={() => setStatusTarget({ staff: row, nextStatus: 'ACTIVE' })}
                    className={ICON_ACTION_CLASSES.activate}
                  >
                    <Power className="w-[15px] h-[15px]" />
                  </IconActionButton>
                )}
                {row.status !== 'SUSPENDED' && (
                  <IconActionButton
                    tooltip="Suspend"
                    ariaLabel={`Suspend ${row.fullName}`}
                    onClick={() => setStatusTarget({ staff: row, nextStatus: 'SUSPENDED' })}
                    className={ICON_ACTION_CLASSES.suspend}
                  >
                    <PauseCircle className="w-[15px] h-[15px]" />
                  </IconActionButton>
                )}
                {row.status !== 'INACTIVE' && (
                  <IconActionButton
                    tooltip="Deactivate"
                    ariaLabel={`Deactivate ${row.fullName}`}
                    onClick={() => setStatusTarget({ staff: row, nextStatus: 'INACTIVE' })}
                    className={ICON_ACTION_CLASSES.deactivate}
                  >
                    <PowerOff className="w-[15px] h-[15px]" />
                  </IconActionButton>
                )}
              </>
            ) : null}
          </div>
        ),
      });
    }
    return cols;
  }, [isStandalone, isAllSchools, selectedSchool?.name, canManage, canViewArchived, navigate]);

  const isInitialLoading = loading && !hasLoaded;
  const isRefreshing = loading && hasLoaded;
  const headerDisplayName = isAllSchools
    ? 'All Organizations'
    : selectedSchool?.name ?? activeContext?.schoolName ?? 'Human Resource';
  const headerSubtitle = isAllSchools
    ? 'Platform-wide staff roster · Manage faculty profiles, contacts, and teaching assignments'
    : selectedSchool
      ? `${selectedSchool.code ? `${selectedSchool.code} · ` : ''}${
          selectedSchool.operatingModel === 'MULTI_CAMPUS' ? 'Multi-Campus' : 'Standalone'
        } · Manage faculty profiles, contacts, and teaching assignments`
      : 'Manage faculty profiles, contacts, and teaching assignments';
  const headerLogoUrl = isAllSchools ? null : selectedSchool?.logoUrl ?? null;

  return (
    <AppShell title="Human Resource">
      {!selectedSchool && !isAllSchools ? (
        <div className="space-y-6">
          <PageHeader
            title="Human Resource"
            subtitle="Create or select a school first to manage staff and teacher assignments."
            icon={Briefcase}
          />
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-8 text-center">
            <Briefcase className="w-8 h-8 text-slate-400 mx-auto" />
            <h2 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              No school selected
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              Create an organization and school first in Schools to manage staff and teacher assignments.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <PageHeader
            title={headerDisplayName}
            subtitle={headerSubtitle}
            logoUrl={headerLogoUrl}
            logoAlt={`${headerDisplayName} logo`}
            initials={getInitials(headerDisplayName)}
            actions={
              schools.length > 1 || isPlatformAllMode ? (
                <select
                  aria-label="Select school"
                  value={selectedSchoolId}
                  onChange={(e) => setSelectedSchoolId(e.target.value)}
                  className={PAGE_HEADER_SELECT}
                >
                  {isPlatformAllMode && (
                    <option value="ALL" className="text-slate-900 bg-white">
                      All schools (all organizations)
                    </option>
                  )}
                  {schools.map((s) => (
                    <option key={s.id} value={s.id} className="text-slate-900 bg-white">
                      {s.name}
                    </option>
                  ))}
                </select>
              ) : undefined
            }
            footer={
              <InfoCardStrip
                embedded
                loading={isInitialLoading}
                items={[
                  {
                    label: 'Total staff',
                    value: stats.total,
                    icon: Users,
                    hint:
                      canViewArchived && archivedCount > 0
                        ? `${archivedCount} archived`
                        : stats.departments > 0
                          ? `${stats.departments} dept${stats.departments === 1 ? '' : 's'}`
                          : undefined,
                  },
                  {
                    label: 'Active',
                    value: stats.active,
                    tone: 'positive',
                    icon: CheckCircle2,
                    hint:
                      stats.total > 0
                        ? `${Math.round((stats.active / stats.total) * 100)}% of total`
                        : undefined,
                  },
                  {
                    label: 'On leave',
                    value: stats.onLeave,
                    tone: stats.onLeave > 0 ? 'warning' : 'default',
                    icon: CalendarClock,
                    hint:
                      stats.suspended + stats.inactive > 0
                        ? `${stats.suspended + stats.inactive} susp. / inact.`
                        : stats.total > 0 && stats.onLeave > 0
                          ? `${Math.round((stats.onLeave / stats.total) * 100)}% of total`
                          : undefined,
                  },
                  {
                    label: 'Class teachers',
                    value: stats.classTeachers,
                    icon: BookOpen,
                    hint:
                      stats.total > 0
                        ? stats.unassigned > 0
                          ? `${stats.unassigned} unassigned`
                          : 'All assigned'
                        : undefined,
                  },
                  {
                    label: 'Assignments',
                    value: stats.totalAssignments,
                    icon: ClipboardList,
                    hint:
                      stats.subjectTeachers > 0
                        ? `${stats.subjectTeachers} subj. teacher${stats.subjectTeachers === 1 ? '' : 's'}`
                        : stats.departments > 0
                          ? `${stats.departments} dept${stats.departments === 1 ? '' : 's'}`
                          : undefined,
                  },
                ]}
              />
            }
          />

          {/* Staff Module View Switcher */}
          {canViewHrTabs && (
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl w-fit">
              {(
                [
                  { id: 'directory', label: 'Directory' },
                  { id: 'alerts', label: 'Compliance Alerts' },
                  { id: 'leaves', label: 'Leave Requests' },
                  { id: 'policies', label: 'Policies & Holidays' },
                  { id: 'appraisals', label: 'Appraisals' },
                  { id: 'disciplinary', label: 'Disciplinary' },
                  { id: 'offboarding', label: 'Exit Clearances' },
                ] as const
              ).map((tab) => {
                const active = staffViewTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleSelectViewTab(tab.id)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-white dark:bg-slate-900 text-[#1B6E1B] dark:text-[#4ade80] shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}

          {canViewHrTabs && staffViewTab === 'alerts' ? (
            selectedSchoolId && !isAllSchools ? (
              <ComplianceAlertsPanel schoolId={selectedSchoolId} canManage={canManage} />
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-sm text-slate-600 dark:text-slate-300">
                Select a specific school above to view or run 30-day compliance expiry alerts.
              </div>
            )
          ) : canViewHrTabs && staffViewTab === 'leaves' ? (
            selectedSchoolId && !isAllSchools ? (
              <StaffLeaveQueuePanel schoolId={selectedSchoolId} canManage={canManage} />
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-sm text-slate-600 dark:text-slate-300">
                Select a specific school above to review staff leave requests.
              </div>
            )
          ) : canViewHrTabs && staffViewTab === 'policies' ? (
            selectedSchoolId && !isAllSchools ? (
              <HrPoliciesHolidaysAccrualPanel schoolId={selectedSchoolId} canManage={canManage} />
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-sm text-slate-600 dark:text-slate-300">
                Select a specific school above to manage leave policies, Kenya public holidays, and monthly accruals.
              </div>
            )
          ) : canViewHrTabs && staffViewTab === 'appraisals' ? (
            selectedSchoolId && !isAllSchools ? (
              <StaffAppraisalsPanel schoolId={selectedSchoolId} canManage={canManage} />
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-sm text-slate-600 dark:text-slate-300">
                Select a specific school above to review or create staff performance appraisals.
              </div>
            )
          ) : canViewHrTabs && staffViewTab === 'disciplinary' ? (
            selectedSchoolId && !isAllSchools ? (
              <StaffDisciplinaryPanel schoolId={selectedSchoolId} canManage={canManage} />
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-sm text-slate-600 dark:text-slate-300">
                Select a specific school above to review or log disciplinary cases.
              </div>
            )
          ) : canViewHrTabs && staffViewTab === 'offboarding' ? (
            selectedSchoolId && !isAllSchools ? (
              <HrExitCasesPanel schoolId={selectedSchoolId} canManage={canManage} />
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-sm text-slate-600 dark:text-slate-300">
                Select a specific school above to review staff offboarding &amp; exit clearances.
              </div>
            )
          ) : (
          /* Unified Staff Directory Table */
          <DataTable
            columns={columns}
            rows={staffList}
            rowKey={(r) => r.id}
            countLabel="staff members"
            loading={isInitialLoading}
            refreshing={isRefreshing}
            refreshingLabel="Refreshing staff…"
            onRefresh={loadData}
            searchable
            searchPlaceholder="Search name, staff no., email, role, department…"
            searchValue={search}
            onSearchChange={setSearch}
            onRowClick={(member) => navigate(`/app/staff/${encodeURIComponent(member.id)}`)}
            toolbar={
              <>
                {canViewArchived && (
                  <div
                    role="tablist"
                    aria-label="Filter by archive state"
                    className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
                  >
                    {(
                      [
                        { value: 'active', label: 'Active' },
                        {
                          value: 'archived',
                          label: archivedCount > 0 ? `Archived (${archivedCount})` : 'Archived',
                        },
                        { value: 'all', label: 'All' },
                      ] as const
                    ).map((opt) => {
                      const active = archiveScope === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setArchiveScope(opt.value)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                            active
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                <select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'ALL' | StaffStatus)}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                >
                  <option value="ALL">All statuses</option>
                  <option value="ACTIVE">Active</option>
                  <option value="ON_LEAVE">On Leave</option>
                  <option value="SUSPENDED">Suspended</option>
                  <option value="INACTIVE">Inactive</option>
                </select>

                {!isStandalone && campuses.length > 1 && (
                  <select
                    aria-label="Filter by campus"
                    value={campusFilter}
                    onChange={(e) => setCampusFilter(e.target.value)}
                    className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                  >
                    <option value="ALL">All campuses</option>
                    {campuses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
              </>
            }
            exportConfig={{
              onExport: handleExport,
              exporting: Boolean(exportingFormat),
              exportingFormat,
            }}
            actions={
              canManage && selectedSchoolId && !isAllSchools ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setQuickOnboardOpen(true)}
                    className="h-9 px-3.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Quick onboard</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/app/staff/new')}
                    className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add staff</span>
                  </button>
                </div>
              ) : undefined
            }
            emptyTitle={
              archiveScope === 'archived'
                ? 'No archived staff profiles'
                : search || statusFilter !== 'ALL' || campusFilter !== 'ALL'
                  ? 'No matching staff members'
                  : 'No staff profiles yet'
            }
            emptyDescription={
              archiveScope === 'archived'
                ? 'Archived staff profiles will appear here for read-only review.'
                : search || statusFilter !== 'ALL' || campusFilter !== 'ALL'
                  ? 'Try adjusting your search or filter criteria.'
                  : isAllSchools
                    ? 'No staff records exist across organizations yet. Select a specific school to add faculty or administrative staff.'
                    : 'Add faculty and administrative staff or load realistic sample records.'
            }
            emptyAction={
              archiveScope === 'active' &&
              !search &&
              statusFilter === 'ALL' &&
              campusFilter === 'ALL' &&
              canManage &&
              !isAllSchools ? (
                <button
                  type="button"
                  onClick={handleSeedSample}
                  disabled={seeding}
                  className="h-9 px-4 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${seeding ? 'animate-spin' : ''}`} />
                  <span>{seeding ? 'Loading…' : 'Load sample staff'}</span>
                </button>
              ) : undefined
            }
          />
          )}
        </div>
      )}

      {/* Add Staff Modal */}
      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50">
          <div className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
            <div className="px-6 py-3.5 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229] flex items-center justify-between gap-4 shrink-0">
              <h3 className="font-display text-base font-semibold text-white">Add staff member</h3>
              <button
                type="button"
                onClick={closeAddModal}
                aria-label="Close modal"
                className="w-8 h-8 -mr-1 inline-flex items-center justify-center rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors focus-visible:outline-2 focus-visible:outline-white shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateStaff} className="flex flex-col flex-1 min-h-0">
              <div className="overflow-y-auto flex-1 grid grid-cols-1 lg:grid-cols-12 lg:divide-x divide-slate-200 dark:divide-slate-800">
                {/* Left Column: Identity & Role */}
                <div className="lg:col-span-6 p-5 space-y-4">
                  <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Staff identity &amp; role
                  </h4>
                  <div className={`grid grid-cols-1 ${!isStandalone ? 'sm:grid-cols-2' : ''} gap-3.5`}>
                    <div>
                      <FormFieldLabel htmlFor="staff-create-number" label="Staff Number" required />
                      <input
                        id="staff-create-number"
                        type="text"
                        required
                        aria-required="true"
                        placeholder="STF-006"
                        value={createForm.staffNumber}
                        onChange={(e) => setCreateForm((f) => ({ ...f, staffNumber: e.target.value.toUpperCase() }))}
                        className="w-full h-9.5 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                    {!isStandalone && (
                      <div>
                        <FormFieldLabel htmlFor="staff-create-campus" label="Campus" required />
                        <select
                          id="staff-create-campus"
                          required
                          aria-required="true"
                          value={createForm.campusId}
                          onChange={(e) => setCreateForm((f) => ({ ...f, campusId: e.target.value }))}
                          className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                        >
                          {campuses.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                  <div>
                    <FormFieldLabel htmlFor="staff-create-name" label="Full Name" required />
                    <input
                      id="staff-create-name"
                      type="text"
                      required
                      aria-required="true"
                      value={createForm.fullName}
                      onChange={(e) => setCreateForm((f) => ({ ...f, fullName: e.target.value }))}
                      className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <FormFieldLabel htmlFor="staff-create-designation" label="Designation" required />
                      <input
                        id="staff-create-designation"
                        type="text"
                        required
                        aria-required="true"
                        placeholder="Teacher"
                        value={createForm.designation}
                        onChange={(e) => setCreateForm((f) => ({ ...f, designation: e.target.value }))}
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="staff-create-department" label="Department" optional />
                      <input
                        id="staff-create-department"
                        type="text"
                        placeholder="Sciences"
                        value={createForm.department}
                        onChange={(e) => setCreateForm((f) => ({ ...f, department: e.target.value }))}
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="staff-create-contract" label="Contract" required />
                      <select
                        id="staff-create-contract"
                        required
                        aria-required="true"
                        value={createForm.employmentType}
                        onChange={(e) => setCreateForm((f) => ({ ...f, employmentType: e.target.value as EmploymentType }))}
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      >
                        <option value="PERMANENT">Permanent</option>
                        <option value="CONTRACT">Contract</option>
                        <option value="PART_TIME">Part-Time</option>
                        <option value="INTERN">Intern</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Right Column: Verified Contacts */}
                <div className="lg:col-span-6 p-5 space-y-4 border-t lg:border-t-0 border-slate-200 dark:border-slate-800">
                  <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Contact verification
                  </h4>
                  <VerifiedContactField
                    id="staff-create-email"
                    label="Email"
                    type="email"
                    value={createForm.email}
                    placeholder="teacher@school.ac.ke"
                    maxLength={255}
                    required
                    showVerify={verificationPolicy.requireEmail}
                    canVerify={staffEmailOtp.canVerify}
                    verified={staffEmailOtp.verified}
                    checking={staffEmailOtp.checking}
                    otpSent={staffEmailOtp.otpSent}
                    otp={staffEmailOtp.otp}
                    otpSending={staffEmailOtp.otpSending}
                    otpVerifying={staffEmailOtp.otpVerifying}
                    otpError={staffEmailOtp.otpError}
                    otpPreview={staffEmailOtp.otpPreview}
                    previewHint="Email verification code (preview):"
                    cooldownRemaining={staffEmailOtp.cooldownRemaining}
                    otpAriaLabel="Staff email verification code"
                    verifiedLabel="Staff email address verified"
                    onChange={(val) => {
                      staffEmailOtp.handleValueChange(val);
                      setCreateForm((f) => ({ ...f, email: val }));
                    }}
                    onSendOtp={staffEmailOtp.sendOtp}
                    onOtpChange={staffEmailOtp.setOtp}
                    onConfirmOtp={staffEmailOtp.confirmOtp}
                  />
                  <VerifiedContactField
                    id="staff-create-phone"
                    label="Phone"
                    type="tel"
                    value={createForm.phone}
                    placeholder="+254 712 345 678"
                    maxLength={32}
                    required={false}
                    showVerify={verificationPolicy.requirePhone && Boolean(createForm.phone.trim())}
                    canVerify={staffPhoneOtp.canVerify}
                    verified={staffPhoneOtp.verified}
                    checking={staffPhoneOtp.checking}
                    otpSent={staffPhoneOtp.otpSent}
                    otp={staffPhoneOtp.otp}
                    otpSending={staffPhoneOtp.otpSending}
                    otpVerifying={staffPhoneOtp.otpVerifying}
                    otpError={staffPhoneOtp.otpError}
                    otpPreview={staffPhoneOtp.otpPreview}
                    previewHint="Enter the 6-digit SMS code sent to this phone."
                    cooldownRemaining={staffPhoneOtp.cooldownRemaining}
                    inputClassName="font-mono tabular-nums"
                    otpAriaLabel="Staff phone verification code"
                    verifiedLabel="Verified phone number"
                    onChange={(val) => {
                      staffPhoneOtp.handleValueChange(val);
                      setCreateForm((f) => ({ ...f, phone: val }));
                    }}
                    onSendOtp={staffPhoneOtp.sendOtp}
                    onOtpChange={staffPhoneOtp.setOtp}
                    onConfirmOtp={staffPhoneOtp.confirmOtp}
                  />
                </div>
              </div>

              <div className="px-6 py-3.5 bg-slate-50 dark:bg-slate-900/80 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={closeAddModal}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    submitting ||
                    (verificationPolicy.requireEmail && !staffEmailOtp.verified) ||
                    (verificationPolicy.requirePhone && Boolean(createForm.phone.trim()) && !staffPhoneOtp.verified)
                  }
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                >
                  {submitting ? 'Saving…' : 'Create staff'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Staff Detail & Assignments Centered Modal */}
      {selectedStaff && (
        <StaffDetailModal
          staff={selectedStaff}
          isStandalone={isStandalone}
          isAllSchools={isAllSchools}
          canManage={canManage}
          canRestore={canRestore}
          canManageAssignments={canManageAssignments}
          suppressEscape={Boolean(archiveTarget || restoreTarget)}
          classes={classes}
          subjects={subjects}
          academicYears={academicYears}
          submitting={submitting}
          editForm={editForm}
          setEditForm={setEditForm}
          assignForm={assignForm}
          setAssignForm={setAssignForm}
          verificationPolicy={verificationPolicy}
          editPhoneOtp={editPhoneOtp}
          editPhoneAlreadyVerified={editPhoneAlreadyVerified}
          onUpdateStaff={handleUpdateStaff}
          onAssignTeacher={handleAssignTeacher}
          onRemoveAssignment={handleRemoveAssignment}
          onArchiveClick={(s) => setArchiveTarget(s)}
          onRestoreClick={(s) => setRestoreTarget(s)}
          onClose={() => {
            setSelectedStaff(null);
            editPhoneOtp.reset();
          }}
        />
      )}

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title={`Archive ${archiveTarget?.fullName ?? 'staff member'}?`}
        description="This soft-deletes the staff profile and ends active class/subject assignments while preserving audit history."
        confirmLabel="Archive"
        destructive
        showReason
        reasonLabel="Reason for archiving"
        reasonPlaceholder="Provide the reason for archiving this staff profile..."
        busy={submitting}
        onCancel={() => setArchiveTarget(null)}
        onConfirm={handleArchiveStaff}
      />

      <ConfirmDialog
        open={Boolean(restoreTarget)}
        title={`Reactivate ${restoreTarget?.fullName ?? 'staff member'}?`}
        description="This restores the staff profile to active directories with status set to Active. Previous class and subject assignments remain ended and can be reassigned."
        confirmLabel="Reactivate staff"
        busy={restoring}
        onCancel={() => setRestoreTarget(null)}
        onConfirm={handleRestoreStaff}
      />

      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={
          statusTarget?.nextStatus === 'SUSPENDED'
            ? `Suspend ${statusTarget.staff.fullName}?`
            : statusTarget?.nextStatus === 'INACTIVE'
              ? `Deactivate ${statusTarget.staff.fullName}?`
              : `Activate ${statusTarget?.staff.fullName ?? 'staff member'}?`
        }
        description={
          statusTarget?.nextStatus === 'SUSPENDED'
            ? 'The staff member will be marked as Suspended while keeping their profile and assignment history intact.'
            : statusTarget?.nextStatus === 'INACTIVE'
              ? 'The staff member will be marked as Inactive while keeping their profile and history intact. You can reactivate them later.'
              : 'The staff member will be restored to Active status.'
        }
        confirmLabel={
          statusTarget?.nextStatus === 'SUSPENDED'
            ? 'Suspend'
            : statusTarget?.nextStatus === 'INACTIVE'
              ? 'Deactivate'
              : 'Activate'
        }
        destructive={statusTarget?.nextStatus === 'INACTIVE'}
        showReason={
          statusTarget?.nextStatus === 'SUSPENDED' || statusTarget?.nextStatus === 'INACTIVE'
        }
        reasonLabel={
          statusTarget?.nextStatus === 'SUSPENDED'
            ? 'Reason for suspension'
            : 'Reason for deactivation'
        }
        reasonPlaceholder={
          statusTarget?.nextStatus === 'SUSPENDED'
            ? 'Provide the reason for suspending this staff member...'
            : 'Provide the reason for deactivating this staff member...'
        }
        busy={updatingStatus}
        onCancel={() => setStatusTarget(null)}
        onConfirm={handleConfirmStaffStatus}
      />

      {selectedSchoolId && !isAllSchools && (
        <QuickOnboardStaffModal
          open={quickOnboardOpen}
          onClose={() => setQuickOnboardOpen(false)}
          schoolId={selectedSchoolId}
          campuses={campuses}
          onSuccess={() => {
            void loadData();
          }}
        />
      )}
    </AppShell>
  );
}
