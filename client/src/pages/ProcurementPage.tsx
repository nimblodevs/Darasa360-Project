import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  ClipboardList,
  Download,
  ExternalLink,
  FileCheck2,
  FileSpreadsheet,
  Loader2,
  Plus,
  Receipt,
  RefreshCw,
  Wallet,
  X,
} from 'lucide-react';
import { AppShell } from '../components/AppShell.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch, apiFetchBlob, downloadBlob } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

type ProcurementTab = 'lpos' | 'requisitions' | 'rfqs' | 'vendors' | 'budgets' | 'invoices';

interface Summary {
  totalAllocatedCents: number;
  totalEncumberedCents: number;
  totalSpentCents: number;
  totalAvailableCents: number;
  activeLposCount: number;
  pendingApprovalLposCount: number;
  pendingRequisitionsCount: number;
  pendingInvoicesCount: number;
  expiredTccVendorsCount: number;
}

interface VendorRecord {
  id: string;
  vendorCode: string;
  legalName: string;
  kraPin: string;
  isEtimsRegistered: boolean;
  vatRegistered: boolean;
  taxComplianceCertExpiry: string;
  phone: string | null;
  categories: string[];
  status: string;
  isTccExpired: boolean;
  isTccExpiringSoon: boolean;
  daysToTccExpiry: number;
}

interface BudgetView {
  id: string;
  academicYear: number;
  termLabel: string;
  voteheadCode: string;
  voteheadName: string;
  glExpenseAccountCode: string;
  allocatedCents: number;
  encumberedCents: number;
  spentCents: number;
  availableCents: number;
  utilizationPct: number;
}

interface RequisitionRecord {
  id: string;
  requisitionNumber: string;
  departmentCode: string;
  voteheadCode: string;
  title: string;
  justification: string;
  estimatedTotalCents: number;
  status: string;
  createdAt: string;
}

interface RfqBid {
  id: string;
  vendorId: string;
  vendorName: string;
  vendorKraPin: string;
  quotedTotalCents: number;
  deliveryLeadDays: number;
  warrantyTerms: string | null;
  quotationRef: string;
}

interface RfqRecord {
  id: string;
  rfqNumber: string;
  title: string;
  voteheadCode: string;
  closingDate: string;
  estimatedTotalCents: number;
  minBidsRequired: number;
  status: string;
  awardedBidId: string | null;
  awardJustification: string | null;
  lowestBidId: string | null;
  bids: RfqBid[];
}

interface LpoLine {
  id: string;
  description: string;
  unitOfMeasure: string;
  quantityOrdered: number;
  quantityDelivered: number;
  unitPriceCents: number;
  vatRatePct: number;
  lineTotalCents: number;
}

interface LpoRecord {
  id: string;
  lpoNumber: string;
  vendorId: string;
  vendorName: string;
  vendorKraPin: string;
  voteheadCode: string;
  subtotalCents: number;
  vatCents: number;
  totalCents: number;
  status: string;
  expectedDeliveryDate: string;
  verificationHash: string | null;
  createdByUserId: string;
  isStockOrder: boolean;
  lines: LpoLine[];
}

interface InvoiceRecord {
  id: string;
  internalRef: string;
  lpoNumber: string;
  vendorName: string;
  etimsControlUnitNumber: string;
  etimsInvoiceNumber: string;
  subtotalCents: number;
  vatCents: number;
  grossTotalCents: number;
  withholdingTaxRatePct: number;
  withholdingTaxCents: number;
  netPayableCents: number;
  status: string;
  paymentMethod: string | null;
  paymentReference: string | null;
}

