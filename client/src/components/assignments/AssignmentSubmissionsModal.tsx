import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Search } from 'lucide-react';
import type {
  AssignmentSubmissionStatus,
  StudentAssignmentSubmissionWithDetails,
  StudentAssignmentWithStats,
} from '@shared/types.ts';
import { apiFetch } from '../../lib/api.ts';
import { FormModal } from '../FormModal.tsx';
import { useToast } from '../ToastProvider.tsx';
import {
  ASSIGNMENT_TYPE_LABEL,
  formatDueDate,
  SUBMISSION_STATUS_OPTIONS,
} from './assignmentUtils.ts';

interface RowDraft {
  status: AssignmentSubmissionStatus;
  score: string;
  feedback: string;
}

export interface AssignmentSubmissionsModalProps {
  open: boolean;
  assignment: StudentAssignmentWithStats | null;
  canManage: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export function AssignmentSubmissionsModal({
  open,
  assignment,
  canManage,
  onClose,
  onSaved,
}: AssignmentSubmissionsModalProps) {
  const { notify } = useToast();

  const [detail, setDetail] = useState<StudentAssignmentWithStats | null>(null);
  const [rows, setRows] = useState<StudentAssignmentSubmissionWithDetails[]>([]);
  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({});
  const [dirtyIds, setDirtyIds] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'NEEDS_GRADING' | AssignmentSubmissionStatus>('ALL');

  const assignmentId = assignment?.id ?? '';

  useEffect(() => {
    if (!open || !assignmentId) return;
    let active = true;
    setLoading(true);
    setSearch('');
    setStatusFilter('ALL');
    setDirtyIds(new Set());
    apiFetch<{
      assignment: StudentAssignmentWithStats;
      submissions: StudentAssignmentSubmissionWithDetails[];
    }>(`/student-assignments/${encodeURIComponent(assignmentId)}`)
      .then((res) => {
        if (!active) return;
        setDetail(res.assignment);
        setRows(res.submissions ?? []);
        const initial: Record<string, RowDraft> = {};
        for (const s of res.submissions ?? []) {
          initial[s.studentId] = {
            status: s.status,
            score: s.score !== null && s.score !== undefined ? String(s.score) : '',
            feedback: s.feedback ?? '',
          };
        }
        setDrafts(initial);
      })
      .catch((err) => {
        if (!active) return;
        notify('error', err instanceof Error ? err.message : 'Unable to load submissions.');
        setRows([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, assignmentId, notify]);

  const activeAssignment = detail ?? assignment;

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      const currentStatus = drafts[r.studentId]?.status ?? r.status;
      if (statusFilter === 'NEEDS_GRADING') {
        if (currentStatus !== 'SUBMITTED' && currentStatus !== 'LATE') return false;
      } else if (statusFilter !== 'ALL' && currentStatus !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        r.studentName.toLowerCase().includes(q) ||
        r.admissionNumber.toLowerCase().includes(q) ||
        (r.className ?? '').toLowerCase().includes(q)
      );
    });
  }, [rows, drafts, search, statusFilter]);

  const updateDraft = (studentId: string, patch: Partial<RowDraft>) => {
    setDrafts((prev) => {
      const existing = prev[studentId] ?? { status: 'NOT_STARTED', score: '', feedback: '' };
      const next: RowDraft = { ...existing, ...patch };
      if (
        patch.score !== undefined &&
        patch.score.trim() !== '' &&
        (existing.status === 'NOT_STARTED' ||
          existing.status === 'SUBMITTED' ||
          existing.status === 'LATE')
      ) {
        next.status = 'GRADED';
      }
      return { ...prev, [studentId]: next };
    });
    setDirtyIds((prev) => {
      const next = new Set(prev);
      next.add(studentId);
      return next;
    });
  };

  const applyBulkStatus = (target: 'SUBMITTED' | 'MISSING', onlyNotStarted: boolean) => {
    const affected: string[] = [];
    setDrafts((prev) => {
      const copy = { ...prev };
      for (const r of visibleRows) {
        const cur = copy[r.studentId] ?? { status: r.status, score: '', feedback: '' };
        if (onlyNotStarted && cur.status !== 'NOT_STARTED') continue;
        if (cur.status === target) continue;
        copy[r.studentId] = { ...cur, status: target };
        affected.push(r.studentId);
      }
      return copy;
    });
    if (affected.length > 0) {
      setDirtyIds((prev) => {
        const next = new Set(prev);
        for (const id of affected) next.add(id);
        return next;
      });
    }
  };

  const handleSave = async () => {
    if (!activeAssignment) return;
    const targetIds =
      dirtyIds.size > 0 ? Array.from(dirtyIds) : rows.slice(0, 250).map((r) => r.studentId);
    if (targetIds.length === 0) {
      notify('success', 'No student records to save.');
      onClose();
      return;
    }
    const entries: Array<{
      studentId: string;
      status: AssignmentSubmissionStatus;
      score: number | null;
      feedback: string | null;
    }> = [];

    for (const studentId of targetIds) {
      const d = drafts[studentId];
      if (!d) continue;
      let numericScore: number | null = null;
      if (d.score.trim() !== '') {
        numericScore = Number(d.score);
        if (!Number.isFinite(numericScore) || numericScore < 0 || numericScore > activeAssignment.maxPoints) {
          const st = rows.find((r) => r.studentId === studentId);
          notify(
            'error',
            `Score for ${st?.studentName ?? 'student'} must be between 0 and ${activeAssignment.maxPoints}.`
          );
          return;
        }
      }
      entries.push({
        studentId,
        status: d.status,
        score: numericScore,
        feedback: d.feedback.trim() || null,
      });
    }

    setSaving(true);
    try {
      const res = await apiFetch<{
        assignment: StudentAssignmentWithStats;
        submissions: StudentAssignmentSubmissionWithDetails[];
        updatedCount: number;
      }>(`/student-assignments/${encodeURIComponent(activeAssignment.id)}/submissions/bulk-record`, {
        method: 'POST',
        body: JSON.stringify({ entries }),
      });
      setDetail(res.assignment);
      setRows(res.submissions ?? []);
      const refreshed: Record<string, RowDraft> = {};
      for (const s of res.submissions ?? []) {
        refreshed[s.studentId] = {
          status: s.status,
          score: s.score !== null && s.score !== undefined ? String(s.score) : '',
          feedback: s.feedback ?? '',
        };
      }
      setDrafts(refreshed);
      setDirtyIds(new Set());
      notify(
        'success',
        `Saved ${res.updatedCount} student ${res.updatedCount === 1 ? 'record' : 'records'}.`
      );
      onSaved();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save submissions.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormModal
      open={open}
      title={activeAssignment?.title ?? 'Submissions & Grading'}
      subtitle={
        activeAssignment
          ? `${ASSIGNMENT_TYPE_LABEL[activeAssignment.type]} · ${
              activeAssignment.className ??
              (activeAssignment.gradeLevelName ? `All ${activeAssignment.gradeLevelName}` : 'Class')
            } · Due ${formatDueDate(activeAssignment.dueDate, activeAssignment.dueTime)}`
          : undefined
      }
      maxWidthClass="max-w-4xl"
      busy={saving}
      onClose={onClose}
    >
      <div className="space-y-4">
        {/* Assignment Metadata & Live Summary */}
        {activeAssignment && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3">
            <div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Roster</p>
              <p className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {activeAssignment.totalStudents}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Submitted</p>
              <p className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {activeAssignment.submittedCount}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Graded</p>
              <p className="text-sm font-semibold font-mono tabular-nums text-[#1B6E1B] dark:text-[#4ade80]">
                {activeAssignment.gradedCount}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Missing</p>
              <p className="text-sm font-semibold font-mono tabular-nums text-red-600 dark:text-red-400">
                {activeAssignment.missingCount}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Average</p>
              <p className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {activeAssignment.averageScore !== null
                  ? `${activeAssignment.averageScore} / ${activeAssignment.maxPoints}`
                  : `— / ${activeAssignment.maxPoints}`}
              </p>
            </div>
          </div>
        )}

        {activeAssignment?.instructions && (
          <div className="rounded-lg border border-slate-200/80 dark:border-slate-800 px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
            {activeAssignment.instructions}
            {activeAssignment.attachmentNotes && (
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                Resources: {activeAssignment.attachmentNotes}
              </p>
            )}
          </div>
        )}

        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search student or admission no..."
                className="w-full h-8 pl-8 pr-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <select
              aria-label="Filter submission status"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(
                  e.target.value as 'ALL' | 'NEEDS_GRADING' | AssignmentSubmissionStatus
                )
              }
              className="h-8 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300"
            >
              <option value="ALL">All students ({rows.length})</option>
              <option value="NEEDS_GRADING">Needs grading</option>
              {SUBMISSION_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {canManage && visibleRows.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => applyBulkStatus('SUBMITTED', true)}
                className="h-8 px-2.5 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Mark pending submitted
              </button>
              <button
                type="button"
                onClick={() => applyBulkStatus('MISSING', true)}
                className="h-8 px-2.5 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10"
              >
                Mark pending missing
              </button>
            </div>
          )}
        </div>

