import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Briefcase, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react';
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
} from '../../../shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { DataTable, type ColumnDef } from '../components/DataTable.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { InfoCard } from '../components/InfoCard.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { VerifiedBadgeIcon } from '../components/VerifiedBadgeIcon.tsx';
import { VerifiedContactField } from '../components/VerifiedContactField.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import {
  useContactOtpVerification,
  useContactVerificationPolicy,
} from '../lib/useContactVerification.ts';

function staffStatusClass(status: StaffStatus): string {
  if (status === 'ACTIVE') return 'text-[#228B22] dark:text-[#4ade80] font-medium';
  if (status === 'ON_LEAVE') return 'text-[#FF6347] dark:text-[#FF8A75] font-medium';
  return 'text-slate-500 dark:text-slate-400 font-medium';
}

const STATUS_LABEL: Record<StaffStatus, string> = {
  ACTIVE: 'Active',
  ON_LEAVE: 'On Leave',
  INACTIVE: 'Inactive',
};

export function StaffPage() {
  const { user, activeContext, contexts, hasPermission } = useAuth();
  const { notify } = useToast();

  const [schools, setSchools] = useState<SchoolRecord[]>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState('');
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);
  const [staffList, setStaffList] = useState<Array<StaffWithAssignments & { tenantName?: string; schoolName?: string }>>([]);
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [subjects, setSubjects] = useState<SubjectRecord[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYearRecord[]>([]);

  const [loading, setLoading] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | StaffStatus>('ALL');
  const [campusFilter, setCampusFilter] = useState('ALL');

  const [addOpen, setAddOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [selectedStaff, setSelectedStaff] = useState<StaffWithAssignments | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<StaffWithAssignments | null>(null);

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

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const isPlatformAllMode = isPlatformAdmin && !activeContext?.tenantId;
  const isAllSchools = isPlatformAllMode && (!selectedSchoolId || selectedSchoolId === 'ALL');
  const canManage = isPlatformAdmin || !activeContext || hasPermission('staff.manage');
  const editPhoneOtp = useContactOtpVerification({
    kind: 'phone',
    value: editForm.phone,
    contextLabel: editForm.fullName.trim() || selectedStaff?.fullName || undefined,
    checkUnique: false,
    enabled: Boolean(selectedStaff) && canManage,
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
      const tenantId = activeContext?.tenantId;
      if (!tenantId) {
        setSchools([]);
        setSelectedSchoolId('');
        return;
      }
      try {
        const res = await apiFetch<{ schools: SchoolRecord[] }>(`/tenants/${tenantId}/schools`);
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
          .filter((c) => c.tenantId === tenantId && c.schoolId)
          .map((c) => ({
            id: c.schoolId!,
            tenantId,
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
  }, [activeContext?.tenantId, activeContext?.schoolId, contexts, isPlatformAllMode, notify]);

  const selectedSchool = useMemo(
    () => (selectedSchoolId === 'ALL' ? null : schools.find((s) => s.id === selectedSchoolId) ?? null),
    [schools, selectedSchoolId]
  );
  const isStandalone = selectedSchool?.operatingModel === 'STANDALONE';

  const loadData = useCallback(async () => {
    if (isPlatformAllMode && (!selectedSchoolId || selectedSchoolId === 'ALL')) {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (search.trim()) params.set('search', search.trim());
        if (statusFilter !== 'ALL') params.set('status', statusFilter);
        const staffRes = await apiFetch<{
          staff: Array<StaffWithAssignments & { tenantName?: string; schoolName?: string }>;
        }>(`/platform/staff?${params.toString()}`);
        setStaffList(staffRes.staff);
        setCampuses([]);
        setClasses([]);
        setSubjects([]);
        setAcademicYears([]);
        setSelectedStaff((prev) => (prev ? staffRes.staff.find((s) => s.id === prev.id) ?? null : null));
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Unable to load platform staff directory.');
      } finally {
        setLoading(false);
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

      const [staffRes, campusRes, acadRes] = await Promise.all([
        apiFetch<{ staff: StaffWithAssignments[] }>(`/schools/${selectedSchoolId}/staff?${params.toString()}`),
        apiFetch<{ campuses: CampusRecord[] }>(`/schools/${selectedSchoolId}/campuses`),
        apiFetch<{ classes: ClassRecord[]; subjects: SubjectRecord[]; academicYears: AcademicYearRecord[] }>(
          `/schools/${selectedSchoolId}/academics`
        ).catch(() => ({ classes: [], subjects: [], academicYears: [] })),
      ]);

      setStaffList(staffRes.staff);
      setCampuses(campusRes.campuses.filter((c) => c.status === 'ACTIVE'));
      setClasses(acadRes.classes);
      setSubjects(acadRes.subjects);
      setAcademicYears(acadRes.academicYears);
      setSelectedStaff((prev) => (prev ? staffRes.staff.find((s) => s.id === prev.id) ?? null : null));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load staff directory.');
    } finally {
      setLoading(false);
    }
  }, [selectedSchoolId, search, statusFilter, campusFilter, notify, isPlatformAllMode]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const stats = useMemo(() => {
    let active = 0;
    let totalAssignments = 0;
    const classTeacherIds = new Set<string>();
    for (const s of staffList) {
      if (s.status === 'ACTIVE') active += 1;
      totalAssignments += s.assignments.length;
      if (s.assignments.some((a) => a.roleType === 'CLASS_TEACHER')) classTeacherIds.add(s.id);
    }
    return {
      total: staffList.length,
      active,
      classTeachers: classTeacherIds.size,
      totalAssignments,
    };
  }, [staffList]);

  const openDrawer = (member: StaffWithAssignments) => {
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

  const handleUpdateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStaff) return;
    if (
      verificationPolicy.requirePhone &&
      editForm.phone.trim() &&
      !editPhoneAlreadyVerified &&
      !editPhoneOtp.verified
    ) {
      notify('error', 'Please verify the updated phone number before saving.');
      return;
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
      setSelectedStaff(res.staff);
      editPhoneOtp.reset();
      await loadData();
      notify('success', 'Staff profile updated.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update staff profile.');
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

  const handleArchiveStaff = async () => {
    if (!archiveTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(`/staff/${archiveTarget.id}`, { method: 'DELETE' });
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

  const columns = useMemo<
    ColumnDef<StaffWithAssignments & { tenantName?: string; schoolName?: string }>[]
  >(() => {
    const cols: ColumnDef<StaffWithAssignments & { tenantName?: string; schoolName?: string }>[] = [
      {
        key: 'name',
        header: 'Staff Member',
        render: (row) => (
          <div>
            <p className="font-medium text-slate-900 dark:text-slate-100">{row.fullName}</p>
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400">{row.staffNumber}</p>
          </div>
        ),
      },
      {
        key: 'role',
        header: 'Designation',
        render: (row) => (
          <div>
            <p className="text-slate-900 dark:text-slate-100">{row.designation}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">{row.department ?? 'General'}</p>
          </div>
        ),
      },
    ];
    if (isAllSchools) {
      cols.push({
        key: 'school',
        header: 'School',
        render: (row) => (
          <div>
            <p className="text-xs font-medium text-slate-800 dark:text-slate-200">{row.schoolName ?? '—'}</p>
            {row.tenantName && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{row.tenantName}</p>
            )}
          </div>
        ),
      });
    }
    if (!isStandalone || isAllSchools) {
      cols.push({
        key: 'campus',
        header: 'Campus',
        render: (row) => row.campusName ?? '—',
      });
    }
    cols.push(
      {
        key: 'assignments',
        header: 'Assignments',
        align: 'right',
        render: (row) => <span className="font-mono text-xs tabular-nums">{row.assignments.length}</span>,
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => <span className={`text-xs ${staffStatusClass(row.status)}`}>{STATUS_LABEL[row.status]}</span>,
      }
    );
    return cols;
  }, [isStandalone, isAllSchools]);

  return (
    <AppShell
      title="Staff"
      actions={
        <div className="flex items-center gap-2">
          {(schools.length > 1 || isPlatformAllMode) && (
            <select
              aria-label="Select school"
              value={selectedSchoolId}
              onChange={(e) => setSelectedSchoolId(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              {isPlatformAllMode && <option value="ALL">All schools (all organizations)</option>}
              {schools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
          {canManage && selectedSchoolId && !isAllSchools && (
            <button
              type="button"
              onClick={() => {
                setCreateForm((f) => ({ ...f, campusId: campuses[0]?.id ?? '' }));
                setAddOpen(true);
              }}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add staff</span>
            </button>
          )}
        </div>
      }
    >
      {!selectedSchool && !isAllSchools ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-8 text-center">
          <Briefcase className="w-8 h-8 text-slate-400 mx-auto" />
          <h2 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            No school selected
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Create an organization and school first in Schools to manage staff and teacher assignments.
          </p>
        </div>
      ) : (
        <>
          {/* 4-col summary strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <InfoCard label="Total Staff" value={stats.total} />
            <InfoCard label="Active" value={stats.active} tone="positive" />
            <InfoCard label="Class Teachers" value={stats.classTeachers} />
            <InfoCard label="Assignments" value={stats.totalAssignments} />
          </div>

          {/* Search & Filters */}
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, staff number, email, department…"
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>

            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | StaffStatus)}
              className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              <option value="ALL">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="ON_LEAVE">On Leave</option>
              <option value="INACTIVE">Inactive</option>
            </select>

            {!isStandalone && campuses.length > 1 && (
              <select
                aria-label="Filter by campus"
                value={campusFilter}
                onChange={(e) => setCampusFilter(e.target.value)}
                className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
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

          <div className="mt-4">
            <DataTable
              columns={columns}
              rows={staffList}
              rowKey={(r) => r.id}
              loading={loading}
              onRowClick={openDrawer}
              emptyTitle="No staff profiles yet"
              emptyDescription={
                isAllSchools
                  ? 'No staff records exist across organizations yet. Select a specific school to add faculty or administrative staff.'
                  : 'Add faculty and administrative staff or load realistic sample records.'
              }
              emptyAction={
                canManage && !isAllSchools ? (
                  <button
                    type="button"
                    onClick={handleSeedSample}
                    disabled={seeding}
                    className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${seeding ? 'animate-spin' : ''}`} />
                    <span>{seeding ? 'Loading…' : 'Load sample staff'}</span>
                  </button>
                ) : undefined
              }
            />
          </div>
        </>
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

      {/* Slide-over Detail & Assignments Drawer */}
      {selectedStaff && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-[1px]">
          <div
            className="flex-1"
            onClick={() => {
              setSelectedStaff(null);
              editPhoneOtp.reset();
            }}
            aria-hidden="true"
          />
          <div className="w-full max-w-5xl h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-6 py-3.5 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229] flex items-start justify-between gap-4 shrink-0">
              <div className="min-w-0">
                <p className="font-mono text-xs text-emerald-100 tabular-nums">{selectedStaff.staffNumber}</p>
                <h2 className="font-display text-lg font-semibold text-white truncate">
                  {selectedStaff.fullName}
                </h2>
                <p className="text-xs text-emerald-100/90 flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1">
                    <span>{selectedStaff.email}</span>
                    {selectedStaff.emailVerifiedAt && (
                      <VerifiedBadgeIcon
                        label="Verified email address"
                        verifiedAt={selectedStaff.emailVerifiedAt}
                        className="w-3.5 h-3.5 text-emerald-200"
                      />
                    )}
                  </span>
                  {!isStandalone && selectedStaff.campusName ? ` · ${selectedStaff.campusName}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedStaff(null);
                  editPhoneOtp.reset();
                }}
                aria-label="Close drawer"
                className="w-8 h-8 -mr-1 inline-flex items-center justify-center rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors focus-visible:outline-2 focus-visible:outline-white shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 lg:divide-x divide-slate-200 dark:divide-slate-800">
              {/* Left Column: Profile Edit */}
              <div className="lg:col-span-7 p-6 flex flex-col justify-between gap-6">
                <form onSubmit={handleUpdateStaff} className="space-y-4">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Profile details
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <FormFieldLabel htmlFor="staff-edit-name" label="Full Name" required={canManage} tone="muted" />
                      <input
                        id="staff-edit-name"
                        type="text"
                        required={canManage}
                        aria-required={canManage || undefined}
                        disabled={!canManage}
                        value={editForm.fullName}
                        onChange={(e) => setEditForm((f) => ({ ...f, fullName: e.target.value }))}
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                    {canManage ? (
                      <VerifiedContactField
                        id="staff-edit-phone"
                        label="Phone"
                        type="tel"
                        value={editForm.phone}
                        placeholder="+254 712 345 678"
                        maxLength={32}
                        required={false}
                        showVerify={
                          verificationPolicy.requirePhone &&
                          Boolean(editForm.phone.trim()) &&
                          !editPhoneAlreadyVerified
                        }
                        canVerify={editPhoneOtp.canVerify}
                        verified={editPhoneAlreadyVerified || editPhoneOtp.verified}
                        checking={editPhoneOtp.checking}
                        otpSent={editPhoneOtp.otpSent}
                        otp={editPhoneOtp.otp}
                        otpSending={editPhoneOtp.otpSending}
                        otpVerifying={editPhoneOtp.otpVerifying}
                        otpError={editPhoneOtp.otpError}
                        otpPreview={editPhoneOtp.otpPreview}
                        previewHint="Enter the 6-digit SMS code sent to this phone."
                        cooldownRemaining={editPhoneOtp.cooldownRemaining}
                        inputClassName="font-mono tabular-nums"
                        otpAriaLabel="Updated staff phone verification code"
                        verifiedLabel="Verified phone number"
                        onChange={(val) => {
                          editPhoneOtp.handleValueChange(val);
                          setEditForm((f) => ({ ...f, phone: val }));
                        }}
                        onSendOtp={editPhoneOtp.sendOtp}
                        onOtpChange={editPhoneOtp.setOtp}
                        onConfirmOtp={editPhoneOtp.confirmOtp}
                      />
                    ) : (
                      <div>
                        <FormFieldLabel htmlFor="staff-edit-phone" label="Phone" tone="muted" />
                        <div className="w-full h-9.5 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                          <span className="truncate">{editForm.phone || '—'}</span>
                          {selectedStaff.phoneVerifiedAt && editForm.phone && (
                            <VerifiedBadgeIcon
                              label="Verified phone number"
                              verifiedAt={selectedStaff.phoneVerifiedAt}
                              className="w-3.5 h-3.5"
                            />
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <FormFieldLabel htmlFor="staff-edit-designation" label="Designation" required={canManage} tone="muted" />
                      <input
                        id="staff-edit-designation"
                        type="text"
                        required={canManage}
                        aria-required={canManage || undefined}
                        disabled={!canManage}
                        value={editForm.designation}
                        onChange={(e) => setEditForm((f) => ({ ...f, designation: e.target.value }))}
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="staff-edit-department" label="Department" optional={canManage} tone="muted" />
                      <input
                        id="staff-edit-department"
                        type="text"
                        disabled={!canManage}
                        value={editForm.department}
                        onChange={(e) => setEditForm((f) => ({ ...f, department: e.target.value }))}
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <FormFieldLabel htmlFor="staff-edit-contract" label="Contract" required={canManage} tone="muted" />
                      <select
                        id="staff-edit-contract"
                        required={canManage}
                        aria-required={canManage || undefined}
                        disabled={!canManage}
                        value={editForm.employmentType}
                        onChange={(e) => setEditForm((f) => ({ ...f, employmentType: e.target.value as EmploymentType }))}
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      >
                        <option value="PERMANENT">Permanent</option>
                        <option value="CONTRACT">Contract</option>
                        <option value="PART_TIME">Part-Time</option>
                        <option value="INTERN">Intern</option>
                      </select>
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="staff-edit-status" label="Status" required={canManage} tone="muted" />
                      <select
                        id="staff-edit-status"
                        required={canManage}
                        aria-required={canManage || undefined}
                        disabled={!canManage}
                        value={editForm.status}
                        onChange={(e) => setEditForm((f) => ({ ...f, status: e.target.value as StaffStatus }))}
                        className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      >
                        <option value="ACTIVE">Active</option>
                        <option value="ON_LEAVE">On Leave</option>
                        <option value="INACTIVE">Inactive</option>
                      </select>
                    </div>
                  </div>
                  {canManage && (
                    <div className="pt-2 flex items-center justify-end">
                      <button
                        type="submit"
                        disabled={
                          submitting ||
                          (verificationPolicy.requirePhone &&
                            Boolean(editForm.phone.trim()) &&
                            !editPhoneAlreadyVerified &&
                            !editPhoneOtp.verified)
                        }
                        className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                      >
                        Save changes
                      </button>
                    </div>
                  )}
                </form>

                {canManage && (
                  <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                    <div>
                      <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Archive staff record
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Ends active assignments while preserving audit history.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setArchiveTarget(selectedStaff)}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Archive staff</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Right Column: Teacher Assignments */}
              <div className="lg:col-span-5 p-6 border-t lg:border-t-0 border-slate-200 dark:border-slate-800 space-y-4">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Class &amp; subject assignments
                </h3>

                {selectedStaff.assignments.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No active teaching assignments linked yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
                    {selectedStaff.assignments.map((a) => (
                      <div key={a.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                        <div>
                          <p className="font-medium text-slate-900 dark:text-slate-100">
                            {a.className ?? 'Class'}
                            {a.subjectName ? ` · ${a.subjectName}` : ''}
                          </p>
                          <p className="text-slate-500 dark:text-slate-400">
                            {a.roleType === 'CLASS_TEACHER' ? 'Class Teacher' : 'Subject Teacher'} · {a.academicYearName}
                          </p>
                        </div>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => handleRemoveAssignment(a.id)}
                            className="text-slate-400 hover:text-[#FF6347] p-1 shrink-0"
                            aria-label="Remove assignment"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {canManage && classes.some((c) => c.campusId === selectedStaff.campusId) && academicYears.length > 0 && (
                  <form onSubmit={handleAssignTeacher} className="space-y-3 pt-2">
                    <h4 className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      Add assignment
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <FormFieldLabel htmlFor="assign-academic-year" label="Academic Year" required tone="muted" />
                        <select
                          id="assign-academic-year"
                          required
                          aria-required="true"
                          value={assignForm.academicYearId}
                          onChange={(e) => setAssignForm((f) => ({ ...f, academicYearId: e.target.value }))}
                          className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                        >
                          {academicYears.map((y) => (
                            <option key={y.id} value={y.id}>
                              {y.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <FormFieldLabel htmlFor="assign-role-type" label="Role Type" required tone="muted" />
                        <select
                          id="assign-role-type"
                          required
                          aria-required="true"
                          value={assignForm.roleType}
                          onChange={(e) => setAssignForm((f) => ({ ...f, roleType: e.target.value as TeacherAssignmentRole }))}
                          className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                        >
                          <option value="CLASS_TEACHER">Class Teacher</option>
                          <option value="SUBJECT_TEACHER">Subject Teacher</option>
                        </select>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <FormFieldLabel htmlFor="assign-class" label="Class" required tone="muted" />
                        <select
                          id="assign-class"
                          required
                          aria-required="true"
                          value={assignForm.classId}
                          onChange={(e) => setAssignForm((f) => ({ ...f, classId: e.target.value }))}
                          className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                        >
                          {classes
                            .filter((c) => c.campusId === selectedStaff.campusId)
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                        </select>
                      </div>
                      {assignForm.roleType === 'SUBJECT_TEACHER' && (
                        <div>
                          <FormFieldLabel htmlFor="assign-subject" label="Subject" required tone="muted" />
                          <select
                            id="assign-subject"
                            required
                            aria-required="true"
                            value={assignForm.subjectId}
                            onChange={(e) => setAssignForm((f) => ({ ...f, subjectId: e.target.value }))}
                            className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                          >
                            {subjects.map((sub) => (
                              <option key={sub.id} value={sub.id}>
                                {sub.name} ({sub.curriculumCode})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-3.5 py-1.5 text-xs font-semibold rounded-lg border border-[#228B22]/50 text-[#228B22] dark:text-[#4ade80] hover:bg-[#228B22]/5 whitespace-nowrap shrink-0"
                    >
                      Assign teacher
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title={`Archive ${archiveTarget?.fullName ?? 'staff member'}?`}
        description="This soft-deletes the staff profile and ends active class/subject assignments while preserving audit history."
        confirmLabel="Archive"
        destructive
        busy={submitting}
        onCancel={() => setArchiveTarget(null)}
        onConfirm={handleArchiveStaff}
      />
    </AppShell>
  );
}
