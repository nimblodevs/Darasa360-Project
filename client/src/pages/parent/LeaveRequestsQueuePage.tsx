import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarCheck2, CheckCircle2, Clock, RefreshCw } from 'lucide-react';
import type { ParentLeaveRequestRecord, ParentLeaveStatus } from '@shared/types.ts';
import { AppShell } from '../../components/AppShell.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { InfoCard } from '../../components/InfoCard.tsx';
import { FormModal } from '../../components/FormModal.tsx';
import { FormFieldLabel } from '../../components/FormFieldLabel.tsx';
import { LoadingState } from '../../components/LoadingState.tsx';
import { useToast } from '../../components/ToastProvider.tsx';
import {
  acknowledgeStaffLeaveRequest,
  fetchStaffLeaveRequests,
  formatLeaveTypeLabel,
  getParentBadgeTone,
} from './parentApi.ts';

const INPUT_CLASS =
  'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]';

export function LeaveRequestsQueuePage() {
  const { notify } = useToast();

  const [loading, setLoading] = useState(true);
  const [requests, setRequests] = useState<ParentLeaveRequestRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | ParentLeaveStatus>('all');

  const [reviewTarget, setReviewTarget] = useState<ParentLeaveRequestRecord | null>(null);
  const [reviewStatus, setReviewStatus] = useState<'acknowledged' | 'approved' | 'rejected'>('approved');
  const [reviewNotes, setReviewNotes] = useState('');
  const [markExcused, setMarkExcused] = useState(true);
  const [reviewBusy, setReviewBusy] = useState(false);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchStaffLeaveRequests(
        statusFilter !== 'all' ? { status: statusFilter } : undefined
      );
      setRequests(res.leaveRequests);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load leave requests.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, notify]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const stats = useMemo(() => {
    const pending = requests.filter((r) => r.status === 'pending').length;
    const approved = requests.filter((r) => r.status === 'approved' || r.status === 'acknowledged').length;
    return { total: requests.length, pending, approved };
  }, [requests]);

  const openReview = (item: ParentLeaveRequestRecord) => {
    setReviewTarget(item);
    setReviewStatus(item.leaveType === 'sick_leave' ? 'approved' : 'acknowledged');
    setReviewNotes(item.reviewNotes ?? '');
    setMarkExcused(true);
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    setReviewBusy(true);
    try {
      const res = await acknowledgeStaffLeaveRequest(reviewTarget.id, {
        status: reviewStatus,
        reviewNotes: reviewNotes.trim() || null,
        markAttendanceExcused: reviewStatus !== 'rejected' ? markExcused : false,
      });
      notify(
        'success',
        `Leave request ${res.leaveRequest.status}.${
          res.excusedDaysCount > 0 ? ` Marked ${res.excusedDaysCount} day(s) Excused in attendance.` : ''
        }`
      );
      setReviewTarget(null);
      await loadRequests();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update leave request.');
    } finally {
      setReviewBusy(false);
    }
  };

  return (
    <AppShell title="Leave & Sick Notes Queue">
      <div className="space-y-6">
        <PageHeader
          eyebrow="Student Attendance & Pastoral Care"
          title="Parent Leave & Sick Notes Queue"
          subtitle="Acknowledge or approve sick notes and early-pickup requests, with optional automatic Excused attendance marking."
        />

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <InfoCard label="Total Requests" value={stats.total} icon={CalendarCheck2} />
          <InfoCard
            label="Pending Review"
            value={stats.pending}
            tone={stats.pending > 0 ? 'warning' : 'default'}
            icon={Clock}
          />
          <InfoCard
            label="Acknowledged / Approved"
            value={stats.approved}
            tone="positive"
            icon={CheckCircle2}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'pending', label: 'Pending' },
                { id: 'acknowledged', label: 'Acknowledged' },
                { id: 'approved', label: 'Approved' },
                { id: 'rejected', label: 'Rejected' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                  statusFilter === f.id
                    ? 'bg-[#228B22] border-[#228B22] text-white'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void loadRequests()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>

        {loading ? (
          <LoadingState label="Loading leave requests..." />
        ) : requests.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
            No leave requests found in your scope.
          </div>
        ) : (
          <div className="space-y-3">
            {requests.map((item) => (
              <article
                key={item.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-wrap items-start justify-between gap-4"
              >
                <div className="space-y-1.5 max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                      {item.studentName}
                    </span>
                    <span className="text-xs font-mono text-slate-500">
                      {item.admissionNumber} · {item.gradeLevel} · {item.campusName}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded border text-[11px] font-semibold capitalize ${getParentBadgeTone(
                        item.status
                      )}`}
                    >
                      {item.status}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500">
                    <strong>{formatLeaveTypeLabel(item.leaveType)}</strong> ·{' '}
                    <span className="font-mono">
                      {item.startDate} to {item.endDate}
                    </span>{' '}
                    · Submitted by {item.parentName}
                  </div>
                  <p className="text-sm text-slate-700 dark:text-slate-300">{item.reason}</p>
                  {item.reviewNotes && (
                    <p className="text-xs text-[#1B6E1B] dark:text-[#4ade80]">
                      Review note: {item.reviewNotes}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => openReview(item)}
                  className="px-3.5 py-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold"
                >
                  {item.status === 'pending' ? 'Review / Acknowledge' : 'Update Review'}
                </button>
              </article>
            ))}
          </div>
        )}
      </div>

      <FormModal
        open={Boolean(reviewTarget)}
        title={reviewTarget ? `Review Leave · ${reviewTarget.studentName}` : 'Review Leave'}
        subtitle={reviewTarget ? `${reviewTarget.startDate} to ${reviewTarget.endDate}` : undefined}
        busy={reviewBusy}
        onClose={() => setReviewTarget(null)}
      >
        <form onSubmit={handleSubmitReview} className="space-y-4">
          <div>
            <FormFieldLabel htmlFor="rv-status" label="Decision" required />
            <select
              id="rv-status"
              value={reviewStatus}
              onChange={(e) => setReviewStatus(e.target.value as 'acknowledged' | 'approved' | 'rejected')}
              className={INPUT_CLASS}
            >
              <option value="acknowledged">Acknowledge</option>
              <option value="approved">Approve Leave</option>
              <option value="rejected">Reject</option>
            </select>
          </div>
          <div>
            <FormFieldLabel htmlFor="rv-notes" label="Notes to Parent / Class Register" optional />
            <textarea
              id="rv-notes"
              rows={3}
              value={reviewNotes}
              onChange={(e) => setReviewNotes(e.target.value)}
              placeholder="e.g. Excused medical absence noted by class teacher."
              className={INPUT_CLASS}
            />
          </div>
          {reviewStatus !== 'rejected' && (
            <label className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs">
              <span>Automatically mark attendance as &ldquo;Excused&rdquo; for leave dates</span>
              <input
                type="checkbox"
                checked={markExcused}
                onChange={(e) => setMarkExcused(e.target.checked)}
              />
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setReviewTarget(null)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={reviewBusy}
              className="px-4 py-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-50"
            >
              {reviewBusy ? 'Saving…' : 'Confirm Decision'}
            </button>
          </div>
        </form>
      </FormModal>
    </AppShell>
  );
}
