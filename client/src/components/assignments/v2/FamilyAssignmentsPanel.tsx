import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Paperclip,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import { FormFieldLabel } from '../../FormFieldLabel.tsx';
import { FormModal } from '../../FormModal.tsx';
import { useToast } from '../../ToastProvider.tsx';
import { apiFetch } from '../../../lib/api.ts';
import {
  CATEGORY_LABELS,
  EVALUATION_MODE_LABELS,
  SUBMISSION_MODE_SHORT,
  SUBMISSION_STATUS_LABELS,
  UPLOAD_ACCEPT_ATTR,
  formatEatDateTime,
  formatFileSize,
  presignAndUploadFile,
  requestAttachmentDownload,
  submissionStatusTextColor,
  type AttachmentUploadMetadata,
  type V2AssignmentAttachment,
  type V2AssignmentCategory,
  type V2Paginated,
  type V2StudentAssignmentItem,
  type V2SubmissionAttachment,
  type V2SubmissionStatus,
} from './assignmentsApi.ts';

interface LinkedChild {
  id: string;
  admissionNumber: string;
  fullName: string;
  gradeLevel: string;
  stream?: string | null;
  canViewAcademics?: boolean;
}

export interface FamilyAssignmentsPanelProps {
  mode: 'student' | 'parent';
  forcedChildId?: string;
}

type PortalTab = 'coursework' | 'portfolio';

