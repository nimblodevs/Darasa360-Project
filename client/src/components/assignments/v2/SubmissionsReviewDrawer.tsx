import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Paperclip,
  RotateCcw,
  Save,
  Search,
} from 'lucide-react';
import { FormModal } from '../../FormModal.tsx';
import { useToast } from '../../ToastProvider.tsx';
import { apiFetch } from '../../../lib/api.ts';
import {
  CATEGORY_LABELS,
  EVALUATION_MODE_LABELS,
  SUBMISSION_STATUS_LABELS,
  formatEatDateTime,
  requestAttachmentDownload,
  submissionStatusTextColor,
  type V2AssignmentRecord,
  type V2RosterSubmissionItem,
  type V2SubmissionAttachment,
  type V2SubmissionStatus,
} from './assignmentsApi.ts';

interface RowReviewDraft {
  score: string;
  rubricRating: string;
  teacherFeedback: string;
  lateWaived: boolean;
}

export interface SubmissionsReviewDrawerProps {
  open: boolean;
  assignment: V2AssignmentRecord | null;
  onClose: () => void;
  onUpdated: () => void;
}

export function SubmissionsReviewDrawer({
  open,
  assignment,
  onClose,
  onUpdated,
}: SubmissionsReviewDrawerProps) {
  const { notify } = useToast();

  const [rows, setRows] = useState<V2RosterSubmissionItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, RowReviewDraft>>({});
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<string>>(() => new Set());
  const [statusFilter, setStatusFilter] = useState<'all' | V2SubmissionStatus>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkFeedback, setBulkFeedback] = useState('');
  const [bulkWaiveLate, setBulkWaiveLate] = useState(false);

  const assignmentId = assignment?.id ?? '';

  const loadRoster = useCallback(async () => {
    if (!assignmentId) return;
    setLoading(true);
    try {
      const res = await apiFetch<{ items: V2RosterSubmissionItem[]; total: number }>(
        `/v1/assignments/${encodeURIComponent(assignmentId)}/submissions`
      );
      const list = res.items ?? [];
      setRows(list);
      const nextDrafts: Record<string, RowReviewDraft> = {};
      for (const item of list) {
        nextDrafts[item.submission.id] = {
          score: item.submission.score !== null && item.submission.score !== undefined ? String(item.submission.score) : '',
          rubricRating: item.submission.rubricRating ?? '',
          teacherFeedback: item.submission.teacherFeedback ?? '',
          lateWaived: Boolean(item.submission.lateWaived),
        };
      }
      setDrafts(nextDrafts);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load student submissions.');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [assignmentId, notify]);

  useEffect(() => {
    if (!open || !assignmentId) return;
    setStatusFilter('all');
    setSearch('');
    setSelectedStudentIds(new Set());
    setBulkFeedback('');
    setBulkWaiveLate(false);
    void loadRoster();
  }, [open, assignmentId, loadRoster]);

  const counts = useMemo(() => {
    const out = { total: rows.length, pending: 0, submitted: 0, completed: 0, returned: 0, reviewed: 0 };
    for (const r of rows) out[r.submission.status] += 1;
    return out;
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter !== 'all' && r.submission.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.student.fullName.toLowerCase().includes(q) ||
        r.student.admissionNumber.toLowerCase().includes(q)
      );
    });
  }, [rows, statusFilter, search]);

  const allVisibleSelected =
    filteredRows.length > 0 && filteredRows.every((r) => selectedStudentIds.has(r.student.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedStudentIds(new Set());
    } else {
      setSelectedStudentIds(new Set(filteredRows.map((r) => r.student.id)));
    }
  };

  const toggleStudent = (studentId: string) => {
    setSelectedStudentIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) next.delete(studentId);
      else next.add(studentId);
      return next;
    });
  };

  const updateDraft = (submissionId: string, patch: Partial<RowReviewDraft>) => {
    setDrafts((prev) => ({
      ...prev,
      [submissionId]: {
        ...(prev[submissionId] ?? { score: '', rubricRating: '', teacherFeedback: '', lateWaived: false }),
        ...patch,
      },
    }));
  };

  const handleBulkReview = async (status: 'submitted' | 'reviewed') => {
    if (!assignment || selectedStudentIds.size === 0) return;
    setBulkBusy(true);
    try {
      await apiFetch(`/v1/assignments/${encodeURIComponent(assignment.id)}/submissions/bulk-review`, {
        method: 'POST',
        body: JSON.stringify({
          studentIds: Array.from(selectedStudentIds),
          status,
          teacherFeedback: bulkFeedback.trim() || null,
          waiveLate: bulkWaiveLate,
        }),
      });
      notify('success', `Updated ${selectedStudentIds.size} learner submission(s) to ${status}.`);
      setSelectedStudentIds(new Set());
      setBulkFeedback('');
      await loadRoster();
      onUpdated();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to apply bulk review.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleIndividualReview = async (
    item: V2RosterSubmissionItem,
    status: 'reviewed' | 'returned'
  ) => {
    if (!assignment) return;
    const draft = drafts[item.submission.id];
    const body: Record<string, unknown> = {
      status,
      teacherFeedback: draft?.teacherFeedback?.trim() || null,
      lateWaived: Boolean(draft?.lateWaived),
    };

    if (assignment.evaluationMode === 'scored') {
      const raw = draft?.score?.trim() ?? '';
      if (raw !== '') {
        const numeric = Number(raw);
        const cap = assignment.maxScore ?? 9999;
        if (!Number.isFinite(numeric) || numeric < 0 || numeric > cap) {
          notify('error', `Score for ${item.student.fullName} must be between 0 and ${cap}.`);
          return;
        }
        body.score = numeric;
      } else {
        body.score = null;
      }
    } else if (assignment.evaluationMode === 'rubric') {
      body.rubricRating = draft?.rubricRating?.trim() || null;
    }

    setSavingId(item.submission.id);
    try {
      await apiFetch(`/v1/submissions/${encodeURIComponent(item.submission.id)}/review`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      notify(
        'success',
        status === 'returned'
          ? `Returned ${item.student.fullName}'s work for revision.`
          : `Reviewed ${item.student.fullName}'s submission.`
      );
      await loadRoster();
      onUpdated();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save review.');
    } finally {
      setSavingId(null);
    }
  };

  const handleDownload = async (att: V2SubmissionAttachment) => {
    try {
      const res = await requestAttachmentDownload('submission', att.id);
      if (res.isLocalPreview) {
        notify('success', `Signed download link generated for "${res.fileName}" (preview storage host).`);
        return;
      }
      const a = document.createElement('a');
      a.href = res.downloadUrl;
      a.download = res.fileName;
      a.rel = 'noopener noreferrer';
      a.target = '_blank';
      a.click();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to download file.');
    }
  };

  if (!assignment) return null;

  return (
    <FormModal
      open={open}
      title={`Submissions · ${assignment.title}`}
      subtitle={`${CATEGORY_LABELS[assignment.category]} · ${assignment.classSectionName ?? 'Class'} · ${EVALUATION_MODE_LABELS[assignment.evaluationMode]}${assignment.maxScore ? ` (/${assignment.maxScore})` : ''}`}
      maxWidthClass="max-w-5xl"
      busy={bulkBusy}
      onClose={onClose}
    >
      <div className="space-y-4">
        {/* Live roster counts */}
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5 py-2.5 px-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-xs">
          {[
            { label: 'Roster', value: counts.total, cls: 'text-slate-900 dark:text-slate-100' },
            { label: 'Pending', value: counts.pending, cls: 'text-amber-700 dark:text-amber-400' },
            { label: 'Submitted', value: counts.submitted, cls: 'text-sky-700 dark:text-sky-400' },
            { label: 'Completed', value: counts.completed, cls: 'text-[#1B6E1B] dark:text-[#4ade80]' },
            { label: 'Returned', value: counts.returned, cls: 'text-red-600 dark:text-red-400' },
            { label: 'Reviewed', value: counts.reviewed, cls: 'text-[#1B6E1B] dark:text-[#4ade80]' },
          ].map((stat) => (
            <div key={stat.label}>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{stat.label}</p>
              <p className={`text-sm font-semibold font-mono tabular-nums ${stat.cls}`}>{stat.value}</p>
            </div>
          ))}
        </div>

        {/* Filter & Search Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search learner or admission no…"
                className="w-full h-9 pl-8 pr-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="inline-flex items-center gap-0.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 overflow-x-auto">
              {(['all', 'pending', 'submitted', 'completed', 'returned', 'reviewed'] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                    statusFilter === key
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {key === 'all' ? 'All' : SUBMISSION_STATUS_LABELS[key]}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Bulk Review Action Bar */}
        {selectedStudentIds.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-[#228B22]/30 bg-[#228B22]/5 dark:bg-[#228B22]/10 px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[240px]">
              <span className="text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80] whitespace-nowrap">
                {selectedStudentIds.size} selected
              </span>
              <input
                type="text"
                value={bulkFeedback}
                onChange={(e) => setBulkFeedback(e.target.value)}
                placeholder="Optional bulk feedback…"
                className="flex-1 min-w-[160px] h-8 px-2.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap cursor-pointer">
                <input
                  type="checkbox"
                  checked={bulkWaiveLate}
                  onChange={(e) => setBulkWaiveLate(e.target.checked)}
                  className="rounded border-slate-300 text-[#228B22]"
                />
                Waive late
              </label>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkReview('submitted')}
                className="h-8 px-3 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Mark Submitted
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkReview('reviewed')}
                className="h-8 px-3 text-xs font-semibold rounded-md bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50 whitespace-nowrap"
              >
                Mark Reviewed
              </button>
            </div>
          </div>
        )}

        {/* Submissions Table */}
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-x-auto max-h-[440px] overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2.5 w-9">
                  <input
                    type="checkbox"
                    aria-label="Select all visible learners"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAll}
                    className="rounded border-slate-300 text-[#228B22]"
                  />
                </th>
                <th className="px-3 py-2.5 min-w-[180px]">Learner & Work</th>
                <th className="px-3 py-2.5 w-28">Status</th>
                {assignment.evaluationMode === 'scored' && (
                  <th className="px-3 py-2.5 w-28">Score (/{assignment.maxScore ?? '—'})</th>
                )}
                {assignment.evaluationMode === 'rubric' && (
                  <th className="px-3 py-2.5 w-40">Rubric</th>
                )}
                <th className="px-3 py-2.5 min-w-[200px]">Feedback</th>
                <th className="px-3 py-2.5 text-right w-40">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500 dark:text-slate-400">
                    Loading learner roster…
                  </td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500 dark:text-slate-400">
                    No submissions match your filter.
                  </td>
                </tr>
              ) : (
                filteredRows.map((item) => {
                  const sub = item.submission;
                  const draft = drafts[sub.id] ?? {
                    score: '',
                    rubricRating: '',
                    teacherFeedback: '',
                    lateWaived: false,
                  };
                  const isBusy = savingId === sub.id;
                  return (
                    <tr key={sub.id} className="bg-white dark:bg-slate-950 hover:bg-slate-50/70 dark:hover:bg-slate-900/40 align-top">
                      <td className="px-3 py-3">
                        <input
                          type="checkbox"
                          aria-label={`Select ${item.student.fullName}`}
                          checked={selectedStudentIds.has(item.student.id)}
                          onChange={() => toggleStudent(item.student.id)}
                          className="rounded border-slate-300 text-[#228B22] mt-0.5"
                        />
                      </td>
                      <td className="px-3 py-3 space-y-1">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{item.student.fullName}</p>
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {item.student.admissionNumber}
                          {sub.submittedAt ? ` · ${formatEatDateTime(sub.submittedAt)}` : ''}
                        </p>
                        {sub.textResponse && (
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2 max-w-[260px]">
                            “{sub.textResponse}”
                          </p>
                        )}
                        {item.attachments.length > 0 && (
                          <div className="flex flex-wrap gap-x-3 gap-y-1 pt-0.5">
                            {item.attachments.map((att) => (
                              <button
                                key={att.id}
                                type="button"
                                onClick={() => void handleDownload(att)}
                                className="inline-flex items-center gap-1 text-[11px] text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                              >
                                <Paperclip className="w-3 h-3" />
                                <span className="truncate max-w-[140px]">{att.fileName}</span>
                                <Download className="w-3 h-3" />
                              </button>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 space-y-1">
                        <span className={submissionStatusTextColor(sub.status)}>
                          {SUBMISSION_STATUS_LABELS[sub.status]}
                        </span>
                        {sub.isLate && (
                          <label className="flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={draft.lateWaived}
                              onChange={(e) => updateDraft(sub.id, { lateWaived: e.target.checked })}
                              className="rounded border-amber-400 text-[#228B22]"
                            />
                            {draft.lateWaived ? 'Late waived' : 'Waive late'}
                          </label>
                        )}
                      </td>
                      {assignment.evaluationMode === 'scored' && (
                        <td className="px-3 py-3">
                          <input
                            type="number"
                            min={0}
                            max={assignment.maxScore ?? 9999}
                            step="0.5"
                            placeholder="—"
                            value={draft.score}
                            onChange={(e) => updateDraft(sub.id, { score: e.target.value })}
                            className="w-20 h-8 px-2 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          />
                        </td>
                      )}
                      {assignment.evaluationMode === 'rubric' && (
                        <td className="px-3 py-3">
                          <select
                            value={draft.rubricRating}
                            onChange={(e) => updateDraft(sub.id, { rubricRating: e.target.value })}
                            className="w-full h-8 px-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          >
                            <option value="">Select level…</option>
                            {(assignment.rubricJson ?? []).map((lvl) => (
                              <option key={lvl.code} value={lvl.code}>
                                {lvl.code} — {lvl.label}
                              </option>
                            ))}
                          </select>
                        </td>
                      )}
                      <td className="px-3 py-3">
                        <input
                          type="text"
                          maxLength={5000}
                          placeholder={
                            assignment.evaluationMode === 'none'
                              ? 'Optional note…'
                              : 'Teacher feedback…'
                          }
                          value={draft.teacherFeedback}
                          onChange={(e) => updateDraft(sub.id, { teacherFeedback: e.target.value })}
                          className="w-full h-8 px-2.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                        />
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleIndividualReview(item, 'returned')}
                            title="Return for revision"
                            className="inline-flex items-center gap-1 h-8 px-2 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50 whitespace-nowrap"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Return
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleIndividualReview(item, 'reviewed')}
                            className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-semibold rounded-md bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50 whitespace-nowrap"
                          >
                            {isBusy ? (
                              <Save className="w-3 h-3" />
                            ) : (
                              <CheckCircle2 className="w-3 h-3" />
                            )}
                            Save
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Done
          </button>
        </div>
      </div>
    </FormModal>
  );
}
