import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Plus,
  RefreshCw,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  AcademicYearRecord,
  CampusRecord,
  ClassRecord,
  SchoolRecord,
  StaffStatus,
  StaffWithAssignments,
  SubjectRecord,
  TeacherAssignmentRecord,
  TeacherAssignmentRole,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { DataTable, type ColumnDef } from '../components/DataTable.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { FormModal } from '../components/FormModal.tsx';
import { ICON_ACTION_CLASSES, IconActionButton } from '../components/IconActionButton.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import {
  PAGE_HEADER_PRIMARY_BTN,
  PAGE_HEADER_SECONDARY_BTN,
  PageHeader,
} from '../components/PageHeader.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

type StaffAssignmentView = 'assignments' | 'unassigned';

interface StaffAssignmentRow extends TeacherAssignmentRecord {
  staffNumber: string;
  staffEmail: string;
  staffDesignation: string;
  staffDepartment: string | null;
  staffStatus: StaffStatus;
  schoolName?: string;
}

interface SchoolWithMeta extends SchoolRecord {
  organizationName?: string;
}

interface StaffWithMeta extends StaffWithAssignments {
  organizationName?: string;
  schoolName?: string;
}

const ROLE_TYPE_LABEL: Record<TeacherAssignmentRole, string> = {
  CLASS_TEACHER: 'Class Teacher',
  SUBJECT_TEACHER: 'Subject Teacher',
};

const STAFF_STATUS_LABEL: Record<StaffStatus, string> = {
  ACTIVE: 'Active',
  ON_LEAVE: 'On Leave',
  SUSPENDED: 'Suspended',
  INACTIVE: 'Inactive',
};

function roleTypeClass(roleType: TeacherAssignmentRole): string {
  if (roleType === 'CLASS_TEACHER') {
    return 'text-[#1B6E1B] dark:text-[#4ade80] font-medium';
  }
  return 'text-slate-700 dark:text-slate-300 font-medium';
}

function staffStatusClass(status: StaffStatus): string {
  if (status === 'ACTIVE') return 'text-[#228B22] dark:text-[#4ade80] font-medium';
  if (status === 'ON_LEAVE') return 'text-[#FF6347] dark:text-[#FF8A75] font-medium';
  if (status === 'SUSPENDED') return 'text-amber-700 dark:text-amber-400 font-medium';
  return 'text-slate-400 dark:text-slate-500 font-medium';
}

