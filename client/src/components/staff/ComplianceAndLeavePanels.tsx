import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { apiFetch, apiFetchBlob, downloadBlob } from '../../lib/api.ts';
import { useToast } from '../ToastProvider.tsx';

interface ComplianceAlertRow {
  id: string;
  staffId: string;
  staffNumber: string;
  staffName: string;
  designation: string;
  campusName?: string;
  itemType: string;
  label: string;
  dueDate: string;
  daysRemaining: number;
  severity: 'EXPIRED' | 'EXPIRING_SOON';
}

interface StaffLeaveRequestRow {
  id: string;
  staffNumber: string;
  staffName: string;
  campusName?: string;
  category: string;
  startDate: string;
  endDate: string;
  daysCount: number;
  isHalfDay?: boolean;
  workingDaysBasis?: 'MON_FRI' | 'MON_SAT';
  chargeableLeaveDays?: number;
  weekendDaysExcluded?: number;
  publicHolidaysExcluded?: number;
  paidDaysPortion?: number;
  halfPayDaysPortion?: number;
  unpaidDaysPortion?: number;
  effectiveUnpaidLeaveDays?: number;
  payrollDeductedInRunId?: string | null;
  reason: string;
  hasAttachment: boolean;
  attachmentName: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  reviewedByName: string | null;
  reviewNote: string | null;
  createdAt: string;
}

