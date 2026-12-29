import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileEdit,
  History,
  Lock,
  Paperclip,
  Send,
  Upload,
  UserCheck,
} from 'lucide-react';
import type { StaffProfileRecord } from '@shared/types.ts';
import { FormFieldLabel } from '../../FormFieldLabel.tsx';
import { FormModal } from '../../FormModal.tsx';
import { useToast } from '../../ToastProvider.tsx';
import { apiFetch } from '../../../lib/api.ts';
import {
  AUDIT_ACTION_LABELS,
  CATEGORY_LABELS,
  EVALUATION_MODE_LABELS,
  STATUS_LABELS,
  SUBMISSION_MODE_LABELS,
  UPLOAD_ACCEPT_ATTR,
  formatEatDateTime,
  formatFileSize,
  presignAndUploadFile,
  requestAttachmentDownload,
  statusTextColor,
  type V2AssignmentAttachment,
  type V2AssignmentRecord,
  type V2AuditLogEntry,
  type V2Paginated,
} from './assignmentsApi.ts';

export interface AssignmentDetailDrawerProps {
  open: boolean;
  assignment: V2AssignmentRecord | null;
  staff: StaffProfileRecord[];
  canReassign: boolean;
  canEdit: boolean;
  maxUploadSizeMb: number;
  onClose: () => void;
  onOpenSubmissions: (a: V2AssignmentRecord) => void;
  onEdit: (a: V2AssignmentRecord) => void;
  onMutated: () => void;
}

type DetailTab = 'overview' | 'audit';