        {/* Roster Table */}
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-x-auto max-h-[380px] overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2.5">Student</th>
                <th className="px-3 py-2.5 w-36">Status</th>
                <th className="px-3 py-2.5 w-28">
                  Score ({activeAssignment?.maxPoints ?? 100})
                </th>
                <th className="px-3 py-2.5 min-w-[200px]">Teacher Feedback</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={4} className="px-3 py-8 text-center text-slate-500 dark:text-slate-400">
                    Loading student roster…
                  </td>
                </tr>
              ) : visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-3 py-8 text-center text-slate-500 dark:text-slate-400">
                    {rows.length === 0
                      ? 'No active students are currently placed in this target class or grade.'
                      : 'No students match your current filter.'}
                  </td>
                </tr>
              ) : (
                visibleRows.map((row) => {
                  const draft = drafts[row.studentId] ?? {
                    status: row.status,
                    score: row.score !== null ? String(row.score) : '',
                    feedback: row.feedback ?? '',
                  };
                  const isDirty = dirtyIds.has(row.studentId);
                  return (
                    <tr
                      key={row.studentId}
                      className={
                        isDirty
                          ? 'bg-[#228B22]/5 dark:bg-[#228B22]/10'
                          : 'bg-white dark:bg-slate-950'
                      }
                    >
                      <td className="px-3 py-2">
                        <p className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[220px]">
                          {row.studentName}
                        </p>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                          {row.admissionNumber}
                          {row.className ? ` · ${row.className}` : ''}
                        </p>
                      </td>
                      <td className="px-3 py-2">
                        <select
                          aria-label={`Status for ${row.studentName}`}
                          disabled={!canManage}
                          value={draft.status}
                          onChange={(e) =>
                            updateDraft(row.studentId, {
                              status: e.target.value as AssignmentSubmissionStatus,
                            })
                          }
                          className="w-full h-8 px-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                        >
                          {SUBMISSION_STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          aria-label={`Score for ${row.studentName}`}
                          disabled={!canManage}
                          min={0}
                          max={activeAssignment?.maxPoints ?? 1000}
                          step="0.5"
                          placeholder="—"
                          value={draft.score}
                          onChange={(e) => updateDraft(row.studentId, { score: e.target.value })}
                          className="w-full h-8 px-2 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          aria-label={`Feedback for ${row.studentName}`}
                          disabled={!canManage}
                          maxLength={800}
                          placeholder="Optional remarks…"
                          value={draft.feedback}
                          onChange={(e) => updateDraft(row.studentId, { feedback: e.target.value })}
                          className="w-full h-8 px-2.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                        />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {dirtyIds.size > 0
              ? `${dirtyIds.size} unsaved ${dirtyIds.size === 1 ? 'change' : 'changes'}`
              : 'All changes saved'}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Close
            </button>
            {canManage && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="h-9 px-4 inline-flex items-center gap-1.5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50 transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving…' : 'Save grades & status'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </FormModal>
  );
}
