import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  ClipboardCheck,
  Download,
  Eye,
  FileEdit,
  Paperclip,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  CampusRecord,
  ClassRecord,
  StaffProfileRecord,
  SubjectRecord,
  TermRecord,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import {
  PAGE_HEADER_PRIMARY_BTN,
  PAGE_HEADER_SECONDARY_BTN,
  PageHeader,
} from '../components/PageHeader.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { DatePicker, TimePicker } from '../components/ui/index.ts';
import { AssignmentComposerModal } from '../components/assignments/v2/AssignmentComposerModal.tsx';
import { AssignmentDetailDrawer } from '../components/assignments/v2/AssignmentDetailDrawer.tsx';
import { SubmissionsReviewDrawer } from '../components/assignments/v2/SubmissionsReviewDrawer.tsx';
import {
  CATEGORY_LABELS,
  EVALUATION_MODE_SHORT,
  STATUS_LABELS,
  SUBMISSION_MODE_SHORT,
  formatEatDateOnly,
  formatEatDateTime,
  isDueOverdue,
  statusTextColor,
  type V2AnalyticsOverview,
  type V2AssignmentCategory,
  type V2AssignmentRecord,
  type V2AssignmentSettings,
  type V2AssignmentStatus,
  type V2ClassWorkloadEntry,
  type V2EvaluationMode,
  type V2Paginated,
  type V2SubmissionMode,
} from '../components/assignments/v2/assignmentsApi.ts';
import { apiFetch, apiFetchBlob, downloadBlob } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

export type AssignmentsHubSection = 'coursework' | 'analytics' | 'settings';

export interface AssignmentsHubPageProps {
  section?: AssignmentsHubSection;
}

const DEFAULT_SETTINGS: V2AssignmentSettings = {
  schoolId: '',
  organizationId: '',
  maxDailyAssignmentsPerClass: 3,
  maxUploadSizeMb: 10,
  defaultAllowLate: true,
  reminderHoursBeforeDue: 24,
  notifyParentsOnPublish: true,
  notifyParentsOnOverdue: true,
  quietHoursStart: '21:00',
  quietHoursEnd: '06:30',
  updatedBy: null,
  updatedAt: '',
};

const PAGE_LIMIT = 25;

