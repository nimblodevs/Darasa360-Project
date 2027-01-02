import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Banknote,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  HandCoins,
  Lock,
  Plus,
  RefreshCw,
  Send,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Undo2,
  UserCog,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { AppShell } from '../components/AppShell.tsx';
import { FormModal } from '../components/FormModal.tsx';
import { InfoCard, InfoCardStrip } from '../components/InfoCard.tsx';
import { LoadingState, TableSkeletonRows } from '../components/LoadingState.tsx';
import {
  PAGE_HEADER_PRIMARY_BTN,
  PAGE_HEADER_SECONDARY_BTN,
  PageHeader,
} from '../components/PageHeader.tsx';
import { SearchField } from '../components/SearchField.tsx';
import { PayrollExportsPanel } from '../components/payroll/PayrollExportsPanel.tsx';
import {
  PayslipTemplatePicker,
  type PayslipTemplateKey,
} from '../components/payroll/PayslipTemplatePicker.tsx';
import {
  StatutoryRatesPanel,
  type StatutoryConfigRecord,
} from '../components/payroll/StatutoryRatesPanel.tsx';
import { BankChangeRequestsPanel } from '../components/payroll/BankChangeRequestsPanel.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch, apiFetchBlob, downloadBlob } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

export type PayrollSection =
  | 'overview'
  | 'runs'
  | 'profiles'
  | 'loans'
  | 'rates'
  | 'p9a'
  | 'settings';

interface KenyaBank {
  code: string;
  name: string;
  shortName: string;
  eftCode: string;
  accountLengths: number[];
  defaultBranchCode: string;
  template: string;
}

interface PayrollSettings {
  schoolId: string;
  employerKraPin: string;
  employerNssfCode: string;
  employerShaCode: string;
  nssfTier2ContractedOut: boolean;
  rbaSchemeName: string;
  rbaSchemeRegNumber: string;
  prorationBasis: 'ACTUAL_CALENDAR_DAYS' | 'FIXED_30_DAYS';
  enforcePayrollMakerChecker: boolean;
  defaultBankCode: string;
  defaultBankAccountMasked: string;
  payslipTemplate?: PayslipTemplateKey;
}

type StatutoryConfig = StatutoryConfigRecord;

interface StaffProfileView {
  id: string;
  staffId: string;
  staffNumber: string;
  fullName: string;
  department: string | null;
  designation: string | null;
  kraPin: string | null;
  basicSalaryCents: number;
  housingAllowanceCents: number;
  transportAllowanceCents: number;
  otherAllowancesCents: number;
  isResident: boolean;
  isPrimaryEmployee: boolean;
  staffEmployerType?: 'BOM' | 'TSC_SECONDED';
  secondaryFlatPayeRateBps?: number | null;
  campusAllocations?: Array<{ campusId: string; campusName?: string; percentage: number }>;
  hasDisabilityExemption: boolean;
  paymentChannel: 'BANK' | 'MPESA';
  bankCode: string | null;
  bankName: string | null;
  bankBranchCode: string | null;
  bankBranchCombined?: string | null;
  bankAccountMasked: string | null;
  mpesaPhoneMasked: string | null;
  nssfNumberMasked: string | null;
  shaNumberMasked: string | null;
  voluntaryPensionCents: number;
  employerRbaMatchCents: number;
  postRetirementMedicalFundCents: number;
  mortgageInterestCents: number;
  qualifyingInsurancePremiumCents: number;
  nssfTier2Destination: 'SCHOOL_DEFAULT' | 'NSSF' | 'RBA_SCHEME';
  monthlyHelbCents: number;
  monthlySaccoCents: number;
  isActive: boolean;
}

interface StaffLoan {
  id: string;
  staffId: string;
  staffName: string;
  loanType: 'SALARY_ADVANCE' | 'SCHOOL_LOAN' | 'ASSET_RECOVERY' | 'WELFARE_LOAN';
  description: string;
  principalCents: number;
  remainingBalanceCents: number;
  monthlyInstallmentCents: number;
  disbursedDate: string;
  status: 'ACTIVE' | 'PAUSED' | 'PAID_OFF' | 'WRITTEN_OFF';
}

interface PayrollRun {
  id: string;
  runNumber: string;
  periodYear: number;
  periodMonth: number;
  status: 'DRAFT' | 'SUBMITTED' | 'RETURNED' | 'APPROVED' | 'PAID' | 'VOIDED';
  rateConfigId: string;
  isReconciled: boolean;
  entryCount: number;
  totalGrossCents: number;
  totalPayeCents: number;
  totalNssfEmployeeCents: number;
  totalNssfEmployerCents: number;
  totalShifCents: number;
  totalAhlEmployeeCents: number;
  totalAhlEmployerCents: number;
  totalNitaCents: number;
  totalDeductionsCents: number;
  totalNetCents: number;
  totalEmployerCostCents: number;
  returnReason: string | null;
  disbursementReference: string | null;
  flaggedEntryIds: string[];
  paidAt: string | null;
}

interface CustomLineItem {
  id: string;
  code?: string;
  label: string;
  type: 'ALLOWANCE' | 'DEDUCTION';
  amountCents: number;
  isTaxable: boolean;
  isPensionable: boolean;
  isProratable: boolean;
  isPreTax: boolean;
  note?: string | null;
}

interface PayrollEntry {
  id: string;
  staffId: string;
  staffNumber: string;
  fullName: string;
  department: string | null;
  kraPin: string;
  paymentChannel: 'BANK' | 'MPESA';
  bankAccountMasked: string | null;
  mpesaPhoneMasked: string | null;
  payableDays: number;
  totalPeriodDays: number;
  unpaidLeaveDays: number;
  halfPaySickDays?: number;
  annualLeaveBalanceDays?: number | null;
  leaveEncashmentDays?: number;
  leaveEncashmentCents?: number;
  overtimeCents: number;
  bonusCents: number;
  leavePayCents: number;
  lineItems?: CustomLineItem[];
  grossPayCents: number;
  nssfTier1EmployeeCents?: number;
  nssfTier1EmployerCents?: number;
  nssfTier2EmployeeCents?: number;
  nssfTier2EmployerCents?: number;
  nssfTotalEmployeeCents: number;
  nssfTier2Destination?: 'NSSF' | 'RBA_SCHEME';
  voluntaryPensionCents?: number;
  employerRbaMatchCents?: number;
  shifEmployeeCents: number;
  housingLevyEmployeeCents: number;
  netPayeCents: number;
  helbDeductionCents?: number;
  saccoDeductionCents?: number;
  advanceRecoveryCents: number;
  totalDeductionsCents: number;
  netPayCents: number;
  disbursementStatus: 'PENDING' | 'DISBURSED' | 'BOUNCED' | 'REISSUED';
  payslipStatus: 'NOT_GENERATED' | 'QUEUED' | 'GENERATED' | 'FAILED' | 'REVOKED';
  bounceReason: string | null;
  bankReturnReference?: string | null;
  verificationHash: string;
  adjustmentNote: string | null;
}

interface ReconciliationSummary {
  runId: string;
  isReconciled: boolean;
  reconciliationStatus?: 'UNRECONCILED' | 'IN_PROGRESS' | 'VARIANCE_FLAGGED' | 'RECONCILED';
  bouncedOpenCount: number;
  bouncedNetPayTotalCents?: number;
  totalVarianceCents: number;
  canFinalize: boolean;
  ledgerClearingBalances?: Record<string, number>;
  statutoryRows: Array<{
    authority: string;
    label: string;
    expectedCents: number;
    remittedCents: number;
    varianceCents: number;
  }>;
  reconciliations: Array<{
    id: string;
    statementReference: string;
    matchedCount: number;
    unmatchedCount: number;
    reversedCount: number;
    totalBankFeesCents: number;
    createdAt: string;
  }>;
  remittances: Array<{
    id: string;
    authority: string;
    amountCents: number;
    referenceNumber: string;
    paidDate: string;
  }>;
}

