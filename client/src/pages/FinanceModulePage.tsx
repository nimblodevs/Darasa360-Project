import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  BarChart3,
  Bell,
  CheckCircle2,
  CreditCard,
  Download,
  FileSpreadsheet,
  FileText,
  HandCoins,
  Layers,
  ListChecks,
  Lock,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Save,
  ScrollText,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  X,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { AppShell } from '../components/AppShell.tsx';
import { GradeFeeStructureBuilder } from '../components/finance/GradeFeeStructureBuilder.tsx';
import { PAGE_HEADER_PRIMARY_BTN, PAGE_HEADER_SECONDARY_BTN, PageHeader } from '../components/PageHeader.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch, apiFetchBlob, downloadBlob } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

export type FinanceSection =
  | 'overview'
  | 'voteheads'
  | 'fee-structures'
  | 'invoices'
  | 'payments'
  | 'suspense'
  | 'adjustments'
  | 'channels'
  | 'reports'
  | 'audit-logs'
  | 'settings';

interface CampusOption {
  id: string;
  name: string;
  code: string;
}

interface TermOption {
  id: string;
  name: string;
  sequenceOrder: number;
  isCurrent?: boolean;
}

interface GradeOption {
  id: string;
  name: string;
  code: string;
}

interface StudentOption {
  id: string;
  admissionNumber: string;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  campusId: string;
  gradeLevel: string;
}

interface FinanceOverview {
  currency: string;
  totalInvoices: number;
  totalBilled: number;
  totalCollected: number;
  totalArrears: number;
  collectionRatePercent: number;
  unallocatedCount: number;
  unallocatedAmount: number;
  pendingApprovalsCount: number;
  mpesaEnabled: boolean;
}

interface VoteheadRow {
  id: string;
  name: string;
  code: string;
  allocationPriority: number;
  isActive: boolean;
}

interface FeeStructureRow {
  id: string;
  campusId: string;
  academicTermId: string;
  gradeLevelId: string;
  boardingType: 'day' | 'boarding';
  name: string;
  status: 'draft' | 'published' | 'archived';
  totalMandatory: number;
  totalNewAdmissions?: number;
  totalOptional: number;
  items: Array<{
    id: string;
    voteheadName: string;
    voteheadCode: string;
    amount: number;
    isOptional: boolean;
    applicability?: 'mandatory_all' | 'optional_opt_in' | 'new_admissions_only';
    notes?: string | null;
  }>;
}

interface FinanceInvoiceRow {
  id: string;
  invoiceNumber: string;
  studentId: string;
  studentName?: string;
  admissionNumber?: string;
  campusName?: string;
  termName?: string;
  totalAmount: number;
  amountPaid: number;
  balanceDue: number;
  status: string;
  dueDate: string;
  issuedAt: string;
  items: Array<{
    id: string;
    description: string;
    amount: number;
    amountPaid: number;
    isCarryForward: boolean;
  }>;
}

interface FinancePaymentRow {
  id: string;
  studentId: string | null;
  studentName?: string | null;
  admissionNumber?: string | null;
  paymentMethod: string;
  providerTxRef: string | null;
  accountRefEntered: string | null;
  receiptNumber: string | null;
  amount: number;
  payerName: string | null;
  payerPhone: string | null;
  status: string;
  paidAt: string;
  reversalReason?: string | null;
}

interface PaymentChannelRow {
  id: string;
  channelType: string;
  displayName: string;
  accountNumber: string;
  bankCode?: string | null;
  branchCode?: string | null;
  hasCredentials: boolean;
  integrationStatus: string;
  isActive: boolean;
}

interface AdjustmentRow {
  id: string;
  studentId: string;
  studentName?: string | null;
  admissionNumber?: string | null;
  type: string;
  amount: number;
  referenceNo: string | null;
  reason: string;
  status: 'pending_approval' | 'approved' | 'rejected';
  requestedBy: string;
  approvedBy: string | null;
  rejectionReason: string | null;
  createdAt: string;
}

interface VoteheadCollectionItem {
  voteheadId: string | null;
  code: string;
  name: string;
  allocationPriority: number;
  billedAmount: number;
  collectedFromPayments: number;
  outstandingAmount: number;
  collectionRatePercent: number;
}

interface ArrearsRow {
  studentId: string;
  studentName: string;
  admissionNumber: string;
  gradeLevel: string;
  outstandingBalance: number;
  oldestDueDate: string;
  daysPastDue: number;
  agingBucket: '0-30d' | '31-60d' | '60d+';
  openInvoicesCount: number;
  hasActiveStandingOrder: boolean;
}

interface EodGroup {
  campusId: string | null;
  method: string;
  status: string;
  count: number;
  totalAmount: number;
}

interface FinanceAuditLogRow {
  id: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  metadataJson: Record<string, unknown>;
  createdAt: string;
}

interface FinanceSettingsRow {
  allowStudentView: boolean;
  minReminderThreshold: number;
  waiverApprovalThreshold: number;
  quietHoursStart: string;
  quietHoursEnd: string;
  currency: string;
}

function money(currency: string, value: number | undefined | null): string {
  const num = Number(value ?? 0);
  return `${currency} ${num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function StatusLabel({ status }: { status: string }) {
  const s = status.toLowerCase();
  const tone =
    s === 'paid' || s === 'published' || s === 'reconciled' || s === 'approved' || s === 'ready_manual'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
      : s === 'partially_paid' || s === 'pending_approval' || s === 'mpesa_deferred' || s === 'unallocated'
        ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
        : s === 'reversed' || s === 'rejected' || s === 'voided' || s === 'failed'
          ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800'
          : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';

  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium capitalize ${tone}`}>
      {status.replace(/_/g, ' ')}
    </span>
  );
}

const SECTION_META: Record<
  FinanceSection,
  { title: string; subtitle: string; breadcrumb: string; icon: LucideIcon }
> = {
  overview: {
    title: 'Finance & Fees Overview',
    subtitle: 'Monitor school-wide fee billing, collections, arrears, suspense queue, and pending approvals.',
    breadcrumb: 'Finance & Fees',
    icon: Banknote,
  },
  voteheads: {
    title: 'Fee Voteheads',
    subtitle: 'Configure fee line-item categories and payment auto-allocation priority order.',
    breadcrumb: 'Voteheads',
    icon: ListChecks,
  },
  'fee-structures': {
    title: 'Fee Structures',
    subtitle: 'Create and publish campus-scoped Day and Boarding term fee structures.',
    breadcrumb: 'Fee Structures',
    icon: Layers,
  },
  invoices: {
    title: 'Term Fee Invoices',
    subtitle: 'Generate term invoices in bulk, inspect carry-forward arrears, and download statements.',
    breadcrumb: 'Invoices',
    icon: FileText,
  },
  payments: {
    title: 'Payments & Receipts',
    subtitle: 'Record cash, cheque, and bank slip deposits, download HMAC-verified PDF receipts, and handle reversals.',
    breadcrumb: 'Payments',
    icon: Receipt,
  },
  suspense: {
    title: 'Unallocated Suspense Queue',
    subtitle: 'Review unmatched incoming payments and allocate them to the right student account.',
    breadcrumb: 'Suspense Queue',
    icon: AlertTriangle,
  },
  adjustments: {
    title: 'Bursaries, Waivers & Credit Notes',
    subtitle: 'Post atomic bulk bursary vouchers and manage Maker-Checker fee adjustment approvals.',
    breadcrumb: 'Bursaries & Waivers',
    icon: HandCoins,
  },
  channels: {
    title: 'Payment Channels',
    subtitle: 'Manage cash desks, bank accounts, and deferred M-Pesa channels with encrypted credentials.',
    breadcrumb: 'Payment Channels',
    icon: CreditCard,
  },
  reports: {
    title: 'Finance Reports & Exports',
    subtitle: 'Analyze votehead collections, aged arrears, end-of-day summaries, reminders, and CSV exports.',
    breadcrumb: 'Reports & Exports',
    icon: BarChart3,
  },
  'audit-logs': {
    title: 'Finance Audit Trail',
    subtitle: 'Inspect immutable append-only records of every billing, payment, and approval action.',
    breadcrumb: 'Audit Logs',
    icon: ScrollText,
  },
  settings: {
    title: 'Finance Settings',
    subtitle: 'Control student fee visibility, reminder thresholds, approval thresholds, quiet hours, and currency.',
    breadcrumb: 'Finance Settings',
    icon: SlidersHorizontal,
  },
};

