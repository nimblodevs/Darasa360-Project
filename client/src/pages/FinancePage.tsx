import React, { useEffect, useState, useMemo } from 'react';
import {
  Banknote,
  Check,
  ChevronDown,
  CreditCard,
  DollarSign,
  FileText,
  Filter,
  Plus,
  Receipt,
  Search,
  ShieldAlert,
  Wallet,
  X,
} from 'lucide-react';
import type {
  CreditNoteRecord,
  FeeLineItem,
  FeeScheduleRecord,
  InvoicePaymentRecord,
  InvoiceRecord,
  StudentCreditBalanceRecord,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { PageHeader } from '../components/PageHeader.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

interface SchoolBillingLedgerResponse {
  currency: string;
  metrics: {
    totalBilled: number;
    totalCredited: number;
    totalPaid: number;
    outstandingBalance: number;
    availableCreditBalance: number;
  };
  invoices: InvoiceRecord[];
  payments: InvoicePaymentRecord[];
  creditNotes: CreditNoteRecord[];
  creditBalances: StudentCreditBalanceRecord[];
}

export function FinancePage() {
  const { user, activeContext, hasPermission } = useAuth();
  const { path, navigate } = useRouter();
  const { notify } = useToast();

  const [loading, setLoading] = useState(true);
  const [ledger, setLedger] = useState<SchoolBillingLedgerResponse | null>(null);
  const [feeSchedules, setFeeSchedules] = useState<FeeScheduleRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Modals state
  const [paymentInvoice, setPaymentInvoice] = useState<InvoiceRecord | null>(null);
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payMethod, setPayMethod] = useState<'MPESA' | 'BANK_TRANSFER' | 'CASH' | 'BURSARY' | 'CREDIT_BALANCE'>('MPESA');
  const [payReference, setPayReference] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [paymentBusy, setPaymentBusy] = useState(false);

  const [creditInvoice, setCreditInvoice] = useState<InvoiceRecord | null>(null);
  const [creditAmount, setCreditAmount] = useState<number>(0);
  const [creditTrigger, setCreditTrigger] = useState<'BURSARY_ADJUSTMENT' | 'BILLING_CORRECTION'>('BURSARY_ADJUSTMENT');
  const [creditReason, setCreditReason] = useState('');
  const [creditBusy, setCreditBusy] = useState(false);

  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<FeeScheduleRecord | null>(null);
  const [scheduleName, setScheduleName] = useState('');
  const [scheduleBoarding, setScheduleBoarding] = useState<'DAY' | 'BOARDING' | 'ALL'>('ALL');
  const [scheduleItems, setScheduleItems] = useState<FeeLineItem[]>([]);
  const [scheduleBusy, setScheduleBusy] = useState(false);

  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [activeWallet, setActiveWallet] = useState<StudentCreditBalanceRecord | null>(null);
  const [walletDisposition, setWalletDisposition] = useState<'CARRY_FORWARD' | 'REFUND_PENDING' | 'REFUNDED'>('CARRY_FORWARD');
  const [walletNotes, setWalletNotes] = useState('');
  const [walletBusy, setWalletBusy] = useState(false);

  const schoolId = activeContext?.schoolId;
  const canManage = Boolean(user?.isPlatformAdmin) || hasPermission('finance.manage');

  // Derive sub-view from path
  const subView = useMemo(() => {
    if (path.startsWith('/app/finance/invoices')) return 'invoices';
    if (path.startsWith('/app/finance/payments')) return 'payments';
    if (path.startsWith('/app/finance/credit-notes')) return 'creditNotes';
    if (path.startsWith('/app/finance/fee-schedules')) return 'schedules';
    if (path.startsWith('/app/finance/wallets')) return 'wallets';
    return 'overview';
  }, [path]);

  const loadData = async () => {
    if (!schoolId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [ledgerRes, schedulesRes] = await Promise.all([
        apiFetch<SchoolBillingLedgerResponse>(`/schools/${schoolId}/billing/ledger`),
        apiFetch<{ feeSchedules: FeeScheduleRecord[] }>(`/schools/${schoolId}/billing/fee-schedules`),
      ]);
      setLedger(ledgerRes);
      setFeeSchedules(schedulesRes.feeSchedules ?? []);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load billing data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [schoolId]);

  const filteredInvoices = useMemo(() => {
    if (!ledger?.invoices) return [];
    const q = searchQuery.trim().toLowerCase();
    return ledger.invoices.filter((inv) => {
      const matchesStatus = statusFilter === 'ALL' || inv.status === statusFilter;
      const matchesQuery =
        !q ||
        inv.invoiceNumber.toLowerCase().includes(q) ||
        (inv.studentName ?? '').toLowerCase().includes(q) ||
        (inv.admissionNumber ?? '').toLowerCase().includes(q) ||
        (inv.notes ?? '').toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [ledger?.invoices, searchQuery, statusFilter]);

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentInvoice) return;
    setPaymentBusy(true);
    try {
      await apiFetch(`/invoices/${paymentInvoice.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(payAmount),
          method: payMethod,
          reference: payReference || null,
          notes: payNotes || null,
        }),
      });
      notify('success', 'Payment recorded successfully.');
      setPaymentInvoice(null);
      void loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to record payment.');
    } finally {
      setPaymentBusy(false);
    }
  };

  const handleIssueCreditNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creditInvoice) return;
    setCreditBusy(true);
    try {
      await apiFetch(`/invoices/${creditInvoice.id}/credit-notes`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(creditAmount),
          triggerEvent: creditTrigger,
          reason: creditReason,
        }),
      });
      notify('success', 'Credit note issued successfully.');
      setCreditInvoice(null);
      void loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to issue credit note.');
    } finally {
      setCreditBusy(false);
    }
  };

  const handleUpdateWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWallet) return;
    setWalletBusy(true);
    try {
      await apiFetch(`/credit-balances/${activeWallet.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          disposition: walletDisposition,
          notes: walletNotes || null,
        }),
      });
      notify('success', 'Surplus wallet disposition updated.');
      setWalletModalOpen(false);
      setActiveWallet(null);
      void loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update surplus wallet.');
    } finally {
      setWalletBusy(false);
    }
  };

  if (!schoolId) {
    return (
      <AppShell title="Finance & Fees" breadcrumb="Finance">
        <div className="p-8 text-center">
          <ShieldAlert className="w-10 h-10 text-amber-500 mx-auto" />
          <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
            Select a School Context
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Please select a specific school context using the top navigation switcher to view and manage school finances.
          </p>
        </div>
      </AppShell>
    );
  }

  const currency = ledger?.currency ?? 'KES';
  const metrics = ledger?.metrics ?? {
    totalBilled: 0,
    totalCredited: 0,
    totalPaid: 0,
    outstandingBalance: 0,
    availableCreditBalance: 0,
  };

  return (
    <AppShell title="Finance & Fees" breadcrumb="Finance">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        <PageHeader
          title="Finance & Billing Ledger"
          subtitle="Manage student fee invoices, payment receipts, credit notes, surplus wallets, and fee schedule vote heads."
          actions={
            canManage ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingSchedule(null);
                    setScheduleName('');
                    setScheduleBoarding('ALL');
                    setScheduleItems([
                      { voteHeadId: 'vh-tuition', name: 'Term Tuition', behavior: 'PRO_RATABLE', amount: 45000 },
                      { voteHeadId: 'vh-levy', name: 'Activity & ICT Levy', behavior: 'TRACK_SPECIFIC', amount: 8500 },
                    ]);
                    setScheduleModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white shadow-sm transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  <span>Configure Fee Schedule</span>
                </button>
              </div>
            ) : undefined
          }
        />

        {/* Metrics KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Billed</p>
            <p className="mt-1.5 font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              {currency} {metrics.totalBilled.toLocaleString()}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Collected</p>
            <p className="mt-1.5 font-display text-xl font-bold text-emerald-600 dark:text-emerald-400">
              {currency} {metrics.totalPaid.toLocaleString()}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Outstanding Balance</p>
            <p className="mt-1.5 font-display text-xl font-bold text-amber-600 dark:text-amber-400">
              {currency} {metrics.outstandingBalance.toLocaleString()}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Credited / Bursary</p>
            <p className="mt-1.5 font-display text-xl font-bold text-sky-600 dark:text-sky-400">
              {currency} {metrics.totalCredited.toLocaleString()}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Surplus Wallets</p>
            <p className="mt-1.5 font-display text-xl font-bold text-purple-600 dark:text-purple-400">
              {currency} {metrics.availableCreditBalance.toLocaleString()}
            </p>
          </div>
        </div>

        {/* Sub-navigation Tabs */}
        <div className="flex border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
          {[
            { id: 'overview', label: 'Overview', path: '/app/finance', icon: Banknote },
            { id: 'invoices', label: `Invoices (${ledger?.invoices.length ?? 0})`, path: '/app/finance/invoices', icon: FileText },
            { id: 'payments', label: `Payments (${ledger?.payments.length ?? 0})`, path: '/app/finance/payments', icon: Receipt },
            { id: 'creditNotes', label: `Credit Notes (${ledger?.creditNotes.length ?? 0})`, path: '/app/finance/credit-notes', icon: DollarSign },
            { id: 'schedules', label: `Fee Schedules (${feeSchedules.length})`, path: '/app/finance/fee-schedules', icon: Wallet },
            { id: 'wallets', label: `Surplus Wallets (${ledger?.creditBalances.length ?? 0})`, path: '/app/finance/wallets', icon: CreditCard },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = subView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => navigate(tab.path)}
                className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                  isActive
                    ? 'border-[#228B22] text-[#228B22] dark:text-[#4ade80]'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Sub-View Renderers */}
        {subView === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Recent Invoices
                </h3>
                <div className="space-y-3">
                  {ledger?.invoices.slice(0, 5).map((inv) => (
                    <div key={inv.id} className="flex items-center justify-between p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                      <div>
                        <p className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">{inv.invoiceNumber}</p>
                        <p className="text-xs text-slate-500 mt-0.5">{inv.studentName ?? 'Student'} · {inv.invoiceType}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">{currency} {inv.originalAmount.toLocaleString()}</p>
                        <span className="text-[10px] uppercase font-semibold text-emerald-600">{inv.status}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Recent Payments & Receipts
                </h3>
                <div className="space-y-3">
                  {ledger?.payments.slice(0, 5).map((p) => (
                    <div key={p.id} className="flex items-center justify-between p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                      <div>
                        <p className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">{p.receiptNumber}</p>
                        <p className="text-xs text-slate-500 mt-0.5">Method: {p.method} {p.reference ? `(${p.reference})` : ''}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono text-xs font-bold text-emerald-600">{currency} {p.amount.toLocaleString()}</p>
                        <p className="text-[10px] text-slate-400">{new Date(p.paidAt).toLocaleDateString()}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {subView === 'invoices' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[240px] max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search invoices by number, student, or admission..."
                  className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500">Status:</span>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-200"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="ISSUED">Issued</option>
                  <option value="PARTIALLY_PAID">Partially Paid</option>
                  <option value="PAID">Paid</option>
                  <option value="VOID">Void</option>
                </select>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              {filteredInvoices.length === 0 ? (
                <div className="p-12 text-center">
                  <FileText className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="mt-3 text-sm font-medium text-slate-900 dark:text-slate-100">No invoices found</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] font-medium text-slate-500">
                        <th className="px-5 py-3">Invoice #</th>
                        <th className="px-5 py-3">Student</th>
                        <th className="px-5 py-3">Type</th>
                        <th className="px-5 py-3">Original</th>
                        <th className="px-5 py-3">Paid</th>
                        <th className="px-5 py-3">Outstanding</th>
                        <th className="px-5 py-3">Status</th>
                        {canManage && <th className="px-5 py-3 text-right">Actions</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {filteredInvoices.map((inv) => (
                        <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {inv.invoiceNumber}
                          </td>
                          <td className="px-5 py-3">
                            <p className="font-medium text-slate-900 dark:text-slate-100">{inv.studentName ?? 'Student'}</p>
                            {inv.admissionNumber && (
                              <p className="text-xs text-slate-500 font-mono">{inv.admissionNumber}</p>
                            )}
                          </td>
                          <td className="px-5 py-3 text-xs text-slate-600 dark:text-slate-400">{inv.invoiceType}</td>
                          <td className="px-5 py-3 font-mono text-xs">{currency} {inv.originalAmount.toLocaleString()}</td>
                          <td className="px-5 py-3 font-mono text-xs text-emerald-600">{currency} {inv.paidAmount.toLocaleString()}</td>
                          <td className="px-5 py-3 font-mono text-xs font-semibold text-amber-600">{currency} {inv.outstandingBalance.toLocaleString()}</td>
                          <td className="px-5 py-3">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                                inv.status === 'PAID'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-400'
                                  : inv.status === 'PARTIALLY_PAID'
                                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/10 dark:text-amber-400'
                                    : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {inv.status}
                            </span>
                          </td>
                          {canManage && (
                            <td className="px-5 py-3 text-right space-x-2">
                              {inv.status !== 'PAID' && inv.status !== 'VOID' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPaymentInvoice(inv);
                                    setPayAmount(inv.outstandingBalance);
                                  }}
                                  className="px-2.5 py-1 text-xs font-medium rounded-md bg-[#228B22] text-white hover:bg-[#1B6E1B]"
                                >
                                  Record Payment
                                </button>
                              )}
                              {inv.status !== 'VOID' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCreditInvoice(inv);
                                    setCreditAmount(inv.outstandingBalance);
                                  }}
                                  className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                                >
                                  Issue Credit Note
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {subView === 'payments' && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            {ledger?.payments.length === 0 ? (
              <div className="p-12 text-center">
                <Receipt className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="mt-3 text-sm font-medium text-slate-900 dark:text-slate-100">No payment receipts recorded</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] font-medium text-slate-500">
                      <th className="px-5 py-3">Receipt #</th>
                      <th className="px-5 py-3">Student</th>
                      <th className="px-5 py-3">Method</th>
                      <th className="px-5 py-3">Reference</th>
                      <th className="px-5 py-3">Amount</th>
                      <th className="px-5 py-3 text-right">Recorded At</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {ledger?.payments.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">{p.receiptNumber}</td>
                        <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">{p.studentId}</td>
                        <td className="px-5 py-3 text-xs uppercase font-medium">{p.method}</td>
                        <td className="px-5 py-3 font-mono text-xs text-slate-600">{p.reference ?? '—'}</td>
                        <td className="px-5 py-3 font-mono text-xs font-bold text-emerald-600">{currency} {p.amount.toLocaleString()}</td>
                        <td className="px-5 py-3 text-right font-mono text-xs text-slate-500">{new Date(p.paidAt).toLocaleDateString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {subView === 'creditNotes' && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            {ledger?.creditNotes.length === 0 ? (
              <div className="p-12 text-center">
                <DollarSign className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="mt-3 text-sm font-medium text-slate-900 dark:text-slate-100">No credit notes issued</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] font-medium text-slate-500">
                      <th className="px-5 py-3">Credit Note #</th>
                      <th className="px-5 py-3">Trigger</th>
                      <th className="px-5 py-3">Reason</th>
                      <th className="px-5 py-3">Amount</th>
                      <th className="px-5 py-3 text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {ledger?.creditNotes.map((cn) => (
                      <tr key={cn.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-5 py-3 font-mono text-xs font-semibold">{cn.creditNoteNumber}</td>
                        <td className="px-5 py-3 text-xs uppercase font-medium">{cn.triggerEvent}</td>
                        <td className="px-5 py-3 text-xs text-slate-600">{cn.reason}</td>
                        <td className="px-5 py-3 font-mono text-xs font-bold text-sky-600">{currency} {cn.amount.toLocaleString()}</td>
                        <td className="px-5 py-3 text-right font-mono text-xs text-slate-500">{new Date(cn.createdAt).toLocaleDateString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {subView === 'schedules' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {feeSchedules.map((sch) => (
                <div key={sch.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="font-display font-semibold text-slate-900 dark:text-slate-100">{sch.name}</h3>
                      <p className="text-xs text-slate-500 mt-0.5">Boarding: {sch.boardingType}</p>
                    </div>
                    {sch.isDefault && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                        Default
                      </span>
                    )}
                  </div>
                  <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-3">
                    <p className="text-xs font-medium text-slate-500">Line Item Vote Heads:</p>
                    {sch.lineItems.map((item, idx) => (
                      <div key={idx} className="flex justify-between text-xs">
                        <span className="text-slate-700 dark:text-slate-300">{item.name} ({item.behavior})</span>
                        <span className="font-mono font-medium">{currency} {item.amount.toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {subView === 'wallets' && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            {ledger?.creditBalances.length === 0 ? (
              <div className="p-12 text-center">
                <CreditCard className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="mt-3 text-sm font-medium text-slate-900 dark:text-slate-100">No surplus wallet balances</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] font-medium text-slate-500">
                      <th className="px-5 py-3">Student</th>
                      <th className="px-5 py-3">Available Balance</th>
                      <th className="px-5 py-3">Disposition</th>
                      <th className="px-5 py-3">Notes</th>
                      {canManage && <th className="px-5 py-3 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {ledger?.creditBalances.map((cb) => (
                      <tr key={cb.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">{cb.studentName ?? cb.studentId}</td>
                        <td className="px-5 py-3 font-mono text-xs font-bold text-purple-600">{currency} {cb.availableBalance.toLocaleString()}</td>
                        <td className="px-5 py-3 text-xs uppercase font-semibold">{cb.disposition}</td>
                        <td className="px-5 py-3 text-xs text-slate-600">{cb.notes ?? '—'}</td>
                        {canManage && (
                          <td className="px-5 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setActiveWallet(cb);
                                setWalletDisposition(cb.disposition);
                                setWalletNotes(cb.notes ?? '');
                                setWalletModalOpen(true);
                              }}
                              className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50"
                            >
                              Manage Disposition
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Record Payment Modal */}
        {paymentInvoice && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-5">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Record Payment for {paymentInvoice.invoiceNumber}
                </h3>
                <button type="button" onClick={() => setPaymentInvoice(null)} className="text-slate-400 hover:text-slate-600">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleRecordPayment} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Payment Amount</label>
                  <input
                    type="number"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(Number(e.target.value))}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Payment Method</label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as any)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="MPESA">M-Pesa</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="CASH">Cash</option>
                    <option value="BURSARY">Bursary</option>
                    <option value="CREDIT_BALANCE">Surplus Wallet Balance</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Transaction Reference</label>
                  <input
                    type="text"
                    value={payReference}
                    onChange={(e) => setPayReference(e.target.value)}
                    placeholder="e.g. MPESA TX ID or Bank Slip Code"
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Notes / Description</label>
                  <input
                    type="text"
                    value={payNotes}
                    onChange={(e) => setPayNotes(e.target.value)}
                    placeholder="Optional remarks"
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="flex justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setPaymentInvoice(null)}
                    className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={paymentBusy}
                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] text-white hover:bg-[#1B6E1B] disabled:opacity-50"
                  >
                    {paymentBusy ? 'Recording...' : 'Save Payment'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Issue Credit Note Modal */}
        {creditInvoice && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-5">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Issue Credit Note for {creditInvoice.invoiceNumber}
                </h3>
                <button type="button" onClick={() => setCreditInvoice(null)} className="text-slate-400 hover:text-slate-600">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleIssueCreditNote} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Credit Amount</label>
                  <input
                    type="number"
                    required
                    value={creditAmount}
                    onChange={(e) => setCreditAmount(Number(e.target.value))}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Trigger Event</label>
                  <select
                    value={creditTrigger}
                    onChange={(e) => setCreditTrigger(e.target.value as any)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="BURSARY_ADJUSTMENT">Bursary / Scholarship Adjustment</option>
                    <option value="BILLING_CORRECTION">Billing Correction / Waiver</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Reason for Credit Note</label>
                  <textarea
                    required
                    rows={3}
                    value={creditReason}
                    onChange={(e) => setCreditReason(e.target.value)}
                    placeholder="Provide justification for audit compliance"
                    className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="flex justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setCreditInvoice(null)}
                    className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={creditBusy}
                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] text-white hover:bg-[#1B6E1B] disabled:opacity-50"
                  >
                    {creditBusy ? 'Issuing...' : 'Issue Credit Note'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Surplus Wallet Disposition Modal */}
        {walletModalOpen && activeWallet && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-5">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Manage Surplus Wallet Balance
                </h3>
                <button type="button" onClick={() => setWalletModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleUpdateWallet} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Disposition Strategy</label>
                  <select
                    value={walletDisposition}
                    onChange={(e) => setWalletDisposition(e.target.value as any)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="CARRY_FORWARD">Carry Forward to Next Term</option>
                    <option value="REFUND_PENDING">Pending Refund to Parent</option>
                    <option value="REFUNDED">Refunded</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Notes / Audit Remarks</label>
                  <textarea
                    rows={3}
                    value={walletNotes}
                    onChange={(e) => setWalletNotes(e.target.value)}
                    placeholder="Optional remarks"
                    className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="flex justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setWalletModalOpen(false)}
                    className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={walletBusy}
                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] text-white hover:bg-[#1B6E1B] disabled:opacity-50"
                  >
                    {walletBusy ? 'Saving...' : 'Update Disposition'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
