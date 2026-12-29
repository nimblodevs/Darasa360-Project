import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  GraduationCap,
  Plus,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import type {
  ApplicantStatus,
  ApplicantSummaryStats,
  ApplicantWithDetails,
  ApplicationSource,
  BulkScheduleInterviewResult,
  CampusRecord,
  Gender,
  GuardianRelationship,
  SchoolRecord,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { DataTable, type ColumnDef } from '../components/DataTable.tsx';
import { DatePicker } from '../components/DatePicker.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { FormModal } from '../components/FormModal.tsx';
import { IconActionButton } from '../components/IconActionButton.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { PAGE_HEADER_PRIMARY_BTN, PageHeader } from '../components/PageHeader.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { BulkInterviewModal } from '../components/admissions/BulkInterviewModal.tsx';
import {
  APPLICANT_STATUS_LABEL,
  APPLICANT_STATUS_OPTIONS,
  APPLICATION_SOURCE_LABEL,
  applicantStatusTextClass,
  formatApplicantName,
  formatInterviewDateTime,
  formatShortDate,
  getApplicantInitials,
} from '../components/admissions/applicantUtils.ts';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

const INTERVIEW_ELIGIBLE_STATUSES = new Set<ApplicantStatus>([
  'SUBMITTED',
  'UNDER_REVIEW',
  'WAITLISTED',
  'INTERVIEW_SCHEDULED',
]);

function isInterviewEligible(status: ApplicantStatus): boolean {
  return INTERVIEW_ELIGIBLE_STATUSES.has(status);
}

const EMPTY_STATS: ApplicantSummaryStats = {
  total: 0,
  submitted: 0,
  underReview: 0,
  interviewScheduled: 0,
  waitlisted: 0,
  approved: 0,
  rejected: 0,
  withdrawn: 0,
  enrolled: 0,
};

type QuickAction = 'START_REVIEW' | 'APPROVE' | 'REJECT' | 'WAITLIST';

export function ApplicantsPage() {
  const { user, activeContext, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [schools, setSchools] = useState<SchoolRecord[]>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState('');
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);

  const [applicants, setApplicants] = useState<ApplicantWithDetails[]>([]);
  const [stats, setStats] = useState<ApplicantSummaryStats>(EMPTY_STATS);
  const [loading, setLoading] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ApplicantStatus>('ALL');
  const [campusFilter, setCampusFilter] = useState('ALL');
  const [gradeFilter, setGradeFilter] = useState('ALL');
  const [gradeLevels, setGradeLevels] = useState<string[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkInterviewOpen, setBulkInterviewOpen] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createForm, setCreateForm] = useState({
    campusId: '',
    alternateCampusId: '',
    firstName: '',
    middleName: '',
    lastName: '',
    dateOfBirth: '2014-05-10',
    gender: 'FEMALE' as Gender,
    targetGradeLevel: 'Grade 5',
    preferredStream: '',
    previousSchool: '',
    nationalNemisUpi: '',
    source: 'WALK_IN' as ApplicationSource,
    medicalNotes: '',
    notes: '',
    guardianName: '',
    guardianPhone: '',
    guardianEmail: '',
    guardianOccupation: '',
    guardianRelationship: 'MOTHER' as GuardianRelationship,
  });

  const [actionTarget, setActionTarget] = useState<{
    applicant: ApplicantWithDetails;
    action: QuickAction;
  } | null>(null);
  const [actionComment, setActionComment] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);

  const [enrollTarget, setEnrollTarget] = useState<ApplicantWithDetails | null>(null);
  const [enrolling, setEnrolling] = useState(false);
  const [enrollForm, setEnrollForm] = useState({
    campusId: '',
    gradeLevel: '',
    stream: 'East',
  });

  const activeOrganizationId = activeContext?.organizationId ?? null;
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const isPlatformAllMode = isPlatformAdmin && !activeOrganizationId;
  const canCreate = isPlatformAdmin || hasPermission('application.create');
  const canReview = isPlatformAdmin || hasPermission('application.review');
  const canApprove = isPlatformAdmin || hasPermission('application.approve');
  const canEnroll = isPlatformAdmin || hasPermission('application.enroll');
  const showBulkSelect = canReview && statusFilter === 'INTERVIEW_SCHEDULED';

  const selectedSchool = useMemo(
    () => schools.find((s) => s.id === selectedSchoolId) ?? null,
    [schools, selectedSchoolId]
  );
  const isMultiCampus = selectedSchool?.operatingModel === 'MULTI_CAMPUS';

  // Load accessible schools using real scoped endpoints
  useEffect(() => {
    let active = true;
    const loadSchools = async () => {
      try {
        let list: SchoolRecord[] = [];
        if (isPlatformAllMode) {
          const res = await apiFetch<{ schools: SchoolRecord[] }>('/platform/schools');
          list = res.schools ?? [];
        } else if (activeOrganizationId) {
          const res = await apiFetch<{ schools: SchoolRecord[] }>(
            `/organizations/${activeOrganizationId}/schools`
          );
          list = res.schools ?? [];
        } else {
          setSchools([]);
          setSelectedSchoolId('');
          return;
        }
        if (!active) return;
        setSchools(list);
        const preferred =
          (activeContext?.schoolId && list.some((s) => s.id === activeContext.schoolId)
            ? activeContext.schoolId
            : list[0]?.id) ?? '';
        setSelectedSchoolId((prev) =>
          activeContext?.schoolId && list.some((s) => s.id === activeContext.schoolId)
            ? activeContext.schoolId
            : prev && list.some((s) => s.id === prev)
              ? prev
              : preferred
        );
      } catch (err) {
        if (active) {
          notify('error', err instanceof Error ? err.message : 'Unable to load schools.');
          setSchools([]);
          setSelectedSchoolId('');
        }
      }
    };
    void loadSchools();
    return () => {
      active = false;
    };
  }, [isPlatformAllMode, activeOrganizationId, activeContext?.schoolId, notify]);

  // Load active campuses for selected school
  useEffect(() => {
    if (!selectedSchoolId) {
      setCampuses([]);
      return;
    }
    let active = true;
    apiFetch<{ campuses: CampusRecord[] }>(`/schools/${selectedSchoolId}/campuses`)
      .then((res) => {
        if (!active) return;
        const activeList = (res.campuses ?? []).filter((c) => c.status === 'ACTIVE');
        setCampuses(activeList);
        const def = activeList.find((c) => c.isDefault) ?? activeList[0];
        setCreateForm((prev) => ({
          ...prev,
          campusId:
            prev.campusId && activeList.some((c) => c.id === prev.campusId)
              ? prev.campusId
              : (def?.id ?? ''),
        }));
      })
      .catch(() => {
        if (active) setCampuses([]);
      });
    return () => {
      active = false;
    };
  }, [selectedSchoolId]);

  const loadApplicants = useCallback(async () => {
    if (!selectedSchoolId) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('limit', '150');
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (campusFilter !== 'ALL' && isMultiCampus) params.set('campusId', campusFilter);
      if (gradeFilter !== 'ALL') params.set('gradeLevel', gradeFilter);
      if (search.trim()) params.set('search', search.trim());
      const res = await apiFetch<{
        items: ApplicantWithDetails[];
        stats: ApplicantSummaryStats;
        gradeLevels?: string[];
      }>(`/schools/${selectedSchoolId}/applicants?${params.toString()}`);
      setApplicants(res.items ?? []);
      setStats(res.stats ?? EMPTY_STATS);
      setGradeLevels(res.gradeLevels ?? []);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load applicants.');
      setApplicants([]);
    } finally {
      setLoading(false);
    }
  }, [selectedSchoolId, statusFilter, campusFilter, gradeFilter, isMultiCampus, search, notify]);

  useEffect(() => {
    void loadApplicants();
  }, [loadApplicants]);

  // Clear stale selections when switching schools
  useEffect(() => {
    setSelectedIds(new Set());
    setGradeFilter('ALL');
  }, [selectedSchoolId]);

  // Clear selections and close bulk modal when leaving the Interview status filter
  useEffect(() => {
    if (!showBulkSelect) {
      setSelectedIds(new Set());
      setBulkInterviewOpen(false);
    }
  }, [showBulkSelect]);

  // Prune selections that are no longer in the visible eligible result set
  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const eligibleVisible = new Set(
        applicants.filter((a) => isInterviewEligible(a.status)).map((a) => a.id)
      );
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (eligibleVisible.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [applicants]);

  const eligibleVisibleApplicants = useMemo(
    () => applicants.filter((a) => isInterviewEligible(a.status)),
    [applicants]
  );

  const selectedApplicants = useMemo(
    () => eligibleVisibleApplicants.filter((a) => selectedIds.has(a.id)),
    [eligibleVisibleApplicants, selectedIds]
  );

  const allVisibleEligibleSelected =
    eligibleVisibleApplicants.length > 0 &&
    eligibleVisibleApplicants.every((a) => selectedIds.has(a.id));
  const someVisibleEligibleSelected =
    !allVisibleEligibleSelected &&
    eligibleVisibleApplicants.some((a) => selectedIds.has(a.id));

  const toggleSelectRow = useCallback((applicantId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(applicantId)) {
        next.delete(applicantId);
      } else {
        next.add(applicantId);
      }
      return next;
    });
  }, []);

  const toggleSelectAllVisible = useCallback(() => {
    if (allVisibleEligibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(eligibleVisibleApplicants.map((a) => a.id)));
    }
  }, [allVisibleEligibleSelected, eligibleVisibleApplicants]);

  const handleBulkInterviewSuccess = (result: BulkScheduleInterviewResult) => {
    setBulkInterviewOpen(false);
    setSelectedIds(new Set());
    if (result.updatedCount === 0) {
      notify(
        'error',
        result.skipped[0]?.reason ?? 'No selected applicants could be scheduled.'
      );
    } else if (result.skippedCount > 0) {
      notify(
        'success',
        `Scheduled ${result.updatedCount} interview${result.updatedCount === 1 ? '' : 's'}. Skipped ${result.skippedCount} (${result.skipped[0]?.reason ?? 'ineligible status'}).`
      );
    } else {
      notify(
        'success',
        `Scheduled ${result.updatedCount} interview${result.updatedCount === 1 ? '' : 's'} successfully.`
      );
    }
    void loadApplicants();
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId) return;
    setCreating(true);
    try {
      const payload: Record<string, unknown> = {
        firstName: createForm.firstName.trim(),
        middleName: createForm.middleName.trim() || null,
        lastName: createForm.lastName.trim(),
        dateOfBirth: createForm.dateOfBirth,
        gender: createForm.gender,
        targetGradeLevel: createForm.targetGradeLevel.trim(),
        preferredStream: createForm.preferredStream.trim() || null,
        previousSchool: createForm.previousSchool.trim() || null,
        nationalNemisUpi: createForm.nationalNemisUpi.trim() || null,
        source: createForm.source,
        medicalNotes: createForm.medicalNotes.trim() || null,
        notes: createForm.notes.trim() || null,
      };
      if (isMultiCampus && createForm.campusId) {
        payload.campusId = createForm.campusId;
        if (createForm.alternateCampusId) {
          payload.alternateCampusId = createForm.alternateCampusId;
        }
      }
      if (createForm.guardianName.trim() && createForm.guardianPhone.trim()) {
        payload.guardian = {
          fullName: createForm.guardianName.trim(),
          phone: createForm.guardianPhone.trim(),
          email: createForm.guardianEmail.trim() || '',
          occupation: createForm.guardianOccupation.trim() || null,
          relationship: createForm.guardianRelationship,
          isPrimary: true,
          isEmergencyContact: true,
        };
      }
      const res = await apiFetch<{ applicant: ApplicantWithDetails }>(
        `/schools/${selectedSchoolId}/applicants`,
        { method: 'POST', body: JSON.stringify(payload) }
      );
      notify('success', `Application ${res.applicant.applicationNumber} submitted.`);
      setCreateOpen(false);
      setCreateForm((prev) => ({
        ...prev,
        firstName: '',
        middleName: '',
        lastName: '',
        preferredStream: '',
        previousSchool: '',
        nationalNemisUpi: '',
        medicalNotes: '',
        notes: '',
        alternateCampusId: '',
        guardianName: '',
        guardianPhone: '',
        guardianEmail: '',
        guardianOccupation: '',
      }));
      void loadApplicants();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to submit application.');
    } finally {
      setCreating(false);
    }
  };

  const handleQuickActionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionTarget) return;
    setSubmittingAction(true);
    try {
      await apiFetch(`/applicants/${actionTarget.applicant.id}/transition`, {
        method: 'POST',
        body: JSON.stringify({
          action: actionTarget.action,
          comment: actionComment.trim() || null,
        }),
      });
      notify(
        'success',
        actionTarget.action === 'APPROVE'
          ? 'Slot approved.'
          : actionTarget.action === 'REJECT'
            ? 'Application rejected.'
            : actionTarget.action === 'WAITLIST'
              ? 'Applicant placed on waitlist.'
              : 'Review started.'
      );
      setActionTarget(null);
      setActionComment('');
      void loadApplicants();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update application.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const openEnrollModal = (row: ApplicantWithDetails) => {
    setEnrollForm({
      campusId: row.campusId,
      gradeLevel: row.targetGradeLevel,
      stream: row.preferredStream || 'East',
    });
    setEnrollTarget(row);
  };

  const handleEnrollSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enrollTarget) return;
    setEnrolling(true);
    try {
      const res = await apiFetch<{
        student: { id: string; admissionNumber: string };
      }>(`/applicants/${enrollTarget.id}/enroll`, {
        method: 'POST',
        body: JSON.stringify({
          ...(isMultiCampus ? { campusId: enrollForm.campusId } : {}),
          gradeLevel: enrollForm.gradeLevel.trim(),
          stream: enrollForm.stream.trim(),
        }),
      });
      notify('success', `Enrolled as ${res.student.admissionNumber}. Opening student profile…`);
      setEnrollTarget(null);
      navigate(`/app/students/${res.student.id}`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to enroll applicant.');
    } finally {
      setEnrolling(false);
    }
  };

  const columns: ColumnDef<ApplicantWithDetails>[] = useMemo(() => {
    const base: ColumnDef<ApplicantWithDetails>[] = [];

    if (showBulkSelect) {
      base.push({
        key: 'select',
        exportable: false,
        className: 'w-10 pr-0',
        headerClassName: 'w-10 pr-0',
        header: (
          <input
            type="checkbox"
            aria-label="Select all eligible applicants"
            checked={allVisibleEligibleSelected}
            disabled={eligibleVisibleApplicants.length === 0}
            ref={(el) => {
              if (el) el.indeterminate = someVisibleEligibleSelected;
            }}
            onChange={toggleSelectAllVisible}
            className="rounded border-slate-300 dark:border-slate-600 text-[#228B22] focus:ring-[#228B22] disabled:opacity-40 cursor-pointer"
          />
        ),
        render: (row) => {
          const eligible = isInterviewEligible(row.status);
          const checked = selectedIds.has(row.id);
          return (
            <div
              className="flex items-center"
              onClick={(e) => e.stopPropagation()}
            >
              <input
                type="checkbox"
                aria-label={`Select ${formatApplicantName(row)}`}
                title={
                  eligible
                    ? undefined
                    : `Cannot schedule interview while status is ${APPLICANT_STATUS_LABEL[row.status]}`
                }
                checked={checked}
                disabled={!eligible}
                onChange={() => toggleSelectRow(row.id)}
                className="rounded border-slate-300 dark:border-slate-600 text-[#228B22] focus:ring-[#228B22] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
              />
            </div>
          );
        },
      });
    }

    base.push(
      {
        key: 'applicationNumber',
        header: 'Application No.',
        sortable: true,
        sortValue: (row) => row.applicationNumber.toLowerCase(),
        render: (row) => (
          <span className="font-mono text-xs font-medium tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
            {row.applicationNumber}
          </span>
        ),
      },
      {
        key: 'name',
        header: 'Applicant',
        sortable: true,
        sortValue: (row) => formatApplicantName(row).toLowerCase(),
        render: (row) => {
          const fullName = formatApplicantName(row);
          return (
            <div className="flex items-center gap-3 min-w-0">
              <span
                aria-hidden="true"
                className="w-8 h-8 rounded-lg bg-[#228B22]/10 dark:bg-[#228B22]/20 text-[#1B6E1B] dark:text-[#4ade80] font-display text-[11px] font-bold inline-flex items-center justify-center shrink-0"
              >
                {getApplicantInitials(fullName)}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                  {fullName}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {APPLICATION_SOURCE_LABEL[row.source]}
                  {row.previousSchool ? ` · ${row.previousSchool}` : ''}
                </p>
              </div>
            </div>
          );
        },
      },
      {
        key: 'grade',
        header: 'Target Slot',
        sortable: true,
        sortValue: (row) => row.targetGradeLevel.toLowerCase(),
        render: (row) => (
          <div className="whitespace-nowrap">
            <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
              {row.targetGradeLevel}
              {row.preferredStream ? ` · ${row.preferredStream}` : ''}
            </p>
            {isMultiCampus && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {row.campusName ?? 'Branch'}
                {row.alternateCampusName ? ` (alt: ${row.alternateCampusName})` : ''}
              </p>
            )}
          </div>
        ),
      },
      {
        key: 'guardian',
        header: 'Guardian',
        render: (row) => {
          const g = row.guardians[0];
          if (!g) {
            return <span className="text-xs text-slate-400">None listed</span>;
          }
          return (
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                {g.fullName}
              </p>
              <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {g.phone}
              </p>
            </div>
          );
        },
      },
      {
        key: 'status',
        header: 'Status',
        sortable: true,
        sortValue: (row) => row.status,
        render: (row) => {
          const facilitators =
            Array.isArray(row.interviewFacilitators) && row.interviewFacilitators.length > 0
              ? row.interviewFacilitators
              : row.interviewFacilitatorName
                ? [{ id: row.interviewFacilitatorId ?? '', fullName: row.interviewFacilitatorName, roleLabel: '' }]
                : [];
          const facilitatorLabel =
            facilitators.length === 0
              ? null
              : facilitators.length === 1
                ? facilitators[0].fullName
                : `${facilitators[0].fullName} +${facilitators.length - 1}`;
          return (
            <div className="whitespace-nowrap">
              <span className={`text-xs ${applicantStatusTextClass(row.status)}`}>
                {APPLICANT_STATUS_LABEL[row.status]}
              </span>
              {row.status === 'INTERVIEW_SCHEDULED' && (facilitatorLabel || row.interviewDate) && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-[200px]">
                  {facilitatorLabel ?? ''}
                  {facilitatorLabel && row.interviewDate ? ' · ' : ''}
                  {row.interviewDate ? formatInterviewDateTime(row.interviewDate) : ''}
                </p>
              )}
              {row.convertedAdmissionNumber && (
                <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                  {row.convertedAdmissionNumber}
                </p>
              )}
            </div>
          );
        },
      },
      {
        key: 'submitted',
        header: 'Submitted',
        sortable: true,
        sortValue: (row) => row.createdAt,
        render: (row) => (
          <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
            {formatShortDate(row.createdAt)}
          </span>
        ),
      },
      {
        key: 'actions',
        header: 'Actions',
        align: 'right',
        render: (row) => {
          const applicantName = formatApplicantName(row);
          return (
            <div
              className="inline-flex items-center justify-end gap-1 whitespace-nowrap"
              onClick={(e) => e.stopPropagation()}
            >
              <IconActionButton
                tooltip="View applicant"
                ariaLabel={`View ${applicantName}`}
                onClick={() => navigate(`/app/applicants/${row.id}`)}
                className="text-slate-600 dark:text-slate-300 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] hover:bg-[#228B22]/10 dark:hover:bg-[#228B22]/20"
              >
                <Eye className="w-[15px] h-[15px]" />
              </IconActionButton>
              {canReview && row.status === 'SUBMITTED' && (
                <IconActionButton
                  tooltip="Start review"
                  ariaLabel={`Start review for ${applicantName}`}
                  onClick={() => {
                    setActionComment('');
                    setActionTarget({ applicant: row, action: 'START_REVIEW' });
                  }}
                  className="text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-500/10"
                >
                  <ClipboardCheck className="w-[15px] h-[15px]" />
                </IconActionButton>
              )}
              {canApprove &&
                ['SUBMITTED', 'UNDER_REVIEW', 'INTERVIEW_SCHEDULED', 'WAITLISTED'].includes(
                  row.status
                ) && (
                  <>
                    <IconActionButton
                      tooltip="Approve slot"
                      ariaLabel={`Approve ${applicantName}`}
                      onClick={() => {
                        setActionComment('');
                        setActionTarget({ applicant: row, action: 'APPROVE' });
                      }}
                      className="text-[#228B22] dark:text-[#4ade80] hover:bg-[#228B22]/10 dark:hover:bg-[#228B22]/20"
                    >
                      <CheckCircle2 className="w-[15px] h-[15px]" />
                    </IconActionButton>
                    <IconActionButton
                      tooltip="Reject application"
                      ariaLabel={`Reject ${applicantName}`}
                      onClick={() => {
                        setActionComment('');
                        setActionTarget({ applicant: row, action: 'REJECT' });
                      }}
                      className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10"
                    >
                      <XCircle className="w-[15px] h-[15px]" />
                    </IconActionButton>
                  </>
                )}
              {canEnroll && row.status === 'APPROVED' && (
                <button
                  type="button"
                  onClick={() => openEnrollModal(row)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-md bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors whitespace-nowrap"
                >
                  <GraduationCap className="w-3.5 h-3.5" />
                  <span>Enroll</span>
                </button>
              )}
            </div>
          );
        },
      },
    );
    return base;
  }, [
    isMultiCampus,
    canReview,
    showBulkSelect,
    canApprove,
    canEnroll,
    navigate,
    allVisibleEligibleSelected,
    someVisibleEligibleSelected,
    eligibleVisibleApplicants.length,
    selectedIds,
    toggleSelectAllVisible,
    toggleSelectRow,
  ]);

  const pendingReviewCount = stats.submitted + stats.underReview + stats.interviewScheduled;

  return (
    <AppShell
      title="Applicants"
      breadcrumb={
        selectedSchool
          ? `${selectedSchool.name} · ${
              selectedSchool.operatingModel === 'MULTI_CAMPUS' ? 'Multi-Branch' : 'Standalone'
            }`
          : undefined
      }
    >
      <div className="space-y-6">
        <PageHeader
          icon={UserPlus}
          title={selectedSchool ? `${selectedSchool.name} — Admissions` : 'Applicants & Admissions'}
          subtitle="Review incoming student applications, schedule interviews, and convert approved candidates to enrolled students."
          meta={[
            selectedSchool
              ? selectedSchool.operatingModel === 'MULTI_CAMPUS'
                ? 'Multi-Branch'
                : 'Standalone'
              : 'All authorized schools',
            `${stats.total} ${stats.total === 1 ? 'applicant' : 'applicants'}`,
            `${pendingReviewCount} in review pipeline`,
          ]}
          actions={
            canCreate && selectedSchoolId ? (
              <button
                type="button"
                onClick={() => navigate('/app/apply')}
                className={PAGE_HEADER_PRIMARY_BTN}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New application</span>
              </button>
            ) : undefined
          }
          footer={
            <InfoCardStrip
              embedded
              items={[
                {
                  label: 'Total Applicants',
                  value: stats.total,
                  icon: Users,
                  hint: isMultiCampus ? 'Across authorized branches' : 'Standalone school queue',
                },
                {
                  label: 'In Review Pipeline',
                  value: pendingReviewCount,
                  icon: Clock,
                  hint: `${stats.submitted} new · ${stats.underReview} review · ${stats.interviewScheduled} interview`,
                },
                {
                  label: 'Waitlisted',
                  value: stats.waitlisted,
                  icon: ClipboardCheck,
                  hint: 'Holding for slot availability',
                },
                {
                  label: 'Approved',
                  value: stats.approved,
                  icon: CheckCircle2,
                  hint: 'Ready to enroll as students',
                },
                {
                  label: 'Enrolled',
                  value: stats.enrolled,
                  icon: UserPlus,
                  hint: 'Converted to student registry',
                },
              ]}
            />
          }
        />

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 overflow-x-auto max-w-full">
              {APPLICANT_STATUS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setStatusFilter(opt.value)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === opt.value
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {schools.length > 1 && (
                <select
                  aria-label="Filter by school"
                  value={selectedSchoolId}
                  onChange={(e) => {
                    setSelectedSchoolId(e.target.value);
                    setCampusFilter('ALL');
                  }}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300"
                >
                  {schools.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}
              {gradeLevels.length > 0 && (
                <select
                  aria-label="Filter by target grade"
                  value={gradeFilter}
                  onChange={(e) => setGradeFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300"
                >
                  <option value="ALL">All grades</option>
                  {gradeLevels.map((grade) => (
                    <option key={grade} value={grade}>
                      {grade}
                    </option>
                  ))}
                </select>
              )}
              {isMultiCampus && campuses.length > 1 && (
                <select
                  aria-label="Filter by branch"
                  value={campusFilter}
                  onChange={(e) => setCampusFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300"
                >
                  <option value="ALL">All branches</option>
                  {campuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {showBulkSelect && eligibleVisibleApplicants.length > 0 && (
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-[#228B22]/5 dark:bg-[#228B22]/10 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                {selectedApplicants.length > 0 ? (
                  <>
                    <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {selectedApplicants.length} selected
                    </span>
                    {!allVisibleEligibleSelected && (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedIds(new Set(eligibleVisibleApplicants.map((a) => a.id)))
                        }
                        className="font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                      >
                        Select all{' '}
                        {gradeFilter !== 'ALL' ? gradeFilter : 'interview'} (
                        {eligibleVisibleApplicants.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedIds(new Set())}
                      className="text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                    >
                      Clear
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedIds(new Set(eligibleVisibleApplicants.map((a) => a.id)))
                    }
                    className="font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                  >
                    Select all {gradeFilter !== 'ALL' ? gradeFilter : 'interview'} applicants (
                    {eligibleVisibleApplicants.length})
                  </button>
                )}
              </div>

              {selectedApplicants.length > 0 && (
                <button
                  type="button"
                  onClick={() => setBulkInterviewOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors whitespace-nowrap"
                >
                  <CalendarClock className="w-3.5 h-3.5" />
                  <span>Assign interviewer</span>
                </button>
              )}
            </div>
          )}

          <DataTable
            columns={columns}
            rows={applicants}
            rowKey={(row) => row.id}
            loading={loading}
            searchPlaceholder="Search application no., name, grade, or guardian..."
            searchValue={search}
            onSearchChange={setSearch}
            emptyTitle="No applicants found"
            emptyDescription={
              statusFilter !== 'ALL' || gradeFilter !== 'ALL' || search.trim()
                ? 'Try clearing your filters to see all applications.'
                : 'Submit a new slot application to start the admissions approval workflow.'
            }
            onRowClick={(row) => navigate(`/app/applicants/${row.id}`)}
          />
        </div>
      </div>

      {/* New Application Modal */}
      <FormModal
        open={createOpen}
        title="New student slot application"
        subtitle={
          selectedSchool
            ? `${selectedSchool.name}${
                isMultiCampus ? ' · Select target branch' : ' · Standalone school'
              }`
            : undefined
        }
        maxWidthClass="max-w-2xl"
        busy={creating}
        onClose={() => setCreateOpen(false)}
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          {isMultiCampus && campuses.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <FormFieldLabel htmlFor="app-campus" label="Target branch" required />
                <select
                  id="app-campus"
                  required
                  value={createForm.campusId}
                  onChange={(e) => setCreateForm((f) => ({ ...f, campusId: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {campuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <FormFieldLabel htmlFor="app-alt-campus" label="Alternate branch (optional)" optional />
                <select
                  id="app-alt-campus"
                  value={createForm.alternateCampusId}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, alternateCampusId: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="">None</option>
                  {campuses
                    .filter((c) => c.id !== createForm.campusId)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <FormFieldLabel htmlFor="app-first" label="First name" required />
              <input
                id="app-first"
                type="text"
                required
                value={createForm.firstName}
                onChange={(e) => setCreateForm((f) => ({ ...f, firstName: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="app-mid" label="Middle name" optional />
              <input
                id="app-mid"
                type="text"
                value={createForm.middleName}
                onChange={(e) => setCreateForm((f) => ({ ...f, middleName: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="app-last" label="Last name" required />
              <input
                id="app-last"
                type="text"
                required
                value={createForm.lastName}
                onChange={(e) => setCreateForm((f) => ({ ...f, lastName: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <FormFieldLabel label="Date of birth" required />
              <DatePicker
                required
                value={createForm.dateOfBirth}
                ariaLabel="Date of birth"
                onChange={(val) => setCreateForm((f) => ({ ...f, dateOfBirth: val }))}
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="app-gender" label="Gender" required />
              <select
                id="app-gender"
                value={createForm.gender}
                onChange={(e) =>
                  setCreateForm((f) => ({ ...f, gender: e.target.value as Gender }))
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="FEMALE">Female</option>
                <option value="MALE">Male</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
            <div>
              <FormFieldLabel htmlFor="app-source" label="Application source" required />
              <select
                id="app-source"
                value={createForm.source}
                onChange={(e) =>
                  setCreateForm((f) => ({ ...f, source: e.target.value as ApplicationSource }))
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="WALK_IN">Walk-in</option>
                <option value="ONLINE">Online</option>
                <option value="TRANSFER">Transfer</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <FormFieldLabel htmlFor="app-grade" label="Target grade" required />
              <input
                id="app-grade"
                type="text"
                required
                value={createForm.targetGradeLevel}
                onChange={(e) =>
                  setCreateForm((f) => ({ ...f, targetGradeLevel: e.target.value }))
                }
                placeholder="e.g. Grade 5"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="app-stream" label="Preferred stream" optional />
              <input
                id="app-stream"
                type="text"
                value={createForm.preferredStream}
                onChange={(e) =>
                  setCreateForm((f) => ({ ...f, preferredStream: e.target.value }))
                }
                placeholder="e.g. East"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="app-prev" label="Previous school" optional />
              <input
                id="app-prev"
                type="text"
                value={createForm.previousSchool}
                onChange={(e) =>
                  setCreateForm((f) => ({ ...f, previousSchool: e.target.value }))
                }
                placeholder="Optional"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Primary guardian contact (optional)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FormFieldLabel htmlFor="app-gname" label="Guardian full name" optional />
                <input
                  id="app-gname"
                  type="text"
                  value={createForm.guardianName}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, guardianName: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <FormFieldLabel htmlFor="app-gphone" label="Phone number" optional />
                <input
                  id="app-gphone"
                  type="tel"
                  placeholder="+254 712 345 678"
                  value={createForm.guardianPhone}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, guardianPhone: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <FormFieldLabel htmlFor="app-gemail" label="Email" optional />
                <input
                  id="app-gemail"
                  type="email"
                  value={createForm.guardianEmail}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, guardianEmail: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <FormFieldLabel htmlFor="app-grel" label="Relationship" optional />
                <select
                  id="app-grel"
                  value={createForm.guardianRelationship}
                  onChange={(e) =>
                    setCreateForm((f) => ({
                      ...f,
                      guardianRelationship: e.target.value as GuardianRelationship,
                    }))
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="MOTHER">Mother</option>
                  <option value="FATHER">Father</option>
                  <option value="GUARDIAN">Guardian</option>
                  <option value="SPONSOR">Sponsor</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
            </div>
          </div>

          <div>
            <FormFieldLabel htmlFor="app-notes" label="Application notes" optional />
            <textarea
              id="app-notes"
              rows={2}
              value={createForm.notes}
              onChange={(e) => setCreateForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Admissions remarks, slot priority, or documents received..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={creating}
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60"
            >
              {creating ? 'Submitting…' : 'Submit application'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Quick Workflow Decision Modal */}
      <FormModal
        open={Boolean(actionTarget)}
        title={
          actionTarget?.action === 'APPROVE'
            ? 'Approve slot application'
            : actionTarget?.action === 'REJECT'
              ? 'Reject application'
              : actionTarget?.action === 'WAITLIST'
                ? 'Place on waitlist'
                : 'Start application review'
        }
        subtitle={
          actionTarget
            ? `${formatApplicantName(actionTarget.applicant)} · ${actionTarget.applicant.applicationNumber}`
            : undefined
        }
        maxWidthClass="max-w-lg"
        busy={submittingAction}
        onClose={() => setActionTarget(null)}
      >
        <form onSubmit={handleQuickActionSubmit} className="space-y-4">
          <div>
            <FormFieldLabel
              htmlFor="app-action-comment"
              label={
                actionTarget?.action === 'REJECT' ? 'Reason for rejection' : 'Decision / review note'
              }
              required={actionTarget?.action === 'REJECT'}
              optional={actionTarget?.action !== 'REJECT'}
            />
            <textarea
              id="app-action-comment"
              rows={3}
              required={actionTarget?.action === 'REJECT'}
              value={actionComment}
              onChange={(e) => setActionComment(e.target.value)}
              placeholder={
                actionTarget?.action === 'APPROVE'
                  ? 'Optional approval notes or onboarding instructions...'
                  : actionTarget?.action === 'REJECT'
                    ? 'Explain why this application is being declined...'
                    : 'Add context for the admissions team...'
              }
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={submittingAction}
              onClick={() => setActionTarget(null)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingAction}
              className={`px-4 py-2 text-xs font-semibold rounded-lg text-white disabled:opacity-60 ${
                actionTarget?.action === 'REJECT'
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-[#228B22] hover:bg-[#1B6E1B]'
              }`}
            >
              {submittingAction ? 'Saving…' : 'Confirm'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Enroll Applicant Modal */}
      <FormModal
        open={Boolean(enrollTarget)}
        title="Enroll approved applicant"
        subtitle={
          enrollTarget
            ? `${formatApplicantName(enrollTarget)} · ${enrollTarget.applicationNumber}`
            : undefined
        }
        maxWidthClass="max-w-lg"
        busy={enrolling}
        onClose={() => setEnrollTarget(null)}
      >
        <form onSubmit={handleEnrollSubmit} className="space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-400">
            This creates an active student record, copies guardian contacts and medical notes, and
            links the student back to this application.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  Admission number
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Automatically generated by the system using this school&apos;s numbering prefix.
                </p>
              </div>
              <span className="font-mono text-[11px] font-medium text-[#1B6E1B] dark:text-[#4ade80] whitespace-nowrap shrink-0">
                Auto-assigned
              </span>
            </div>
            {isMultiCampus && campuses.length > 0 && (
              <div>
                <FormFieldLabel htmlFor="enr-campus" label="Enrolling branch" required />
                <select
                  id="enr-campus"
                  required
                  value={enrollForm.campusId}
                  onChange={(e) => setEnrollForm((f) => ({ ...f, campusId: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {campuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <FormFieldLabel htmlFor="enr-grade" label="Grade level" required />
              <input
                id="enr-grade"
                type="text"
                required
                value={enrollForm.gradeLevel}
                onChange={(e) => setEnrollForm((f) => ({ ...f, gradeLevel: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="enr-stream" label="Stream" required />
              <input
                id="enr-stream"
                type="text"
                required
                value={enrollForm.stream}
                onChange={(e) => setEnrollForm((f) => ({ ...f, stream: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={enrolling}
              onClick={() => setEnrollTarget(null)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={enrolling}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60"
            >
              {enrolling ? 'Enrolling…' : 'Confirm & enroll student'}
            </button>
          </div>
        </form>
      </FormModal>

      <BulkInterviewModal
        open={bulkInterviewOpen}
        schoolId={selectedSchoolId}
        selectedApplicants={selectedApplicants}
        onClose={() => setBulkInterviewOpen(false)}
        onSuccess={handleBulkInterviewSuccess}
      />
    </AppShell>
  );
}
