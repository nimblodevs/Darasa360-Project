import React, { useCallback, useEffect, useState } from 'react';
import {
  Briefcase,
  CalendarCheck,
  CalendarPlus,
  CheckSquare,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Square,
  Trash2,
  UserMinus,
} from 'lucide-react';
import { FormModal } from '../FormModal.tsx';
import { useToast } from '../ToastProvider.tsx';
import { apiFetch } from '../../lib/api.ts';

export interface LeavePolicyRow {
  id: string;
  leaveType: string;
  name: string;
  annualEntitlementDays: number;
  accrualMethod: 'MONTHLY_ACCRUAL' | 'UPFRONT_ANNUAL' | 'SCHOOL_TERM_RECESS';
  maxCarryOverDays: number;
  isPaid: boolean;
  sickFullPayDays: number;
  sickHalfPayDays: number;
  requiresMedicalNoteAfterDays: number;
  excludeWeekendsAndPublicHolidays: boolean;
}

export interface PublicHolidayRow {
  id: string;
  holidayDate: string;
  name: string;
  isNationalKenya: boolean;
  isRecurring: boolean;
}

export interface LeaveTransactionRow {
  id: string;
  staffId: string;
  staffName?: string;
  staffNumber?: string;
  leaveYear: number;
  leaveType: string;
  transactionType: string;
  daysDelta: number;
  periodMonth: number | null;
  notes: string | null;
  createdAt: string;
}

export interface StaffContractRow {
  id: string;
  staffId: string;
  contractNumber: string;
  contractType: string;
  workingDaysBasis: 'MON_FRI' | 'MON_SAT';
  leaveScheme: 'ACCRUAL_21_DAYS' | 'SCHOOL_TERM_RECESS';
  jobTitle: string;
  department: string | null;
  basicSalaryCents: number | null;
  startDate: string;
  endDate: string | null;
  probationEndDate: string | null;
  noticePeriodDays: number;
  status: 'ACTIVE' | 'EXPIRED' | 'SUPERSEDED' | 'TERMINATED';
  notes?: string | null;
  createdAt: string;
}

export interface ExitClearanceItemRow {
  key: string;
  label: string;
  completed: boolean;
  completedAt?: string | null;
  completedBy?: string | null;
  notes?: string | null;
}

export interface StaffExitCaseRow {
  id: string;
  staffId: string;
  staffNumber: string;
  staffName: string;
  exitType: string;
  exitDate: string;
  noticePeriodDays: number;
  noticeWaived: boolean;
  reason?: string | null;
  clearanceItems: ExitClearanceItemRow[];
  unusedAnnualLeaveDays: number;
  basicSalaryCents: number | null;
  estimatedLeaveEncashmentCents: number;
  status: 'INITIATED' | 'CLEARED' | 'SETTLED_IN_PAYROLL' | 'FINALIZED' | 'CANCELLED';
  settledPayrollRunId: string | null;
  settledAt: string | null;
  finalizedAt?: string | null;
  finalizedBy?: string | null;
  finalizationNotes?: string | null;
  revokedSessionCount?: number;
  createdAt: string;
}

