import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Star,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type { CampusRecord } from '@shared/types.ts';
import { FormModal } from '../FormModal.tsx';
import { useToast } from '../ToastProvider.tsx';
import { apiFetch } from '../../lib/api.ts';
import { useRouter } from '../../lib/router.tsx';

export type AppraisalType = 'ANNUAL' | 'PROBATION' | 'MID_YEAR' | 'TSC_TPAD';
export type AppraisalStatus = 'DRAFT' | 'SHARED' | 'ACKNOWLEDGED';

export interface AppraisalCompetency {
  area: string;
  rating: number;
  comment?: string | null;
}

export interface StaffAppraisalRow {
  id: string;
  schoolId: string;
  campusId: string;
  staffId: string;
  staffNumber: string;
  staffName: string;
  designation: string;
  periodLabel: string;
  cycleYear: number;
  appraisalType: AppraisalType;
  overallRating: number;
  competencies: AppraisalCompetency[];
  strengths?: string | null;
  developmentGoals?: string | null;
  employeeComments?: string | null;
  reviewerName: string | null;
  status: AppraisalStatus;
  sharedAt: string | null;
  acknowledgedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type DisciplinaryCategory =
  | 'ATTENDANCE'
  | 'CONDUCT'
  | 'PERFORMANCE'
  | 'POLICY_BREACH'
  | 'SAFEGUARDING'
  | 'OTHER';

export type DisciplinarySeverity = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';

export type DisciplinaryOutcome =
  | 'VERBAL_WARNING'
  | 'WRITTEN_WARNING'
  | 'FINAL_WARNING'
  | 'SUSPENSION'
  | 'DISMISSAL'
  | 'NO_ACTION';

export type DisciplinaryStatus =
  | 'OPEN'
  | 'UNDER_REVIEW'
  | 'AWAITING_RESPONSE'
  | 'RESOLVED'
  | 'APPEALED'
  | 'CLOSED';

export interface StaffDisciplinaryRow {
  id: string;
  schoolId: string;
  campusId: string;
  staffId: string;
  staffNumber: string;
  staffName: string;
  designation: string;
  caseNumber: string;
  category: DisciplinaryCategory;
  severity: DisciplinarySeverity;
  incidentDate: string;
  summary: string;
  investigationNotes?: string | null;
  outcomeAction: DisciplinaryOutcome | null;
  resolutionNotes?: string | null;
  showCauseDeadline?: string | null;
  status: DisciplinaryStatus;
  resolvedAt: string | null;
  reportedByName: string | null;
  createdAt: string;
  updatedAt: string;
}

export type StaffDisciplinarySelfRow = Omit<StaffDisciplinaryRow, 'investigationNotes'>;

interface DirectoryStaffOption {
  id: string;
  staffNumber: string;
  fullName: string;
  designation: string;
  campusId: string;
}

const APPRAISAL_TYPE_LABELS: Record<AppraisalType, string> = {
  ANNUAL: 'Annual Review',
  PROBATION: 'Probation Review',
  MID_YEAR: 'Mid-Year Review',
  TSC_TPAD: 'TSC TPAD',
};

const APPRAISAL_STATUS_LABELS: Record<AppraisalStatus, string> = {
  DRAFT: 'Draft',
  SHARED: 'Shared',
  ACKNOWLEDGED: 'Acknowledged',
};

const DISCIPLINARY_CATEGORY_LABELS: Record<DisciplinaryCategory, string> = {
  ATTENDANCE: 'Attendance',
  CONDUCT: 'Conduct',
  PERFORMANCE: 'Performance',
  POLICY_BREACH: 'Policy breach',
  SAFEGUARDING: 'Safeguarding',
  OTHER: 'Other',
};

const DISCIPLINARY_SEVERITY_LABELS: Record<DisciplinarySeverity, string> = {
  LOW: 'Low',
  MODERATE: 'Moderate',
  HIGH: 'High',
  CRITICAL: 'Critical',
};

const DISCIPLINARY_OUTCOME_LABELS: Record<DisciplinaryOutcome, string> = {
  VERBAL_WARNING: 'Verbal warning',
  WRITTEN_WARNING: 'Written warning',
  FINAL_WARNING: 'Final warning',
  SUSPENSION: 'Suspension',
  DISMISSAL: 'Dismissal',
  NO_ACTION: 'No action',
};

const DISCIPLINARY_STATUS_LABELS: Record<DisciplinaryStatus, string> = {
  OPEN: 'Open',
  UNDER_REVIEW: 'Under review',
  AWAITING_RESPONSE: 'Awaiting response',
  RESOLVED: 'Resolved',
  APPEALED: 'Appealed',
  CLOSED: 'Closed',
};

const DEFAULT_COMPETENCIES: AppraisalCompetency[] = [
  { area: 'Instructional delivery & subject mastery', rating: 4, comment: '' },
  { area: 'Learner assessment & progress tracking', rating: 4, comment: '' },
  { area: 'Professionalism & teamwork', rating: 4, comment: '' },
];

function appraisalStatusTone(status: AppraisalStatus): string {
  if (status === 'ACKNOWLEDGED') return 'text-[#1B6E1B] dark:text-[#4ade80]';
  if (status === 'SHARED') return 'text-sky-700 dark:text-sky-400';
  return 'text-slate-500 dark:text-slate-400';
}

function severityTone(severity: DisciplinarySeverity): string {
  if (severity === 'CRITICAL') return 'text-rose-700 dark:text-rose-400 font-semibold';
  if (severity === 'HIGH') return 'text-orange-700 dark:text-orange-400 font-medium';
  if (severity === 'MODERATE') return 'text-amber-700 dark:text-amber-400 font-medium';
  return 'text-slate-600 dark:text-slate-400';
}

function caseStatusTone(status: DisciplinaryStatus): string {
  if (status === 'RESOLVED' || status === 'CLOSED') return 'text-[#1B6E1B] dark:text-[#4ade80]';
  if (status === 'APPEALED') return 'text-rose-700 dark:text-rose-400';
  if (status === 'AWAITING_RESPONSE' || status === 'UNDER_REVIEW') {
    return 'text-amber-700 dark:text-amber-400';
  }
  return 'text-slate-700 dark:text-slate-300';
}

const INPUT_CLASS =
  'h-10 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]/40 focus-visible:border-[#228B22]';

const TEXTAREA_CLASS =
  'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]/40 focus-visible:border-[#228B22]';

const LABEL_CLASS = 'block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5';

function averageRating(competencies: AppraisalCompetency[], fallback = 3): number {
  const valid = competencies.filter((c) => c.area.trim().length > 0 && Number.isFinite(c.rating));
  if (valid.length === 0) return fallback;
  const avg = valid.reduce((sum, c) => sum + Number(c.rating), 0) / valid.length;
  return Math.max(1, Math.min(5, Math.round(avg * 10) / 10));
}

function useStaffOptions(schoolId: string, enabled: boolean): DirectoryStaffOption[] {
  const [options, setOptions] = useState<DirectoryStaffOption[]>([]);
  useEffect(() => {
    if (!enabled || !schoolId) return;
    let active = true;
    apiFetch<{ staff?: DirectoryStaffOption[] } | DirectoryStaffOption[]>(
      `/schools/${encodeURIComponent(schoolId)}/staff?limit=250`
    )
      .then((res) => {
        if (!active) return;
        const rows = Array.isArray(res) ? res : (res.staff ?? []);
        setOptions(
          rows.map((r) => ({
            id: r.id,
            staffNumber: r.staffNumber,
            fullName: r.fullName,
            designation: r.designation,
            campusId: r.campusId,
          }))
        );
      })
      .catch(() => {
        if (active) setOptions([]);
      });
    return () => {
      active = false;
    };
  }, [schoolId, enabled]);
  return options;
}

/* -------------------------------------------------------------------------- */
/*                            Staff Appraisals Panel                          */
/* -------------------------------------------------------------------------- */

export function StaffAppraisalsPanel({
  schoolId,
  staffId,
  staffName,
  canManage,
  onChanged,
}: {
  schoolId: string;
  staffId?: string;
  staffName?: string;
  canManage: boolean;
  onChanged?: () => void;
}) {
  const { notify } = useToast();
  const currentYear = new Date().getFullYear();
  const [rows, setRows] = useState<StaffAppraisalRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [yearFilter, setYearFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | AppraisalStatus>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [composerOpen, setComposerOpen] = useState(false);
  const [editing, setEditing] = useState<StaffAppraisalRow | null>(null);
  const [viewing, setViewing] = useState<StaffAppraisalRow | null>(null);
  const [saving, setSaving] = useState(false);

  const staffOptions = useStaffOptions(schoolId, canManage && !staffId);

  const [form, setForm] = useState({
    staffId: staffId ?? '',
    periodLabel: `Term 1 ${currentYear}`,
    cycleYear: String(currentYear),
    appraisalType: 'ANNUAL' as AppraisalType,
    overallRating: '4.0',
    competencies: DEFAULT_COMPETENCIES.map((c) => ({ ...c })),
    strengths: '',
    developmentGoals: '',
  });

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (staffId) qs.set('staffId', staffId);
      if (yearFilter !== 'ALL') qs.set('cycleYear', yearFilter);
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);
      const query = qs.toString();
      const res = await apiFetch<{ appraisals: StaffAppraisalRow[] }>(
        `/schools/${encodeURIComponent(schoolId)}/hr/appraisals${query ? `?${query}` : ''}`
      );
      setRows(res.appraisals ?? []);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load appraisals.');
    } finally {
      setLoading(false);
    }
  }, [schoolId, staffId, yearFilter, statusFilter, notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const availableYears = useMemo(() => {
    const years = new Set<number>([currentYear, currentYear - 1, currentYear - 2]);
    for (const r of rows) years.add(r.cycleYear);
    return Array.from(years).sort((a, b) => b - a);
  }, [rows, currentYear]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.staffName.toLowerCase().includes(q) ||
        r.staffNumber.toLowerCase().includes(q) ||
        r.periodLabel.toLowerCase().includes(q) ||
        APPRAISAL_TYPE_LABELS[r.appraisalType].toLowerCase().includes(q)
    );
  }, [rows, search]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      staffId: staffId ?? staffOptions[0]?.id ?? '',
      periodLabel: `Annual Review ${currentYear}`,
      cycleYear: String(currentYear),
      appraisalType: 'ANNUAL',
      overallRating: '4.0',
      competencies: DEFAULT_COMPETENCIES.map((c) => ({ ...c })),
      strengths: '',
      developmentGoals: '',
    });
    setComposerOpen(true);
  };

  const openEdit = (row: StaffAppraisalRow) => {
    setEditing(row);
    setForm({
      staffId: row.staffId,
      periodLabel: row.periodLabel,
      cycleYear: String(row.cycleYear),
      appraisalType: row.appraisalType,
      overallRating: String(row.overallRating.toFixed(1)),
      competencies:
        row.competencies.length > 0
          ? row.competencies.map((c) => ({ area: c.area, rating: c.rating, comment: c.comment ?? '' }))
          : DEFAULT_COMPETENCIES.map((c) => ({ ...c })),
      strengths: row.strengths ?? '',
      developmentGoals: row.developmentGoals ?? '',
    });
    setComposerOpen(true);
  };

  const previewOverall = useMemo(
    () => averageRating(form.competencies, Number(form.overallRating) || 3),
    [form.competencies, form.overallRating]
  );

  const handleSave = async (shareImmediately: boolean) => {
    const targetStaffId = staffId ?? form.staffId;
    if (!targetStaffId) {
      notify('error', 'Select an employee for this appraisal.');
      return;
    }
    const cleanCompetencies = form.competencies
      .filter((c) => c.area.trim().length >= 2)
      .map((c) => ({
        area: c.area.trim(),
        rating: Math.max(1, Math.min(5, Number(c.rating) || 3)),
        comment: c.comment?.trim() || null,
      }));
    const computedScore =
      cleanCompetencies.length > 0
        ? averageRating(cleanCompetencies, Number(form.overallRating) || 3)
        : Math.max(1, Math.min(5, Number(form.overallRating) || 3));

    setSaving(true);
    try {
      if (editing) {
        await apiFetch(
          `/schools/${encodeURIComponent(schoolId)}/hr/appraisals/${encodeURIComponent(editing.id)}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              periodLabel: form.periodLabel.trim(),
              cycleYear: Number(form.cycleYear) || currentYear,
              appraisalType: form.appraisalType,
              overallRating: computedScore,
              competencies: cleanCompetencies,
              strengths: form.strengths.trim() || null,
              developmentGoals: form.developmentGoals.trim() || null,
              ...(shareImmediately && editing.status === 'DRAFT' ? { status: 'SHARED' } : {}),
            }),
          }
        );
        notify('success', shareImmediately ? 'Appraisal updated and shared.' : 'Appraisal updated.');
      } else {
        await apiFetch(`/schools/${encodeURIComponent(schoolId)}/hr/appraisals`, {
          method: 'POST',
          body: JSON.stringify({
            staffId: targetStaffId,
            periodLabel: form.periodLabel.trim(),
            cycleYear: Number(form.cycleYear) || currentYear,
            appraisalType: form.appraisalType,
            overallRating: computedScore,
            competencies: cleanCompetencies,
            strengths: form.strengths.trim() || null,
            developmentGoals: form.developmentGoals.trim() || null,
            shareImmediately,
          }),
        });
        notify(
          'success',
          shareImmediately ? 'Appraisal created and shared with the employee.' : 'Appraisal saved as draft.'
        );
      }
      setComposerOpen(false);
      await load();
      onChanged?.();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save appraisal.');
    } finally {
      setSaving(false);
    }
  };

  const handleShare = async (row: StaffAppraisalRow) => {
    setBusyId(row.id);
    try {
      await apiFetch(
        `/schools/${encodeURIComponent(schoolId)}/hr/appraisals/${encodeURIComponent(row.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: 'SHARED' }),
        }
      );
      notify('success', `Appraisal shared with ${row.staffName}.`);
      await load();
      onChanged?.();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to share appraisal.');
    } finally {
      setBusyId(null);
    }
  };

  const summary = useMemo(() => {
    const avg =
      rows.length > 0
        ? (rows.reduce((sum, r) => sum + r.overallRating, 0) / rows.length).toFixed(1)
        : '—';
    const awaiting = rows.filter((r) => r.status === 'SHARED').length;
    const acknowledged = rows.filter((r) => r.status === 'ACKNOWLEDGED').length;
    return { avg, awaiting, acknowledged };
  }, [rows]);

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-[#1B6E1B] dark:text-[#4ade80] shrink-0" />
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              {staffId ? `Performance Appraisals` : 'Staff Performance Appraisals'}
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {rows.length} {rows.length === 1 ? 'review' : 'reviews'}
            {' · '}Average score{' '}
            <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-200">
              {summary.avg === '—' ? '—' : `${summary.avg} / 5.0`}
            </span>
            {' · '}
            <span className="font-mono tabular-nums">{summary.awaiting}</span> awaiting acknowledgment
            {' · '}
            <span className="font-mono tabular-nums">{summary.acknowledged}</span> acknowledged
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]/40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {canManage && (
            <button
              type="button"
              onClick={openCreate}
              className="h-10 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]/40"
            >
              <Plus className="h-4 w-4" />
              New appraisal
            </button>
          )}
        </div>
      </div>

      {/* Filters toolbar */}
      <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center gap-2.5 bg-slate-50/60 dark:bg-slate-900/40">
        {!staffId && (
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search employee, number, or period..."
              aria-label="Search appraisals"
              className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]/40"
            />
          </div>
        )}
        <select
          aria-label="Filter by cycle year"
          value={yearFilter}
          onChange={(e) => setYearFilter(e.target.value)}
          className="h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]/40"
        >
          <option value="ALL">All cycle years</option>
          {availableYears.map((yr) => (
            <option key={yr} value={String(yr)}>
              {yr}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | AppraisalStatus)}
          className="h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]/40"
        >
          <option value="ALL">All statuses</option>
          <option value="DRAFT">Draft</option>
          <option value="SHARED">Shared</option>
          <option value="ACKNOWLEDGED">Acknowledged</option>
        </select>
      </div>

      {loading && rows.length === 0 ? (
        <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          Loading performance appraisals...
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-10 text-center">
          <Award className="h-8 w-8 text-slate-300 dark:text-slate-600 mx-auto" />
          <p className="mt-3 text-sm font-medium text-slate-800 dark:text-slate-200">
            No appraisals recorded yet
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
            {staffId
              ? `Record TPAD, annual, mid-year, or probation evaluations for ${staffName ?? 'this employee'}.`
              : 'Create structured performance reviews with competencies and share them directly to the staff portal.'}
          </p>
          {canManage && (
            <button
              type="button"
              onClick={openCreate}
              className="mt-4 h-10 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="h-4 w-4" />
              Create first appraisal
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {!staffId && <th className="py-3 pl-5 pr-3">Employee</th>}
                <th className={`py-3 ${staffId ? 'pl-5' : 'px-3'} pr-3`}>Review period</th>
                <th className="py-3 px-3">Overall rating</th>
                <th className="py-3 px-3">Reviewer</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 pl-3 pr-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {filtered.map((row) => (
                <tr
                  key={row.id}
                  className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  {!staffId && (
                    <td className="py-3.5 pl-5 pr-3 align-top">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {row.staffName}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono tabular-nums">{row.staffNumber}</span>
                        {' · '}
                        {row.designation}
                      </div>
                    </td>
                  )}
                  <td className={`py-3.5 ${staffId ? 'pl-5' : 'px-3'} pr-3 align-top`}>
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {row.periodLabel}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {APPRAISAL_TYPE_LABELS[row.appraisalType]}
                      {' · '}
                      <span className="font-mono tabular-nums">{row.cycleYear}</span>
                    </div>
                  </td>
                  <td className="py-3.5 px-3 align-top">
                    <div className="inline-flex items-center gap-1.5 font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      <Star className="h-3.5 w-3.5 text-amber-500 fill-amber-400" />
                      {row.overallRating.toFixed(1)}
                      <span className="text-xs font-normal text-slate-400">/ 5.0</span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {row.competencies.length}{' '}
                      {row.competencies.length === 1 ? 'competency' : 'competencies'}
                    </div>
                  </td>
                  <td className="py-3.5 px-3 align-top text-xs text-slate-600 dark:text-slate-300">
                    {row.reviewerName ?? 'HR team'}
                    <div className="text-slate-400 font-mono tabular-nums mt-0.5">
                      {row.updatedAt.slice(0, 10)}
                    </div>
                  </td>
                  <td className="py-3.5 px-3 align-top">
                    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${appraisalStatusTone(row.status)}`}>
                      {row.status === 'ACKNOWLEDGED' ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      ) : row.status === 'SHARED' ? (
                        <Send className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <ClipboardCheck className="h-3.5 w-3.5 shrink-0" />
                      )}
                      {APPRAISAL_STATUS_LABELS[row.status]}
                    </span>
                    {row.acknowledgedAt && (
                      <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                        {row.acknowledgedAt.slice(0, 10)}
                      </div>
                    )}
                  </td>
                  <td className="py-3.5 pl-3 pr-5 align-top text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setViewing(row)}
                        className="h-8 px-2.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 transition-colors"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        View
                      </button>
                      {canManage && row.status !== 'ACKNOWLEDGED' && (
                        <button
                          type="button"
                          onClick={() => openEdit(row)}
                          className="h-8 px-2.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 transition-colors"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>
                      )}
                      {canManage && row.status === 'DRAFT' && (
                        <button
                          type="button"
                          disabled={busyId === row.id}
                          onClick={() => void handleShare(row)}
                          className="h-8 px-2.5 rounded-lg text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80] hover:bg-emerald-50 dark:hover:bg-emerald-950/40 inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                        >
                          <Send className="h-3.5 w-3.5" />
                          Share
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Composer modal */}
      <FormModal
        open={composerOpen}
        onClose={() => !saving && setComposerOpen(false)}
        title={editing ? `Edit appraisal · ${editing.staffName}` : 'New performance appraisal'}
        subtitle="Score competencies from 1.0 to 5.0. Shared appraisals appear immediately in the employee portal."
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-5">
          {!staffId && !editing && (
            <div>
              <label htmlFor="apr-staff" className={LABEL_CLASS}>
                Employee
              </label>
              <select
                id="apr-staff"
                value={form.staffId}
                onChange={(e) => setForm((f) => ({ ...f, staffId: e.target.value }))}
                className={INPUT_CLASS}
              >
                <option value="">Select staff member...</option>
                {staffOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({s.staffNumber}) · {s.designation}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="apr-period" className={LABEL_CLASS}>
                Review period
              </label>
              <input
                id="apr-period"
                type="text"
                value={form.periodLabel}
                onChange={(e) => setForm((f) => ({ ...f, periodLabel: e.target.value }))}
                placeholder="e.g. Term 1 2027 or Annual Review 2026"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="apr-year" className={LABEL_CLASS}>
                Cycle year
              </label>
              <input
                id="apr-year"
                type="number"
                min={2000}
                max={2100}
                value={form.cycleYear}
                onChange={(e) => setForm((f) => ({ ...f, cycleYear: e.target.value }))}
                className={`${INPUT_CLASS} font-mono tabular-nums`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="apr-type" className={LABEL_CLASS}>
                Evaluation type
              </label>
              <select
                id="apr-type"
                value={form.appraisalType}
                onChange={(e) =>
                  setForm((f) => ({ ...f, appraisalType: e.target.value as AppraisalType }))
                }
                className={INPUT_CLASS}
              >
                <option value="ANNUAL">Annual Review</option>
                <option value="TSC_TPAD">TSC TPAD</option>
                <option value="MID_YEAR">Mid-Year Review</option>
                <option value="PROBATION">Probation Review</option>
              </select>
            </div>
            <div className="flex flex-col justify-end">
              <div className="h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3 flex items-center justify-between">
                <span className="text-xs text-slate-600 dark:text-slate-300">
                  Computed overall rating
                </span>
                <span className="font-mono tabular-nums text-sm font-semibold text-[#1B6E1B] dark:text-[#4ade80]">
                  {previewOverall.toFixed(1)} / 5.0
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Competency ratings
              </h4>
              <button
                type="button"
                onClick={() =>
                  setForm((f) => ({
                    ...f,
                    competencies: [...f.competencies, { area: '', rating: 3, comment: '' }],
                  }))
                }
                className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline inline-flex items-center gap-1"
              >
                <Plus className="h-3.5 w-3.5" />
                Add competency
              </button>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {form.competencies.map((comp, idx) => (
                <div key={idx} className="py-3 space-y-2 first:pt-0">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={comp.area}
                      onChange={(e) =>
                        setForm((f) => {
                          const next = [...f.competencies];
                          next[idx] = { ...next[idx], area: e.target.value };
                          return { ...f, competencies: next };
                        })
                      }
                      placeholder="Competency area"
                      className={`${INPUT_CLASS} flex-1`}
                    />
                    <select
                      aria-label={`Rating for ${comp.area || `competency ${idx + 1}`}`}
                      value={String(comp.rating)}
                      onChange={(e) =>
                        setForm((f) => {
                          const next = [...f.competencies];
                          next[idx] = { ...next[idx], rating: Number(e.target.value) };
                          return { ...f, competencies: next };
                        })
                      }
                      className="h-10 w-24 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]/40"
                    >
                      {[5, 4, 3, 2, 1].map((n) => (
                        <option key={n} value={n}>
                          {n}.0 / 5
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      aria-label="Remove competency"
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          competencies: f.competencies.filter((_, i) => i !== idx),
                        }))
                      }
                      className="h-10 w-10 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center justify-center shrink-0"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={comp.comment ?? ''}
                    onChange={(e) =>
                      setForm((f) => {
                        const next = [...f.competencies];
                        next[idx] = { ...next[idx], comment: e.target.value };
                        return { ...f, competencies: next };
                      })
                    }
                    placeholder="Optional reviewer evidence or note"
                    className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 px-3 text-xs text-slate-700 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]/40"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="apr-strengths" className={LABEL_CLASS}>
                Key strengths
              </label>
              <textarea
                id="apr-strengths"
                rows={3}
                value={form.strengths}
                onChange={(e) => setForm((f) => ({ ...f, strengths: e.target.value }))}
                placeholder="Notable achievements this period..."
                className={TEXTAREA_CLASS}
              />
            </div>
            <div>
              <label htmlFor="apr-goals" className={LABEL_CLASS}>
                Development goals
              </label>
              <textarea
                id="apr-goals"
                rows={3}
                value={form.developmentGoals}
                onChange={(e) => setForm((f) => ({ ...f, developmentGoals: e.target.value }))}
                placeholder="Action items for the next review cycle..."
                className={TEXTAREA_CLASS}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              disabled={saving}
              onClick={() => setComposerOpen(false)}
              className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave(false)}
              className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              {editing ? 'Save changes' : 'Save as draft'}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave(true)}
              className="h-10 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {editing?.status === 'SHARED' ? 'Save & keep shared' : 'Share with employee'}
            </button>
          </div>
        </div>
      </FormModal>

      {/* Detail modal */}
      <FormModal
        open={Boolean(viewing)}
        onClose={() => setViewing(null)}
        title={viewing ? `${viewing.periodLabel} · ${viewing.staffName}` : 'Appraisal'}
        subtitle={
          viewing
            ? `${APPRAISAL_TYPE_LABELS[viewing.appraisalType]} · ${viewing.cycleYear} · ${APPRAISAL_STATUS_LABELS[viewing.status]}`
            : undefined
        }
        maxWidthClass="max-w-xl"
      >
        {viewing && (
          <div className="space-y-5 text-sm">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Overall rating</div>
                <div className="mt-1 inline-flex items-center gap-1.5 font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
                  <Star className="h-5 w-5 text-amber-500 fill-amber-400" />
                  {viewing.overallRating.toFixed(1)}
                  <span className="text-sm font-normal text-slate-400">/ 5.0</span>
                </div>
              </div>
              <div className="text-right text-xs text-slate-500 dark:text-slate-400">
                <div>Reviewer: {viewing.reviewerName ?? 'HR team'}</div>
                {viewing.sharedAt && (
                  <div className="mt-0.5 font-mono tabular-nums">
                    Shared {viewing.sharedAt.slice(0, 10)}
                  </div>
                )}
                {viewing.acknowledgedAt && (
                  <div className="mt-0.5 text-[#1B6E1B] dark:text-[#4ade80] font-mono tabular-nums">
                    Acknowledged {viewing.acknowledgedAt.slice(0, 10)}
                  </div>
                )}
              </div>
            </div>

            {viewing.competencies.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Competency breakdown
                </h4>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {viewing.competencies.map((c, idx) => (
                    <div key={idx} className="py-2.5 flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {c.area}
                        </div>
                        {c.comment && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {c.comment}
                          </p>
                        )}
                      </div>
                      <span className="font-mono tabular-nums text-xs font-semibold text-slate-800 dark:text-slate-200 shrink-0">
                        {c.rating.toFixed(1)} / 5
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {viewing.strengths && (
              <div>
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Key strengths
                </h4>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 whitespace-pre-line">
                  {viewing.strengths}
                </p>
              </div>
            )}

            {viewing.developmentGoals && (
              <div>
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Development goals
                </h4>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 whitespace-pre-line">
                  {viewing.developmentGoals}
                </p>
              </div>
            )}

            {viewing.employeeComments && (
              <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
                <h4 className="text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80]">
                  Employee acknowledgment note
                </h4>
                <p className="mt-1 text-sm text-slate-700 dark:text-slate-200 whitespace-pre-line">
                  {viewing.employeeComments}
                </p>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setViewing(null)}
                className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </FormModal>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*                          Staff Disciplinary Panel                          */
/* -------------------------------------------------------------------------- */

export function StaffDisciplinaryPanel({
  schoolId,
  staffId,
  staffName,
  canManage,
  onChanged,
}: {
  schoolId: string;
  staffId?: string;
  staffName?: string;
  canManage: boolean;
  onChanged?: () => void;
}) {
  const { notify } = useToast();
  const [cases, setCases] = useState<StaffDisciplinaryRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | DisciplinaryStatus>('ALL');
  const [severityFilter, setSeverityFilter] = useState<'ALL' | DisciplinarySeverity>('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StaffDisciplinaryRow | null>(null);
  const [saving, setSaving] = useState(false);

  const staffOptions = useStaffOptions(schoolId, canManage && !staffId);

  const [form, setForm] = useState({
    staffId: staffId ?? '',
    category: 'CONDUCT' as DisciplinaryCategory,
    severity: 'MODERATE' as DisciplinarySeverity,
    incidentDate: new Date().toISOString().slice(0, 10),
    summary: '',
    investigationNotes: '',
    showCauseDeadline: '',
    outcomeAction: '' as '' | DisciplinaryOutcome,
    resolutionNotes: '',
    status: 'OPEN' as DisciplinaryStatus,
  });

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (staffId) qs.set('staffId', staffId);
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);
      if (severityFilter !== 'ALL') qs.set('severity', severityFilter);
      const query = qs.toString();
      const res = await apiFetch<{ cases: StaffDisciplinaryRow[] }>(
        `/schools/${encodeURIComponent(schoolId)}/hr/disciplinary-cases${query ? `?${query}` : ''}`
      );
      setCases(res.cases ?? []);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load disciplinary cases.');
    } finally {
      setLoading(false);
    }
  }, [schoolId, staffId, statusFilter, severityFilter, notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return cases;
    return cases.filter(
      (c) =>
        c.caseNumber.toLowerCase().includes(q) ||
        c.staffName.toLowerCase().includes(q) ||
        c.summary.toLowerCase().includes(q) ||
        DISCIPLINARY_CATEGORY_LABELS[c.category].toLowerCase().includes(q)
    );
  }, [cases, search]);

  const openCount = useMemo(
    () => cases.filter((c) => c.status !== 'RESOLVED' && c.status !== 'CLOSED').length,
    [cases]
  );

  const openCreate = () => {
    setEditing(null);
    setForm({
      staffId: staffId ?? staffOptions[0]?.id ?? '',
      category: 'CONDUCT',
      severity: 'MODERATE',
      incidentDate: new Date().toISOString().slice(0, 10),
      summary: '',
      investigationNotes: '',
      showCauseDeadline: '',
      outcomeAction: '',
      resolutionNotes: '',
      status: 'OPEN',
    });
    setModalOpen(true);
  };

  const openEdit = (row: StaffDisciplinaryRow) => {
    setEditing(row);
    setForm({
      staffId: row.staffId,
      category: row.category,
      severity: row.severity,
      incidentDate: row.incidentDate,
      summary: row.summary,
      investigationNotes: row.investigationNotes ?? '',
      showCauseDeadline: row.showCauseDeadline ?? '',
      outcomeAction: row.outcomeAction ?? '',
      resolutionNotes: row.resolutionNotes ?? '',
      status: row.status,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetStaffId = staffId ?? form.staffId;
    if (!editing && !targetStaffId) {
      notify('error', 'Select an employee.');
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await apiFetch(
          `/schools/${encodeURIComponent(schoolId)}/hr/disciplinary-cases/${encodeURIComponent(editing.id)}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              severity: form.severity,
              summary: form.summary.trim(),
              investigationNotes: form.investigationNotes.trim() || null,
              showCauseDeadline: form.showCauseDeadline || null,
              outcomeAction: form.outcomeAction || null,
              resolutionNotes: form.resolutionNotes.trim() || null,
              status: form.status,
            }),
          }
        );
        notify('success', `Case ${editing.caseNumber} updated.`);
      } else {
        await apiFetch(`/schools/${encodeURIComponent(schoolId)}/hr/disciplinary-cases`, {
          method: 'POST',
          body: JSON.stringify({
            staffId: targetStaffId,
            category: form.category,
            severity: form.severity,
            incidentDate: form.incidentDate,
            summary: form.summary.trim(),
            investigationNotes: form.investigationNotes.trim() || null,
            showCauseDeadline: form.showCauseDeadline || null,
            outcomeAction: form.outcomeAction || null,
            resolutionNotes: form.resolutionNotes.trim() || null,
          }),
        });
        notify('success', 'Disciplinary case logged.');
      }
      setModalOpen(false);
      await load();
      onChanged?.();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save disciplinary case.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              {staffId ? 'Disciplinary Record' : 'Disciplinary Case Register'}
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono tabular-nums">{cases.length}</span> total{' '}
            {cases.length === 1 ? 'case' : 'cases'}
            {' · '}
            <span className="font-mono tabular-nums">{openCount}</span> active
            {' · '}Internal investigation notes are restricted to HR and administrators.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {canManage && (
            <button
              type="button"
              onClick={openCreate}
              className="h-10 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Plus className="h-4 w-4" />
              Log case
            </button>
          )}
        </div>
      </div>

      <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center gap-2.5 bg-slate-50/60 dark:bg-slate-900/40">
        {!staffId && (
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search case number, employee, or summary..."
              aria-label="Search disciplinary cases"
              className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]/40"
            />
          </div>
        )}
        <select
          aria-label="Filter by case status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | DisciplinaryStatus)}
          className="h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          <option value="ALL">All statuses</option>
          {(Object.keys(DISCIPLINARY_STATUS_LABELS) as DisciplinaryStatus[]).map((s) => (
            <option key={s} value={s}>
              {DISCIPLINARY_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by severity"
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value as 'ALL' | DisciplinarySeverity)}
          className="h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          <option value="ALL">All severities</option>
          {(Object.keys(DISCIPLINARY_SEVERITY_LABELS) as DisciplinarySeverity[]).map((s) => (
            <option key={s} value={s}>
              {DISCIPLINARY_SEVERITY_LABELS[s]}
            </option>
          ))}
        </select>
      </div>

      {loading && cases.length === 0 ? (
        <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          Loading disciplinary cases...
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-10 text-center">
          <ShieldAlert className="h-8 w-8 text-slate-300 dark:text-slate-600 mx-auto" />
          <p className="mt-3 text-sm font-medium text-slate-800 dark:text-slate-200">
            No disciplinary cases on record
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
            {staffId
              ? `${staffName ?? 'This employee'} has a clean disciplinary record.`
              : 'Track formal grievances, show-cause deadlines, confidential investigation notes, and resolution outcomes.'}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 pl-5 pr-3">Case</th>
                {!staffId && <th className="py-3 px-3">Employee</th>}
                <th className="py-3 px-3">Category &amp; date</th>
                <th className="py-3 px-3">Severity</th>
                <th className="py-3 px-3">Status &amp; outcome</th>
                <th className="py-3 pl-3 pr-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {filtered.map((row) => (
                <tr
                  key={row.id}
                  className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <td className="py-3.5 pl-5 pr-3 align-top">
                    <div className="font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {row.caseNumber}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2 max-w-xs">
                      {row.summary}
                    </p>
                  </td>
                  {!staffId && (
                    <td className="py-3.5 px-3 align-top">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {row.staffName}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {row.staffNumber}
                      </div>
                    </td>
                  )}
                  <td className="py-3.5 px-3 align-top text-xs">
                    <div className="font-medium text-slate-800 dark:text-slate-200">
                      {DISCIPLINARY_CATEGORY_LABELS[row.category]}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                      {row.incidentDate}
                    </div>
                    {row.showCauseDeadline && row.status !== 'RESOLVED' && row.status !== 'CLOSED' && (
                      <div className="text-amber-700 dark:text-amber-400 mt-0.5 font-mono tabular-nums">
                        Due {row.showCauseDeadline}
                      </div>
                    )}
                  </td>
                  <td className="py-3.5 px-3 align-top text-xs">
                    <span className={`inline-flex items-center gap-1 ${severityTone(row.severity)}`}>
                      {(row.severity === 'HIGH' || row.severity === 'CRITICAL') && (
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      )}
                      {DISCIPLINARY_SEVERITY_LABELS[row.severity]}
                    </span>
                  </td>
                  <td className="py-3.5 px-3 align-top text-xs">
                    <div className={`font-medium ${caseStatusTone(row.status)}`}>
                      {DISCIPLINARY_STATUS_LABELS[row.status]}
                    </div>
                    {row.outcomeAction && (
                      <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                        {DISCIPLINARY_OUTCOME_LABELS[row.outcomeAction]}
                      </div>
                    )}
                  </td>
                  <td className="py-3.5 pl-3 pr-5 align-top text-right">
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => openEdit(row)}
                        className="h-8 px-2.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Manage
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <FormModal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editing ? `Manage case ${editing.caseNumber}` : 'Log disciplinary case'}
        subtitle={
          editing
            ? `${editing.staffName} · ${DISCIPLINARY_CATEGORY_LABELS[editing.category]} · ${editing.incidentDate}`
            : 'All actions are audit-logged. Confidential investigation notes stay hidden from employees.'
        }
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {!staffId && !editing && (
            <div>
              <label htmlFor="dsc-staff" className={LABEL_CLASS}>
                Employee
              </label>
              <select
                id="dsc-staff"
                required
                value={form.staffId}
                onChange={(e) => setForm((f) => ({ ...f, staffId: e.target.value }))}
                className={INPUT_CLASS}
              >
                <option value="">Select staff member...</option>
                {staffOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({s.staffNumber}) · {s.designation}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {!editing && (
              <div>
                <label htmlFor="dsc-category" className={LABEL_CLASS}>
                  Category
                </label>
                <select
                  id="dsc-category"
                  value={form.category}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, category: e.target.value as DisciplinaryCategory }))
                  }
                  className={INPUT_CLASS}
                >
                  {(Object.keys(DISCIPLINARY_CATEGORY_LABELS) as DisciplinaryCategory[]).map((c) => (
                    <option key={c} value={c}>
                      {DISCIPLINARY_CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label htmlFor="dsc-severity" className={LABEL_CLASS}>
                Severity
              </label>
              <select
                id="dsc-severity"
                value={form.severity}
                onChange={(e) =>
                  setForm((f) => ({ ...f, severity: e.target.value as DisciplinarySeverity }))
                }
                className={INPUT_CLASS}
              >
                {(Object.keys(DISCIPLINARY_SEVERITY_LABELS) as DisciplinarySeverity[]).map((s) => (
                  <option key={s} value={s}>
                    {DISCIPLINARY_SEVERITY_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
            {editing ? (
              <div>
                <label htmlFor="dsc-status" className={LABEL_CLASS}>
                  Status
                </label>
                <select
                  id="dsc-status"
                  value={form.status}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, status: e.target.value as DisciplinaryStatus }))
                  }
                  className={INPUT_CLASS}
                >
                  {(Object.keys(DISCIPLINARY_STATUS_LABELS) as DisciplinaryStatus[]).map((s) => (
                    <option key={s} value={s}>
                      {DISCIPLINARY_STATUS_LABELS[s]}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label htmlFor="dsc-date" className={LABEL_CLASS}>
                  Incident date
                </label>
                <input
                  id="dsc-date"
                  type="date"
                  required
                  value={form.incidentDate}
                  onChange={(e) => setForm((f) => ({ ...f, incidentDate: e.target.value }))}
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
            )}
          </div>

          <div>
            <label htmlFor="dsc-summary" className={LABEL_CLASS}>
              Official notice summary
            </label>
            <textarea
              id="dsc-summary"
              rows={2}
              required
              minLength={5}
              value={form.summary}
              onChange={(e) => setForm((f) => ({ ...f, summary: e.target.value }))}
              placeholder="Factual description visible on the official employee notice..."
              className={TEXTAREA_CLASS}
            />
          </div>

          <div>
            <label
              htmlFor="dsc-notes"
              className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              <Lock className="h-3.5 w-3.5 text-slate-400" />
              Confidential investigation notes (HR &amp; admin only)
            </label>
            <textarea
              id="dsc-notes"
              rows={3}
              value={form.investigationNotes}
              onChange={(e) => setForm((f) => ({ ...f, investigationNotes: e.target.value }))}
              placeholder="Witness statements, internal deliberations, evidence references..."
              className={TEXTAREA_CLASS}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="dsc-deadline" className={LABEL_CLASS}>
                Show-cause response deadline
              </label>
              <input
                id="dsc-deadline"
                type="date"
                value={form.showCauseDeadline}
                onChange={(e) => setForm((f) => ({ ...f, showCauseDeadline: e.target.value }))}
                className={`${INPUT_CLASS} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="dsc-outcome" className={LABEL_CLASS}>
                Outcome action
              </label>
              <select
                id="dsc-outcome"
                value={form.outcomeAction}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    outcomeAction: e.target.value as '' | DisciplinaryOutcome,
                  }))
                }
                className={INPUT_CLASS}
              >
                <option value="">Pending decision</option>
                {(Object.keys(DISCIPLINARY_OUTCOME_LABELS) as DisciplinaryOutcome[]).map((o) => (
                  <option key={o} value={o}>
                    {DISCIPLINARY_OUTCOME_LABELS[o]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="dsc-resolution" className={LABEL_CLASS}>
              Resolution notes
            </label>
            <textarea
              id="dsc-resolution"
              rows={2}
              value={form.resolutionNotes}
              onChange={(e) => setForm((f) => ({ ...f, resolutionNotes: e.target.value }))}
              placeholder="Corrective action plan or final determination..."
              className={TEXTAREA_CLASS}
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              disabled={saving}
              onClick={() => setModalOpen(false)}
              className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-50"
            >
              {saving ? 'Saving...' : editing ? 'Save updates' : 'Log case'}
            </button>
          </div>
        </form>
      </FormModal>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*                         Quick Onboard Staff Modal                          */
/* -------------------------------------------------------------------------- */

export function QuickOnboardStaffModal({
  open,
  onClose,
  schoolId,
  campuses,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  schoolId: string;
  campuses: CampusRecord[];
  onSuccess: (staffId?: string) => void;
}) {
  const { notify } = useToast();
  const { navigate } = useRouter();
  const [step, setStep] = useState<1 | 2>(1);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [needsOtpPage, setNeedsOtpPage] = useState(false);

  const today = new Date().toISOString().slice(0, 10);

  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    gender: '' as '' | 'FEMALE' | 'MALE' | 'OTHER',
    designation: '',
    department: '',
    staffCategory: 'TEACHING' as 'TEACHING' | 'NON_TEACHING' | 'ADMINISTRATION' | 'SUPPORT',
    staffEmployerType: 'BOM' as 'BOM' | 'TSC_SECONDED',
    tscNumber: '',
    kraPin: '',
    campusId: campuses[0]?.id ?? '',
    hireDate: today,
    employmentType: 'PERMANENT' as 'PERMANENT' | 'CONTRACT' | 'PART_TIME' | 'INTERN',
    contractType: 'PERMANENT_PENSIONABLE' as
      | 'PERMANENT_PENSIONABLE'
      | 'FIXED_TERM'
      | 'PROBATION'
      | 'CASUAL'
      | 'INTERNSHIP',
    workingDaysBasis: 'MON_FRI' as 'MON_FRI' | 'MON_SAT',
    leaveScheme: 'ACCRUAL_21_DAYS' as 'ACCRUAL_21_DAYS' | 'SCHOOL_TERM_RECESS',
    probationEndDate: '',
    contractEndDate: '',
    noticePeriodDays: '30',
    basicSalaryKes: '',
    contractNotes: '',
  });

  useEffect(() => {
    if (open) {
      setStep(1);
      setErrorMsg(null);
      setNeedsOtpPage(false);
      setForm((f) => ({ ...f, campusId: f.campusId || campuses[0]?.id || '' }));
    }
  }, [open, campuses]);

  const validateStep1 = (): boolean => {
    if (form.fullName.trim().length < 2) {
      setErrorMsg('Enter the employee full name.');
      return false;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setErrorMsg('Enter a valid work email address.');
      return false;
    }
    if (form.designation.trim().length < 2) {
      setErrorMsg('Enter the job title or designation.');
      return false;
    }
    setErrorMsg(null);
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step === 1) {
      if (validateStep1()) setStep(2);
      return;
    }
    if (form.contractType === 'FIXED_TERM' && !form.contractEndDate) {
      setErrorMsg('Fixed-term contracts require an end date.');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    setNeedsOtpPage(false);
    try {
      const res = await apiFetch<{ staff?: { id: string } }>(
        `/schools/${encodeURIComponent(schoolId)}/staff/onboard`,
        {
          method: 'POST',
          body: JSON.stringify({
            campusId: form.campusId || undefined,
            fullName: form.fullName.trim(),
            email: form.email.trim().toLowerCase(),
            phone: form.phone.trim() || null,
            gender: form.gender || null,
            designation: form.designation.trim(),
            department: form.department.trim() || null,
            staffCategory: form.staffCategory,
            staffEmployerType: form.staffEmployerType,
            tscNumber: form.tscNumber.trim() || null,
            kraPin: form.kraPin.trim() || null,
            hireDate: form.hireDate || null,
            probationEndDate: form.probationEndDate || null,
            contractEndDate: form.contractEndDate || null,
            employmentType: form.employmentType,
            contractType: form.contractType,
            workingDaysBasis: form.workingDaysBasis,
            leaveScheme: form.leaveScheme,
            noticePeriodDays: Number(form.noticePeriodDays) || 30,
            basicSalaryCents: form.basicSalaryKes
              ? Math.round(Number(form.basicSalaryKes) * 100)
              : null,
            contractNotes: form.contractNotes.trim() || null,
          }),
        }
      );
      notify('success', `${form.fullName.trim()} onboarded with active employment contract.`);
      onClose();
      onSuccess(res.staff?.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to onboard employee.';
      setErrorMsg(msg);
      if (/VERIFIED|OTP|verification/i.test(msg)) {
        setNeedsOtpPage(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <FormModal
      open={open}
      onClose={() => !submitting && onClose()}
      title="Quick onboard employee"
      subtitle="Creates the staff profile and initial active employment contract in a single step."
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
        {/* Step indicator */}
        <div className="flex items-center gap-6 border-b border-slate-200 dark:border-slate-800 pb-3 text-xs">
          <button
            type="button"
            onClick={() => setStep(1)}
            className={`font-semibold transition-colors ${
              step === 1
                ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            1. Employee &amp; campus
          </button>
          <button
            type="button"
            onClick={() => validateStep1() && setStep(2)}
            className={`font-semibold transition-colors ${
              step === 2
                ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            2. Contract &amp; terms
          </button>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 space-y-2">
            <div>{errorMsg}</div>
            {needsOtpPage && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  navigate('/app/staff/new');
                }}
                className="font-semibold underline underline-offset-2"
              >
                Open full onboarding form with OTP verification
              </button>
            )}
          </div>
        )}

        {step === 1 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="qo-name" className={LABEL_CLASS}>
                Full name
              </label>
              <input
                id="qo-name"
                type="text"
                required
                value={form.fullName}
                onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
                placeholder="e.g. Grace Wanjiku Mwangi"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="qo-email" className={LABEL_CLASS}>
                Work email
              </label>
              <input
                id="qo-email"
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                placeholder="grace.mwangi@school.ac.ke"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="qo-phone" className={LABEL_CLASS}>
                Phone number
              </label>
              <input
                id="qo-phone"
                type="tel"
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                placeholder="+254 712 345 678"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="qo-designation" className={LABEL_CLASS}>
                Designation / role
              </label>
              <input
                id="qo-designation"
                type="text"
                required
                value={form.designation}
                onChange={(e) => setForm((f) => ({ ...f, designation: e.target.value }))}
                placeholder="e.g. Senior Mathematics Teacher"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="qo-department" className={LABEL_CLASS}>
                Department
              </label>
              <input
                id="qo-department"
                type="text"
                value={form.department}
                onChange={(e) => setForm((f) => ({ ...f, department: e.target.value }))}
                placeholder="e.g. Sciences"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="qo-category" className={LABEL_CLASS}>
                Staff category
              </label>
              <select
                id="qo-category"
                value={form.staffCategory}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    staffCategory: e.target.value as typeof form.staffCategory,
                  }))
                }
                className={INPUT_CLASS}
              >
                <option value="TEACHING">Teaching</option>
                <option value="ADMINISTRATION">Administration</option>
                <option value="NON_TEACHING">Non-Teaching</option>
                <option value="SUPPORT">Support</option>
              </select>
            </div>
            <div>
              <label htmlFor="qo-employer" className={LABEL_CLASS}>
                Employer type
              </label>
              <select
                id="qo-employer"
                value={form.staffEmployerType}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    staffEmployerType: e.target.value as 'BOM' | 'TSC_SECONDED',
                  }))
                }
                className={INPUT_CLASS}
              >
                <option value="BOM">Board of Management (BOM)</option>
                <option value="TSC_SECONDED">TSC Seconded</option>
              </select>
            </div>
            <div>
              <label htmlFor="qo-tsc" className={LABEL_CLASS}>
                TSC number {form.staffEmployerType === 'TSC_SECONDED' ? '(recommended)' : '(optional)'}
              </label>
              <input
                id="qo-tsc"
                type="text"
                value={form.tscNumber}
                onChange={(e) => setForm((f) => ({ ...f, tscNumber: e.target.value }))}
                placeholder="e.g. 548291"
                className={`${INPUT_CLASS} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="qo-kra" className={LABEL_CLASS}>
                KRA PIN (optional)
              </label>
              <input
                id="qo-kra"
                type="text"
                value={form.kraPin}
                onChange={(e) => setForm((f) => ({ ...f, kraPin: e.target.value.toUpperCase() }))}
                placeholder="A001234567Z"
                className={`${INPUT_CLASS} font-mono tabular-nums`}
              />
            </div>
            {campuses.length > 0 && (
              <div>
                <label htmlFor="qo-campus" className={LABEL_CLASS}>
                  Primary campus
                </label>
                <select
                  id="qo-campus"
                  value={form.campusId}
                  onChange={(e) => setForm((f) => ({ ...f, campusId: e.target.value }))}
                  className={INPUT_CLASS}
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
              <label htmlFor="qo-gender" className={LABEL_CLASS}>
                Gender (optional)
              </label>
              <select
                id="qo-gender"
                value={form.gender}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    gender: e.target.value as '' | 'FEMALE' | 'MALE' | 'OTHER',
                  }))
                }
                className={INPUT_CLASS}
              >
                <option value="">Not specified</option>
                <option value="FEMALE">Female</option>
                <option value="MALE">Male</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
            <div>
              <label htmlFor="qo-hire" className={LABEL_CLASS}>
                Start / hire date
              </label>
              <input
                id="qo-hire"
                type="date"
                value={form.hireDate}
                onChange={(e) => setForm((f) => ({ ...f, hireDate: e.target.value }))}
                className={`${INPUT_CLASS} font-mono tabular-nums`}
              />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="qo-emptype" className={LABEL_CLASS}>
                Employment type
              </label>
              <select
                id="qo-emptype"
                value={form.employmentType}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    employmentType: e.target.value as typeof form.employmentType,
                  }))
                }
                className={INPUT_CLASS}
              >
                <option value="PERMANENT">Permanent</option>
                <option value="CONTRACT">Contract</option>
                <option value="PART_TIME">Part-time</option>
                <option value="INTERN">Intern</option>
              </select>
            </div>
            <div>
              <label htmlFor="qo-contract-type" className={LABEL_CLASS}>
                Contract classification
              </label>
              <select
                id="qo-contract-type"
                value={form.contractType}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    contractType: e.target.value as typeof form.contractType,
                  }))
                }
                className={INPUT_CLASS}
              >
                <option value="PERMANENT_PENSIONABLE">Permanent &amp; Pensionable</option>
                <option value="FIXED_TERM">Fixed-term</option>
                <option value="PROBATION">Probation</option>
                <option value="CASUAL">Casual</option>
                <option value="INTERNSHIP">Internship</option>
              </select>
            </div>
            <div>
              <label htmlFor="qo-days-basis" className={LABEL_CLASS}>
                Working days basis
              </label>
              <select
                id="qo-days-basis"
                value={form.workingDaysBasis}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    workingDaysBasis: e.target.value as 'MON_FRI' | 'MON_SAT',
                  }))
                }
                className={INPUT_CLASS}
              >
                <option value="MON_FRI">Monday – Friday</option>
                <option value="MON_SAT">Monday – Saturday</option>
              </select>
            </div>
            <div>
              <label htmlFor="qo-leave-scheme" className={LABEL_CLASS}>
                Leave scheme
              </label>
              <select
                id="qo-leave-scheme"
                value={form.leaveScheme}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    leaveScheme: e.target.value as 'ACCRUAL_21_DAYS' | 'SCHOOL_TERM_RECESS',
                  }))
                }
                className={INPUT_CLASS}
              >
                <option value="ACCRUAL_21_DAYS">21-Day Annual Accrual</option>
                <option value="SCHOOL_TERM_RECESS">School Term Recess</option>
              </select>
            </div>
            <div>
              <label htmlFor="qo-probation" className={LABEL_CLASS}>
                Probation end date (optional)
              </label>
              <input
                id="qo-probation"
                type="date"
                value={form.probationEndDate}
                onChange={(e) => setForm((f) => ({ ...f, probationEndDate: e.target.value }))}
                className={`${INPUT_CLASS} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="qo-enddate" className={LABEL_CLASS}>
                Contract end date {form.contractType === 'FIXED_TERM' ? '(required)' : '(optional)'}
              </label>
              <input
                id="qo-enddate"
                type="date"
                required={form.contractType === 'FIXED_TERM'}
                value={form.contractEndDate}
                onChange={(e) => setForm((f) => ({ ...f, contractEndDate: e.target.value }))}
                className={`${INPUT_CLASS} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="qo-notice" className={LABEL_CLASS}>
                Notice period (days)
              </label>
              <input
                id="qo-notice"
                type="number"
                min={0}
                max={180}
                value={form.noticePeriodDays}
                onChange={(e) => setForm((f) => ({ ...f, noticePeriodDays: e.target.value }))}
                className={`${INPUT_CLASS} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="qo-salary" className={LABEL_CLASS}>
                Starting basic salary KES (optional)
              </label>
              <input
                id="qo-salary"
                type="number"
                min={0}
                step="0.01"
                value={form.basicSalaryKes}
                onChange={(e) => setForm((f) => ({ ...f, basicSalaryKes: e.target.value }))}
                placeholder="e.g. 65000"
                className={`${INPUT_CLASS} font-mono tabular-nums`}
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="qo-notes" className={LABEL_CLASS}>
                Contract notes (optional)
              </label>
              <textarea
                id="qo-notes"
                rows={2}
                value={form.contractNotes}
                onChange={(e) => setForm((f) => ({ ...f, contractNotes: e.target.value }))}
                placeholder="Allowances, reporting lines, or special terms..."
                className={TEXTAREA_CLASS}
              />
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          {step === 2 ? (
            <button
              type="button"
              onClick={() => setStep(1)}
              className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="h-10 px-5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {step === 1 ? (
              <>
                Continue to contract
                <ArrowRight className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                <UserPlus className="h-3.5 w-3.5" />
                {submitting ? 'Onboarding...' : 'Complete onboarding'}
              </>
            )}
          </button>
        </div>
      </form>
    </FormModal>
  );
}