export function FamilyAssignmentsPanel({ mode, forcedChildId }: FamilyAssignmentsPanelProps) {
  const { notify } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [children, setChildren] = useState<LinkedChild[]>([]);
  const [selectedChildId, setSelectedChildId] = useState(forcedChildId ?? '');
  const [childrenLoaded, setChildrenLoaded] = useState(mode === 'student');

  const [tab, setTab] = useState<PortalTab>('coursework');
  const [items, setItems] = useState<V2StudentAssignmentItem[]>([]);
  const [loading, setLoading] = useState(false);

  const [statusFilter, setStatusFilter] = useState<'all' | V2SubmissionStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | V2AssignmentCategory>('all');
  const [holidayOnly, setHolidayOnly] = useState(false);

  // Student submission modal
  const [submitTarget, setSubmitTarget] = useState<V2StudentAssignmentItem | null>(null);
  const [textResponse, setTextResponse] = useState('');
  const [queuedFiles, setQueuedFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [completingId, setCompletingId] = useState<string | null>(null);

  useEffect(() => {
    if (mode !== 'parent') return;
    let cancelled = false;
    apiFetch<{ children: LinkedChild[] }>('/v1/parent/children')
      .then((res) => {
        if (cancelled) return;
        const list = res.children ?? [];
        setChildren(list);
        setSelectedChildId((prev) => {
          if (forcedChildId && list.some((c) => c.id === forcedChildId)) return forcedChildId;
          return prev && list.some((c) => c.id === prev) ? prev : list[0]?.id ?? '';
        });
      })
      .catch((err) => {
        if (!cancelled) {
          notify('error', err instanceof Error ? err.message : 'Unable to load linked children.');
          setChildren([]);
        }
      })
      .finally(() => {
        if (!cancelled) setChildrenLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, forcedChildId, notify]);

  useEffect(() => {
    if (mode === 'parent' && forcedChildId) {
      setSelectedChildId(forcedChildId);
    }
  }, [mode, forcedChildId]);

  const activeChild = useMemo(
    () => children.find((c) => c.id === selectedChildId) ?? null,
    [children, selectedChildId]
  );
  const academicsRestricted = mode === 'parent' && activeChild?.canViewAcademics === false;

  const loadItems = useCallback(async () => {
    if (mode === 'parent' && !selectedChildId) {
      setItems([]);
      return;
    }
    if (academicsRestricted) {
      setItems([]);
      return;
    }
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: '100' });
      if (categoryFilter !== 'all') params.set('category', categoryFilter);
      if (tab === 'coursework' && statusFilter !== 'all') {
        params.set('submissionStatus', statusFilter);
      }
      if (holidayOnly) params.set('holidayOnly', 'true');

      const basePath =
        mode === 'student'
          ? tab === 'portfolio'
            ? '/v1/student/cbc-portfolio'
            : '/v1/student/assignments'
          : tab === 'portfolio'
            ? `/v1/parent/children/${encodeURIComponent(selectedChildId)}/cbc-portfolio`
            : `/v1/parent/children/${encodeURIComponent(selectedChildId)}/assignments`;

      const res = await apiFetch<V2Paginated<V2StudentAssignmentItem>>(
        `${basePath}?${params.toString()}`
      );
      setItems(res.items ?? []);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load coursework.');
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [mode, selectedChildId, academicsRestricted, tab, categoryFilter, statusFilter, holidayOnly, notify]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  const stats = useMemo(() => {
    let pending = 0;
    let submitted = 0;
    let reviewed = 0;
    let overdue = 0;
    const nowMs = Date.now();
    for (const row of items) {
      const st = row.submission?.status ?? 'pending';
      if (st === 'pending' || st === 'returned') {
        pending += 1;
        if (Date.parse(row.assignment.dueAt) < nowMs) overdue += 1;
      } else if (st === 'submitted') {
        submitted += 1;
      } else {
        reviewed += 1;
      }
    }
    return { total: items.length, pending, submitted, reviewed, overdue };
  }, [items]);

  const handleDownload = async (
    type: 'assignment' | 'submission',
    att: V2AssignmentAttachment | V2SubmissionAttachment
  ) => {
    try {
      const res = await requestAttachmentDownload(type, att.id);
      if (res.isLocalPreview) {
        notify('success', `Signed download link ready for "${res.fileName}" (preview storage host).`);
        return;
      }
      const a = document.createElement('a');
      a.href = res.downloadUrl;
      a.download = res.fileName;
      a.rel = 'noopener noreferrer';
      a.target = '_blank';
      a.click();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to download attachment.');
    }
  };

  const handleMarkComplete = async (item: V2StudentAssignmentItem) => {
    setCompletingId(item.assignment.id);
    try {
      await apiFetch(`/v1/student/assignments/${encodeURIComponent(item.assignment.id)}/complete`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      notify('success', `Marked "${item.assignment.title}" as complete.`);
      void loadItems();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to mark complete.');
    } finally {
      setCompletingId(null);
    }
  };

  const openSubmitModal = (item: V2StudentAssignmentItem) => {
    setSubmitTarget(item);
    setTextResponse(item.submission?.textResponse ?? '');
    setQueuedFiles([]);
  };

  const handleSubmitDigital = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!submitTarget) return;
    if (!textResponse.trim() && queuedFiles.length === 0) {
      notify('error', 'Enter a written response or attach at least one file.');
      return;
    }
    setSubmitting(true);
    try {
      const uploadedAttachments: AttachmentUploadMetadata[] = [];
      for (const file of queuedFiles) {
        const { metadata } = await presignAndUploadFile({
          context: 'submission',
          targetId: submitTarget.assignment.id,
          file,
        });
        uploadedAttachments.push(metadata);
      }

      await apiFetch(
        `/v1/student/assignments/${encodeURIComponent(submitTarget.assignment.id)}/submit`,
        {
          method: 'POST',
          body: JSON.stringify({
            textResponse: textResponse.trim() || null,
            attachments: uploadedAttachments,
          }),
        }
      );
      notify('success', `Submitted "${submitTarget.assignment.title}".`);
      setSubmitTarget(null);
      void loadItems();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to submit assignment.');
    } finally {
      setSubmitting(false);
    }
  };

  if (mode === 'parent' && childrenLoaded && children.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-12 text-center space-y-2">
        <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
          No linked students found
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Contact the school administration to link your parent account to your child’s profile.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Child selector (parent mode, unless forced from parent portal) */}
      {mode === 'parent' && !forcedChildId && children.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {children.map((child) => {
            const active = child.id === selectedChildId;
            return (
              <button
                key={child.id}
                type="button"
                onClick={() => setSelectedChildId(child.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#228B22] border-[#228B22] text-white'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {child.fullName}
                <span className={`ml-1.5 font-mono text-[11px] ${active ? 'text-white/80' : 'text-slate-400'}`}>
                  {child.gradeLevel}{child.stream ? ` ${child.stream}` : ''}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {academicsRestricted ? (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-6 text-center max-w-xl mx-auto">
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Academic Access Restricted
          </p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            Your guardian link for {activeChild?.fullName} does not have permission to view assignments or academic results. Contact the school office to enable academic access.
          </p>
        </div>
      ) : (
        <>

      {/* Summary Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 px-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {tab === 'portfolio' ? 'Portfolio Items' : 'Total Tasks'}
          </p>
          <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {stats.total}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Pending / Returned</p>
          <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-amber-700 dark:text-amber-400">
            {stats.pending}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Submitted</p>
          <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-sky-700 dark:text-sky-400">
            {stats.submitted}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Reviewed / Overdue</p>
          <p className="mt-1 text-2xl font-semibold font-mono tabular-nums">
            <span className="text-[#1B6E1B] dark:text-[#4ade80]">{stats.reviewed}</span>
            {stats.overdue > 0 && (
              <span className="text-red-600 dark:text-red-400 text-base font-medium ml-2">
                ({stats.overdue} overdue)
              </span>
            )}
          </p>
        </div>
      </div>

      {/* Tabs & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
          <button
            type="button"
            onClick={() => setTab('coursework')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'coursework'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Active Coursework
          </button>
          <button
            type="button"
            onClick={() => setTab('portfolio')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'portfolio'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            CBC Portfolio
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | V2AssignmentCategory)}
            className="h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
          >
            <option value="all">All Categories</option>
            {(Object.keys(CATEGORY_LABELS) as V2AssignmentCategory[]).map((k) => (
              <option key={k} value={k}>
                {CATEGORY_LABELS[k]}
              </option>
            ))}
          </select>
          {tab === 'coursework' && (
            <select
              aria-label="Filter submission status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | V2SubmissionStatus)}
              className="h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
            >
              <option value="all">All Statuses</option>
              {(Object.keys(SUBMISSION_STATUS_LABELS) as V2SubmissionStatus[]).map((k) => (
                <option key={k} value={k}>
                  {SUBMISSION_STATUS_LABELS[k]}
                </option>
              ))}
            </select>
          )}
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={holidayOnly}
              onChange={(e) => setHolidayOnly(e.target.checked)}
              className="rounded border-slate-300 text-[#228B22]"
            />
            Holiday work only
          </label>
        </div>
      </div>

      {/* Assignment Cards List */}
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-12 text-center space-y-1.5">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            {tab === 'portfolio'
              ? 'No CBC portfolio evidence yet'
              : 'No published assignments match your filter'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {tab === 'portfolio'
              ? 'Completed CBC activities and portfolio projects will appear here with rubric feedback.'
              : 'Published homework, projects, and holiday tasks will appear here automatically.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((row) => {
            const a = row.assignment;
            const sub = row.submission;
            const st: V2SubmissionStatus = sub?.status ?? 'pending';
            const overdue =
              (st === 'pending' || st === 'returned') && Date.parse(a.dueAt) < Date.now();
            const canSubmitDigital =
              mode === 'student' &&
              a.submissionMode === 'digital' &&
              a.status === 'published' &&
              (st === 'pending' || st === 'returned' || st === 'submitted');
            const canComplete =
              mode === 'student' &&
              a.submissionMode === 'no_submission' &&
              a.status === 'published' &&
              st === 'pending';

            return (
              <article
                key={a.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      {a.title}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                      <span>{a.subjectName ?? 'General'}</span>
                      <span aria-hidden="true">·</span>
                      <span>{CATEGORY_LABELS[a.category]}</span>
                      <span aria-hidden="true">·</span>
                      <span>{SUBMISSION_MODE_SHORT[a.submissionMode]}</span>
                      <span aria-hidden="true">·</span>
                      <span>{EVALUATION_MODE_LABELS[a.evaluationMode]}</span>
                      {a.isCbcPortfolio && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#1B6E1B] dark:text-[#4ade80]">CBC Portfolio</span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="text-right text-xs shrink-0 space-y-0.5">
                    <p className={submissionStatusTextColor(st)}>
                      {SUBMISSION_STATUS_LABELS[st]}
                      {sub?.isLate && !sub.lateWaived ? ' (Late)' : ''}
                    </p>
                    <p
                      className={`font-mono tabular-nums ${
                        overdue
                          ? 'text-red-600 dark:text-red-400 font-medium'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Due {formatEatDateTime(a.dueAt)}
                    </p>
                  </div>
                </div>

                {a.instructions && (
                  <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                    {a.instructions}
                  </p>
                )}

                {/* Teacher Attachments */}
                {a.attachments && a.attachments.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                    <span className="text-slate-500 dark:text-slate-400">Handouts:</span>
                    {a.attachments.map((att) => (
                      <button
                        key={att.id}
                        type="button"
                        onClick={() => void handleDownload('assignment', att)}
                        className="inline-flex items-center gap-1 text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                      >
                        <Paperclip className="w-3.5 h-3.5" />
                        <span>{att.fileName}</span>
                        <Download className="w-3 h-3" />
                      </button>
                    ))}
                  </div>
                )}

                {/* Submission / Teacher Feedback summary */}
                {sub && (sub.textResponse || sub.teacherFeedback || sub.score !== null || sub.rubricRating || (sub.attachments && sub.attachments.length > 0)) && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
                    {sub.textResponse && (
                      <p className="text-slate-700 dark:text-slate-300">
                        <span className="font-medium text-slate-900 dark:text-slate-100">Submitted response:</span>{' '}
                        {sub.textResponse}
                      </p>
                    )}
                    {sub.attachments && sub.attachments.length > 0 && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                        <span className="text-slate-500 dark:text-slate-400">Uploaded work:</span>
                        {sub.attachments.map((att) => (
                          <button
                            key={att.id}
                            type="button"
                            onClick={() => void handleDownload('submission', att)}
                            className="inline-flex items-center gap-1 text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                          >
                            <Paperclip className="w-3.5 h-3.5" />
                            <span>{att.fileName}</span>
                            <Download className="w-3 h-3" />
                          </button>
                        ))}
                      </div>
                    )}
                    {(sub.score !== null || sub.rubricRating || sub.teacherFeedback) && (
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-slate-700 dark:text-slate-300">
                        {sub.score !== null && (
                          <span className="font-mono tabular-nums font-semibold text-[#1B6E1B] dark:text-[#4ade80]">
                            Score: {sub.score}{a.maxScore ? ` / ${a.maxScore}` : ''}
                          </span>
                        )}
                        {sub.rubricRating && (
                          <span className="font-semibold text-[#1B6E1B] dark:text-[#4ade80]">
                            Rubric: {sub.rubricRating}
                          </span>
                        )}
                        {sub.teacherFeedback && (
                          <span>Feedback: {sub.teacherFeedback}</span>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Student action buttons */}
                {(canSubmitDigital || canComplete) && (
                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    {canComplete && (
                      <button
                        type="button"
                        disabled={completingId === a.id}
                        onClick={() => void handleMarkComplete(row)}
                        className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {completingId === a.id ? 'Saving…' : 'Mark Complete'}
                      </button>
                    )}
                    {canSubmitDigital && (
                      <button
                        type="button"
                        onClick={() => openSubmitModal(row)}
                        className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white"
                      >
                        <Send className="w-3.5 h-3.5" />
                        {sub?.submittedAt ? 'Update Submission' : 'Submit Work'}
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Digital Submission Modal */}
      <FormModal
        open={Boolean(submitTarget)}
        title={submitTarget ? `Submit · ${submitTarget.assignment.title}` : 'Submit Work'}
        subtitle={
          submitTarget
            ? `${submitTarget.assignment.subjectName ?? ''} · Due ${formatEatDateTime(submitTarget.assignment.dueAt)}`
            : undefined
        }
        maxWidthClass="max-w-xl"
        busy={submitting}
        onClose={() => setSubmitTarget(null)}
      >
        <form onSubmit={handleSubmitDigital} className="space-y-4">
          <div>
            <FormFieldLabel htmlFor="stu-response" label="Written response / notes" optional />
            <textarea
              id="stu-response"
              rows={5}
              maxLength={20000}
              value={textResponse}
              onChange={(e) => setTextResponse(e.target.value)}
              placeholder="Write your answer, reflection, or notes for your teacher…"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <FormFieldLabel label="Attach files (PDF, DOCX, JPEG, PNG, WebP)" optional />
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={UPLOAD_ACCEPT_ATTR}
                onChange={(e) => {
                  const picked = Array.from(e.target.files ?? []);
                  if (picked.length > 0) setQueuedFiles((prev) => [...prev, ...picked]);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Upload className="w-3.5 h-3.5" />
                Choose files
              </button>
            </div>
            {queuedFiles.length > 0 && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                {queuedFiles.map((file, idx) => (
                  <div key={`${file.name}-${idx}`} className="flex items-center justify-between px-3 py-2 text-xs">
                    <span className="inline-flex items-center gap-2 min-w-0 truncate">
                      <Paperclip className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{file.name}</span>
                      <span className="font-mono text-slate-400 shrink-0">
                        {formatFileSize(file.size)}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setQueuedFiles((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setSubmitTarget(null)}
              className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {submitting ? 'Submitting…' : 'Submit Assignment'}
            </button>
          </div>
        </form>
      </FormModal>
        </>
      )}
    </div>
  );
}
