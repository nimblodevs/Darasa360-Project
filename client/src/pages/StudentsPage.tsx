import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  GraduationCap,
  PauseCircle,
  Pencil,
  Plus,
  Power,
  PowerOff,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  CampusRecord,
  Gender,
  GuardianRelationship,
  SchoolRecord,
  StudentStatus,
  StudentSummaryStats,
  StudentWithGuardians,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { DataTable, type ColumnDef, type ExportFormat } from '../components/DataTable.tsx';
import { DatePicker } from '../components/DatePicker.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { ICON_ACTION_CLASSES, IconActionButton } from '../components/IconActionButton.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import {
  StudentDetailModal,
  type StudentDetailRecord,
} from '../components/StudentDetailModal.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch, apiFetchBlob, downloadBlob } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import {
  useContactOtpVerification,
  useContactVerificationPolicy,
} from '../lib/useContactVerification.ts';

interface SchoolWithCount extends SchoolRecord {
  campusCount?: number;
}

const STATUS_OPTIONS: Array<{ value: 'ALL' | StudentStatus; label: string }> = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'SUSPENDED', label: 'Suspended' },
  { value: 'INACTIVE', label: 'Inactive' },
  { value: 'GRADUATED', label: 'Graduated' },
  { value: 'TRANSFERRED', label: 'Transferred' },
  { value: 'WITHDRAWN', label: 'Withdrawn' },
];

const VALID_STATUS_VALUES = new Set<string>([
  'ACTIVE',
  'SUSPENDED',
  'INACTIVE',
  'GRADUATED',
  'TRANSFERRED',
  'WITHDRAWN',
]);

function readInitialFilters(): {
  status: 'ALL' | StudentStatus;
  archiveScope: 'active' | 'archived' | 'all';
} {
  try {
    const params = new URLSearchParams(window.location.search);
    const rawArchive = params.get('archive')?.trim().toLowerCase();
    const rawStatus = params.get('status')?.trim().toUpperCase();
    const rawTab = params.get('tab')?.trim().toLowerCase();

    if (rawArchive === 'archived' || rawTab === 'archived') {
      return { status: 'ALL', archiveScope: 'archived' };
    }
    const archiveScope: 'active' | 'archived' | 'all' = rawArchive === 'all' ? 'all' : 'active';
    if (rawStatus && VALID_STATUS_VALUES.has(rawStatus)) {
      return { status: rawStatus as StudentStatus, archiveScope };
    }
    if (rawTab && VALID_STATUS_VALUES.has(rawTab.toUpperCase())) {
      return { status: rawTab.toUpperCase() as StudentStatus, archiveScope };
    }
  } catch {
    // ignore URL parsing errors
  }
  return { status: 'ALL', archiveScope: 'active' };
}

const STATUS_LABEL: Record<StudentStatus, string> = {
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
  INACTIVE: 'Inactive',
  GRADUATED: 'Graduated',
  TRANSFERRED: 'Transferred',
  WITHDRAWN: 'Withdrawn',
};

const RELATIONSHIP_LABEL: Record<GuardianRelationship, string> = {
  MOTHER: 'Mother',
  FATHER: 'Father',
  GUARDIAN: 'Guardian',
  SPONSOR: 'Sponsor',
  OTHER: 'Other',
};

const GENDER_LABEL: Record<Gender, string> = {
  FEMALE: 'Female',
  MALE: 'Male',
  OTHER: 'Other',
};

