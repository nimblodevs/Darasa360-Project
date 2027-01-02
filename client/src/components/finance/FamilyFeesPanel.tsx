import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Download,
  FileText,
  GraduationCap,
  Layers,
  Lock,
  Plus,
  Receipt,
  RefreshCw,
  Smartphone,
  Wallet,
  X,
} from 'lucide-react';
import { useToast } from '../ToastProvider.tsx';
import { DatePicker } from '../ui/index.ts';
import { apiFetch, apiFetchBlob, downloadBlob } from '../../lib/api.ts';

interface LinkedChild {
  id: string;
  fullName: string;
  admissionNumber: string;
  gradeLevel: string;
  stream: string | null;
  campusId: string;
  boardingPreference: string;
  canViewFinance?: boolean;
}

interface SummaryInvoice {
  id: string;
  invoiceNumber: string;
  academicTermId: string;
  termName?: string;
  totalAmount: number;
  amountPaid: number;
  balanceDue: number;
  dueDate: string;
  status: string;
  issuedAt: string;
}

interface SummaryPayment {
  id: string;
  receiptNumber: string | null;
  paymentMethod: string;
  providerTxRef: string | null;
  amount: number;
  status: string;
  paidAt: string;
}

interface SummaryResponse {
  currency: string;
  student: {
    id: string;
    fullName: string;
    admissionNumber: string;
    gradeLevel: string;
    stream: string | null;
    campusId: string;
  };
  summary: {
    totalInvoiced: number;
    totalPaid: number;
    outstandingBalance: number;
    creditBalance: number;
    netBalance: number;
  };
  invoices: SummaryInvoice[];
  payments: SummaryPayment[];
  mpesaEnabled: boolean;
}

interface ScheduleItem {
  id: string;
  voteheadName: string;
  voteheadCode: string;
  amount: number;
  applicability: 'mandatory_all' | 'optional_opt_in' | 'new_admissions_only';
  notes?: string | null;
}

interface PublishedScheduleResponse {
  currency: string;
  student: {
    id: string;
    fullName: string;
    admissionNumber: string;
    gradeName: string;
    boardingType: 'day' | 'boarding';
  };
  academicTerm: {
    id: string;
    name: string;
  };
  feeStructure: {
    id: string;
    name: string;
    status: string;
    publishedAt: string | null;
  } | null;
  totals: {
    mandatoryAll: string;
    newAdmissionsOnly: string;
    optionalOptIn: string;
  };
  groups: {
    termlyMandatoryFees: ScheduleItem[];
    oneTimeAdmissionFees: ScheduleItem[];
    optionalAddOns: ScheduleItem[];
  };
}

interface StandingOrderRow {
  id: string;
  standingOrderName: string;
  phone: string;
  amount: number;
  frequency: 'weekly' | 'monthly' | 'quarterly';
  startDate: string;
  endDate: string;
  status: string;
  createdAt: string;
}

function money(currency: string, value: number | string | undefined | null): string {
  const num = Number(value ?? 0);
  return `${currency} ${num.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function StatusBadge({ status }: { status: string }) {
  const s = status.toLowerCase();
  const tone =
    s === 'paid' || s === 'reconciled' || s === 'active' || s === 'published'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
      : s === 'partially_paid' || s === 'pending_stk' || s === 'mpesa_deferred' || s === 'pending_activation'
        ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
        : s === 'reversed' || s === 'failed' || s === 'cancelled' || s === 'voided'
          ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800'
          : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';

  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium capitalize ${tone}`}>
      {status.replace(/_/g, ' ')}
    </span>
  );
}

