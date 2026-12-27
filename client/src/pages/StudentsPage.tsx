import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Phone,
  Plus,
  Search,
  Trash2,
  UserPlus,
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
} from '../../../shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { DataTable, type ColumnDef } from '../components/DataTable.tsx';
import { DatePicker } from '../components/DatePicker.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { InfoCard } from '../components/InfoCard.tsx';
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

interface SchoolWithCount extends SchoolRecord {
  campusCount?: number;
}

const STATUS_OPTIONS: Array<{ value: 'ALL' | StudentStatus; label: string }> = [
  { value: 'ALL', label: 'All' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'GRADUATED', label: 'Graduated' },
  { value: 'TRANSFERRED', label: 'Transferred' },
  { value: 'WITHDRAWN', label: 'Withdrawn' },
];

const STATUS_LABEL: Record<StudentStatus, string> = {
  ACTIVE: 'Active',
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

function statusTextClass(status: StudentStatus): string {
  switch (status) {
    case 'ACTIVE':
      return 'text-[#228B22] dark:text-[#4ade80] font-medium';
    case 'GRADUATED':
      return 'text-slate-700 dark:text-slate-300 font-medium';
    case 'TRANSFERRED':
      return 'text-amber-700 dark:text-amber-400 font-medium';
    case 'WITHDRAWN':
      return 'text-slate-500 dark:text-slate-400 font-medium';
  }
}

export function StudentsPage() {
  const { user, activeContext, contexts, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [schools, setSchools] = useState<SchoolWithCount[]>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>('');
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);

  const [students, setStudents] = useState<Array<StudentWithGuardians & { tenantName?: string; schoolName?: string }>>([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<StudentSummaryStats>({
    total: 0,
    active: 0,
    graduated: 0,
    transferred: 0,
    withdrawn: 0,
    guardiansLinked: 0,
  });
  const [loading, setLoading] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | StudentStatus>('ALL');
  const [campusFilter, setCampusFilter] = useState<string>('ALL');

  const [enrollOpen, setEnrollOpen] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const [selectedStudent, setSelectedStudent] = useState<StudentWithGuardians | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<StudentWithGuardians | null>(null);
  const [archiving, setArchiving] = useState(false);

  const [guardianFormOpen, setGuardianFormOpen] = useState(false);
  const [linkingGuardian, setLinkingGuardian] = useState(false);
  const [unlinkingGuardianId, setUnlinkingGuardianId] = useState<string | null>(null);

  const [enrollForm, setEnrollForm] = useState({
    admissionNumber: '',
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

  const activeTenantId = activeContext?.tenantId ?? null;
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const isPlatformAllMode = isPlatformAdmin && !activeTenantId;
  const isAllSchools = isPlatformAllMode && (!selectedSchoolId || selectedSchoolId === 'ALL');

  // Derive effective permissions for the currently selected school
  const schoolPermissions = useMemo(() => {
    if (!selectedSchoolId || selectedSchoolId === 'ALL' || !activeTenantId) return new Set<string>();
    const perms = new Set<string>();
    for (const ctx of contexts) {
      if (
        ctx.tenantId === activeTenantId &&
        (ctx.scope === 'TENANT' || ctx.schoolId === selectedSchoolId)
      ) {
        for (const p of ctx.permissions) perms.add(p);
      }
    }
    return perms;
  }, [contexts, activeTenantId, selectedSchoolId]);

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
    if (!activeTenantId) {
      setSchools([]);
      setSelectedSchoolId('');
      return;
    }
    try {
      const data = await apiFetch<{ schools: SchoolWithCount[] }>(
        `/tenants/${activeTenantId}/schools`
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
  }, [activeTenantId, activeContext?.schoolId, notify, isPlatformAllMode]);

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
    if (isPlatformAllMode && (!selectedSchoolId || selectedSchoolId === 'ALL')) {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (search.trim()) params.set('search', search.trim());
        if (statusFilter !== 'ALL') params.set('status', statusFilter);
        const data = await apiFetch<{
          students: Array<StudentWithGuardians & { tenantName?: string; schoolName?: string }>;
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
      params.set('limit', '100');
      params.set('offset', '0');

      const data = await apiFetch<{
        items: StudentWithGuardians[];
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
    }
  }, [selectedSchoolId, search, statusFilter, campusFilter, isMultiCampus, notify, isPlatformAllMode]);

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

  const openDetail = (student: StudentWithGuardians) => {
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
        admissionNumber: enrollForm.admissionNumber.trim(),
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
      await apiFetch(`/schools/${selectedSchoolId}/students`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      notify('success', `Enrolled ${enrollForm.firstName} ${enrollForm.lastName}.`);
      setEnrollOpen(false);
      setEnrollForm({
        admissionNumber: '',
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

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent) return;
    const trimmedStream = editForm.stream.trim();
    if (!trimmedStream) {
      notify('error', 'Stream is required.');
      return;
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
      setSelectedStudent(res.student);
      notify('success', 'Student record updated.');
      await loadStudents();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update student.');
    } finally {
      setEditSaving(false);
    }
  };

  const handleArchiveConfirm = async () => {
    if (!archiveTarget) return;
    setArchiving(true);
    try {
      await apiFetch(`/students/${archiveTarget.id}`, { method: 'DELETE' });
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

  const columns: ColumnDef<StudentWithGuardians & { tenantName?: string; schoolName?: string }>[] = useMemo(() => {
    const base: ColumnDef<StudentWithGuardians & { tenantName?: string; schoolName?: string }>[] = [
      {
        key: 'admissionNumber',
        header: 'Admission No.',
        render: (row) => (
          <span className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
            {row.admissionNumber}
          </span>
        ),
      },
      {
        key: 'name',
        header: 'Student',
        render: (row) => (
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
              {formatStudentName(row)}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {GENDER_LABEL[row.gender]} · DOB <span className="font-mono tabular-nums">{row.dateOfBirth}</span>
            </p>
          </div>
        ),
      },
      {
        key: 'grade',
        header: 'Grade / Stream',
        render: (row) => (
          <span className="text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
            {row.gradeLevel}
            {row.stream ? ` · ${row.stream}` : ''}
          </span>
        ),
      },
    ];

    if (isAllSchools) {
      base.push({
        key: 'school',
        header: 'School',
        render: (row) => (
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
              {row.schoolName ?? '—'}
            </p>
            {row.tenantName && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {row.tenantName}
              </p>
            )}
          </div>
        ),
      });
    }

    if (isMultiCampus || isAllSchools) {
      base.push({
        key: 'campus',
        header: 'Campus',
        render: (row) => (
          <span className="text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
            {row.campusName ?? 'Default'}
          </span>
        ),
      });
    }

    base.push(
      {
        key: 'status',
        header: 'Status',
        render: (row) => (
          <span className={`text-xs whitespace-nowrap ${statusTextClass(row.status)}`}>
            {STATUS_LABEL[row.status]}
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
              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                {primary.phone}
              </p>
            </div>
          );
        },
      }
    );

    return base;
  }, [isMultiCampus, isAllSchools]);

  if (!activeContext && !isPlatformAdmin) {
    return (
      <AppShell title="Students">
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-8 text-center">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Select or create a school first
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Student enrollment records are strictly scoped to a school and campus inside an active tenant organization.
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

  return (
    <AppShell
      title="Students"
      actions={
        selectedSchoolId && !isAllSchools && canCreate ? (
          <button
            type="button"
            onClick={() => setEnrollOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Enroll student</span>
          </button>
        ) : null
      }
    >
      {/* School selector row */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            {isAllSchools ? 'All Organizations' : selectedSchool ? selectedSchool.name : 'Student Directory'}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {isAllSchools
              ? `Platform-wide student directory · ${total} matching record${total === 1 ? '' : 's'}`
              : selectedSchool
                ? `${selectedSchool.code} · ${
                    selectedSchool.operatingModel === 'MULTI_CAMPUS' ? 'Multi-Campus' : 'Standalone'
                  } · ${total} matching record${total === 1 ? '' : 's'}`
                : 'Choose a school to inspect student enrollment and guardians.'}
          </p>
        </div>

        {(schools.length > 1 || isPlatformAllMode) && (
          <div className="flex items-center gap-2">
            <label htmlFor="school-select" className="text-xs font-medium text-slate-500 dark:text-slate-400">
              School
            </label>
            <select
              id="school-select"
              value={selectedSchoolId}
              onChange={(e) => setSelectedSchoolId(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
            >
              {isPlatformAllMode && <option value="ALL">All schools (all organizations)</option>}
              {schools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* 4-column summary strip */}
      <div className="mt-5 grid grid-cols-2 lg:grid-cols-4 gap-4">
        <InfoCard label="Total Students" value={stats.total} />
        <InfoCard label="Active" value={stats.active} tone="positive" />
        <InfoCard
          label="Graduated / Transferred"
          value={stats.graduated + stats.transferred}
        />
        <InfoCard label="Guardians Linked" value={stats.guardiansLinked} />
      </div>

      {/* Filters toolbar */}
      <div className="mt-5 flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by admission no., name, grade, NEMIS, or guardian…"
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-[#228B22]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 overflow-x-auto"
            role="group"
            aria-label="Filter by student status"
          >
            {STATUS_OPTIONS.map((opt) => {
              const active = statusFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setStatusFilter(opt.value)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#228B22] text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {isMultiCampus && campuses.length > 0 && (
            <select
              aria-label="Filter by campus"
              value={campusFilter}
              onChange={(e) => setCampusFilter(e.target.value)}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
            >
              <option value="ALL">All campuses</option>
              {campuses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Students Table */}
      <div className="mt-4">
        <DataTable
          columns={columns}
          rows={students}
          rowKey={(r) => r.id}
          loading={loading}
          onRowClick={openDetail}
          emptyTitle={
            search || statusFilter !== 'ALL' || campusFilter !== 'ALL'
              ? 'No matching students'
              : 'No students enrolled yet'
          }
          emptyDescription={
            search || statusFilter !== 'ALL' || campusFilter !== 'ALL'
              ? 'Adjust your search or status filter to view more student records.'
              : isAllSchools
                ? 'No student records exist across organizations yet. Select a specific school to enroll students.'
                : 'Enroll your first student or load a realistic sample roster to explore guardian links and status tracking.'
          }
          emptyAction={
            !isAllSchools && !search && statusFilter === 'ALL' && campusFilter === 'ALL' && canCreate ? (
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setEnrollOpen(true)}
                  className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors"
                >
                  Enroll student
                </button>
                <button
                  type="button"
                  disabled={seeding}
                  onClick={handleSeedSample}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-60"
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
                      <FormFieldLabel htmlFor="enroll-admission-number" label="Admission Number" required />
                      <input
                        id="enroll-admission-number"
                        required
                        aria-required="true"
                        value={enrollForm.admissionNumber}
                        onChange={(e) =>
                          setEnrollForm((p) => ({ ...p, admissionNumber: e.target.value }))
                        }
                        placeholder="e.g. SAV/2026/007"
                        className="w-full h-9.5 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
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

      {/* Student Detail & Guardians Slide-Over Drawer */}
      {selectedStudent && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="student-detail-title"
        >
          <div className="flex-1" onClick={() => setSelectedStudent(null)} aria-hidden="true" />
          <div className="relative w-full max-w-5xl h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-6 py-3.5 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229] flex items-start justify-between gap-4 shrink-0">
              <div className="min-w-0">
                <h3
                  id="student-detail-title"
                  className="font-display text-lg font-semibold text-white truncate"
                >
                  {formatStudentName(selectedStudent)}
                </h3>
                <p className="mt-0.5 text-xs text-emerald-100/90 font-mono tabular-nums">
                  <span className="text-white">{selectedStudent.admissionNumber}</span>
                  {selectedStudent.nationalNemisUpi ? ` · ${selectedStudent.nationalNemisUpi}` : ''}
                  {` · `}<span className="font-sans font-medium text-white">{STATUS_LABEL[selectedStudent.status]}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStudent(null)}
                aria-label="Close student profile"
                className="w-8 h-8 -mr-1 inline-flex items-center justify-center rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors focus-visible:outline-2 focus-visible:outline-white shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 lg:divide-x divide-slate-200 dark:divide-slate-800">
              {/* Left Column: Profile edit form */}
              <div className="lg:col-span-7 p-6 flex flex-col justify-between gap-6">
                <form onSubmit={handleSaveEdit} className="space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Student profile
                    </h4>
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      Admitted {selectedStudent.admissionDate}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <FormFieldLabel htmlFor="edit-first-name" label="First Name" required={canUpdate} tone="muted" />
                      <input
                        id="edit-first-name"
                        required={canUpdate}
                        aria-required={canUpdate || undefined}
                        disabled={!canUpdate}
                        value={editForm.firstName}
                        onChange={(e) => setEditForm((p) => ({ ...p, firstName: e.target.value }))}
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="edit-middle-name" label="Middle Name" optional={canUpdate} tone="muted" />
                      <input
                        id="edit-middle-name"
                        disabled={!canUpdate}
                        value={editForm.middleName}
                        onChange={(e) => setEditForm((p) => ({ ...p, middleName: e.target.value }))}
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="edit-last-name" label="Last Name" required={canUpdate} tone="muted" />
                      <input
                        id="edit-last-name"
                        required={canUpdate}
                        aria-required={canUpdate || undefined}
                        disabled={!canUpdate}
                        value={editForm.lastName}
                        onChange={(e) => setEditForm((p) => ({ ...p, lastName: e.target.value }))}
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <FormFieldLabel htmlFor="edit-grade-level" label="Grade Level" required={canUpdate} tone="muted" />
                      <input
                        id="edit-grade-level"
                        required={canUpdate}
                        aria-required={canUpdate || undefined}
                        disabled={!canUpdate}
                        value={editForm.gradeLevel}
                        onChange={(e) => setEditForm((p) => ({ ...p, gradeLevel: e.target.value }))}
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="edit-stream" label="Stream" required={canUpdate} tone="muted" />
                      <input
                        id="edit-stream"
                        required={canUpdate}
                        aria-required={canUpdate || undefined}
                        disabled={!canUpdate}
                        value={editForm.stream}
                        onChange={(e) => setEditForm((p) => ({ ...p, stream: e.target.value }))}
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="edit-status" label="Status" required={canUpdate} tone="muted" />
                      <select
                        id="edit-status"
                        required={canUpdate}
                        aria-required={canUpdate || undefined}
                        disabled={!canUpdate}
                        value={editForm.status}
                        onChange={(e) =>
                          setEditForm((p) => ({ ...p, status: e.target.value as StudentStatus }))
                        }
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      >
                        <option value="ACTIVE">Active</option>
                        <option value="GRADUATED">Graduated</option>
                        <option value="TRANSFERRED">Transferred</option>
                        <option value="WITHDRAWN">Withdrawn</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <FormFieldLabel htmlFor="edit-nemis-upi" label="NEMIS UPI" optional={canUpdate} tone="muted" />
                      <input
                        id="edit-nemis-upi"
                        disabled={!canUpdate}
                        value={editForm.nationalNemisUpi}
                        onChange={(e) =>
                          setEditForm((p) => ({ ...p, nationalNemisUpi: e.target.value }))
                        }
                        className="w-full h-9.5 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                    <div>
                      <FormFieldLabel label="Date of Birth" required={canUpdate} tone="muted" />
                      <DatePicker
                        size="sm"
                        required={canUpdate}
                        disabled={!canUpdate}
                        value={editForm.dateOfBirth}
                        max={new Date().toISOString().slice(0, 10)}
                        placeholder="Select date of birth"
                        ariaLabel="Date of Birth"
                        onChange={(next) => setEditForm((p) => ({ ...p, dateOfBirth: next }))}
                      />
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="edit-gender" label="Gender" required={canUpdate} tone="muted" />
                      <select
                        id="edit-gender"
                        required={canUpdate}
                        aria-required={canUpdate || undefined}
                        disabled={!canUpdate}
                        value={editForm.gender}
                        onChange={(e) =>
                          setEditForm((p) => ({ ...p, gender: e.target.value as Gender }))
                        }
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      >
                        <option value="FEMALE">Female</option>
                        <option value="MALE">Male</option>
                        <option value="OTHER">Other</option>
                      </select>
                    </div>
                  </div>

                  {isMultiCampus && campuses.length > 0 && (
                    <div>
                      <FormFieldLabel htmlFor="edit-campus" label="Campus" required={canUpdate} tone="muted" />
                      <select
                        id="edit-campus"
                        required={canUpdate}
                        aria-required={canUpdate || undefined}
                        disabled={!canUpdate}
                        value={editForm.campusId}
                        onChange={(e) => setEditForm((p) => ({ ...p, campusId: e.target.value }))}
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-[#228B22]"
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
                    <FormFieldLabel htmlFor="edit-medical-notes" label="Medical Notes" optional={canUpdate} tone="muted" />
                    <textarea
                      id="edit-medical-notes"
                      rows={3}
                      disabled={!canUpdate}
                      value={editForm.medicalNotes}
                      onChange={(e) => setEditForm((p) => ({ ...p, medicalNotes: e.target.value }))}
                      placeholder="No medical notes recorded"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    />
                  </div>

                  {canUpdate && (
                    <div className="flex justify-end pt-1">
                      <button
                        type="submit"
                        disabled={editSaving}
                        className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        {editSaving ? 'Saving…' : 'Save changes'}
                      </button>
                    </div>
                  )}
                </form>

                {/* Soft-delete / archive */}
                {canDelete && (
                  <section className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                    <div>
                      <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Archive student record
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Soft-deletes from active rosters while preserving audit history.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setArchiveTarget(selectedStudent)}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors whitespace-nowrap shrink-0"
                    >
                      Archive student
                    </button>
                  </section>
                )}
              </div>

              {/* Right Column: Guardians Section */}
              <section className="lg:col-span-5 p-6 border-t lg:border-t-0 border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Guardians &amp; emergency contacts
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      {selectedStudent.guardians.length} linked
                    </p>
                  </div>
                  {canUpdate && !guardianFormOpen && (
                    <button
                      type="button"
                      onClick={() => setGuardianFormOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Link guardian</span>
                    </button>
                  )}
                </div>

                {guardianFormOpen && (
                  <form
                    onSubmit={handleLinkGuardian}
                    className="pb-4 border-b border-slate-200 dark:border-slate-800 space-y-3"
                  >
                    <div className="space-y-3">
                      <div>
                        <FormFieldLabel htmlFor="guardian-full-name" label="Full Name" required />
                        <input
                          id="guardian-full-name"
                          required
                          aria-required="true"
                          value={guardianForm.fullName}
                          onChange={(e) =>
                            setGuardianForm((p) => ({ ...p, fullName: e.target.value }))
                          }
                          className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                        />
                      </div>
                      <VerifiedContactField
                        id="guardian-phone"
                        label="Phone"
                        type="tel"
                        value={guardianForm.phone}
                        placeholder="+254 712 345 678"
                        maxLength={32}
                        required
                        showVerify={verificationPolicy.requirePhone}
                        canVerify={guardianPhoneOtp.canVerify}
                        verified={guardianPhoneOtp.verified}
                        checking={guardianPhoneOtp.checking}
                        otpSent={guardianPhoneOtp.otpSent}
                        otp={guardianPhoneOtp.otp}
                        otpSending={guardianPhoneOtp.otpSending}
                        otpVerifying={guardianPhoneOtp.otpVerifying}
                        otpError={guardianPhoneOtp.otpError}
                        otpPreview={guardianPhoneOtp.otpPreview}
                        previewHint="SMS verification code (preview):"
                        cooldownRemaining={guardianPhoneOtp.cooldownRemaining}
                        inputClassName="font-mono"
                        otpAriaLabel="Guardian phone verification code"
                        verifiedLabel="Guardian phone number verified"
                        onChange={(val) => {
                          guardianPhoneOtp.handleValueChange(val);
                          setGuardianForm((p) => ({ ...p, phone: val }));
                        }}
                        onSendOtp={guardianPhoneOtp.sendOtp}
                        onOtpChange={guardianPhoneOtp.setOtp}
                        onConfirmOtp={guardianPhoneOtp.confirmOtp}
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <FormFieldLabel htmlFor="guardian-relationship" label="Relationship" required />
                        <select
                          id="guardian-relationship"
                          required
                          aria-required="true"
                          value={guardianForm.relationship}
                          onChange={(e) =>
                            setGuardianForm((p) => ({
                              ...p,
                              relationship: e.target.value as GuardianRelationship,
                            }))
                          }
                          className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                        >
                          <option value="MOTHER">Mother</option>
                          <option value="FATHER">Father</option>
                          <option value="GUARDIAN">Guardian</option>
                          <option value="SPONSOR">Sponsor</option>
                          <option value="OTHER">Other</option>
                        </select>
                      </div>
                      <div>
                        <FormFieldLabel htmlFor="guardian-occupation" label="Occupation" optional />
                        <input
                          id="guardian-occupation"
                          value={guardianForm.occupation}
                          onChange={(e) =>
                            setGuardianForm((p) => ({ ...p, occupation: e.target.value }))
                          }
                          className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                        />
                      </div>
                    </div>

                    <VerifiedContactField
                      id="guardian-email"
                      label="Email"
                      type="email"
                      value={guardianForm.email}
                      placeholder="guardian@example.com"
                      maxLength={160}
                      required={false}
                      showVerify={verificationPolicy.requireEmail && Boolean(guardianForm.email.trim())}
                      canVerify={guardianEmailOtp.canVerify}
                      verified={guardianEmailOtp.verified}
                      checking={guardianEmailOtp.checking}
                      otpSent={guardianEmailOtp.otpSent}
                      otp={guardianEmailOtp.otp}
                      otpSending={guardianEmailOtp.otpSending}
                      otpVerifying={guardianEmailOtp.otpVerifying}
                      otpError={guardianEmailOtp.otpError}
                      otpPreview={guardianEmailOtp.otpPreview}
                      previewHint="Enter the 6-digit code sent to this email."
                      cooldownRemaining={guardianEmailOtp.cooldownRemaining}
                      otpAriaLabel="Guardian email verification code"
                      verifiedLabel="Verified email address"
                      onChange={(val) => {
                        guardianEmailOtp.handleValueChange(val);
                        setGuardianForm((p) => ({ ...p, email: val }));
                      }}
                      onSendOtp={guardianEmailOtp.sendOtp}
                      onOtpChange={guardianEmailOtp.setOtp}
                      onConfirmOtp={guardianEmailOtp.confirmOtp}
                    />

                    <div className="flex flex-wrap items-center gap-5 pt-1 text-xs text-slate-700 dark:text-slate-300">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={guardianForm.isPrimary}
                          onChange={(e) =>
                            setGuardianForm((p) => ({ ...p, isPrimary: e.target.checked }))
                          }
                          className="accent-[#228B22]"
                        />
                        Primary guardian
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={guardianForm.isEmergencyContact}
                          onChange={(e) =>
                            setGuardianForm((p) => ({
                              ...p,
                              isEmergencyContact: e.target.checked,
                            }))
                          }
                          className="accent-[#228B22]"
                        />
                        Emergency contact
                      </label>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => {
                          setGuardianFormOpen(false);
                          guardianPhoneOtp.reset();
                          guardianEmailOtp.reset();
                        }}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={
                          linkingGuardian ||
                          (verificationPolicy.requirePhone && !guardianPhoneOtp.verified) ||
                          (verificationPolicy.requireEmail && Boolean(guardianForm.email.trim()) && !guardianEmailOtp.verified)
                        }
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                      >
                        {linkingGuardian ? 'Linking…' : 'Add guardian'}
                      </button>
                    </div>
                  </form>
                )}

                {selectedStudent.guardians.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No guardians linked to this student yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
                    {selectedStudent.guardians.map((g) => (
                      <div key={g.linkId} className="py-3.5 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                            {g.fullName}
                            <span className="ml-1.5 text-xs font-normal text-slate-500 dark:text-slate-400">
                              · {RELATIONSHIP_LABEL[g.relationship]}
                              {g.isPrimary ? ' · Primary' : ''}
                              {g.isEmergencyContact ? ' · Emergency' : ''}
                            </span>
                          </p>
                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                              <Phone className="w-3 h-3 text-slate-400" />
                              <span>{g.phone}</span>
                              {g.phoneVerifiedAt && (
                                <VerifiedBadgeIcon
                                  label="Verified phone number"
                                  verifiedAt={g.phoneVerifiedAt}
                                  className="w-3.5 h-3.5"
                                />
                              )}
                            </span>
                            {g.email && (
                              <span className="inline-flex items-center gap-1">
                                <span>· {g.email}</span>
                                {g.emailVerifiedAt && (
                                  <VerifiedBadgeIcon
                                    label="Verified email address"
                                    verifiedAt={g.emailVerifiedAt}
                                    className="w-3.5 h-3.5"
                                  />
                                )}
                              </span>
                            )}
                            {g.occupation && <span>· {g.occupation}</span>}
                          </p>
                        </div>
                        {canUpdate && (
                          <button
                            type="button"
                            disabled={unlinkingGuardianId === g.guardianId}
                            onClick={() => handleUnlinkGuardian(g.guardianId)}
                            aria-label={`Remove guardian ${g.fullName}`}
                            className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-colors disabled:opacity-50 shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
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
        busy={archiving}
        onConfirm={handleArchiveConfirm}
        onCancel={() => setArchiveTarget(null)}
      />
    </AppShell>
  );
}