export function StaffAssignmentsPage() {
  const { user, activeContext, contexts, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [schools, setSchools] = useState<SchoolWithMeta[]>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState('');
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);
  const [staffList, setStaffList] = useState<StaffWithMeta[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYearRecord[]>([]);
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [subjects, setSubjects] = useState<SubjectRecord[]>([]);

  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [view, setView] = useState<StaffAssignmentView>('assignments');
  const [search, setSearch] = useState('');
  const [yearFilter, setYearFilter] = useState('ALL');
  const [campusFilter, setCampusFilter] = useState('ALL');
  const [roleFilter, setRoleFilter] = useState<'ALL' | TeacherAssignmentRole>('ALL');
  const [classFilter, setClassFilter] = useState('ALL');

  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<StaffAssignmentRow | null>(null);
  const [removing, setRemoving] = useState(false);

  const [assignForm, setAssignForm] = useState({
    staffId: '',
    academicYearId: '',
    classId: '',
    subjectId: '',
    roleType: 'SUBJECT_TEACHER' as TeacherAssignmentRole,
  });

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const isPlatformAllMode = isPlatformAdmin && !activeContext?.organizationId;
  const canManage =
    isPlatformAdmin ||
    !activeContext ||
    hasPermission('staff.assignment.manage') ||
    hasPermission('staff.manage');

  useEffect(() => {
    let cancelled = false;
    async function loadSchools() {
      if (isPlatformAllMode) {
        try {
          const res = await apiFetch<{ schools: SchoolWithMeta[] }>('/platform/schools');
          if (cancelled) return;
          setSchools(res.schools);
          setSelectedSchoolId((prev) => {
            if (prev && res.schools.some((s) => s.id === prev)) return prev;
            return res.schools[0]?.id ?? '';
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
        const res = await apiFetch<{ schools: SchoolWithMeta[] }>(
          `/organizations/${organizationId}/schools`
        );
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
    void loadSchools();
    return () => {
      cancelled = true;
    };
  }, [activeContext?.organizationId, activeContext?.schoolId, contexts, isPlatformAllMode, notify]);

  const selectedSchool = useMemo(
    () => schools.find((s) => s.id === selectedSchoolId) ?? null,
    [schools, selectedSchoolId]
  );
  const isStandalone = selectedSchool?.operatingModel === 'STANDALONE';

  const loadData = useCallback(async () => {
    if (!selectedSchoolId) return;
    setLoading(true);
    try {
      const [staffRes, campusRes, acadRes] = await Promise.all([
        apiFetch<{ staff: StaffWithMeta[] }>(
          `/schools/${encodeURIComponent(selectedSchoolId)}/staff`
        ),
        apiFetch<{ campuses: CampusRecord[] }>(
          `/schools/${encodeURIComponent(selectedSchoolId)}/campuses`
        ).catch(() => ({ campuses: [] as CampusRecord[] })),
        apiFetch<{
          academicYears: AcademicYearRecord[];
          classes: ClassRecord[];
          subjects: SubjectRecord[];
        }>(`/schools/${encodeURIComponent(selectedSchoolId)}/academics`).catch(() => ({
          academicYears: [] as AcademicYearRecord[],
          classes: [] as ClassRecord[],
          subjects: [] as SubjectRecord[],
        })),
      ]);
      setStaffList(staffRes.staff ?? []);
      setCampuses((campusRes.campuses ?? []).filter((c) => c.status === 'ACTIVE'));
      setAcademicYears(acadRes.academicYears ?? []);
      setClasses((acadRes.classes ?? []).filter((c) => c.status === 'ACTIVE'));
      setSubjects((acadRes.subjects ?? []).filter((s) => s.status === 'ACTIVE'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load staff assignments.');
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [selectedSchoolId, notify]);

  useEffect(() => {
    setCampusFilter('ALL');
    setClassFilter('ALL');
    setYearFilter('ALL');
    void loadData();
  }, [loadData]);

  const currentYear = useMemo(
    () => academicYears.find((y) => y.isCurrent) ?? academicYears[0] ?? null,
    [academicYears]
  );

  const allAssignments = useMemo<StaffAssignmentRow[]>(() => {
    const rows: StaffAssignmentRow[] = [];
    for (const member of staffList) {
      for (const assignment of member.assignments ?? []) {
        rows.push({
          ...assignment,
          staffName: assignment.staffName ?? member.fullName,
          staffNumber: member.staffNumber,
          staffEmail: member.email,
          staffDesignation: member.designation,
          staffDepartment: member.department,
          staffStatus: member.status,
          campusName: assignment.campusName ?? member.campusName,
          schoolName: selectedSchool?.name,
        });
      }
    }
    return rows.sort((a, b) => {
      const nameCmp = (a.staffName ?? '').localeCompare(b.staffName ?? '');
      if (nameCmp !== 0) return nameCmp;
      return (a.className ?? '').localeCompare(b.className ?? '');
    });
  }, [staffList, selectedSchool?.name]);

  const unassignedStaff = useMemo<StaffWithMeta[]>(() => {
    const assignedIds = new Set(
      allAssignments
        .filter((a) => yearFilter === 'ALL' || a.academicYearId === yearFilter)
        .map((a) => a.staffId)
    );
    const q = search.trim().toLowerCase();
    return staffList
      .filter((s) => !assignedIds.has(s.id))
      .filter((s) => campusFilter === 'ALL' || s.campusId === campusFilter)
      .filter((s) => {
        if (!q) return true;
        return (
          s.fullName.toLowerCase().includes(q) ||
          s.staffNumber.toLowerCase().includes(q) ||
          s.email.toLowerCase().includes(q) ||
          s.designation.toLowerCase().includes(q) ||
          (s.department ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [staffList, allAssignments, yearFilter, campusFilter, search]);

  const filteredAssignments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allAssignments.filter((a) => {
      if (yearFilter !== 'ALL' && a.academicYearId !== yearFilter) return false;
      if (campusFilter !== 'ALL' && a.campusId !== campusFilter) return false;
      if (roleFilter !== 'ALL' && a.roleType !== roleFilter) return false;
      if (classFilter !== 'ALL' && a.classId !== classFilter) return false;
      if (!q) return true;
      return (
        (a.staffName ?? '').toLowerCase().includes(q) ||
        a.staffNumber.toLowerCase().includes(q) ||
        a.staffEmail.toLowerCase().includes(q) ||
        (a.className ?? '').toLowerCase().includes(q) ||
        (a.subjectName ?? '').toLowerCase().includes(q) ||
        (a.campusName ?? '').toLowerCase().includes(q) ||
        ROLE_TYPE_LABEL[a.roleType].toLowerCase().includes(q)
      );
    });
  }, [allAssignments, yearFilter, campusFilter, roleFilter, classFilter, search]);

  const kpiStats = useMemo(() => {
    const scoped =
      yearFilter === 'ALL'
        ? allAssignments
        : allAssignments.filter((a) => a.academicYearId === yearFilter);
    const classTeachers = scoped.filter((a) => a.roleType === 'CLASS_TEACHER').length;
    const subjectTeachers = scoped.filter((a) => a.roleType === 'SUBJECT_TEACHER').length;
    const assignedStaffCount = new Set(scoped.map((a) => a.staffId)).size;
    const unassignedCount = Math.max(0, staffList.length - assignedStaffCount);
    return { total: scoped.length, classTeachers, subjectTeachers, assignedStaffCount, unassignedCount };
  }, [allAssignments, staffList.length, yearFilter]);

  const openAssignModal = (presetStaffId?: string) => {
    const defaultStaffId = presetStaffId ?? staffList[0]?.id ?? '';
    const defaultYearId =
      yearFilter !== 'ALL' ? yearFilter : currentYear?.id ?? academicYears[0]?.id ?? '';
    const staffMember = staffList.find((s) => s.id === defaultStaffId);
    const compatibleClasses = staffMember
      ? classes.filter((c) => c.campusId === staffMember.campusId)
      : classes;
    setAssignForm({
      staffId: defaultStaffId,
      academicYearId: defaultYearId,
      classId: compatibleClasses[0]?.id ?? classes[0]?.id ?? '',
      subjectId: subjects[0]?.id ?? '',
      roleType: 'SUBJECT_TEACHER',
    });
    setAssignModalOpen(true);
  };

  const selectedFormStaff = useMemo(
    () => staffList.find((s) => s.id === assignForm.staffId) ?? null,
    [staffList, assignForm.staffId]
  );

  const formClasses = useMemo(() => {
    if (!selectedFormStaff) return classes;
    const sameCampus = classes.filter((c) => c.campusId === selectedFormStaff.campusId);
    return sameCampus.length > 0 ? sameCampus : classes;
  }, [classes, selectedFormStaff]);

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignForm.staffId || !assignForm.academicYearId || !assignForm.classId) {
      notify('error', 'Select a staff member, academic year, and class.');
      return;
    }
    if (assignForm.roleType === 'SUBJECT_TEACHER' && !assignForm.subjectId) {
      notify('error', 'Select a subject for a Subject Teacher assignment.');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch(`/staff/${encodeURIComponent(assignForm.staffId)}/assignments`, {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: assignForm.academicYearId,
          classId: assignForm.classId,
          subjectId: assignForm.roleType === 'SUBJECT_TEACHER' ? assignForm.subjectId : null,
          roleType: assignForm.roleType,
        }),
      });
      notify('success', 'Staff assignment saved.');
      setAssignModalOpen(false);
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save staff assignment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmRemove = async () => {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      await apiFetch(
        `/staff/${encodeURIComponent(removeTarget.staffId)}/assignments/${encodeURIComponent(removeTarget.id)}`,
        { method: 'DELETE' }
      );
      notify('success', `Removed ${removeTarget.staffName ?? 'staff'} from ${removeTarget.className ?? 'class'}.`);
      setRemoveTarget(null);
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to remove assignment.');
    } finally {
      setRemoving(false);
    }
  };

  const assignmentColumns = useMemo<ColumnDef<StaffAssignmentRow>[]>(
    () => [
      {
        key: 'staff',
        header: 'Staff Member',
        sortable: true,
        sortValue: (r) => r.staffName ?? '',
        exportHeader: 'Staff Name',
        exportValue: (r) => r.staffName ?? '',
        render: (r) => (
          <div className="min-w-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                navigate(`/app/staff/${encodeURIComponent(r.staffId)}`);
              }}
              className="font-medium text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] text-left truncate block"
            >
              {r.staffName ?? 'Unknown Staff'}
            </button>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              <span className="font-mono">{r.staffNumber}</span> · {r.staffDesignation}
            </p>
          </div>
        ),
      },
      {
        key: 'roleType',
        header: 'Assignment Role',
        sortable: true,
        sortValue: (r) => r.roleType,
        exportHeader: 'Assignment Role',
        exportValue: (r) => ROLE_TYPE_LABEL[r.roleType],
        render: (r) => <span className={roleTypeClass(r.roleType)}>{ROLE_TYPE_LABEL[r.roleType]}</span>,
      },
      {
        key: 'class',
        header: 'Class / Stream',
        sortable: true,
        sortValue: (r) => r.className ?? '',
        exportHeader: 'Class',
        exportValue: (r) => r.className ?? '',
        render: (r) => (
          <span className="font-medium text-slate-800 dark:text-slate-200">{r.className ?? '—'}</span>
        ),
      },
      {
        key: 'subject',
        header: 'Subject',
        sortable: true,
        sortValue: (r) => r.subjectName ?? '',
        exportHeader: 'Subject',
        exportValue: (r) => (r.roleType === 'CLASS_TEACHER' ? 'Homeroom (All)' : r.subjectName ?? '—'),
        render: (r) =>
          r.roleType === 'CLASS_TEACHER' ? (
            <span className="text-slate-500 dark:text-slate-400 italic">Homeroom</span>
          ) : (
            <span className="text-slate-700 dark:text-slate-300">{r.subjectName ?? '—'}</span>
          ),
      },
      {
        key: 'year',
        header: 'Academic Year',
        sortable: true,
        sortValue: (r) => r.academicYearName ?? '',
        exportHeader: 'Academic Year',
        exportValue: (r) => r.academicYearName ?? '',
        render: (r) => <span className="text-slate-600 dark:text-slate-400">{r.academicYearName ?? '—'}</span>,
      },
      ...(!isStandalone
        ? [
            {
              key: 'campus',
              header: 'Branch',
              sortable: true,
              sortValue: (r: StaffAssignmentRow) => r.campusName ?? '',
              exportHeader: 'Branch',
              exportValue: (r: StaffAssignmentRow) => r.campusName ?? '',
              render: (r: StaffAssignmentRow) => (
                <span className="text-slate-600 dark:text-slate-400">{r.campusName ?? '—'}</span>
              ),
            },
          ]
        : []),
      {
        key: 'actions',
        header: 'Actions',
        align: 'right',
        exportable: false,
        render: (r) => (
          <div className="inline-flex items-center gap-1 justify-end">
            <IconActionButton
              tooltip="Open staff profile"
              ariaLabel="Open staff profile"
              className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
              onClick={(e) => {
                e.stopPropagation();
                navigate(`/app/staff/${encodeURIComponent(r.staffId)}`);
              }}
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
            </IconActionButton>
            {canManage && (
              <IconActionButton
                tooltip="Remove assignment"
                ariaLabel="Remove assignment"
                className={ICON_ACTION_CLASSES.deactivate}
                onClick={(e) => {
                  e.stopPropagation();
                  setRemoveTarget(r);
                }}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </IconActionButton>
            )}
          </div>
        ),
      },
    ],
    [canManage, isStandalone, navigate]
  );

  const unassignedColumns = useMemo<ColumnDef<StaffWithMeta>[]>(
    () => [
      {
        key: 'staff',
        header: 'Staff Member',
        sortable: true,
        sortValue: (s) => s.fullName,
        exportHeader: 'Staff Name',
        exportValue: (s) => s.fullName,
        render: (s) => (
          <div className="min-w-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                navigate(`/app/staff/${encodeURIComponent(s.id)}`);
              }}
              className="font-medium text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] text-left truncate block"
            >
              {s.fullName}
            </button>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              <span className="font-mono">{s.staffNumber}</span> · {s.email}
            </p>
          </div>
        ),
      },
      {
        key: 'designation',
        header: 'Designation',
        sortable: true,
        sortValue: (s) => s.designation,
        exportHeader: 'Designation',
        exportValue: (s) => s.designation,
        render: (s) => (
          <div>
            <p className="text-slate-800 dark:text-slate-200">{s.designation}</p>
            {s.department && <p className="text-xs text-slate-500 dark:text-slate-400">{s.department}</p>}
          </div>
        ),
      },
      ...(!isStandalone
        ? [
            {
              key: 'campus',
              header: 'Branch',
              sortable: true,
              sortValue: (s: StaffWithMeta) => s.campusName ?? '',
              exportHeader: 'Branch',
              exportValue: (s: StaffWithMeta) => s.campusName ?? '',
              render: (s: StaffWithMeta) => (
                <span className="text-slate-600 dark:text-slate-400">{s.campusName ?? '—'}</span>
              ),
            },
          ]
        : []),
      {
        key: 'status',
        header: 'Status',
        sortable: true,
        sortValue: (s) => s.status,
        exportHeader: 'Status',
        exportValue: (s) => STAFF_STATUS_LABEL[s.status],
        render: (s) => <span className={staffStatusClass(s.status)}>{STAFF_STATUS_LABEL[s.status]}</span>,
      },
      {
        key: 'actions',
        header: 'Actions',
        align: 'right',
        exportable: false,
        render: (s) => (
          <div className="inline-flex items-center gap-2 justify-end">
            {canManage && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openAssignModal(s.id);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#228B22]/30 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/10 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Assign
              </button>
            )}
          </div>
        ),
      },
    ],
    [canManage, isStandalone, navigate]
  );

  return (
    <AppShell title="Staff Assignments">
      <div className="space-y-6">
        <PageHeader
          icon={Briefcase}
          title="Staff Assignments"
          subtitle="Allocate homeroom class teachers and subject teachers across academic years and streams."
          meta={[
            `${kpiStats.total} ${kpiStats.total === 1 ? 'assignment' : 'assignments'}`,
            `${kpiStats.assignedStaffCount} of ${staffList.length} staff assigned`,
          ]}
          actions={
            <>
              <button
                type="button"
                onClick={() => void loadData()}
                disabled={loading}
                className={PAGE_HEADER_SECONDARY_BTN}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
              {canManage && selectedSchoolId && (
                <button
                  type="button"
                  onClick={() => openAssignModal()}
                  disabled={staffList.length === 0 || classes.length === 0 || academicYears.length === 0}
                  className={PAGE_HEADER_PRIMARY_BTN}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Assignment</span>
                </button>
              )}
            </>
          }
          footer={
            <InfoCardStrip
              embedded
              loading={!hasLoaded && loading}
              items={[
                {
                  label: 'Total Assignments',
                  value: kpiStats.total,
                  hint: yearFilter === 'ALL' ? 'Across all years' : 'Filtered academic year',
                  icon: Briefcase,
                  active: view === 'assignments' && roleFilter === 'ALL',
                  onClick: () => {
                    setView('assignments');
                    setRoleFilter('ALL');
                  },
                },
                {
                  label: 'Class Teachers',
                  value: kpiStats.classTeachers,
                  hint: 'Homeroom leads',
                  tone: 'positive',
                  icon: CheckCircle2,
                  active: view === 'assignments' && roleFilter === 'CLASS_TEACHER',
                  onClick: () => {
                    setView('assignments');
                    setRoleFilter('CLASS_TEACHER');
                  },
                },
                {
                  label: 'Subject Teachers',
                  value: kpiStats.subjectTeachers,
                  hint: 'Subject allocations',
                  icon: BookOpen,
                  active: view === 'assignments' && roleFilter === 'SUBJECT_TEACHER',
                  onClick: () => {
                    setView('assignments');
                    setRoleFilter('SUBJECT_TEACHER');
                  },
                },
                {
                  label: 'Unassigned Staff',
                  value: kpiStats.unassignedCount,
                  hint: `${kpiStats.assignedStaffCount} of ${staffList.length} assigned`,
                  tone: kpiStats.unassignedCount > 0 ? 'warning' : 'default',
                  icon: Users,
                  active: view === 'unassigned',
                  onClick: () => setView('unassigned'),
                },
              ]}
            />
          }
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
            <button
              type="button"
              onClick={() => setView('assignments')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                view === 'assignments'
                  ? 'bg-[#228B22] text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Active Assignments ({filteredAssignments.length})
            </button>
            <button
              type="button"
              onClick={() => setView('unassigned')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                view === 'unassigned'
                  ? 'bg-[#228B22] text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Unassigned Staff ({unassignedStaff.length})
            </button>
          </div>

          {schools.length > 1 && (
            <select
              value={selectedSchoolId}
              onChange={(e) => setSelectedSchoolId(e.target.value)}
              aria-label="Select school"
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-2 focus:outline-[#228B22]"
            >
              {schools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {view === 'assignments' ? (
          <DataTable
            title="Teacher & Staff Allocations"
            description="Class teacher and subject teacher assignments across academic years and branches."
            rows={filteredAssignments}
            columns={assignmentColumns}
            rowKey={(r) => r.id}
            loading={!hasLoaded && loading}
            refreshing={hasLoaded && loading}
            onRefresh={loadData}
            searchable
            searchPlaceholder="Search staff, class, subject, or code..."
            searchValue={search}
            onSearchChange={setSearch}
            exportFilename={`${selectedSchool?.name ?? 'school'}-staff-assignments`}
            exportTitle={selectedSchool ? `${selectedSchool.name} — Staff Assignments` : 'Staff Assignments'}
            onRowClick={(r) => navigate(`/app/staff/${encodeURIComponent(r.staffId)}`)}
            emptyTitle="No staff assignments found"
            emptyDescription="Assign a teacher to a class or subject to start building the teaching roster."
            emptyAction={
              canManage && staffList.length > 0 && classes.length > 0 && academicYears.length > 0 ? (
                <button
                  type="button"
                  onClick={() => openAssignModal()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Assign Teacher
                </button>
              ) : undefined
            }
            toolbar={
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={yearFilter}
                  onChange={(e) => setYearFilter(e.target.value)}
                  aria-label="Filter by academic year"
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">All Years</option>
                  {academicYears.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.name}{y.isCurrent ? ' (Current)' : ''}
                    </option>
                  ))}
                </select>
                {!isStandalone && campuses.length > 1 && (
                  <select
                    value={campusFilter}
                    onChange={(e) => setCampusFilter(e.target.value)}
                    aria-label="Filter by branch"
                    className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                  >
                    <option value="ALL">All Branches</option>
                    {campuses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
                <select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value as 'ALL' | TeacherAssignmentRole)}
                  aria-label="Filter by role"
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">All Roles</option>
                  <option value="CLASS_TEACHER">Class Teacher</option>
                  <option value="SUBJECT_TEACHER">Subject Teacher</option>
                </select>
                <select
                  value={classFilter}
                  onChange={(e) => setClassFilter(e.target.value)}
                  aria-label="Filter by class"
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">All Classes</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            }
          />
        ) : (
          <DataTable
            title="Unassigned Staff"
            description="Active staff members with no class or subject allocations in the selected academic year."
            rows={unassignedStaff}
            columns={unassignedColumns}
            rowKey={(s) => s.id}
            loading={!hasLoaded && loading}
            refreshing={hasLoaded && loading}
            onRefresh={loadData}
            searchable
            searchPlaceholder="Search unassigned staff..."
            searchValue={search}
            onSearchChange={setSearch}
            exportFilename={`${selectedSchool?.name ?? 'school'}-unassigned-staff`}
            exportTitle={selectedSchool ? `${selectedSchool.name} — Unassigned Staff` : 'Unassigned Staff'}
            onRowClick={(s) => navigate(`/app/staff/${encodeURIComponent(s.id)}`)}
            emptyTitle="Every staff member is assigned"
            emptyDescription="All staff in the current filter have at least one class or subject allocation."
            toolbar={
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={yearFilter}
                  onChange={(e) => setYearFilter(e.target.value)}
                  aria-label="Filter by academic year"
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">All Years</option>
                  {academicYears.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.name}{y.isCurrent ? ' (Current)' : ''}
                    </option>
                  ))}
                </select>
                {!isStandalone && campuses.length > 1 && (
                  <select
                    value={campusFilter}
                    onChange={(e) => setCampusFilter(e.target.value)}
                    aria-label="Filter by branch"
                    className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                  >
                    <option value="ALL">All Branches</option>
                    {campuses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            }
          />
        )}
      </div>

      <FormModal
        open={assignModalOpen}
        title="Assign Staff Member"
        subtitle="Allocate a teacher as a class teacher or subject teacher for an academic year."
        maxWidthClass="max-w-lg"
        busy={submitting}
        onClose={() => setAssignModalOpen(false)}
      >
        <form onSubmit={handleAssignSubmit} className="space-y-4">
          <div>
            <FormFieldLabel label="Staff Member" required />
            <select
              value={assignForm.staffId}
              onChange={(e) => {
                const nextStaffId = e.target.value;
                const nextStaff = staffList.find((s) => s.id === nextStaffId);
                const compatible = nextStaff
                  ? classes.filter((c) => c.campusId === nextStaff.campusId)
                  : classes;
                setAssignForm((f) => ({
                  ...f,
                  staffId: nextStaffId,
                  classId: compatible.some((c) => c.id === f.classId)
                    ? f.classId
                    : compatible[0]?.id ?? classes[0]?.id ?? '',
                }));
              }}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              required
            >
              <option value="">Select staff member...</option>
              {staffList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName} ({s.staffNumber}){s.campusName && !isStandalone ? ` — ${s.campusName}` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FormFieldLabel label="Academic Year" required />
              <select
                value={assignForm.academicYearId}
                onChange={(e) => setAssignForm((f) => ({ ...f, academicYearId: e.target.value }))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                required
              >
                <option value="">Select year...</option>
                {academicYears.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name}{y.isCurrent ? ' (Current)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FormFieldLabel label="Role Type" required />
              <select
                value={assignForm.roleType}
                onChange={(e) =>
                  setAssignForm((f) => ({
                    ...f,
                    roleType: e.target.value as TeacherAssignmentRole,
                  }))
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                required
              >
                <option value="SUBJECT_TEACHER">Subject Teacher</option>
                <option value="CLASS_TEACHER">Class Teacher</option>
              </select>
            </div>
          </div>

          <div>
            <FormFieldLabel label="Class / Stream" required />
            <select
              value={assignForm.classId}
              onChange={(e) => setAssignForm((f) => ({ ...f, classId: e.target.value }))}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              required
            >
              <option value="">Select class...</option>
              {formClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.gradeLevelName ? ` (${c.gradeLevelName})` : ''}
                </option>
              ))}
            </select>
          </div>

          {assignForm.roleType === 'SUBJECT_TEACHER' && (
            <div>
              <FormFieldLabel label="Subject" required />
              <select
                value={assignForm.subjectId}
                onChange={(e) => setAssignForm((f) => ({ ...f, subjectId: e.target.value }))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                required
              >
                <option value="">Select subject...</option>
                {subjects.map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.name} ({sub.code})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAssignModalOpen(false)}
              disabled={submitting}
              className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-9 px-4 text-xs font-medium rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50"
            >
              {submitting ? 'Saving...' : 'Save Assignment'}
            </button>
          </div>
        </form>
      </FormModal>

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title="Remove Staff Assignment"
        description={
          removeTarget
            ? `Remove ${removeTarget.staffName ?? 'this staff member'} from ${removeTarget.className ?? 'this class'}${
                removeTarget.subjectName ? ` (${removeTarget.subjectName})` : ''
              }?`
            : ''
        }
        confirmLabel="Remove"
        destructive
        busy={removing}
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => void handleConfirmRemove()}
      />
    </AppShell>
  );
}