export function ComplianceAlertsPanel({
  schoolId,
  canManage,
}: {
  schoolId: string;
  canManage: boolean;
}) {
  const { notify } = useToast();
  const [windowDays, setWindowDays] = useState(30);
  const [alerts, setAlerts] = useState<ComplianceAlertRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    try {
      const res = await apiFetch<{ alerts: ComplianceAlertRow[] }>(
        `/schools/${encodeURIComponent(schoolId)}/staff/compliance-alerts?days=${windowDays}`
      );
      setAlerts(res.alerts ?? []);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load compliance alerts.');
    } finally {
      setLoading(false);
    }
  }, [schoolId, windowDays, notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRunScan = async () => {
    if (!schoolId) return;
    setScanning(true);
    try {
      const res = await apiFetch<{ alertsCount: number; scannedStaffCount: number }>(
        `/schools/${encodeURIComponent(schoolId)}/staff/compliance-alerts/run?days=${windowDays}`,
        { method: 'POST' }
      );
      notify(
        'success',
        `Scanned ${res.scannedStaffCount} active staff record(s): ${res.alertsCount} alert(s) found.`
      );
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to run compliance scan.');
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-amber-600" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Compliance Expiry Alerts
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Monitors Good Conduct, TSC Certificates, Work Permits, Contract End & Probation End dates.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={windowDays}
            onChange={(e) => setWindowDays(Number(e.target.value))}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
          >
            <option value={30}>Next 30 days</option>
            <option value={60}>Next 60 days</option>
            <option value={90}>Next 90 days</option>
          </select>
          {canManage && (
            <button
              type="button"
              disabled={scanning}
              onClick={() => void handleRunScan()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white transition"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
              {scanning ? 'Scanning...' : 'Scan Now'}
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="p-8 text-center text-xs text-slate-500">Checking compliance expiries...</div>
      ) : alerts.length === 0 ? (
        <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          <CheckCircle2 className="h-7 w-7 text-emerald-500 mx-auto mb-2" />
          No expired or expiring compliance items within the next {windowDays} days.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-4 py-2.5 font-medium">Staff Member</th>
                <th className="px-4 py-2.5 font-medium">Campus</th>
                <th className="px-4 py-2.5 font-medium">Compliance Item</th>
                <th className="px-4 py-2.5 font-medium">Due Date</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {alerts.map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900 dark:text-white">{a.staffName}</div>
                    <div className="text-[11px] text-slate-500">
                      {a.staffNumber} · {a.designation}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{a.campusName || '—'}</td>
                  <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-200">{a.label}</td>
                  <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{a.dueDate}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                        a.severity === 'EXPIRED'
                          ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800'
                          : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
                      }`}
                    >
                      <AlertTriangle className="h-3 w-3" />
                      {a.daysRemaining < 0
                        ? `Expired ${Math.abs(a.daysRemaining)}d ago`
                        : `Due in ${a.daysRemaining}d`}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function StaffLeaveQueuePanel({
  schoolId,
  canManage,
}: {
  schoolId: string;
  canManage: boolean;
}) {
  const { notify } = useToast();
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('PENDING');
  const [requests, setRequests] = useState<StaffLeaveRequestRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notesById, setNotesById] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    try {
      const qs = statusFilter === 'ALL' ? '' : `?status=${statusFilter}`;
      const res = await apiFetch<{ requests: StaffLeaveRequestRow[] }>(
        `/schools/${encodeURIComponent(schoolId)}/staff/leave-requests${qs}`
      );
      setRequests(res.requests ?? []);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load staff leave requests.');
    } finally {
      setLoading(false);
    }
  }, [schoolId, statusFilter, notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleReview = async (reqId: string, decision: 'APPROVE' | 'REJECT') => {
    setBusyId(reqId);
    try {
      await apiFetch(
        `/schools/${encodeURIComponent(schoolId)}/staff/leave-requests/${encodeURIComponent(reqId)}/review`,
        {
          method: 'POST',
          body: JSON.stringify({
            decision,
            reviewNote: notesById[reqId]?.trim() || undefined,
          }),
        }
      );
      notify('success', `Leave request ${decision === 'APPROVE' ? 'approved' : 'rejected'}.`);
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to review leave request.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDownloadNote = async (reqId: string, name: string) => {
    try {
      const { blob, filename } = await apiFetchBlob(
        `/staff/leave-requests/${encodeURIComponent(reqId)}/attachment`
      );
      downloadBlob(blob, filename ?? name);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to download attachment.');
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Staff Leave Requests Queue
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Review leave requests with Kenyan working-day exclusions and sick-off pay split calculations.
          </p>
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
        >
          <option value="PENDING">Pending</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
          <option value="ALL">All statuses</option>
        </select>
      </div>

      {loading ? (
        <div className="p-8 text-center text-xs text-slate-500">Loading leave requests...</div>
      ) : requests.length === 0 ? (
        <div className="p-8 text-center text-xs text-slate-500">No leave requests match this filter.</div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {requests.map((r) => (
            <div key={r.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900 dark:text-white">{r.staffName}</span>
                  <span className="text-slate-500">({r.staffNumber})</span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    {r.category}
                  </span>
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
                  {r.payrollDeductedInRunId && (
                    <span className="text-[11px] font-semibold text-[#1B6E1B] dark:text-[#4ade80]">
                      · Synced to Payroll Run
                    </span>
                  )}
                </div>
                <div className="text-slate-500">
                  {r.startDate} to {r.endDate} ({r.chargeableLeaveDays ?? r.daysCount} working day{(r.chargeableLeaveDays ?? r.daysCount) === 1 ? '' : 's'}
                  {r.isHalfDay ? ' · Half-day' : ''})
                  {((r.weekendDaysExcluded ?? 0) > 0 || (r.publicHolidaysExcluded ?? 0) > 0)
                    ? ` · Excluded: ${r.weekendDaysExcluded ?? 0} wknd, ${r.publicHolidaysExcluded ?? 0} holiday`
                    : ''}
                  {' · '}{r.campusName || 'Campus'}
                </div>
                {((r.halfPayDaysPortion ?? 0) > 0 || (r.unpaidDaysPortion ?? 0) > 0) && (
                  <div className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    Pay Split: {r.paidDaysPortion ?? 0}d Full · {r.halfPayDaysPortion ?? 0}d Half · {r.unpaidDaysPortion ?? 0}d Unpaid (Payroll Unpaid Eq: {r.effectiveUnpaidLeaveDays ?? 0}d)
                  </div>
                )}
                <div className="text-slate-700 dark:text-slate-300">{r.reason}</div>
                {r.hasAttachment && (
                  <button
                    type="button"
                    onClick={() => void handleDownloadNote(r.id, r.attachmentName || 'medical-note.pdf')}
                    className="inline-flex items-center gap-1 text-[#228B22] hover:underline font-medium"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {r.attachmentName || 'Medical Note'}
                  </button>
                )}
              </div>

              {canManage && r.status === 'PENDING' ? (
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
                <div className="text-[11px] text-slate-500 text-right">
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