export function AssignmentDetailDrawer({
  open,
  assignment,
  staff,
  canReassign,
  canEdit,
  maxUploadSizeMb,
  onClose,
  onOpenSubmissions,
  onEdit,
  onMutated,
}: AssignmentDetailDrawerProps) {
  const { notify } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [tab, setTab] = useState<DetailTab>('overview');
  const [detail, setDetail] = useState<V2AssignmentRecord | null>(null);
  const [attachments, setAttachments] = useState<V2AssignmentAttachment[]>([]);
  const [auditLogs, setAuditLogs] = useState<V2AuditLogEntry[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [reassignOpen, setReassignOpen] = useState(false);
  const [newTeacherUserId, setNewTeacherUserId] = useState('');
  const [reassignReason, setReassignReason] = useState('');

  const assignmentId = assignment?.id ?? '';

  const loadDetail = useCallback(async () => {
    if (!assignmentId) return;
    setLoadingDetail(true);
    try {
      const res = await apiFetch<{ assignment: V2AssignmentRecord }>(`/v1/assignments/${encodeURIComponent(assignmentId)}`);
      setDetail(res.assignment);
      setAttachments(res.assignment.attachments ?? []);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load assignment details.');
    } finally {
      setLoadingDetail(false);
    }
  }, [assignmentId, notify]);

  const loadAuditLogs = useCallback(async () => {
    if (!assignmentId) return;
    setLoadingAudit(true);
    try {
      const res = await apiFetch<V2Paginated<V2AuditLogEntry>>(
        `/v1/assignments/${encodeURIComponent(assignmentId)}/audit-logs?limit=100`
      );
      setAuditLogs(res.items ?? []);
    } catch {
      setAuditLogs([]);
    } finally {
      setLoadingAudit(false);
    }
  }, [assignmentId]);

  useEffect(() => {
    if (!open || !assignmentId) return;
    setTab('overview');
    setReassignOpen(false);
    setReassignReason('');
    setNewTeacherUserId('');
    setDetail(assignment);
    setAttachments(assignment?.attachments ?? []);
    void loadDetail();
    void loadAuditLogs();
  }, [open, assignmentId, loadDetail, loadAuditLogs]);

  const active = detail ?? assignment;
  const teacherOptions = staff.filter((s) => Boolean(s.userId) && s.status === 'ACTIVE');

  const handlePublish = async () => {
    if (!active) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ assignment: V2AssignmentRecord; submissionsCreated: number }>(
        `/v1/assignments/${encodeURIComponent(active.id)}/publish`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setDetail(res.assignment);
      notify('success', `Published to ${res.submissionsCreated} enrolled learners.`);
      onMutated();
      void loadAuditLogs();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to publish assignment.');
    } finally {
      setBusy(false);
    }
  };

  const handleClose = async () => {
    if (!active) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ assignment: V2AssignmentRecord }>(
        `/v1/assignments/${encodeURIComponent(active.id)}/close`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setDetail(res.assignment);
      notify('success', 'Assignment closed. Submissions are now locked.');
      onMutated();
      void loadAuditLogs();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to close assignment.');
    } finally {
      setBusy(false);
    }
  };

  const handleReassignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active) return;
    if (!newTeacherUserId || reassignReason.trim().length < 3) {
      notify('error', 'Select a cover teacher and enter a brief reason (min 3 characters).');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{ assignment: V2AssignmentRecord }>(
        `/v1/assignments/${encodeURIComponent(active.id)}/reassign`,
        {
          method: 'POST',
          body: JSON.stringify({
            newTeacherId: newTeacherUserId,
            reason: reassignReason.trim(),
          }),
        }
      );
      setDetail(res.assignment);
      setReassignOpen(false);
      setReassignReason('');
      notify('success', 'Cover teacher reassigned and logged in audit trail.');
      onMutated();
      void loadAuditLogs();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to reassign assignment.');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!active) return;
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    setUploading(true);
    try {
      for (const file of files) {
        const { metadata, uploadedToExternalStorage } = await presignAndUploadFile({
          context: 'assignment',
          targetId: active.id,
          file,
        });
        await apiFetch(`/v1/assignments/${encodeURIComponent(active.id)}/attachments`, {
          method: 'POST',
          body: JSON.stringify(metadata),
        });
        if (!uploadedToExternalStorage) {
          notify('success', `Attached "${metadata.fileName}" metadata (object storage runs in preview mode).`);
        } else {
          notify('success', `Uploaded "${metadata.fileName}".`);
        }
      }
      await loadDetail();
      onMutated();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to attach file.');
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (attachment: V2AssignmentAttachment) => {
    try {
      const res = await requestAttachmentDownload('assignment', attachment.id);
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
      notify('error', err instanceof Error ? err.message : 'Unable to download attachment.');
    }
  };

  if (!active) return null;
  const counts = active.submissionCounts;
  const doneCount = counts.submitted + counts.completed + counts.reviewed;
  const progressPct = counts.total > 0 ? Math.min(100, Math.round((doneCount / counts.total) * 100)) : 0;

  return (
    <FormModal
      open={open}
      title={active.title}
      subtitle={`${CATEGORY_LABELS[active.category]} · ${active.subjectName ?? 'Subject'} · ${active.classSectionName ?? 'Class'}`}
      maxWidthClass="max-w-3xl"
      busy={busy}
      onClose={onClose}
    >
      <div className="space-y-5">
        {/* Segmented tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => setTab('overview')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === 'overview'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => setTab('audit')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === 'audit'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Audit Trail ({auditLogs.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {active.status !== 'draft' && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSubmissions(active);
                }}
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white whitespace-nowrap"
              >
                <ClipboardCheck className="w-3.5 h-3.5" />
                Review Submissions
              </button>
            )}
            {canEdit && active.status === 'draft' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePublish()}
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                Publish
              </button>
            )}
            {canEdit && active.status !== 'closed' && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEdit(active);
                }}
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <FileEdit className="w-3.5 h-3.5" />
                Edit
              </button>
            )}
            {canEdit && active.status === 'published' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleClose()}
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                <Lock className="w-3.5 h-3.5" />
                Close
              </button>
            )}
          </div>
        </div>

        {tab === 'overview' ? (
          <div className="space-y-5">
            {/* Key Metadata Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-3 border-y border-slate-100 dark:border-slate-800 text-xs">
              <div>
                <p className="text-slate-500 dark:text-slate-400">Status</p>
                <p className={`mt-0.5 ${statusTextColor(active.status)}`}>
                  {STATUS_LABELS[active.status]}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Due (EAT)</p>
                <p className="mt-0.5 font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {formatEatDateTime(active.dueAt)}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Submission Mode</p>
                <p className="mt-0.5 text-slate-900 dark:text-slate-100">
                  {SUBMISSION_MODE_LABELS[active.submissionMode]}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Evaluation</p>
                <p className="mt-0.5 text-slate-900 dark:text-slate-100">
                  {EVALUATION_MODE_LABELS[active.evaluationMode]}
                  {active.evaluationMode === 'scored' && active.maxScore !== null
                    ? ` · ${active.maxScore} pts`
                    : ''}
                </p>
              </div>
            </div>

            {/* Submission progress bar */}
            {active.status !== 'draft' && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    Submission Progress
                  </span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {doneCount}/{counts.total} done ({progressPct}%) · {counts.reviewed} reviewed · {counts.pending} pending
                    {counts.returned > 0 ? ` · ${counts.returned} returned` : ''}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#228B22] transition-all"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            )}

            {/* Teacher Ownership & Cover Reassignment */}
            <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-y border-slate-100 dark:border-slate-800 text-xs">
              <div className="space-y-0.5">
                <p className="text-slate-600 dark:text-slate-300">
                  Owner: <span className="font-medium text-slate-900 dark:text-slate-100">{active.createdByTeacherName ?? 'Teacher'}</span>
                  {active.coveredByTeacherName && (
                    <>
                      <span className="mx-1.5 text-slate-400">·</span>
                      Cover: <span className="font-medium text-[#1B6E1B] dark:text-[#4ade80]">{active.coveredByTeacherName}</span>
                    </>
                  )}
                </p>
                <p className="text-slate-500 dark:text-slate-400">
                  Term: {active.academicTermName ?? '—'}
                  {active.campusName ? ` · ${active.campusName}` : ''}
                  {active.isCbcPortfolio ? ' · Included in CBC Portfolio' : ''}
                  {active.allowLate ? ' · Late allowed' : ' · Strict deadline'}
                </p>
              </div>
              {canReassign && (
                <button
                  type="button"
                  onClick={() => setReassignOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  {reassignOpen ? 'Cancel Cover' : 'Assign Cover Teacher'}
                </button>
              )}
            </div>

            {reassignOpen && (
              <form
                onSubmit={handleReassignSubmit}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <FormFieldLabel htmlFor="reassign-teacher" label="Cover teacher" required />
                    <select
                      id="reassign-teacher"
                      required
                      value={newTeacherUserId}
                      onChange={(e) => setNewTeacherUserId(e.target.value)}
                      className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    >
                      <option value="">Select staff member…</option>
                      {teacherOptions.map((t) => (
                        <option key={t.userId!} value={t.userId!}>
                          {t.fullName} ({t.designation})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <FormFieldLabel htmlFor="reassign-reason" label="Reason" required />
                    <input
                      id="reassign-reason"
                      type="text"
                      required
                      minLength={3}
                      maxLength={500}
                      value={reassignReason}
                      onChange={(e) => setReassignReason(e.target.value)}
                      placeholder="e.g. Teacher on medical leave this week"
                      className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Confirm Reassignment
                  </button>
                </div>
              </form>
            )}

            {/* Instructions */}
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">Instructions</p>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                {active.instructions || 'No additional instructions provided.'}
              </p>
            </div>

            {/* Rubric levels */}
            {active.evaluationMode === 'rubric' && active.rubricJson && active.rubricJson.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">CBC Rubric Criteria</p>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                  {active.rubricJson.map((lvl) => (
                    <div key={lvl.code} className="px-3.5 py-2.5 flex items-start gap-3 text-xs">
                      <span className="font-mono font-semibold text-[#1B6E1B] dark:text-[#4ade80] w-10 shrink-0">
                        {lvl.code}
                      </span>
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{lvl.label}</p>
                        {lvl.description && (
                          <p className="text-slate-500 dark:text-slate-400 mt-0.5">{lvl.description}</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Attachments */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Attachments ({attachments.length})
                </p>
                {canEdit && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept={UPLOAD_ACCEPT_ATTR}
                      onChange={(e) => void handleUploadAttachment(e)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 h-7 px-2.5 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Upload className="w-3 h-3" />
                      {uploading ? 'Attaching…' : `Attach file (max ${maxUploadSizeMb} MB)`}
                    </button>
                  </>
                )}
              </div>
              {loadingDetail && attachments.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">Loading attachments…</p>
              ) : attachments.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">No files attached to this assignment.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                  {attachments.map((att) => (
                    <div key={att.id} className="px-3 py-2 flex items-center justify-between gap-3 text-xs">
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <Paperclip className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate text-slate-800 dark:text-slate-200">{att.fileName}</span>
                        <span className="font-mono tabular-nums text-slate-400 shrink-0">
                          {formatFileSize(att.sizeBytes)}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDownload(att)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline shrink-0"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[420px] overflow-y-auto">
            {loadingAudit ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">Loading audit trail…</p>
            ) : auditLogs.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                No audit events recorded for this assignment yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                {auditLogs.map((log) => (
                  <div key={log.id} className="px-3.5 py-3 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        {AUDIT_ACTION_LABELS[log.action]}
                      </p>
                      <p className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                        {formatEatDateTime(log.createdAt)}
                      </p>
                    </div>
                    <p className="text-slate-600 dark:text-slate-400">
                      By {log.actorName ?? log.actorUserId} · {log.actorRole.replace('_', ' ')}
                    </p>
                    {log.reason && (
                      <p className="text-slate-700 dark:text-slate-300">Reason: {log.reason}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </FormModal>
  );
}