export function AssignmentsHubPage({ section = 'coursework' }: AssignmentsHubPageProps) {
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
    roleKeys.has('academic_head') ||
    (hasPermission('academic.manage') && activeContext?.scope !== 'CAMPUS');

  const isCampusAdmin =
    roleKeys.has('campus_admin') ||
    (hasPermission('academic.manage') && activeContext?.scope === 'CAMPUS');

  const canReassign = isSchoolAdmin || isCampusAdmin;
  const canViewClassWorkload = isSchoolAdmin || isCampusAdmin;
  const canUpdateSettings = isSchoolAdmin;
  const canManageCoursework =
    isSchoolAdmin ||
    isCampusAdmin ||
    roleKeys.has('teacher') ||
    effectiveRole === 'teacher' ||
    hasPermission('academic.coursework.manage');

  // Reference data
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);
  const [terms, setTerms] = useState<TermRecord[]>([]);
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [subjects, setSubjects] = useState<SubjectRecord[]>([]);
  const [staff, setStaff] = useState<StaffProfileRecord[]>([]);
  const [settings, setSettings] = useState<V2AssignmentSettings>(DEFAULT_SETTINGS);
  const [settingsDraft, setSettingsDraft] = useState<V2AssignmentSettings>(DEFAULT_SETTINGS);

  // List state
  const [assignments, setAssignments] = useState<V2AssignmentRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | V2AssignmentStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | V2AssignmentCategory>('all');
  const [submissionFilter, setSubmissionFilter] = useState<'all' | V2SubmissionMode>('all');
  const [evaluationFilter, setEvaluationFilter] = useState<'all' | V2EvaluationMode>('all');
  const [termFilter, setTermFilter] = useState('');
  const [campusFilter, setCampusFilter] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [holidayOnly, setHolidayOnly] = useState(false);
  const [cbcPortfolioOnly, setCbcPortfolioOnly] = useState(false);

  // Analytics state
  const [overview, setOverview] = useState<V2AnalyticsOverview | null>(null);
  const [workloadData, setWorkloadData] = useState<{
    maxDaily: number;
    timezone: string;
    classes: V2ClassWorkloadEntry[];
  } | null>(null);
  const [analyticsWeekStart, setAnalyticsWeekStart] = useState('');
  const [analyticsLoading, setAnalyticsLoading] = useState(false);

  // Settings saving
  const [savingSettings, setSavingSettings] = useState(false);

  // Modals / Drawers
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingAssignment, setEditingAssignment] = useState<V2AssignmentRecord | null>(null);
  const [detailAssignment, setDetailAssignment] = useState<V2AssignmentRecord | null>(null);
  const [reviewAssignment, setReviewAssignment] = useState<V2AssignmentRecord | null>(null);

  // Load reference data for active school
  const loadReferences = useCallback(async () => {
    if (!schoolId) return;
    try {
      const [acadRes, campusRes, staffRes, settingsRes] = await Promise.all([
        apiFetch<{
          terms: TermRecord[];
          classes: ClassRecord[];
          subjects: SubjectRecord[];
        }>(`/schools/${encodeURIComponent(schoolId)}/academics`).catch(() => ({
          terms: [] as TermRecord[],
          classes: [] as ClassRecord[],
          subjects: [] as SubjectRecord[],
        })),
        apiFetch<{ campuses: CampusRecord[] }>(
          `/schools/${encodeURIComponent(schoolId)}/campuses`
        ).catch(() => ({ campuses: [] as CampusRecord[] })),
        apiFetch<{ items?: StaffProfileRecord[]; staff?: StaffProfileRecord[] }>(
          `/schools/${encodeURIComponent(schoolId)}/staff?limit=200`
        ).catch(() => ({ items: [] as StaffProfileRecord[], staff: [] as StaffProfileRecord[] })),
        apiFetch<{ settings: V2AssignmentSettings }>('/v1/assignments/settings').catch(() => null),
      ]);
      const loadedTerms = acadRes.terms ?? [];
      setTerms(loadedTerms);
      setClasses((acadRes.classes ?? []).filter((c) => c.status === 'ACTIVE'));
      setSubjects((acadRes.subjects ?? []).filter((s) => s.status === 'ACTIVE'));
      setCampuses((campusRes.campuses ?? []).filter((c) => c.status === 'ACTIVE'));
      setStaff((staffRes.staff ?? staffRes.items ?? []).filter((s) => s.status === 'ACTIVE'));
      if (settingsRes?.settings) {
        setSettings(settingsRes.settings);
        setSettingsDraft(settingsRes.settings);
      }
      setTermFilter((prev) => {
        if (prev && loadedTerms.some((t) => t.id === prev)) return prev;
        return '';
      });
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load school metadata.');
    }
  }, [schoolId, notify]);

  const loadAssignments = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('limit', String(PAGE_LIMIT));
      params.set('offset', String(offset));
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (categoryFilter !== 'all') params.set('category', categoryFilter);
      if (submissionFilter !== 'all') params.set('submissionMode', submissionFilter);
      if (evaluationFilter !== 'all') params.set('evaluationMode', evaluationFilter);
      if (termFilter) params.set('academicTermId', termFilter);
      if (campusFilter) params.set('campusId', campusFilter);
      if (classFilter) params.set('classSectionId', classFilter);
      if (subjectFilter) params.set('subjectId', subjectFilter);
      if (holidayOnly) params.set('holidayOnly', 'true');
      if (cbcPortfolioOnly) params.set('cbcPortfolioOnly', 'true');

      const res = await apiFetch<V2Paginated<V2AssignmentRecord>>(
        `/v1/assignments?${params.toString()}`
      );
      setAssignments(res.items ?? []);
      setTotal(res.total ?? 0);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load coursework assignments.');
      setAssignments([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [
    schoolId,
    offset,
    statusFilter,
    categoryFilter,
    submissionFilter,
    evaluationFilter,
    termFilter,
    campusFilter,
    classFilter,
    subjectFilter,
    holidayOnly,
    cbcPortfolioOnly,
    notify,
  ]);

  const loadAnalytics = useCallback(async () => {
    if (!schoolId) return;
    setAnalyticsLoading(true);
    try {
      const ovParams = new URLSearchParams();
      if (termFilter) ovParams.set('academicTermId', termFilter);
      if (campusFilter) ovParams.set('campusId', campusFilter);
      if (categoryFilter !== 'all') ovParams.set('category', categoryFilter);

      const wlParams = new URLSearchParams();
      if (termFilter) wlParams.set('academicTermId', termFilter);
      if (campusFilter) wlParams.set('campusId', campusFilter);
      if (analyticsWeekStart) wlParams.set('weekStart', analyticsWeekStart);

      const [ovRes, wlRes] = await Promise.all([
        apiFetch<V2AnalyticsOverview>(`/v1/assignments/analytics/overview?${ovParams.toString()}`).catch(() => null),
        canViewClassWorkload
          ? apiFetch<{ maxDaily: number; timezone: string; classes: V2ClassWorkloadEntry[] }>(
              `/v1/assignments/analytics/class-workload?${wlParams.toString()}`
            ).catch(() => null)
          : Promise.resolve(null),
      ]);
      setOverview(ovRes);
      setWorkloadData(wlRes);
    } finally {
      setAnalyticsLoading(false);
    }
  }, [schoolId, termFilter, campusFilter, categoryFilter, analyticsWeekStart, canViewClassWorkload]);

  useEffect(() => {
    void loadReferences();
  }, [loadReferences]);

  useEffect(() => {
    void loadAssignments();
  }, [loadAssignments]);

  useEffect(() => {
    if (section === 'analytics' || section === 'coursework') {
      void loadAnalytics();
    }
  }, [section, loadAnalytics]);

  const visibleAssignments = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return assignments;
    return assignments.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        (a.subjectName ?? '').toLowerCase().includes(q) ||
        (a.subjectCode ?? '').toLowerCase().includes(q) ||
        (a.classSectionName ?? '').toLowerCase().includes(q) ||
        (a.createdByTeacherName ?? '').toLowerCase().includes(q)
    );
  }, [assignments, search]);

  const handleQuickPublish = async (a: V2AssignmentRecord) => {
    try {
      const res = await apiFetch<{ submissionsCreated: number }>(
        `/v1/assignments/${encodeURIComponent(a.id)}/publish`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      notify('success', `Published "${a.title}" to ${res.submissionsCreated} learners.`);
      void loadAssignments();
      void loadAnalytics();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to publish assignment.');
    }
  };

  const handleExportCsv = async () => {
    const exportTermId = termFilter || terms.find((t) => t.isCurrent)?.id || terms[0]?.id;
    if (!exportTermId) {
      notify('error', 'Select an academic term before exporting.');
      return;
    }
    setExporting(true);
    try {
      const params = new URLSearchParams({ academicTermId: exportTermId });
      if (campusFilter) params.set('campusId', campusFilter);
      if (classFilter) params.set('classSectionId', classFilter);
      if (subjectFilter) params.set('subjectId', subjectFilter);
      if (categoryFilter !== 'all') params.set('category', categoryFilter);
      if (holidayOnly) params.set('holidayOnly', 'true');

      const { blob, filename } = await apiFetchBlob(
        `/v1/assignments/exports/term-summary.csv?${params.toString()}`
      );
      downloadBlob(blob, filename ?? `assignments-term-${exportTermId}.csv`);
      notify('success', 'Term summary CSV downloaded.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to export CSV.');
    } finally {
      setExporting(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canUpdateSettings) return;
    setSavingSettings(true);
    try {
      const res = await apiFetch<{ settings: V2AssignmentSettings }>('/v1/assignments/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          maxDailyAssignmentsPerClass: Number(settingsDraft.maxDailyAssignmentsPerClass),
          maxUploadSizeMb: Number(settingsDraft.maxUploadSizeMb),
          defaultAllowLate: settingsDraft.defaultAllowLate,
          reminderHoursBeforeDue: Number(settingsDraft.reminderHoursBeforeDue),
          notifyParentsOnPublish: settingsDraft.notifyParentsOnPublish,
          notifyParentsOnOverdue: settingsDraft.notifyParentsOnOverdue,
          quietHoursStart: settingsDraft.quietHoursStart || null,
          quietHoursEnd: settingsDraft.quietHoursEnd || null,
        }),
      });
      setSettings(res.settings);
      setSettingsDraft(res.settings);
      notify('success', 'Assignment module settings saved.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const pageTitle =
    section === 'analytics'
      ? 'Coursework Analytics & Workload'
      : section === 'settings'
        ? 'Assignment Settings'
        : 'Coursework & Assignments';

  const pageSubtitle =
    section === 'analytics'
      ? 'Monitor completion rates, overdue pressure, pending teacher reviews, and daily class workload limits.'
      : section === 'settings'
        ? 'Configure daily homework limits, upload ceilings, parent notifications, and East Africa Time quiet hours.'
        : 'Create, publish, review, and export daily homework, projects, holiday work, and CBC portfolio activities.';

  const currentDayKeys = useMemo(() => {
    if (!workloadData) return [] as string[];
    const set = new Set<string>();
    for (const c of workloadData.classes) {
      for (const d of Object.keys(c.dailyBreakdown)) set.add(d);
    }
    return Array.from(set).sort();
  }, [workloadData]);

  return (
    <AppShell title={pageTitle} breadcrumb={pageTitle}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        <PageHeader
          icon={section === 'analytics' ? BarChart3 : section === 'settings' ? SlidersHorizontal : BookOpen}
          title={pageTitle}
          subtitle={pageSubtitle}
          meta={
            schoolId
              ? [`${total} coursework items`, `Max ${settings.maxDailyAssignmentsPerClass}/day per class`]
              : undefined
          }
          actions={
            schoolId ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    void loadAssignments();
                    void loadAnalytics();
                  }}
                  disabled={loading || analyticsLoading}
                  className={PAGE_HEADER_SECONDARY_BTN}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading || analyticsLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
                {section === 'coursework' && (
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleExportCsv()}
                    className={PAGE_HEADER_SECONDARY_BTN}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{exporting ? 'Exporting…' : 'Export CSV'}</span>
                  </button>
                )}
                {canManageCoursework && section !== 'settings' && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingAssignment(null);
                      setComposerOpen(true);
                    }}
                    className={PAGE_HEADER_PRIMARY_BTN}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New Assignment</span>
                  </button>
                )}
              </>
            ) : undefined
          }
          footer={
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
              <button
                type="button"
                onClick={() => navigate('/app/assignments')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  section === 'coursework'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Coursework
              </button>
              <button
                type="button"
                onClick={() => navigate('/app/assignments/analytics')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  section === 'analytics'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Analytics & Workload
              </button>
              <button
                type="button"
                onClick={() => navigate('/app/assignments/settings')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  section === 'settings'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Settings
              </button>
            </div>
          }
        />

        {!schoolId ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-12 text-center space-y-2">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Select a school context to manage coursework
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Use the workspace switcher in the sidebar to choose an active school.
            </p>
          </div>
        ) : section === 'coursework' ? (
          <div className="space-y-5">
            {/* Clean Summary KPI Strip */}
            {overview && (
              <div className="grid grid-cols-2 md:grid-cols-5 gap-4 py-4 px-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Published Tasks</p>
                  <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {overview.totalPublishedAssignments}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Completion Rate</p>
                  <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#1B6E1B] dark:text-[#4ade80]">
                    {overview.overallCompletionRate}%
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Overdue Rate</p>
                  <p
                    className={`mt-1 text-2xl font-semibold font-mono tabular-nums ${
                      overview.overdueRate > 15
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {overview.overdueRate}%
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Pending Reviews</p>
                  <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-amber-700 dark:text-amber-400">
                    {overview.pendingTeacherReviewsCount}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Holiday Work Done</p>
                  <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {overview.holidayWorkCount > 0 ? `${overview.holidayWorkCompletionRate}%` : '—'}
                  </p>
                </div>
              </div>
            )}

            {/* Filters */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[220px] max-w-sm">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search title, subject, class, or teacher…"
                    className="w-full h-9 pl-8 pr-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <select
                  aria-label="Filter status"
                  value={statusFilter}
                  onChange={(e) => {
                    setOffset(0);
                    setStatusFilter(e.target.value as 'all' | V2AssignmentStatus);
                  }}
                  className="h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                >
                  <option value="all">All Statuses</option>
                  {(Object.keys(STATUS_LABELS) as V2AssignmentStatus[]).map((s) => (
                    <option key={s} value={s}>
                      {STATUS_LABELS[s]}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter category"
                  value={categoryFilter}
                  onChange={(e) => {
                    setOffset(0);
                    setCategoryFilter(e.target.value as 'all' | V2AssignmentCategory);
                  }}
                  className="h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                >
                  <option value="all">All Categories</option>
                  {(Object.keys(CATEGORY_LABELS) as V2AssignmentCategory[]).map((c) => (
                    <option key={c} value={c}>
                      {CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter term"
                  value={termFilter}
                  onChange={(e) => {
                    setOffset(0);
                    setTermFilter(e.target.value);
                  }}
                  className="h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                >
                  <option value="">All Terms</option>
                  {terms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}{t.isCurrent ? ' (Current)' : ''}
                    </option>
                  ))}
                </select>
                {campuses.length > 1 && (
                  <select
                    aria-label="Filter campus"
                    value={campusFilter}
                    onChange={(e) => {
                      setOffset(0);
                      setCampusFilter(e.target.value);
                    }}
                    className="h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                  >
                    <option value="">All Campuses</option>
                    {campuses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  aria-label="Filter class"
                  value={classFilter}
                  onChange={(e) => {
                    setOffset(0);
                    setClassFilter(e.target.value);
                  }}
                  className="h-8 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                >
                  <option value="">All Classes</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter subject"
                  value={subjectFilter}
                  onChange={(e) => {
                    setOffset(0);
                    setSubjectFilter(e.target.value);
                  }}
                  className="h-8 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                >
                  <option value="">All Subjects</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter submission mode"
                  value={submissionFilter}
                  onChange={(e) => {
                    setOffset(0);
                    setSubmissionFilter(e.target.value as 'all' | V2SubmissionMode);
                  }}
                  className="h-8 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                >
                  <option value="all">Any Submission Mode</option>
                  {(Object.keys(SUBMISSION_MODE_SHORT) as V2SubmissionMode[]).map((m) => (
                    <option key={m} value={m}>
                      {SUBMISSION_MODE_SHORT[m]}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter evaluation mode"
                  value={evaluationFilter}
                  onChange={(e) => {
                    setOffset(0);
                    setEvaluationFilter(e.target.value as 'all' | V2EvaluationMode);
                  }}
                  className="h-8 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                >
                  <option value="all">Any Evaluation Mode</option>
                  {(Object.keys(EVALUATION_MODE_SHORT) as V2EvaluationMode[]).map((m) => (
                    <option key={m} value={m}>
                      {EVALUATION_MODE_SHORT[m]}
                    </option>
                  ))}
                </select>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer ml-1">
                  <input
                    type="checkbox"
                    checked={holidayOnly}
                    onChange={(e) => {
                      setOffset(0);
                      setHolidayOnly(e.target.checked);
                    }}
                    className="rounded border-slate-300 text-[#228B22]"
                  />
                  Holiday work only
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cbcPortfolioOnly}
                    onChange={(e) => {
                      setOffset(0);
                      setCbcPortfolioOnly(e.target.checked);
                    }}
                    className="rounded border-slate-300 text-[#228B22]"
                  />
                  CBC Portfolio only
                </label>
              </div>
            </div>

            {/* Assignments Data Grid */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-3 min-w-[260px]">Assignment</th>
                      <th className="px-4 py-3 whitespace-nowrap">Class & Subject</th>
                      <th className="px-4 py-3 whitespace-nowrap">Mode</th>
                      <th className="px-4 py-3 whitespace-nowrap">Due (EAT)</th>
                      <th className="px-4 py-3 whitespace-nowrap">Progress</th>
                      <th className="px-4 py-3 whitespace-nowrap">Status</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {loading && assignments.length === 0 ? (
                      Array.from({ length: 5 }).map((_, i) => (
                        <tr key={i}>
                          <td colSpan={7} className="px-4 py-4">
                            <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
                          </td>
                        </tr>
                      ))
                    ) : visibleAssignments.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-12 text-center space-y-2">
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                            No coursework assignments found
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Adjust your filters or create a new homework, project, or CBC activity.
                          </p>
                          {canManageCoursework && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingAssignment(null);
                                setComposerOpen(true);
                              }}
                              className="mt-2 inline-flex items-center gap-1.5 h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Create Assignment
                            </button>
                          )}
                        </td>
                      </tr>
                    ) : (
                      visibleAssignments.map((a) => {
                        const overdue = isDueOverdue(a.dueAt, a.status);
                        const done =
                          a.submissionCounts.submitted +
                          a.submissionCounts.completed +
                          a.submissionCounts.reviewed;
                        const pct =
                          a.submissionCounts.total > 0
                            ? Math.min(100, Math.round((done / a.submissionCounts.total) * 100))
                            : 0;
                        return (
                          <tr
                            key={a.id}
                            onClick={() => setDetailAssignment(a)}
                            className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                          >
                            <td className="px-4 py-3">
                              <p className="font-medium text-slate-900 dark:text-slate-100">
                                {a.title}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                                <span>{CATEGORY_LABELS[a.category]}</span>
                                {a.isCbcPortfolio && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-[#1B6E1B] dark:text-[#4ade80]">CBC Portfolio</span>
                                  </>
                                )}
                                {a.attachmentCount > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="inline-flex items-center gap-0.5 font-mono tabular-nums">
                                      <Paperclip className="w-3 h-3" />
                                      {a.attachmentCount}
                                    </span>
                                  </>
                                )}
                                {a.coveredByTeacherName && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>Cover: {a.coveredByTeacherName}</span>
                                  </>
                                )}
                              </p>
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <p className="font-medium text-slate-800 dark:text-slate-200">
                                {a.classSectionName ?? '—'}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {a.subjectName ?? '—'}
                                {a.campusName ? ` · ${a.campusName}` : ''}
                              </p>
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                              <p>{SUBMISSION_MODE_SHORT[a.submissionMode]}</p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {EVALUATION_MODE_SHORT[a.evaluationMode]}
                                {a.evaluationMode === 'scored' && a.maxScore ? ` (${a.maxScore})` : ''}
                              </p>
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <p
                                className={`font-mono tabular-nums ${
                                  overdue
                                    ? 'text-red-600 dark:text-red-400 font-medium'
                                    : 'text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                {formatEatDateTime(a.dueAt)}
                              </p>
                              {overdue && (
                                <p className="text-[11px] text-red-600 dark:text-red-400">Overdue</p>
                              )}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap min-w-[130px]">
                              {a.status === 'draft' ? (
                                <span className="text-[11px] text-slate-400">Not published</span>
                              ) : (
                                <>
                                  <div className="flex items-center justify-between gap-2 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300">
                                    <span>
                                      {done}/{a.submissionCounts.total}
                                    </span>
                                    <span className="text-slate-400">{pct}%</span>
                                  </div>
                                  <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                    <div
                                      className="h-full rounded-full bg-[#228B22]"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                </>
                              )}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <span className={statusTextColor(a.status)}>
                                {STATUS_LABELS[a.status]}
                              </span>
                            </td>
                            <td
                              className="px-4 py-3 text-right whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="inline-flex items-center gap-1 justify-end">
                                <button
                                  type="button"
                                  title="View details & audit trail"
                                  onClick={() => setDetailAssignment(a)}
                                  className="h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <Eye className="w-4 h-4" />
                                </button>
                                {a.status !== 'draft' && (
                                  <button
                                    type="button"
                                    title="Review submissions"
                                    onClick={() => setReviewAssignment(a)}
                                    className="h-8 w-8 inline-flex items-center justify-center rounded-md text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/10"
                                  >
                                    <ClipboardCheck className="w-4 h-4" />
                                  </button>
                                )}
                                {canManageCoursework && a.status === 'draft' && (
                                  <button
                                    type="button"
                                    title="Publish now"
                                    onClick={() => void handleQuickPublish(a)}
                                    className="h-8 w-8 inline-flex items-center justify-center rounded-md text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/10"
                                  >
                                    <Send className="w-4 h-4" />
                                  </button>
                                )}
                                {canManageCoursework && a.status !== 'closed' && (
                                  <button
                                    type="button"
                                    title="Edit assignment"
                                    onClick={() => {
                                      setEditingAssignment(a);
                                      setComposerOpen(true);
                                    }}
                                    className="h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                                  >
                                    <FileEdit className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              {total > PAGE_LIMIT && (
                <div className="flex items-center justify-between px-4 py-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                  <span className="font-mono tabular-nums">
                    Showing {offset + 1}–{Math.min(offset + PAGE_LIMIT, total)} of {total}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={offset === 0}
                      onClick={() => setOffset((p) => Math.max(0, p - PAGE_LIMIT))}
                      className="h-8 px-3 rounded-md border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={offset + PAGE_LIMIT >= total}
                      onClick={() => setOffset((p) => p + PAGE_LIMIT)}
                      className="h-8 px-3 rounded-md border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : section === 'analytics' ? (
          <div className="space-y-6">
            {/* Analytics filter bar */}
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <select
                aria-label="Filter analytics by term"
                value={termFilter}
                onChange={(e) => setTermFilter(e.target.value)}
                className="h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
              >
                <option value="">All Terms</option>
                {terms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}{t.isCurrent ? ' (Current)' : ''}
                  </option>
                ))}
              </select>
              {campuses.length > 1 && (
                <select
                  aria-label="Filter analytics by campus"
                  value={campusFilter}
                  onChange={(e) => setCampusFilter(e.target.value)}
                  className="h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                >
                  <option value="">All Campuses</option>
                  {campuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <label htmlFor="wl-week" className="whitespace-nowrap">Week starting:</label>
                <div className="w-[152px]">
                  <DatePicker
                    id="wl-week"
                    size="md"
                    clearable
                    value={analyticsWeekStart}
                    onChange={setAnalyticsWeekStart}
                  />
                </div>
              </div>
            </div>

            {/* Overview Metrics */}
            <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
              {[
                { label: 'Published Assignments', value: overview?.totalPublishedAssignments ?? 0, tone: 'text-slate-900 dark:text-slate-100' },
                { label: 'Expected Submissions', value: overview?.totalExpectedSubmissions ?? 0, tone: 'text-slate-900 dark:text-slate-100' },
                { label: 'Completion Rate', value: `${overview?.overallCompletionRate ?? 0}%`, tone: 'text-[#1B6E1B] dark:text-[#4ade80]' },
                { label: 'Overdue Rate', value: `${overview?.overdueRate ?? 0}%`, tone: (overview?.overdueRate ?? 0) > 15 ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-slate-100' },
                { label: 'Pending Reviews', value: overview?.pendingTeacherReviewsCount ?? 0, tone: 'text-amber-700 dark:text-amber-400' },
                { label: 'Holiday Completion', value: (overview?.holidayWorkCount ?? 0) > 0 ? `${overview?.holidayWorkCompletionRate ?? 0}%` : '—', tone: 'text-slate-900 dark:text-slate-100' },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4"
                >
                  <p className="text-xs text-slate-500 dark:text-slate-400">{kpi.label}</p>
                  <p className={`mt-1.5 text-2xl font-semibold font-mono tabular-nums ${kpi.tone}`}>
                    {analyticsLoading ? '…' : kpi.value}
                  </p>
                </div>
              ))}
            </div>

            {/* Class Daily Workload Matrix */}
            {!canViewClassWorkload ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                School-wide class workload comparison is available to school and campus administrators.
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Daily Class Workload Breakdown
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Daily limit: {workloadData?.maxDaily ?? settings.maxDailyAssignmentsPerClass} assignments/day · Timezone: {workloadData?.timezone ?? 'Africa/Nairobi'}
                    </p>
                  </div>
                </div>
                {!workloadData || workloadData.classes.length === 0 ? (
                  <p className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    No active class workload recorded for the selected filters.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        <tr>
                          <th className="px-4 py-3 whitespace-nowrap">Class Section</th>
                          <th className="px-4 py-3 text-right whitespace-nowrap">Total</th>
                          <th className="px-4 py-3 text-right whitespace-nowrap">Peak / Day</th>
                          <th className="px-4 py-3 text-right whitespace-nowrap">Completion</th>
                          {currentDayKeys.map((day) => (
                            <th key={day} className="px-3 py-3 text-center whitespace-nowrap font-mono">
                              {formatEatDateOnly(day)}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {workloadData.classes.map((cls) => (
                          <tr key={cls.classSectionId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                            <td className="px-4 py-3 whitespace-nowrap">
                              <p className="font-medium text-slate-900 dark:text-slate-100">{cls.classSectionName}</p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {cls.campusName ?? 'Main Campus'}
                                {cls.overloadedDays.length > 0 && (
                                  <span className="ml-2 inline-flex items-center gap-1 text-red-600 dark:text-red-400">
                                    <AlertTriangle className="w-3 h-3" />
                                    {cls.overloadedDays.length} overloaded day(s)
                                  </span>
                                )}
                              </p>
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                              {cls.totalAssignments}
                            </td>
                            <td
                              className={`px-4 py-3 text-right font-mono tabular-nums font-medium ${
                                cls.peakDailyCount > workloadData.maxDaily
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-slate-800 dark:text-slate-200'
                              }`}
                            >
                              {cls.peakDailyCount}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-[#1B6E1B] dark:text-[#4ade80]">
                              {cls.completionRate}%
                            </td>
                            {currentDayKeys.map((day) => {
                              const count = cls.dailyBreakdown[day] ?? 0;
                              const over = count > workloadData.maxDaily;
                              const atCap = count === workloadData.maxDaily;
                              return (
                                <td key={day} className="px-3 py-3 text-center font-mono tabular-nums">
                                  {count === 0 ? (
                                    <span className="text-slate-300 dark:text-slate-700">—</span>
                                  ) : (
                                    <span
                                      className={
                                        over
                                          ? 'font-semibold text-red-600 dark:text-red-400'
                                          : atCap
                                            ? 'font-medium text-amber-700 dark:text-amber-400'
                                            : 'text-slate-700 dark:text-slate-300'
                                      }
                                    >
                                      {count}
                                    </span>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          /* Settings Section */
          <form
            onSubmit={handleSaveSettings}
            className="max-w-3xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6"
          >
            {!canUpdateSettings && (
              <div className="rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
                View-only mode. Only school administrators can modify coursework module settings.
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
              <div>
                <label htmlFor="set-max-daily" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Max daily assignments / class
                </label>
                <input
                  id="set-max-daily"
                  type="number"
                  min={1}
                  max={20}
                  disabled={!canUpdateSettings}
                  value={settingsDraft.maxDailyAssignmentsPerClass}
                  onChange={(e) =>
                    setSettingsDraft((d) => ({ ...d, maxDailyAssignmentsPerClass: Number(e.target.value) }))
                  }
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                />
              </div>
              <div>
                <label htmlFor="set-max-upload" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Max upload size (MB)
                </label>
                <input
                  id="set-max-upload"
                  type="number"
                  min={1}
                  max={50}
                  disabled={!canUpdateSettings}
                  value={settingsDraft.maxUploadSizeMb}
                  onChange={(e) =>
                    setSettingsDraft((d) => ({ ...d, maxUploadSizeMb: Number(e.target.value) }))
                  }
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                />
              </div>
              <div>
                <label htmlFor="set-reminder" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Reminder hours before due
                </label>
                <input
                  id="set-reminder"
                  type="number"
                  min={1}
                  max={168}
                  disabled={!canUpdateSettings}
                  value={settingsDraft.reminderHoursBeforeDue}
                  onChange={(e) =>
                    setSettingsDraft((d) => ({ ...d, reminderHoursBeforeDue: Number(e.target.value) }))
                  }
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                />
              </div>
            </div>

            <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Defaults & Parent Notifications
              </p>
              <label className="flex items-start gap-3 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canUpdateSettings}
                  checked={settingsDraft.defaultAllowLate}
                  onChange={(e) =>
                    setSettingsDraft((d) => ({ ...d, defaultAllowLate: e.target.checked }))
                  }
                  className="mt-0.5 rounded border-slate-300 text-[#228B22]"
                />
                <span>
                  <span className="font-medium text-slate-900 dark:text-slate-100 block">Allow late submissions by default</span>
                  New assignments start with late turn-ins permitted unless a teacher turns it off.
                </span>
              </label>
              <label className="flex items-start gap-3 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canUpdateSettings}
                  checked={settingsDraft.notifyParentsOnPublish}
                  onChange={(e) =>
                    setSettingsDraft((d) => ({ ...d, notifyParentsOnPublish: e.target.checked }))
                  }
                  className="mt-0.5 rounded border-slate-300 text-[#228B22]"
                />
                <span>
                  <span className="font-medium text-slate-900 dark:text-slate-100 block">Notify parents when published</span>
                  Send alerts to linked guardians whenever a new assignment is published.
                </span>
              </label>
              <label className="flex items-start gap-3 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canUpdateSettings}
                  checked={settingsDraft.notifyParentsOnOverdue}
                  onChange={(e) =>
                    setSettingsDraft((d) => ({ ...d, notifyParentsOnOverdue: e.target.checked }))
                  }
                  className="mt-0.5 rounded border-slate-300 text-[#228B22]"
                />
                <span>
                  <span className="font-medium text-slate-900 dark:text-slate-100 block">Send consolidated parent overdue digest</span>
                  Group overdue items into a single digest per guardian instead of individual alerts.
                </span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-4 border-t border-slate-100 dark:border-slate-800">
              <div>
                <label htmlFor="set-quiet-start" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Quiet hours start
                </label>
                <TimePicker
                  id="set-quiet-start"
                  size="lg"
                  clearable
                  disabled={!canUpdateSettings}
                  showTimezoneBadge="EAT"
                  placeholder="No quiet start"
                  value={settingsDraft.quietHoursStart ?? ''}
                  onChange={(val) =>
                    setSettingsDraft((d) => ({ ...d, quietHoursStart: val || null }))
                  }
                  presets={[
                    { label: '18:00', value: '18:00' },
                    { label: '19:00', value: '19:00' },
                    { label: '20:00', value: '20:00' },
                    { label: '21:00', value: '21:00' },
                    { label: '22:00', value: '22:00' },
                  ]}
                />
              </div>
              <div>
                <label htmlFor="set-quiet-end" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Quiet hours end
                </label>
                <TimePicker
                  id="set-quiet-end"
                  size="lg"
                  clearable
                  disabled={!canUpdateSettings}
                  showTimezoneBadge="EAT"
                  placeholder="No quiet end"
                  value={settingsDraft.quietHoursEnd ?? ''}
                  onChange={(val) =>
                    setSettingsDraft((d) => ({ ...d, quietHoursEnd: val || null }))
                  }
                  presets={[
                    { label: '05:30', value: '05:30' },
                    { label: '06:00', value: '06:00' },
                    { label: '06:30', value: '06:30' },
                    { label: '07:00', value: '07:00' },
                    { label: '07:30', value: '07:30' },
                  ]}
                />
              </div>
            </div>

            {canUpdateSettings && (
              <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {settings.updatedAt ? `Last updated ${formatEatDateTime(settings.updatedAt)}` : 'Using school defaults'}
                </p>
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingSettings ? 'Saving…' : 'Save Settings'}
                </button>
              </div>
            )}
          </form>
        )}
      </div>

      <AssignmentComposerModal
        open={composerOpen}
        editing={editingAssignment}
        campuses={campuses}
        terms={terms}
        classes={classes}
        subjects={subjects}
        defaultAllowLate={settings.defaultAllowLate}
        maxUploadSizeMb={settings.maxUploadSizeMb}
        onClose={() => {
          setComposerOpen(false);
          setEditingAssignment(null);
        }}
        onSaved={(saved, action) => {
          setComposerOpen(false);
          setEditingAssignment(null);
          notify(
            'success',
            action === 'published'
              ? `"${saved.title}" published to learners.`
              : action === 'updated'
                ? `"${saved.title}" updated.`
                : `"${saved.title}" saved as draft.`
          );
          void loadAssignments();
          void loadAnalytics();
        }}
      />

      <AssignmentDetailDrawer
        open={Boolean(detailAssignment)}
        assignment={detailAssignment}
        staff={staff}
        canReassign={canReassign}
        canEdit={canManageCoursework}
        maxUploadSizeMb={settings.maxUploadSizeMb}
        onClose={() => setDetailAssignment(null)}
        onOpenSubmissions={(a) => setReviewAssignment(a)}
        onEdit={(a) => {
          setEditingAssignment(a);
          setComposerOpen(true);
        }}
        onMutated={() => {
          void loadAssignments();
          void loadAnalytics();
        }}
      />

      <SubmissionsReviewDrawer
        open={Boolean(reviewAssignment)}
        assignment={reviewAssignment}
        onClose={() => setReviewAssignment(null)}
        onUpdated={() => {
          void loadAssignments();
          void loadAnalytics();
        }}
      />
    </AppShell>
  );
}
