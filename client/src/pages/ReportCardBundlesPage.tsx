import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  FileStack,
  KeyRound,
  Loader2,
  Lock,
  Printer,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import { AppShell } from '../components/AppShell.tsx';
import { FormModal } from '../components/FormModal.tsx';
import { PageHeader, PAGE_HEADER_PRIMARY_BTN, PAGE_HEADER_SECONDARY_BTN } from '../components/PageHeader.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { DatePicker } from '../components/ui/index.ts';
import { apiFetch, apiFetchBlob, downloadBlob } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';

interface ClassSectionOption {
  id: string;
  label: string;
  campusId: string;
  campusName: string;
  gradeLevel: string;
  stream: string | null;
  publishedReportCount: number;
  cachedPdfCount: number;
}

interface ExamCycleOption {
  id: string;
  academicYearId: string;
  academicYearName: string;
  academicTermId: string;
  termName: string;
  name: string;
  publishedReportCount: number;
  classSections: ClassSectionOption[];
}

interface BulkBundleJob {
  id: string;
  queue: string;
  cycleId: string;
  cycleName: string;
  classSectionId: string;
  classSectionLabel: string;
  status: 'queued' | 'active' | 'completed' | 'failed';
  duplexSafe: boolean;
  includeZipArchive: boolean;
  totalStudents: number;
  cachedCount: number;
  renderedCount: number;
  mergedPageCount: number;
  blankPagesInserted: number;
  bundleSizeBytes: number | null;
  zipSizeBytes: number | null;
  bundleDownloadUrl: string | null;
  zipDownloadUrl: string | null;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
}

interface FeeClearanceState {
  requireFeeClearanceForReportCard: boolean;
  feeClearanceThreshold: number;
  currency: string;
  template: {
    version: number;
    headerColorHex: string;
    showCbcCompetencies: boolean;
    footerNote: string;
    updatedAt: string;
  };
}