function formatStudentName(s: StudentWithGuardians): string {
  return [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ');
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function statusTextClass(status: StudentStatus): string {
  switch (status) {
    case 'ACTIVE':
      return 'text-[#228B22] dark:text-[#4ade80] font-medium';
    case 'SUSPENDED':
      return 'text-amber-700 dark:text-amber-400 font-medium';
    case 'INACTIVE':
      return 'text-slate-400 dark:text-slate-500 font-medium';
    case 'GRADUATED':
      return 'text-slate-700 dark:text-slate-300 font-medium';
    case 'TRANSFERRED':
      return 'text-amber-700 dark:text-amber-400 font-medium';
    case 'WITHDRAWN':
      return 'text-slate-500 dark:text-slate-400 font-medium';
  }
}

export function StudentsPage() {
  const { user, activeContext, activeRoleKey, serverContext, contexts, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [schools, setSchools] = useState<SchoolWithCount[]>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>('');
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);

  const [students, setStudents] = useState<StudentDetailRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<StudentSummaryStats>({
    total: 0,
    active: 0,
    graduated: 0,
    transferred: 0,
    withdrawn: 0,
    guardiansLinked: 0,
    archived: 0,
  });
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | StudentStatus>(
    () => readInitialFilters().status
  );
  const [archiveScope, setArchiveScope] = useState<'active' | 'archived' | 'all'>(
    () => readInitialFilters().archiveScope
  );
  const [gradeFilter, setGradeFilter] = useState<string>('ALL');
  const [streamFilter, setStreamFilter] = useState<string>('ALL');
  const [campusFilter, setCampusFilter] = useState<string>('ALL');

  const syncFilterUrl = useCallback(
    (nextStatus: 'ALL' | StudentStatus, nextArchive: 'active' | 'archived' | 'all') => {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('tab');
        if (nextStatus === 'ALL') {
          url.searchParams.delete('status');
        } else {
          url.searchParams.set('status', nextStatus.toLowerCase());
        }
        if (nextArchive === 'active') {
          url.searchParams.delete('archive');
        } else {
          url.searchParams.set('archive', nextArchive);
        }
        window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
      } catch {
        // ignore history errors
      }
    },
    []
  );

  const handleStatusChange = useCallback(
    (nextStatus: 'ALL' | StudentStatus) => {
      setStatusFilter(nextStatus);
      syncFilterUrl(nextStatus, archiveScope);
    },
    [archiveScope, syncFilterUrl]
  );

  const handleArchiveScopeChange = useCallback(
    (nextArchive: 'active' | 'archived' | 'all') => {
      setArchiveScope(nextArchive);
      syncFilterUrl(statusFilter, nextArchive);
    },
    [statusFilter, syncFilterUrl]
  );

  const handleResetFilters = useCallback(() => {
    setStatusFilter('ALL');
    setArchiveScope('active');
    setGradeFilter('ALL');
    setStreamFilter('ALL');
    setCampusFilter('ALL');
    syncFilterUrl('ALL', 'active');
  }, [syncFilterUrl]);

  const [enrollOpen, setEnrollOpen] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const [selectedStudent, setSelectedStudent] = useState<StudentDetailRecord | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<StudentDetailRecord | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<StudentDetailRecord | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [statusTarget, setStatusTarget] = useState<{
    student: StudentDetailRecord;
    nextStatus: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE';
  } | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const [guardianFormOpen, setGuardianFormOpen] = useState(false);
  const [linkingGuardian, setLinkingGuardian] = useState(false);
  const [unlinkingGuardianId, setUnlinkingGuardianId] = useState<string | null>(null);

  const [enrollForm, setEnrollForm] = useState({
    firstName: '',
    middleName: '',
    lastName: '',
    dateOfBirth: '2015-01-15',
    gender: 'FEMALE' as Gender,
    gradeLevel: 'Grade 4',
    stream: '',
    campusId: '',
    nationalNemisUpi: '',
    medicalNotes: '',
  });

  const [editForm, setEditForm] = useState({
    firstName: '',
    middleName: '',
    lastName: '',
    dateOfBirth: '',
    gender: 'FEMALE' as Gender,
    gradeLevel: '',
    stream: '',
    campusId: '',
    status: 'ACTIVE' as StudentStatus,
    nationalNemisUpi: '',
    medicalNotes: '',
  });

  const [guardianForm, setGuardianForm] = useState({
    fullName: '',
    phone: '',
    email: '',
    occupation: '',
    relationship: 'MOTHER' as GuardianRelationship,
    isPrimary: true,
    isEmergencyContact: true,
  });
  const verificationPolicy = useContactVerificationPolicy();
  const guardianPhoneOtp = useContactOtpVerification({
    kind: 'phone',
    value: guardianForm.phone,
    contextLabel: guardianForm.fullName.trim() || undefined,
    enabled: guardianFormOpen,
    onNotify: notify,
  });
  const guardianEmailOtp = useContactOtpVerification({
    kind: 'email',
    value: guardianForm.email,
    contextLabel: guardianForm.fullName.trim() || undefined,
    checkUnique: false,
    enabled: guardianFormOpen,
    onNotify: notify,
  });

  const activeOrganizationId = activeContext?.organizationId ?? null;
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const isPlatformAllMode = isPlatformAdmin && !activeOrganizationId;
  const isAllSchools = isPlatformAllMode && (!selectedSchoolId || selectedSchoolId === 'ALL');
  const isDevRoleOverride = Boolean(serverContext?.isDevRoleOverride);

  const canViewArchived = useMemo(() => {
    if (isPlatformAdmin) return true;
    if (isDevRoleOverride) {
      return (
        activeContext?.scope === 'ORGANIZATION' &&
        (activeRoleKey === 'organization_admin' ||
          activeContext.roleKeys.includes('organization_admin') ||
          Boolean(serverContext?.roleKeys.includes('organization_admin')))
      );
    }
    if (!activeOrganizationId) return false;
    return contexts.some(
      (c) =>
        c.organizationId === activeOrganizationId &&
        c.scope === 'ORGANIZATION' &&
        c.roleKeys.includes('organization_admin')
    );
  }, [isPlatformAdmin, isDevRoleOverride, activeContext, activeRoleKey, serverContext, activeOrganizationId, contexts]);

  useEffect(() => {
    if (!canViewArchived && archiveScope !== 'active') {
      handleArchiveScopeChange('active');
    }
  }, [canViewArchived, archiveScope, handleArchiveScopeChange]);

  // Derive effective permissions for the currently selected school
  const schoolPermissions = useMemo(() => {
    if (!selectedSchoolId || selectedSchoolId === 'ALL' || !activeOrganizationId) return new Set<string>();
    const perms = new Set<string>();
    for (const ctx of contexts) {
      if (
        ctx.organizationId === activeOrganizationId &&
        (ctx.scope === 'ORGANIZATION' || ctx.schoolId === selectedSchoolId)
      ) {
        for (const p of ctx.permissions) perms.add(p);
      }
    }
    return perms;
  }, [contexts, activeOrganizationId, selectedSchoolId]);

  const canCreate = isPlatformAdmin || schoolPermissions.has('student.create') || hasPermission('student.create');
  const canUpdate = isPlatformAdmin || schoolPermissions.has('student.update') || hasPermission('student.update');
  const canDelete = isPlatformAdmin || schoolPermissions.has('student.delete') || hasPermission('student.delete');

  const selectedSchool = useMemo(
    () => (selectedSchoolId === 'ALL' ? null : schools.find((s) => s.id === selectedSchoolId) ?? null),
    [schools, selectedSchoolId]
  );

  // Strict UX invariant: hide campus UI completely for STANDALONE schools
  const isMultiCampus = selectedSchool?.operatingModel === 'MULTI_CAMPUS';

  const loadSchools = useCallback(async () => {
    if (isPlatformAllMode) {
      try {
        const data = await apiFetch<{ schools: SchoolWithCount[] }>('/platform/schools');
        setSchools(data.schools);
        setSelectedSchoolId((prev) =>
          prev && (prev === 'ALL' || data.schools.some((s) => s.id === prev)) ? prev : 'ALL'
        );
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Failed to load schools.');
      }
      return;
    }
    if (!activeOrganizationId) {
      setSchools([]);
      setSelectedSchoolId('');
      return;
    }
    try {
      const data = await apiFetch<{ schools: SchoolWithCount[] }>(
        `/organizations/${activeOrganizationId}/schools`
      );
      setSchools(data.schools);
      if (data.schools.length > 0) {
        const matchedSchoolId =
          activeContext?.schoolId &&
          data.schools.find((s) => s.id === activeContext.schoolId)?.id;
        setSelectedSchoolId((prev) =>
          matchedSchoolId ||
          (prev && data.schools.some((s) => s.id === prev) ? prev : data.schools[0].id)
        );
      } else {
        setSelectedSchoolId('');
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load schools.');
    }
  }, [activeOrganizationId, activeContext?.schoolId, notify, isPlatformAllMode]);

  const loadCampuses = useCallback(async () => {
    if (!selectedSchoolId || selectedSchoolId === 'ALL') {
      setCampuses([]);
      return;
    }
    try {
      const data = await apiFetch<{ campuses: CampusRecord[] }>(
        `/schools/${selectedSchoolId}/campuses`
      );
      setCampuses(data.campuses);
      setCampusFilter('ALL');
      setEnrollForm((prev) => ({
        ...prev,
        campusId: data.campuses[0]?.id ?? '',
      }));
    } catch {
      setCampuses([]);
    }
  }, [selectedSchoolId]);

  const loadStudents = useCallback(async () => {
    const effectiveArchiveScope = canViewArchived ? archiveScope : 'active';
    if (isPlatformAllMode && (!selectedSchoolId || selectedSchoolId === 'ALL')) {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (search.trim()) params.set('search', search.trim());
        if (statusFilter !== 'ALL') params.set('status', statusFilter);
        if (effectiveArchiveScope !== 'active') params.set('archiveScope', effectiveArchiveScope);
        const data = await apiFetch<{
          students: StudentDetailRecord[];
          total: number;
          stats: StudentSummaryStats;
        }>(`/platform/students?${params.toString()}`);
        setStudents(data.students);
        setTotal(data.total);
        setStats(data.stats);
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Failed to load platform students.');
        setStudents([]);
        setTotal(0);
      } finally {
        setLoading(false);
        setHasLoaded(true);
      }
      return;
    }
    if (!selectedSchoolId || selectedSchoolId === 'ALL') {
      setStudents([]);
      setTotal(0);
      return;
    }
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (isMultiCampus && campusFilter !== 'ALL') params.set('campusId', campusFilter);
      if (effectiveArchiveScope !== 'active') params.set('archiveScope', effectiveArchiveScope);
      params.set('limit', '100');
      params.set('offset', '0');

      const data = await apiFetch<{
        items: StudentDetailRecord[];
        total: number;
        stats: StudentSummaryStats;
      }>(`/schools/${selectedSchoolId}/students?${params.toString()}`);

      setStudents(data.items);
      setTotal(data.total);
      setStats(data.stats);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load students.');
      setStudents([]);
      setTotal(0);
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [selectedSchoolId, search, statusFilter, campusFilter, isMultiCampus, notify, isPlatformAllMode, canViewArchived, archiveScope]);

  useEffect(() => {
    void loadSchools();
  }, [loadSchools]);

  useEffect(() => {
    void loadCampuses();
  }, [loadCampuses]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadStudents();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadStudents]);

  const openDetail = (student: StudentDetailRecord) => {
    setSelectedStudent(student);
    setGuardianFormOpen(false);
    guardianPhoneOtp.reset();
    guardianEmailOtp.reset();
    setEditForm({
      firstName: student.firstName,
      middleName: student.middleName ?? '',
      lastName: student.lastName,
      dateOfBirth: student.dateOfBirth,
      gender: student.gender,
      gradeLevel: student.gradeLevel,
      stream: student.stream ?? '',
      campusId: student.campusId,
      status: student.status,
      nationalNemisUpi: student.nationalNemisUpi ?? '',
      medicalNotes: student.medicalNotes ?? '',
    });
  };

  const handleEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId) return;
    const trimmedStream = enrollForm.stream.trim();
    if (!trimmedStream) {
      notify('error', 'Stream is required.');
      return;
    }
    setEnrolling(true);
    try {
      const payload: Record<string, unknown> = {
        firstName: enrollForm.firstName.trim(),
        middleName: enrollForm.middleName.trim() || null,
        lastName: enrollForm.lastName.trim(),
        dateOfBirth: enrollForm.dateOfBirth,
        gender: enrollForm.gender,
        gradeLevel: enrollForm.gradeLevel.trim(),
        stream: trimmedStream,
        nationalNemisUpi: enrollForm.nationalNemisUpi.trim() || null,
        medicalNotes: enrollForm.medicalNotes.trim() || null,
      };
      if (isMultiCampus && enrollForm.campusId) {
        payload.campusId = enrollForm.campusId;
      }
      const created = await apiFetch<{ student: { admissionNumber: string } }>(
        `/schools/${selectedSchoolId}/students`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
      notify(
        'success',
        `Enrolled ${enrollForm.firstName} ${enrollForm.lastName} as ${created.student.admissionNumber}.`
      );
      setEnrollOpen(false);
      setEnrollForm({
        firstName: '',
        middleName: '',
        lastName: '',
        dateOfBirth: '2015-01-15',
        gender: 'FEMALE',
        gradeLevel: 'Grade 4',
        stream: '',
        campusId: campuses[0]?.id ?? '',
        nationalNemisUpi: '',
        medicalNotes: '',
      });
      await loadStudents();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to enroll student.');
    } finally {
      setEnrolling(false);
    }
  };

  const handleSeedSample = async () => {
    if (!selectedSchoolId) return;
    setSeeding(true);
    try {
      const res = await apiFetch<{ createdCount: number }>(
        `/schools/${selectedSchoolId}/students/seed-sample`,
        { method: 'POST' }
      );
      if (res.createdCount > 0) {
        notify('success', `Loaded ${res.createdCount} sample students with guardians.`);
      } else {
        notify('success', 'Sample students are already loaded for this school.');
      }
      await loadStudents();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load sample students.');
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
        ? `/platform/students/export?${params.toString()}`
        : (() => {
            if (!selectedSchoolId) return null;
            if (isMultiCampus && campusFilter !== 'ALL') params.set('campusId', campusFilter);
            return `/schools/${selectedSchoolId}/students/export?${params.toString()}`;
          })();

      if (!endpoint) {
        notify('error', 'Select a school before exporting students.');
        return;
      }

      setExportingFormat(format);
      try {
        const { blob, filename } = await apiFetchBlob(endpoint);
        downloadBlob(blob, filename ?? `students.${format}`);
        notify(
          'success',
          format === 'xlsx' ? 'Students exported to Excel.' : 'Students exported to CSV.'
        );
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Unable to export student registry.');
      } finally {
        setExportingFormat(null);
      }
    },
    [
      archiveScope,
      campusFilter,
      canViewArchived,
      isAllSchools,
      isMultiCampus,
      notify,
      search,
      selectedSchoolId,
      statusFilter,
    ]
  );

  const handleSaveEdit = async (e: React.FormEvent): Promise<boolean> => {
    e.preventDefault();
    if (!selectedStudent || selectedStudent.deletedAt) return false;
    const trimmedStream = editForm.stream.trim();
    if (!trimmedStream) {
      notify('error', 'Stream is required.');
      return false;
    }
    setEditSaving(true);
    try {
      const payload: Record<string, unknown> = {
        firstName: editForm.firstName.trim(),
        middleName: editForm.middleName.trim() || null,
        lastName: editForm.lastName.trim(),
        dateOfBirth: editForm.dateOfBirth,
        gender: editForm.gender,
        gradeLevel: editForm.gradeLevel.trim(),
        stream: trimmedStream,
        status: editForm.status,
        nationalNemisUpi: editForm.nationalNemisUpi.trim() || null,
        medicalNotes: editForm.medicalNotes.trim() || null,
      };
      if (isMultiCampus && editForm.campusId) {
        payload.campusId = editForm.campusId;
      }
      const res = await apiFetch<{ student: StudentWithGuardians }>(
        `/students/${selectedStudent.id}`,
        { method: 'PATCH', body: JSON.stringify(payload) }
      );
      setSelectedStudent((prev) => ({
        ...res.student,
        organizationName: prev?.organizationName,
        schoolName: prev?.schoolName,
      }));
      notify('success', 'Student record updated.');
      await loadStudents();
      return true;
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update student.');
      return false;
    } finally {
      setEditSaving(false);
    }
  };

  const handleArchiveConfirm = async (reason?: string) => {
    if (!archiveTarget) return;
    setArchiving(true);
    try {
      await apiFetch(`/students/${archiveTarget.id}`, {
        method: 'DELETE',
        body: JSON.stringify(reason ? { reason } : {}),
      });
      notify('success', `Archived ${formatStudentName(archiveTarget)}.`);
      setArchiveTarget(null);
      if (selectedStudent?.id === archiveTarget.id) {
        setSelectedStudent(null);
      }
      await loadStudents();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to archive student.');
    } finally {
      setArchiving(false);
    }
  };

  const handleRestoreConfirm = async () => {
    if (!restoreTarget) return;
    setRestoring(true);
    try {
      const res = await apiFetch<{ student: StudentWithGuardians }>(
        `/students/${restoreTarget.id}/restore`,
        { method: 'POST' }
      );
      notify('success', `Reactivated ${formatStudentName(restoreTarget)}.`);
      setRestoreTarget(null);
      if (selectedStudent?.id === restoreTarget.id) {
        if (archiveScope === 'archived') {
          setSelectedStudent(null);
        } else {
          setSelectedStudent((prev) => ({
            ...res.student,
            organizationName: prev?.organizationName,
            schoolName: prev?.schoolName,
          }));
        }
      }
      await loadStudents();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to reactivate student.');
    } finally {
      setRestoring(false);
    }
  };

  const handleConfirmStudentStatus = async (reason?: string) => {
    if (!statusTarget) return;
    setUpdatingStatus(true);
    try {
      const { student, nextStatus } = statusTarget;
      const res = await apiFetch<{ student: StudentWithGuardians }>(`/students/${student.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          ...(nextStatus !== 'ACTIVE' && reason ? { reason } : {}),
        }),
      });
      setStatusTarget(null);
      if (selectedStudent?.id === student.id) {
        setSelectedStudent((prev) =>
          prev ? { ...res.student, organizationName: prev.organizationName, schoolName: prev.schoolName } : prev
        );
      }
      await loadStudents();
      const name = formatStudentName(student);
      notify(
        'success',
        nextStatus === 'SUSPENDED'
          ? `${name} suspended.`
          : nextStatus === 'INACTIVE'
            ? `${name} deactivated.`
            : `${name} activated.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update student status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleLinkGuardian = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent) return;
    if (verificationPolicy.requirePhone && !guardianPhoneOtp.verified) {
      notify('error', 'Please verify the guardian phone number before adding.');
      return;
    }
    if (verificationPolicy.requireEmail && guardianForm.email.trim() && !guardianEmailOtp.verified) {
      notify('error', 'Please verify the guardian email address before adding.');
      return;
    }
    setLinkingGuardian(true);
    try {
      const res = await apiFetch<{ student: StudentWithGuardians }>(
        `/students/${selectedStudent.id}/guardians`,
        {
          method: 'POST',
          body: JSON.stringify({
            fullName: guardianForm.fullName.trim(),
            phone: guardianForm.phone.trim(),
            email: guardianForm.email.trim() || '',
            occupation: guardianForm.occupation.trim() || null,
            relationship: guardianForm.relationship,
            isPrimary: guardianForm.isPrimary,
            isEmergencyContact: guardianForm.isEmergencyContact,
            ...(verificationPolicy.requirePhone && guardianPhoneOtp.verificationToken
              ? { phoneVerificationToken: guardianPhoneOtp.verificationToken }
              : {}),
            ...(guardianEmailOtp.verificationToken
              ? { emailVerificationToken: guardianEmailOtp.verificationToken }
              : {}),
          }),
        }
      );
      setSelectedStudent(res.student);
      setGuardianFormOpen(false);
      setGuardianForm({
        fullName: '',
        phone: '',
        email: '',
        occupation: '',
        relationship: 'MOTHER',
        isPrimary: false,
        isEmergencyContact: true,
      });
      guardianPhoneOtp.reset();
      guardianEmailOtp.reset();
      notify('success', 'Guardian linked to student.');
      await loadStudents();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to link guardian.');
    } finally {
      setLinkingGuardian(false);
    }
  };

  const handleUnlinkGuardian = async (guardianId: string) => {
    if (!selectedStudent) return;
    setUnlinkingGuardianId(guardianId);
    try {
      const res = await apiFetch<{ student: StudentWithGuardians }>(
        `/students/${selectedStudent.id}/guardians/${guardianId}`,
        { method: 'DELETE' }
      );
      setSelectedStudent(res.student);
      notify('success', 'Guardian removed from student profile.');
      await loadStudents();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to remove guardian.');
    } finally {
      setUnlinkingGuardianId(null);
    }
  };

  const columns: ColumnDef<StudentDetailRecord>[] = useMemo(() => {
    const base: ColumnDef<StudentDetailRecord>[] = [
      {
        key: 'admissionNumber',
        header: 'Admission No.',
        sortable: true,
        sortValue: (row) => row.admissionNumber.toLowerCase(),
        render: (row) => (
          <span
            className={`font-mono text-xs font-medium tabular-nums whitespace-nowrap ${
              row.deletedAt
                ? 'text-slate-500 dark:text-slate-400'
                : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {row.admissionNumber}
          </span>
        ),
      },
      {
        key: 'name',
        header: 'Student',
        sortable: true,
        sortValue: (row) => formatStudentName(row).toLowerCase(),
        render: (row) => {
          const fullName = formatStudentName(row);
          return (
            <div className={`flex items-center gap-3 min-w-0 ${row.deletedAt ? 'opacity-70' : ''}`}>
              <span
                aria-hidden="true"
                className="w-8 h-8 rounded-lg bg-[#228B22]/10 dark:bg-[#228B22]/20 text-[#1B6E1B] dark:text-[#4ade80] font-display text-[11px] font-bold inline-flex items-center justify-center shrink-0"
              >
                {getInitials(fullName)}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                  {fullName}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {GENDER_LABEL[row.gender]} · DOB{' '}
                  <span className="font-mono tabular-nums">{row.dateOfBirth}</span>
                  {row.nationalNemisUpi && (
                    <>
                      {' · '}
                      <span className="font-mono tabular-nums">{row.nationalNemisUpi}</span>
                    </>
                  )}
                </p>
              </div>
            </div>
          );
        },
      },
      {
        key: 'grade',
        header: 'Grade / Stream',
        sortable: true,
        sortValue: (row) => `${row.gradeLevel} ${row.stream ?? ''}`.toLowerCase(),
        render: (row) => (
          <div className="whitespace-nowrap">
            <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
              {row.gradeLevel}
            </p>
            {row.stream && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {row.stream}
              </p>
            )}
          </div>
        ),
      },
    ];

    if (isAllSchools || isMultiCampus) {
      base.push({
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

    base.push(
      {
        key: 'status',
        header: 'Status',
        sortable: true,
        sortValue: (row) => row.status,
        render: (row) => (
          <span className="text-xs whitespace-nowrap">
            <span className={statusTextClass(row.status)}>{STATUS_LABEL[row.status]}</span>
            {row.deletedAt && (
              <span className="text-slate-500 dark:text-slate-400"> · Archived</span>
            )}
          </span>
        ),
      },
      {
        key: 'guardian',
        header: 'Primary Guardian',
        render: (row) => {
          const primary = row.guardians[0];
          if (!primary) {
            return <span className="text-xs text-slate-400 dark:text-slate-500">None linked</span>;
          }
          return (
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                {primary.fullName}
                <span className="text-slate-400 dark:text-slate-500 font-normal">
                  {' '}· {RELATIONSHIP_LABEL[primary.relationship]}
                </span>
              </p>
              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums truncate mt-0.5">
                {primary.phone}
              </p>
            </div>
          );
        },
      }
    );

    if (canUpdate || canViewArchived) {
      base.push({
        key: 'actions',
        header: 'Actions',
        align: 'right',
        render: (row) => {
          const name = formatStudentName(row);
          return (
            <div
              className="inline-flex items-center justify-end gap-1 whitespace-nowrap"
              onClick={(e) => e.stopPropagation()}
            >
              {row.deletedAt ? (
                canViewArchived ? (
                  <IconActionButton
                    tooltip="Reactivate"
                    ariaLabel={`Reactivate ${name}`}
                    onClick={() => setRestoreTarget(row)}
                    className={ICON_ACTION_CLASSES.activate}
                  >
                    <RotateCcw className="w-[15px] h-[15px]" />
                  </IconActionButton>
                ) : null
              ) : canUpdate ? (
                <>
                  <IconActionButton
                    tooltip="Edit"
                    ariaLabel={`Edit ${name}`}
                    onClick={() => navigate(`/app/students/${encodeURIComponent(row.id)}/edit`)}
                    className={ICON_ACTION_CLASSES.activate}
                  >
                    <Pencil className="w-[15px] h-[15px]" />
                  </IconActionButton>
                  {(row.status === 'SUSPENDED' || row.status === 'INACTIVE') && (
                    <IconActionButton
                      tooltip="Activate"
                      ariaLabel={`Activate ${name}`}
                      onClick={() => setStatusTarget({ student: row, nextStatus: 'ACTIVE' })}
                      className={ICON_ACTION_CLASSES.activate}
                    >
                      <Power className="w-[15px] h-[15px]" />
                    </IconActionButton>
                  )}
                  {row.status !== 'SUSPENDED' && (
                    <IconActionButton
                      tooltip="Suspend"
                      ariaLabel={`Suspend ${name}`}
                      onClick={() => setStatusTarget({ student: row, nextStatus: 'SUSPENDED' })}
                      className={ICON_ACTION_CLASSES.suspend}
                    >
                      <PauseCircle className="w-[15px] h-[15px]" />
                    </IconActionButton>
                  )}
                  {row.status !== 'INACTIVE' && (
                    <IconActionButton
                      tooltip="Deactivate"
                      ariaLabel={`Deactivate ${name}`}
                      onClick={() => setStatusTarget({ student: row, nextStatus: 'INACTIVE' })}
                      className={ICON_ACTION_CLASSES.deactivate}
                    >
                      <PowerOff className="w-[15px] h-[15px]" />
                    </IconActionButton>
                  )}
                </>
              ) : null}
            </div>
          );
        },
      });
    }

    return base;
  }, [isMultiCampus, isAllSchools, selectedSchool?.name, canUpdate, canViewArchived, navigate]);

  if (!activeContext && !isPlatformAdmin) {
    return (
      <AppShell title="Students">
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-8 text-center">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Select or create a school first
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Student enrollment records are strictly scoped to a school and campus inside an active organization.
          </p>
          <button
            type="button"
            onClick={() => navigate('/app/schools')}
            className="mt-5 px-4 py-2 text-sm font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors"
          >
            Go to Schools
          </button>
        </div>
      </AppShell>
    );
  }

  const isInitialLoading = loading && !hasLoaded;
  const isRefreshing = loading && hasLoaded;
  const headerDisplayName = isAllSchools
    ? 'All Organizations'
    : selectedSchool?.name ?? 'Student Directory';
  const headerSubtitle = isAllSchools
    ? `Platform-wide student registry · ${total} matching record${total === 1 ? '' : 's'}`
    : selectedSchool
      ? `${selectedSchool.code ? `${selectedSchool.code} · ` : ''}${
          selectedSchool.operatingModel === 'MULTI_CAMPUS' ? 'Multi-Campus' : 'Standalone'
        } · Manage enrollment, placements, and guardian links`
      : 'Choose a school to inspect student enrollment and guardians.';
  const headerLogoUrl = isAllSchools ? null : selectedSchool?.logoUrl ?? null;

  const gradeOptions = useMemo(() => {
    const set = new Set<string>();
    for (const s of students) {
      if (s.gradeLevel?.trim()) set.add(s.gradeLevel.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [students]);

  const streamOptions = useMemo(() => {
    const set = new Set<string>();
    for (const s of students) {
      if (s.stream?.trim()) set.add(s.stream.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [students]);

  const displayedStudents = useMemo(
    () =>
      students.filter((s) => {
        if (gradeFilter !== 'ALL' && (s.gradeLevel?.trim() ?? '') !== gradeFilter) return false;
        if (streamFilter !== 'ALL' && (s.stream?.trim() ?? '') !== streamFilter) return false;
        return true;
      }),
    [students, gradeFilter, streamFilter]
  );

  const hasActiveFilters =
    statusFilter !== 'ALL' ||
    archiveScope !== 'active' ||
    gradeFilter !== 'ALL' ||
    streamFilter !== 'ALL' ||
    campusFilter !== 'ALL';

  const statusCountByValue: Partial<Record<StudentStatus, number>> = {
    ACTIVE: stats.active,
    SUSPENDED: stats.suspended ?? 0,
    INACTIVE: stats.inactive ?? 0,
    GRADUATED: stats.graduated,
    TRANSFERRED: stats.transferred,
    WITHDRAWN: stats.withdrawn,
  };

  return (
    <AppShell
      title="Student List"
      breadcrumb={selectedSchool ? `Students · ${selectedSchool.name}` : 'Students'}
    >
      <div className="space-y-6">
        {/* Scoped Header Banner & Embedded KPI Strip */}
        <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 sm:px-6 py-4 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229] flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-white/95 dark:bg-slate-900 ring-1 ring-white/25 flex items-center justify-center shrink-0 overflow-hidden">
                {headerLogoUrl ? (
                  <img
                    src={headerLogoUrl}
                    alt={`${headerDisplayName} logo`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="font-display text-sm font-bold text-[#1B6E1B] dark:text-[#4ade80]">
                    {getInitials(headerDisplayName)}
                  </span>
                )}
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold tracking-tight text-white truncate">
                  {headerDisplayName}
                </h2>
                <p className="mt-0.5 text-xs text-emerald-100/90 truncate">
                  {headerSubtitle}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {(schools.length > 1 || isPlatformAllMode) && (
                <select
                  id="school-select"
                  aria-label="Select school"
                  value={selectedSchoolId}
                  onChange={(e) => setSelectedSchoolId(e.target.value)}
                  className="h-9 px-3 rounded-lg border border-white/25 bg-white/15 hover:bg-white/20 text-xs font-medium text-white transition-colors focus:outline-none focus:ring-2 focus:ring-white/40"
                >
                  {isPlatformAllMode && (
                    <option value="ALL" className="text-slate-900 bg-white">
                      All schools (all organizations)
                    </option>
                  )}
                  {schools.map((s) => (
                    <option key={s.id} value={s.id} className="text-slate-900 bg-white">
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <InfoCardStrip
            embedded
            loading={isInitialLoading}
            items={[
              {
                label: 'Total students',
                value: stats.total,
                icon: Users,
              },
              {
                label: 'Active',
                value: stats.active,
                tone: 'positive',
                icon: UserCheck,
                hint:
                  stats.total > 0
                    ? `${Math.round((stats.active / stats.total) * 100)}% of total`
                    : undefined,
              },
              {
                label: 'Graduated / Transferred',
                value: stats.graduated + stats.transferred,
                icon: GraduationCap,
              },
              {
                label: 'Guardians linked',
                value: stats.guardiansLinked,
                icon: ShieldCheck,
              },
            ]}
          />
        </section>

        {/* Unified Students Table */}
        <DataTable
          columns={columns}
          rows={displayedStudents}
          rowKey={(r) => r.id}
          countLabel="students"
          totalUnfilteredCount={
            gradeFilter !== 'ALL' || streamFilter !== 'ALL' ? displayedStudents.length : total
          }
          loading={isInitialLoading}
          refreshing={isRefreshing}
          refreshingLabel="Refreshing students…"
          onRefresh={loadStudents}
          searchable
          searchPlaceholder="Search name, admission no., NEMIS UPI, or guardian phone no.…"
          searchValue={search}
          onSearchChange={setSearch}
          onRowClick={(student) => navigate(`/app/students/${encodeURIComponent(student.id)}`)}
          toolbar={
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter by student status"
                value={statusFilter}
                onChange={(e) => handleStatusChange(e.target.value as 'ALL' | StudentStatus)}
                className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
              >
                {STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.value === 'ALL'
                      ? opt.label
                      : `${opt.label} (${statusCountByValue[opt.value] ?? 0})`}
                  </option>
                ))}
              </select>

              {gradeOptions.length > 0 && (
                <select
                  aria-label="Filter by grade level"
                  value={gradeFilter}
                  onChange={(e) => setGradeFilter(e.target.value)}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                >
                  <option value="ALL">All grades</option>
                  {gradeOptions.map((grade) => (
                    <option key={grade} value={grade}>
                      {grade}
                    </option>
                  ))}
                </select>
              )}

              {streamOptions.length > 0 && (
                <select
                  aria-label="Filter by stream"
                  value={streamFilter}
                  onChange={(e) => setStreamFilter(e.target.value)}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                >
                  <option value="ALL">All streams</option>
                  {streamOptions.map((stream) => (
                    <option key={stream} value={stream}>
                      {stream}
                    </option>
                  ))}
                </select>
              )}

              {isMultiCampus && campuses.length > 0 && (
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

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="h-9 px-2.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap"
                >
                  Reset filters
                </button>
              )}
            </div>
          }
          exportConfig={{
            onExport: handleExport,
            exporting: Boolean(exportingFormat),
            exportingFormat,
          }}
          actions={
            selectedSchoolId && !isAllSchools && canCreate ? (
              <button
                type="button"
                onClick={() => navigate('/app/students/new')}
                className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Enroll student</span>
              </button>
            ) : undefined
          }
          emptyTitle={
            archiveScope === 'archived' && !search && statusFilter === 'ALL'
              ? 'No archived students'
              : search || hasActiveFilters
                ? 'No matching students'
                : 'No students enrolled yet'
          }
          emptyDescription={
            archiveScope === 'archived' && !search && statusFilter === 'ALL'
              ? 'Archived student records will appear here for read-only review.'
              : search || hasActiveFilters
                ? 'Adjust your search or filters to view more student records.'
                : isAllSchools
                  ? 'No student records exist across organizations yet. Select a specific school to enroll students.'
                  : 'Enroll your first student or load a realistic sample roster to explore guardian links and status tracking.'
          }
          emptyAction={
            archiveScope === 'active' &&
            !isAllSchools &&
            !search &&
            !hasActiveFilters &&
            canCreate ? (
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => navigate('/app/students/new')}
                  className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors"
                >
                  Enroll student
                </button>
                <button
                  type="button"
                  disabled={seeding}
                  onClick={handleSeedSample}
                  className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-60"
                >
                  {seeding ? 'Loading sample students…' : 'Load sample students'}
                </button>
              </div>
            ) : undefined
          }
        />
      </div>

      {/* Enroll Student Modal */}
      {enrollOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="enroll-modal-title"
        >
          <div className="w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl">
            <div className="px-6 py-3.5 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229] flex items-center justify-between gap-4 shrink-0">
              <div>
                <h3
                  id="enroll-modal-title"
                  className="font-display text-base font-semibold text-white"
                >
                  Enroll student
                </h3>
                <p className="text-xs text-emerald-100/90 mt-0.5">
                  {selectedSchool?.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEnrollOpen(false)}
                aria-label="Close enrollment dialog"
                className="w-8 h-8 -mr-1 inline-flex items-center justify-center rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors focus-visible:outline-2 focus-visible:outline-white shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleEnroll} className="flex flex-col flex-1 min-h-0">
              <div className="overflow-y-auto flex-1 grid grid-cols-1 lg:grid-cols-12 lg:divide-x divide-slate-200 dark:divide-slate-800">
                {/* Left Column: Identity & Admission */}
                <div className="lg:col-span-7 p-5 space-y-4">
                  <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Identity &amp; admission
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <FormFieldLabel htmlFor="enroll-admission-number" label="Admission Number" />
                      <div
                        id="enroll-admission-number"
                        className="w-full h-9.5 px-3 flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 text-xs text-slate-600 dark:text-slate-400"
                      >
                        <span>Generated by system</span>
                        <span className="font-mono text-[11px] text-[#1B6E1B] dark:text-[#4ade80]">
                          Auto
                        </span>
                      </div>
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="enroll-nemis-upi" label="NEMIS UPI" optional />
                      <input
                        id="enroll-nemis-upi"
                        value={enrollForm.nationalNemisUpi}
                        onChange={(e) =>
                          setEnrollForm((p) => ({ ...p, nationalNemisUpi: e.target.value }))
                        }
                        placeholder="e.g. NEM-482910"
                        className="w-full h-9.5 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <div>
                      <FormFieldLabel htmlFor="enroll-first-name" label="First Name" required />
                      <input
                        id="enroll-first-name"
                        required
                        aria-required="true"
                        value={enrollForm.firstName}
                        onChange={(e) => setEnrollForm((p) => ({ ...p, firstName: e.target.value }))}
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="enroll-middle-name" label="Middle Name" optional />
                      <input
                        id="enroll-middle-name"
                        value={enrollForm.middleName}
                        onChange={(e) => setEnrollForm((p) => ({ ...p, middleName: e.target.value }))}
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="enroll-last-name" label="Last Name" required />
                      <input
                        id="enroll-last-name"
                        required
                        aria-required="true"
                        value={enrollForm.lastName}
                        onChange={(e) => setEnrollForm((p) => ({ ...p, lastName: e.target.value }))}
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <FormFieldLabel label="Date of Birth" required />
                      <DatePicker
                        required
                        value={enrollForm.dateOfBirth}
                        max={new Date().toISOString().slice(0, 10)}
                        placeholder="Select date of birth"
                        ariaLabel="Date of Birth"
                        onChange={(next) => setEnrollForm((p) => ({ ...p, dateOfBirth: next }))}
                      />
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="enroll-gender" label="Gender" required />
                      <select
                        id="enroll-gender"
                        required
                        aria-required="true"
                        value={enrollForm.gender}
                        onChange={(e) =>
                          setEnrollForm((p) => ({ ...p, gender: e.target.value as Gender }))
                        }
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      >
                        <option value="FEMALE">Female</option>
                        <option value="MALE">Male</option>
                        <option value="OTHER">Other</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Right Column: Placement & Medical Notes */}
                <div className="lg:col-span-5 p-5 space-y-4 border-t lg:border-t-0 border-slate-200 dark:border-slate-800">
                  <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Placement &amp; health
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <FormFieldLabel htmlFor="enroll-grade-level" label="Grade Level" required />
                      <input
                        id="enroll-grade-level"
                        required
                        aria-required="true"
                        value={enrollForm.gradeLevel}
                        onChange={(e) => setEnrollForm((p) => ({ ...p, gradeLevel: e.target.value }))}
                        placeholder="e.g. Grade 4, Form 2"
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="enroll-stream" label="Stream" required />
                      <input
                        id="enroll-stream"
                        required
                        aria-required="true"
                        value={enrollForm.stream}
                        onChange={(e) => setEnrollForm((p) => ({ ...p, stream: e.target.value }))}
                        placeholder="e.g. East, Blue"
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                  </div>

                  {isMultiCampus && campuses.length > 0 && (
                    <div>
                      <FormFieldLabel htmlFor="enroll-campus" label="Campus" required />
                      <select
                        id="enroll-campus"
                        required
                        aria-required="true"
                        value={enrollForm.campusId}
                        onChange={(e) => setEnrollForm((p) => ({ ...p, campusId: e.target.value }))}
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      >
                        {campuses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.code})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <FormFieldLabel htmlFor="enroll-medical-notes" label="Medical Notes" optional />
                    <textarea
                      id="enroll-medical-notes"
                      rows={isMultiCampus && campuses.length > 0 ? 3 : 4}
                      value={enrollForm.medicalNotes}
                      onChange={(e) => setEnrollForm((p) => ({ ...p, medicalNotes: e.target.value }))}
                      placeholder="Allergies, medication, or emergency notes"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    />
                  </div>
                </div>
              </div>

              <div className="px-6 py-3.5 bg-slate-50 dark:bg-slate-900/80 flex items-center justify-end gap-2.5 border-t border-slate-200 dark:border-slate-800 shrink-0">
                <button
                  type="button"
                  onClick={() => setEnrollOpen(false)}
                  className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={enrolling}
                  className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  {enrolling ? 'Enrolling…' : 'Enroll student'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Student Detail & Guardians Centered Modal */}
      {selectedStudent && (
        <StudentDetailModal
          student={selectedStudent}
          isMultiCampus={isMultiCampus}
          isAllSchools={isAllSchools}
          campuses={campuses}
          canUpdate={canUpdate}
          canDelete={canDelete}
          canRestore={canViewArchived}
          suppressEscape={Boolean(archiveTarget || restoreTarget)}
          editForm={editForm}
          setEditForm={setEditForm}
          editSaving={editSaving}
          onSaveEdit={handleSaveEdit}
          onArchiveClick={(s) => setArchiveTarget(s)}
          onRestoreClick={(s) => setRestoreTarget(s)}
          guardianFormOpen={guardianFormOpen}
          setGuardianFormOpen={setGuardianFormOpen}
          guardianForm={guardianForm}
          setGuardianForm={setGuardianForm}
          linkingGuardian={linkingGuardian}
          unlinkingGuardianId={unlinkingGuardianId}
          onLinkGuardian={handleLinkGuardian}
          onUnlinkGuardian={handleUnlinkGuardian}
          verificationPolicy={verificationPolicy}
          guardianPhoneOtp={guardianPhoneOtp}
          guardianEmailOtp={guardianEmailOtp}
          onClose={() => {
            setSelectedStudent(null);
            setGuardianFormOpen(false);
            guardianPhoneOtp.reset();
            guardianEmailOtp.reset();
          }}
        />
      )}

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title="Archive student record"
        description={
          archiveTarget
            ? `Archive ${formatStudentName(archiveTarget)} (${archiveTarget.admissionNumber})? The student will be hidden from active rosters while keeping historical records and audit logs intact.`
            : ''
        }
        confirmLabel="Archive student"
        destructive
        showReason
        reasonLabel="Reason for archiving"
        reasonPlaceholder="Provide the reason for archiving this student record..."
        busy={archiving}
        onConfirm={handleArchiveConfirm}
        onCancel={() => setArchiveTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(restoreTarget)}
        title="Reactivate student record"
        description={
          restoreTarget
            ? `Reactivate ${formatStudentName(restoreTarget)} (${restoreTarget.admissionNumber})? The student will return to active rosters with status set to Active.`
            : ''
        }
        confirmLabel="Reactivate student"
        busy={restoring}
        onConfirm={handleRestoreConfirm}
        onCancel={() => setRestoreTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={
          statusTarget?.nextStatus === 'SUSPENDED'
            ? 'Suspend student'
            : statusTarget?.nextStatus === 'INACTIVE'
              ? 'Deactivate student'
              : 'Activate student'
        }
        description={
          statusTarget
            ? statusTarget.nextStatus === 'SUSPENDED'
              ? `Suspend ${formatStudentName(statusTarget.student)} (${statusTarget.student.admissionNumber})? Historical records and guardian links remain intact.`
              : statusTarget.nextStatus === 'INACTIVE'
                ? `Deactivate ${formatStudentName(statusTarget.student)} (${statusTarget.student.admissionNumber})? The student will remain visible in rosters as Inactive and can be reactivated later.`
                : `Activate ${formatStudentName(statusTarget.student)} (${statusTarget.student.admissionNumber})? Their status will return to Active.`
            : ''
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
            ? 'Provide the reason for suspending this student...'
            : 'Provide the reason for deactivating this student...'
        }
        busy={updatingStatus}
        onConfirm={handleConfirmStudentStatus}
        onCancel={() => setStatusTarget(null)}
      />
    </AppShell>
  );
}