export function FinanceModulePage({ section }: { section: FinanceSection }) {
  const { activeContext, activeRoleKey, serverContext, user, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();
  const schoolId = activeContext?.schoolId ?? null;
  const canManage = Boolean(user?.isPlatformAdmin) || hasPermission('finance.manage');
  const canManageVoteheads =
    Boolean(user?.isPlatformAdmin) ||
    activeRoleKey === 'school_admin' ||
    activeRoleKey === 'organization_admin' ||
    (serverContext?.roleKeys ?? []).some(
      (k) => k === 'school_admin' || k === 'organization_admin'
    );
  const canApproveAdjustments = canManageVoteheads || hasPermission('finance.approve');
  const isDirectReversalAdmin = canManageVoteheads;

  const [feeStructureView, setFeeStructureView] = useState<'builder' | 'table'>('builder');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [currency, setCurrency] = useState('KES');

  // Shared lookup options
  const [campuses, setCampuses] = useState<CampusOption[]>([]);
  const [terms, setTerms] = useState<TermOption[]>([]);
  const [grades, setGrades] = useState<GradeOption[]>([]);
  const [students, setStudents] = useState<StudentOption[]>([]);

  // Section data
  const [overview, setOverview] = useState<FinanceOverview | null>(null);
  const [voteheads, setVoteheads] = useState<VoteheadRow[]>([]);
  const [feeStructures, setFeeStructures] = useState<FeeStructureRow[]>([]);
  const [invoices, setInvoices] = useState<FinanceInvoiceRow[]>([]);
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [payments, setPayments] = useState<FinancePaymentRow[]>([]);
  const [payCampusFilter, setPayCampusFilter] = useState('');
  const [payChannelFilter, setPayChannelFilter] = useState('');
  const [payMethodFilter, setPayMethodFilter] = useState('');
  const [payStatusFilter, setPayStatusFilter] = useState('');
  const [payFromDate, setPayFromDate] = useState('');
  const [payToDate, setPayToDate] = useState('');
  const [payOffset, setPayOffset] = useState(0);
  const [payTotal, setPayTotal] = useState(0);
  const [suspensePayments, setSuspensePayments] = useState<FinancePaymentRow[]>([]);
  const [adjustments, setAdjustments] = useState<AdjustmentRow[]>([]);
  const [channels, setChannels] = useState<PaymentChannelRow[]>([]);
  const [voteheadCollections, setVoteheadCollections] = useState<VoteheadCollectionItem[]>([]);
  const [arrearsRows, setArrearsRows] = useState<ArrearsRow[]>([]);
  const [arrearsBucketFilter, setArrearsBucketFilter] = useState<string>('');
  const [repCampusFilter, setRepCampusFilter] = useState('');
  const [arrearsGradeFilter, setArrearsGradeFilter] = useState('');
  const [arrearsMinBalance, setArrearsMinBalance] = useState('');
  const [eodDate, setEodDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [eodGroups, setEodGroups] = useState<EodGroup[]>([]);
  const [reportTab, setReportTab] = useState<'voteheads' | 'arrears' | 'eod'>('voteheads');
  const [auditLogs, setAuditLogs] = useState<FinanceAuditLogRow[]>([]);
  const [auditActionFilter, setAuditActionFilter] = useState('');
  const [auditCampusFilter, setAuditCampusFilter] = useState('');
  const [auditOffset, setAuditOffset] = useState(0);
  const [auditTotal, setAuditTotal] = useState(0);
  const [settings, setSettings] = useState<FinanceSettingsRow>({
    allowStudentView: true,
    minReminderThreshold: 500,
    waiverApprovalThreshold: 2000,
    quietHoursStart: '20:00',
    quietHoursEnd: '06:30',
    currency: 'KES',
  });

  // Modals / forms
  const [modal, setModal] = useState<
    | null
    | 'votehead'
    | 'fee-structure'
    | 'bulk-invoice'
    | 'manual-payment'
    | 'allocate-suspense'
    | 'reverse-payment'
    | 'adjustment'
    | 'bulk-bursary'
    | 'channel'
    | 'reject-adjustment'
    | 'send-reminders'
  >(null);
  const [targetPayment, setTargetPayment] = useState<FinancePaymentRow | null>(null);
  const [targetAdjustment, setTargetAdjustment] = useState<AdjustmentRow | null>(null);

  // Form states
  const [vhName, setVhName] = useState('');
  const [vhCode, setVhCode] = useState('');
  const [vhPriority, setVhPriority] = useState(10);

  const [fsCampusId, setFsCampusId] = useState('');
  const [fsTermId, setFsTermId] = useState('');
  const [fsGradeId, setFsGradeId] = useState('');
  const [fsBoarding, setFsBoarding] = useState<'day' | 'boarding'>('day');
  const [fsName, setFsName] = useState('');
  const [fsItems, setFsItems] = useState<Array<{ voteheadId: string; amount: string; isOptional: boolean }>>([]);

  const [biCampusId, setBiCampusId] = useState('');
  const [biTermId, setBiTermId] = useState('');
  const [biGradeId, setBiGradeId] = useState('');
  const [biDueDate, setBiDueDate] = useState(() => new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10));
  const [biCarryForward, setBiCarryForward] = useState(true);

  const [mpStudentId, setMpStudentId] = useState('');
  const [mpChannelId, setMpChannelId] = useState('');
  const [mpMethod, setMpMethod] = useState<'cash' | 'bank_slip' | 'cheque'>('bank_slip');
  const [mpAmount, setMpAmount] = useState('');
  const [mpRef, setMpRef] = useState('');
  const [mpPayerName, setMpPayerName] = useState('');
  const [mpPayerPhone, setMpPayerPhone] = useState('');

  const [allocStudentId, setAllocStudentId] = useState('');
  const [reverseReason, setReverseReason] = useState('');
  const [rejectReason, setRejectReason] = useState('');

  const [adjCampusId, setAdjCampusId] = useState('');
  const [adjTermId, setAdjTermId] = useState('');
  const [adjStudentId, setAdjStudentId] = useState('');
  const [adjType, setAdjType] = useState<'waiver' | 'bursary' | 'scholarship' | 'sibling_discount' | 'credit_note'>('waiver');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjRef, setAdjRef] = useState('');
  const [adjReason, setAdjReason] = useState('');

  const [bbCampusId, setBbCampusId] = useState('');
  const [bbTermId, setBbTermId] = useState('');
  const [bbRef, setBbRef] = useState('');
  const [bbSource, setBbSource] = useState('');
  const [bbTotal, setBbTotal] = useState('');
  const [bbRows, setBbRows] = useState<Array<{ admissionNumber: string; amount: string }>>([
    { admissionNumber: '', amount: '' },
  ]);

  const [chType, setChType] = useState<'cash' | 'bank_account' | 'mpesa_paybill' | 'mpesa_till' | 'mpesa_ratiba'>('bank_account');
  const [chName, setChName] = useState('');
  const [chAccount, setChAccount] = useState('');
  const [chBankCode, setChBankCode] = useState('');
  const [chBranchCode, setChBranchCode] = useState('');
  const [kenyaBanks, setKenyaBanks] = useState<Array<{ code: string; shortName: string; name: string; defaultBranchCode: string }>>([]);
  const [chConsumerKey, setChConsumerKey] = useState('');
  const [chConsumerSecret, setChConsumerSecret] = useState('');
  const [chPasskey, setChPasskey] = useState('');
  const [chEnvironment, setChEnvironment] = useState<'sandbox' | 'production'>('sandbox');

  const [remCampusId, setRemCampusId] = useState('');
  const [remGradeId, setRemGradeId] = useState('');
  const [remMinBalance, setRemMinBalance] = useState('');

  const loadLookups = useCallback(async () => {
    if (!schoolId) return;
    try {
      const [campRes, acadRes, stuRes, bankList] = await Promise.all([
        apiFetch<{ campuses: CampusOption[] }>(`/schools/${schoolId}/campuses`),
        apiFetch<{ terms?: TermOption[]; gradeLevels?: GradeOption[]; grades?: GradeOption[] }>(
          `/schools/${schoolId}/academics`
        ),
        apiFetch<{ students?: StudentOption[]; items?: StudentOption[] }>(
          `/schools/${schoolId}/students?limit=200`
        ),
        apiFetch<Array<{ code: string; shortName: string; name: string; defaultBranchCode: string }>>(
          '/v1/payroll/banks'
        ).catch(() => []),
      ]);
      const cList = campRes.campuses ?? [];
      const tList = acadRes.terms ?? [];
      const gList = acadRes.gradeLevels ?? acadRes.grades ?? [];
      const sList = stuRes.students ?? stuRes.items ?? [];
      setCampuses(cList);
      setTerms(tList);
      setGrades(gList);
      setStudents(sList);
      setKenyaBanks(bankList);
      if (cList[0]) {
        setFsCampusId((v) => v || cList[0].id);
        setBiCampusId((v) => v || cList[0].id);
        setAdjCampusId((v) => v || cList[0].id);
        setBbCampusId((v) => v || cList[0].id);
      }
      if (tList[0]) {
        const defaultTerm = tList.find((t) => t.isCurrent) ?? tList[0];
        setFsTermId((v) => v || defaultTerm.id);
        setBiTermId((v) => v || defaultTerm.id);
        setAdjTermId((v) => v || defaultTerm.id);
        setBbTermId((v) => v || defaultTerm.id);
      }
      if (gList[0]) setFsGradeId((v) => v || gList[0].id);
      if (sList[0]) {
        setMpStudentId((v) => v || sList[0].id);
        setAdjStudentId((v) => v || sList[0].id);
        setAllocStudentId((v) => v || sList[0].id);
      }
    } catch {
      // Non-fatal lookup fallback; section errors notify user directly
    }
  }, [schoolId]);

  const loadSectionData = useCallback(async () => {
    if (!schoolId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      switch (section) {
        case 'overview': {
          const res = await apiFetch<FinanceOverview>('/v1/finance/reports/overview');
          setOverview(res);
          setCurrency(res.currency || 'KES');
          break;
        }
        case 'voteheads': {
          const res = await apiFetch<{ voteheads: VoteheadRow[] }>('/v1/finance/voteheads?includeInactive=true');
          setVoteheads(res.voteheads ?? []);
          break;
        }
        case 'fee-structures': {
          const [fsRes, vhRes] = await Promise.all([
            apiFetch<{ feeStructures: FeeStructureRow[] }>('/v1/finance/fee-structures'),
            apiFetch<{ voteheads: VoteheadRow[] }>('/v1/finance/voteheads'),
          ]);
          setFeeStructures(fsRes.feeStructures ?? []);
          setVoteheads(vhRes.voteheads ?? []);
          break;
        }
        case 'invoices': {
          const q = invoiceSearch.trim() ? `&search=${encodeURIComponent(invoiceSearch.trim())}` : '';
          const res = await apiFetch<{ items: FinanceInvoiceRow[] }>(`/v1/finance/invoices?limit=100${q}`);
          setInvoices(res.items ?? []);
          break;
        }
        case 'payments': {
          const params = new URLSearchParams({ limit: '25', offset: String(payOffset) });
          if (payCampusFilter) params.set('campusId', payCampusFilter);
          if (payChannelFilter) params.set('channelId', payChannelFilter);
          if (payMethodFilter) params.set('method', payMethodFilter);
          if (payStatusFilter) params.set('status', payStatusFilter);
          if (payFromDate) params.set('fromDate', payFromDate);
          if (payToDate) params.set('toDate', payToDate);
          const [res, chRes] = await Promise.all([
            apiFetch<{ items: FinancePaymentRow[]; total?: number }>(`/v1/finance/payments?${params.toString()}`),
            apiFetch<{ channels: PaymentChannelRow[] }>('/v1/finance/channels'),
          ]);
          setPayments(res.items ?? []);
          setPayTotal(res.total ?? res.items?.length ?? 0);
          setChannels(chRes.channels ?? []);
          break;
        }
        case 'suspense': {
          const res = await apiFetch<{ payments: FinancePaymentRow[] }>('/v1/finance/payments/unallocated');
          setSuspensePayments(res.payments ?? []);
          break;
        }
        case 'adjustments': {
          const res = await apiFetch<{ items: AdjustmentRow[] }>('/v1/finance/adjustments?limit=100');
          setAdjustments(res.items ?? []);
          break;
        }
        case 'channels': {
          const res = await apiFetch<{ channels: PaymentChannelRow[] }>('/v1/finance/channels');
          setChannels(res.channels ?? []);
          break;
        }
        case 'reports': {
          const vhParams = new URLSearchParams();
          if (repCampusFilter) vhParams.set('campusId', repCampusFilter);

          const arrParams = new URLSearchParams({ limit: '100' });
          if (repCampusFilter) arrParams.set('campusId', repCampusFilter);
          if (arrearsBucketFilter) arrParams.set('agingBucket', arrearsBucketFilter);
          if (arrearsGradeFilter) arrParams.set('gradeLevelId', arrearsGradeFilter);
          if (arrearsMinBalance.trim() && Number(arrearsMinBalance) >= 0) {
            arrParams.set('minBalance', arrearsMinBalance.trim());
          }

          const eodParams = new URLSearchParams();
          if (repCampusFilter) eodParams.set('campusId', repCampusFilter);
          if (eodDate) eodParams.set('date', eodDate);

          const [vhRes, arrRes, eodRes] = await Promise.all([
            apiFetch<{ currency: string; items: VoteheadCollectionItem[] }>(
              `/v1/finance/reports/votehead-collections${vhParams.toString() ? `?${vhParams.toString()}` : ''}`
            ),
            apiFetch<{ currency: string; items: ArrearsRow[] }>(
              `/v1/finance/reports/arrears?${arrParams.toString()}`
            ),
            apiFetch<{ currency: string; groups: EodGroup[] }>(
              `/v1/finance/reports/eod${eodParams.toString() ? `?${eodParams.toString()}` : ''}`
            ),
          ]);
          setCurrency(vhRes.currency || 'KES');
          setVoteheadCollections(vhRes.items ?? []);
          setArrearsRows(arrRes.items ?? []);
          setEodGroups(eodRes.groups ?? []);
          break;
        }
        case 'audit-logs': {
          const params = new URLSearchParams({ limit: '25', offset: String(auditOffset) });
          if (auditActionFilter.trim()) params.set('action', auditActionFilter.trim());
          if (auditCampusFilter) params.set('campusId', auditCampusFilter);
          const res = await apiFetch<{ items: FinanceAuditLogRow[]; total?: number }>(
            `/v1/finance/audit-logs?${params.toString()}`
          );
          setAuditLogs(res.items ?? []);
          setAuditTotal(res.total ?? res.items?.length ?? 0);
          break;
        }
        case 'settings': {
          const res = await apiFetch<{ settings: FinanceSettingsRow }>('/v1/finance/settings');
          if (res.settings) {
            setSettings(res.settings);
            setCurrency(res.settings.currency || 'KES');
          }
          break;
        }
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load Finance data.');
    } finally {
      setLoading(false);
    }
  }, [
    schoolId,
    section,
    invoiceSearch,
    payCampusFilter,
    payChannelFilter,
    payMethodFilter,
    payStatusFilter,
    payFromDate,
    payToDate,
    payOffset,
    repCampusFilter,
    arrearsBucketFilter,
    arrearsGradeFilter,
    arrearsMinBalance,
    eodDate,
    auditActionFilter,
    auditCampusFilter,
    auditOffset,
    notify,
  ]);

  useEffect(() => {
    void loadLookups();
  }, [loadLookups]);

  useEffect(() => {
    void loadSectionData();
  }, [loadSectionData]);

  const campusNameMap = useMemo(() => new Map(campuses.map((c) => [c.id, c.name])), [campuses]);
  const termNameMap = useMemo(() => new Map(terms.map((t) => [t.id, t.name])), [terms]);
  const gradeNameMap = useMemo(() => new Map(grades.map((g) => [g.id, g.name])), [grades]);

  const handleDownloadPdf = async (url: string, fallbackName: string) => {
    try {
      const { blob, filename } = await apiFetchBlob(url);
      downloadBlob(blob, filename ?? fallbackName);
      notify('success', 'PDF downloaded.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to download PDF.');
    }
  };

  const handleExportCsv = async (url: string, fallbackName: string) => {
    try {
      const { blob, filename } = await apiFetchBlob(url);
      downloadBlob(blob, filename ?? fallbackName);
      notify('success', 'CSV export downloaded.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to export CSV.');
    }
  };

  const handleCreateVotehead = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/v1/finance/voteheads', {
        method: 'POST',
        body: JSON.stringify({
          name: vhName,
          code: vhCode,
          allocationPriority: Number(vhPriority),
          isActive: true,
        }),
      });
      notify('success', 'Votehead created.');
      setModal(null);
      setVhName('');
      setVhCode('');
      setVhPriority(10);
      void loadSectionData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to create votehead.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateFeeStructure = async (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = fsItems
      .filter((it) => it.voteheadId && Number(it.amount) > 0)
      .map((it) => ({ voteheadId: it.voteheadId, amount: Number(it.amount), isOptional: it.isOptional }));
    if (validItems.length === 0) {
      notify('error', 'Add at least one fee item with a positive amount.');
      return;
    }
    setBusy(true);
    try {
      await apiFetch('/v1/finance/fee-structures', {
        method: 'POST',
        body: JSON.stringify({
          campusId: fsCampusId,
          academicTermId: fsTermId,
          gradeLevelId: fsGradeId,
          boardingType: fsBoarding,
          name: fsName.trim() || undefined,
          items: validItems,
        }),
      });
      notify('success', 'Fee structure saved as draft.');
      setModal(null);
      setFsName('');
      setFsItems([]);
      void loadSectionData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to create fee structure.');
    } finally {
      setBusy(false);
    }
  };

  const handlePublishStructure = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/v1/finance/fee-structures/${id}/publish`, { method: 'POST' });
      notify('success', 'Fee structure published.');
      void loadSectionData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to publish fee structure.');
    } finally {
      setBusy(false);
    }
  };

  const handleBulkGenerateInvoices = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{
        invoicedCount: number;
        skippedExistingCount: number;
        missingStructureCount: number;
      }>('/v1/finance/invoices/bulk-generate', {
        method: 'POST',
        body: JSON.stringify({
          campusId: biCampusId,
          academicTermId: biTermId,
          gradeLevelId: biGradeId || undefined,
          dueDate: biDueDate,
          includeCarryForward: biCarryForward,
        }),
      });
      notify(
        'success',
        `Invoiced ${res.invoicedCount} student(s); skipped ${res.skippedExistingCount} existing.`
      );
      setModal(null);
      void loadSectionData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Bulk invoicing failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleManualPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{ payment: FinancePaymentRow }>('/v1/finance/payments/manual', {
        method: 'POST',
        body: JSON.stringify({
          studentId: mpStudentId,
          channelId: mpChannelId || undefined,
          paymentMethod: mpMethod,
          amount: Number(mpAmount),
          providerTxRef: mpRef.trim() || undefined,
          payerName: mpPayerName.trim() || undefined,
          payerPhone: mpPayerPhone.trim() || undefined,
        }),
      });
      notify('success', `Payment recorded (${res.payment.receiptNumber ?? 'Receipt issued'}).`);
      setModal(null);
      setMpChannelId('');
      setMpAmount('');
      setMpRef('');
      setMpPayerName('');
      setMpPayerPhone('');
      void loadSectionData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to record payment.');
    } finally {
      setBusy(false);
    }
  };

  const handleAllocateSuspense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetPayment) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/finance/payments/${targetPayment.id}/allocate`, {
        method: 'POST',
        body: JSON.stringify({ studentId: allocStudentId }),
      });
      notify('success', 'Suspense payment allocated to student account.');
      setModal(null);
      setTargetPayment(null);
      void loadSectionData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to allocate payment.');
    } finally {
      setBusy(false);
    }
  };

  const handleReversePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetPayment) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ status?: 'reversed' | 'pending_approval' }>(
        `/v1/finance/payments/${targetPayment.id}/reverse`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: reverseReason }),
        }
      );
      if (res?.status === 'pending_approval') {
        notify('success', 'Reversal request submitted for school admin Maker-Checker approval.');
      } else {
        notify('success', 'Payment reversed and allocations unwound.');
      }
      setModal(null);
      setTargetPayment(null);
      setReverseReason('');
      void loadSectionData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to reverse payment.');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/v1/finance/adjustments', {
        method: 'POST',
        body: JSON.stringify({
          campusId: adjCampusId,
          academicTermId: adjTermId,
          studentId: adjStudentId,
          type: adjType,
          amount: Number(adjAmount),
          referenceNo: adjRef.trim() || undefined,
          reason: adjReason,
        }),
      });
      notify('success', 'Adjustment submitted for Maker-Checker approval.');
      setModal(null);
      setAdjAmount('');
      setAdjRef('');
      setAdjReason('');
      void loadSectionData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to submit adjustment.');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveAdjustment = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/v1/finance/adjustments/${id}/approve`, { method: 'POST' });
      notify('success', 'Adjustment approved and applied.');
      void loadSectionData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to approve adjustment.');
    } finally {
      setBusy(false);
    }
  };

  const handleRejectAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetAdjustment) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/finance/adjustments/${targetAdjustment.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ rejectionReason: rejectReason }),
      });
      notify('success', 'Adjustment rejected.');
      setModal(null);
      setTargetAdjustment(null);
      setRejectReason('');
      void loadSectionData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to reject adjustment.');
    } finally {
      setBusy(false);
    }
  };

  const handleBulkBursary = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const allocations = bbRows
        .filter((r) => r.admissionNumber.trim() && Number(r.amount) > 0)
        .map((r) => ({ admissionNumber: r.admissionNumber.trim(), amount: Number(r.amount) }));
      await apiFetch('/v1/finance/bursaries/bulk', {
        method: 'POST',
        body: JSON.stringify({
          campusId: bbCampusId,
          academicTermId: bbTermId,
          referenceNo: bbRef,
          sourceName: bbSource,
          totalAmount: Number(bbTotal),
          allocations,
        }),
      });
      notify('success', 'Bulk bursary posted atomically.');
      setModal(null);
      setBbRef('');
      setBbSource('');
      setBbTotal('');
      setBbRows([{ admissionNumber: '', amount: '' }]);
      void loadSectionData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Bulk bursary failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const isMpesa = chType.startsWith('mpesa_');
      const hasAnyCred =
        chConsumerKey.trim().length > 0 ||
        chConsumerSecret.trim().length > 0 ||
        chPasskey.trim().length > 0;
      const credentials =
        isMpesa && hasAnyCred
          ? {
              consumerKey: chConsumerKey.trim() || undefined,
              consumerSecret: chConsumerSecret.trim() || undefined,
              passkey: chPasskey.trim() || undefined,
              environment: chEnvironment,
            }
          : undefined;

      await apiFetch('/v1/finance/channels', {
        method: 'POST',
        body: JSON.stringify({
          channelType: chType,
          displayName: chName,
          accountNumber: chAccount,
          bankCode: chType === 'bank_account' ? chBankCode.trim() || null : undefined,
          branchCode: chType === 'bank_account' ? chBranchCode.trim() || null : undefined,
          isActive: true,
          credentials,
        }),
      });
      notify('success', 'Payment channel added.');
      setModal(null);
      setChName('');
      setChAccount('');
      setChBankCode('');
      setChBranchCode('');
      setChConsumerKey('');
      setChConsumerSecret('');
      setChPasskey('');
      setChEnvironment('sandbox');
      void loadSectionData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create channel.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendReminders = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    try {
      const payload: { campusId?: string; gradeLevelId?: string; minBalance?: number } = {};
      if (remCampusId) payload.campusId = remCampusId;
      if (remGradeId) payload.gradeLevelId = remGradeId;
      if (remMinBalance.trim() && Number(remMinBalance) >= 0) {
        payload.minBalance = Number(remMinBalance);
      }
      const res = await apiFetch<{
        queuedCount: number;
        skippedRatibaCount: number;
        skippedBelowThresholdCount?: number;
        deferredForQuietHours: boolean;
      }>('/v1/finance/reminders/send', { method: 'POST', body: JSON.stringify(payload) });
      const thresholdPart =
        typeof res.skippedBelowThresholdCount === 'number'
          ? `, ${res.skippedBelowThresholdCount} below threshold`
          : '';
      notify(
        'success',
        `Queued ${res.queuedCount} consolidated reminder(s) (skipped ${res.skippedRatibaCount} active Ratiba${thresholdPart})${res.deferredForQuietHours ? ' · deferred for quiet hours' : ''}.`
      );
      setModal(null);
      setRemCampusId('');
      setRemGradeId('');
      setRemMinBalance('');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to queue reminders.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/v1/finance/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          allowStudentView: settings.allowStudentView,
          minReminderThreshold: Number(settings.minReminderThreshold),
          waiverApprovalThreshold: Number(settings.waiverApprovalThreshold),
          quietHoursStart: settings.quietHoursStart,
          quietHoursEnd: settings.quietHoursEnd,
          currency: settings.currency,
        }),
      });
      notify('success', 'Finance settings saved.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setBusy(false);
    }
  };

  const meta = SECTION_META[section];

  if (!schoolId) {
    return (
      <AppShell title={meta.title} breadcrumb="Finance & Fees">
        <div className="p-10 text-center">
          <ShieldAlert className="w-10 h-10 text-amber-500 mx-auto" />
          <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
            Select a School Context
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Please choose a specific school from the top navigation switcher to view Finance &amp; Fees records.
          </p>
        </div>
      </AppShell>
    );
  }

  const headerActions = (
    <>
      <button
        type="button"
        onClick={() => void loadSectionData()}
        title="Refresh data"
        aria-label="Refresh data"
        className={PAGE_HEADER_SECONDARY_BTN}
      >
        <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
      </button>
      {section === 'voteheads' && canManage && (
        <button
          type="button"
          onClick={() => setModal('votehead')}
          title="Add votehead"
          aria-label="Add votehead"
          className={PAGE_HEADER_PRIMARY_BTN}
        >
          <Plus className="w-4 h-4" />
        </button>
      )}
      {section === 'fee-structures' && canManage && feeStructureView === 'table' && (
        <button
          type="button"
          onClick={() => {
            if (fsItems.length === 0 && voteheads[0]) {
              setFsItems([{ voteheadId: voteheads[0].id, amount: '', isOptional: false }]);
            }
            setModal('fee-structure');
          }}
          title="Create fee structure"
          aria-label="Create fee structure"
          className={PAGE_HEADER_PRIMARY_BTN}
        >
          <Plus className="w-4 h-4" />
        </button>
      )}
      {section === 'invoices' && canManage && (
        <button
          type="button"
          onClick={() => setModal('bulk-invoice')}
          title="Bulk generate term invoices"
          aria-label="Bulk generate term invoices"
          className={PAGE_HEADER_PRIMARY_BTN}
        >
          <Plus className="w-4 h-4" />
        </button>
      )}
      {section === 'payments' && canManage && (
        <button
          type="button"
          onClick={() => setModal('manual-payment')}
          title="Record manual payment"
          aria-label="Record manual payment"
          className={PAGE_HEADER_PRIMARY_BTN}
        >
          <Plus className="w-4 h-4" />
        </button>
      )}
      {section === 'adjustments' && canManage && (
        <>
          <button
            type="button"
            onClick={() => setModal('bulk-bursary')}
            title="Post bulk bursary"
            aria-label="Post bulk bursary"
            className={PAGE_HEADER_SECONDARY_BTN}
          >
            <FileSpreadsheet className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setModal('adjustment')}
            title="Request waiver or discount"
            aria-label="Request waiver or discount"
            className={PAGE_HEADER_PRIMARY_BTN}
          >
            <Plus className="w-4 h-4" />
          </button>
        </>
      )}
      {section === 'channels' && canManage && (
        <button
          type="button"
          onClick={() => setModal('channel')}
          title="Add payment channel"
          aria-label="Add payment channel"
          className={PAGE_HEADER_PRIMARY_BTN}
        >
          <Plus className="w-4 h-4" />
        </button>
      )}
      {section === 'reports' && (
        <>
          <button
            type="button"
            onClick={() => {
              const p = new URLSearchParams();
              if (repCampusFilter) p.set('campusId', repCampusFilter);
              void handleExportCsv(
                `/v1/finance/exports/ledger.csv${p.toString() ? `?${p.toString()}` : ''}`,
                'finance-ledger.csv'
              );
            }}
            title="Export ledger CSV"
            aria-label="Export ledger CSV"
            className={PAGE_HEADER_SECONDARY_BTN}
          >
            <Download className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              const p = new URLSearchParams();
              if (repCampusFilter) p.set('campusId', repCampusFilter);
              if (arrearsMinBalance.trim() && Number(arrearsMinBalance) >= 0) {
                p.set('minBalance', arrearsMinBalance.trim());
              }
              void handleExportCsv(
                `/v1/finance/exports/arrears.csv${p.toString() ? `?${p.toString()}` : ''}`,
                'finance-arrears.csv'
              );
            }}
            title="Export arrears CSV"
            aria-label="Export arrears CSV"
            className={PAGE_HEADER_SECONDARY_BTN}
          >
            <FileSpreadsheet className="w-4 h-4" />
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => {
                setRemCampusId(repCampusFilter);
                setRemGradeId(arrearsGradeFilter);
                setRemMinBalance(arrearsMinBalance);
                setModal('send-reminders');
              }}
              disabled={busy}
              title="Send consolidated fee reminders"
              aria-label="Send consolidated fee reminders"
              className={PAGE_HEADER_PRIMARY_BTN}
            >
              <Bell className="w-4 h-4" />
            </button>
          )}
        </>
      )}
    </>
  );

  const inputClass =
    'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]';
  const labelClass = 'block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1';
  const thClass = 'px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400';
  const tdClass = 'px-4 py-3 text-sm text-slate-700 dark:text-slate-200 align-middle';

  return (
    <AppShell title={meta.title} breadcrumb="Finance & Fees">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        <PageHeader
          title={meta.title}
          subtitle={meta.subtitle}
          icon={meta.icon}
          breadcrumbs={
            section === 'overview'
              ? [{ label: 'Finance & Fees' }]
              : [
                  { label: 'Finance & Fees', onClick: () => navigate('/app/finance') },
                  { label: meta.breadcrumb },
                ]
          }
          actions={headerActions}
        />

        {/* Deferred M-Pesa Info Banner */}
        {(section === 'overview' || section === 'channels') && (
          <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 px-4 py-3 flex items-start gap-3">
            <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
            <div className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
              <span className="font-semibold">M-Pesa live integration is deferred.</span>{' '}
              Cash, bank deposit slips, and cheque recording are active. M-Pesa channels, STK Push, and Ratiba standing orders are pre-wired and ready to enable once Safaricom Daraja credentials and webhook secrets are configured.
            </div>
          </div>
        )}

        {/* Section Body */}
        {loading ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
            Loading finance records…
          </div>
        ) : section === 'overview' && overview ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Billed</p>
                <p className="mt-1.5 font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                  {money(overview.currency, overview.totalBilled)}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">{overview.totalInvoices} issued invoice(s)</p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Collected</p>
                <p className="mt-1.5 font-display text-xl font-bold text-emerald-600 dark:text-emerald-400">
                  {money(overview.currency, overview.totalCollected)}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">{overview.collectionRatePercent}% collection rate</p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Arrears</p>
                <p className="mt-1.5 font-display text-xl font-bold text-amber-600 dark:text-amber-400">
                  {money(overview.currency, overview.totalArrears)}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">Outstanding fee balances</p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Action Queue</p>
                <p className="mt-1.5 font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                  {overview.unallocatedCount + overview.pendingApprovalsCount} pending
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  {overview.unallocatedCount} suspense · {overview.pendingApprovalsCount} approvals
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[
                { label: 'Voteheads', desc: 'Configure line items & priority', path: '/app/finance/voteheads', icon: ListChecks },
                { label: 'Fee Structures', desc: 'Day & Boarding term schedules', path: '/app/finance/fee-structures', icon: Layers },
                { label: 'Term Invoices', desc: 'Bulk generate & download statements', path: '/app/finance/invoices', icon: FileText },
                { label: 'Payments & Receipts', desc: 'Record deposits, PDF receipts & reversals', path: '/app/finance/payments', icon: Receipt },
                { label: 'Suspense Queue', desc: `${overview.unallocatedCount} unmatched (${money(overview.currency, overview.unallocatedAmount)})`, path: '/app/finance/suspense', icon: AlertTriangle },
                { label: 'Bursaries & Waivers', desc: `${overview.pendingApprovalsCount} awaiting Maker-Checker`, path: '/app/finance/adjustments', icon: HandCoins },
                { label: 'Payment Channels', desc: 'Cash, Bank & deferred M-Pesa', path: '/app/finance/channels', icon: CreditCard },
                { label: 'Reports & Exports', desc: 'Voteheads, aged arrears, EOD & CSVs', path: '/app/finance/reports', icon: BarChart3 },
                { label: 'Audit Logs', desc: 'Immutable financial event trail', path: '/app/finance/audit-logs', icon: ScrollText },
              ].map((tile) => {
                const Icon = tile.icon;
                return (
                  <button
                    key={tile.path}
                    type="button"
                    onClick={() => navigate(tile.path)}
                    className="group rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-left hover:border-[#228B22]/50 transition-colors flex items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-[#228B22]/10 text-[#1B6E1B] dark:text-[#4ade80] flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{tile.label}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{tile.desc}</p>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-[#228B22] shrink-0" />
                  </button>
                );
              })}
            </div>
          </div>
        ) : section === 'voteheads' ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full min-w-[600px] divide-y divide-slate-200 dark:divide-slate-800">
              <thead className="bg-slate-50 dark:bg-slate-800/50">
                <tr>
                  <th className={thClass}>Priority</th>
                  <th className={thClass}>Code</th>
                  <th className={thClass}>Votehead Name</th>
                  <th className={thClass}>Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {voteheads.length === 0 ? (
                  <tr><td colSpan={4} className="px-4 py-8 text-center text-sm text-slate-500">No voteheads configured yet.</td></tr>
                ) : voteheads.map((v) => (
                  <tr key={v.id}>
                    <td className={`${tdClass} font-mono font-semibold`}>{v.allocationPriority}</td>
                    <td className={`${tdClass} font-mono`}>{v.code}</td>
                    <td className={`${tdClass} font-medium text-slate-900 dark:text-slate-100`}>{v.name}</td>
                    <td className={tdClass}><StatusLabel status={v.isActive ? 'active' : 'inactive'} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : section === 'fee-structures' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
                <button
                  type="button"
                  onClick={() => setFeeStructureView('builder')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    feeStructureView === 'builder'
                      ? 'bg-[#228B22] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Grade Builder
                </button>
                <button
                  type="button"
                  onClick={() => setFeeStructureView('table')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    feeStructureView === 'table'
                      ? 'bg-[#228B22] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  All Structures ({feeStructures.length})
                </button>
              </div>
            </div>

            {feeStructureView === 'builder' ? (
              <GradeFeeStructureBuilder
                campuses={campuses}
                terms={terms}
                canManage={canManage}
                canManageVoteheads={canManageVoteheads}
                currencyFallback={currency}
                onStructureChanged={() => void loadSectionData()}
              />
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                <table className="w-full min-w-[860px] divide-y divide-slate-200 dark:divide-slate-800">
                  <thead className="bg-slate-50 dark:bg-slate-800/50">
                    <tr>
                      <th className={thClass}>Structure</th>
                      <th className={thClass}>Campus / Term</th>
                      <th className={thClass}>Track</th>
                      <th className={thClass}>Mandatory</th>
                      <th className={thClass}>New Admits</th>
                      <th className={thClass}>Optional</th>
                      <th className={thClass}>Status</th>
                      <th className={thClass}>Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {feeStructures.length === 0 ? (
                      <tr><td colSpan={8} className="px-4 py-8 text-center text-sm text-slate-500">No fee structures found.</td></tr>
                    ) : feeStructures.map((fs) => (
                      <tr key={fs.id}>
                        <td className={`${tdClass} font-medium text-slate-900 dark:text-slate-100`}>
                          <div>{fs.name}</div>
                          <div className="text-[11px] text-slate-500">{gradeNameMap.get(fs.gradeLevelId) ?? 'Grade'}</div>
                        </td>
                        <td className={tdClass}>
                          <div>{campusNameMap.get(fs.campusId) ?? 'Campus'}</div>
                          <div className="text-[11px] text-slate-500">{termNameMap.get(fs.academicTermId) ?? 'Term'}</div>
                        </td>
                        <td className={`${tdClass} capitalize`}>{fs.boardingType}</td>
                        <td className={`${tdClass} font-mono`}>{money(currency, fs.totalMandatory)}</td>
                        <td className={`${tdClass} font-mono text-sky-700 dark:text-sky-400`}>{money(currency, fs.totalNewAdmissions ?? 0)}</td>
                        <td className={`${tdClass} font-mono`}>{money(currency, fs.totalOptional)}</td>
                        <td className={tdClass}><StatusLabel status={fs.status} /></td>
                        <td className={tdClass}>
                          {fs.status === 'draft' && canManage ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handlePublishStructure(fs.id)}
                              className="px-2.5 py-1 rounded-md bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-medium"
                            >
                              Publish
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">Locked</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : section === 'invoices' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={invoiceSearch}
                  onChange={(e) => setInvoiceSearch(e.target.value)}
                  placeholder="Search invoice #, student, or admission #…"
                  className={`${inputClass} pl-9`}
                />
              </div>
              <button
                type="button"
                onClick={() => navigate('/app/finance/credit-notes')}
                className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
              >
                Open Legacy Credit Notes &amp; Wallets
              </button>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <table className="w-full min-w-[820px] divide-y divide-slate-200 dark:divide-slate-800">
                <thead className="bg-slate-50 dark:bg-slate-800/50">
                  <tr>
                    <th className={thClass}>Invoice #</th>
                    <th className={thClass}>Student</th>
                    <th className={thClass}>Campus / Term</th>
                    <th className={thClass}>Total</th>
                    <th className={thClass}>Paid</th>
                    <th className={thClass}>Balance</th>
                    <th className={thClass}>Due</th>
                    <th className={thClass}>Status</th>
                    <th className={thClass}>Statement</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {invoices.length === 0 ? (
                    <tr><td colSpan={9} className="px-4 py-8 text-center text-sm text-slate-500">No term invoices found.</td></tr>
                  ) : invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className={`${tdClass} font-mono font-medium`}>{inv.invoiceNumber}</td>
                      <td className={tdClass}>
                        <div className="font-medium text-slate-900 dark:text-slate-100">{inv.studentName ?? 'Student'}</div>
                        <div className="text-[11px] text-slate-500">{inv.admissionNumber}</div>
                      </td>
                      <td className={tdClass}>
                        <div>{inv.campusName ?? 'Campus'}</div>
                        <div className="text-[11px] text-slate-500">{inv.termName ?? 'Term'}</div>
                      </td>
                      <td className={`${tdClass} font-mono`}>{money(currency, inv.totalAmount)}</td>
                      <td className={`${tdClass} font-mono text-emerald-600 dark:text-emerald-400`}>{money(currency, inv.amountPaid)}</td>
                      <td className={`${tdClass} font-mono font-semibold`}>{money(currency, inv.balanceDue)}</td>
                      <td className={`${tdClass} text-xs`}>{inv.dueDate}</td>
                      <td className={tdClass}><StatusLabel status={inv.status} /></td>
                      <td className={tdClass}>
                        <button
                          type="button"
                          onClick={() =>
                            void handleDownloadPdf(
                              `/v1/finance/students/${inv.studentId}/statement.pdf`,
                              `statement-${inv.admissionNumber ?? inv.studentId}.pdf`
                            )
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium"
                        >
                          <Download className="w-3.5 h-3.5" /> PDF
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : section === 'payments' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={payCampusFilter}
                onChange={(e) => { setPayCampusFilter(e.target.value); setPayOffset(0); }}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
              >
                <option value="">All campuses</option>
                {campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <select
                value={payChannelFilter}
                onChange={(e) => { setPayChannelFilter(e.target.value); setPayOffset(0); }}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
              >
                <option value="">All channels</option>
                {channels.map((ch) => <option key={ch.id} value={ch.id}>{ch.displayName}</option>)}
              </select>
              <select
                value={payMethodFilter}
                onChange={(e) => { setPayMethodFilter(e.target.value); setPayOffset(0); }}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
              >
                <option value="">All methods</option>
                <option value="cash">Cash</option>
                <option value="bank_slip">Bank Slip</option>
                <option value="cheque">Cheque</option>
                <option value="mpesa_stk">M-Pesa STK</option>
                <option value="mpesa_c2b">M-Pesa C2B</option>
                <option value="mpesa_ratiba">M-Pesa Ratiba</option>
              </select>
              <select
                value={payStatusFilter}
                onChange={(e) => { setPayStatusFilter(e.target.value); setPayOffset(0); }}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
              >
                <option value="">All statuses</option>
                <option value="reconciled">Reconciled</option>
                <option value="unallocated">Unallocated</option>
                <option value="pending_stk">Pending STK</option>
                <option value="reversed">Reversed</option>
                <option value="failed">Failed</option>
              </select>
              <input
                type="date"
                value={payFromDate}
                onChange={(e) => { setPayFromDate(e.target.value); setPayOffset(0); }}
                aria-label="From date"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
              />
              <input
                type="date"
                value={payToDate}
                onChange={(e) => { setPayToDate(e.target.value); setPayOffset(0); }}
                aria-label="To date"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
              />
              {(payCampusFilter || payChannelFilter || payMethodFilter || payStatusFilter || payFromDate || payToDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setPayCampusFilter('');
                    setPayChannelFilter('');
                    setPayMethodFilter('');
                    setPayStatusFilter('');
                    setPayFromDate('');
                    setPayToDate('');
                    setPayOffset(0);
                  }}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1"
                >
                  Clear filters
                </button>
              )}
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <table className="w-full min-w-[820px] divide-y divide-slate-200 dark:divide-slate-800">
                <thead className="bg-slate-50 dark:bg-slate-800/50">
                  <tr>
                    <th className={thClass}>Receipt #</th>
                    <th className={thClass}>Student</th>
                    <th className={thClass}>Method</th>
                    <th className={thClass}>Reference</th>
                    <th className={thClass}>Amount</th>
                    <th className={thClass}>Date</th>
                    <th className={thClass}>Status</th>
                    <th className={thClass}>Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {payments.length === 0 ? (
                    <tr><td colSpan={8} className="px-4 py-8 text-center text-sm text-slate-500">No payments match the selected filters.</td></tr>
                  ) : payments.map((p) => (
                    <tr key={p.id}>
                      <td className={`${tdClass} font-mono font-medium`}>{p.receiptNumber ?? '—'}</td>
                      <td className={tdClass}>
                        <div className="font-medium text-slate-900 dark:text-slate-100">{p.studentName ?? 'Unallocated'}</div>
                        <div className="text-[11px] text-slate-500">{p.admissionNumber ?? p.accountRefEntered}</div>
                      </td>
                      <td className={`${tdClass} uppercase text-xs`}>{p.paymentMethod.replace(/_/g, ' ')}</td>
                      <td className={`${tdClass} font-mono text-xs`}>{p.providerTxRef ?? '—'}</td>
                      <td className={`${tdClass} font-mono font-semibold`}>{money(currency, p.amount)}</td>
                      <td className={`${tdClass} text-xs`}>{p.paidAt.slice(0, 10)}</td>
                      <td className={tdClass}><StatusLabel status={p.status} /></td>
                      <td className={tdClass}>
                        <div className="flex items-center gap-1.5">
                          {p.receiptNumber && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleDownloadPdf(
                                  `/v1/finance/payments/${p.id}/receipt.pdf`,
                                  `receipt-${p.receiptNumber}.pdf`
                                )
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium"
                            >
                              <Download className="w-3.5 h-3.5" /> PDF
                            </button>
                          )}
                          {p.status === 'reconciled' && canManage && (
                            <button
                              type="button"
                              onClick={() => {
                                setTargetPayment(p);
                                setModal('reverse-payment');
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-medium"
                            >
                              <RotateCcw className="w-3.5 h-3.5" /> {isDirectReversalAdmin ? 'Reverse' : 'Request Reversal'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>
                Showing {payTotal === 0 ? 0 : payOffset + 1}–{Math.min(payOffset + payments.length, payTotal)} of {payTotal}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={payOffset === 0}
                  onClick={() => setPayOffset((v) => Math.max(0, v - 25))}
                  className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={payOffset + 25 >= payTotal}
                  onClick={() => setPayOffset((v) => v + 25)}
                  className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        ) : section === 'suspense' ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full min-w-[700px] divide-y divide-slate-200 dark:divide-slate-800">
              <thead className="bg-slate-50 dark:bg-slate-800/50">
                <tr>
                  <th className={thClass}>Reference Entered</th>
                  <th className={thClass}>Provider Tx</th>
                  <th className={thClass}>Payer</th>
                  <th className={thClass}>Amount</th>
                  <th className={thClass}>Date</th>
                  <th className={thClass}>Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {suspensePayments.length === 0 ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-500">Suspense queue is clear — no unmatched payments.</td></tr>
                ) : suspensePayments.map((p) => (
                  <tr key={p.id}>
                    <td className={`${tdClass} font-mono font-semibold text-amber-700 dark:text-amber-300`}>{p.accountRefEntered ?? '—'}</td>
                    <td className={`${tdClass} font-mono text-xs`}>{p.providerTxRef ?? '—'}</td>
                    <td className={tdClass}>
                      <div>{p.payerName ?? 'Unknown'}</div>
                      <div className="text-[11px] text-slate-500">{p.payerPhone ?? '—'}</div>
                    </td>
                    <td className={`${tdClass} font-mono font-semibold`}>{money(currency, p.amount)}</td>
                    <td className={`${tdClass} text-xs`}>{p.paidAt.slice(0, 10)}</td>
                    <td className={tdClass}>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => {
                            setTargetPayment(p);
                            setModal('allocate-suspense');
                          }}
                          className="px-2.5 py-1 rounded-md bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-medium"
                        >
                          Match Student
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : section === 'adjustments' ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full min-w-[820px] divide-y divide-slate-200 dark:divide-slate-800">
              <thead className="bg-slate-50 dark:bg-slate-800/50">
                <tr>
                  <th className={thClass}>Student</th>
                  <th className={thClass}>Type</th>
                  <th className={thClass}>Amount</th>
                  <th className={thClass}>Reference / Reason</th>
                  <th className={thClass}>Status</th>
                  <th className={thClass}>Maker-Checker</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {adjustments.length === 0 ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-500">No bursaries or waivers recorded yet.</td></tr>
                ) : adjustments.map((a) => (
                  <tr key={a.id}>
                    <td className={tdClass}>
                      <div className="font-medium text-slate-900 dark:text-slate-100">{a.studentName ?? 'Student'}</div>
                      <div className="text-[11px] text-slate-500">{a.admissionNumber}</div>
                    </td>
                    <td className={`${tdClass} capitalize`}>{a.type.replace(/_/g, ' ')}</td>
                    <td className={`${tdClass} font-mono font-semibold`}>{money(currency, a.amount)}</td>
                    <td className={tdClass}>
                      {a.referenceNo && <div className="font-mono text-xs">{a.referenceNo}</div>}
                      <div className="text-xs text-slate-500 max-w-xs truncate">{a.reason}</div>
                    </td>
                    <td className={tdClass}><StatusLabel status={a.status} /></td>
                    <td className={tdClass}>
                      {a.status === 'pending_approval' && canManage ? (
                        (() => {
                          const isSelf = a.requestedBy === user?.id;
                          const disabledReason = isSelf
                            ? 'Awaiting another admin'
                            : !canApproveAdjustments
                              ? 'School admin required'
                              : null;
                          if (disabledReason) {
                            return (
                              <span className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300">
                                <Lock className="w-3 h-3" /> {disabledReason}
                              </span>
                            );
                          }
                          return (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleApproveAdjustment(a.id)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setTargetAdjustment(a);
                                  setModal('reject-adjustment');
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-medium"
                              >
                                <XCircle className="w-3.5 h-3.5" /> Reject
                              </button>
                            </div>
                          );
                        })()
                      ) : (
                        <span className="text-xs text-slate-400">
                          {a.status === 'rejected' && a.rejectionReason ? a.rejectionReason : a.status === 'pending_approval' ? 'Pending approval' : 'Completed'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : section === 'channels' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {channels.length === 0 ? (
              <div className="col-span-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
                No payment channels configured yet.
              </div>
            ) : channels.map((ch) => (
              <div key={ch.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{ch.displayName}</p>
                    <p className="text-xs text-slate-500 capitalize mt-0.5">{ch.channelType.replace(/_/g, ' ')}</p>
                  </div>
                  <StatusLabel status={ch.integrationStatus} />
                </div>
                <div className="text-xs space-y-1 text-slate-600 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex justify-between">
                    <span>Account / Shortcode</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{ch.accountNumber}</span>
                  </div>
                  {(ch.bankCode || ch.branchCode) && (
                    <div className="flex justify-between">
                      <span>Bank / Branch Code</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {ch.bankCode || '—'} / {ch.branchCode || '—'}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span>Credentials (AES-256-GCM)</span>
                    <span className="font-medium">{ch.hasCredentials ? 'Encrypted & Masked' : 'Not Configured'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Active</span>
                    <span>{ch.isActive ? 'Yes' : 'No'}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : section === 'reports' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-slate-900">
                {[
                  { id: 'voteheads', label: 'Votehead Collections' },
                  { id: 'arrears', label: 'Aged Arrears' },
                  { id: 'eod', label: 'End-of-Day Summary' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setReportTab(t.id as 'voteheads' | 'arrears' | 'eod')}
                    className={`px-3.5 py-2 text-xs font-medium transition-colors ${
                      reportTab === t.id
                        ? 'bg-[#1B6E1B] text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={repCampusFilter}
                  onChange={(e) => setRepCampusFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                >
                  <option value="">All campuses</option>
                  {campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                {reportTab === 'arrears' && (
                  <>
                    <select
                      value={arrearsGradeFilter}
                      onChange={(e) => setArrearsGradeFilter(e.target.value)}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                    >
                      <option value="">All grades</option>
                      {grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                    </select>
                    <select
                      value={arrearsBucketFilter}
                      onChange={(e) => setArrearsBucketFilter(e.target.value)}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                    >
                      <option value="">All aging buckets</option>
                      <option value="0-30d">0–30 days</option>
                      <option value="31-60d">31–60 days</option>
                      <option value="60d+">60+ days</option>
                    </select>
                    <input
                      type="number"
                      min={0}
                      step="1"
                      value={arrearsMinBalance}
                      onChange={(e) => setArrearsMinBalance(e.target.value)}
                      placeholder="Min balance"
                      className="w-28 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                    />
                  </>
                )}
                {reportTab === 'eod' && (
                  <input
                    type="date"
                    value={eodDate}
                    onChange={(e) => setEodDate(e.target.value)}
                    aria-label="End of day date"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                  />
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              {reportTab === 'voteheads' ? (
                <table className="w-full min-w-[700px] divide-y divide-slate-200 dark:divide-slate-800">
                  <thead className="bg-slate-50 dark:bg-slate-800/50">
                    <tr>
                      <th className={thClass}>Priority</th>
                      <th className={thClass}>Votehead</th>
                      <th className={thClass}>Billed</th>
                      <th className={thClass}>Collected</th>
                      <th className={thClass}>Outstanding</th>
                      <th className={thClass}>Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {voteheadCollections.length === 0 ? (
                      <tr><td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-500">No votehead data yet.</td></tr>
                    ) : voteheadCollections.map((item) => (
                      <tr key={item.code}>
                        <td className={`${tdClass} font-mono`}>{item.allocationPriority}</td>
                        <td className={`${tdClass} font-medium`}>{item.name} <span className="text-xs text-slate-400">({item.code})</span></td>
                        <td className={`${tdClass} font-mono`}>{money(currency, item.billedAmount)}</td>
                        <td className={`${tdClass} font-mono text-emerald-600 dark:text-emerald-400`}>{money(currency, item.collectedFromPayments)}</td>
                        <td className={`${tdClass} font-mono`}>{money(currency, item.outstandingAmount)}</td>
                        <td className={`${tdClass} font-semibold`}>{item.collectionRatePercent}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : reportTab === 'arrears' ? (
                <table className="w-full min-w-[760px] divide-y divide-slate-200 dark:divide-slate-800">
                  <thead className="bg-slate-50 dark:bg-slate-800/50">
                    <tr>
                      <th className={thClass}>Student</th>
                      <th className={thClass}>Grade</th>
                      <th className={thClass}>Balance</th>
                      <th className={thClass}>Oldest Due</th>
                      <th className={thClass}>Bucket</th>
                      <th className={thClass}>Ratiba</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {arrearsRows.length === 0 ? (
                      <tr><td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-500">No students in arrears.</td></tr>
                    ) : arrearsRows.map((row) => (
                      <tr key={row.studentId}>
                        <td className={tdClass}>
                          <div className="font-medium text-slate-900 dark:text-slate-100">{row.studentName}</div>
                          <div className="text-[11px] text-slate-500">{row.admissionNumber}</div>
                        </td>
                        <td className={tdClass}>{row.gradeLevel}</td>
                        <td className={`${tdClass} font-mono font-semibold text-amber-600 dark:text-amber-400`}>{money(currency, row.outstandingBalance)}</td>
                        <td className={`${tdClass} text-xs`}>{row.oldestDueDate} ({row.daysPastDue}d)</td>
                        <td className={tdClass}><StatusLabel status={row.agingBucket} /></td>
                        <td className={tdClass}>{row.hasActiveStandingOrder ? 'Active' : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table className="w-full min-w-[680px] divide-y divide-slate-200 dark:divide-slate-800">
                  <thead className="bg-slate-50 dark:bg-slate-800/50">
                    <tr>
                      <th className={thClass}>Campus</th>
                      <th className={thClass}>Method</th>
                      <th className={thClass}>Status</th>
                      <th className={thClass}>Count</th>
                      <th className={thClass}>Total Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {eodGroups.length === 0 ? (
                      <tr><td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">No payments posted for {eodDate}.</td></tr>
                    ) : eodGroups.map((g, i) => (
                      <tr key={`${g.campusId ?? 'all'}-${g.method}-${g.status}-${i}`}>
                        <td className={tdClass}>{g.campusId ? (campusNameMap.get(g.campusId) ?? 'Campus') : 'Unassigned'}</td>
                        <td className={`${tdClass} uppercase text-xs font-medium`}>{g.method.replace(/_/g, ' ')}</td>
                        <td className={tdClass}><StatusLabel status={g.status} /></td>
                        <td className={tdClass}>{g.count}</td>
                        <td className={`${tdClass} font-mono font-semibold`}>{money(currency, g.totalAmount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        ) : section === 'audit-logs' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={auditCampusFilter}
                onChange={(e) => { setAuditCampusFilter(e.target.value); setAuditOffset(0); }}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
              >
                <option value="">All campuses</option>
                {campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <div className="flex-1 max-w-sm">
                <input
                  type="text"
                  value={auditActionFilter}
                  onChange={(e) => { setAuditActionFilter(e.target.value); setAuditOffset(0); }}
                  placeholder="Filter by action (e.g. payment_reversed)…"
                  className={inputClass}
                />
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <table className="w-full min-w-[760px] divide-y divide-slate-200 dark:divide-slate-800">
                <thead className="bg-slate-50 dark:bg-slate-800/50">
                  <tr>
                    <th className={thClass}>Timestamp</th>
                    <th className={thClass}>Action</th>
                    <th className={thClass}>Role</th>
                    <th className={thClass}>Entity</th>
                    <th className={thClass}>Metadata</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {auditLogs.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">No audit entries found.</td></tr>
                  ) : auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className={`${tdClass} font-mono text-xs whitespace-nowrap`}>{log.createdAt.slice(0, 19).replace('T', ' ')}</td>
                      <td className={`${tdClass} font-mono text-xs font-semibold`}>{log.action}</td>
                      <td className={`${tdClass} text-xs capitalize`}>{log.actorRole.replace(/_/g, ' ')}</td>
                      <td className={`${tdClass} text-xs`}>{log.entityType}</td>
                      <td className={`${tdClass} font-mono text-[11px] max-w-sm truncate`}>{JSON.stringify(log.metadataJson)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>
                Showing {auditTotal === 0 ? 0 : auditOffset + 1}–{Math.min(auditOffset + auditLogs.length, auditTotal)} of {auditTotal}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={auditOffset === 0}
                  onClick={() => setAuditOffset((v) => Math.max(0, v - 25))}
                  className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={auditOffset + 25 >= auditTotal}
                  onClick={() => setAuditOffset((v) => v + 25)}
                  className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        ) : section === 'settings' ? (
          <form onSubmit={(e) => void handleSaveSettings(e)} className="max-w-2xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
            <div className="flex items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Allow student fee balance viewing</p>
                <p className="text-xs text-slate-500">Enables read-only fee summary access for authenticated students.</p>
              </div>
              <input
                type="checkbox"
                checked={settings.allowStudentView}
                onChange={(e) => setSettings((s) => ({ ...s, allowStudentView: e.target.checked }))}
                className="w-4 h-4 accent-[#228B22]"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Currency</label>
                <input className={inputClass} value={settings.currency} onChange={(e) => setSettings((s) => ({ ...s, currency: e.target.value.toUpperCase() }))} maxLength={6} />
              </div>
              <div>
                <label className={labelClass}>Min Reminder Threshold</label>
                <input type="number" min={0} step="0.01" className={inputClass} value={settings.minReminderThreshold} onChange={(e) => setSettings((s) => ({ ...s, minReminderThreshold: Number(e.target.value) }))} />
              </div>
              <div>
                <label className={labelClass}>Waiver Approval Threshold</label>
                <input type="number" min={0} step="0.01" className={inputClass} value={settings.waiverApprovalThreshold} onChange={(e) => setSettings((s) => ({ ...s, waiverApprovalThreshold: Number(e.target.value) }))} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={labelClass}>Quiet Start (EAT)</label>
                  <input className={inputClass} placeholder="20:00" value={settings.quietHoursStart} onChange={(e) => setSettings((s) => ({ ...s, quietHoursStart: e.target.value }))} />
                </div>
                <div>
                  <label className={labelClass}>Quiet End (EAT)</label>
                  <input className={inputClass} placeholder="06:30" value={settings.quietHoursEnd} onChange={(e) => setSettings((s) => ({ ...s, quietHoursEnd: e.target.value }))} />
                </div>
              </div>
            </div>
            {canManage && (
              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-50"
                >
                  <Save className="w-4 h-4" /> Save Settings
                </button>
              </div>
            )}
          </form>
        ) : null}
      </div>

      {/* Modal Overlay */}
      {modal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 capitalize">
                {modal.replace(/-/g, ' ')}
              </h3>
              <button type="button" onClick={() => setModal(null)} className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
                <X className="w-4 h-4" />
              </button>
            </div>

            {modal === 'votehead' && (
              <form onSubmit={(e) => void handleCreateVotehead(e)} className="p-5 space-y-4">
                <div><label className={labelClass}>Name</label><input required className={inputClass} value={vhName} onChange={(e) => setVhName(e.target.value)} placeholder="e.g. Tuition" /></div>
                <div><label className={labelClass}>Code</label><input required className={inputClass} value={vhCode} onChange={(e) => setVhCode(e.target.value)} placeholder="e.g. TUI" /></div>
                <div><label className={labelClass}>Allocation Priority (1 = highest)</label><input required type="number" min={1} max={1000} className={inputClass} value={vhPriority} onChange={(e) => setVhPriority(Number(e.target.value))} /></div>
                <div className="flex justify-end gap-2"><button type="button" onClick={() => setModal(null)} className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700">Cancel</button><button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] text-white">Create</button></div>
              </form>
            )}

            {modal === 'fee-structure' && (
              <form onSubmit={(e) => void handleCreateFeeStructure(e)} className="p-5 space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div><label className={labelClass}>Campus</label><select required className={inputClass} value={fsCampusId} onChange={(e) => setFsCampusId(e.target.value)}>{campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
                  <div><label className={labelClass}>Term</label><select required className={inputClass} value={fsTermId} onChange={(e) => setFsTermId(e.target.value)}>{terms.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
                  <div><label className={labelClass}>Grade</label><select required className={inputClass} value={fsGradeId} onChange={(e) => setFsGradeId(e.target.value)}>{grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></div>
                  <div><label className={labelClass}>Track</label><select className={inputClass} value={fsBoarding} onChange={(e) => setFsBoarding(e.target.value as 'day' | 'boarding')}><option value="day">Day</option><option value="boarding">Boarding</option></select></div>
                </div>
                <div><label className={labelClass}>Name (optional)</label><input className={inputClass} value={fsName} onChange={(e) => setFsName(e.target.value)} placeholder="Auto-generated if blank" /></div>
                <div className="space-y-2">
                  <div className="flex justify-between items-center"><label className="text-xs font-medium">Votehead Items</label><button type="button" onClick={() => setFsItems((prev) => [...prev, { voteheadId: voteheads[0]?.id ?? '', amount: '', isOptional: false }])} className="text-xs font-medium text-[#1B6E1B]">+ Add Line</button></div>
                  {fsItems.map((it, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <select className={`${inputClass} col-span-6`} value={it.voteheadId} onChange={(e) => setFsItems((p) => p.map((x, i) => i === idx ? { ...x, voteheadId: e.target.value } : x))}>{voteheads.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
                      <input type="number" step="0.01" min="0.01" placeholder="Amount" className={`${inputClass} col-span-4`} value={it.amount} onChange={(e) => setFsItems((p) => p.map((x, i) => i === idx ? { ...x, amount: e.target.value } : x))} />
                      <label className="col-span-2 flex items-center gap-1 text-[11px]"><input type="checkbox" checked={it.isOptional} onChange={(e) => setFsItems((p) => p.map((x, i) => i === idx ? { ...x, isOptional: e.target.checked } : x))} /> Opt</label>
                    </div>
                  ))}
                </div>
                <div className="flex justify-end gap-2"><button type="button" onClick={() => setModal(null)} className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700">Cancel</button><button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] text-white">Save Draft</button></div>
              </form>
            )}

            {modal === 'bulk-invoice' && (
              <form onSubmit={(e) => void handleBulkGenerateInvoices(e)} className="p-5 space-y-4">
                <div><label className={labelClass}>Campus</label><select required className={inputClass} value={biCampusId} onChange={(e) => setBiCampusId(e.target.value)}>{campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
                <div><label className={labelClass}>Term</label><select required className={inputClass} value={biTermId} onChange={(e) => setBiTermId(e.target.value)}>{terms.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
                <div><label className={labelClass}>Grade (optional)</label><select className={inputClass} value={biGradeId} onChange={(e) => setBiGradeId(e.target.value)}><option value="">All Grades</option>{grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></div>
                <div><label className={labelClass}>Due Date</label><input required type="date" className={inputClass} value={biDueDate} onChange={(e) => setBiDueDate(e.target.value)} /></div>
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={biCarryForward} onChange={(e) => setBiCarryForward(e.target.checked)} /> Include carry-forward arrears</label>
                <div className="flex justify-end gap-2"><button type="button" onClick={() => setModal(null)} className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700">Cancel</button><button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] text-white">Generate Invoices</button></div>
              </form>
            )}

            {modal === 'manual-payment' && (
              <form onSubmit={(e) => void handleManualPayment(e)} className="p-5 space-y-4">
                <div><label className={labelClass}>Student</label><select required className={inputClass} value={mpStudentId} onChange={(e) => setMpStudentId(e.target.value)}>{students.map((s) => <option key={s.id} value={s.id}>{s.firstName} {s.lastName} ({s.admissionNumber})</option>)}</select></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className={labelClass}>Method</label><select className={inputClass} value={mpMethod} onChange={(e) => setMpMethod(e.target.value as 'cash' | 'bank_slip' | 'cheque')}><option value="bank_slip">Bank Slip</option><option value="cheque">Cheque</option><option value="cash">Cash</option></select></div>
                  <div><label className={labelClass}>Amount</label><input required type="number" step="0.01" min="0.01" className={inputClass} value={mpAmount} onChange={(e) => setMpAmount(e.target.value)} /></div>
                </div>
                <div>
                  <label className={labelClass}>Collection Channel (optional)</label>
                  <select className={inputClass} value={mpChannelId} onChange={(e) => setMpChannelId(e.target.value)}>
                    <option value="">Default / Unassigned</option>
                    {channels.filter((ch) => ch.isActive).map((ch) => (
                      <option key={ch.id} value={ch.id}>{ch.displayName} ({ch.accountNumber})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Reference {mpMethod === 'bank_slip' || mpMethod === 'cheque' ? '(recommended for Bank Slip / Cheque)' : '(optional)'}</label>
                  <input className={inputClass} value={mpRef} onChange={(e) => setMpRef(e.target.value)} placeholder={mpMethod === 'cheque' ? 'e.g. CHQ-004192' : mpMethod === 'bank_slip' ? 'e.g. DEP-881204' : 'Optional receipt note'} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className={labelClass}>Payer Name</label><input className={inputClass} value={mpPayerName} onChange={(e) => setMpPayerName(e.target.value)} /></div>
                  <div><label className={labelClass}>Payer Phone</label><input className={inputClass} value={mpPayerPhone} onChange={(e) => setMpPayerPhone(e.target.value)} placeholder="07..." /></div>
                </div>
                <div className="flex justify-end gap-2"><button type="button" onClick={() => setModal(null)} className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700">Cancel</button><button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] text-white">Record Payment</button></div>
              </form>
            )}

            {modal === 'allocate-suspense' && targetPayment && (
              <form onSubmit={(e) => void handleAllocateSuspense(e)} className="p-5 space-y-4">
                <p className="text-xs text-slate-600 dark:text-slate-400">Match <span className="font-mono font-semibold">{money(currency, targetPayment.amount)}</span> (ref: <span className="font-mono">{targetPayment.accountRefEntered}</span>) to a student:</p>
                <div><label className={labelClass}>Student</label><select required className={inputClass} value={allocStudentId} onChange={(e) => setAllocStudentId(e.target.value)}>{students.map((s) => <option key={s.id} value={s.id}>{s.firstName} {s.lastName} ({s.admissionNumber})</option>)}</select></div>
                <div className="flex justify-end gap-2"><button type="button" onClick={() => setModal(null)} className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700">Cancel</button><button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] text-white">Allocate</button></div>
              </form>
            )}

            {modal === 'reverse-payment' && targetPayment && (
              <form onSubmit={(e) => void handleReversePayment(e)} className="p-5 space-y-4">
                <p className="text-xs text-rose-700 dark:text-rose-300">Reversing <span className="font-mono font-semibold">{targetPayment.receiptNumber}</span> ({money(currency, targetPayment.amount)}) will unwind all invoice allocations and void any surplus credit.</p>
                <div><label className={labelClass}>Reversal Reason</label><textarea required minLength={3} className={inputClass} value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} placeholder="e.g. Cheque returned unpaid (RD)" /></div>
                <div className="flex justify-end gap-2"><button type="button" onClick={() => setModal(null)} className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700">Cancel</button><button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold rounded-lg bg-rose-600 text-white">Confirm Reversal</button></div>
              </form>
            )}

            {modal === 'adjustment' && (
              <form onSubmit={(e) => void handleRequestAdjustment(e)} className="p-5 space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div><label className={labelClass}>Campus</label><select required className={inputClass} value={adjCampusId} onChange={(e) => setAdjCampusId(e.target.value)}>{campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
                  <div><label className={labelClass}>Term</label><select required className={inputClass} value={adjTermId} onChange={(e) => setAdjTermId(e.target.value)}>{terms.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
                </div>
                <div><label className={labelClass}>Student</label><select required className={inputClass} value={adjStudentId} onChange={(e) => setAdjStudentId(e.target.value)}>{students.map((s) => <option key={s.id} value={s.id}>{s.firstName} {s.lastName} ({s.admissionNumber})</option>)}</select></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className={labelClass}>Type</label><select className={inputClass} value={adjType} onChange={(e) => setAdjType(e.target.value as typeof adjType)}><option value="waiver">Waiver</option><option value="bursary">Bursary</option><option value="scholarship">Scholarship</option><option value="sibling_discount">Sibling Discount</option><option value="credit_note">Credit Note</option></select></div>
                  <div><label className={labelClass}>Amount</label><input required type="number" step="0.01" min="0.01" className={inputClass} value={adjAmount} onChange={(e) => setAdjAmount(e.target.value)} /></div>
                </div>
                <div><label className={labelClass}>Reference (optional)</label><input className={inputClass} value={adjRef} onChange={(e) => setAdjRef(e.target.value)} /></div>
                <div><label className={labelClass}>Reason</label><textarea required minLength={3} className={inputClass} value={adjReason} onChange={(e) => setAdjReason(e.target.value)} /></div>
                <div className="flex justify-end gap-2"><button type="button" onClick={() => setModal(null)} className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700">Cancel</button><button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] text-white">Submit Request</button></div>
              </form>
            )}

            {modal === 'reject-adjustment' && targetAdjustment && (
              <form onSubmit={(e) => void handleRejectAdjustment(e)} className="p-5 space-y-4">
                <div><label className={labelClass}>Rejection Reason</label><textarea required minLength={3} className={inputClass} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} /></div>
                <div className="flex justify-end gap-2"><button type="button" onClick={() => setModal(null)} className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700">Cancel</button><button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold rounded-lg bg-rose-600 text-white">Reject</button></div>
              </form>
            )}

            {modal === 'bulk-bursary' && (
              <form onSubmit={(e) => void handleBulkBursary(e)} className="p-5 space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div><label className={labelClass}>Campus</label><select required className={inputClass} value={bbCampusId} onChange={(e) => setBbCampusId(e.target.value)}>{campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
                  <div><label className={labelClass}>Term</label><select required className={inputClass} value={bbTermId} onChange={(e) => setBbTermId(e.target.value)}>{terms.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className={labelClass}>Voucher Ref</label><input required className={inputClass} value={bbRef} onChange={(e) => setBbRef(e.target.value)} placeholder="NGCDF-2026-01" /></div>
                  <div><label className={labelClass}>Total Amount</label><input required type="number" step="0.01" min="0.01" className={inputClass} value={bbTotal} onChange={(e) => setBbTotal(e.target.value)} /></div>
                </div>
                <div><label className={labelClass}>Funding Source</label><input required className={inputClass} value={bbSource} onChange={(e) => setBbSource(e.target.value)} placeholder="e.g. NG-CDF Bursary Fund" /></div>
                <div className="space-y-2">
                  <div className="flex justify-between items-center"><label className="text-xs font-medium">Student Splits</label><button type="button" onClick={() => setBbRows((p) => [...p, { admissionNumber: '', amount: '' }])} className="text-xs font-medium text-[#1B6E1B]">+ Add Row</button></div>
                  {bbRows.map((row, i) => (
                    <div key={i} className="grid grid-cols-2 gap-2">
                      <input className={inputClass} placeholder="Admission #" value={row.admissionNumber} onChange={(e) => setBbRows((p) => p.map((x, idx) => idx === i ? { ...x, admissionNumber: e.target.value } : x))} />
                      <input type="number" step="0.01" min="0.01" className={inputClass} placeholder="Amount" value={row.amount} onChange={(e) => setBbRows((p) => p.map((x, idx) => idx === i ? { ...x, amount: e.target.value } : x))} />
                    </div>
                  ))}
                </div>
                <div className="flex justify-end gap-2"><button type="button" onClick={() => setModal(null)} className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700">Cancel</button><button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] text-white">Post Batch</button></div>
              </form>
            )}

            {modal === 'channel' && (
              <form onSubmit={(e) => void handleCreateChannel(e)} className="p-5 space-y-4">
                <div><label className={labelClass}>Channel Type</label><select className={inputClass} value={chType} onChange={(e) => setChType(e.target.value as typeof chType)}><option value="bank_account">Bank Account</option><option value="cash">Cash Desk</option><option value="mpesa_paybill">M-Pesa Paybill (Deferred)</option><option value="mpesa_till">M-Pesa Till (Deferred)</option><option value="mpesa_ratiba">M-Pesa Ratiba (Deferred)</option></select></div>
                <div><label className={labelClass}>Display Name</label><input required className={inputClass} value={chName} onChange={(e) => setChName(e.target.value)} /></div>
                {chType === 'bank_account' && (
                  <>
                    {kenyaBanks.length > 0 && (
                      <div>
                        <label className={labelClass}>Bank</label>
                        <select
                          className={inputClass}
                          value={kenyaBanks.some((b) => b.code === chBankCode) ? chBankCode : ''}
                          onChange={(e) => {
                            const code = e.target.value;
                            const info = kenyaBanks.find((b) => b.code === code);
                            setChBankCode(code);
                            if (info) {
                              setChBranchCode(info.defaultBranchCode);
                              if (!chName.trim()) setChName(`${info.shortName} Fee Collection`);
                            }
                          }}
                        >
                          <option value="">Select bank (optional) or enter codes below</option>
                          {kenyaBanks.map((b) => (
                            <option key={b.code} value={b.code}>
                              {b.code} — {b.shortName} ({b.name})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className={labelClass}>Bank Code</label>
                        <input
                          required
                          className={`${inputClass} font-mono`}
                          value={chBankCode}
                          onChange={(e) => {
                            const nextCode = e.target.value;
                            setChBankCode(nextCode);
                            const info = kenyaBanks.find((b) => b.code === nextCode.trim());
                            if (info && !chBranchCode.trim()) {
                              setChBranchCode(info.defaultBranchCode);
                            }
                          }}
                          placeholder="e.g. 01"
                        />
                      </div>
                      <div>
                        <label className={labelClass}>Branch Code</label>
                        <input
                          required
                          className={`${inputClass} font-mono`}
                          value={chBranchCode}
                          onChange={(e) => setChBranchCode(e.target.value)}
                          placeholder="e.g. 01100"
                        />
                      </div>
                    </div>
                  </>
                )}
                <div>
                  <label className={labelClass}>
                    {chType === 'bank_account' ? 'Account Number' : 'Account / Shortcode Number'}
                  </label>
                  <input required className={`${inputClass} font-mono`} value={chAccount} onChange={(e) => setChAccount(e.target.value)} />
                </div>
                {chType.startsWith('mpesa_') && (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-3">
                    <div className="flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                      <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                      <span>Optional Daraja credentials. Encrypted with AES-256-GCM; never returned after save.</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className={labelClass}>Environment</label>
                        <select className={inputClass} value={chEnvironment} onChange={(e) => setChEnvironment(e.target.value as 'sandbox' | 'production')}>
                          <option value="sandbox">Sandbox</option>
                          <option value="production">Production</option>
                        </select>
                      </div>
                      <div>
                        <label className={labelClass}>Passkey</label>
                        <input type="password" autoComplete="new-password" className={inputClass} value={chPasskey} onChange={(e) => setChPasskey(e.target.value)} placeholder="Write-only" />
                      </div>
                    </div>
                    <div>
                      <label className={labelClass}>Consumer Key</label>
                      <input type="password" autoComplete="new-password" className={inputClass} value={chConsumerKey} onChange={(e) => setChConsumerKey(e.target.value)} placeholder="Write-only" />
                    </div>
                    <div>
                      <label className={labelClass}>Consumer Secret</label>
                      <input type="password" autoComplete="new-password" className={inputClass} value={chConsumerSecret} onChange={(e) => setChConsumerSecret(e.target.value)} placeholder="Write-only" />
                    </div>
                  </div>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setChBankCode('');
                      setChBranchCode('');
                      setChConsumerKey('');
                      setChConsumerSecret('');
                      setChPasskey('');
                      setModal(null);
                    }}
                    className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
                  >
                    Cancel
                  </button>
                  <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] text-white">Add Channel</button>
                </div>
              </form>
            )}

            {modal === 'send-reminders' && (
              <form onSubmit={(e) => void handleSendReminders(e)} className="p-5 space-y-4">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Queues one consolidated balance reminder per guardian with a direct <span className="font-mono">/app/my-fees</span> link. Active M-Pesa Ratiba plans and balances below threshold are skipped automatically.
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={labelClass}>Campus (optional)</label>
                    <select className={inputClass} value={remCampusId} onChange={(e) => setRemCampusId(e.target.value)}>
                      <option value="">All accessible campuses</option>
                      {campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>Grade (optional)</label>
                    <select className={inputClass} value={remGradeId} onChange={(e) => setRemGradeId(e.target.value)}>
                      <option value="">All grades</option>
                      {grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                    </select>
                  </div>
                </div>
                <div>
                  <label className={labelClass}>Minimum Balance Override (optional)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    className={inputClass}
                    value={remMinBalance}
                    onChange={(e) => setRemMinBalance(e.target.value)}
                    placeholder={`Default: ${settings.minReminderThreshold}`}
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setModal(null)} className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700">Cancel</button>
                  <button type="submit" disabled={busy} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] text-white">
                    <Bell className="w-3.5 h-3.5" /> Queue Reminders
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