interface P9SummaryRow {
  staffId: string;
  staffNumber: string;
  fullName: string;
  kraPin: string;
  monthsPaidCount: number;
  totalGrossCents: number;
  totalChargeableCents: number;
  totalPayeCents: number;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatCombinedBankBranch(
  bankCode: string | null | undefined,
  branchCode: string | null | undefined,
  banks: KenyaBank[]
): string {
  if (!bankCode) return '—';
  const cleanCode = bankCode.trim().padStart(2, '0');
  const bank = banks.find((b) => b.code === cleanCode || b.eftCode === cleanCode);
  const cbkCode = cleanCode.slice(-2);
  const eftCode = (bank?.eftCode ?? cbkCode).trim().padStart(2, '0').slice(-2);
  const digits = (branchCode ?? '').replace(/\D/g, '');
  if (digits.length >= 5) {
    const firstFive = digits.slice(0, 5);
    return cbkCode !== eftCode && firstFive.startsWith(cbkCode)
      ? `${eftCode}${firstFive.slice(2)}`
      : firstFive;
  }
  if (digits.length > 0) {
    return `${eftCode}${digits.padStart(3, '0').slice(-3)}`;
  }
  return bank?.defaultBranchCode ?? `${eftCode}000`;
}

const LOAN_TYPE_LABELS: Record<StaffLoan['loanType'], string> = {
  SALARY_ADVANCE: 'Salary Advance',
  SCHOOL_LOAN: 'School Loan',
  ASSET_RECOVERY: 'Asset Recovery',
  WELFARE_LOAN: 'Welfare Loan',
};

const RUN_STATUS_META: Record<PayrollRun['status'], { label: string; className: string }> = {
  DRAFT: { label: 'Draft', className: 'text-slate-600 dark:text-slate-300' },
  SUBMITTED: { label: 'Submitted', className: 'text-amber-700 dark:text-amber-400' },
  RETURNED: { label: 'Returned', className: 'text-rose-700 dark:text-rose-400' },
  APPROVED: { label: 'Approved', className: 'text-slate-900 dark:text-slate-100' },
  PAID: { label: 'Paid', className: 'text-[#1B6E1B] dark:text-[#4ade80]' },
  VOIDED: { label: 'Voided', className: 'text-slate-400 dark:text-slate-500 line-through' },
};

const SECTION_META: Record<
  PayrollSection,
  { title: string; breadcrumb: string; subtitle: string; icon: LucideIcon }
> = {
  overview: {
    title: 'Payroll & Statutory Compliance',
    breadcrumb: 'Overview',
    subtitle:
      'Kenyan 2026 PAYE, NSSF Tier I & II (NSSF or RBA fund), SHA/SHIF, Affordable Housing Levy, EFT/RTGS batches, and GL integration.',
    icon: Wallet,
  },
  runs: {
    title: 'Payroll Runs',
    breadcrumb: 'Payroll Runs',
    subtitle: 'Prepare drafts, route approvals, export bank EFT and statutory packs, and reconcile payments.',
    icon: Banknote,
  },
  profiles: {
    title: 'Staff Payroll Profiles',
    breadcrumb: 'Staff Profiles',
    subtitle: 'Configure compensation, disbursement accounts, reliefs, and NSSF Tier II pension fund routing.',
    icon: UserCog,
  },
  loans: {
    title: 'Loans & Advances',
    breadcrumb: 'Loans & Advances',
    subtitle: 'Track declining-balance salary advances, school loans, and automated monthly payroll recoveries.',
    icon: HandCoins,
  },
  rates: {
    title: 'Statutory Rates',
    breadcrumb: 'Statutory Rates',
    subtitle: 'Manage and apply Kenyan statutory tax bands, contribution limits, reliefs, and employer levies.',
    icon: SlidersHorizontal,
  },
  p9a: {
    title: 'KRA P9A & Audit',
    breadcrumb: 'KRA P9A & Audit',
    subtitle: 'Download individual or bulk annual KRA Form P9A tax deduction cards from paid payroll runs.',
    icon: FileText,
  },
  settings: {
    title: 'Payroll Settings',
    breadcrumb: 'Settings',
    subtitle: 'Manage employer statutory codes, RBA Tier II pension fund details, bank defaults, and maker-checker rules.',
    icon: Settings,
  },
};

const SECTION_TABS: Array<{ id: PayrollSection; label: string; path: string }> = [
  { id: 'overview', label: 'Overview', path: '/app/payroll' },
  { id: 'runs', label: 'Runs', path: '/app/payroll/runs' },
  { id: 'profiles', label: 'Staff Profiles', path: '/app/payroll/profiles' },
  { id: 'loans', label: 'Loans & Advances', path: '/app/payroll/loans' },
  { id: 'rates', label: 'Statutory Rates', path: '/app/payroll/rates' },
  { id: 'p9a', label: 'KRA P9A', path: '/app/payroll/p9a' },
  { id: 'settings', label: 'Settings', path: '/app/payroll/settings' },
];

const INPUT_CLASS =
  'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22] disabled:opacity-60';
const LABEL_CLASS = 'block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1';
const TH_CLASS =
  'px-4 py-3 text-left text-xs font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap';

function fmtKes(cents: number): string {
  return `KES ${(cents / 100).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function humanizeStatus(value: string): string {
  return value
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function PayrollModulePage({ section }: { section: PayrollSection }) {
  const { navigate } = useRouter();
  const { hasPermission, user } = useAuth();
  const { notify } = useToast();

  const canPrepare = Boolean(
    user?.isPlatformAdmin || hasPermission('payroll.prepare') || hasPermission('payroll.approve')
  );
  const canApprove = Boolean(user?.isPlatformAdmin || hasPermission('payroll.approve'));
  const meta = SECTION_META[section];

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [banks, setBanks] = useState<KenyaBank[]>([]);
  const [settings, setSettings] = useState<PayrollSettings | null>(null);
  const [configs, setConfigs] = useState<StatutoryConfig[]>([]);
  const [profiles, setProfiles] = useState<StaffProfileView[]>([]);
  const [loans, setLoans] = useState<StaffLoan[]>([]);
  const [runs, setRuns] = useState<PayrollRun[]>([]);

  // Filters
  const [runSearch, setRunSearch] = useState('');
  const [runStatusFilter, setRunStatusFilter] = useState<'ALL' | PayrollRun['status']>('ALL');
  const [profileSearch, setProfileSearch] = useState('');
  const [profileTierFilter, setProfileTierFilter] = useState<'ALL' | 'NSSF' | 'RBA' | 'UNCONFIGURED'>('ALL');

  // Active run workbench
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [activeRun, setActiveRun] = useState<PayrollRun | null>(null);
  const [activeEntries, setActiveEntries] = useState<PayrollEntry[]>([]);
  const [recon, setRecon] = useState<ReconciliationSummary | null>(null);
  const [loadingRun, setLoadingRun] = useState(false);
  const [runTab, setRunTab] = useState<'entries' | 'exports' | 'reconciliation'>('entries');

  // P9A
  const [taxYear, setTaxYear] = useState(() => {
    const now = new Date();
    return now.getUTCMonth() === 0 ? now.getUTCFullYear() - 1 : now.getUTCFullYear();
  });
  const [loadingP9, setLoadingP9] = useState(false);
  const [p9Summary, setP9Summary] = useState<P9SummaryRow[]>([]);

  // Modals
  const [showCreateRun, setShowCreateRun] = useState(false);
  const [newRun, setNewRun] = useState({
    periodYear: new Date().getUTCFullYear(),
    periodMonth: new Date().getUTCMonth() + 1,
    notes: '',
  });
  const [editingEntry, setEditingEntry] = useState<PayrollEntry | null>(null);
  const [entryForm, setEntryForm] = useState({
    unpaidLeaveDays: '0',
    overtime: '0',
    bonus: '0',
    adjustmentNote: '',
  });
  const [lineItemForm, setLineItemForm] = useState({
    type: 'ALLOWANCE' as 'ALLOWANCE' | 'DEDUCTION',
    label: '',
    code: '',
    amount: '',
    isTaxable: true,
    isPensionable: false,
    isProratable: false,
    isPreTax: false,
    note: '',
  });
  const [editingProfile, setEditingProfile] = useState<StaffProfileView | null>(null);
  const [profileForm, setProfileForm] = useState({
    basic: '0',
    housing: '0',
    transport: '0',
    other: '0',
    paymentChannel: 'BANK' as 'BANK' | 'MPESA',
    bankCode: '01',
    bankBranchCode: '01100',
    bankAccountNumber: '',
    mpesaPhone: '',
    nssfNumber: '',
    shaNumber: '',
    kraPinOverride: '',
    voluntaryPension: '0',
    employerRbaMatch: '0',
    postRetirementMedicalFund: '0',
    mortgageInterest: '0',
    qualifyingInsurancePremium: '0',
    nssfTier2Destination: 'SCHOOL_DEFAULT' as 'SCHOOL_DEFAULT' | 'NSSF' | 'RBA_SCHEME',
    monthlyHelb: '0',
    monthlySacco: '0',
    hasDisabilityExemption: false,
    isPrimaryEmployee: true,
    staffEmployerType: 'BOM' as 'BOM' | 'TSC_SECONDED',
    secondaryFlatPayeRatePct: '30',
    isActive: true,
  });
  const [showCreateLoan, setShowCreateLoan] = useState(false);
  const [loanForm, setLoanForm] = useState({
    staffId: '',
    loanType: 'SALARY_ADVANCE' as StaffLoan['loanType'],
    description: '',
    principal: '',
    monthlyInstallment: '',
  });
  const [runActionModal, setRunActionModal] = useState<null | {
    kind: 'return' | 'paid' | 'void' | 'bounce' | 'reissue';
    entryId?: string;
    entryName?: string;
  }>(null);
  const [runActionText, setRunActionText] = useState('');
  const [runActionReturnRef, setRunActionReturnRef] = useState('');
  const [runActionUseUpdatedBank, setRunActionUseUpdatedBank] = useState(true);
  const [reconSignOffNotes, setReconSignOffNotes] = useState('');
  const [acknowledgeBouncedLiability, setAcknowledgeBouncedLiability] = useState(false);
  const [showGlClearing, setShowGlClearing] = useState(false);
  const [remitForm, setRemitForm] = useState({
    authority: 'KRA_PAYE',
    amount: '',
    referenceNumber: '',
    paidDate: new Date().toISOString().slice(0, 10),
  });
  const [stmtForm, setStmtForm] = useState({ statementReference: '', csvContent: '' });

  const loadCore = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [b, s, c, p, l, r] = await Promise.all([
        apiFetch<KenyaBank[]>('/v1/payroll/banks'),
        apiFetch<PayrollSettings>('/v1/payroll/settings'),
        apiFetch<StatutoryConfig[]>('/v1/payroll/statutory-configs'),
        apiFetch<StaffProfileView[]>('/v1/payroll/profiles'),
        apiFetch<StaffLoan[]>('/v1/payroll/loans'),
        apiFetch<PayrollRun[]>('/v1/payroll/runs'),
      ]);
      setBanks(b);
      setSettings(s);
      setConfigs(c);
      setProfiles(p);
      setLoans(l);
      setRuns(r);
      if (p.length > 0) {
        setLoanForm((prev) => (prev.staffId ? prev : { ...prev, staffId: p[0].staffId }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load payroll data.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadRunDetail = useCallback(
    async (runId: string) => {
      setLoadingRun(true);
      try {
        const [detail, rec] = await Promise.all([
          apiFetch<{ run: PayrollRun; entries: PayrollEntry[] }>(`/v1/payroll/runs/${runId}`),
          apiFetch<ReconciliationSummary>(`/v1/payroll/runs/${runId}/reconciliation`),
        ]);
        setActiveRun(detail.run);
        setActiveEntries(detail.entries);
        setRecon(rec);
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Failed to load payroll run detail.');
      } finally {
        setLoadingRun(false);
      }
    },
    [notify]
  );

  const loadP9Summary = useCallback(async (yr: number) => {
    setLoadingP9(true);
    try {
      const rows = await apiFetch<P9SummaryRow[]>(`/v1/payroll/tax-years/${yr}/p9a-summary`);
      setP9Summary(rows);
    } catch {
      setP9Summary([]);
    } finally {
      setLoadingP9(false);
    }
  }, []);

  useEffect(() => {
    void loadCore();
  }, [loadCore]);

  useEffect(() => {
    if (section === 'p9a' && Number.isInteger(taxYear) && taxYear >= 2024 && taxYear <= 2100) {
      void loadP9Summary(taxYear);
    }
  }, [section, taxYear, loadP9Summary]);

  useEffect(() => {
    if (activeRunId) {
      void loadRunDetail(activeRunId);
    }
  }, [activeRunId, loadRunDetail]);

  const latestRun = runs[0] ?? null;

  const selectedBankInfo = useMemo(
    () => banks.find((b) => b.code === profileForm.bankCode) ?? null,
    [banks, profileForm.bankCode]
  );

  const filteredRuns = useMemo(() => {
    const q = runSearch.trim().toLowerCase();
    return runs.filter((r) => {
      if (runStatusFilter !== 'ALL' && r.status !== runStatusFilter) return false;
      if (!q) return true;
      const period = `${MONTHS[r.periodMonth - 1] ?? ''} ${r.periodYear}`.toLowerCase();
      return r.runNumber.toLowerCase().includes(q) || period.includes(q);
    });
  }, [runs, runSearch, runStatusFilter]);

  const filteredProfiles = useMemo(() => {
    const q = profileSearch.trim().toLowerCase();
    return profiles.filter((p) => {
      const effectiveTier2 =
        p.nssfTier2Destination === 'SCHOOL_DEFAULT'
          ? settings?.nssfTier2ContractedOut
            ? 'RBA'
            : 'NSSF'
          : p.nssfTier2Destination === 'RBA_SCHEME'
            ? 'RBA'
            : 'NSSF';
      if (profileTierFilter === 'UNCONFIGURED' && p.isActive) return false;
      if (profileTierFilter === 'NSSF' && (!p.isActive || effectiveTier2 !== 'NSSF')) return false;
      if (profileTierFilter === 'RBA' && (!p.isActive || effectiveTier2 !== 'RBA')) return false;
      if (!q) return true;
      return (
        p.fullName.toLowerCase().includes(q) ||
        p.staffNumber.toLowerCase().includes(q) ||
        (p.kraPin ?? '').toLowerCase().includes(q) ||
        (p.designation ?? '').toLowerCase().includes(q)
      );
    });
  }, [profiles, profileSearch, profileTierFilter, settings?.nssfTier2ContractedOut]);

  const handleCreateRun = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{ run: PayrollRun }>('/v1/payroll/runs', {
        method: 'POST',
        body: JSON.stringify({
          periodYear: newRun.periodYear,
          periodMonth: newRun.periodMonth,
          notes: newRun.notes || undefined,
        }),
      });
      notify('success', `Draft payroll run ${res.run.runNumber} created.`);
      setShowCreateRun(false);
      setNewRun((prev) => ({ ...prev, notes: '' }));
      await loadCore();
      setActiveRunId(res.run.id);
      navigate('/app/payroll/runs');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to create payroll run.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRun || !editingEntry) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/payroll/runs/${activeRun.id}/entries/${editingEntry.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          unpaidLeaveDays: Number(entryForm.unpaidLeaveDays) || 0,
          overtimeCents: Math.round((Number(entryForm.overtime) || 0) * 100),
          bonusCents: Math.round((Number(entryForm.bonus) || 0) * 100),
          adjustmentNote: entryForm.adjustmentNote || null,
        }),
      });
      notify('success', 'Entry recalculated.');
      setEditingEntry(null);
      await loadRunDetail(activeRun.id);
      await loadCore();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update entry.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddLineItem = async () => {
    if (!activeRun || !editingEntry) return;
    const amountCents = Math.round((Number(lineItemForm.amount) || 0) * 100);
    if (!lineItemForm.label.trim() || amountCents <= 0) {
      notify('error', 'Provide a line item label and a positive amount in KES.');
      return;
    }
    setBusy(true);
    try {
      const payload =
        lineItemForm.type === 'ALLOWANCE'
          ? {
              type: 'ALLOWANCE',
              label: lineItemForm.label.trim(),
              ...(lineItemForm.code.trim() ? { code: lineItemForm.code.trim().toUpperCase() } : {}),
              amountCents,
              isTaxable: lineItemForm.isTaxable,
              isPensionable: lineItemForm.isPensionable,
              isProratable: lineItemForm.isProratable,
              isPreTax: false,
              note: lineItemForm.note.trim() || null,
            }
          : {
              type: 'DEDUCTION',
              label: lineItemForm.label.trim(),
              ...(lineItemForm.code.trim() ? { code: lineItemForm.code.trim().toUpperCase() } : {}),
              amountCents,
              isTaxable: false,
              isPensionable: false,
              isProratable: false,
              isPreTax: lineItemForm.isPreTax,
              note: lineItemForm.note.trim() || null,
            };
      const res = await apiFetch<{ entry: PayrollEntry }>(
        `/v1/payroll/runs/${activeRun.id}/entries/${editingEntry.id}/line-items`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
      setEditingEntry(res.entry);
      setLineItemForm({
        type: 'ALLOWANCE',
        label: '',
        code: '',
        amount: '',
        isTaxable: true,
        isPensionable: false,
        isProratable: false,
        isPreTax: false,
        note: '',
      });
      notify('success', 'Custom line item added and taxes recalculated.');
      await loadRunDetail(activeRun.id);
      await loadCore();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to add custom line item.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveLineItem = async (itemId: string) => {
    if (!activeRun || !editingEntry) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ entry: PayrollEntry }>(
        `/v1/payroll/runs/${activeRun.id}/entries/${editingEntry.id}/line-items/${itemId}`,
        { method: 'DELETE' }
      );
      setEditingEntry(res.entry);
      notify('success', 'Custom line item removed and entry recalculated.');
      await loadRunDetail(activeRun.id);
      await loadCore();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to remove custom line item.');
    } finally {
      setBusy(false);
    }
  };

  const handleSimpleTransition = async (action: 'submit' | 'approve') => {
    if (!activeRun) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/payroll/runs/${activeRun.id}/${action}`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      notify(
        'success',
        action === 'submit'
          ? 'Run submitted for School Admin approval.'
          : 'Run approved and General Ledger accrual posted.'
      );
      await loadRunDetail(activeRun.id);
      await loadCore();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : `Failed to ${action} run.`);
    } finally {
      setBusy(false);
    }
  };

  const handleModalTransition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRun || !runActionModal) return;
    setBusy(true);
    try {
      if (runActionModal.kind === 'return') {
        await apiFetch(`/v1/payroll/runs/${activeRun.id}/return`, {
          method: 'POST',
          body: JSON.stringify({ returnReason: runActionText }),
        });
        notify('success', 'Run returned for correction.');
      } else if (runActionModal.kind === 'paid') {
        await apiFetch(`/v1/payroll/runs/${activeRun.id}/mark-paid`, {
          method: 'POST',
          body: JSON.stringify({ disbursementReference: runActionText }),
        });
        notify('success', 'Run marked paid, GL payment posted, and payslips queued.');
      } else if (runActionModal.kind === 'void') {
        await apiFetch(`/v1/payroll/runs/${activeRun.id}/void`, {
          method: 'POST',
          body: JSON.stringify({ voidReason: runActionText }),
        });
        notify('success', 'Payroll run voided, GL accrual reversed if applicable, and payslips revoked.');
      } else if (runActionModal.kind === 'bounce' && runActionModal.entryId) {
        await apiFetch(`/v1/payroll/runs/${activeRun.id}/entries/${runActionModal.entryId}/bounce`, {
          method: 'POST',
          body: JSON.stringify({
            reason: runActionText,
            bankReturnReference: runActionReturnRef.trim() || null,
          }),
        });
        notify('success', 'Entry marked bounced and GL clearing journal posted.');
      } else if (runActionModal.kind === 'reissue' && runActionModal.entryId) {
        await apiFetch(`/v1/payroll/runs/${activeRun.id}/entries/${runActionModal.entryId}/reissue`, {
          method: 'POST',
          body: JSON.stringify({
            reissueReference: runActionText,
            useUpdatedProfileBankDetails: runActionUseUpdatedBank,
          }),
        });
        notify('success', 'Payment reissued and new payslip queued.');
      }
      setRunActionModal(null);
      setRunActionText('');
      setRunActionReturnRef('');
      setRunActionUseUpdatedBank(true);
      await loadRunDetail(activeRun.id);
      await loadCore();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleFinalizeReconciliation = async () => {
    if (!activeRun) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/payroll/runs/${activeRun.id}/reconciliation/finalize`, {
        method: 'POST',
        body: JSON.stringify({
          signOffNotes: reconSignOffNotes.trim() || undefined,
          acknowledgeBouncedLiability,
        }),
      });
      notify('success', 'Reconciliation finalized and locked.');
      setReconSignOffNotes('');
      setAcknowledgeBouncedLiability(false);
      await loadRunDetail(activeRun.id);
      await loadCore();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to finalize reconciliation.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProfile) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/payroll/profiles/${editingProfile.staffId}`, {
        method: 'PUT',
        body: JSON.stringify({
          basicSalaryCents: Math.round((Number(profileForm.basic) || 0) * 100),
          housingAllowanceCents: Math.round((Number(profileForm.housing) || 0) * 100),
          transportAllowanceCents: Math.round((Number(profileForm.transport) || 0) * 100),
          otherAllowancesCents: Math.round((Number(profileForm.other) || 0) * 100),
          paymentChannel: profileForm.paymentChannel,
          bankCode: profileForm.paymentChannel === 'BANK' ? profileForm.bankCode : null,
          bankBranchCode:
            profileForm.paymentChannel === 'BANK' ? profileForm.bankBranchCode || null : null,
          bankAccountNumber: profileForm.bankAccountNumber || undefined,
          mpesaPhone: profileForm.mpesaPhone || undefined,
          nssfNumber: profileForm.nssfNumber || undefined,
          shaNumber: profileForm.shaNumber || undefined,
          kraPinOverride: profileForm.kraPinOverride || undefined,
          voluntaryPensionCents: Math.round((Number(profileForm.voluntaryPension) || 0) * 100),
          employerRbaMatchCents: Math.round((Number(profileForm.employerRbaMatch) || 0) * 100),
          postRetirementMedicalFundCents: Math.round(
            (Number(profileForm.postRetirementMedicalFund) || 0) * 100
          ),
          mortgageInterestCents: Math.round((Number(profileForm.mortgageInterest) || 0) * 100),
          qualifyingInsurancePremiumCents: Math.round(
            (Number(profileForm.qualifyingInsurancePremium) || 0) * 100
          ),
          nssfTier2Destination: profileForm.nssfTier2Destination,
          monthlyHelbCents: Math.round((Number(profileForm.monthlyHelb) || 0) * 100),
          monthlySaccoCents: Math.round((Number(profileForm.monthlySacco) || 0) * 100),
          hasDisabilityExemption: profileForm.hasDisabilityExemption,
          isPrimaryEmployee: profileForm.isPrimaryEmployee,
          staffEmployerType: profileForm.staffEmployerType,
          secondaryFlatPayeRateBps:
            !profileForm.isPrimaryEmployee && profileForm.secondaryFlatPayeRatePct.trim() !== ''
              ? Math.round(Number(profileForm.secondaryFlatPayeRatePct) * 100)
              : null,
          isActive: profileForm.isActive,
        }),
      });
      notify('success', `Saved payroll profile for ${editingProfile.fullName}.`);
      setEditingProfile(null);
      await loadCore();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save profile.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/v1/payroll/loans', {
        method: 'POST',
        body: JSON.stringify({
          staffId: loanForm.staffId,
          loanType: loanForm.loanType,
          description: loanForm.description,
          principalCents: Math.round((Number(loanForm.principal) || 0) * 100),
          monthlyInstallmentCents: Math.round((Number(loanForm.monthlyInstallment) || 0) * 100),
        }),
      });
      notify('success', 'Staff loan recorded.');
      setShowCreateLoan(false);
      setLoanForm((prev) => ({
        ...prev,
        description: '',
        principal: '',
        monthlyInstallment: '',
      }));
      await loadCore();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to create loan.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordRemittance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRun) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/payroll/runs/${activeRun.id}/remittances`, {
        method: 'POST',
        body: JSON.stringify({
          authority: remitForm.authority,
          amountCents: Math.round((Number(remitForm.amount) || 0) * 100),
          referenceNumber: remitForm.referenceNumber,
          paidDate: remitForm.paidDate,
        }),
      });
      notify('success', 'Statutory remittance proof recorded and posted to GL.');
      setRemitForm((prev) => ({ ...prev, amount: '', referenceNumber: '' }));
      await loadRunDetail(activeRun.id);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to record remittance.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportStatement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRun) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/payroll/runs/${activeRun.id}/reconciliation/statement`, {
        method: 'POST',
        body: JSON.stringify(stmtForm),
      });
      notify('success', 'Bank/M-Pesa statement auto-matched.');
      setStmtForm({ statementReference: '', csvContent: '' });
      await loadRunDetail(activeRun.id);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to import statement.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setBusy(true);
    try {
      const updated = await apiFetch<PayrollSettings>('/v1/payroll/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      setSettings(updated);
      notify('success', 'Payroll settings saved.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setBusy(false);
    }
  };

  const downloadFromApi = async (path: string, fallbackName: string) => {
    try {
      const { blob, filename } = await apiFetchBlob(path);
      downloadBlob(blob, filename ?? fallbackName);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Download failed.');
    }
  };

  const openProfileEditor = (p: StaffProfileView) => {
    const bankCode = p.bankCode ?? '01';
    const bankInfo = banks.find((b) => b.code === bankCode);
    setEditingProfile(p);
    setProfileForm({
      basic: String(p.basicSalaryCents / 100),
      housing: String(p.housingAllowanceCents / 100),
      transport: String(p.transportAllowanceCents / 100),
      other: String(p.otherAllowancesCents / 100),
      paymentChannel: p.paymentChannel,
      bankCode,
      bankBranchCode: p.bankBranchCode ?? bankInfo?.defaultBranchCode ?? '01100',
      bankAccountNumber: '',
      mpesaPhone: '',
      nssfNumber: '',
      shaNumber: '',
      kraPinOverride: p.kraPin ?? '',
      voluntaryPension: String(p.voluntaryPensionCents / 100),
      employerRbaMatch: String(p.employerRbaMatchCents / 100),
      postRetirementMedicalFund: String(p.postRetirementMedicalFundCents / 100),
      mortgageInterest: String(p.mortgageInterestCents / 100),
      qualifyingInsurancePremium: String(p.qualifyingInsurancePremiumCents / 100),
      nssfTier2Destination: p.nssfTier2Destination ?? 'SCHOOL_DEFAULT',
      monthlyHelb: String(p.monthlyHelbCents / 100),
      monthlySacco: String(p.monthlySaccoCents / 100),
      hasDisabilityExemption: p.hasDisabilityExemption,
      isPrimaryEmployee: p.isPrimaryEmployee ?? true,
      staffEmployerType: p.staffEmployerType ?? 'BOM',
      secondaryFlatPayeRatePct:
        p.secondaryFlatPayeRateBps != null ? String(p.secondaryFlatPayeRateBps / 100) : '30',
      isActive: p.isActive,
    });
  };

  const headerTabs = (
    <nav
      aria-label="Payroll sections"
      className="flex items-center gap-1 overflow-x-auto bg-white dark:bg-slate-900 px-4 sm:px-6 border-t border-slate-200 dark:border-slate-800"
    >
      {SECTION_TABS.map((t) => {
        const active = section === t.id;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setActiveRunId(null);
              setActiveRun(null);
              navigate(t.path);
            }}
            className={`whitespace-nowrap shrink-0 px-3 py-3 text-xs font-semibold border-b-2 transition-colors ${
              active
                ? 'border-[#228B22] text-[#1B6E1B] dark:text-[#4ade80]'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        );
      })}
    </nav>
  );

  const activeLoans = loans.filter((l) => l.status === 'ACTIVE');
  const activeLoansTotal = activeLoans.reduce((sum, l) => sum + l.remainingBalanceCents, 0);
  const configuredProfilesCount = profiles.filter((p) => p.isActive).length;

  return (
    <AppShell title={meta.title} breadcrumb="Payroll">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        <PageHeader
          title={meta.title}
          subtitle={meta.subtitle}
          icon={meta.icon}
          breadcrumbs={
            section === 'overview'
              ? [{ label: 'Payroll' }]
              : [
                  { label: 'Payroll', onClick: () => navigate('/app/payroll') },
                  { label: meta.breadcrumb },
                ]
          }
          actions={
            <>
              <button
                type="button"
                onClick={() => {
                  void loadCore();
                  if (activeRunId) void loadRunDetail(activeRunId);
                  if (section === 'p9a') void loadP9Summary(taxYear);
                }}
                title="Refresh payroll data"
                aria-label="Refresh payroll data"
                className={PAGE_HEADER_SECONDARY_BTN}
              >
                <RefreshCw className={`w-4 h-4 ${loading || loadingRun ? 'animate-spin' : ''}`} />
              </button>
              {canPrepare && (
                <button
                  type="button"
                  onClick={() => setShowCreateRun(true)}
                  title="New payroll run"
                  aria-label="New payroll run"
                  className={PAGE_HEADER_PRIMARY_BTN}
                >
                  <Plus className="w-4 h-4" />
                </button>
              )}
            </>
          }
          footer={headerTabs}
        />

        {error && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-800 dark:text-rose-200">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadCore()}
              className="whitespace-nowrap shrink-0 font-semibold text-rose-700 dark:text-rose-300 hover:underline"
            >
              Retry
            </button>
          </div>
        )}

        {loading ? (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[0, 1, 2, 3].map((k) => (
                <InfoCard key={k} label="Loading…" value="—" loading />
              ))}
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <LoadingState
                variant="table"
                label="Loading payroll workspace"
                description="Fetching runs, staff payroll profiles, statutory rates, and loans."
              />
            </div>
          </div>
        ) : (
          <>
            {/* OVERVIEW */}
            {section === 'overview' && (
              <div className="space-y-6">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <InfoCard
                    label="Latest Employer Cost"
                    value={fmtKes(latestRun?.totalEmployerCostCents ?? 0)}
                    hint={
                      latestRun
                        ? `${latestRun.runNumber} · ${RUN_STATUS_META[latestRun.status].label}`
                        : 'No runs created yet'
                    }
                    icon={Banknote}
                    onClick={() => {
                      if (latestRun) setActiveRunId(latestRun.id);
                      navigate('/app/payroll/runs');
                    }}
                  />
                  <InfoCard
                    label="Latest Net Disbursed"
                    value={fmtKes(latestRun?.totalNetCents ?? 0)}
                    hint={`${latestRun?.entryCount ?? 0} employee(s)`}
                    tone="positive"
                    icon={Wallet}
                  />
                  <InfoCard
                    label="Configured Staff Profiles"
                    value={`${configuredProfilesCount} / ${profiles.length}`}
                    hint={
                      settings?.nssfTier2ContractedOut
                        ? `Tier II default: ${settings.rbaSchemeName || 'RBA Scheme'}`
                        : 'Tier II default: NSSF'
                    }
                    icon={Users}
                    onClick={() => navigate('/app/payroll/profiles')}
                  />
                  <InfoCard
                    label="Active Staff Loans"
                    value={fmtKes(activeLoansTotal)}
                    hint={`${activeLoans.length} active recovery schedule(s)`}
                    icon={HandCoins}
                    onClick={() => navigate('/app/payroll/loans')}
                  />
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Recent Payroll Runs
                    </h2>
                    <button
                      type="button"
                      onClick={() => navigate('/app/payroll/runs')}
                      className="text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap shrink-0"
                    >
                      Open Runs Workbench
                    </button>
                  </div>
                  {runs.length === 0 ? (
                    <div className="px-6 py-12 text-center space-y-3">
                      <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                        No payroll runs created yet
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Configure active staff payroll profiles and generate your first draft run to calculate statutory deductions.
                      </p>
                      {canPrepare && (
                        <button
                          type="button"
                          onClick={() => setShowCreateRun(true)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-4 py-2 text-xs font-semibold text-white transition-colors"
                        >
                          <Plus className="h-3.5 w-3.5" /> New Payroll Run
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800">
                          <tr>
                            <th className={TH_CLASS}>Run #</th>
                            <th className={TH_CLASS}>Period</th>
                            <th className={`${TH_CLASS} text-right`}>Staff</th>
                            <th className={`${TH_CLASS} text-right`}>Gross</th>
                            <th className={`${TH_CLASS} text-right`}>PAYE</th>
                            <th className={`${TH_CLASS} text-right`}>Net Pay</th>
                            <th className={TH_CLASS}>Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {runs.slice(0, 8).map((r) => (
                            <tr
                              key={r.id}
                              onClick={() => {
                                setActiveRunId(r.id);
                                navigate('/app/payroll/runs');
                              }}
                              className="cursor-pointer hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                            >
                              <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                {r.runNumber}
                              </td>
                              <td className="px-4 py-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                {MONTHS[r.periodMonth - 1]} {r.periodYear}
                              </td>
                              <td className="px-4 py-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-400">
                                {r.entryCount}
                              </td>
                              <td className="px-4 py-3 font-mono tabular-nums text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                {fmtKes(r.totalGrossCents)}
                              </td>
                              <td className="px-4 py-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                {fmtKes(r.totalPayeCents)}
                              </td>
                              <td className="px-4 py-3 font-mono tabular-nums text-right font-semibold text-[#1B6E1B] dark:text-[#4ade80] whitespace-nowrap">
                                {fmtKes(r.totalNetCents)}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                <span
                                  className={`font-semibold ${RUN_STATUS_META[r.status]?.className ?? ''}`}
                                >
                                  {RUN_STATUS_META[r.status]?.label ?? r.status}
                                </span>
                                {r.isReconciled && (
                                  <span className="text-slate-500 dark:text-slate-400">
                                    {' '}
                                    · Reconciled
                                  </span>
                                )}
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

            {/* PAYROLL RUNS LIST */}
            {section === 'runs' && !activeRunId && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
                  <div className="flex flex-wrap items-center gap-2 flex-1">
                    <SearchField
                      value={runSearch}
                      onChange={setRunSearch}
                      placeholder="Search run number or period…"
                      ariaLabel="Search payroll runs"
                      className="w-full sm:w-64"
                    />
                    <select
                      aria-label="Filter by run status"
                      value={runStatusFilter}
                      onChange={(e) =>
                        setRunStatusFilter(e.target.value as 'ALL' | PayrollRun['status'])
                      }
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30"
                    >
                      <option value="ALL">All statuses</option>
                      <option value="DRAFT">Draft</option>
                      <option value="SUBMITTED">Submitted</option>
                      <option value="RETURNED">Returned</option>
                      <option value="APPROVED">Approved</option>
                      <option value="PAID">Paid</option>
                      <option value="VOIDED">Voided</option>
                    </select>
                  </div>
                  {canPrepare && (
                    <button
                      type="button"
                      onClick={() => setShowCreateRun(true)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Plus className="h-3.5 w-3.5" /> New Run
                    </button>
                  )}
                </div>

                {filteredRuns.length === 0 ? (
                  <div className="px-6 py-12 text-center space-y-2">
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                      {runs.length === 0
                        ? 'No payroll runs created yet'
                        : 'No payroll runs match your filter'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {runs.length === 0
                        ? 'Create your first draft payroll run to calculate PAYE, NSSF, SHA/SHIF, and Housing Levy.'
                        : 'Clear your search query or change the status filter to view all runs.'}
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800">
                        <tr>
                          <th className={TH_CLASS}>Run #</th>
                          <th className={TH_CLASS}>Period</th>
                          <th className={TH_CLASS}>Status</th>
                          <th className={`${TH_CLASS} text-right`}>Staff</th>
                          <th className={`${TH_CLASS} text-right`}>Gross</th>
                          <th className={`${TH_CLASS} text-right`}>Net Pay</th>
                          <th className={`${TH_CLASS} text-right`}>Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredRuns.map((r) => (
                          <tr
                            key={r.id}
                            className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                          >
                            <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {r.runNumber}
                            </td>
                            <td className="px-4 py-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {MONTHS[r.periodMonth - 1]} {r.periodYear}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <span
                                className={`font-semibold ${RUN_STATUS_META[r.status]?.className ?? ''}`}
                              >
                                {RUN_STATUS_META[r.status]?.label ?? r.status}
                              </span>
                              {r.isReconciled && (
                                <span className="text-slate-500 dark:text-slate-400">
                                  {' '}
                                  · Reconciled
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-400">
                              {r.entryCount}
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums text-right whitespace-nowrap">
                              {fmtKes(r.totalGrossCents)}
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums text-right font-semibold text-[#1B6E1B] dark:text-[#4ade80] whitespace-nowrap">
                              {fmtKes(r.totalNetCents)}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setActiveRunId(r.id)}
                                className="text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                              >
                                Open
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* ACTIVE RUN WORKBENCH */}
            {section === 'runs' && activeRunId && (
              <div className="space-y-5">
                {loadingRun && !activeRun ? (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                    <LoadingState
                      variant="table"
                      label="Loading payroll run"
                      description="Fetching staff calculation lines and reconciliation balances."
                    />
                  </div>
                ) : activeRun ? (
                  <>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between px-5 py-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveRunId(null);
                              setActiveRun(null);
                              setRecon(null);
                            }}
                            aria-label="Back to payroll runs"
                            className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0 transition-colors"
                          >
                            <ArrowLeft className="h-4 w-4" />
                          </button>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                              <h2 className="font-mono text-lg font-bold text-slate-900 dark:text-slate-100">
                                {activeRun.runNumber}
                              </h2>
                              <span
                                className={`text-xs font-semibold ${RUN_STATUS_META[activeRun.status]?.className ?? ''}`}
                              >
                                {RUN_STATUS_META[activeRun.status]?.label ?? activeRun.status}
                              </span>
                              {activeRun.isReconciled && (
                                <span className="text-xs text-slate-500 dark:text-slate-400">
                                  · Reconciled
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {MONTHS[activeRun.periodMonth - 1]} {activeRun.periodYear} ·{' '}
                              {activeRun.entryCount} staff
                              {activeRun.disbursementReference
                                ? ` · Ref ${activeRun.disbursementReference}`
                                : ''}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {(activeRun.status === 'DRAFT' || activeRun.status === 'RETURNED') &&
                            canPrepare && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleSimpleTransition('submit')}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
                              >
                                <Send className="h-3.5 w-3.5" /> Submit for Approval
                              </button>
                            )}
                          {activeRun.status === 'SUBMITTED' && canApprove && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setRunActionText('');
                                  setRunActionModal({ kind: 'return' });
                                }}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 dark:border-rose-800 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 whitespace-nowrap shrink-0 transition-colors"
                              >
                                <Undo2 className="h-3.5 w-3.5" /> Return
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleSimpleTransition('approve')}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" /> Approve &amp; Post Accrual
                              </button>
                            </>
                          )}
                          {activeRun.status === 'APPROVED' && canApprove && (
                            <button
                              type="button"
                              onClick={() => {
                                setRunActionText('');
                                setRunActionModal({ kind: 'paid' });
                              }}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                            >
                              <Wallet className="h-3.5 w-3.5" /> Mark Paid
                            </button>
                          )}
                          {(activeRun.status === 'APPROVED' || activeRun.status === 'PAID') && (
                            <button
                              type="button"
                              onClick={() => setRunTab('exports')}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 transition-colors"
                            >
                              <FileSpreadsheet className="h-3.5 w-3.5" /> Exports
                            </button>
                          )}
                          {activeRun.status !== 'PAID' &&
                            activeRun.status !== 'VOIDED' &&
                            canApprove && (
                              <button
                                type="button"
                                onClick={() => {
                                  setRunActionText('');
                                  setRunActionModal({ kind: 'void' });
                                }}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 transition-colors"
                              >
                                <ShieldAlert className="h-3.5 w-3.5" /> Void
                              </button>
                            )}
                        </div>
                      </div>

                      <InfoCardStrip
                        embedded
                        items={[
                          {
                            label: 'Gross Payroll',
                            value: fmtKes(activeRun.totalGrossCents),
                          },
                          {
                            label: 'Total Deductions',
                            value: fmtKes(activeRun.totalDeductionsCents),
                            hint: `PAYE ${fmtKes(activeRun.totalPayeCents)}`,
                          },
                          {
                            label: 'Net Pay',
                            value: fmtKes(activeRun.totalNetCents),
                            tone: 'positive',
                          },
                          {
                            label: 'Total Employer Cost',
                            value: fmtKes(activeRun.totalEmployerCostCents),
                            hint: `Incl. NSSF, AHL & NITA`,
                          },
                        ]}
                      />
                    </div>

                    {activeRun.returnReason && (
                      <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-800 dark:text-rose-200">
                        <span className="font-semibold">Returned for correction:</span>{' '}
                        {activeRun.returnReason}
                      </div>
                    )}

                    {/* Segmented sub-tabs */}
                    <div className="inline-flex max-w-full overflow-x-auto items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 p-1">
                      <button
                        type="button"
                        onClick={() => setRunTab('entries')}
                        className={`whitespace-nowrap px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                          runTab === 'entries'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        Staff Payroll Lines ({activeEntries.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setRunTab('exports')}
                        className={`whitespace-nowrap px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                          runTab === 'exports'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        Exports &amp; Statutory Pack
                      </button>
                      <button
                        type="button"
                        onClick={() => setRunTab('reconciliation')}
                        className={`whitespace-nowrap px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                          runTab === 'reconciliation'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        Reconciliation &amp; Remittances
                      </button>
                    </div>

                    {runTab === 'entries' && (
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800">
                              <tr>
                                <th className={TH_CLASS}>Employee</th>
                                <th className={TH_CLASS}>Channel</th>
                                <th className={`${TH_CLASS} text-right`}>Gross</th>
                                <th className={`${TH_CLASS} text-right`}>NSSF</th>
                                <th className={`${TH_CLASS} text-right`}>SHIF</th>
                                <th className={`${TH_CLASS} text-right`}>AHL</th>
                                <th className={`${TH_CLASS} text-right`}>PAYE</th>
                                <th className={`${TH_CLASS} text-right`}>Net Pay</th>
                                <th className={TH_CLASS}>Status</th>
                                <th className={`${TH_CLASS} text-right`}>Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {activeEntries.map((e) => (
                                <tr
                                  key={e.id}
                                  className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                                >
                                  <td className="px-4 py-3 whitespace-nowrap">
                                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                                      {e.fullName}
                                    </div>
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                      <span className="font-mono">{e.staffNumber}</span> ·{' '}
                                      <span className="font-mono">{e.kraPin || 'No PIN'}</span>
                                      {e.nssfTier2Destination && (
                                        <>
                                          {' '}
                                          · Tier II:{' '}
                                          {e.nssfTier2Destination === 'RBA_SCHEME' ? 'RBA' : 'NSSF'}
                                        </>
                                      )}
                                      {(e.lineItems?.length ?? 0) > 0 && (
                                        <> · +{e.lineItems!.length} custom item{e.lineItems!.length > 1 ? 's' : ''}</>
                                      )}
                                      {e.unpaidLeaveDays > 0 && (
                                        <> · Unpaid {e.unpaidLeaveDays}d</>
                                      )}
                                      {(e.halfPaySickDays ?? 0) > 0 && (
                                        <> · Half-Pay Sick {e.halfPaySickDays}d</>
                                      )}
                                      {(e.leaveEncashmentDays ?? 0) > 0 && (
                                        <> · Encash {e.leaveEncashmentDays}d</>
                                      )}
                                    </div>
                                  </td>
                                  <td className="px-4 py-3 font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                    {e.paymentChannel === 'MPESA'
                                      ? e.mpesaPhoneMasked || 'Unset'
                                      : e.bankAccountMasked || 'Unset'}
                                  </td>
                                  <td className="px-4 py-3 font-mono tabular-nums text-right whitespace-nowrap">
                                    {fmtKes(e.grossPayCents)}
                                  </td>
                                  <td className="px-4 py-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                    {fmtKes(e.nssfTotalEmployeeCents)}
                                  </td>
                                  <td className="px-4 py-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                    {fmtKes(e.shifEmployeeCents)}
                                  </td>
                                  <td className="px-4 py-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                    {fmtKes(e.housingLevyEmployeeCents)}
                                  </td>
                                  <td className="px-4 py-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                    {fmtKes(e.netPayeCents)}
                                  </td>
                                  <td className="px-4 py-3 font-mono tabular-nums text-right font-semibold text-[#1B6E1B] dark:text-[#4ade80] whitespace-nowrap">
                                    {fmtKes(e.netPayCents)}
                                  </td>
                                  <td className="px-4 py-3 text-[11px] whitespace-nowrap">
                                    <div className="font-medium text-slate-800 dark:text-slate-200">
                                      {humanizeStatus(e.payslipStatus)}
                                    </div>
                                    <div
                                      className={
                                        e.disbursementStatus === 'BOUNCED'
                                          ? 'text-rose-600 dark:text-rose-400 font-medium'
                                          : 'text-slate-500 dark:text-slate-400'
                                      }
                                    >
                                      {humanizeStatus(e.disbursementStatus)}
                                      {e.disbursementStatus === 'BOUNCED' && e.bankReturnReference
                                        ? ` (${e.bankReturnReference})`
                                        : ''}
                                    </div>
                                  </td>
                                  <td className="px-4 py-3 text-right space-x-3 whitespace-nowrap">
                                    {(activeRun.status === 'DRAFT' ||
                                      activeRun.status === 'RETURNED') &&
                                      canPrepare && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingEntry(e);
                                            setEntryForm({
                                              unpaidLeaveDays: String(e.unpaidLeaveDays),
                                              overtime: String(e.overtimeCents / 100),
                                              bonus: String(e.bonusCents / 100),
                                              adjustmentNote: e.adjustmentNote ?? '',
                                            });
                                            setLineItemForm({
                                              type: 'ALLOWANCE',
                                              label: '',
                                              code: '',
                                              amount: '',
                                              isTaxable: true,
                                              isPensionable: false,
                                              isProratable: false,
                                              isPreTax: false,
                                              note: '',
                                            });
                                          }}
                                          className="text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                                        >
                                          Adjust
                                        </button>
                                      )}
                                    {e.payslipStatus === 'GENERATED' && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void downloadFromApi(
                                            `/v1/payroll/entries/${e.id}/payslip-pdf`,
                                            `Payslip_${e.staffNumber}.pdf`
                                          )
                                        }
                                        className="text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                                      >
                                        PDF
                                      </button>
                                    )}
                                    {activeRun.status === 'PAID' &&
                                      canApprove &&
                                      e.disbursementStatus !== 'BOUNCED' && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setRunActionText('');
                                            setRunActionReturnRef('');
                                            setRunActionModal({
                                              kind: 'bounce',
                                              entryId: e.id,
                                              entryName: e.fullName,
                                            });
                                          }}
                                          className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline"
                                        >
                                          Bounce
                                        </button>
                                      )}
                                    {activeRun.status === 'PAID' &&
                                      canApprove &&
                                      e.disbursementStatus === 'BOUNCED' && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setRunActionText('');
                                            setRunActionUseUpdatedBank(true);
                                            setRunActionModal({
                                              kind: 'reissue',
                                              entryId: e.id,
                                              entryName: e.fullName,
                                            });
                                          }}
                                          className="text-xs font-semibold text-amber-700 dark:text-amber-400 hover:underline"
                                        >
                                          Reissue
                                        </button>
                                      )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {runTab === 'exports' && (
                      <PayrollExportsPanel
                        run={activeRun}
                        entries={activeEntries}
                        settings={settings}
                        rtgsThresholdCents={configs[0]?.rtgsThresholdCents}
                        onOpenP9a={() => {
                          setActiveRunId(null);
                          setActiveRun(null);
                          navigate('/app/payroll/p9a');
                        }}
                      />
                    )}

                    {runTab === 'reconciliation' && recon && (
                      <div className="space-y-5">
                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
                            <div>
                              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                Statutory Liability Zero-Out Check ·{' '}
                                <span
                                  className={
                                    recon.isReconciled
                                      ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                                      : recon.reconciliationStatus === 'VARIANCE_FLAGGED'
                                        ? 'text-amber-700 dark:text-amber-400'
                                        : 'text-slate-600 dark:text-slate-300'
                                  }
                                >
                                  {humanizeStatus(
                                    recon.reconciliationStatus ??
                                      (recon.isReconciled ? 'RECONCILED' : 'IN_PROGRESS')
                                  )}
                                </span>
                              </h3>
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                Open bounced: {recon.bouncedOpenCount}
                                {recon.bouncedOpenCount > 0 && recon.bouncedNetPayTotalCents !== undefined
                                  ? ` (${fmtKes(recon.bouncedNetPayTotalCents)})`
                                  : ''}{' '}
                                · Total variance:{' '}
                                <span className="font-mono tabular-nums">
                                  {fmtKes(recon.totalVarianceCents)}
                                </span>
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              {recon.ledgerClearingBalances && (
                                <button
                                  type="button"
                                  onClick={() => setShowGlClearing((v) => !v)}
                                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                                >
                                  {showGlClearing ? 'Hide GL Clearing' : 'GL Clearing Balances'}
                                </button>
                              )}
                              {activeRun.status === 'PAID' &&
                                !recon.isReconciled &&
                                recon.totalVarianceCents === 0 &&
                                (recon.bouncedOpenCount === 0 || acknowledgeBouncedLiability) &&
                                canApprove && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleFinalizeReconciliation()}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
                                  >
                                    <Lock className="h-3.5 w-3.5" /> Finalize &amp; Lock
                                  </button>
                                )}
                            </div>
                          </div>
                          {activeRun.status === 'PAID' &&
                            !recon.isReconciled &&
                            recon.totalVarianceCents === 0 &&
                            canApprove && (
                              <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 px-5 py-3 space-y-2.5">
                                {recon.bouncedOpenCount > 0 && (
                                  <label className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      className="mt-0.5 h-4 w-4 accent-[#228B22]"
                                      checked={acknowledgeBouncedLiability}
                                      onChange={(e) =>
                                        setAcknowledgeBouncedLiability(e.target.checked)
                                      }
                                    />
                                    <span>
                                      Acknowledge {recon.bouncedOpenCount} open bounced salary
                                      entry(s) held in GL 2115 (Returned Salaries Payable) so this
                                      period can close.
                                    </span>
                                  </label>
                                )}
                                <div className="max-w-lg">
                                  <input
                                    placeholder="Optional sign-off notes for the reconciliation audit log"
                                    value={reconSignOffNotes}
                                    onChange={(e) => setReconSignOffNotes(e.target.value)}
                                    className={INPUT_CLASS}
                                  />
                                </div>
                              </div>
                            )}
                          {showGlClearing && recon.ledgerClearingBalances && (
                            <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 px-5 py-3">
                              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                                School GL Payroll Clearing Accounts (Net Balance)
                              </p>
                              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs">
                                {[
                                  ['2110', 'Net Salaries'],
                                  ['2115', 'Returned Salaries'],
                                  ['2120', 'KRA PAYE'],
                                  ['2125', 'KRA AHL'],
                                  ['2130', 'NSSF'],
                                  ['2135', 'SHA / SHIF'],
                                  ['2140', 'RBA Pension'],
                                  ['2145', 'NITA Levy'],
                                  ['2150', 'HELB / Sacco'],
                                ].map(([code, name]) => (
                                  <div
                                    key={code}
                                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2"
                                  >
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                      <span className="font-mono">{code}</span> · {name}
                                    </div>
                                    <div className="mt-0.5 font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                                      {fmtKes(recon.ledgerClearingBalances?.[code] ?? 0)}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                              <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800">
                                <tr>
                                  <th className={TH_CLASS}>Authority (GL Account)</th>
                                  <th className={`${TH_CLASS} text-right`}>Expected</th>
                                  <th className={`${TH_CLASS} text-right`}>Remitted</th>
                                  <th className={`${TH_CLASS} text-right`}>Variance</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {recon.statutoryRows.map((row) => (
                                  <tr key={row.authority}>
                                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                      {row.label}
                                    </td>
                                    <td className="px-4 py-3 font-mono tabular-nums text-right whitespace-nowrap">
                                      {fmtKes(row.expectedCents)}
                                    </td>
                                    <td className="px-4 py-3 font-mono tabular-nums text-right whitespace-nowrap">
                                      {fmtKes(row.remittedCents)}
                                    </td>
                                    <td
                                      className={`px-4 py-3 font-mono tabular-nums text-right font-semibold whitespace-nowrap ${
                                        row.varianceCents === 0
                                          ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                                          : 'text-amber-700 dark:text-amber-400'
                                      }`}
                                    >
                                      {fmtKes(row.varianceCents)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>

                        {(recon.remittances.length > 0 || recon.reconciliations.length > 0) && (
                          <div className="grid gap-5 lg:grid-cols-2">
                            {recon.remittances.length > 0 && (
                              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                                <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3">
                                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                    Recorded Remittance Receipts
                                  </h3>
                                </div>
                                <div className="overflow-x-auto">
                                  <table className="w-full text-left text-xs">
                                    <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800">
                                      <tr>
                                        <th className={TH_CLASS}>Authority</th>
                                        <th className={TH_CLASS}>PRN / Ref</th>
                                        <th className={TH_CLASS}>Paid Date</th>
                                        <th className={`${TH_CLASS} text-right`}>Amount</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                      {recon.remittances.map((rm) => (
                                        <tr key={rm.id}>
                                          <td className="px-4 py-2.5 font-medium whitespace-nowrap">
                                            {humanizeStatus(rm.authority)}
                                          </td>
                                          <td className="px-4 py-2.5 font-mono text-[11px] whitespace-nowrap">
                                            {rm.referenceNumber}
                                          </td>
                                          <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                                            {rm.paidDate}
                                          </td>
                                          <td className="px-4 py-2.5 font-mono tabular-nums text-right font-semibold whitespace-nowrap">
                                            {fmtKes(rm.amountCents)}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            )}

                            {recon.reconciliations.length > 0 && (
                              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                                <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3">
                                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                    Imported Statement Matches
                                  </h3>
                                </div>
                                <div className="overflow-x-auto">
                                  <table className="w-full text-left text-xs">
                                    <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800">
                                      <tr>
                                        <th className={TH_CLASS}>Reference</th>
                                        <th className={`${TH_CLASS} text-right`}>Matched</th>
                                        <th className={`${TH_CLASS} text-right`}>Unmatched</th>
                                        <th className={`${TH_CLASS} text-right`}>Fees</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                      {recon.reconciliations.map((st) => (
                                        <tr key={st.id}>
                                          <td className="px-4 py-2.5 font-mono text-[11px] whitespace-nowrap">
                                            {st.statementReference}
                                          </td>
                                          <td className="px-4 py-2.5 font-mono tabular-nums text-right text-[#1B6E1B] dark:text-[#4ade80]">
                                            {st.matchedCount}
                                          </td>
                                          <td className="px-4 py-2.5 font-mono tabular-nums text-right text-amber-700 dark:text-amber-400">
                                            {st.unmatchedCount}
                                          </td>
                                          <td className="px-4 py-2.5 font-mono tabular-nums text-right whitespace-nowrap">
                                            {fmtKes(st.totalBankFeesCents)}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {activeRun.status === 'PAID' && canApprove && (
                          <div className="grid gap-5 lg:grid-cols-2">
                            <form
                              onSubmit={handleRecordRemittance}
                              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
                            >
                              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                Record Statutory Remittance Proof
                              </h3>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <label className={LABEL_CLASS}>Authority</label>
                                  <select
                                    value={remitForm.authority}
                                    onChange={(e) =>
                                      setRemitForm((s) => ({ ...s, authority: e.target.value }))
                                    }
                                    className={INPUT_CLASS}
                                  >
                                    {[
                                      ['KRA_PAYE', 'KRA PAYE (2120)'],
                                      ['KRA_AHL', 'KRA Housing Levy (2125)'],
                                      ['NSSF', 'NSSF (2130)'],
                                      ['SHA_SHIF', 'SHA / SHIF (2135)'],
                                      ['RBA_PENSION', 'RBA Pension Fund (2140)'],
                                      ['NITA', 'NITA Levy (2145)'],
                                      ['HELB_SACCO', 'HELB / Sacco (2150)'],
                                    ].map(([val, lbl]) => (
                                      <option key={val} value={val}>
                                        {lbl}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div>
                                  <label className={LABEL_CLASS}>Amount (KES)</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0.01"
                                    required
                                    placeholder="0.00"
                                    value={remitForm.amount}
                                    onChange={(e) =>
                                      setRemitForm((s) => ({ ...s, amount: e.target.value }))
                                    }
                                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                                  />
                                </div>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <label className={LABEL_CLASS}>PRN / Receipt Reference</label>
                                  <input
                                    required
                                    placeholder="e.g. PRN-2026-001"
                                    value={remitForm.referenceNumber}
                                    onChange={(e) =>
                                      setRemitForm((s) => ({
                                        ...s,
                                        referenceNumber: e.target.value,
                                      }))
                                    }
                                    className={`${INPUT_CLASS} font-mono`}
                                  />
                                </div>
                                <div>
                                  <label className={LABEL_CLASS}>Payment Date</label>
                                  <input
                                    type="date"
                                    required
                                    value={remitForm.paidDate}
                                    onChange={(e) =>
                                      setRemitForm((s) => ({ ...s, paidDate: e.target.value }))
                                    }
                                    className={`${INPUT_CLASS} font-mono`}
                                  />
                                </div>
                              </div>
                              <button
                                type="submit"
                                disabled={busy}
                                className="rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 transition-colors"
                              >
                                Post Remittance &amp; GL Entry
                              </button>
                            </form>

                            <form
                              onSubmit={handleImportStatement}
                              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
                            >
                              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                Import Bank / M-Pesa CSV Statement
                              </h3>
                              <div>
                                <label className={LABEL_CLASS}>Statement Reference</label>
                                <input
                                  required
                                  placeholder="e.g. KCB-JAN-2026"
                                  value={stmtForm.statementReference}
                                  onChange={(e) =>
                                    setStmtForm((s) => ({
                                      ...s,
                                      statementReference: e.target.value,
                                    }))
                                  }
                                  className={INPUT_CLASS}
                                />
                              </div>
                              <div>
                                <label className={LABEL_CLASS}>
                                  CSV Rows (account,amount,fee,reference,status)
                                </label>
                                <textarea
                                  rows={3}
                                  required
                                  placeholder="account,amount,fee,reference,status"
                                  value={stmtForm.csvContent}
                                  onChange={(e) =>
                                    setStmtForm((s) => ({ ...s, csvContent: e.target.value }))
                                  }
                                  className={`${INPUT_CLASS} font-mono`}
                                />
                              </div>
                              <button
                                type="submit"
                                disabled={busy}
                                className="rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 transition-colors"
                              >
                                Auto-Match &amp; Post Bank Fees
                              </button>
                            </form>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                ) : null}
              </div>
            )}

            {/* STAFF PAYROLL PROFILES */}
            {section === 'profiles' && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
                  <div className="flex flex-wrap items-center gap-2 flex-1">
                    <SearchField
                      value={profileSearch}
                      onChange={setProfileSearch}
                      placeholder="Search name, staff #, or KRA PIN…"
                      ariaLabel="Search staff payroll profiles"
                      className="w-full sm:w-72"
                    />
                    <select
                      aria-label="Filter by Tier II fund or status"
                      value={profileTierFilter}
                      onChange={(e) =>
                        setProfileTierFilter(
                          e.target.value as 'ALL' | 'NSSF' | 'RBA' | 'UNCONFIGURED'
                        )
                      }
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30"
                    >
                      <option value="ALL">All staff</option>
                      <option value="NSSF">Tier II: NSSF</option>
                      <option value="RBA">Tier II: RBA Scheme</option>
                      <option value="UNCONFIGURED">Unconfigured only</option>
                    </select>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                    {filteredProfiles.length} of {profiles.length} staff
                  </p>
                </div>

                {filteredProfiles.length === 0 ? (
                  <div className="px-6 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                    No staff payroll profiles match your filter.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800">
                        <tr>
                          <th className={TH_CLASS}>Staff</th>
                          <th className={TH_CLASS}>KRA PIN</th>
                          <th className={TH_CLASS}>Channel</th>
                          <th className={TH_CLASS}>Bank + Branch</th>
                          <th className={`${TH_CLASS} text-right`}>Basic</th>
                          <th className={`${TH_CLASS} text-right`}>Allowances</th>
                          <th className={TH_CLASS}>Tier II Fund</th>
                          <th className={TH_CLASS}>Status</th>
                          <th className={`${TH_CLASS} text-right`}>Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredProfiles.map((p) => (
                          <tr
                            key={p.staffId}
                            className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                          >
                            <td className="px-4 py-3 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                  {p.fullName}
                                </span>
                                {p.staffEmployerType === 'TSC_SECONDED' && (
                                  <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                                    TSC
                                  </span>
                                )}
                                {!p.isPrimaryEmployee && (
                                  <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                    Secondary
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                <span className="font-mono">{p.staffNumber}</span> ·{' '}
                                {p.designation || 'Staff'}
                                {p.campusAllocations && p.campusAllocations.length > 1 && (
                                  <span className="ml-1.5 text-[#1B6E1B] dark:text-[#4ade80] font-medium">
                                    · {p.campusAllocations.length} campuses split
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {p.kraPin || '—'}
                            </td>
                            <td className="px-4 py-3 text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {p.paymentChannel === 'MPESA'
                                ? `M-Pesa ${p.mpesaPhoneMasked ?? 'unset'}`
                                : `${p.bankName ?? 'Bank'} ${p.bankAccountMasked ?? 'unset'}`}
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {p.paymentChannel === 'MPESA'
                                ? '—'
                                : p.bankBranchCombined ??
                                  formatCombinedBankBranch(p.bankCode, p.bankBranchCode, banks)}
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums text-right whitespace-nowrap">
                              {fmtKes(p.basicSalaryCents)}
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums text-right whitespace-nowrap">
                              {fmtKes(
                                p.housingAllowanceCents +
                                  p.transportAllowanceCents +
                                  p.otherAllowancesCents
                              )}
                            </td>
                            <td className="px-4 py-3 text-[11px] text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {p.nssfTier2Destination === 'RBA_SCHEME'
                                ? 'RBA Scheme'
                                : p.nssfTier2Destination === 'NSSF'
                                  ? 'NSSF'
                                  : settings?.nssfTier2ContractedOut
                                    ? 'Default (RBA)'
                                    : 'Default (NSSF)'}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <span
                                className={
                                  p.isActive
                                    ? 'font-semibold text-[#1B6E1B] dark:text-[#4ade80]'
                                    : 'text-amber-700 dark:text-amber-400 font-medium'
                                }
                              >
                                {p.isActive ? 'Active' : 'Unconfigured'}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              {canPrepare && (
                                <button
                                  type="button"
                                  onClick={() => openProfileEditor(p)}
                                  className="text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                                >
                                  Configure
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {section === 'profiles' && (
              <BankChangeRequestsPanel
                canApprove={canApprove}
                onApproved={() => void loadCore()}
              />
            )}

            {/* LOANS & ADVANCES */}
            {section === 'loans' && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Declining-Balance Staff Loans &amp; Advances
                  </h2>
                  {canPrepare && (
                    <button
                      type="button"
                      disabled={profiles.length === 0}
                      onClick={() => setShowCreateLoan(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
                    >
                      <Plus className="h-3.5 w-3.5" /> Record Loan
                    </button>
                  )}
                </div>
                {loans.length === 0 ? (
                  <div className="px-6 py-12 text-center space-y-2">
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                      No staff loans or advances recorded
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Record an advance or loan schedule to deduct installments automatically during payroll runs.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800">
                        <tr>
                          <th className={TH_CLASS}>Employee</th>
                          <th className={TH_CLASS}>Type / Description</th>
                          <th className={`${TH_CLASS} text-right`}>Principal</th>
                          <th className={`${TH_CLASS} text-right`}>Installment</th>
                          <th className={`${TH_CLASS} text-right`}>Remaining</th>
                          <th className={TH_CLASS}>Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {loans.map((l) => (
                          <tr
                            key={l.id}
                            className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                          >
                            <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {l.staffName}
                            </td>
                            <td className="px-4 py-3">
                              <div className="text-slate-900 dark:text-slate-100 font-medium">
                                {l.description}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {LOAN_TYPE_LABELS[l.loanType] ?? humanizeStatus(l.loanType)} · Disbursed{' '}
                                <span className="font-mono">{l.disbursedDate}</span>
                              </div>
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums text-right whitespace-nowrap">
                              {fmtKes(l.principalCents)}
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums text-right whitespace-nowrap">
                              {fmtKes(l.monthlyInstallmentCents)}
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums text-right font-semibold whitespace-nowrap">
                              {fmtKes(l.remainingBalanceCents)}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <span
                                className={
                                  l.status === 'ACTIVE'
                                    ? 'font-semibold text-amber-700 dark:text-amber-400'
                                    : l.status === 'PAID_OFF'
                                      ? 'font-semibold text-[#1B6E1B] dark:text-[#4ade80]'
                                      : 'text-slate-500 dark:text-slate-400'
                                }
                              >
                                {humanizeStatus(l.status)}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* STATUTORY RATES */}
            {section === 'rates' && (
              <StatutoryRatesPanel
                configs={configs}
                runs={runs}
                canApprove={canApprove}
                canPrepare={canPrepare}
                onRefresh={loadCore}
              />
            )}

            {/* ANNUAL KRA P9A & AUDIT */}
            {section === 'p9a' && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
                  <div className="flex items-center gap-3">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Annual KRA Form P9A Tax Cards
                    </h2>
                    <input
                      type="number"
                      aria-label="Tax year"
                      min={2024}
                      max={2100}
                      value={taxYear}
                      onChange={(e) => setTaxYear(Number(e.target.value))}
                      className="w-24 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-[#228B22]/30"
                    />
                  </div>
                  {p9Summary.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        void downloadFromApi(
                          `/v1/payroll/tax-years/${taxYear}/p9a/bulk-zip`,
                          `KRA_P9A_BULK_${taxYear}.zip`
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" /> Download All P9A (ZIP)
                    </button>
                  )}
                </div>

                {loadingP9 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <tbody>
                        <TableSkeletonRows
                          rows={4}
                          columns={[
                            { key: 'emp' },
                            { key: 'pin' },
                            { key: 'mo', align: 'right' },
                            { key: 'gross', align: 'right' },
                            { key: 'chg', align: 'right' },
                            { key: 'paye', align: 'right' },
                            { key: 'pdf', align: 'right' },
                          ]}
                        />
                      </tbody>
                    </table>
                  </div>
                ) : p9Summary.length === 0 ? (
                  <div className="px-6 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                    No paid payroll runs exist for {taxYear}.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800">
                        <tr>
                          <th className={TH_CLASS}>Employee</th>
                          <th className={TH_CLASS}>KRA PIN</th>
                          <th className={`${TH_CLASS} text-right`}>Months</th>
                          <th className={`${TH_CLASS} text-right`}>Total Gross</th>
                          <th className={`${TH_CLASS} text-right`}>Chargeable Pay</th>
                          <th className={`${TH_CLASS} text-right`}>PAYE Deducted</th>
                          <th className={`${TH_CLASS} text-right`}>PDF</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {p9Summary.map((row) => (
                          <tr
                            key={row.staffId}
                            className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                          >
                            <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {row.fullName}
                            </td>
                            <td className="px-4 py-3 font-mono whitespace-nowrap">
                              {row.kraPin}
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums text-right">
                              {row.monthsPaidCount}
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums text-right whitespace-nowrap">
                              {fmtKes(row.totalGrossCents)}
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums text-right whitespace-nowrap">
                              {fmtKes(row.totalChargeableCents)}
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums text-right font-semibold whitespace-nowrap">
                              {fmtKes(row.totalPayeCents)}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() =>
                                  void downloadFromApi(
                                    `/v1/payroll/tax-years/${taxYear}/p9a/${row.staffId}/pdf`,
                                    `P9A_${taxYear}_${row.staffNumber}.pdf`
                                  )
                                }
                                className="text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                              >
                                Download P9A
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* SETTINGS */}
            {section === 'settings' && settings && (
              <form
                onSubmit={handleSaveSettings}
                className="max-w-5xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6"
              >
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Employer Statutory Identifiers
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Printed on KRA P10, NSSF SF24, SHA schedules, and employee Form P9A tax cards.
                  </p>
                  <div className="mt-4 grid gap-4 sm:grid-cols-3">
                    <div>
                      <label className={LABEL_CLASS}>Employer KRA PIN</label>
                      <input
                        disabled={!canApprove}
                        value={settings.employerKraPin}
                        onChange={(e) =>
                          setSettings({ ...settings, employerKraPin: e.target.value })
                        }
                        className={`${INPUT_CLASS} font-mono`}
                      />
                    </div>
                    <div>
                      <label className={LABEL_CLASS}>Employer NSSF Code</label>
                      <input
                        disabled={!canApprove}
                        value={settings.employerNssfCode}
                        onChange={(e) =>
                          setSettings({ ...settings, employerNssfCode: e.target.value })
                        }
                        className={`${INPUT_CLASS} font-mono`}
                      />
                    </div>
                    <div>
                      <label className={LABEL_CLASS}>Employer SHA Code</label>
                      <input
                        disabled={!canApprove}
                        value={settings.employerShaCode}
                        onChange={(e) =>
                          setSettings({ ...settings, employerShaCode: e.target.value })
                        }
                        className={`${INPUT_CLASS} font-mono`}
                      />
                    </div>
                  </div>
                </div>

                <div className="border-t border-slate-200 dark:border-slate-800 pt-5">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Calculation &amp; Disbursement Defaults
                  </h2>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className={LABEL_CLASS}>Proration Basis</label>
                      <select
                        disabled={!canApprove}
                        value={settings.prorationBasis}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            prorationBasis: e.target.value as PayrollSettings['prorationBasis'],
                          })
                        }
                        className={INPUT_CLASS}
                      >
                        <option value="ACTUAL_CALENDAR_DAYS">Actual Calendar Days</option>
                        <option value="FIXED_30_DAYS">Fixed 30 Days</option>
                      </select>
                    </div>
                    <div>
                      <label className={LABEL_CLASS}>Primary Disbursement Bank</label>
                      <select
                        disabled={!canApprove}
                        value={settings.defaultBankCode}
                        onChange={(e) =>
                          setSettings({ ...settings, defaultBankCode: e.target.value })
                        }
                        className={INPUT_CLASS}
                      >
                        {banks.map((b) => (
                          <option key={b.code} value={b.code}>
                            {b.code} — {b.shortName}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-4">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    NSSF Tier II Pension Routing
                  </h2>
                  <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      disabled={!canApprove}
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 accent-[#228B22]"
                      checked={settings.nssfTier2ContractedOut}
                      onChange={(e) =>
                        setSettings({ ...settings, nssfTier2ContractedOut: e.target.checked })
                      }
                    />
                    <span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100 block">
                        Default NSSF Tier II to a registered private RBA pension fund
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Tier II (6% employee + 6% employer) is always calculated and deducted. Tier I always goes to NSSF; enable this to route Tier II to the school&apos;s RBA-registered pension fund by default (can be overridden per employee).
                      </span>
                    </span>
                  </label>
                  {settings.nssfTier2ContractedOut && (
                    <div className="grid gap-4 sm:grid-cols-2 pl-6">
                      <div>
                        <label className={LABEL_CLASS}>Registered RBA Pension Scheme Name</label>
                        <input
                          disabled={!canApprove}
                          value={settings.rbaSchemeName}
                          onChange={(e) =>
                            setSettings({ ...settings, rbaSchemeName: e.target.value })
                          }
                          placeholder="e.g. School Staff Umbrella Pension Scheme"
                          className={INPUT_CLASS}
                        />
                      </div>
                      <div>
                        <label className={LABEL_CLASS}>RBA Registration Number</label>
                        <input
                          disabled={!canApprove}
                          value={settings.rbaSchemeRegNumber}
                          onChange={(e) =>
                            setSettings({ ...settings, rbaSchemeRegNumber: e.target.value })
                          }
                          placeholder="e.g. RBA/UP/00123"
                          className={`${INPUT_CLASS} font-mono`}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-4">
                  <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      disabled={!canApprove}
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 accent-[#228B22]"
                      checked={settings.enforcePayrollMakerChecker}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          enforcePayrollMakerChecker: e.target.checked,
                        })
                      }
                    />
                    <span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100 block">
                        Enforce maker-checker segregation
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Prevents the user who submitted a payroll run from approving the same run.
                      </span>
                    </span>
                  </label>
                </div>

                <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-4">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Payslip PDF Template
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Choose the default payslip layout issued to staff. Previously generated payslips automatically re-render using your active template when downloaded.
                    </p>
                  </div>
                  <PayslipTemplatePicker
                    value={settings.payslipTemplate ?? 'EXECUTIVE_GRID'}
                    disabled={!canApprove}
                    runs={runs}
                    onChange={(next) => setSettings({ ...settings, payslipTemplate: next })}
                  />
                </div>

                {canApprove && (
                  <div className="pt-1 flex justify-end">
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-5 py-2 text-xs font-semibold text-white disabled:opacity-50 transition-colors"
                    >
                      Save Settings
                    </button>
                  </div>
                )}
              </form>
            )}
          </>
        )}
      </div>

      {/* Create Run Modal */}
      <FormModal
        open={showCreateRun}
        title="New Draft Payroll Run"
        subtitle="Generates calculation lines for all active staff payroll profiles."
        maxWidthClass="max-w-md"
        busy={busy}
        onClose={() => setShowCreateRun(false)}
      >
        <form onSubmit={handleCreateRun} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL_CLASS}>Period Year</label>
              <input
                type="number"
                min={2024}
                max={2100}
                required
                value={newRun.periodYear}
                onChange={(e) =>
                  setNewRun((s) => ({ ...s, periodYear: Number(e.target.value) }))
                }
                className={`${INPUT_CLASS} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Period Month</label>
              <select
                value={newRun.periodMonth}
                onChange={(e) =>
                  setNewRun((s) => ({ ...s, periodMonth: Number(e.target.value) }))
                }
                className={INPUT_CLASS}
              >
                {MONTHS.map((m, i) => (
                  <option key={m} value={i + 1}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className={LABEL_CLASS}>Run Notes (optional)</label>
            <input
              placeholder="e.g. Term 1 bonus included for science teachers"
              value={newRun.notes}
              onChange={(e) => setNewRun((s) => ({ ...s, notes: e.target.value }))}
              className={INPUT_CLASS}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setShowCreateRun(false)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              Generate Draft
            </button>
          </div>
        </form>
      </FormModal>

      {/* Adjust Entry Modal */}
      <FormModal
        open={Boolean(editingEntry)}
        title={editingEntry ? `Adjust ${editingEntry.fullName}` : 'Adjust Payroll Entry'}
        subtitle={editingEntry ? `${editingEntry.staffNumber} · Recalculates statutory taxes automatically` : undefined}
        maxWidthClass="max-w-2xl"
        busy={busy}
        onClose={() => setEditingEntry(null)}
      >
        <div className="space-y-6">
          <form onSubmit={handleSaveEntry} className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className={LABEL_CLASS}>Unpaid Leave Days</label>
                <input
                  type="number"
                  min={0}
                  max={31}
                  step="0.5"
                  value={entryForm.unpaidLeaveDays}
                  onChange={(e) =>
                    setEntryForm((s) => ({ ...s, unpaidLeaveDays: e.target.value }))
                  }
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Overtime (KES)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={entryForm.overtime}
                  onChange={(e) => setEntryForm((s) => ({ ...s, overtime: e.target.value }))}
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Bonus (KES)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={entryForm.bonus}
                  onChange={(e) => setEntryForm((s) => ({ ...s, bonus: e.target.value }))}
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
            </div>
            <div>
              <label className={LABEL_CLASS}>Adjustment Note</label>
              <input
                placeholder="Reason for adjustment"
                value={entryForm.adjustmentNote}
                onChange={(e) =>
                  setEntryForm((s) => ({ ...s, adjustmentNote: e.target.value }))
                }
                className={INPUT_CLASS}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setEditingEntry(null)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                Recalculate Base Adjustments
              </button>
            </div>
          </form>

          {editingEntry && (
            <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Custom Allowances &amp; Deductions ({editingEntry.lineItems?.length ?? 0})
                </h4>
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Current Net: {fmtKes(editingEntry.netPayCents)}
                </span>
              </div>

              {(editingEntry.lineItems?.length ?? 0) > 0 && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                  {editingEntry.lineItems!.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {item.label}
                          {item.code && (
                            <span className="ml-1.5 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                              [{item.code}]
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {item.type === 'ALLOWANCE'
                            ? [
                                'Allowance',
                                item.isTaxable ? 'Taxable' : 'Non-taxable',
                                item.isPensionable ? 'Pensionable' : null,
                                item.isProratable ? 'Proratable' : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')
                            : `Deduction · ${item.isPreTax ? 'Pre-Tax RBA Pension' : 'Post-Tax'}`}
                          {item.note ? ` · ${item.note}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span
                          className={`font-mono tabular-nums font-semibold ${
                            item.type === 'ALLOWANCE'
                              ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {item.type === 'DEDUCTION' ? '−' : '+'}
                          {fmtKes(item.amountCents)}
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRemoveLineItem(item.id)}
                          className="text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:underline disabled:opacity-50"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-3.5 space-y-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Add Custom Line Item
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className={LABEL_CLASS}>Type</label>
                    <select
                      value={lineItemForm.type}
                      onChange={(e) => {
                        const nextType = e.target.value as 'ALLOWANCE' | 'DEDUCTION';
                        setLineItemForm((s) => ({
                          ...s,
                          type: nextType,
                          isTaxable: nextType === 'ALLOWANCE',
                          isPensionable: false,
                          isProratable: false,
                          isPreTax: false,
                        }));
                      }}
                      className={INPUT_CLASS}
                    >
                      <option value="ALLOWANCE">Allowance</option>
                      <option value="DEDUCTION">Deduction</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className={LABEL_CLASS}>Label</label>
                    <input
                      placeholder="e.g. Responsibility Allowance"
                      value={lineItemForm.label}
                      onChange={(e) =>
                        setLineItemForm((s) => ({ ...s, label: e.target.value }))
                      }
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>Amount (KES)</label>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      placeholder="0.00"
                      value={lineItemForm.amount}
                      onChange={(e) =>
                        setLineItemForm((s) => ({ ...s, amount: e.target.value }))
                      }
                      className={`${INPUT_CLASS} font-mono tabular-nums`}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className={LABEL_CLASS}>Code (optional)</label>
                    <input
                      placeholder="e.g. DUTY_ALLOWANCE"
                      value={lineItemForm.code}
                      onChange={(e) =>
                        setLineItemForm((s) => ({ ...s, code: e.target.value }))
                      }
                      className={`${INPUT_CLASS} font-mono uppercase`}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>Note (optional)</label>
                    <input
                      placeholder="Payslip note"
                      value={lineItemForm.note}
                      onChange={(e) =>
                        setLineItemForm((s) => ({ ...s, note: e.target.value }))
                      }
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-slate-300">
                    {lineItemForm.type === 'ALLOWANCE' ? (
                      <>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-[#228B22]"
                            checked={lineItemForm.isTaxable}
                            onChange={(e) =>
                              setLineItemForm((s) => ({ ...s, isTaxable: e.target.checked }))
                            }
                          />
                          Taxable
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-[#228B22]"
                            checked={lineItemForm.isPensionable}
                            onChange={(e) =>
                              setLineItemForm((s) => ({ ...s, isPensionable: e.target.checked }))
                            }
                          />
                          Pensionable
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-[#228B22]"
                            checked={lineItemForm.isProratable}
                            onChange={(e) =>
                              setLineItemForm((s) => ({ ...s, isProratable: e.target.checked }))
                            }
                          />
                          Proratable
                        </label>
                      </>
                    ) : (
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-[#228B22]"
                          checked={lineItemForm.isPreTax}
                          onChange={(e) =>
                            setLineItemForm((s) => ({ ...s, isPreTax: e.target.checked }))
                          }
                        />
                        Pre-Tax RBA Pension Deduction
                      </label>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleAddLineItem()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Line Item
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </FormModal>

      {/* Staff Payroll Profile Modal */}
      <FormModal
        open={Boolean(editingProfile)}
        title={editingProfile ? editingProfile.fullName : 'Configure Payroll Profile'}
        subtitle={
          editingProfile
            ? `${editingProfile.staffNumber} · ${editingProfile.designation || 'Staff'}`
            : undefined
        }
        maxWidthClass="max-w-2xl"
        busy={busy}
        onClose={() => setEditingProfile(null)}
      >
        {editingProfile && (
          <form onSubmit={handleSaveProfile} className="space-y-5">
            <div>
              <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2.5">
                Monthly Compensation (KES)
              </h4>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className={LABEL_CLASS}>Basic Salary</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={profileForm.basic}
                    onChange={(e) => setProfileForm((s) => ({ ...s, basic: e.target.value }))}
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Housing</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={profileForm.housing}
                    onChange={(e) => setProfileForm((s) => ({ ...s, housing: e.target.value }))}
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Transport</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={profileForm.transport}
                    onChange={(e) =>
                      setProfileForm((s) => ({ ...s, transport: e.target.value }))
                    }
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Other</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={profileForm.other}
                    onChange={(e) => setProfileForm((s) => ({ ...s, other: e.target.value }))}
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
              </div>
            </div>

            <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2.5">
                Disbursement Account
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className={LABEL_CLASS}>Channel</label>
                  <select
                    value={profileForm.paymentChannel}
                    onChange={(e) =>
                      setProfileForm((s) => ({
                        ...s,
                        paymentChannel: e.target.value as 'BANK' | 'MPESA',
                      }))
                    }
                    className={INPUT_CLASS}
                  >
                    <option value="BANK">Bank EFT / RTGS</option>
                    <option value="MPESA">M-Pesa B2C</option>
                  </select>
                </div>
                {profileForm.paymentChannel === 'BANK' ? (
                  <div className="sm:col-span-3 grid gap-3 sm:grid-cols-4">
                    <div>
                      <label className={LABEL_CLASS}>CBK Bank</label>
                      <select
                        value={banks.some((b) => b.code === profileForm.bankCode) ? profileForm.bankCode : ''}
                        onChange={(e) => {
                          const code = e.target.value;
                          const info = banks.find((b) => b.code === code);
                          setProfileForm((s) => ({
                            ...s,
                            bankCode: code,
                            bankBranchCode: info?.defaultBranchCode ?? s.bankBranchCode,
                          }));
                        }}
                        className={INPUT_CLASS}
                      >
                        {!banks.some((b) => b.code === profileForm.bankCode) && (
                          <option value="">Custom code</option>
                        )}
                        {banks.map((b) => (
                          <option key={b.code} value={b.code}>
                            {b.code} — {b.shortName}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={LABEL_CLASS}>Bank Code</label>
                      <input
                        value={profileForm.bankCode}
                        onChange={(e) => {
                          const nextCode = e.target.value;
                          const prevBank = banks.find((b) => b.code === profileForm.bankCode);
                          const nextBank = banks.find((b) => b.code === nextCode.trim());
                          setProfileForm((s) => {
                            const shouldSyncBranch =
                              nextBank &&
                              (!s.bankBranchCode.trim() ||
                                (prevBank && s.bankBranchCode.trim() === prevBank.defaultBranchCode));
                            return {
                              ...s,
                              bankCode: nextCode,
                              bankBranchCode: shouldSyncBranch
                                ? nextBank.defaultBranchCode
                                : s.bankBranchCode,
                            };
                          });
                        }}
                        placeholder="e.g. 01"
                        className={`${INPUT_CLASS} font-mono`}
                      />
                    </div>
                    <div>
                      <label className={LABEL_CLASS}>Branch Code</label>
                      <input
                        value={profileForm.bankBranchCode}
                        onChange={(e) =>
                          setProfileForm((s) => ({ ...s, bankBranchCode: e.target.value }))
                        }
                        placeholder="100 or 01100"
                        className={`${INPUT_CLASS} font-mono`}
                      />
                      <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                        Bank + Branch:{' '}
                        <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {formatCombinedBankBranch(
                            profileForm.bankCode,
                            profileForm.bankBranchCode,
                            banks
                          )}
                        </span>
                      </p>
                    </div>
                    <div>
                      <label className={LABEL_CLASS}>
                        Account Number ({selectedBankInfo?.accountLengths.join('/') ?? 'digits'})
                      </label>
                      <input
                        placeholder={editingProfile.bankAccountMasked ?? 'Enter to update'}
                        value={profileForm.bankAccountNumber}
                        onChange={(e) =>
                          setProfileForm((s) => ({ ...s, bankAccountNumber: e.target.value }))
                        }
                        className={`${INPUT_CLASS} font-mono`}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="sm:col-span-3">
                    <label className={LABEL_CLASS}>M-Pesa Phone</label>
                    <input
                      placeholder={editingProfile.mpesaPhoneMasked ?? '07XX XXX XXX'}
                      value={profileForm.mpesaPhone}
                      onChange={(e) =>
                        setProfileForm((s) => ({ ...s, mpesaPhone: e.target.value }))
                      }
                      className={`${INPUT_CLASS} font-mono`}
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2.5">
                Statutory Identifiers
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className={LABEL_CLASS}>KRA PIN</label>
                  <input
                    value={profileForm.kraPinOverride}
                    onChange={(e) =>
                      setProfileForm((s) => ({ ...s, kraPinOverride: e.target.value }))
                    }
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>NSSF Number</label>
                  <input
                    placeholder={editingProfile.nssfNumberMasked ?? 'Leave blank to keep'}
                    value={profileForm.nssfNumber}
                    onChange={(e) =>
                      setProfileForm((s) => ({ ...s, nssfNumber: e.target.value }))
                    }
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>SHA Number</label>
                  <input
                    placeholder={editingProfile.shaNumberMasked ?? 'Leave blank to keep'}
                    value={profileForm.shaNumber}
                    onChange={(e) =>
                      setProfileForm((s) => ({ ...s, shaNumber: e.target.value }))
                    }
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
              </div>
            </div>

            <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Pension, Reliefs &amp; Recurring Deductions (KES)
              </h4>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className={LABEL_CLASS}>RBA Voluntary (Emp)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={profileForm.voluntaryPension}
                    onChange={(e) =>
                      setProfileForm((s) => ({ ...s, voluntaryPension: e.target.value }))
                    }
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Employer RBA Match</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={profileForm.employerRbaMatch}
                    onChange={(e) =>
                      setProfileForm((s) => ({ ...s, employerRbaMatch: e.target.value }))
                    }
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Post-Ret. Med. Fund</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={profileForm.postRetirementMedicalFund}
                    onChange={(e) =>
                      setProfileForm((s) => ({
                        ...s,
                        postRetirementMedicalFund: e.target.value,
                      }))
                    }
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Mortgage Interest</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={profileForm.mortgageInterest}
                    onChange={(e) =>
                      setProfileForm((s) => ({ ...s, mortgageInterest: e.target.value }))
                    }
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Insurance Premium</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={profileForm.qualifyingInsurancePremium}
                    onChange={(e) =>
                      setProfileForm((s) => ({
                        ...s,
                        qualifyingInsurancePremium: e.target.value,
                      }))
                    }
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>HELB Deduction</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={profileForm.monthlyHelb}
                    onChange={(e) =>
                      setProfileForm((s) => ({ ...s, monthlyHelb: e.target.value }))
                    }
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Sacco Contribution</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={profileForm.monthlySacco}
                    onChange={(e) =>
                      setProfileForm((s) => ({ ...s, monthlySacco: e.target.value }))
                    }
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className={LABEL_CLASS}>NSSF Tier II Remittance</label>
                  <select
                    value={profileForm.nssfTier2Destination}
                    onChange={(e) =>
                      setProfileForm((s) => ({
                        ...s,
                        nssfTier2Destination: e.target.value as
                          | 'SCHOOL_DEFAULT'
                          | 'NSSF'
                          | 'RBA_SCHEME',
                      }))
                    }
                    className={INPUT_CLASS}
                  >
                    <option value="SCHOOL_DEFAULT">
                      Use School Default (
                      {settings?.nssfTier2ContractedOut
                        ? 'Private RBA Pension Fund'
                        : 'NSSF'}
                      )
                    </option>
                    <option value="NSSF">Remit Tier II to NSSF</option>
                    <option value="RBA_SCHEME">
                      Remit Tier II to Private RBA Pension Fund
                    </option>
                  </select>
                </div>
              </div>
            </div>

            <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Employer Classification &amp; PAYE Treatment
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className={LABEL_CLASS}>Employer Type</label>
                  <select
                    value={profileForm.staffEmployerType}
                    onChange={(e) => {
                      const next = e.target.value as 'BOM' | 'TSC_SECONDED';
                      setProfileForm((s) => ({
                        ...s,
                        staffEmployerType: next,
                        isPrimaryEmployee: next === 'TSC_SECONDED' ? false : s.isPrimaryEmployee,
                      }));
                    }}
                    className={INPUT_CLASS}
                  >
                    <option value="BOM">BOM (School Payroll)</option>
                    <option value="TSC_SECONDED">TSC-Seconded (Top-up / Remedial)</option>
                  </select>
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[#228B22]"
                      checked={profileForm.isPrimaryEmployee}
                      onChange={(e) =>
                        setProfileForm((s) => ({ ...s, isPrimaryEmployee: e.target.checked }))
                      }
                    />
                    Primary Employer (applies personal relief)
                  </label>
                </div>
                {!profileForm.isPrimaryEmployee && (
                  <div>
                    <label className={LABEL_CLASS}>Secondary Flat PAYE Rate (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={45}
                      step="0.5"
                      value={profileForm.secondaryFlatPayeRatePct}
                      onChange={(e) =>
                        setProfileForm((s) => ({
                          ...s,
                          secondaryFlatPayeRatePct: e.target.value,
                        }))
                      }
                      className={`${INPUT_CLASS} font-mono tabular-nums`}
                      placeholder="e.g. 30"
                    />
                  </div>
                )}
              </div>
              {editingProfile.campusAllocations && editingProfile.campusAllocations.length > 0 && (
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300">
                  <span className="font-semibold">Campus GL Split (5100/5110):</span>{' '}
                  {editingProfile.campusAllocations
                    .map((a) => `${a.campusName ?? a.campusId} (${a.percentage}%)`)
                    .join(' · ')}
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-5 pt-1 text-xs text-slate-700 dark:text-slate-300">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[#228B22]"
                  checked={profileForm.hasDisabilityExemption}
                  onChange={(e) =>
                    setProfileForm((s) => ({ ...s, hasDisabilityExemption: e.target.checked }))
                  }
                />
                NCPWD Tax Exemption
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[#228B22]"
                  checked={profileForm.isActive}
                  onChange={(e) => setProfileForm((s) => ({ ...s, isActive: e.target.checked }))}
                />
                Active in Payroll
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                disabled={busy}
                onClick={() => setEditingProfile(null)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-5 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                Save Profile
              </button>
            </div>
          </form>
        )}
      </FormModal>

      {/* Loan Modal */}
      <FormModal
        open={showCreateLoan}
        title="Record Staff Loan / Advance"
        subtitle="Automatically deducted from future payroll runs until paid off."
        maxWidthClass="max-w-md"
        busy={busy}
        onClose={() => setShowCreateLoan(false)}
      >
        <form onSubmit={handleCreateLoan} className="space-y-4">
          <div>
            <label className={LABEL_CLASS}>Employee</label>
            <select
              value={loanForm.staffId}
              onChange={(e) => setLoanForm((s) => ({ ...s, staffId: e.target.value }))}
              className={INPUT_CLASS}
            >
              {profiles.map((p) => (
                <option key={p.staffId} value={p.staffId}>
                  {p.fullName} ({p.staffNumber})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL_CLASS}>Loan Type</label>
            <select
              value={loanForm.loanType}
              onChange={(e) =>
                setLoanForm((s) => ({
                  ...s,
                  loanType: e.target.value as StaffLoan['loanType'],
                }))
              }
              className={INPUT_CLASS}
            >
              {Object.entries(LOAN_TYPE_LABELS).map(([val, lbl]) => (
                <option key={val} value={val}>
                  {lbl}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL_CLASS}>Description</label>
            <input
              required
              minLength={3}
              placeholder="e.g. Mid-month salary advance"
              value={loanForm.description}
              onChange={(e) => setLoanForm((s) => ({ ...s, description: e.target.value }))}
              className={INPUT_CLASS}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL_CLASS}>Principal (KES)</label>
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                placeholder="0.00"
                value={loanForm.principal}
                onChange={(e) => setLoanForm((s) => ({ ...s, principal: e.target.value }))}
                className={`${INPUT_CLASS} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Monthly Installment</label>
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                placeholder="0.00"
                value={loanForm.monthlyInstallment}
                onChange={(e) =>
                  setLoanForm((s) => ({ ...s, monthlyInstallment: e.target.value }))
                }
                className={`${INPUT_CLASS} font-mono tabular-nums`}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setShowCreateLoan(false)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              Create Loan
            </button>
          </div>
        </form>
      </FormModal>

      {/* Run / Entry Action Modal */}
      <FormModal
        open={Boolean(runActionModal)}
        title={
          runActionModal?.kind === 'paid'
            ? 'Mark Payroll Run Paid'
            : runActionModal?.kind === 'bounce'
              ? `Mark Bounced — ${runActionModal.entryName}`
              : runActionModal?.kind === 'reissue'
                ? `Reissue Payment — ${runActionModal.entryName}`
                : runActionModal?.kind === 'return'
                  ? 'Return Payroll Run'
                  : 'Void Payroll Run'
        }
        maxWidthClass="max-w-md"
        busy={busy}
        onClose={() => setRunActionModal(null)}
      >
        {runActionModal && (
          <form onSubmit={handleModalTransition} className="space-y-4">
            <div>
              <label className={LABEL_CLASS}>
                {runActionModal.kind === 'paid' || runActionModal.kind === 'reissue'
                  ? 'Bank Batch / M-Pesa Reference'
                  : 'Audit Reason (required)'}
              </label>
              <input
                required
                minLength={
                  runActionModal.kind === 'return' || runActionModal.kind === 'void' ? 10 : 3
                }
                placeholder={
                  runActionModal.kind === 'paid' || runActionModal.kind === 'reissue'
                    ? 'e.g. KCB-BATCH-2026-01'
                    : 'Enter at least 10 characters explaining this action'
                }
                value={runActionText}
                onChange={(e) => setRunActionText(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
            {runActionModal.kind === 'bounce' && (
              <div>
                <label className={LABEL_CLASS}>Bank / M-Pesa Return Reference (optional)</label>
                <input
                  placeholder="e.g. EFT-RET-8842"
                  value={runActionReturnRef}
                  onChange={(e) => setRunActionReturnRef(e.target.value)}
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>
            )}
            {runActionModal.kind === 'reissue' && (
              <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-[#228B22]"
                  checked={runActionUseUpdatedBank}
                  onChange={(e) => setRunActionUseUpdatedBank(e.target.checked)}
                />
                <span>
                  Use staff member&apos;s latest approved bank / M-Pesa destination from their
                  payroll profile
                </span>
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setRunActionModal(null)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className={`rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                  runActionModal.kind === 'void' || runActionModal.kind === 'bounce'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-[#228B22] hover:bg-[#1B6E1B]'
                }`}
              >
                Confirm
              </button>
            </div>
          </form>
        )}
      </FormModal>
    </AppShell>
  );
}
