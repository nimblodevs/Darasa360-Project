import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Landmark, XCircle } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { useToast } from '../ToastProvider.tsx';

interface BankChangeRequestRow {
  id: string;
  staffNumber: string;
  staffName: string;
  paymentChannel: 'BANK' | 'MPESA';
  bankCode: string | null;
  bankName: string | null;
  bankBranchCode: string | null;
  bankAccountMasked: string | null;
  mpesaPhoneMasked: string | null;
  previousChannel: 'BANK' | 'MPESA' | null;
  previousAccountMasked: string | null;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewedByName: string | null;
  reviewNote: string | null;
  createdAt: string;
}

export function BankChangeRequestsPanel({
  canApprove,
  onApproved,
}: {
  canApprove: boolean;
  onApproved?: () => void;
}) {
  const { notify } = useToast();
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('PENDING');
  const [requests, setRequests] = useState<BankChangeRequestRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notesById, setNotesById] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = statusFilter === 'ALL' ? '' : `?status=${statusFilter}`;
      const res = await apiFetch<{ requests: BankChangeRequestRow[] }>(
        `/v1/payroll/bank-change-requests${qs}`
      );
      setRequests(res.requests ?? []);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load bank update requests.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleReview = async (id: string, decision: 'APPROVE' | 'REJECT') => {
    setBusyId(id);
    try {
      await apiFetch(`/v1/payroll/bank-change-requests/${encodeURIComponent(id)}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          reviewNote: notesById[id]?.trim() || undefined,
        }),
      });
      notify('success', `Bank update request ${decision === 'APPROVE' ? 'approved' : 'rejected'}.`);
      await load();
      if (decision === 'APPROVE' && onApproved) onApproved();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to review request.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden mt-5">
      <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Landmark className="h-4 w-4 text-[#228B22]" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Staff Bank & M-Pesa Update Requests
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Maker-checker queue for self-service payout account changes (account numbers encrypted & masked).
            </p>
          </div>
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
        >
          <option value="PENDING">Pending</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
          <option value="ALL">All</option>
        </select>
      </div>

      {loading ? (
        <div className="p-6 text-center text-xs text-slate-500">Loading requests...</div>
      ) : requests.length === 0 ? (
        <div className="p-6 text-center text-xs text-slate-500">No bank update requests matching this filter.</div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {requests.map((r) => (
            <div key={r.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900 dark:text-white">{r.staffName}</span>
                  <span className="text-slate-500">({r.staffNumber})</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                      r.status === 'APPROVED'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : r.status === 'REJECTED'
                          ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300'
                          : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300'
                    }`}
                  >
                    {r.status}
                  </span>
                </div>
                <div className="text-slate-600 dark:text-slate-300">
                  From <span className="font-medium">{r.previousChannel ? `${r.previousChannel} ${r.previousAccountMasked ?? ''}` : 'Unset'}</span>
                  {' → '}
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {r.paymentChannel === 'MPESA'
                      ? `M-Pesa ${r.mpesaPhoneMasked}`
                      : `${r.bankName || r.bankCode || 'Bank'}${r.bankCode || r.bankBranchCode ? ` (${r.bankCode ?? '—'} / ${r.bankBranchCode ?? '—'})` : ''} · ${r.bankAccountMasked}`}
                  </span>
                </div>
                <div className="text-slate-500">Reason: {r.reason}</div>
              </div>

              {canApprove && r.status === 'PENDING' ? (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <input
                    type="text"
                    placeholder="Optional note..."
                    value={notesById[r.id] ?? ''}
                    onChange={(e) => setNotesById((prev) => ({ ...prev, [r.id]: e.target.value }))}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs w-44"
                  />
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() => void handleReview(r.id, 'APPROVE')}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() => void handleReview(r.id, 'REJECT')}
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Reject
                  </button>
                </div>
              ) : r.reviewedByName ? (
                <div className="text-[11px] text-slate-500">
                  Reviewed by {r.reviewedByName}
                  {r.reviewNote ? ` · "${r.reviewNote}"` : ''}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