function kesFmt(cents: number | null | undefined): string {
  const val = Number(cents ?? 0) / 100;
  return `KES ${val.toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function HrPoliciesHolidaysAccrualPanel({
  schoolId,
  canManage,
}: {
  schoolId: string;
  canManage: boolean;
}) {
  const { notify } = useToast();
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [policies, setPolicies] = useState<LeavePolicyRow[]>([]);
  const [holidays, setHolidays] = useState<PublicHolidayRow[]>([]);
  const [transactions, setTransactions] = useState<LeaveTransactionRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const [editingPolicy, setEditingPolicy] = useState<LeavePolicyRow | null>(null);
  const [policyForm, setPolicyForm] = useState({
    name: '',
    annualEntitlementDays: '21',
    accrualMethod: 'MONTHLY_ACCRUAL' as LeavePolicyRow['accrualMethod'],
    maxCarryOverDays: '10',
    isPaid: true,
    sickFullPayDays: '7',
    sickHalfPayDays: '7',
    requiresMedicalNoteAfterDays: '2',
    excludeWeekendsAndPublicHolidays: true,
  });

  const [holidayModalOpen, setHolidayModalOpen] = useState(false);
  const [holidayForm, setHolidayForm] = useState({
    holidayDate: `${currentYear}-`,
    name: '',
    isRecurring: false,
  });

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    try {
      const [polRes, holRes, txRes] = await Promise.all([
        apiFetch<{ policies: LeavePolicyRow[] }>(
          `/schools/${encodeURIComponent(schoolId)}/hr/leave-policies`
        ),
        apiFetch<{ holidays: PublicHolidayRow[] }>(
          `/schools/${encodeURIComponent(schoolId)}/hr/holidays?year=${year}`
        ),
        apiFetch<{ transactions: LeaveTransactionRow[] }>(
          `/schools/${encodeURIComponent(schoolId)}/hr/leave-transactions?year=${year}`
        ),
      ]);
      setPolicies(polRes.policies ?? []);
      setHolidays(holRes.holidays ?? []);
      setTransactions((txRes.transactions ?? []).slice(0, 25));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load HR leave configuration.');
    } finally {
      setLoading(false);
    }
  }, [schoolId, year, notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const openPolicyEdit = (p: LeavePolicyRow) => {
    setEditingPolicy(p);
    setPolicyForm({
      name: p.name,
      annualEntitlementDays: String(p.annualEntitlementDays),
      accrualMethod: p.accrualMethod,
      maxCarryOverDays: String(p.maxCarryOverDays),
      isPaid: p.isPaid,
      sickFullPayDays: String(p.sickFullPayDays),
      sickHalfPayDays: String(p.sickHalfPayDays),
      requiresMedicalNoteAfterDays: String(p.requiresMedicalNoteAfterDays),
      excludeWeekendsAndPublicHolidays: p.excludeWeekendsAndPublicHolidays,
    });
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPolicy) return;
    setBusy(true);
    try {
      await apiFetch(
        `/schools/${encodeURIComponent(schoolId)}/hr/leave-policies/${encodeURIComponent(editingPolicy.leaveType)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            name: policyForm.name.trim(),
            annualEntitlementDays: Number(policyForm.annualEntitlementDays) || 0,
            accrualMethod: policyForm.accrualMethod,
            maxCarryOverDays: Number(policyForm.maxCarryOverDays) || 0,
            isPaid: policyForm.isPaid,
            sickFullPayDays: Number(policyForm.sickFullPayDays) || 0,
            sickHalfPayDays: Number(policyForm.sickHalfPayDays) || 0,
            requiresMedicalNoteAfterDays: Number(policyForm.requiresMedicalNoteAfterDays) || 0,
            excludeWeekendsAndPublicHolidays: policyForm.excludeWeekendsAndPublicHolidays,
          }),
        }
      );
      notify('success', `${editingPolicy.leaveType} policy updated.`);
      setEditingPolicy(null);
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save leave policy.');
    } finally {
      setBusy(false);
    }
  };

  const handleSeedKenyaHolidays = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ inserted: number; totalForYear: number }>(
        `/schools/${encodeURIComponent(schoolId)}/hr/holidays/seed`,
        { method: 'POST', body: JSON.stringify({ year }) }
      );
      notify(
        'success',
        `Kenya public holidays synced for ${year} (${res.inserted} added, ${res.totalForYear} total).`
      );
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to seed holidays.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch(`/schools/${encodeURIComponent(schoolId)}/hr/holidays`, {
        method: 'POST',
        body: JSON.stringify({
          holidayDate: holidayForm.holidayDate,
          name: holidayForm.name.trim(),
          isNationalKenya: false,
          isRecurring: holidayForm.isRecurring,
        }),
      });
      notify('success', 'Holiday added to school calendar.');
      setHolidayModalOpen(false);
      setHolidayForm({ holidayDate: `${year}-`, name: '', isRecurring: false });
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to add holiday.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteHoliday = async (holidayId: string) => {
    setBusy(true);
    try {
      await apiFetch(
        `/schools/${encodeURIComponent(schoolId)}/hr/holidays/${encodeURIComponent(holidayId)}`,
        { method: 'DELETE' }
      );
      notify('success', 'Public holiday removed.');
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to remove holiday.');
    } finally {
      setBusy(false);
    }
  };

  const handleRunAccrual = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{
        creditedCount: number;
        skippedRecessCount: number;
        alreadyCreditedCount: number;
      }>(`/schools/${encodeURIComponent(schoolId)}/hr/leave-accruals/run`, {
        method: 'POST',
        body: JSON.stringify({ year, month }),
      });
      notify(
        'success',
        `Accrual run (${year}-${String(month).padStart(2, '0')}): ${res.creditedCount} credited, ${res.skippedRecessCount} on term-recess, ${res.alreadyCreditedCount} already credited.`
      );
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to run monthly accruals.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Monthly Accrual Bar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Monthly Annual Leave Accrual &amp; Kenya Public Calendar
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Employment Act Sec. 28 prorated accrual (21/12 = 1.75 days/month). Term-recess staff are skipped automatically.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Leave year"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
          >
            {[currentYear - 1, currentYear, currentYear + 1].map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          <select
            aria-label="Accrual month"
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
          >
            {Array.from({ length: 12 }, (_, idx) => (
              <option key={idx + 1} value={idx + 1}>
                Month {String(idx + 1).padStart(2, '0')}
              </option>
            ))}
          </select>
          {canManage && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRunAccrual()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] disabled:opacity-50 px-3.5 py-1.5 text-xs font-semibold text-white transition"
            >
              <Play className="h-3.5 w-3.5" />
              Run Monthly Accrual
            </button>
          )}
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Policies Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Statutory &amp; School Leave Policies
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-4 py-2.5 font-medium">Category</th>
                <th className="px-4 py-2.5 font-medium">Accrual Method</th>
                <th className="px-4 py-2.5 font-medium text-right">Entitlement</th>
                <th className="px-4 py-2.5 font-medium text-right">Max Carryover</th>
                <th className="px-4 py-2.5 font-medium">Pay / Rules</th>
                {canManage && <th className="px-4 py-2.5 font-medium text-right">Edit</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {policies.map((p) => (
                <tr key={p.leaveType}>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900 dark:text-white">{p.leaveType}</div>
                    <div className="text-[11px] text-slate-500">{p.name}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                    {p.accrualMethod.replace(/_/g, ' ')}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                    {p.annualEntitlementDays}d
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {p.maxCarryOverDays}d
                  </td>
                  <td className="px-4 py-3 text-[11px] text-slate-600 dark:text-slate-300">
                    {p.leaveType === 'SICK'
                      ? `${p.sickFullPayDays}d full + ${p.sickHalfPayDays}d half · Note > ${p.requiresMedicalNoteAfterDays}d`
                      : p.isPaid
                        ? p.excludeWeekendsAndPublicHolidays
                          ? 'Paid · Working days only'
                          : 'Paid · Calendar days (incl. weekends)'
                        : 'Unpaid · Payroll deducted'}
                  </td>
                  {canManage && (
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openPolicyEdit(p)}
                        className="text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                      >
                        Configure
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Holidays & Ledger Audit Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Public Holidays ({year})
              </h3>
              <p className="text-[11px] text-slate-500">
                Excluded from working-day leave counts automatically.
              </p>
            </div>
            {canManage && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSeedKenyaHolidays()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <CalendarCheck className="h-3 w-3" />
                  Seed Kenya Holidays
                </button>
                <button
                  type="button"
                  onClick={() => setHolidayModalOpen(true)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-2.5 py-1 text-[11px] font-semibold text-white"
                >
                  <CalendarPlus className="h-3 w-3" />
                  Add
                </button>
              </div>
            )}
          </div>
          {holidays.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No holidays configured for {year}. Click &ldquo;Seed Kenya Holidays&rdquo; above.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto">
              {holidays.map((h) => (
                <div key={h.id} className="px-5 py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-medium text-slate-900 dark:text-white">{h.name}</div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {h.holidayDate}
                      {h.isNationalKenya ? ' · Kenya Gazette' : ' · Custom School Holiday'}
                    </div>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteHoliday(h.id)}
                      aria-label={`Remove ${h.name}`}
                      className="text-slate-400 hover:text-rose-600 p-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Recent Leave Ledger Transactions ({year})
            </h3>
            <p className="text-[11px] text-slate-500">
              Immutable audit entries for accruals, carryovers, taken leave, adjustments, and encashment.
            </p>
          </div>
          {transactions.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No leave ledger transactions recorded for {year} yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto">
              {transactions.map((tx) => (
                <div key={tx.id} className="px-5 py-2.5 flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-white truncate">
                      {tx.staffName || 'Staff'} · {tx.leaveType}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {tx.transactionType.replace(/_/g, ' ')}
                      {tx.notes ? ` · ${tx.notes}` : ''}
                    </div>
                  </div>
                  <span
                    className={`font-mono font-semibold shrink-0 tabular-nums ${
                      tx.daysDelta >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {tx.daysDelta >= 0 ? `+${tx.daysDelta}` : tx.daysDelta}d
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Policy Modal */}
      <FormModal
        open={Boolean(editingPolicy)}
        title={`Configure ${editingPolicy?.leaveType ?? ''} Policy`}
        maxWidthClass="max-w-lg"
        busy={busy}
        onClose={() => setEditingPolicy(null)}
      >
        <form onSubmit={(e) => void handleSavePolicy(e)} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
              Policy Name
            </label>
            <input
              required
              value={policyForm.name}
              onChange={(e) => setPolicyForm((f) => ({ ...f, name: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                Annual Entitlement (Days)
              </label>
              <input
                type="number"
                step="0.5"
                min={0}
                value={policyForm.annualEntitlementDays}
                onChange={(e) => setPolicyForm((f) => ({ ...f, annualEntitlementDays: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                Max Carryover (Days)
              </label>
              <input
                type="number"
                step="0.5"
                min={0}
                value={policyForm.maxCarryOverDays}
                onChange={(e) => setPolicyForm((f) => ({ ...f, maxCarryOverDays: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
              Accrual Method
            </label>
            <select
              value={policyForm.accrualMethod}
              onChange={(e) =>
                setPolicyForm((f) => ({
                  ...f,
                  accrualMethod: e.target.value as LeavePolicyRow['accrualMethod'],
                }))
              }
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
            >
              <option value="MONTHLY_ACCRUAL">Monthly Accrual (1.75d / mo)</option>
              <option value="UPFRONT_ANNUAL">Upfront Annual</option>
              <option value="SCHOOL_TERM_RECESS">School Term Recess</option>
            </select>
          </div>
          {editingPolicy?.leaveType === 'SICK' && (
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Full-Pay Days
                </label>
                <input
                  type="number"
                  min={0}
                  value={policyForm.sickFullPayDays}
                  onChange={(e) => setPolicyForm((f) => ({ ...f, sickFullPayDays: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Half-Pay Days
                </label>
                <input
                  type="number"
                  min={0}
                  value={policyForm.sickHalfPayDays}
                  onChange={(e) => setPolicyForm((f) => ({ ...f, sickHalfPayDays: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Note After (d)
                </label>
                <input
                  type="number"
                  min={0}
                  value={policyForm.requiresMedicalNoteAfterDays}
                  onChange={(e) =>
                    setPolicyForm((f) => ({ ...f, requiresMedicalNoteAfterDays: e.target.value }))
                  }
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 text-xs font-mono"
                />
              </div>
            </div>
          )}
          <div className="flex flex-col gap-2 pt-1">
            <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={policyForm.isPaid}
                onChange={(e) => setPolicyForm((f) => ({ ...f, isPaid: e.target.checked }))}
              />
              Paid Leave Category
            </label>
            <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={policyForm.excludeWeekendsAndPublicHolidays}
                onChange={(e) =>
                  setPolicyForm((f) => ({
                    ...f,
                    excludeWeekendsAndPublicHolidays: e.target.checked,
                  }))
                }
              />
              Exclude Weekends &amp; Public Holidays from Chargeable Days
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setEditingPolicy(null)}
              className="px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-3.5 py-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white font-semibold"
            >
              Save Policy
            </button>
          </div>
        </form>
      </FormModal>

      {/* Holiday Modal */}
      <FormModal
        open={holidayModalOpen}
        title="Add Public / School Holiday"
        maxWidthClass="max-w-md"
        busy={busy}
        onClose={() => setHolidayModalOpen(false)}
      >
        <form onSubmit={(e) => void handleCreateHoliday(e)} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
              Holiday Date (YYYY-MM-DD)
            </label>
            <input
              type="date"
              required
              value={holidayForm.holidayDate}
              onChange={(e) => setHolidayForm((f) => ({ ...f, holidayDate: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
              Holiday Name
            </label>
            <input
              required
              placeholder="e.g. Eid al-Fitr / Half-Term Closure"
              value={holidayForm.name}
              onChange={(e) => setHolidayForm((f) => ({ ...f, name: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={holidayForm.isRecurring}
              onChange={(e) => setHolidayForm((f) => ({ ...f, isRecurring: e.target.checked }))}
            />
            Fixed Annual Date
          </label>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setHolidayModalOpen(false)}
              className="px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-3.5 py-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white font-semibold"
            >
              Add Holiday
            </button>
          </div>
        </form>
      </FormModal>
    </div>
  );
}

export function HrExitCasesPanel({
  schoolId,
  canManage,
  staffId,
}: {
  schoolId: string;
  canManage: boolean;
  staffId?: string;
}) {
  const { notify } = useToast();
  const [exitCases, setExitCases] = useState<StaffExitCaseRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [finalizeTarget, setFinalizeTarget] = useState<StaffExitCaseRow | null>(null);
  const [finalizationNotes, setFinalizationNotes] = useState('');
  const [overrideIncomplete, setOverrideIncomplete] = useState(false);
  const [finalizing, setFinalizing] = useState(false);

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    try {
      const qs = staffId ? `?staffId=${encodeURIComponent(staffId)}` : '';
      const res = await apiFetch<{ exitCases: StaffExitCaseRow[] }>(
        `/schools/${encodeURIComponent(schoolId)}/hr/exit-cases${qs}`
      );
      setExitCases(res.exitCases ?? []);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load offboarding cases.');
    } finally {
      setLoading(false);
    }
  }, [schoolId, staffId, notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleToggleItem = async (exitCase: StaffExitCaseRow, itemKey: string, completed: boolean) => {
    setBusyKey(`${exitCase.id}:${itemKey}`);
    try {
      const clearanceItems = exitCase.clearanceItems.map((it) => ({
        key: it.key,
        label: it.label,
        completed: it.key === itemKey ? completed : it.completed,
        notes: it.notes ?? null,
      }));
      await apiFetch(
        `/schools/${encodeURIComponent(schoolId)}/hr/exit-cases/${encodeURIComponent(exitCase.id)}/clearance`,
        {
          method: 'PATCH',
          body: JSON.stringify({ clearanceItems }),
        }
      );
      notify('success', 'Clearance item updated.');
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update clearance item.');
    } finally {
      setBusyKey(null);
    }
  };

  const openFinalizeModal = (ex: StaffExitCaseRow) => {
    setFinalizeTarget(ex);
    setFinalizationNotes('');
    setOverrideIncomplete(false);
  };

  const handleConfirmFinalize = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!finalizeTarget) return;
    setFinalizing(true);
    try {
      const res = await apiFetch<{ exitCase: StaffExitCaseRow }>(
        `/schools/${encodeURIComponent(schoolId)}/hr/exit-cases/${encodeURIComponent(finalizeTarget.id)}/finalize`,
        {
          method: 'POST',
          body: JSON.stringify({
            finalizationNotes: finalizationNotes.trim() || null,
            overrideIncompleteClearance: overrideIncomplete,
          }),
        }
      );
      const revoked = res.exitCase?.revokedSessionCount ?? 0;
      notify(
        'success',
        revoked > 0
          ? `Exit finalized. Employee deactivated and ${revoked} active ${revoked === 1 ? 'session' : 'sessions'} revoked.`
          : 'Exit finalized. Employee contract terminated and profile deactivated.'
      );
      setFinalizeTarget(null);
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to finalize exit case.');
    } finally {
      setFinalizing(false);
    }
  };

  const pendingForFinalize = finalizeTarget
    ? finalizeTarget.clearanceItems.filter((c) => !c.completed).length
    : 0;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Staff Offboarding &amp; Exit Clearances
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Finalizing an exit terminates the active contract, marks the profile inactive, and revokes active portal sessions.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>
      {loading && exitCases.length === 0 ? (
        <div className="p-8 text-center text-xs text-slate-500">Loading offboarding cases...</div>
      ) : exitCases.length === 0 ? (
        <div className="p-8 text-center text-xs text-slate-500">No active or historical offboarding cases found.</div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {exitCases.map((ex) => {
            const locked =
              ex.status === 'SETTLED_IN_PAYROLL' ||
              ex.status === 'FINALIZED' ||
              ex.status === 'CANCELLED';
            const remainingItems = ex.clearanceItems.filter((i) => !i.completed).length;
            const statusTone =
              ex.status === 'FINALIZED' || ex.status === 'SETTLED_IN_PAYROLL'
                ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                : ex.status === 'CANCELLED'
                  ? 'text-slate-400 dark:text-slate-500'
                  : ex.status === 'CLEARED'
                    ? 'text-sky-700 dark:text-sky-400'
                    : 'text-amber-700 dark:text-amber-400';

            return (
              <div key={ex.id} className="p-5 space-y-3 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold text-sm text-slate-900 dark:text-white">
                      {ex.staffName}{' '}
                      <span className="font-mono tabular-nums text-xs font-normal text-slate-500">
                        ({ex.staffNumber})
                      </span>
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                      {ex.exitType.replace(/_/g, ' ')} · Exit Date:{' '}
                      <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-200">
                        {ex.exitDate}
                      </span>
                      {' · '}Notice: {ex.noticeWaived ? 'Waived' : `${ex.noticePeriodDays} days`}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="text-right">
                      <div className={`font-semibold ${statusTone}`}>
                        {ex.status === 'FINALIZED'
                          ? 'Finalized'
                          : ex.status.replace(/_/g, ' ')}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        Leave encashment: {ex.unusedAnnualLeaveDays}d ({kesFmt(ex.estimatedLeaveEncashmentCents)})
                      </div>
                    </div>
                    {canManage && ex.status !== 'FINALIZED' && ex.status !== 'CANCELLED' && (
                      <button
                        type="button"
                        onClick={() => openFinalizeModal(ex)}
                        className={`h-9 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                          remainingItems === 0
                            ? 'bg-[#228B22] hover:bg-[#1B6E1B] text-white'
                            : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Finalize exit
                      </button>
                    )}
                  </div>
                </div>
                {ex.reason && <p className="text-slate-600 dark:text-slate-300">{ex.reason}</p>}
                {ex.status === 'FINALIZED' && (
                  <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-200 space-y-1">
                    <div className="font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                      Offboarding finalized
                      {ex.finalizedAt ? (
                        <span className="font-mono tabular-nums font-normal text-slate-500 dark:text-slate-400">
                          {' · '}
                          {ex.finalizedAt.slice(0, 10)}
                        </span>
                      ) : null}
                      {typeof ex.revokedSessionCount === 'number' && ex.revokedSessionCount > 0
                        ? ` · ${ex.revokedSessionCount} active ${ex.revokedSessionCount === 1 ? 'session' : 'sessions'} revoked`
                        : ''}
                    </div>
                    {ex.finalizationNotes && (
                      <p className="text-slate-600 dark:text-slate-300">{ex.finalizationNotes}</p>
                    )}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {ex.clearanceItems.map((it) => (
                    <button
                      key={it.key}
                      type="button"
                      disabled={!canManage || locked || busyKey === `${ex.id}:${it.key}`}
                      onClick={() => void handleToggleItem(ex, it.key, !it.completed)}
                      className={`h-10 flex items-center gap-2 rounded-lg border px-3 text-left transition ${
                        it.completed
                          ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30 text-slate-900 dark:text-slate-100'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      } disabled:opacity-60`}
                    >
                      {it.completed ? (
                        <CheckSquare className="h-4 w-4 text-[#228B22] shrink-0" />
                      ) : (
                        <Square className="h-4 w-4 text-slate-400 shrink-0" />
                      )}
                      <span className="truncate flex-1">{it.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <FormModal
        open={Boolean(finalizeTarget)}
        onClose={() => !finalizing && setFinalizeTarget(null)}
        title={finalizeTarget ? `Finalize exit · ${finalizeTarget.staffName}` : 'Finalize exit'}
        subtitle="Terminates the active contract, marks the staff profile Inactive, syncs the contract end date, and revokes active portal sessions."
        maxWidthClass="max-w-lg"
      >
        {finalizeTarget && (
          <form onSubmit={(e) => void handleConfirmFinalize(e)} className="space-y-4 text-xs">
            {pendingForFinalize > 0 && (
              <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 px-3.5 py-3 text-amber-800 dark:text-amber-200 space-y-2">
                <div className="font-medium">
                  {pendingForFinalize} clearance {pendingForFinalize === 1 ? 'item is' : 'items are'} still incomplete.
                </div>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={overrideIncomplete}
                    onChange={(e) => setOverrideIncomplete(e.target.checked)}
                    className="mt-0.5 rounded border-amber-400 text-[#228B22] focus:ring-[#228B22]"
                  />
                  <span>Override incomplete clearance items and finalize immediately (audit-logged).</span>
                </label>
              </div>
            )}

            <div>
              <label
                htmlFor="exit-final-notes"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Finalization notes (optional)
              </label>
              <textarea
                id="exit-final-notes"
                rows={3}
                value={finalizationNotes}
                onChange={(e) => setFinalizationNotes(e.target.value)}
                placeholder="Handover confirmation, final clearance reference, or exit remarks..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]/40"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                disabled={finalizing}
                onClick={() => setFinalizeTarget(null)}
                className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={finalizing || (pendingForFinalize > 0 && !overrideIncomplete)}
                className="h-10 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-50"
              >
                {finalizing ? 'Finalizing...' : 'Confirm & finalize exit'}
              </button>
            </div>
          </form>
        )}
      </FormModal>
    </div>
  );
}

export function StaffContractsAndOffboardingPanel({
  schoolId,
  staffId,
  staffName,
  defaultTitle,
  defaultDepartment,
  canManage,
  onChanged,
}: {
  schoolId: string;
  staffId: string;
  staffName: string;
  defaultTitle: string;
  defaultDepartment?: string | null;
  canManage: boolean;
  onChanged?: () => void;
}) {
  const { notify } = useToast();
  const [contracts, setContracts] = useState<StaffContractRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [contractModalOpen, setContractModalOpen] = useState(false);
  const [offboardModalOpen, setOffboardModalOpen] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const [contractForm, setContractForm] = useState({
    contractType: 'PERMANENT_PENSIONABLE',
    workingDaysBasis: 'MON_FRI' as 'MON_FRI' | 'MON_SAT',
    leaveScheme: 'ACCRUAL_21_DAYS' as 'ACCRUAL_21_DAYS' | 'SCHOOL_TERM_RECESS',
    jobTitle: defaultTitle,
    department: defaultDepartment ?? '',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: '',
    probationEndDate: '',
    noticePeriodDays: '30',
    basicSalaryKes: '',
    notes: '',
  });

  const [offboardForm, setOffboardForm] = useState({
    exitType: 'RESIGNATION',
    exitDate: new Date().toISOString().slice(0, 10),
    noticePeriodDays: '30',
    noticeWaived: false,
    reason: '',
  });

  const loadContracts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ contracts: StaffContractRow[] }>(
        `/schools/${encodeURIComponent(schoolId)}/staff/${encodeURIComponent(staffId)}/contracts`
      );
      setContracts(res.contracts ?? []);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load staff contracts.');
    } finally {
      setLoading(false);
    }
  }, [schoolId, staffId, notify]);

  useEffect(() => {
    void loadContracts();
  }, [loadContracts]);

  const handleActivateContract = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch(
        `/schools/${encodeURIComponent(schoolId)}/staff/${encodeURIComponent(staffId)}/contracts`,
        {
          method: 'POST',
          body: JSON.stringify({
            contractType: contractForm.contractType,
            workingDaysBasis: contractForm.workingDaysBasis,
            leaveScheme: contractForm.leaveScheme,
            jobTitle: contractForm.jobTitle.trim() || defaultTitle,
            department: contractForm.department.trim() || null,
            startDate: contractForm.startDate,
            endDate: contractForm.endDate || null,
            probationEndDate: contractForm.probationEndDate || null,
            noticePeriodDays: Number(contractForm.noticePeriodDays) || 30,
            basicSalaryCents: contractForm.basicSalaryKes
              ? Math.round(Number(contractForm.basicSalaryKes) * 100)
              : null,
            notes: contractForm.notes.trim() || null,
          }),
        }
      );
      notify('success', 'New contract activated (previous active contracts superseded).');
      setContractModalOpen(false);
      await loadContracts();
      onChanged?.();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create contract.');
    } finally {
      setBusy(false);
    }
  };

  const handleInitiateOffboarding = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch(
        `/schools/${encodeURIComponent(schoolId)}/staff/${encodeURIComponent(staffId)}/offboard`,
        {
          method: 'POST',
          body: JSON.stringify({
            exitType: offboardForm.exitType,
            exitDate: offboardForm.exitDate,
            noticePeriodDays: Number(offboardForm.noticePeriodDays) || 30,
            noticeWaived: offboardForm.noticeWaived,
            reason: offboardForm.reason.trim() || undefined,
          }),
        }
      );
      notify('success', `Offboarding exit case initiated for ${staffName}.`);
      setOffboardModalOpen(false);
      setRefreshTick((t) => t + 1);
      onChanged?.();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to initiate offboarding.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Briefcase className="h-4 w-4 text-[#1B6E1B] dark:text-[#4ade80]" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Employment Contracts &amp; Leave Schemes
              </h3>
              <p className="text-[11px] text-slate-500">
                Defines working-day calendar (Mon–Fri / Mon–Sat) and leave scheme (21d Accrual / Term Recess).
              </p>
            </div>
          </div>
          {canManage && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setContractModalOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                Activate New Contract
              </button>
              <button
                type="button"
                onClick={() => setOffboardModalOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 px-3 py-1.5 text-xs font-semibold"
              >
                <UserMinus className="h-3.5 w-3.5" />
                Initiate Offboarding
              </button>
            </div>
          )}
        </div>

        {loading ? (
          <div className="p-6 text-center text-xs text-slate-500">Loading contracts...</div>
        ) : contracts.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">No contracts recorded yet.</div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {contracts.map((c) => (
              <div key={c.id} className="p-5 flex flex-wrap items-start justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">
                      {c.contractNumber}
                    </span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{c.jobTitle}</span>
                    <span
                      className={`font-semibold ${
                        c.status === 'ACTIVE'
                          ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                          : 'text-slate-500'
                      }`}
                    >
                      · {c.status}
                    </span>
                  </div>
                  <div className="text-slate-500">
                    {c.contractType.replace(/_/g, ' ')} · Basis: {c.workingDaysBasis === 'MON_SAT' ? 'Mon–Sat' : 'Mon–Fri'} · Leave: {c.leaveScheme === 'SCHOOL_TERM_RECESS' ? 'Term Recess' : '21d Monthly Accrual'}
                  </div>
                  <div className="text-slate-500 font-mono">
                    Start {c.startDate} {c.endDate ? `· End ${c.endDate}` : '· Open-ended'} · Notice {c.noticePeriodDays}d
                    {c.basicSalaryCents ? ` · Basic ${kesFmt(c.basicSalaryCents)}` : ''}
                  </div>
                  {c.notes && <div className="text-slate-600 dark:text-slate-300">{c.notes}</div>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <HrExitCasesPanel key={refreshTick} schoolId={schoolId} canManage={canManage} staffId={staffId} />

      {/* Contract Modal */}
      <FormModal
        open={contractModalOpen}
        title={`Activate New Contract — ${staffName}`}
        maxWidthClass="max-w-lg"
        busy={busy}
        onClose={() => setContractModalOpen(false)}
      >
        <form onSubmit={(e) => void handleActivateContract(e)} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Contract Type</label>
              <select
                value={contractForm.contractType}
                onChange={(e) => setContractForm((f) => ({ ...f, contractType: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
              >
                <option value="PERMANENT_PENSIONABLE">Permanent &amp; Pensionable</option>
                <option value="FIXED_TERM">Fixed-Term Contract</option>
                <option value="PROBATION">Probationary</option>
                <option value="CASUAL">Casual</option>
                <option value="INTERNSHIP">Internship</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Working Days Basis</label>
              <select
                value={contractForm.workingDaysBasis}
                onChange={(e) =>
                  setContractForm((f) => ({
                    ...f,
                    workingDaysBasis: e.target.value as 'MON_FRI' | 'MON_SAT',
                  }))
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
              >
                <option value="MON_FRI">Mon – Fri (5-day week)</option>
                <option value="MON_SAT">Mon – Sat (6-day week)</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Leave Scheme</label>
              <select
                value={contractForm.leaveScheme}
                onChange={(e) =>
                  setContractForm((f) => ({
                    ...f,
                    leaveScheme: e.target.value as 'ACCRUAL_21_DAYS' | 'SCHOOL_TERM_RECESS',
                  }))
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
              >
                <option value="ACCRUAL_21_DAYS">21-Day Accrual (1.75d/mo)</option>
                <option value="SCHOOL_TERM_RECESS">School Term Recess</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Job Title</label>
              <input
                required
                value={contractForm.jobTitle}
                onChange={(e) => setContractForm((f) => ({ ...f, jobTitle: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block font-medium mb-1">Start Date</label>
              <input
                type="date"
                required
                value={contractForm.startDate}
                onChange={(e) => setContractForm((f) => ({ ...f, startDate: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">End Date</label>
              <input
                type="date"
                value={contractForm.endDate}
                onChange={(e) => setContractForm((f) => ({ ...f, endDate: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Notice Days</label>
              <input
                type="number"
                min={0}
                value={contractForm.noticePeriodDays}
                onChange={(e) => setContractForm((f) => ({ ...f, noticePeriodDays: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block font-medium mb-1">Basic Salary (KES, optional)</label>
            <input
              type="number"
              min={0}
              step="0.01"
              value={contractForm.basicSalaryKes}
              onChange={(e) => setContractForm((f) => ({ ...f, basicSalaryKes: e.target.value }))}
              placeholder="Sync or leave blank"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-mono"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setContractModalOpen(false)}
              className="px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-3.5 py-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white font-semibold"
            >
              Activate Contract
            </button>
          </div>
        </form>
      </FormModal>

      {/* Offboarding Modal */}
      <FormModal
        open={offboardModalOpen}
        title={`Initiate Offboarding — ${staffName}`}
        subtitle="Creates standard clearance checklist and snapshots unused annual leave for payroll encashment."
        maxWidthClass="max-w-md"
        busy={busy}
        onClose={() => setOffboardModalOpen(false)}
      >
        <form onSubmit={(e) => void handleInitiateOffboarding(e)} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Exit Type</label>
              <select
                value={offboardForm.exitType}
                onChange={(e) => setOffboardForm((f) => ({ ...f, exitType: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
              >
                <option value="RESIGNATION">Resignation</option>
                <option value="TERMINATION">Termination</option>
                <option value="RETIREMENT">Retirement</option>
                <option value="CONTRACT_END">Contract End</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Last Working Date</label>
              <input
                type="date"
                required
                value={offboardForm.exitDate}
                onChange={(e) => setOffboardForm((f) => ({ ...f, exitDate: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
              />
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={offboardForm.noticeWaived}
              onChange={(e) => setOffboardForm((f) => ({ ...f, noticeWaived: e.target.checked }))}
            />
            Notice Period Waived
          </label>
          <div>
            <label className="block font-medium mb-1">Reason / Notes</label>
            <textarea
              rows={2}
              value={offboardForm.reason}
              onChange={(e) => setOffboardForm((f) => ({ ...f, reason: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setOffboardModalOpen(false)}
              className="px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold"
            >
              Initiate Exit Case
            </button>
          </div>
        </form>
      </FormModal>
    </div>
  );
}

interface StaffLeaveBalanceSummary {
  category: string;
  entitledDays: number;
  openingCarryOverDays?: number;
  accruedDays?: number;
  usedDays: number;
  takenHalfPayDays?: number;
  takenUnpaidDays?: number;
  pendingDays: number;
  remainingDays: number;
  sickFullPayRemainingDays?: number;
  sickHalfPayRemainingDays?: number;
}

export function StaffHrLeaveSummaryCard({
  schoolId,
  staffId,
  staffName,
  canManage,
}: {
  schoolId: string;
  staffId: string;
  staffName: string;
  canManage: boolean;
}) {
  const { notify } = useToast();
  const year = new Date().getFullYear();
  const [balances, setBalances] = useState<StaffLeaveBalanceSummary[]>([]);
  const [workingDaysBasis, setWorkingDaysBasis] = useState<'MON_FRI' | 'MON_SAT'>('MON_FRI');
  const [leaveScheme, setLeaveScheme] = useState<'ACCRUAL_21_DAYS' | 'SCHOOL_TERM_RECESS'>('ACCRUAL_21_DAYS');
  const [loading, setLoading] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [adjForm, setAdjForm] = useState({
    leaveType: 'ANNUAL',
    transactionType: 'MANUAL_ADJUSTMENT' as 'MANUAL_ADJUSTMENT' | 'OPENING_CARRYOVER',
    daysDelta: '1',
    notes: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        balances: StaffLeaveBalanceSummary[];
        workingDaysBasis?: 'MON_FRI' | 'MON_SAT';
        leaveScheme?: 'ACCRUAL_21_DAYS' | 'SCHOOL_TERM_RECESS';
      }>(`/schools/${encodeURIComponent(schoolId)}/staff/${encodeURIComponent(staffId)}/leave-summary?year=${year}`);
      setBalances(res.balances ?? []);
      if (res.workingDaysBasis) setWorkingDaysBasis(res.workingDaysBasis);
      if (res.leaveScheme) setLeaveScheme(res.leaveScheme);
    } catch {
      setBalances([]);
    } finally {
      setLoading(false);
    }
  }, [schoolId, staffId, year]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch(
        `/schools/${encodeURIComponent(schoolId)}/staff/${encodeURIComponent(staffId)}/leave-adjustments`,
        {
          method: 'POST',
          body: JSON.stringify({
            leaveYear: year,
            leaveType: adjForm.leaveType,
            transactionType: adjForm.transactionType,
            daysDelta: Number(adjForm.daysDelta),
            notes: adjForm.notes.trim(),
          }),
        }
      );
      notify('success', 'Leave balance adjustment posted to ledger.');
      setAdjustOpen(false);
      setAdjForm((f) => ({ ...f, notes: '' }));
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to post adjustment.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            HR Leave Ledger &amp; Statutory Entitlements ({year})
          </h3>
          <p className="text-[11px] text-slate-500">
            Basis: {workingDaysBasis === 'MON_SAT' ? 'Mon–Sat' : 'Mon–Fri'} · Scheme: {leaveScheme === 'SCHOOL_TERM_RECESS' ? 'School Term Recess' : '21d Accrual (1.75d/mo)'}
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setAdjustOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Adjust Ledger Balance
          </button>
        )}
      </div>

      {loading ? (
        <div className="text-xs text-slate-500">Loading leave ledger...</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {balances.slice(0, 6).map((b) => (
            <div key={b.category} className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 text-xs space-y-1">
              <div className="flex items-center justify-between font-semibold">
                <span className="text-slate-900 dark:text-white">{b.category}</span>
                <span className="font-mono text-[#1B6E1B] dark:text-[#4ade80]">{b.remainingDays}d left</span>
              </div>
              <div className="text-[11px] text-slate-500">
                Entitled {b.entitledDays}d · Used {b.usedDays}d · Pending {b.pendingDays}d
              </div>
              {b.category === 'ANNUAL' && (
                <div className="text-[11px] text-slate-500">
                  Carryover {b.openingCarryOverDays ?? 0}d · Accrued {b.accruedDays ?? 0}d
                </div>
              )}
              {b.category === 'SICK' && (
                <div className="text-[11px] text-slate-500">
                  Full-pay {b.sickFullPayRemainingDays ?? 7}d · Half-pay {b.sickHalfPayRemainingDays ?? 7}d left
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <FormModal
        open={adjustOpen}
        title={`Adjust Leave Ledger — ${staffName}`}
        maxWidthClass="max-w-md"
        busy={busy}
        onClose={() => setAdjustOpen(false)}
      >
        <form onSubmit={(e) => void handleAdjust(e)} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Leave Category</label>
              <select
                value={adjForm.leaveType}
                onChange={(e) => setAdjForm((f) => ({ ...f, leaveType: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
              >
                <option value="ANNUAL">ANNUAL</option>
                <option value="SICK">SICK</option>
                <option value="COMPASSIONATE">COMPASSIONATE</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Adjustment Type</label>
              <select
                value={adjForm.transactionType}
                onChange={(e) =>
                  setAdjForm((f) => ({
                    ...f,
                    transactionType: e.target.value as 'MANUAL_ADJUSTMENT' | 'OPENING_CARRYOVER',
                  }))
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
              >
                <option value="MANUAL_ADJUSTMENT">Manual Adjustment</option>
                <option value="OPENING_CARRYOVER">Opening Carryover</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block font-medium mb-1">Days Delta (e.g. 2 or -1.5)</label>
            <input
              type="number"
              step="0.5"
              required
              value={adjForm.daysDelta}
              onChange={(e) => setAdjForm((f) => ({ ...f, daysDelta: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-mono"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Reason / Audit Note</label>
            <input
              required
              minLength={3}
              value={adjForm.notes}
              onChange={(e) => setAdjForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="e.g. Carryover verification or leave day correction"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setAdjustOpen(false)}
              className="px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-3.5 py-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white font-semibold"
            >
              Post Ledger Entry
            </button>
          </div>
        </form>
      </FormModal>
    </div>
  );
}