function fmtKes(cents: number): string {
  return `KES ${(cents / 100).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function getTabFromSearch(): ProcurementTab {
  if (typeof window === 'undefined') return 'lpos';
  const raw = new URLSearchParams(window.location.search).get('tab');
  const allowed: ProcurementTab[] = ['lpos', 'requisitions', 'rfqs', 'vendors', 'budgets', 'invoices'];
  return allowed.includes(raw as ProcurementTab) ? (raw as ProcurementTab) : 'lpos';
}

const INPUT_CLS =
  'h-10 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]/40';
const BTN_PRIMARY =
  'h-10 px-4 inline-flex items-center justify-center gap-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-sm font-medium transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]/50';
const BTN_OUTLINE =
  'h-10 px-3.5 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-medium transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]/40';

export function ProcurementPage() {
  const { activeContext, hasPermission, user } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();
  const schoolId = activeContext?.schoolId ?? null;

  const [tab, setTab] = useState<ProcurementTab>(getTabFromSearch);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [summary, setSummary] = useState<Summary | null>(null);
  const [vendors, setVendors] = useState<VendorRecord[]>([]);
  const [budgets, setBudgets] = useState<BudgetView[]>([]);
  const [requisitions, setRequisitions] = useState<RequisitionRecord[]>([]);
  const [rfqs, setRfqs] = useState<RfqRecord[]>([]);
  const [lpos, setLpos] = useState<LpoRecord[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);

  const [showVendorModal, setShowVendorModal] = useState(false);
  const [showBudgetModal, setShowBudgetModal] = useState(false);
  const [showReqModal, setShowReqModal] = useState(false);
  const [showLpoModal, setShowLpoModal] = useState(false);
  const [grnLpo, setGrnLpo] = useState<LpoRecord | null>(null);
  const [matchLpo, setMatchLpo] = useState<LpoRecord | null>(null);
  const [payInvoiceModal, setPayInvoiceModal] = useState<InvoiceRecord | null>(null);
  const [awardState, setAwardState] = useState<{ rfq: RfqRecord; bid: RfqBid } | null>(null);
  const [awardJustification, setAwardJustification] = useState('');

  const [vendorForm, setVendorForm] = useState({
    legalName: '',
    kraPin: '',
    taxComplianceCertExpiry: new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10),
    phone: '',
    category: 'STATIONERY',
    isEtimsRegistered: true,
    vatRegistered: true,
  });
  const [budgetForm, setBudgetForm] = useState({
    academicYear: String(new Date().getUTCFullYear()),
    termLabel: 'Term 1',
    voteheadCode: '',
    voteheadName: '',
    glExpenseAccountCode: '5410',
    allocatedKes: '',
  });
  const [reqForm, setReqForm] = useState({
    departmentCode: 'SCIENCE',
    voteheadCode: 'TUITION_LAB',
    title: '',
    justification: '',
    description: '',
    quantity: '10',
    unitPriceKes: '1000',
  });
  const [lpoForm, setLpoForm] = useState({
    vendorId: '',
    voteheadCode: 'BOARDING_FOOD',
    expectedDeliveryDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    isStockOrder: true,
    description: '',
    quantity: '10',
    unitPriceKes: '1000',
    vatRatePct: '16',
  });
  const [grnForm, setGrnForm] = useState<{ deliveryNoteRef: string; delivered: Record<string, string>; rejected: Record<string, string> }>({
    deliveryNoteRef: '',
    delivered: {},
    rejected: {},
  });
  const [invForm, setInvForm] = useState({
    etimsControlUnitNumber: '',
    etimsInvoiceNumber: '',
    subtotalKes: '',
    vatKes: '',
    withholdingTaxRatePct: '2',
  });
  const [payForm, setPayForm] = useState({ paymentMethod: 'EFT', paymentReference: '' });

  const canRequest = hasPermission('procurement.request');
  const canManage = hasPermission('procurement.manage');
  const canApprove = hasPermission('procurement.approve');
  const canReceive = hasPermission('procurement.receive');

  useEffect(() => {
    const sync = () => setTab(getTabFromSearch());
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  const switchTab = (next: ProcurementTab) => {
    setTab(next);
    navigate(next === 'lpos' ? '/app/procurement' : `/app/procurement?tab=${next}`);
  };

  const loadAll = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    try {
      const [sumRes, vRes, bRes, rRes, rfqRes, lpoRes, invRes] = await Promise.all([
        apiFetch<{ summary: Summary }>(`/v1/procurement/schools/${schoolId}/summary`),
        apiFetch<{ vendors: VendorRecord[] }>(`/v1/procurement/schools/${schoolId}/vendors`),
        apiFetch<{ budgets: BudgetView[] }>(`/v1/procurement/schools/${schoolId}/budgets`),
        apiFetch<{ requisitions: RequisitionRecord[] }>(`/v1/procurement/schools/${schoolId}/requisitions`),
        apiFetch<{ rfqs: RfqRecord[] }>(`/v1/procurement/schools/${schoolId}/rfqs`),
        apiFetch<{ lpos: LpoRecord[] }>(`/v1/procurement/schools/${schoolId}/lpos`),
        apiFetch<{ invoices: InvoiceRecord[] }>(`/v1/procurement/schools/${schoolId}/invoices`),
      ]);
      setSummary(sumRes.summary ?? null);
      setVendors(Array.isArray(vRes.vendors) ? vRes.vendors : []);
      setBudgets(Array.isArray(bRes.budgets) ? bRes.budgets : []);
      setRequisitions(Array.isArray(rRes.requisitions) ? rRes.requisitions : []);
      setRfqs(Array.isArray(rfqRes.rfqs) ? rfqRes.rfqs : []);
      setLpos(Array.isArray(lpoRes.lpos) ? lpoRes.lpos : []);
      setInvoices(Array.isArray(invRes.invoices) ? invRes.invoices : []);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load procurement data.');
    } finally {
      setLoading(false);
    }
  }, [schoolId, notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolId) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/procurement/schools/${schoolId}/vendors`, {
        method: 'POST',
        body: JSON.stringify({
          legalName: vendorForm.legalName,
          kraPin: vendorForm.kraPin.toUpperCase(),
          taxComplianceCertExpiry: vendorForm.taxComplianceCertExpiry,
          phone: vendorForm.phone || null,
          isEtimsRegistered: vendorForm.isEtimsRegistered,
          vatRegistered: vendorForm.vatRegistered,
          categories: [vendorForm.category],
        }),
      });
      notify('success', 'Supplier registered.');
      setShowVendorModal(false);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not register supplier.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolId) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/procurement/schools/${schoolId}/budgets`, {
        method: 'POST',
        body: JSON.stringify({
          academicYear: Number(budgetForm.academicYear),
          termLabel: budgetForm.termLabel,
          voteheadCode: budgetForm.voteheadCode.toUpperCase(),
          voteheadName: budgetForm.voteheadName,
          glExpenseAccountCode: budgetForm.glExpenseAccountCode,
          allocatedCents: Math.round((Number(budgetForm.allocatedKes) || 0) * 100),
        }),
      });
      notify('success', 'Votehead budget saved.');
      setShowBudgetModal(false);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not save budget.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateReq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolId) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/procurement/schools/${schoolId}/requisitions`, {
        method: 'POST',
        body: JSON.stringify({
          departmentCode: reqForm.departmentCode,
          voteheadCode: reqForm.voteheadCode,
          title: reqForm.title,
          justification: reqForm.justification,
          lines: [
            {
              description: reqForm.description || reqForm.title,
              unitOfMeasure: 'UNIT',
              quantity: Number(reqForm.quantity),
              estimatedUnitPriceCents: Math.round((Number(reqForm.unitPriceKes) || 0) * 100),
            },
          ],
        }),
      });
      notify('success', 'Requisition created.');
      setShowReqModal(false);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not create requisition.');
    } finally {
      setBusy(false);
    }
  };

  const handleReqAction = async (id: string, action: 'submit' | 'approve' | 'return' | 'reject') => {
    if (!schoolId) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/procurement/schools/${schoolId}/requisitions/${id}/${action}`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      notify('success', `Requisition ${action}ed.`);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleAwardBid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolId || !awardState) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/procurement/schools/${schoolId}/rfqs/${awardState.rfq.id}/award`, {
        method: 'POST',
        body: JSON.stringify({
          bidId: awardState.bid.id,
          awardJustification: awardJustification || null,
        }),
      });
      notify('success', 'RFQ awarded.');
      setAwardState(null);
      setAwardJustification('');
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not award RFQ.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateLpo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolId) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/procurement/schools/${schoolId}/lpos`, {
        method: 'POST',
        body: JSON.stringify({
          vendorId: lpoForm.vendorId,
          voteheadCode: lpoForm.voteheadCode,
          expectedDeliveryDate: lpoForm.expectedDeliveryDate,
          isStockOrder: lpoForm.isStockOrder,
          expenseAccountCode: '5410',
          lines: [
            {
              description: lpoForm.description,
              unitOfMeasure: 'UNIT',
              quantityOrdered: Number(lpoForm.quantity),
              unitPriceCents: Math.round((Number(lpoForm.unitPriceKes) || 0) * 100),
              vatRatePct: Number(lpoForm.vatRatePct),
            },
          ],
        }),
      });
      notify('success', 'Draft LPO created.');
      setShowLpoModal(false);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not create LPO.');
    } finally {
      setBusy(false);
    }
  };

  const handleLpoAction = async (id: string, action: 'submit' | 'approve' | 'return' | 'issue') => {
    if (!schoolId) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/procurement/schools/${schoolId}/lpos/${id}/${action}`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      notify('success', `LPO updated (${action}).`);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'LPO action blocked.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadLpoPdf = async (lpo: LpoRecord) => {
    if (!schoolId) return;
    try {
      const { blob, filename } = await apiFetchBlob(`/v1/procurement/schools/${schoolId}/lpos/${lpo.id}/document.pdf`);
      downloadBlob(blob, filename ?? `${lpo.lpoNumber}.pdf`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not download LPO PDF.');
    }
  };

  const handleCreateGrn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolId || !grnLpo) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/procurement/schools/${schoolId}/grns`, {
        method: 'POST',
        body: JSON.stringify({
          lpoId: grnLpo.id,
          deliveryNoteRef: grnForm.deliveryNoteRef,
          lines: (grnLpo.lines ?? []).map((l) => ({
            lpoLineId: l.id,
            quantityDelivered: Number(grnForm.delivered[l.id] ?? 0),
            quantityRejected: Number(grnForm.rejected[l.id] ?? 0),
          })),
        }),
      });
      notify('success', 'GRN recorded. Accepted stock queued for Inventory WAC receipt.');
      setGrnLpo(null);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not record GRN.');
    } finally {
      setBusy(false);
    }
  };

  const handleMatchInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolId || !matchLpo) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/procurement/schools/${schoolId}/invoices/match`, {
        method: 'POST',
        body: JSON.stringify({
          lpoId: matchLpo.id,
          etimsControlUnitNumber: invForm.etimsControlUnitNumber,
          etimsInvoiceNumber: invForm.etimsInvoiceNumber,
          subtotalCents: Math.round((Number(invForm.subtotalKes) || 0) * 100),
          vatCents: Math.round((Number(invForm.vatKes) || 0) * 100),
          withholdingTaxRatePct: Number(invForm.withholdingTaxRatePct) as 0 | 2 | 3 | 5,
          toleranceCents: 0,
          lines: [],
        }),
      });
      notify('success', 'eTIMS invoice passed 3-way match and posted to GL 2210/2220.');
      setMatchLpo(null);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Three-way match failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePayInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolId || !payInvoiceModal) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/procurement/schools/${schoolId}/invoices/${payInvoiceModal.id}/schedule-payment`, {
        method: 'POST',
        body: JSON.stringify(payForm),
      });
      notify('success', 'Vendor payout confirmed and GL 2210/1110 journal posted.');
      setPayInvoiceModal(null);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not confirm payment.');
    } finally {
      setBusy(false);
    }
  };

  const previewSubCents = Math.round((Number(invForm.subtotalKes) || 0) * 100);
  const previewVatCents = Math.round((Number(invForm.vatKes) || 0) * 100);
  const previewWhtRate = Number(invForm.withholdingTaxRatePct) || 0;
  const previewWhtCents = Math.round((previewSubCents * previewWhtRate) / 100);
  const previewNetCents = Math.max(0, previewSubCents + previewVatCents - previewWhtCents);

  const tabs: Array<{ id: ProcurementTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'lpos', label: 'LPOs & Receiving', icon: FileCheck2 },
    { id: 'requisitions', label: 'Requisitions', icon: ClipboardList },
    { id: 'rfqs', label: 'RFQs & Bids', icon: FileSpreadsheet },
    { id: 'vendors', label: 'Suppliers (KYC)', icon: Building2 },
    { id: 'budgets', label: 'Votehead Budgets', icon: Wallet },
    { id: 'invoices', label: 'eTIMS Invoices', icon: Receipt },
  ];

  return (
    <AppShell
      title="Procurement"
      breadcrumb="Operations / Procurement"
      actions={
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => void loadAll()} className={BTN_OUTLINE}>
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {canManage && (
            <button type="button" onClick={() => setShowLpoModal(true)} className={BTN_PRIMARY}>
              <Plus className="w-4 h-4" />
              New LPO
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-6">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Votehead budget encumbrances, multi-quote RFQs (KES 50,000 threshold), maker-checker LPOs with QR verification, Goods Received Notes, and KRA eTIMS three-way matching.
        </p>

        {/* KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <MetricCard label="Available Budget" value={fmtKes(summary?.totalAvailableCents ?? 0)} />
          <MetricCard label="Committed Encumbrance" value={fmtKes(summary?.totalEncumberedCents ?? 0)} />
          <MetricCard label="Active LPOs" value={String(summary?.activeLposCount ?? 0)} />
          <MetricCard
            label="Pending Invoices"
            value={String(summary?.pendingInvoicesCount ?? 0)}
            warn={(summary?.expiredTccVendorsCount ?? 0) > 0 ? `${summary?.expiredTccVendorsCount} supplier TCC expired` : undefined}
          />
        </div>

        {/* Tab Bar */}
        <div className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => switchTab(t.id)}
                className={`px-3.5 py-2.5 text-sm font-medium inline-flex items-center gap-2 border-b-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]/40 ${
                  active
                    ? 'border-[#228B22] text-[#1B6E1B] dark:text-[#4ade80]'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
              </button>
            );
          })}
        </div>

        {loading ? (
          <div className="py-16 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin text-[#228B22]" />
            Loading procurement records...
          </div>
        ) : (
          <>
            {tab === 'lpos' && (
              <div className="space-y-4">
                {lpos.map((lpo) => (
                  <div key={lpo.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-sm font-semibold text-slate-900 dark:text-white">{lpo.lpoNumber} · {lpo.status.replace(/_/g, ' ')}</p>
                        <p className="text-sm text-slate-700 dark:text-slate-300 mt-0.5">{lpo.vendorName} <span className="font-mono text-xs text-slate-500">({lpo.vendorKraPin})</span></p>
                        <p className="text-xs text-slate-500">Votehead: {lpo.voteheadCode} · Delivery due: {lpo.expectedDeliveryDate} · Total: <span className="font-mono tabular-nums font-medium">{fmtKes(lpo.totalCents)}</span></p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button type="button" onClick={() => void handleDownloadLpoPdf(lpo)} className={BTN_OUTLINE}>
                          <Download className="w-4 h-4" />
                          PDF
                        </button>
                        {lpo.verificationHash && (
                          <button type="button" onClick={() => navigate(`/verify-lpo/${lpo.verificationHash!.slice(0, 24)}`)} className={BTN_OUTLINE}>
                            <ExternalLink className="w-4 h-4" />
                            Verify
                          </button>
                        )}
                        {['DRAFT', 'RETURNED'].includes(lpo.status) && canManage && (
                          <button type="button" onClick={() => void handleLpoAction(lpo.id, 'submit')} className={BTN_PRIMARY}>Submit</button>
                        )}
                        {lpo.status === 'SUBMITTED' && canApprove && lpo.createdByUserId !== user?.id && (
                          <>
                            <button type="button" onClick={() => void handleLpoAction(lpo.id, 'return')} className={BTN_OUTLINE}>Return</button>
                            <button type="button" onClick={() => void handleLpoAction(lpo.id, 'approve')} className={BTN_PRIMARY}>Approve & Encumber</button>
                          </>
                        )}
                        {lpo.status === 'APPROVED' && canManage && (
                          <button type="button" onClick={() => void handleLpoAction(lpo.id, 'issue')} className={BTN_PRIMARY}>Issue to Vendor</button>
                        )}
                        {['APPROVED', 'ISSUED_TO_VENDOR', 'PARTIALLY_DELIVERED'].includes(lpo.status) && canReceive && (
                          <button
                            type="button"
                            onClick={() => {
                              const del: Record<string, string> = {};
                              const rej: Record<string, string> = {};
                              (lpo.lines ?? []).forEach((ln) => {
                                del[ln.id] = String(Math.max(0, ln.quantityOrdered - ln.quantityDelivered));
                                rej[ln.id] = '0';
                              });
                              setGrnForm({ deliveryNoteRef: '', delivered: del, rejected: rej });
                              setGrnLpo(lpo);
                            }}
                            className={BTN_PRIMARY}
                          >
                            Record GRN
                          </button>
                        )}
                        {['PARTIALLY_DELIVERED', 'FULLY_DELIVERED'].includes(lpo.status) && canApprove && (
                          <button
                            type="button"
                            onClick={() => {
                              setInvForm({
                                etimsControlUnitNumber: '',
                                etimsInvoiceNumber: '',
                                subtotalKes: (lpo.subtotalCents / 100).toFixed(2),
                                vatKes: (lpo.vatCents / 100).toFixed(2),
                                withholdingTaxRatePct: '2',
                              });
                              setMatchLpo(lpo);
                            }}
                            className={BTN_OUTLINE}
                          >
                            Match eTIMS Invoice
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="border-t border-slate-100 dark:border-slate-800 pt-2 text-xs text-slate-600 dark:text-slate-400">
                      {(lpo.lines ?? []).map((ln) => (
                        <div key={ln.id} className="flex justify-between gap-2 py-0.5">
                          <span>{ln.description}</span>
                          <span className="font-mono tabular-nums">{ln.quantityDelivered}/{ln.quantityOrdered} {ln.unitOfMeasure} · {fmtKes(ln.lineTotalCents)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {tab === 'requisitions' && (
              <div className="space-y-4">
                {canRequest && (
                  <div className="flex justify-end">
                    <button type="button" onClick={() => setShowReqModal(true)} className={BTN_PRIMARY}>
                      <Plus className="w-4 h-4" />
                      New Requisition
                    </button>
                  </div>
                )}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                      <tr>
                        <th className="px-4 py-3">Req #</th>
                        <th className="px-4 py-3">Title & Department</th>
                        <th className="px-4 py-3">Votehead</th>
                        <th className="px-4 py-3 text-right">Estimate</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {requisitions.map((r) => (
                        <tr key={r.id}>
                          <td className="px-4 py-3 font-mono">{r.requisitionNumber}</td>
                          <td className="px-4 py-3">
                            <p className="font-medium">{r.title}</p>
                            <p className="text-xs text-slate-500">{r.departmentCode}</p>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs">{r.voteheadCode}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">{fmtKes(r.estimatedTotalCents)}</td>
                          <td className="px-4 py-3 text-xs font-medium">{r.status}</td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex gap-2">
                              {['DRAFT', 'RETURNED'].includes(r.status) && canRequest && (
                                <button type="button" onClick={() => void handleReqAction(r.id, 'submit')} className="h-8 px-2.5 rounded-md bg-[#228B22] text-white text-xs font-medium">Submit</button>
                              )}
                              {r.status === 'SUBMITTED' && canApprove && (
                                <>
                                  <button type="button" onClick={() => void handleReqAction(r.id, 'approve')} className="h-8 px-2.5 rounded-md bg-[#228B22] text-white text-xs font-medium">Approve</button>
                                  <button type="button" onClick={() => void handleReqAction(r.id, 'return')} className="h-8 px-2.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium">Return</button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {tab === 'rfqs' && (
              <div className="space-y-4">
                {rfqs.map((rfq) => (
                  <div key={rfq.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-mono text-sm font-semibold">{rfq.rfqNumber} · {rfq.status}</p>
                        <p className="text-sm font-medium">{rfq.title}</p>
                        <p className="text-xs text-slate-500">Min quotes: {rfq.minBidsRequired} · Closing: {rfq.closingDate} · Estimate: {fmtKes(rfq.estimatedTotalCents)}</p>
                      </div>
                    </div>
                    <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50/70 dark:bg-slate-950/40 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                          <tr>
                            <th className="px-3 py-2">Supplier</th>
                            <th className="px-3 py-2">Quote Ref</th>
                            <th className="px-3 py-2 text-right">Total Quoted</th>
                            <th className="px-3 py-2 text-right">Lead Days</th>
                            <th className="px-3 py-2 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {(rfq.bids ?? []).map((bid) => (
                            <tr key={bid.id}>
                              <td className="px-3 py-2 font-medium">
                                {bid.vendorName}
                                {rfq.lowestBidId === bid.id && <span className="ml-2 text-[#1B6E1B] dark:text-[#4ade80]">(Lowest)</span>}
                              </td>
                              <td className="px-3 py-2 font-mono">{bid.quotationRef}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtKes(bid.quotedTotalCents)}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">{bid.deliveryLeadDays}d</td>
                              <td className="px-3 py-2 text-right">
                                {rfq.awardedBidId === bid.id ? (
                                  <span className="font-semibold text-[#1B6E1B] dark:text-[#4ade80]">Awarded</span>
                                ) : rfq.status !== 'AWARDED' && canApprove ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setAwardJustification('');
                                      setAwardState({ rfq, bid });
                                    }}
                                    className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                                  >
                                    Select Winner
                                  </button>
                                ) : null}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {tab === 'vendors' && (
              <div className="space-y-4">
                {canManage && (
                  <div className="flex justify-end">
                    <button type="button" onClick={() => setShowVendorModal(true)} className={BTN_PRIMARY}>
                      <Plus className="w-4 h-4" />
                      Register Supplier
                    </button>
                  </div>
                )}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                      <tr>
                        <th className="px-4 py-3">Supplier</th>
                        <th className="px-4 py-3">KRA PIN</th>
                        <th className="px-4 py-3">eTIMS / VAT</th>
                        <th className="px-4 py-3">KRA TCC Expiry</th>
                        <th className="px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {vendors.map((v) => (
                        <tr key={v.id}>
                          <td className="px-4 py-3">
                            <p className="font-medium">{v.legalName}</p>
                            <p className="text-xs text-slate-500">{v.vendorCode} · {v.categories.join(', ')}</p>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs">{v.kraPin}</td>
                          <td className="px-4 py-3 text-xs">{v.isEtimsRegistered ? 'eTIMS Yes' : 'No eTIMS'} · {v.vatRegistered ? 'VAT' : 'Non-VAT'}</td>
                          <td className={`px-4 py-3 font-mono text-xs ${v.isTccExpired ? 'text-rose-600 dark:text-rose-400 font-semibold' : v.isTccExpiringSoon ? 'text-amber-600 dark:text-amber-400' : ''}`}>
                            {v.taxComplianceCertExpiry}
                            {v.isTccExpired && <span className="ml-1.5 inline-flex items-center gap-1 font-sans"><AlertTriangle className="w-3.5 h-3.5" />Expired</span>}
                          </td>
                          <td className="px-4 py-3 text-xs font-medium">{v.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {tab === 'budgets' && (
              <div className="space-y-4">
                {canApprove && (
                  <div className="flex justify-end">
                    <button type="button" onClick={() => setShowBudgetModal(true)} className={BTN_PRIMARY}>
                      <Plus className="w-4 h-4" />
                      Set Votehead Budget
                    </button>
                  </div>
                )}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {budgets.map((b) => (
                    <div key={b.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-mono text-slate-500">{b.voteheadCode} · {b.termLabel} {b.academicYear} · GL {b.glExpenseAccountCode}</p>
                          <h3 className="text-sm font-semibold">{b.voteheadName}</h3>
                        </div>
                        <span className="text-xs font-mono tabular-nums font-medium">{b.utilizationPct}%</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div className="h-full bg-[#228B22]" style={{ width: `${Math.min(100, b.utilizationPct)}%` }} />
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                        <div><p className="text-slate-500">Allocated</p><p className="font-mono tabular-nums font-medium">{fmtKes(b.allocatedCents)}</p></div>
                        <div><p className="text-slate-500">Encumbered</p><p className="font-mono tabular-nums font-medium text-amber-600 dark:text-amber-400">{fmtKes(b.encumberedCents)}</p></div>
                        <div><p className="text-slate-500">Spent</p><p className="font-mono tabular-nums font-medium">{fmtKes(b.spentCents)}</p></div>
                        <div><p className="text-slate-500">Available</p><p className="font-mono tabular-nums font-semibold text-[#1B6E1B] dark:text-[#4ade80]">{fmtKes(b.availableCents)}</p></div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === 'invoices' && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                    <tr>
                      <th className="px-4 py-3">eTIMS Ref</th>
                      <th className="px-4 py-3">Supplier / LPO</th>
                      <th className="px-4 py-3 text-right">Gross</th>
                      <th className="px-4 py-3 text-right">WHT</th>
                      <th className="px-4 py-3 text-right">Net Payable</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {invoices.length === 0 ? (
                      <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-500">No supplier eTIMS invoices matched yet.</td></tr>
                    ) : invoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="px-4 py-3">
                          <p className="font-mono text-xs font-medium">{inv.etimsInvoiceNumber}</p>
                          <p className="font-mono text-[11px] text-slate-500">CU: {inv.etimsControlUnitNumber}</p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-xs">{inv.vendorName}</p>
                          <p className="font-mono text-[11px] text-slate-500">{inv.lpoNumber}</p>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">{fmtKes(inv.grossTotalCents)}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-slate-500">{inv.withholdingTaxRatePct}% ({fmtKes(inv.withholdingTaxCents)})</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-xs font-semibold">{fmtKes(inv.netPayableCents)}</td>
                        <td className="px-4 py-3 text-xs font-medium">{inv.status}</td>
                        <td className="px-4 py-3 text-right">
                          {inv.status !== 'PAID' && canApprove && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayForm({ paymentMethod: 'EFT', paymentReference: '' });
                                setPayInvoiceModal(inv);
                              }}
                              className="h-8 px-2.5 rounded-md bg-[#228B22] text-white text-xs font-medium"
                            >
                              Record Payout
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>

      {/* Modals */}
      {showVendorModal && (
        <Modal title="Register Supplier (KRA KYC)" onClose={() => setShowVendorModal(false)}>
          <form onSubmit={(e) => void handleCreateVendor(e)} className="space-y-3">
            <Field label="Legal Name"><input required className={INPUT_CLS} value={vendorForm.legalName} onChange={(e) => setVendorForm({ ...vendorForm, legalName: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="KRA PIN (11 chars)"><input required className={INPUT_CLS} value={vendorForm.kraPin} onChange={(e) => setVendorForm({ ...vendorForm, kraPin: e.target.value.toUpperCase() })} placeholder="P051234567A" /></Field>
              <Field label="TCC Expiry Date"><input required type="date" className={INPUT_CLS} value={vendorForm.taxComplianceCertExpiry} onChange={(e) => setVendorForm({ ...vendorForm, taxComplianceCertExpiry: e.target.value })} /></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Phone"><input className={INPUT_CLS} value={vendorForm.phone} onChange={(e) => setVendorForm({ ...vendorForm, phone: e.target.value })} /></Field>
              <Field label="Category">
                <select className={INPUT_CLS} value={vendorForm.category} onChange={(e) => setVendorForm({ ...vendorForm, category: e.target.value })}>
                  <option value="CATERING">Catering</option>
                  <option value="STATIONERY">Stationery</option>
                  <option value="LAB_SUPPLIES">Lab Supplies</option>
                  <option value="ICT">ICT</option>
                  <option value="CONSTRUCTION">Construction</option>
                  <option value="TRANSPORT_MAINTENANCE">Transport Maintenance</option>
                </select>
              </Field>
            </div>
            <div className="flex items-center gap-6 text-xs">
              <label className="inline-flex items-center gap-2"><input type="checkbox" checked={vendorForm.isEtimsRegistered} onChange={(e) => setVendorForm({ ...vendorForm, isEtimsRegistered: e.target.checked })} /> eTIMS Registered</label>
              <label className="inline-flex items-center gap-2"><input type="checkbox" checked={vendorForm.vatRegistered} onChange={(e) => setVendorForm({ ...vendorForm, vatRegistered: e.target.checked })} /> VAT Registered</label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowVendorModal(false)} className={BTN_OUTLINE}>Cancel</button>
              <button type="submit" disabled={busy} className={BTN_PRIMARY}>Save Supplier</button>
            </div>
          </form>
        </Modal>
      )}

      {showBudgetModal && (
        <Modal title="Set Votehead Budget" onClose={() => setShowBudgetModal(false)}>
          <form onSubmit={(e) => void handleCreateBudget(e)} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Votehead Code"><input required className={INPUT_CLS} value={budgetForm.voteheadCode} onChange={(e) => setBudgetForm({ ...budgetForm, voteheadCode: e.target.value.toUpperCase() })} placeholder="ICT_INFRA" /></Field>
              <Field label="GL Expense Code"><input required className={INPUT_CLS} value={budgetForm.glExpenseAccountCode} onChange={(e) => setBudgetForm({ ...budgetForm, glExpenseAccountCode: e.target.value })} /></Field>
            </div>
            <Field label="Votehead Name"><input required className={INPUT_CLS} value={budgetForm.voteheadName} onChange={(e) => setBudgetForm({ ...budgetForm, voteheadName: e.target.value })} /></Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Year"><input type="number" className={INPUT_CLS} value={budgetForm.academicYear} onChange={(e) => setBudgetForm({ ...budgetForm, academicYear: e.target.value })} /></Field>
              <Field label="Term"><input className={INPUT_CLS} value={budgetForm.termLabel} onChange={(e) => setBudgetForm({ ...budgetForm, termLabel: e.target.value })} /></Field>
              <Field label="Allocated (KES)"><input required type="number" className={INPUT_CLS} value={budgetForm.allocatedKes} onChange={(e) => setBudgetForm({ ...budgetForm, allocatedKes: e.target.value })} /></Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowBudgetModal(false)} className={BTN_OUTLINE}>Cancel</button>
              <button type="submit" disabled={busy} className={BTN_PRIMARY}>Save Budget</button>
            </div>
          </form>
        </Modal>
      )}

      {showReqModal && (
        <Modal title="New Purchase Requisition" onClose={() => setShowReqModal(false)}>
          <form onSubmit={(e) => void handleCreateReq(e)} className="space-y-3">
            <Field label="Title"><input required className={INPUT_CLS} value={reqForm.title} onChange={(e) => setReqForm({ ...reqForm, title: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Department"><input required className={INPUT_CLS} value={reqForm.departmentCode} onChange={(e) => setReqForm({ ...reqForm, departmentCode: e.target.value.toUpperCase() })} /></Field>
              <Field label="Votehead"><input required className={INPUT_CLS} value={reqForm.voteheadCode} onChange={(e) => setReqForm({ ...reqForm, voteheadCode: e.target.value.toUpperCase() })} /></Field>
            </div>
            <Field label="Justification"><input required className={INPUT_CLS} value={reqForm.justification} onChange={(e) => setReqForm({ ...reqForm, justification: e.target.value })} /></Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Line Item"><input className={INPUT_CLS} value={reqForm.description} onChange={(e) => setReqForm({ ...reqForm, description: e.target.value })} /></Field>
              <Field label="Qty"><input type="number" className={INPUT_CLS} value={reqForm.quantity} onChange={(e) => setReqForm({ ...reqForm, quantity: e.target.value })} /></Field>
              <Field label="Est. Unit KES"><input type="number" className={INPUT_CLS} value={reqForm.unitPriceKes} onChange={(e) => setReqForm({ ...reqForm, unitPriceKes: e.target.value })} /></Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowReqModal(false)} className={BTN_OUTLINE}>Cancel</button>
              <button type="submit" disabled={busy} className={BTN_PRIMARY}>Create Requisition</button>
            </div>
          </form>
        </Modal>
      )}

      {showLpoModal && (
        <Modal title="Create Draft LPO" onClose={() => setShowLpoModal(false)}>
          <form onSubmit={(e) => void handleCreateLpo(e)} className="space-y-3">
            <Field label="Supplier">
              <select required className={INPUT_CLS} value={lpoForm.vendorId} onChange={(e) => setLpoForm({ ...lpoForm, vendorId: e.target.value })}>
                <option value="">Select supplier</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.legalName} {v.isTccExpired ? '(TCC EXPIRED)' : ''}
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Votehead">
                <select className={INPUT_CLS} value={lpoForm.voteheadCode} onChange={(e) => setLpoForm({ ...lpoForm, voteheadCode: e.target.value })}>
                  {budgets.map((b) => <option key={b.id} value={b.voteheadCode}>{b.voteheadCode} (Avail {fmtKes(b.availableCents)})</option>)}
                </select>
              </Field>
              <Field label="Delivery Due"><input type="date" className={INPUT_CLS} value={lpoForm.expectedDeliveryDate} onChange={(e) => setLpoForm({ ...lpoForm, expectedDeliveryDate: e.target.value })} /></Field>
            </div>
            <Field label="Line Description"><input required className={INPUT_CLS} value={lpoForm.description} onChange={(e) => setLpoForm({ ...lpoForm, description: e.target.value })} /></Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Quantity"><input required type="number" className={INPUT_CLS} value={lpoForm.quantity} onChange={(e) => setLpoForm({ ...lpoForm, quantity: e.target.value })} /></Field>
              <Field label="Unit Price (KES)"><input required type="number" step="0.01" className={INPUT_CLS} value={lpoForm.unitPriceKes} onChange={(e) => setLpoForm({ ...lpoForm, unitPriceKes: e.target.value })} /></Field>
              <Field label="VAT %"><select className={INPUT_CLS} value={lpoForm.vatRatePct} onChange={(e) => setLpoForm({ ...lpoForm, vatRatePct: e.target.value })}><option value="16">16%</option><option value="0">0%</option></select></Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowLpoModal(false)} className={BTN_OUTLINE}>Cancel</button>
              <button type="submit" disabled={busy} className={BTN_PRIMARY}>Save Draft LPO</button>
            </div>
          </form>
        </Modal>
      )}

      {awardState && (
        <Modal title={`Award ${awardState.rfq.rfqNumber} to ${awardState.bid.vendorName}`} onClose={() => setAwardState(null)}>
          <form onSubmit={(e) => void handleAwardBid(e)} className="space-y-3">
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Quoted total: <strong className="font-mono">{fmtKes(awardState.bid.quotedTotalCents)}</strong>
              {awardState.rfq.lowestBidId !== awardState.bid.id && ' (Non-lowest bidder — BoM audit justification required)'}
            </p>
            <Field label="Award Justification">
              <textarea
                rows={3}
                required={awardState.rfq.lowestBidId !== awardState.bid.id}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-sm"
                value={awardJustification}
                onChange={(e) => setAwardJustification(e.target.value)}
                placeholder="Document technical compliance, warranty, or TCC status rationale."
              />
            </Field>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAwardState(null)} className={BTN_OUTLINE}>Cancel</button>
              <button type="submit" disabled={busy} className={BTN_PRIMARY}>Confirm Award</button>
            </div>
          </form>
        </Modal>
      )}

      {grnLpo && (
        <Modal title={`Record GRN — ${grnLpo.lpoNumber}`} onClose={() => setGrnLpo(null)}>
          <form onSubmit={(e) => void handleCreateGrn(e)} className="space-y-3">
            <Field label="Supplier Delivery Note Ref"><input required className={INPUT_CLS} value={grnForm.deliveryNoteRef} onChange={(e) => setGrnForm({ ...grnForm, deliveryNoteRef: e.target.value })} placeholder="DN-8841" /></Field>
            {(grnLpo.lines ?? []).map((ln) => (
              <div key={ln.id} className="grid grid-cols-3 gap-2 items-center text-xs">
                <span className="col-span-1 font-medium">{ln.description}</span>
                <Field label="Delivered"><input type="number" min="0" className={INPUT_CLS} value={grnForm.delivered[ln.id] ?? ''} onChange={(e) => setGrnForm({ ...grnForm, delivered: { ...grnForm.delivered, [ln.id]: e.target.value } })} /></Field>
                <Field label="Rejected"><input type="number" min="0" className={INPUT_CLS} value={grnForm.rejected[ln.id] ?? '0'} onChange={(e) => setGrnForm({ ...grnForm, rejected: { ...grnForm.rejected, [ln.id]: e.target.value } })} /></Field>
              </div>
            ))}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setGrnLpo(null)} className={BTN_OUTLINE}>Cancel</button>
              <button type="submit" disabled={busy} className={BTN_PRIMARY}>Accept Goods (GRN)</button>
            </div>
          </form>
        </Modal>
      )}

      {matchLpo && (
        <Modal title={`KRA eTIMS Three-Way Match — ${matchLpo.lpoNumber}`} onClose={() => setMatchLpo(null)}>
          <form onSubmit={(e) => void handleMatchInvoice(e)} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="eTIMS Control Unit #"><input required className={INPUT_CLS} value={invForm.etimsControlUnitNumber} onChange={(e) => setInvForm({ ...invForm, etimsControlUnitNumber: e.target.value })} placeholder="KRACU0100029384" /></Field>
              <Field label="eTIMS Invoice #"><input required className={INPUT_CLS} value={invForm.etimsInvoiceNumber} onChange={(e) => setInvForm({ ...invForm, etimsInvoiceNumber: e.target.value })} placeholder="INV-2026-0092" /></Field>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Subtotal (KES)"><input required type="number" step="0.01" className={INPUT_CLS} value={invForm.subtotalKes} onChange={(e) => setInvForm({ ...invForm, subtotalKes: e.target.value })} /></Field>
              <Field label="VAT (KES)"><input required type="number" step="0.01" className={INPUT_CLS} value={invForm.vatKes} onChange={(e) => setInvForm({ ...invForm, vatKes: e.target.value })} /></Field>
              <Field label="WHT Rate">
                <select className={INPUT_CLS} value={invForm.withholdingTaxRatePct} onChange={(e) => setInvForm({ ...invForm, withholdingTaxRatePct: e.target.value })}>
                  <option value="0">0% Exempt</option>
                  <option value="2">2% WHT VAT</option>
                  <option value="3">3% Works/Goods</option>
                  <option value="5">5% Consultancy</option>
                </select>
              </Field>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between text-xs">
              <span>WHT Withheld: <strong className="font-mono">{fmtKes(previewWhtCents)}</strong></span>
              <span>Net Payable to Vendor: <strong className="font-mono text-[#1B6E1B] dark:text-[#4ade80]">{fmtKes(previewNetCents)}</strong></span>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setMatchLpo(null)} className={BTN_OUTLINE}>Cancel</button>
              <button type="submit" disabled={busy} className={BTN_PRIMARY}>Match & Post to GL</button>
            </div>
          </form>
        </Modal>
      )}

      {payInvoiceModal && (
        <Modal title={`Confirm Vendor Payout — ${payInvoiceModal.etimsInvoiceNumber}`} onClose={() => setPayInvoiceModal(null)}>
          <form onSubmit={(e) => void handlePayInvoice(e)} className="space-y-3">
            <p className="text-xs text-slate-500">Net Payable: <strong className="font-mono">{fmtKes(payInvoiceModal.netPayableCents)}</strong></p>
            <Field label="Payment Method">
              <select className={INPUT_CLS} value={payForm.paymentMethod} onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value })}>
                <option value="EFT">Bank EFT / RTGS</option>
                <option value="MPESA_B2B">M-Pesa B2B</option>
              </select>
            </Field>
            <Field label="Bank / M-Pesa Reference"><input required className={INPUT_CLS} value={payForm.paymentReference} onChange={(e) => setPayForm({ ...payForm, paymentReference: e.target.value })} placeholder="EFT-2026-99104" /></Field>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayInvoiceModal(null)} className={BTN_OUTLINE}>Cancel</button>
              <button type="submit" disabled={busy} className={BTN_PRIMARY}>Confirm Paid</button>
            </div>
          </form>
        </Modal>
      )}
    </AppShell>
  );
}

function MetricCard({ label, value, warn }: { label: string; value: string; warn?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
      <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">{value}</p>
      {warn && <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">{warn}</p>}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{label}</span>
      {children}
    </label>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">{title}</h2>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500">
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
