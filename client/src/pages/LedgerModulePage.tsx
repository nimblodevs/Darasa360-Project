import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  BookOpenCheck,
  CheckCircle2,
  Download,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { apiFetch, apiFetchBlob, downloadBlob } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { DatePicker } from '../components/ui/index.ts';

export type LedgerSection =
  | 'overview'
  | 'accounts'
  | 'periods'
  | 'journals'
  | 'trial-balance'
  | 'profit-and-loss'
  | 'balance-sheet';

interface LedgerAccount {
  id: string;
  code: string;
  name: string;
  accountType: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
  normalBalance: 'DEBIT' | 'CREDIT';
  description: string | null;
  isSystem: boolean;
  isActive: boolean;
}

interface FiscalPeriod {
  id: string;
  periodYear: number;
  periodMonth: number;
  label: string;
  startDate: string;
  endDate: string;
  status: 'OPEN' | 'CLOSED';
  closedAt: string | null;
  notes: string | null;
}

interface JournalLine {
  id: string;
  accountCode: string;
  accountName: string;
  debitCents: number;
  creditCents: number;
  description: string | null;
}

interface JournalEntry {
  id: string;
  journalNumber: string;
  entryDate: string;
  sourceType: string;
  reference: string | null;
  description: string;
  status: 'DRAFT' | 'SUBMITTED' | 'RETURNED' | 'POSTED' | 'REVERSED';
  totalDebitCents: number;
  totalCreditCents: number;
  returnReason: string | null;
  createdBy: string;
  postedBy: string | null;
  postedAt: string | null;
  lines: JournalLine[];
}

interface TrialBalanceRow {
  accountId: string;
  code: string;
  name: string;
  accountType: string;
  debitTotalCents: number;
  creditTotalCents: number;
  netDebitCents: number;
  netCreditCents: number;
}

interface TrialBalanceReport {
  asOfDate: string;
  rows: TrialBalanceRow[];
  totalDebitCents: number;
  totalCreditCents: number;
  isBalanced: boolean;
}

interface StatementLine {
  code: string;
  name: string;
  amountCents: number;
}

interface ProfitAndLossReport {
  fromDate: string;
  toDate: string;
  incomeLines: StatementLine[];
  expenseLines: StatementLine[];
  totalIncomeCents: number;
  totalExpenseCents: number;
  netSurplusCents: number;
}

interface BalanceSheetReport {
  asOfDate: string;
  assetLines: StatementLine[];
  liabilityLines: StatementLine[];
  equityLines: StatementLine[];
  currentPeriodSurplusCents: number;
  totalAssetsCents: number;
  totalLiabilitiesCents: number;
  totalEquityCents: number;
  isBalanced: boolean;
}