export function FamilyFeesPanel({ mode, forcedChildId }: { mode: 'parent' | 'student'; forcedChildId?: string }) {
  const { notify } = useToast();

  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [disabledMessage, setDisabledMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [children, setChildren] = useState<LinkedChild[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<string>(forcedChildId ?? '');

  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [schedule, setSchedule] = useState<PublishedScheduleResponse | null>(null);
  const [standingOrders, setStandingOrders] = useState<StandingOrderRow[]>([]);

  const [activeTab, setActiveTab] = useState<'overview' | 'schedule' | 'payments' | 'ratiba'>('overview');

  // Modals (Parent only)
  const [modal, setModal] = useState<null | 'stk' | 'ratiba'>(null);
  const [busy, setBusy] = useState(false);
  const [stkPhone, setStkPhone] = useState('');
  const [stkAmount, setStkAmount] = useState('');
  const [stkNotice, setStkNotice] = useState<string | null>(null);

  const [soName, setSoName] = useState('Monthly Tuition Plan');
  const [soPhone, setSoPhone] = useState('');
  const [soAmount, setSoAmount] = useState('');
  const [soFreq, setSoFreq] = useState<'weekly' | 'monthly' | 'quarterly'>('monthly');
  const [soStart, setSoStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [soEnd, setSoEnd] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 3);
    return d.toISOString().slice(0, 10);
  });

  const loadStudentData = useCallback(async () => {
    setLoading(true);
    setDisabledMessage(null);
    setErrorMessage(null);
    try {
      const [sumRes, schedRes] = await Promise.all([
        apiFetch<SummaryResponse>('/v1/student/finance/summary'),
        apiFetch<PublishedScheduleResponse>('/v1/student/fee-structure').catch(() => null),
      ]);
      setSummary(sumRes);
      setSchedule(schedRes);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load your fee records.';
      if (msg.toLowerCase().includes('disabled')) {
        setDisabledMessage(msg);
      } else {
        setErrorMessage(msg);
      }
      setSummary(null);
      setSchedule(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadChildren = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await apiFetch<{ children: LinkedChild[] }>('/v1/parent/children');
      const list = res.children ?? [];
      setChildren(list);
      if (list[0]) {
        setSelectedChildId((prev) => {
          if (forcedChildId && list.some((c) => c.id === forcedChildId)) return forcedChildId;
          return prev && list.some((c) => c.id === prev) ? prev : list[0].id;
        });
      } else {
        setSummary(null);
        setSchedule(null);
        setStandingOrders([]);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to load linked children.');
    } finally {
      setLoading(false);
    }
  }, [forcedChildId]);

  useEffect(() => {
    if (mode === 'parent' && forcedChildId) {
      setSelectedChildId(forcedChildId);
    }
  }, [mode, forcedChildId]);

  const activeChild = children.find((c) => c.id === selectedChildId) ?? null;
  const financeRestricted = mode === 'parent' && activeChild?.canViewFinance === false;

  const loadChildDetails = useCallback(async (studentId: string) => {
    if (!studentId || financeRestricted) {
      setSummary(null);
      setSchedule(null);
      setStandingOrders([]);
      return;
    }
    setDetailLoading(true);
    setErrorMessage(null);
    try {
      const [sumRes, schedRes, soRes] = await Promise.all([
        apiFetch<SummaryResponse>(`/v1/parent/children/${studentId}/finance/summary`),
        apiFetch<PublishedScheduleResponse>(`/v1/parent/children/${studentId}/fee-structure`).catch(() => null),
        apiFetch<{ standingOrders: StandingOrderRow[] }>(`/v1/parent/children/${studentId}/standing-orders`).catch(
          () => ({ standingOrders: [] })
        ),
      ]);
      setSummary(sumRes);
      setSchedule(schedRes);
      setStandingOrders(soRes.standingOrders ?? []);
      if (sumRes.summary.outstandingBalance > 0) {
        setStkAmount(String(sumRes.summary.outstandingBalance));
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to load child fee details.');
      setSummary(null);
      setSchedule(null);
      setStandingOrders([]);
    } finally {
      setDetailLoading(false);
    }
  }, [financeRestricted]);

  useEffect(() => {
    if (mode === 'parent') {
      void loadChildren();
    } else {
      void loadStudentData();
    }
  }, [mode, loadChildren, loadStudentData]);

  useEffect(() => {
    if (mode === 'parent' && selectedChildId) {
      void loadChildDetails(selectedChildId);
    }
  }, [mode, selectedChildId, loadChildDetails]);

  const handleDownloadPdf = async (url: string, fallbackName: string) => {
    try {
      const { blob, filename } = await apiFetchBlob(url);
      downloadBlob(blob, filename ?? fallbackName);
      notify('success', 'PDF downloaded.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to download PDF.');
    }
  };

  const handleStkPush = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChildId) return;
    setBusy(true);
    setStkNotice(null);
    try {
      await apiFetch(`/v1/parent/children/${selectedChildId}/payments/stk-push`, {
        method: 'POST',
        body: JSON.stringify({
          phone: stkPhone.trim(),
          amount: Number(stkAmount),
        }),
      });
      notify('success', 'M-Pesa prompt sent to your phone.');
      setModal(null);
      void loadChildDetails(selectedChildId);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'M-Pesa STK Push is currently deferred until Daraja credentials are enabled.';
      setStkNotice(msg);
      notify('error', msg);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateStandingOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChildId) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/parent/children/${selectedChildId}/standing-orders`, {
        method: 'POST',
        body: JSON.stringify({
          name: soName.trim(),
          phone: soPhone.trim(),
          amount: Number(soAmount),
          frequency: soFreq,
          startDate: soStart,
          endDate: soEnd,
        }),
      });
      notify('success', 'M-Pesa Ratiba standing order request saved.');
      setModal(null);
      setSoAmount('');
      void loadChildDetails(selectedChildId);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save standing order request.');
    } finally {
      setBusy(false);
    }
  };

  const currency = summary?.currency ?? schedule?.currency ?? 'KES';
  const inputClass =
    'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]';
  const labelClass = 'block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1';
  const thClass = 'px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400';
  const tdClass = 'px-4 py-3 text-sm text-slate-700 dark:text-slate-200 align-middle';

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
        Loading fee information…
      </div>
    );
  }

  if (mode === 'student' && disabledMessage) {
    return (
      <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-8 text-center max-w-xl mx-auto">
        <Lock className="w-8 h-8 text-amber-600 dark:text-amber-400 mx-auto" />
        <h3 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Student Fee Viewing Disabled
        </h3>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">{disabledMessage}</p>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          Please ask a parent or guardian to check fee balances and receipts in the Guardian Portal.
        </p>
      </div>
    );
  }

  if (mode === 'parent' && children.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center max-w-xl mx-auto">
        <GraduationCap className="w-9 h-9 text-slate-400 mx-auto" />
        <h3 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          No Linked Students Yet
        </h3>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
          Once your guardian account is linked to an enrolled student, their fee schedule, invoices, and official PDF receipts will appear here.
        </p>
      </div>
    );
  }

  if (errorMessage && !summary) {
    return (
      <div className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/30 p-6 flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-semibold text-rose-900 dark:text-rose-200">Unable to load fees</p>
          <p className="mt-1 text-xs text-rose-700 dark:text-rose-300">{errorMessage}</p>
        </div>
      </div>
    );
  }

  const tabs: Array<{ id: typeof activeTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Invoices & Summary', icon: FileText },
    { id: 'schedule', label: 'Published Fee Schedule', icon: Layers },
    { id: 'payments', label: 'Payments & Receipts', icon: Receipt },
    ...(mode === 'parent'
      ? [{ id: 'ratiba' as const, label: 'M-Pesa Ratiba', icon: CalendarClock }]
      : []),
  ];

  if (financeRestricted) {
    return (
      <div className="space-y-4">
        {!forcedChildId && children.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {children.map((child) => {
              const active = child.id === selectedChildId;
              return (
                <button
                  key={child.id}
                  type="button"
                  onClick={() => setSelectedChildId(child.id)}
                  className={`px-3.5 py-2 rounded-lg border text-left transition-colors ${
                    active
                      ? 'border-[#228B22] bg-[#228B22]/10 text-[#1B6E1B] dark:text-[#4ade80]'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                  }`}
                >
                  <div className="text-xs font-semibold">{child.fullName}</div>
                  <div className="text-[11px] opacity-80 font-mono">
                    {child.admissionNumber} · {child.gradeLevel}
                  </div>
                </button>
              );
            })}
          </div>
        )}
        <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-8 text-center max-w-xl mx-auto">
          <Lock className="w-8 h-8 text-amber-600 dark:text-amber-400 mx-auto" />
          <h3 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Financial Access Restricted
          </h3>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
            Your guardian link for {activeChild?.fullName} is currently configured without fee viewing permission. Contact the school bursar or administration to enable financial access.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Child picker & quick actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {mode === 'parent' && !forcedChildId && children.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            {children.map((child) => {
              const active = child.id === selectedChildId;
              return (
                <button
                  key={child.id}
                  type="button"
                  onClick={() => setSelectedChildId(child.id)}
                  className={`px-3.5 py-2 rounded-lg border text-left transition-colors ${
                    active
                      ? 'border-[#228B22] bg-[#228B22]/10 text-[#1B6E1B] dark:text-[#4ade80]'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                  }`}
                >
                  <div className="text-xs font-semibold">{child.fullName}</div>
                  <div className="text-[11px] opacity-80 font-mono">
                    {child.admissionNumber} · {child.gradeLevel}
                  </div>
                </button>
              );
            })}
          </div>
        ) : summary ? (
          <div className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-200">
            <GraduationCap className="w-4 h-4 text-[#1B6E1B]" />
            <span className="font-semibold">{summary.student.fullName}</span>
            <span className="text-xs font-mono text-slate-500">
              {summary.student.admissionNumber} · {summary.student.gradeLevel}
            </span>
          </div>
        ) : (
          <div />
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              mode === 'parent' && selectedChildId
                ? void loadChildDetails(selectedChildId)
                : void loadStudentData()
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${detailLoading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          {summary && (
            <button
              type="button"
              onClick={() =>
                void handleDownloadPdf(
                  `/v1/finance/students/${summary.student.id}/statement.pdf`,
                  `statement-${summary.student.admissionNumber}.pdf`
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" /> Statement PDF
            </button>
          )}
          {mode === 'parent' && selectedChildId && (
            <button
              type="button"
              onClick={() => {
                setStkNotice(null);
                setModal('stk');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold"
            >
              <Smartphone className="w-3.5 h-3.5" /> Pay with M-Pesa
            </button>
          )}
        </div>
      </div>

      {/* Deferred notice when M-Pesa is not enabled */}
      {summary && !summary.mpesaEnabled && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>
            Online M-Pesa STK Push is currently deferred until the school activates Safaricom Daraja credentials. Payments recorded by the bursar via cash, cheque, or bank deposit slip appear here immediately with downloadable official receipts.
          </span>
        </div>
      )}

      {/* KPI cards */}
      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Invoiced</p>
            <p className="mt-1.5 font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              {money(currency, summary.summary.totalInvoiced)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">{summary.invoices.length} invoice(s)</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Paid</p>
            <p className="mt-1.5 font-display text-xl font-bold text-emerald-600 dark:text-emerald-400">
              {money(currency, summary.summary.totalPaid)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">{summary.payments.length} payment(s)</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Outstanding Balance</p>
            <p className="mt-1.5 font-display text-xl font-bold text-amber-600 dark:text-amber-400">
              {money(currency, summary.summary.outstandingBalance)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">Current payable balance</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Credit Balance</p>
            <p className="mt-1.5 font-display text-xl font-bold text-sky-600 dark:text-sky-400">
              {money(currency, summary.summary.creditBalance)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 flex items-center gap-1">
              <Wallet className="w-3 h-3" /> Auto-applied to next term
            </p>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap border-b border-slate-200 dark:border-slate-800 gap-1">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                active
                  ? 'border-[#228B22] text-[#1B6E1B] dark:text-[#4ade80]'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {detailLoading ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
          Refreshing student records…
        </div>
      ) : activeTab === 'overview' && summary ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full min-w-[680px] divide-y divide-slate-200 dark:divide-slate-800">
            <thead className="bg-slate-50 dark:bg-slate-800/50">
              <tr>
                <th className={thClass}>Invoice #</th>
                <th className={thClass}>Term</th>
                <th className={thClass}>Total</th>
                <th className={thClass}>Paid</th>
                <th className={thClass}>Balance</th>
                <th className={thClass}>Due Date</th>
                <th className={thClass}>Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {summary.invoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">
                    No invoices have been issued yet.
                  </td>
                </tr>
              ) : (
                summary.invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className={`${tdClass} font-mono font-medium`}>{inv.invoiceNumber}</td>
                    <td className={tdClass}>{inv.termName ?? 'Term'}</td>
                    <td className={`${tdClass} font-mono`}>{money(currency, inv.totalAmount)}</td>
                    <td className={`${tdClass} font-mono text-emerald-600 dark:text-emerald-400`}>
                      {money(currency, inv.amountPaid)}
                    </td>
                    <td className={`${tdClass} font-mono font-semibold`}>
                      {money(currency, inv.balanceDue)}
                    </td>
                    <td className={`${tdClass} text-xs`}>{inv.dueDate}</td>
                    <td className={tdClass}><StatusBadge status={inv.status} /></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : activeTab === 'schedule' ? (
        !schedule || !schedule.feeStructure ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
            No published fee schedule is available for the current term yet.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {schedule.feeStructure.name}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 capitalize">
                  {schedule.student.gradeName} · {schedule.student.boardingType} Track · {schedule.academicTerm.name}
                </p>
              </div>
              <StatusBadge status="published" />
            </div>

            {[
              {
                title: 'Termly Mandatory Fees',
                total: schedule.totals.mandatoryAll,
                items: schedule.groups.termlyMandatoryFees,
                empty: 'No mandatory items configured.',
              },
              {
                title: 'One-Time New Admissions Fees',
                total: schedule.totals.newAdmissionsOnly,
                items: schedule.groups.oneTimeAdmissionFees,
                empty: 'No one-time admission fees configured.',
              },
              {
                title: 'Optional Add-Ons',
                total: schedule.totals.optionalOptIn,
                items: schedule.groups.optionalAddOns,
                empty: 'No optional add-ons configured.',
              },
            ].map((group) => (
              <div
                key={group.title}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
              >
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">{group.title}</h4>
                  <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                    {money(currency, group.total)}
                  </span>
                </div>
                {group.items.length === 0 ? (
                  <p className="px-4 py-4 text-xs text-slate-500">{group.empty}</p>
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                    {group.items.map((item) => (
                      <li key={item.id} className="px-4 py-3 flex items-center justify-between gap-3 text-sm">
                        <div>
                          <span className="font-medium text-slate-900 dark:text-slate-100">{item.voteheadName}</span>
                          <span className="ml-2 text-[11px] font-mono text-slate-400">{item.voteheadCode}</span>
                          {item.notes && (
                            <p className="text-[11px] text-slate-500 mt-0.5">{item.notes}</p>
                          )}
                        </div>
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {money(currency, item.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )
      ) : activeTab === 'payments' && summary ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full min-w-[680px] divide-y divide-slate-200 dark:divide-slate-800">
            <thead className="bg-slate-50 dark:bg-slate-800/50">
              <tr>
                <th className={thClass}>Receipt #</th>
                <th className={thClass}>Method</th>
                <th className={thClass}>Reference</th>
                <th className={thClass}>Amount</th>
                <th className={thClass}>Date</th>
                <th className={thClass}>Status</th>
                <th className={thClass}>Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {summary.payments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">
                    No payments recorded yet.
                  </td>
                </tr>
              ) : (
                summary.payments.map((p) => (
                  <tr key={p.id}>
                    <td className={`${tdClass} font-mono font-medium`}>{p.receiptNumber ?? '—'}</td>
                    <td className={`${tdClass} uppercase text-xs`}>{p.paymentMethod.replace(/_/g, ' ')}</td>
                    <td className={`${tdClass} font-mono text-xs`}>{p.providerTxRef ?? '—'}</td>
                    <td className={`${tdClass} font-mono font-semibold`}>{money(currency, p.amount)}</td>
                    <td className={`${tdClass} text-xs`}>{p.paidAt.slice(0, 10)}</td>
                    <td className={tdClass}><StatusBadge status={p.status} /></td>
                    <td className={tdClass}>
                      {p.receiptNumber ? (
                        <button
                          type="button"
                          onClick={() =>
                            void handleDownloadPdf(
                              `/v1/finance/payments/${p.id}/receipt.pdf`,
                              `receipt-${p.receiptNumber}.pdf`
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium"
                        >
                          <Download className="w-3.5 h-3.5" /> PDF
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : activeTab === 'ratiba' && mode === 'parent' ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Register a recurring M-Pesa Ratiba standing order plan. Active plans are automatically excluded from arrears reminders.
            </p>
            <button
              type="button"
              onClick={() => setModal('ratiba')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold shrink-0"
            >
              <Plus className="w-3.5 h-3.5" /> New Standing Order
            </button>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full min-w-[640px] divide-y divide-slate-200 dark:divide-slate-800">
              <thead className="bg-slate-50 dark:bg-slate-800/50">
                <tr>
                  <th className={thClass}>Plan Name</th>
                  <th className={thClass}>Phone</th>
                  <th className={thClass}>Amount</th>
                  <th className={thClass}>Frequency</th>
                  <th className={thClass}>Period</th>
                  <th className={thClass}>Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {standingOrders.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-500">
                      No standing orders registered yet.
                    </td>
                  </tr>
                ) : (
                  standingOrders.map((so) => (
                    <tr key={so.id}>
                      <td className={`${tdClass} font-medium text-slate-900 dark:text-slate-100`}>{so.standingOrderName}</td>
                      <td className={`${tdClass} font-mono text-xs`}>{so.phone}</td>
                      <td className={`${tdClass} font-mono font-semibold`}>{money(currency, so.amount)}</td>
                      <td className={`${tdClass} capitalize`}>{so.frequency}</td>
                      <td className={`${tdClass} text-xs`}>{so.startDate} → {so.endDate}</td>
                      <td className={tdClass}><StatusBadge status={so.status} /></td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* Parent Modals */}
      {modal && mode === 'parent' && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {modal === 'stk' ? 'Pay with M-Pesa (STK Push)' : 'Request M-Pesa Ratiba Standing Order'}
              </h3>
              <button type="button" onClick={() => setModal(null)} className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
                <X className="w-4 h-4" />
              </button>
            </div>

            {modal === 'stk' ? (
              <form onSubmit={(e) => void handleStkPush(e)} className="p-5 space-y-4">
                {stkNotice && (
                  <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>{stkNotice}</span>
                  </div>
                )}
                <div>
                  <label className={labelClass}>M-Pesa Phone Number</label>
                  <input required className={inputClass} value={stkPhone} onChange={(e) => setStkPhone(e.target.value)} placeholder="0712345678 or 254712345678" />
                </div>
                <div>
                  <label className={labelClass}>Amount ({currency})</label>
                  <input required type="number" min="1" step="0.01" className={inputClass} value={stkAmount} onChange={(e) => setStkAmount(e.target.value)} />
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setModal(null)} className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700">Close</button>
                  <button type="submit" disabled={busy} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] text-white disabled:opacity-50">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Initiate STK Push
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={(e) => void handleCreateStandingOrder(e)} className="p-5 space-y-4">
                <div>
                  <label className={labelClass}>Plan Name</label>
                  <input required className={inputClass} value={soName} onChange={(e) => setSoName(e.target.value)} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={labelClass}>M-Pesa Phone</label>
                    <input required className={inputClass} value={soPhone} onChange={(e) => setSoPhone(e.target.value)} placeholder="0712345678" />
                  </div>
                  <div>
                    <label className={labelClass}>Amount ({currency})</label>
                    <input required type="number" min="1" step="0.01" className={inputClass} value={soAmount} onChange={(e) => setSoAmount(e.target.value)} />
                  </div>
                </div>
                <div>
                  <label className={labelClass}>Frequency</label>
                  <select className={inputClass} value={soFreq} onChange={(e) => setSoFreq(e.target.value as typeof soFreq)}>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Quarterly</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={labelClass}>Start Date</label>
                    <DatePicker
                      size="lg"
                      required
                      value={soStart}
                      onChange={(val) => {
                        setSoStart(val);
                        if (val && (!soEnd || soEnd < val)) setSoEnd(val);
                      }}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>End Date</label>
                    <DatePicker
                      size="lg"
                      required
                      min={soStart || undefined}
                      value={soEnd}
                      onChange={setSoEnd}
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setModal(null)} className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700">Cancel</button>
                  <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] text-white disabled:opacity-50">
                    Save Request
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