interface FeeClearanceBypassItem {
  id: string;
  studentId: string;
  reportCardId: string | null;
  reason: string;
  outstandingBalanceAtGrant: number;
  currency: string;
  grantedByName: string;
  grantedAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

interface FeeClearanceStudentRow {
  studentId: string;
  studentName: string;
  admissionNumber: string;
  campusId: string;
  campusName: string;
  gradeLevel: string;
  stream: string | null;
  reportCardId: string;
  cycleId: string;
  termLabel: string;
  overallGrade: string;
  outstandingBalance: number;
  threshold: number;
  currency: string;
  gateEnabled: boolean;
  isBlockedForFamily: boolean;
  activeBypass: FeeClearanceBypassItem | null;
}

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatCurrency(currency: string, amount: number): string {
  return `${currency} ${Number(amount || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function ReportCardBundlesPage() {
  const { activeContext, user, hasPermission } = useAuth();
  const { notify } = useToast();
  const [cycles, setCycles] = useState<ExamCycleOption[]>([]);
  const [jobs, setJobs] = useState<BulkBundleJob[]>([]);
  const [settings, setSettings] = useState<FeeClearanceState | null>(null);
  const [clearanceRows, setClearanceRows] = useState<FeeClearanceStudentRow[]>([]);
  const [clearanceFilter, setClearanceFilter] = useState<'all' | 'blocked' | 'bypassed'>('all');
  const [selectedCycleId, setSelectedCycleId] = useState('');
  const [selectedSectionId, setSelectedSectionId] = useState('');
  const [duplexSafe, setDuplexSafe] = useState(true);
  const [includeZipArchive, setIncludeZipArchive] = useState(true);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [savingGate, setSavingGate] = useState(false);
  const [bumpingTemplate, setBumpingTemplate] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [bypassTarget, setBypassTarget] = useState<FeeClearanceStudentRow | null>(null);
  const [bypassReason, setBypassReason] = useState('');
  const [bypassExpiresAt, setBypassExpiresAt] = useState('');
  const [bypassScopeAll, setBypassScopeAll] = useState(false);
  const [grantingBypass, setGrantingBypass] = useState(false);

  const isSchoolAdmin = Boolean(
    user?.isPlatformAdmin ||
      hasPermission('exams.fee_clearance.bypass') ||
      activeContext?.roleKeys?.some((r) =>
        ['school_admin', 'organization_admin', 'platform_admin'].includes(r.toLowerCase())
      )
  );

  const loadAll = useCallback(async () => {
    try {
      const [cyclesRes, jobsRes, settingsRes, studentsRes] = await Promise.all([
        apiFetch<{ cycles: ExamCycleOption[] }>('/v1/exams/cycles'),
        apiFetch<{ jobs: BulkBundleJob[] }>('/v1/exams/report-card-jobs'),
        apiFetch<FeeClearanceState>('/v1/exams/settings/fee-clearance'),
        apiFetch<{ students: FeeClearanceStudentRow[] }>('/v1/exams/fee-clearance/students'),
      ]);
      setCycles(cyclesRes.cycles);
      setJobs(jobsRes.jobs);
      setSettings(settingsRes);
      setClearanceRows(studentsRes.students);
      if (cyclesRes.cycles.length > 0 && !selectedCycleId) {
        const first = cyclesRes.cycles[0];
        setSelectedCycleId(first.id);
        setSelectedSectionId(first.classSections[0]?.id ?? '');
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load report card bundles.');
    } finally {
      setLoading(false);
    }
  }, [notify, selectedCycleId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Poll active/queued jobs
  useEffect(() => {
    const hasPending = jobs.some((j) => j.status === 'queued' || j.status === 'active');
    if (!hasPending) return;
    const timer = window.setInterval(() => {
      void apiFetch<{ jobs: BulkBundleJob[] }>('/v1/exams/report-card-jobs')
        .then((res) => setJobs(res.jobs))
        .catch(() => undefined);
    }, 1500);
    return () => window.clearInterval(timer);
  }, [jobs]);

  const activeCycle = cycles.find((c) => c.id === selectedCycleId) ?? null;

  const handleCycleChange = (cycleId: string) => {
    setSelectedCycleId(cycleId);
    const cycle = cycles.find((c) => c.id === cycleId);
    setSelectedSectionId(cycle?.classSections[0]?.id ?? '');
  };

  const handleGenerateBundle = async () => {
    if (!selectedCycleId || !selectedSectionId) {
      notify('error', 'Select an exam cycle and class/stream section first.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        jobId: string;
        classSectionLabel: string;
        totalStudents: number;
      }>(`/v1/exams/cycles/${encodeURIComponent(selectedCycleId)}/report-cards/bulk-pdf`, {
        method: 'POST',
        body: JSON.stringify({
          classSectionId: selectedSectionId,
          duplexSafe,
          includeZipArchive,
        }),
      });
      notify(
        'success',
        `Queued print bundle for ${res.classSectionLabel} (${res.totalStudents} learners).`
      );
      const jobsRes = await apiFetch<{ jobs: BulkBundleJob[] }>('/v1/exams/report-card-jobs');
      setJobs(jobsRes.jobs);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to enqueue print bundle.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveFeeGate = async () => {
    if (!settings) return;
    setSavingGate(true);
    try {
      const updated = await apiFetch<{
        requireFeeClearanceForReportCard: boolean;
        feeClearanceThreshold: number;
        currency: string;
      }>('/v1/exams/settings/fee-clearance', {
        method: 'PATCH',
        body: JSON.stringify({
          requireFeeClearanceForReportCard: settings.requireFeeClearanceForReportCard,
          feeClearanceThreshold: Number(settings.feeClearanceThreshold || 0),
        }),
      });
      setSettings((prev) => (prev ? { ...prev, ...updated } : prev));
      notify('success', 'Fee clearance rule updated.');
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update fee clearance setting.');
    } finally {
      setSavingGate(false);
    }
  };

  const handleAdminDownloadPdf = async (row: FeeClearanceStudentRow) => {
    setDownloadingId(row.reportCardId);
    try {
      const { blob, filename } = await apiFetchBlob(
        `/v1/exams/cycles/${encodeURIComponent(row.cycleId)}/report-cards/${encodeURIComponent(row.studentId)}/pdf`
      );
      downloadBlob(
        blob,
        filename ?? `report-card-${row.admissionNumber}-${row.termLabel}.pdf`
      );
      if (row.gateEnabled && row.outstandingBalance > row.threshold) {
        notify(
          'success',
          `Downloaded ${row.studentName}'s PDF (fee clearance bypassed; balance ${formatCurrency(row.currency, row.outstandingBalance)}).`
        );
      } else {
        notify('success', `Downloaded ${row.studentName}'s report card PDF.`);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to download report card PDF.');
    } finally {
      setDownloadingId(null);
    }
  };

  const openGrantBypassModal = (row: FeeClearanceStudentRow) => {
    setBypassTarget(row);
    setBypassReason('');
    setBypassExpiresAt('');
    setBypassScopeAll(false);
  };

  const handleGrantBypass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bypassTarget) return;
    if (bypassReason.trim().length < 3) {
      notify('error', 'Enter a short reason (at least 3 characters).');
      return;
    }
    setGrantingBypass(true);
    try {
      const payload: {
        studentId: string;
        reportCardId: string | null;
        reason: string;
        expiresAt?: string | null;
      } = {
        studentId: bypassTarget.studentId,
        reportCardId: bypassScopeAll ? null : bypassTarget.reportCardId,
        reason: bypassReason.trim(),
      };
      if (bypassExpiresAt) {
        payload.expiresAt = new Date(`${bypassExpiresAt}T23:59:59Z`).toISOString();
      }
      await apiFetch('/v1/exams/fee-clearance/bypasses', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      notify('success', `Fee clearance bypass granted for ${bypassTarget.studentName}.`);
      setBypassTarget(null);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to grant fee clearance bypass.');
    } finally {
      setGrantingBypass(false);
    }
  };

  const handleRevokeBypass = async (row: FeeClearanceStudentRow) => {
    if (!row.activeBypass) return;
    setRevokingId(row.activeBypass.id);
    try {
      await apiFetch(`/v1/exams/fee-clearance/bypasses/${encodeURIComponent(row.activeBypass.id)}`, {
        method: 'DELETE',
      });
      notify('success', `Fee clearance bypass revoked for ${row.studentName}.`);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to revoke bypass.');
    } finally {
      setRevokingId(null);
    }
  };

  const filteredClearanceRows = clearanceRows.filter((row) => {
    if (clearanceFilter === 'blocked') return row.isBlockedForFamily;
    if (clearanceFilter === 'bypassed') return Boolean(row.activeBypass);
    return true;
  });

  const blockedCount = clearanceRows.filter((r) => r.isBlockedForFamily).length;
  const bypassedCount = clearanceRows.filter((r) => Boolean(r.activeBypass)).length;

  const handleBumpTemplate = async () => {
    setBumpingTemplate(true);
    try {
      const res = await apiFetch<{ template: FeeClearanceState['template'] }>(
        '/v1/exams/settings/template',
        {
          method: 'PATCH',
          body: JSON.stringify({ bumpVersion: true }),
        }
      );
      setSettings((prev) => (prev ? { ...prev, template: res.template } : prev));
      notify('success', `Template updated to v${res.template.version}. Cached PDFs will regenerate on next download.`);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to bump template version.');
    } finally {
      setBumpingTemplate(false);
    }
  };

  return (
    <AppShell title="Report Card Print Bundles" breadcrumb="Operations / Report Card Bundles">
      <div className="space-y-6">
        <PageHeader
          title="Report Card Print Bundles"
          subtitle="Generate duplex-safe merged class PDFs, archival ZIP packages, and manage parent/student fee clearance gates."
          actions={
            <button type="button" onClick={() => void loadAll()} className={PAGE_HEADER_SECONDARY_BTN}>
              <RefreshCw className="w-4 h-4" />
              <span>Refresh</span>
            </button>
          }
        />

        {loading ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading exam cycles and print jobs...
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            <div className="xl:col-span-2 space-y-6">
              {/* Bundle generator card */}
              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <div className="flex items-center gap-2.5">
                  <Printer className="w-5 h-5 text-[#1B6E1B]" />
                  <h2 className="text-base font-display font-semibold">Generate Stream Print Bundle</h2>
                </div>

                {cycles.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No published report cards are available for the selected school context yet.
                  </p>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <label className="block space-y-1.5 text-xs font-medium">
                        <span>Exam Cycle</span>
                        <select
                          value={selectedCycleId}
                          onChange={(e) => handleCycleChange(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                        >
                          {cycles.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name} ({c.publishedReportCount} published)
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block space-y-1.5 text-xs font-medium">
                        <span>Class / Stream Section</span>
                        <select
                          value={selectedSectionId}
                          onChange={(e) => setSelectedSectionId(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                        >
                          {(activeCycle?.classSections ?? []).map((sec) => (
                            <option key={sec.id} value={sec.id}>
                              {sec.campusName} · {sec.label} ({sec.publishedReportCount} learners,{' '}
                              {sec.cachedPdfCount} cached)
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-6 text-xs">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={duplexSafe}
                          onChange={(e) => setDuplexSafe(e.target.checked)}
                          className="rounded border-slate-300 text-[#228B22]"
                        />
                        <span>Duplex-safe page breaks (insert blank verso on odd-page cards)</span>
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeZipArchive}
                          onChange={(e) => setIncludeZipArchive(e.target.checked)}
                          className="rounded border-slate-300 text-[#228B22]"
                        />
                        <span>Build archival ZIP of individual PDFs</span>
                      </label>
                    </div>

                    <div>
                      <button
                        type="button"
                        disabled={submitting || !selectedSectionId}
                        onClick={() => void handleGenerateBundle()}
                        className={PAGE_HEADER_PRIMARY_BTN}
                      >
                        {submitting ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <FileStack className="w-4 h-4" />
                        )}
                        <span>{submitting ? 'Enqueuing Bundle...' : 'Enqueue Bulk Print Bundle'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </section>

              {/* Recent Jobs */}
              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <h2 className="text-sm font-display font-semibold">Print Bundle Queue History</h2>
                  <span className="text-xs font-mono text-slate-500">concurrency = 3</span>
                </div>

                {jobs.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    No bulk print jobs enqueued yet.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {jobs.map((job) => (
                      <div
                        key={job.id}
                        className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm">{job.classSectionLabel}</span>
                            <span className="text-slate-500">· {job.cycleName}</span>
                            {job.status === 'completed' ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Ready
                              </span>
                            ) : job.status === 'failed' ? (
                              <span className="text-rose-600 font-semibold">Failed</span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-amber-600 font-semibold">
                                <Loader2 className="w-3.5 h-3.5 animate-spin" /> {job.status}
                              </span>
                            )}
                          </div>
                          <p className="text-slate-500 font-mono text-[11px]">
                            {job.totalStudents} learners · {job.cachedCount} cached /{' '}
                            {job.renderedCount} rendered · {job.mergedPageCount} pages
                            {job.blankPagesInserted > 0
                              ? ` (${job.blankPagesInserted} duplex blank)`
                              : ''}
                          </p>
                          {job.errorMessage && (
                            <p className="text-rose-600 text-[11px]">{job.errorMessage}</p>
                          )}
                        </div>

                        {job.status === 'completed' && (
                          <div className="flex flex-wrap items-center gap-2">
                            {job.bundleDownloadUrl && (
                              <a
                                href={job.bundleDownloadUrl}
                                className={PAGE_HEADER_PRIMARY_BTN}
                                target="_blank"
                                rel="noreferrer"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Merged PDF ({formatBytes(job.bundleSizeBytes)})</span>
                              </a>
                            )}
                            {job.zipDownloadUrl && (
                              <a
                                href={job.zipDownloadUrl}
                                className={PAGE_HEADER_SECONDARY_BTN}
                                target="_blank"
                                rel="noreferrer"
                              >
                                <Archive className="w-3.5 h-3.5" />
                                <span>ZIP ({formatBytes(job.zipSizeBytes)})</span>
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Student Fee Clearance & Bypass Overrides */}
              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-display font-semibold">Student Fee Clearance &amp; Bypass</h2>
                    <p className="text-xs text-slate-500">
                      {isSchoolAdmin
                        ? 'Download any report card unconditionally or grant a temporary waiver so families can download despite an outstanding balance.'
                        : 'Download any report card in your campus scope unconditionally. School Admins manage family waivers.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 text-xs">
                    {(
                      [
                        { id: 'all', label: `All (${clearanceRows.length})` },
                        { id: 'blocked', label: `Blocked (${blockedCount})` },
                        { id: 'bypassed', label: `Bypassed (${bypassedCount})` },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setClearanceFilter(tab.id)}
                        className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                          clearanceFilter === tab.id
                            ? 'bg-[#1B6E1B] text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredClearanceRows.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    No published report cards match this filter.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[11px] uppercase text-slate-500">
                          <th className="py-2.5 px-4">Student</th>
                          <th className="py-2.5 px-3">Term</th>
                          <th className="py-2.5 px-3 text-right">Balance</th>
                          <th className="py-2.5 px-3">Family Access</th>
                          <th className="py-2.5 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredClearanceRows.map((row) => (
                          <tr key={row.reportCardId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                            <td className="py-3 px-4">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {row.studentName}
                              </div>
                              <div className="text-[11px] text-slate-500 font-mono">
                                {row.admissionNumber} · {row.gradeLevel}
                                {row.stream ? ` ${row.stream}` : ''}
                              </div>
                            </td>
                            <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                              <div>{row.termLabel}</div>
                              <div className="text-[11px] text-slate-500">Grade {row.overallGrade}</div>
                            </td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums">
                              <span
                                className={
                                  row.gateEnabled && row.outstandingBalance > row.threshold
                                    ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                    : 'text-slate-700 dark:text-slate-300'
                                }
                              >
                                {formatCurrency(row.currency, row.outstandingBalance)}
                              </span>
                            </td>
                            <td className="py-3 px-3">
                              {row.activeBypass ? (
                                <div className="space-y-0.5">
                                  <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
                                    <KeyRound className="w-3.5 h-3.5" /> Bypass active
                                  </span>
                                  <div className="text-[11px] text-slate-500 max-w-[200px] truncate" title={row.activeBypass.reason}>
                                    {row.activeBypass.reason}
                                  </div>
                                </div>
                              ) : row.isBlockedForFamily ? (
                                <span className="inline-flex items-center gap-1 font-semibold text-rose-600 dark:text-rose-400">
                                  <Lock className="w-3.5 h-3.5" /> Fee clearance required
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                                  <CheckCircle2 className="w-3.5 h-3.5" /> Cleared
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  disabled={downloadingId === row.reportCardId}
                                  onClick={() => void handleAdminDownloadPdf(row)}
                                  className={PAGE_HEADER_SECONDARY_BTN}
                                >
                                  {downloadingId === row.reportCardId ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Download className="w-3.5 h-3.5" />
                                  )}
                                  <span>PDF</span>
                                </button>
                                {isSchoolAdmin && row.activeBypass && (
                                  <button
                                    type="button"
                                    disabled={revokingId === row.activeBypass.id}
                                    onClick={() => void handleRevokeBypass(row)}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-900 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-50"
                                  >
                                    {revokingId === row.activeBypass.id ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <ShieldOff className="w-3.5 h-3.5" />
                                    )}
                                    <span>Revoke</span>
                                  </button>
                                )}
                                {isSchoolAdmin && !row.activeBypass && row.isBlockedForFamily && (
                                  <button
                                    type="button"
                                    onClick={() => openGrantBypassModal(row)}
                                    className={PAGE_HEADER_PRIMARY_BTN}
                                  >
                                    <KeyRound className="w-3.5 h-3.5" />
                                    <span>Grant Bypass</span>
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
              </section>
            </div>

            {/* Settings Column */}
            <div className="space-y-6">
              {settings && (
                <>
                  <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                    <div className="flex items-center gap-2">
                      <Lock className="w-4 h-4 text-[#1B6E1B]" />
                      <h2 className="text-sm font-display font-semibold">Fee Clearance Gate</h2>
                    </div>
                    <p className="text-xs text-slate-500">
                      Blocks parent and student report card downloads when unpaid invoice balances
                      exceed the threshold. School and Campus Admins can always print unconditionally.
                    </p>
                    <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!isSchoolAdmin}
                        checked={settings.requireFeeClearanceForReportCard}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            requireFeeClearanceForReportCard: e.target.checked,
                          })
                        }
                        className="rounded border-slate-300 text-[#228B22]"
                      />
                      <span>Require fee clearance for download</span>
                    </label>
                    <label className="block space-y-1 text-xs font-medium">
                      <span>Allowed Balance Threshold ({settings.currency})</span>
                      <input
                        type="number"
                        min={0}
                        step={100}
                        disabled={!isSchoolAdmin}
                        value={settings.feeClearanceThreshold}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            feeClearanceThreshold: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                      />
                    </label>
                    {isSchoolAdmin && (
                      <button
                        type="button"
                        disabled={savingGate}
                        onClick={() => void handleSaveFeeGate()}
                        className={PAGE_HEADER_PRIMARY_BTN}
                      >
                        {savingGate && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>Save Gate Policy</span>
                      </button>
                    )}
                  </section>

                  <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#1B6E1B]" />
                      <h2 className="text-sm font-display font-semibold">PDF Template & Cache</h2>
                    </div>
                    <p className="text-xs text-slate-500">
                      Current template version:{' '}
                      <strong className="font-mono text-slate-900 dark:text-slate-100">
                        v{settings.template.version}
                      </strong>
                      . Individual PDFs are cached on disk and regenerated automatically whenever the
                      template version bumps.
                    </p>
                    {isSchoolAdmin && (
                      <button
                        type="button"
                        disabled={bumpingTemplate}
                        onClick={() => void handleBumpTemplate()}
                        className={PAGE_HEADER_SECONDARY_BTN}
                      >
                        {bumpingTemplate && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>Bump Template Version</span>
                      </button>
                    )}
                  </section>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      <FormModal
        open={Boolean(bypassTarget)}
        title="Grant Fee Clearance Bypass"
        subtitle={
          bypassTarget
            ? `${bypassTarget.studentName} (${bypassTarget.admissionNumber})`
            : undefined
        }
        maxWidthClass="max-w-md"
        busy={grantingBypass}
        onClose={() => setBypassTarget(null)}
      >
        {bypassTarget && (
          <form onSubmit={(e) => void handleGrantBypass(e)} className="p-6 space-y-4">
            <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200">
              Outstanding balance:{' '}
              <strong className="font-mono">
                {formatCurrency(bypassTarget.currency, bypassTarget.outstandingBalance)}
              </strong>{' '}
              (threshold:{' '}
              <span className="font-mono">
                {formatCurrency(bypassTarget.currency, bypassTarget.threshold)}
              </span>
              ). Granting a bypass allows this student and linked guardians to download the report
              card even with this balance.
            </div>

            <label className="block space-y-1.5 text-xs font-medium">
              <span>Reason for Bypass</span>
              <textarea
                required
                minLength={3}
                maxLength={300}
                rows={3}
                value={bypassReason}
                onChange={(e) => setBypassReason(e.target.value)}
                placeholder="e.g., Approved payment plan with bursar — installment due end of month."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]"
              />
            </label>

            <div className="block space-y-1.5 text-xs font-medium">
              <label htmlFor="rc-bypass-expiry" className="block">Expiry Date (optional)</label>
              <DatePicker
                id="rc-bypass-expiry"
                size="lg"
                clearable
                min={new Date().toISOString().slice(0, 10)}
                value={bypassExpiresAt}
                onChange={setBypassExpiresAt}
              />
            </div>

            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={bypassScopeAll}
                onChange={(e) => setBypassScopeAll(e.target.checked)}
                className="rounded border-slate-300 text-[#228B22]"
              />
              <span>Apply bypass to all report cards for this student</span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={grantingBypass}
                onClick={() => setBypassTarget(null)}
                className={PAGE_HEADER_SECONDARY_BTN}
              >
                Cancel
              </button>
              <button type="submit" disabled={grantingBypass} className={PAGE_HEADER_PRIMARY_BTN}>
                {grantingBypass && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Grant Bypass</span>
              </button>
            </div>
          </form>
        )}
      </FormModal>
    </AppShell>
  );
}