function fmtKes(cents: number): string {
  return `KES ${(cents / 100).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

const SECTION_TABS: Array<{ id: LedgerSection; label: string; path: string }> = [
  { id: 'overview', label: 'Overview', path: '/app/ledger' },
  { id: 'accounts', label: 'Chart of Accounts', path: '/app/ledger/accounts' },
  { id: 'periods', label: 'Fiscal Periods', path: '/app/ledger/periods' },
  { id: 'journals', label: 'Journals', path: '/app/ledger/journals' },
  { id: 'trial-balance', label: 'Trial Balance', path: '/app/ledger/trial-balance' },
  { id: 'profit-and-loss', label: 'Income & Expense', path: '/app/ledger/profit-and-loss' },
  { id: 'balance-sheet', label: 'Balance Sheet', path: '/app/ledger/balance-sheet' },
];

const STATUS_STYLES: Record<string, string> = {
  POSTED: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
  OPEN: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
  SUBMITTED: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
  RETURNED: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800',
  REVERSED: 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  CLOSED: 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  DRAFT: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800',
};

export function LedgerModulePage({ section }: { section: LedgerSection }) {
  const { navigate } = useRouter();
  const { hasPermission, user } = useAuth();
  const { notify } = useToast();
  const toast = {
    success: (message: string) => notify('success', message),
    error: (message: string) => notify('error', message),
  };

  const canManage = Boolean(user?.isPlatformAdmin || hasPermission('ledger.manage') || hasPermission('ledger.approve'));
  const canApprove = Boolean(user?.isPlatformAdmin || hasPermission('ledger.approve'));

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [periods, setPeriods] = useState<FiscalPeriod[]>([]);
  const [journals, setJournals] = useState<JournalEntry[]>([]);
  const [trialBalance, setTrialBalance] = useState<TrialBalanceReport | null>(null);
  const [pnl, setPnl] = useState<ProfitAndLossReport | null>(null);
  const [balanceSheet, setBalanceSheet] = useState<BalanceSheetReport | null>(null);

  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [expandedJournalId, setExpandedJournalId] = useState<string | null>(null);

  // Modals
  const [showNewAccount, setShowNewAccount] = useState(false);
  const [newAcct, setNewAcct] = useState({ code: '', name: '', accountType: 'EXPENSE' as LedgerAccount['accountType'], description: '' });
  const [showNewPeriod, setShowNewPeriod] = useState(false);
  const [newPeriod, setNewPeriod] = useState({
    periodYear: new Date().getUTCFullYear(),
    periodMonth: new Date().getUTCMonth() + 1,
  });
  const [showJournalComposer, setShowJournalComposer] = useState(false);
  const [journalDraft, setJournalDraft] = useState({
    entryDate: new Date().toISOString().slice(0, 10),
    description: '',
    reference: '',
    lines: [
      { accountCode: '5400', debit: '', credit: '', description: '' },
      { accountCode: '1110', debit: '', credit: '', description: '' },
    ],
  });
  const [actionModal, setActionModal] = useState<{
    kind: 'return' | 'reverse' | 'close-period';
    targetId: string;
    label: string;
  } | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [accts, perds, jrns, tb, pl, bs] = await Promise.all([
        apiFetch<LedgerAccount[]>('/v1/ledger/accounts?includeInactive=true'),
        apiFetch<FiscalPeriod[]>('/v1/ledger/periods'),
        apiFetch<JournalEntry[]>('/v1/ledger/journals'),
        apiFetch<TrialBalanceReport>('/v1/ledger/reports/trial-balance'),
        apiFetch<ProfitAndLossReport>('/v1/ledger/reports/profit-and-loss'),
        apiFetch<BalanceSheetReport>('/v1/ledger/reports/balance-sheet'),
      ]);
      setAccounts(accts);
      setPeriods(perds);
      setJournals(jrns);
      setTrialBalance(tb);
      setPnl(pl);
      setBalanceSheet(bs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load General Ledger data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const draftTotals = useMemo(() => {
    const debitCents = journalDraft.lines.reduce((a, l) => a + Math.round((Number(l.debit) || 0) * 100), 0);
    const creditCents = journalDraft.lines.reduce((a, l) => a + Math.round((Number(l.credit) || 0) * 100), 0);
    return { debitCents, creditCents, balanced: debitCents > 0 && debitCents === creditCents };
  }, [journalDraft.lines]);

  const filteredAccounts = useMemo(
    () => accounts.filter((a) => typeFilter === 'ALL' || a.accountType === typeFilter),
    [accounts, typeFilter]
  );

  const filteredJournals = useMemo(
    () => journals.filter((j) => statusFilter === 'ALL' || j.status === statusFilter),
    [journals, statusFilter]
  );

  const handleSeedCoa = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ addedCount: number }>('/v1/ledger/accounts/seed-standard', {
        method: 'POST',
      });
      toast.success(`Standard Kenyan school CoA synced (${res.addedCount} new account(s)).`);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to seed chart of accounts.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/v1/ledger/accounts', {
        method: 'POST',
        body: JSON.stringify(newAcct),
      });
      toast.success('Account created.');
      setShowNewAccount(false);
      setNewAcct({ code: '', name: '', accountType: 'EXPENSE', description: '' });
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create account.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenPeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/v1/ledger/periods', {
        method: 'POST',
        body: JSON.stringify(newPeriod),
      });
      toast.success('Fiscal period opened.');
      setShowNewPeriod(false);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to open fiscal period.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftTotals.balanced) {
      toast.error('Journal entry debits and credits must balance exactly.');
      return;
    }
    setBusy(true);
    try {
      await apiFetch('/v1/ledger/journals', {
        method: 'POST',
        body: JSON.stringify({
          entryDate: journalDraft.entryDate,
          description: journalDraft.description,
          reference: journalDraft.reference || undefined,
          sourceType: 'MANUAL',
          lines: journalDraft.lines.map((l) => ({
            accountCode: l.accountCode,
            debitCents: Math.round((Number(l.debit) || 0) * 100),
            creditCents: Math.round((Number(l.credit) || 0) * 100),
            description: l.description || undefined,
          })),
        }),
      });
      toast.success('Draft journal created.');
      setShowJournalComposer(false);
      setJournalDraft({
        entryDate: new Date().toISOString().slice(0, 10),
        description: '',
        reference: '',
        lines: [
          { accountCode: '5400', debit: '', credit: '', description: '' },
          { accountCode: '1110', debit: '', credit: '', description: '' },
        ],
      });
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create journal.');
    } finally {
      setBusy(false);
    }
  };

  const handleJournalSimpleAction = async (journalId: string, action: 'submit' | 'approve') => {
    setBusy(true);
    try {
      await apiFetch(`/v1/ledger/journals/${journalId}/${action}`, { method: 'POST' });
      toast.success(action === 'submit' ? 'Journal submitted for approval.' : 'Journal approved and posted.');
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Failed to ${action} journal.`);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionModal) return;
    setBusy(true);
    try {
      if (actionModal.kind === 'return') {
        await apiFetch(`/v1/ledger/journals/${actionModal.targetId}/return`, {
          method: 'POST',
          body: JSON.stringify({ returnReason: actionReason }),
        });
        toast.success('Journal returned for correction.');
      } else if (actionModal.kind === 'reverse') {
        await apiFetch(`/v1/ledger/journals/${actionModal.targetId}/reverse`, {
          method: 'POST',
          body: JSON.stringify({
            reversalDate: new Date().toISOString().slice(0, 10),
            reason: actionReason,
          }),
        });
        toast.success('Reversal journal posted.');
      } else {
        await apiFetch(`/v1/ledger/periods/${actionModal.targetId}/close`, {
          method: 'POST',
          body: JSON.stringify({ notes: actionReason || undefined }),
        });
        toast.success('Fiscal period closed and locked.');
      }
      setActionModal(null);
      setActionReason('');
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadTrialBalanceCsv = async () => {
    try {
      const { blob, filename } = await apiFetchBlob('/v1/ledger/reports/trial-balance.csv');
      downloadBlob(blob, filename ?? 'trial-balance.csv');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'CSV export failed.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-display font-bold tracking-tight text-slate-900 dark:text-slate-100">
            General Ledger
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Double-entry chart of accounts, fiscal period controls, and real-time financial statements.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => setShowJournalComposer(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-3.5 py-2 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              New Journal
            </button>
          )}
        </div>
      </div>

      {/* Section Tabs */}
      <div className="flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800 pb-px">
        {SECTION_TABS.map((tab) => {
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => navigate(tab.path)}
              className={`whitespace-nowrap px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors ${
                active
                  ? 'border-[#228B22] text-[#1B6E1B] dark:text-emerald-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((k) => (
            <div key={k} className="h-24 animate-pulse rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
          ))}
        </div>
      ) : (
        <>
          {/* OVERVIEW */}
          {section === 'overview' && (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Assets</div>
                  <div className="mt-2 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {fmtKes(balanceSheet?.totalAssetsCents ?? 0)}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {balanceSheet?.isBalanced ? 'Balance sheet in equilibrium' : 'Variance detected'}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Liabilities</div>
                  <div className="mt-2 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {fmtKes(balanceSheet?.totalLiabilitiesCents ?? 0)}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">Includes payroll &amp; statutory payables</div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Period Surplus / (Deficit)</div>
                  <div className={`mt-2 font-mono text-xl font-bold tabular-nums ${(pnl?.netSurplusCents ?? 0) >= 0 ? 'text-[#1B6E1B] dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                    {fmtKes(pnl?.netSurplusCents ?? 0)}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    Income {fmtKes(pnl?.totalIncomeCents ?? 0)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Posted Journals</div>
                  <div className="mt-2 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {journals.filter((j) => j.status === 'POSTED').length}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {journals.filter((j) => j.status === 'SUBMITTED').length} awaiting approval
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Recent Journal Activity</h2>
                  <button
                    type="button"
                    onClick={() => navigate('/app/ledger/journals')}
                    className="text-xs font-semibold text-[#1B6E1B] dark:text-emerald-400 hover:underline"
                  >
                    View all journals
                  </button>
                </div>
                {journals.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">No journal entries posted yet.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400">
                        <tr>
                          <th className="px-5 py-2.5 font-semibold">Entry #</th>
                          <th className="px-4 py-2.5 font-semibold">Date</th>
                          <th className="px-4 py-2.5 font-semibold">Source</th>
                          <th className="px-4 py-2.5 font-semibold">Description</th>
                          <th className="px-4 py-2.5 font-semibold text-right">Amount</th>
                          <th className="px-5 py-2.5 font-semibold">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {journals.slice(0, 8).map((j) => (
                          <tr key={j.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                            <td className="px-5 py-3 font-mono font-medium text-slate-900 dark:text-slate-100">{j.journalNumber}</td>
                            <td className="px-4 py-3 font-mono text-slate-500">{j.entryDate}</td>
                            <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{j.sourceType.replace(/_/g, ' ')}</td>
                            <td className="px-4 py-3 text-slate-800 dark:text-slate-200 max-w-xs truncate">{j.description}</td>
                            <td className="px-4 py-3 font-mono tabular-nums text-right text-slate-900 dark:text-slate-100">{fmtKes(j.totalDebitCents)}</td>
                            <td className="px-5 py-3">
                              <span className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold ${STATUS_STYLES[j.status] ?? ''}`}>
                                {j.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* CHART OF ACCOUNTS */}
          {section === 'accounts' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {['ALL', 'ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'].map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTypeFilter(t)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                        typeFilter === t
                          ? 'bg-[#228B22] text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                {canManage && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSeedCoa()}
                      disabled={busy}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Sync Standard CoA
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowNewAccount(true)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add Account
                    </button>
                  </div>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                    <tr>
                      <th className="px-5 py-2.5 font-semibold">Code</th>
                      <th className="px-4 py-2.5 font-semibold">Account Name</th>
                      <th className="px-4 py-2.5 font-semibold">Type</th>
                      <th className="px-4 py-2.5 font-semibold">Normal Balance</th>
                      <th className="px-5 py-2.5 font-semibold">Control</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredAccounts.map((a) => (
                      <tr key={a.id}>
                        <td className="px-5 py-2.5 font-mono font-semibold text-slate-900 dark:text-slate-100">{a.code}</td>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-slate-900 dark:text-slate-100">{a.name}</div>
                          {a.description && <div className="text-[11px] text-slate-500">{a.description}</div>}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{a.accountType}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-300">{a.normalBalance}</td>
                        <td className="px-5 py-2.5 text-slate-500">{a.isSystem ? 'System' : 'Custom'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* FISCAL PERIODS */}
          {section === 'periods' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Fiscal Accounting Periods</h2>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => setShowNewPeriod(true)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <Plus className="h-3.5 w-3.5" /> Open Period
                  </button>
                )}
              </div>
              {periods.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">No fiscal periods configured yet.</div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                    <tr>
                      <th className="px-5 py-2.5 font-semibold">Period</th>
                      <th className="px-4 py-2.5 font-semibold">Date Range</th>
                      <th className="px-4 py-2.5 font-semibold">Status</th>
                      <th className="px-5 py-2.5 font-semibold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {periods.map((p) => (
                      <tr key={p.id}>
                        <td className="px-5 py-3 font-mono font-semibold text-slate-900 dark:text-slate-100">{p.label}</td>
                        <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-300">
                          {p.startDate} to {p.endDate}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold ${STATUS_STYLES[p.status]}`}>
                            {p.status}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right">
                          {p.status === 'OPEN' && canApprove ? (
                            <button
                              type="button"
                              onClick={() => {
                                setActionReason('');
                                setActionModal({ kind: 'close-period', targetId: p.id, label: p.label });
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              <Lock className="h-3 w-3" /> Close &amp; Lock
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              {p.closedAt ? `Closed ${p.closedAt.slice(0, 10)}` : '—'}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* JOURNALS */}
          {section === 'journals' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
                <div className="flex flex-wrap gap-1.5">
                  {['ALL', 'DRAFT', 'SUBMITTED', 'RETURNED', 'POSTED', 'REVERSED'].map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                        statusFilter === st
                          ? 'bg-[#228B22] text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
              {filteredJournals.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">No journal entries match the selected filter.</div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredJournals.map((j) => {
                    const expanded = expandedJournalId === j.id;
                    return (
                      <div key={j.id} className="px-5 py-3.5">
                        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                          <button
                            type="button"
                            onClick={() => setExpandedJournalId(expanded ? null : j.id)}
                            className="text-left flex-1 min-w-0"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">{j.journalNumber}</span>
                              <span className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-semibold ${STATUS_STYLES[j.status] ?? ''}`}>
                                {j.status}
                              </span>
                              <span className="font-mono text-[11px] text-slate-500">{j.entryDate}</span>
                              <span className="text-[11px] text-slate-500">{j.sourceType.replace(/_/g, ' ')}</span>
                            </div>
                            <div className="mt-1 text-xs text-slate-700 dark:text-slate-300">{j.description}</div>
                            {j.returnReason && (
                              <div className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">
                                Returned: {j.returnReason}
                              </div>
                            )}
                          </button>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <span className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {fmtKes(j.totalDebitCents)}
                            </span>
                            {(j.status === 'DRAFT' || j.status === 'RETURNED') && canManage && (
                              <button
                                type="button"
                                onClick={() => void handleJournalSimpleAction(j.id, 'submit')}
                                disabled={busy}
                                className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300"
                              >
                                <Send className="h-3 w-3" /> Submit
                              </button>
                            )}
                            {j.status === 'SUBMITTED' && canApprove && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActionReason('');
                                    setActionModal({ kind: 'return', targetId: j.id, label: j.journalNumber });
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-rose-300 px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300"
                                >
                                  <Undo2 className="h-3 w-3" /> Return
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleJournalSimpleAction(j.id, 'approve')}
                                  disabled={busy}
                                  className="inline-flex items-center gap-1 rounded-md bg-[#228B22] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1B6E1B]"
                                >
                                  <CheckCircle2 className="h-3 w-3" /> Approve &amp; Post
                                </button>
                              </>
                            )}
                            {j.status === 'POSTED' && canApprove && (
                              <button
                                type="button"
                                onClick={() => {
                                  setActionReason('');
                                  setActionModal({ kind: 'reverse', targetId: j.id, label: j.journalNumber });
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300"
                              >
                                <RotateCcw className="h-3 w-3" /> Reverse
                              </button>
                            )}
                          </div>
                        </div>

                        {expanded && (
                          <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                            <table className="w-full text-left text-[11px]">
                              <thead className="text-slate-500">
                                <tr>
                                  <th className="px-3 py-2 font-semibold">Account</th>
                                  <th className="px-3 py-2 font-semibold">Description</th>
                                  <th className="px-3 py-2 font-semibold text-right">Debit (KES)</th>
                                  <th className="px-3 py-2 font-semibold text-right">Credit (KES)</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                                {j.lines.map((line) => (
                                  <tr key={line.id}>
                                    <td className="px-3 py-2 font-mono font-medium text-slate-900 dark:text-slate-100">
                                      {line.accountCode} — {line.accountName}
                                    </td>
                                    <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{line.description || '—'}</td>
                                    <td className="px-3 py-2 font-mono tabular-nums text-right">
                                      {line.debitCents > 0 ? (line.debitCents / 100).toLocaleString('en-KE', { minimumFractionDigits: 2 }) : '—'}
                                    </td>
                                    <td className="px-3 py-2 font-mono tabular-nums text-right">
                                      {line.creditCents > 0 ? (line.creditCents / 100).toLocaleString('en-KE', { minimumFractionDigits: 2 }) : '—'}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TRIAL BALANCE */}
          {section === 'trial-balance' && trialBalance && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <BookOpenCheck className={`h-4 w-4 ${trialBalance.isBalanced ? 'text-[#1B6E1B]' : 'text-rose-600'}`} />
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Trial Balance as of {trialBalance.asOfDate}
                  </span>
                  <span className="text-xs font-medium text-slate-500">
                    ({trialBalance.isBalanced ? 'Balanced DR = CR' : 'Out of Balance'})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDownloadTrialBalanceCsv()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" /> Export CSV
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                    <tr>
                      <th className="px-5 py-2.5 font-semibold">Code</th>
                      <th className="px-4 py-2.5 font-semibold">Account</th>
                      <th className="px-4 py-2.5 font-semibold">Type</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Debit</th>
                      <th className="px-5 py-2.5 font-semibold text-right">Credit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {trialBalance.rows.map((r) => (
                      <tr key={r.accountId}>
                        <td className="px-5 py-2.5 font-mono font-semibold text-slate-900 dark:text-slate-100">{r.code}</td>
                        <td className="px-4 py-2.5 text-slate-800 dark:text-slate-200">{r.name}</td>
                        <td className="px-4 py-2.5 text-slate-500">{r.accountType}</td>
                        <td className="px-4 py-2.5 font-mono tabular-nums text-right">
                          {r.netDebitCents > 0 ? fmtKes(r.netDebitCents) : '—'}
                        </td>
                        <td className="px-5 py-2.5 font-mono tabular-nums text-right">
                          {r.netCreditCents > 0 ? fmtKes(r.netCreditCents) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 dark:bg-slate-950/60 font-bold border-t border-slate-200 dark:border-slate-700">
                    <tr>
                      <td className="px-5 py-3" colSpan={3}>Total</td>
                      <td className="px-4 py-3 font-mono tabular-nums text-right">{fmtKes(trialBalance.totalDebitCents)}</td>
                      <td className="px-5 py-3 font-mono tabular-nums text-right">{fmtKes(trialBalance.totalCreditCents)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {/* PROFIT & LOSS */}
          {section === 'profit-and-loss' && pnl && (
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
                  <ArrowDownLeft className="h-4 w-4 text-[#1B6E1B]" />
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Income</h2>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pnl.incomeLines.map((l) => (
                    <div key={l.code} className="flex items-center justify-between px-5 py-3 text-xs">
                      <span><span className="font-mono text-slate-500 mr-2">{l.code}</span>{l.name}</span>
                      <span className="font-mono tabular-nums font-semibold">{fmtKes(l.amountCents)}</span>
                    </div>
                  ))}
                  {pnl.incomeLines.length === 0 && <div className="px-5 py-6 text-xs text-slate-500">No income posted in period.</div>}
                </div>
                <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 px-5 py-3 text-xs font-bold">
                  <span>Total Income</span>
                  <span className="font-mono tabular-nums text-[#1B6E1B] dark:text-emerald-400">{fmtKes(pnl.totalIncomeCents)}</span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
                  <ArrowUpRight className="h-4 w-4 text-rose-600" />
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Expenses</h2>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pnl.expenseLines.map((l) => (
                    <div key={l.code} className="flex items-center justify-between px-5 py-3 text-xs">
                      <span><span className="font-mono text-slate-500 mr-2">{l.code}</span>{l.name}</span>
                      <span className="font-mono tabular-nums font-semibold">{fmtKes(l.amountCents)}</span>
                    </div>
                  ))}
                  {pnl.expenseLines.length === 0 && <div className="px-5 py-6 text-xs text-slate-500">No expenses posted in period.</div>}
                </div>
                <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 px-5 py-3 text-xs font-bold">
                  <span>Total Expenses</span>
                  <span className="font-mono tabular-nums text-rose-600 dark:text-rose-400">{fmtKes(pnl.totalExpenseCents)}</span>
                </div>
              </div>
            </div>
          )}

          {/* BALANCE SHEET */}
          {section === 'balance-sheet' && balanceSheet && (
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Assets (as of {balanceSheet.asOfDate})
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {balanceSheet.assetLines.map((l) => (
                    <div key={l.code} className="flex items-center justify-between px-5 py-3 text-xs">
                      <span><span className="font-mono text-slate-500 mr-2">{l.code}</span>{l.name}</span>
                      <span className="font-mono tabular-nums font-semibold">{fmtKes(l.amountCents)}</span>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 px-5 py-3 text-xs font-bold">
                  <span>Total Assets</span>
                  <span className="font-mono tabular-nums">{fmtKes(balanceSheet.totalAssetsCents)}</span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Liabilities &amp; Equity
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {balanceSheet.liabilityLines.map((l) => (
                    <div key={l.code} className="flex items-center justify-between px-5 py-2.5 text-xs">
                      <span><span className="font-mono text-slate-500 mr-2">{l.code}</span>{l.name}</span>
                      <span className="font-mono tabular-nums">{fmtKes(l.amountCents)}</span>
                    </div>
                  ))}
                  {balanceSheet.equityLines.map((l) => (
                    <div key={l.code} className="flex items-center justify-between px-5 py-2.5 text-xs">
                      <span><span className="font-mono text-slate-500 mr-2">{l.code}</span>{l.name}</span>
                      <span className="font-mono tabular-nums">{fmtKes(l.amountCents)}</span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between px-5 py-2.5 text-xs">
                    <span className="italic text-slate-600 dark:text-slate-400">Current Period Surplus / (Deficit)</span>
                    <span className="font-mono tabular-nums">{fmtKes(balanceSheet.currentPeriodSurplusCents)}</span>
                  </div>
                </div>
                <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 px-5 py-3 text-xs font-bold">
                  <span>Total Liabilities &amp; Equity</span>
                  <span className="font-mono tabular-nums">{fmtKes(balanceSheet.totalLiabilitiesCents + balanceSheet.totalEquityCents)}</span>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* New Account Modal */}
      {showNewAccount && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form onSubmit={handleCreateAccount} className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold">Add Ledger Account</h3>
              <button type="button" onClick={() => setShowNewAccount(false)}><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs space-y-1">
                <span className="font-medium text-slate-600 dark:text-slate-300">Account Code</span>
                <input required value={newAcct.code} onChange={(e) => setNewAcct((s) => ({ ...s, code: e.target.value }))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 font-mono text-xs" placeholder="5450" />
              </label>
              <label className="text-xs space-y-1">
                <span className="font-medium text-slate-600 dark:text-slate-300">Type</span>
                <select value={newAcct.accountType} onChange={(e) => setNewAcct((s) => ({ ...s, accountType: e.target.value as LedgerAccount['accountType'] }))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs">
                  {['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'].map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </label>
            </div>
            <label className="block text-xs space-y-1">
              <span className="font-medium text-slate-600 dark:text-slate-300">Account Name</span>
              <input required value={newAcct.name} onChange={(e) => setNewAcct((s) => ({ ...s, name: e.target.value }))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" placeholder="Campus Utilities & Power" />
            </label>
            <label className="block text-xs space-y-1">
              <span className="font-medium text-slate-600 dark:text-slate-300">Description (optional)</span>
              <input value={newAcct.description} onChange={(e) => setNewAcct((s) => ({ ...s, description: e.target.value }))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowNewAccount(false)} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium">Cancel</button>
              <button type="submit" disabled={busy} className="rounded-lg bg-[#228B22] px-4 py-2 text-xs font-semibold text-white">Create Account</button>
            </div>
          </form>
        </div>
      )}

      {/* Open Fiscal Period Modal */}
      {showNewPeriod && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form onSubmit={handleOpenPeriod} className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold">Open Fiscal Period</h3>
              <button type="button" onClick={() => setShowNewPeriod(false)}><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs space-y-1">
                <span className="font-medium">Year</span>
                <input type="number" min={2024} max={2100} required value={newPeriod.periodYear} onChange={(e) => setNewPeriod((s) => ({ ...s, periodYear: Number(e.target.value) }))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 font-mono text-xs" />
              </label>
              <label className="text-xs space-y-1">
                <span className="font-medium">Month</span>
                <input type="number" min={1} max={12} required value={newPeriod.periodMonth} onChange={(e) => setNewPeriod((s) => ({ ...s, periodMonth: Number(e.target.value) }))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 font-mono text-xs" />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowNewPeriod(false)} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs">Cancel</button>
              <button type="submit" disabled={busy} className="rounded-lg bg-[#228B22] px-4 py-2 text-xs font-semibold text-white">Open Period</button>
            </div>
          </form>
        </div>
      )}

      {/* Manual Journal Composer */}
      {showJournalComposer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form onSubmit={handleCreateJournal} className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold">New Manual Journal Entry</h3>
              <button type="button" onClick={() => setShowJournalComposer(false)}><X className="h-4 w-4" /></button>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="text-xs space-y-1">
                <label htmlFor="ledger-entry-date" className="block font-medium">Entry Date</label>
                <DatePicker
                  id="ledger-entry-date"
                  size="md"
                  required
                  value={journalDraft.entryDate}
                  onChange={(val) => setJournalDraft((s) => ({ ...s, entryDate: val }))}
                />
              </div>
              <label className="text-xs space-y-1 sm:col-span-2">
                <span className="font-medium">Reference (optional)</span>
                <input value={journalDraft.reference} onChange={(e) => setJournalDraft((s) => ({ ...s, reference: e.target.value }))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" placeholder="Voucher / Receipt #" />
              </label>
            </div>
            <label className="block text-xs space-y-1">
              <span className="font-medium">Description</span>
              <input required value={journalDraft.description} onChange={(e) => setJournalDraft((s) => ({ ...s, description: e.target.value }))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" placeholder="Reason for journal entry" />
            </label>
            <div className="space-y-2">
              {journalDraft.lines.map((line, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <select
                    value={line.accountCode}
                    onChange={(e) =>
                      setJournalDraft((s) => ({
                        ...s,
                        lines: s.lines.map((l, i) => (i === idx ? { ...l, accountCode: e.target.value } : l)),
                      }))
                    }
                    className="col-span-5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-xs"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.code}>{a.code} — {a.name}</option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Debit KES"
                    value={line.debit}
                    onChange={(e) =>
                      setJournalDraft((s) => ({
                        ...s,
                        lines: s.lines.map((l, i) => (i === idx ? { ...l, debit: e.target.value, credit: e.target.value ? '' : l.credit } : l)),
                      }))
                    }
                    className="col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-2 font-mono text-xs text-right"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Credit KES"
                    value={line.credit}
                    onChange={(e) =>
                      setJournalDraft((s) => ({
                        ...s,
                        lines: s.lines.map((l, i) => (i === idx ? { ...l, credit: e.target.value, debit: e.target.value ? '' : l.debit } : l)),
                      }))
                    }
                    className="col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-2 font-mono text-xs text-right"
                  />
                  <button
                    type="button"
                    disabled={journalDraft.lines.length <= 2}
                    onClick={() =>
                      setJournalDraft((s) => ({ ...s, lines: s.lines.filter((_, i) => i !== idx) }))
                    }
                    className="col-span-1 flex justify-center text-slate-400 hover:text-rose-500 disabled:opacity-30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setJournalDraft((s) => ({
                    ...s,
                    lines: [...s.lines, { accountCode: '1110', debit: '', credit: '', description: '' }],
                  }))
                }
                className="text-xs font-semibold text-[#1B6E1B] hover:underline"
              >
                + Add line
              </button>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-4 py-2.5 text-xs font-mono">
              <span>DR: {fmtKes(draftTotals.debitCents)}</span>
              <span>CR: {fmtKes(draftTotals.creditCents)}</span>
              <span className={draftTotals.balanced ? 'text-[#1B6E1B] font-bold' : 'text-rose-600 font-bold'}>
                {draftTotals.balanced ? 'BALANCED' : 'UNBALANCED'}
              </span>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowJournalComposer(false)} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs">Cancel</button>
              <button type="submit" disabled={busy || !draftTotals.balanced} className="rounded-lg bg-[#228B22] disabled:opacity-40 px-4 py-2 text-xs font-semibold text-white">Save Draft Journal</button>
            </div>
          </form>
        </div>
      )}

      {/* Return / Reverse / Close Period Modal */}
      {actionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form onSubmit={handleConfirmAction} className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h3 className="text-base font-display font-bold">
              {actionModal.kind === 'return'
                ? `Return Journal ${actionModal.label}`
                : actionModal.kind === 'reverse'
                  ? `Reverse Journal ${actionModal.label}`
                  : `Close Period ${actionModal.label}`}
            </h3>
            <label className="block text-xs space-y-1">
              <span className="font-medium">
                {actionModal.kind === 'close-period' ? 'Closing notes (optional)' : 'Audit reason (min 5 characters)'}
              </span>
              <textarea
                rows={3}
                required={actionModal.kind !== 'close-period'}
                minLength={actionModal.kind !== 'close-period' ? 5 : undefined}
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setActionModal(null)} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs">Cancel</button>
              <button type="submit" disabled={busy} className="rounded-lg bg-[#228B22] px-4 py-2 text-xs font-semibold text-white">Confirm</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
