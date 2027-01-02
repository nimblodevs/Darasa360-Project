import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Banknote,
  Boxes,
  Building2,
  ClipboardCheck,
  ClipboardList,
  FileSignature,
  FileText,
  Landmark,
  Receipt,
  ScrollText,
  ShieldCheck,
  ShoppingCart,
  Wallet,
  Warehouse,
} from 'lucide-react';
import type { AuditLogRecord } from '@shared/types.ts';
import { apiFetch } from '../../lib/api.ts';
import { useAuth } from '../../lib/authContext.tsx';
import { useRouter } from '../../lib/router.tsx';
import { PAGE_HEADER_PRIMARY_BTN, PAGE_HEADER_SECONDARY_BTN, PageHeader } from '../PageHeader.tsx';
import {
  ActionListPanel,
  KpiStrip,
  QuickModuleGrid,
  formatKes,
  formatKesCents,
  formatShortDate,
  formatShortTime,
  getEntityInitials,
  getGreeting,
  humanizeLabel,
  type DashboardActionRow,
  type DashboardKpi,
} from './RoleDashboardParts.tsx';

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
}

interface PromissorySummary {
  totalNotes: number;
  pendingCount: number;
  overdueCount: number;
  honouredCount: number;
  totalPromisedPendingCents: number;
}

interface PromissoryNoteRow {
  id: string;
  noteNumber: string;
  studentName: string | null;
  parentName: string;
  amountPromisedCents: number;
  amountPaidCents: number;
  promisedPaymentDate: string;
  status: string;
}

interface ProcurementSummary {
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

interface RequisitionRow {
  id: string;
  requisitionNumber: string;
  title: string;
  departmentCode: string;
  estimatedTotalCents: number;
  status: string;
  createdAt: string;
}

interface LpoRow {
  id: string;
  lpoNumber: string;
  vendorName?: string;
  totalAmountCents?: number;
  status: string;
  createdAt?: string;
}

interface BalanceRow {
  itemId?: string;
  itemName?: string;
  sku?: string;
  storeName?: string;
  quantityOnHand?: number;
  reorderLevel?: number;
  isLowStock?: boolean;
}

interface TransferRow {
  id: string;
  transferNumber?: string;
  status: string;
  fromStoreName?: string;
  toStoreName?: string;
  createdAt?: string;
}

interface StocktakeRow {
  id: string;
  stocktakeNumber?: string;
  storeName?: string;
  status: string;
  createdAt?: string;
}

function getFirstName(fullName?: string | null): string {
  const raw = (fullName ?? '').trim();
  return raw ? raw.split(/\s+/)[0] : 'there';
}

export function BursarDashboard({ logoUrl }: { logoUrl?: string | null }) {
  const { user, activeContext } = useAuth();
  const { navigate } = useRouter();
  const schoolId = activeContext?.schoolId ?? null;
  const entityName = activeContext?.schoolName ?? activeContext?.organizationName ?? 'Darasa360°';

  const [loading, setLoading] = useState(true);
  const [finance, setFinance] = useState<FinanceOverview | null>(null);
  const [promissory, setPromissory] = useState<{ summary: PromissorySummary; notes: PromissoryNoteRow[] } | null>(null);
  const [procurement, setProcurement] = useState<ProcurementSummary | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!schoolId) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const [finRes, promRes, procRes] = await Promise.all([
          apiFetch<FinanceOverview>('/v1/finance/reports/overview').catch(() => null),
          apiFetch<{ summary: PromissorySummary; notes: PromissoryNoteRow[] }>(
            `/v1/finance/promissory-notes/schools/${schoolId}`
          ).catch(() => null),
          apiFetch<{ summary: ProcurementSummary }>(`/v1/procurement/schools/${schoolId}/summary`).catch(
            () => null
          ),
        ]);
        if (cancelled) return;
        setFinance(finRes);
        setPromissory(promRes);
        setProcurement(procRes?.summary ?? null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [schoolId]);

  const currency = finance?.currency ?? 'KES';
  const kpis: DashboardKpi[] = [
    {
      label: 'Total collected',
      value: finance ? formatKes(finance.totalCollected, currency) : loading ? null : '—',
      hint: finance ? `${finance.collectionRatePercent}% collection rate` : 'No fee data yet',
      path: '/app/finance/payments',
    },
    {
      label: 'Fee arrears',
      value: finance ? formatKes(finance.totalArrears, currency) : loading ? null : '—',
      hint: finance ? `${finance.totalInvoices} issued invoices` : 'Track outstanding balances',
      path: '/app/finance/invoices',
    },
    {
      label: 'Suspense queue',
      value: finance ? finance.unallocatedCount : loading ? null : '—',
      hint: finance
        ? `${formatKes(finance.unallocatedAmount, currency)} unallocated`
        : 'Unmatched bank/M-Pesa receipts',
      path: '/app/finance/suspense',
    },
    {
      label: 'Promissory notes',
      value: promissory ? promissory.summary.pendingCount + promissory.summary.overdueCount : loading ? null : '—',
      hint: promissory
        ? `${promissory.summary.overdueCount} overdue · ${formatKesCents(promissory.summary.totalPromisedPendingCents, currency)}`
        : 'Parent payment commitments',
      path: '/app/finance/promissory-notes',
    },
  ];

  const queueRows: DashboardActionRow[] = [];
  if (finance) {
    if (finance.unallocatedCount > 0) {
      queueRows.push({
        id: 'suspense',
        title: 'Allocate unmatched payments',
        meta: `Suspense queue · ${formatKes(finance.unallocatedAmount, currency)} awaiting student matching`,
        rightText: `${finance.unallocatedCount} items`,
        rightTone: 'warn',
        path: '/app/finance/suspense',
      });
    }
    if (finance.pendingApprovalsCount > 0) {
      queueRows.push({
        id: 'approvals',
        title: 'Review pending fee adjustments',
        meta: 'Bursaries, waivers, and reversal requests',
        rightText: `${finance.pendingApprovalsCount} pending`,
        rightTone: 'warn',
        path: '/app/finance/adjustments',
      });
    }
  }
  if (procurement && procurement.pendingRequisitionsCount > 0) {
    queueRows.push({
      id: 'req',
      title: 'Internal Purchase Requisitions awaiting action',
      meta: `Available votehead budget: ${formatKesCents(procurement.totalAvailableCents, currency)}`,
      rightText: `${procurement.pendingRequisitionsCount} pending`,
      rightTone: 'neutral',
      path: '/app/procurement?tab=requisitions',
    });
  }
  if (procurement && procurement.pendingInvoicesCount > 0) {
    queueRows.push({
      id: 'etims',
      title: 'eTIMS supplier invoices awaiting match/payment',
      meta: `${procurement.expiredTccVendorsCount} suppliers with expired TCC`,
      rightText: `${procurement.pendingInvoicesCount} open`,
      rightTone: procurement.expiredTccVendorsCount > 0 ? 'bad' : 'neutral',
      path: '/app/procurement?tab=invoices',
    });
  }

  const noteRows: DashboardActionRow[] = (promissory?.notes ?? [])
    .filter((n) => n.status === 'OVERDUE' || n.status === 'PENDING')
    .slice(0, 6)
    .map((n) => ({
      id: n.id,
      title: `${n.studentName || 'Learner'} · ${n.noteNumber}`,
      meta: `${n.parentName} · Due ${formatShortDate(n.promisedPaymentDate)}`,
      rightText: formatKesCents(Math.max(0, n.amountPromisedCents - n.amountPaidCents), currency),
      rightTone: n.status === 'OVERDUE' ? 'bad' : 'warn',
      path: '/app/finance/promissory-notes',
    }));

  return (
    <div className="space-y-6">
      <PageHeader
        logoUrl={logoUrl ?? undefined}
        logoAlt={entityName}
        initials={getEntityInitials(entityName)}
        mediaSize="lg"
        eyebrow={`${getGreeting()}, ${getFirstName(user?.fullName)} · Bursar overview`}
        title={entityName}
        meta={[
          'Bursar',
          activeContext?.campusName ?? 'School-wide',
          finance ? `${finance.collectionRatePercent}% fees collected` : undefined,
        ]}
        actions={
          <>
            <button type="button" onClick={() => navigate('/app/finance/payments')} className={PAGE_HEADER_PRIMARY_BTN}>
              <Receipt className="w-3.5 h-3.5" />
              <span>Record payment</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/app/finance/promissory-notes')}
              className={PAGE_HEADER_SECONDARY_BTN}
            >
              <FileSignature className="w-3.5 h-3.5" />
              <span>Promissory notes</span>
            </button>
          </>
        }
      />

      <KpiStrip items={kpis} loading={loading} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <ActionListPanel
          className="lg:col-span-7"
          title="Financial action queue"
          subtitle="High-priority reconciliation, approval, and procurement items."
          viewAllPath="/app/finance"
          rows={queueRows}
          loading={loading}
          emptyTitle="All queues are clear"
          emptyBody="No unallocated receipts, pending waivers, or open procurement invoices require attention right now."
          emptyActionLabel="Open Finance reports"
          emptyActionPath="/app/finance/reports"
        />
        <ActionListPanel
          className="lg:col-span-5"
          title="Upcoming & overdue promises"
          subtitle="Active parent promissory notes sorted by urgency."
          viewAllPath="/app/finance/promissory-notes"
          rows={noteRows}
          loading={loading}
          emptyTitle="No open promissory notes"
          emptyBody="Record a parent fee commitment when setting an agreed payment date."
          emptyActionLabel="Manage promissory notes"
          emptyActionPath="/app/finance/promissory-notes"
        />
      </div>

      <QuickModuleGrid
        title="Finance & accounting workspace"
        items={[
          { title: 'Invoices & Voteheads', description: 'Term billing, fee structures, and arrears tracking.', path: '/app/finance/invoices', icon: FileText },
          { title: 'Payments & Suspense', description: 'Cash/cheque receipts, allocations, and unmatched queue.', path: '/app/finance/payments', icon: Banknote },
          { title: 'Promissory Notes', description: 'Monitor pending, overdue, and honoured fee promises.', path: '/app/finance/promissory-notes', icon: FileSignature },
          { title: 'General Ledger', description: 'Chart of accounts, journals, and trial balance reports.', path: '/app/ledger', icon: Landmark },
          { title: 'Payroll', description: 'Prepare monthly runs, staff advances, and statutory returns.', path: '/app/payroll', icon: Wallet },
          { title: 'Procurement', description: 'Internal Purchase Requisitions, LPOs, and eTIMS matching.', path: '/app/procurement', icon: ShoppingCart },
        ]}
      />
    </div>
  );
}

export function ProcurementDashboard({ logoUrl }: { logoUrl?: string | null }) {
  const { user, activeContext } = useAuth();
  const { navigate } = useRouter();
  const schoolId = activeContext?.schoolId ?? null;
  const entityName = activeContext?.schoolName ?? activeContext?.organizationName ?? 'Darasa360°';

  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<ProcurementSummary | null>(null);
  const [requisitions, setRequisitions] = useState<RequisitionRow[]>([]);
  const [lpos, setLpos] = useState<LpoRow[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!schoolId) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const [sumRes, reqRes, lpoRes] = await Promise.all([
          apiFetch<{ summary: ProcurementSummary }>(`/v1/procurement/schools/${schoolId}/summary`).catch(() => null),
          apiFetch<{ requisitions: RequisitionRow[] }>(`/v1/procurement/schools/${schoolId}/requisitions`).catch(() => null),
          apiFetch<{ lpos: LpoRow[] }>(`/v1/procurement/schools/${schoolId}/lpos`).catch(() => null),
        ]);
        if (cancelled) return;
        setSummary(sumRes?.summary ?? null);
        setRequisitions(reqRes?.requisitions ?? []);
        setLpos(lpoRes?.lpos ?? []);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [schoolId]);

  const kpis: DashboardKpi[] = [
    {
      label: 'Available budget',
      value: summary ? formatKesCents(summary.totalAvailableCents) : loading ? null : '—',
      hint: summary ? `${formatKesCents(summary.totalAllocatedCents)} allocated` : 'Votehead budgets',
      path: '/app/procurement?tab=budgets',
    },
    {
      label: 'Purchase requisitions',
      value: summary ? summary.pendingRequisitionsCount : loading ? null : '—',
      hint: 'Pending Internal Purchase Requisitions',
      path: '/app/procurement?tab=requisitions',
    },
    {
      label: 'Active LPOs',
      value: summary ? summary.activeLposCount : loading ? null : '—',
      hint: summary ? `${summary.pendingApprovalLposCount} awaiting approval` : 'Local Purchase Orders',
      path: '/app/procurement?tab=lpos',
    },
    {
      label: 'Expired TCC suppliers',
      value: summary ? summary.expiredTccVendorsCount : loading ? null : '—',
      hint: summary ? `${summary.pendingInvoicesCount} pending eTIMS invoices` : 'Supplier KYC compliance',
      path: '/app/procurement?tab=vendors',
    },
  ];

  const reqRows: DashboardActionRow[] = requisitions.slice(0, 6).map((r) => ({
    id: r.id,
    title: `${r.requisitionNumber} · ${r.title}`,
    meta: `${r.departmentCode} · ${formatShortTime(r.createdAt)}`,
    rightText: formatKesCents(r.estimatedTotalCents),
    rightTone: r.status === 'APPROVED' ? 'good' : r.status === 'REJECTED' ? 'bad' : 'warn',
    path: '/app/procurement?tab=requisitions',
  }));

  const lpoRows: DashboardActionRow[] = lpos.slice(0, 6).map((l) => ({
    id: l.id,
    title: l.lpoNumber,
    meta: l.vendorName || humanizeLabel(l.status),
    rightText: typeof l.totalAmountCents === 'number' ? formatKesCents(l.totalAmountCents) : humanizeLabel(l.status),
    rightTone: l.status === 'ISSUED' || l.status === 'APPROVED' ? 'good' : 'warn',
    path: '/app/procurement?tab=lpos',
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        logoUrl={logoUrl ?? undefined}
        logoAlt={entityName}
        initials={getEntityInitials(entityName)}
        mediaSize="lg"
        eyebrow={`${getGreeting()}, ${getFirstName(user?.fullName)} · Procurement overview`}
        title={entityName}
        meta={['Procurement Officer', activeContext?.campusName ?? 'School-wide']}
        actions={
          <>
            <button type="button" onClick={() => navigate('/app/procurement')} className={PAGE_HEADER_PRIMARY_BTN}>
              <ShoppingCart className="w-3.5 h-3.5" />
              <span>Open procurement</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/app/procurement?tab=requisitions')}
              className={PAGE_HEADER_SECONDARY_BTN}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span>Internal Purchase Requisitions</span>
            </button>
          </>
        }
      />

      <KpiStrip items={kpis} loading={loading} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <ActionListPanel
          className="lg:col-span-7"
          title="Internal Purchase Requisitions"
          subtitle="Recent departmental requests awaiting approval or RFQ."
          viewAllPath="/app/procurement?tab=requisitions"
          rows={reqRows}
          loading={loading}
          emptyTitle="No requisitions yet"
          emptyBody="Raise an Internal Purchase Requisition to start budgeting and competitive bidding."
          emptyActionLabel="Create requisition"
          emptyActionPath="/app/procurement?tab=requisitions"
        />
        <ActionListPanel
          className="lg:col-span-5"
          title="Recent Local Purchase Orders"
          subtitle="Maker-checker LPO pipeline and issued orders."
          viewAllPath="/app/procurement?tab=lpos"
          rows={lpoRows}
          loading={loading}
          emptyTitle="No LPOs created"
          emptyBody="Issue an LPO from an approved requisition or awarded RFQ."
        />
      </div>

      <QuickModuleGrid
        title="Procurement modules"
        items={[
          { title: 'Internal Purchase Requisitions', description: 'Submit and track departmental purchase requests.', path: '/app/procurement?tab=requisitions', icon: ClipboardList },
          { title: 'RFQs & Bids', description: 'Competitive three-quote evaluations and vendor awards.', path: '/app/procurement?tab=rfqs', icon: FileText },
          { title: 'Suppliers (KYC)', description: 'Verify KRA PIN, eTIMS registration, and TCC expiry.', path: '/app/procurement?tab=vendors', icon: Building2 },
          { title: 'Votehead Budgets', description: 'Monitor allocated, encumbered, and available funds.', path: '/app/procurement?tab=budgets', icon: Wallet },
          { title: 'eTIMS Invoices', description: 'Three-way matching (LPO ↔ GRN ↔ Invoice) and WHT.', path: '/app/procurement?tab=invoices', icon: Receipt },
          { title: 'Inventory & Stores', description: 'Track stock levels and goods received notes.', path: '/app/inventory', icon: Boxes },
        ]}
      />
    </div>
  );
}

export function StorekeeperDashboard({ logoUrl }: { logoUrl?: string | null }) {
  const { user, activeContext } = useAuth();
  const { navigate } = useRouter();
  const schoolId = activeContext?.schoolId ?? null;
  const entityName = activeContext?.schoolName ?? activeContext?.organizationName ?? 'Darasa360°';

  const [loading, setLoading] = useState(true);
  const [storesCount, setStoresCount] = useState(0);
  const [balances, setBalances] = useState<BalanceRow[]>([]);
  const [expiringBatches, setExpiringBatches] = useState<Array<{ id?: string; itemName?: string; batchNumber?: string; expiryDate?: string; quantity?: number }>>([]);
  const [transfers, setTransfers] = useState<TransferRow[]>([]);
  const [stocktakes, setStocktakes] = useState<StocktakeRow[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!schoolId) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const [stRes, balRes, expRes, trRes, stkRes] = await Promise.all([
          apiFetch<{ stores: unknown[] }>(`/v1/inventory/schools/${schoolId}/stores`).catch(() => null),
          apiFetch<{ balances: BalanceRow[] }>(`/v1/inventory/schools/${schoolId}/balances`).catch(() => null),
          apiFetch<{ batches: Array<{ id?: string; itemName?: string; batchNumber?: string; expiryDate?: string; quantity?: number }> }>(
            `/v1/inventory/schools/${schoolId}/alerts/expiring-batches?days=60`
          ).catch(() => null),
          apiFetch<{ transfers: TransferRow[] }>(`/v1/inventory/schools/${schoolId}/transfers`).catch(() => null),
          apiFetch<{ stocktakes: StocktakeRow[] }>(`/v1/inventory/schools/${schoolId}/stocktakes`).catch(() => null),
        ]);
        if (cancelled) return;
        setStoresCount(stRes?.stores?.length ?? 0);
        setBalances(balRes?.balances ?? []);
        setExpiringBatches(expRes?.batches ?? []);
        setTransfers(trRes?.transfers ?? []);
        setStocktakes(stkRes?.stocktakes ?? []);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [schoolId]);

  const lowStockRows = balances.filter(
    (b) => b.isLowStock || (typeof b.reorderLevel === 'number' && typeof b.quantityOnHand === 'number' && b.quantityOnHand <= b.reorderLevel)
  );
  const inTransitCount = transfers.filter((t) => t.status === 'IN_TRANSIT').length;
  const openStocktakes = stocktakes.filter((s) => s.status !== 'APPROVED').length;

  const kpis: DashboardKpi[] = [
    { label: 'Active stores', value: loading ? null : storesCount, hint: `${balances.length} tracked stock balances`, path: '/app/inventory?tab=stores' },
    { label: 'Low-stock alerts', value: loading ? null : lowStockRows.length, hint: 'Items at or below reorder level', path: '/app/inventory' },
    { label: 'In-transit transfers', value: loading ? null : inTransitCount, hint: `${transfers.length} total transfers`, path: '/app/inventory?tab=transfers' },
    { label: 'Open stocktakes', value: loading ? null : openStocktakes, hint: `${expiringBatches.length} batches expiring in 60d`, path: '/app/inventory?tab=stocktakes' },
  ];

  const alertRows: DashboardActionRow[] = [
    ...lowStockRows.slice(0, 4).map((b, idx) => ({
      id: `low-${b.itemId ?? idx}`,
      title: b.itemName || b.sku || 'Stock item',
      meta: `${b.storeName || 'Store'} · Reorder at ${b.reorderLevel ?? 0}`,
      rightText: `${b.quantityOnHand ?? 0} left`,
      rightTone: 'bad' as const,
      path: '/app/inventory',
    })),
    ...expiringBatches.slice(0, 3).map((b, idx) => ({
      id: `exp-${b.id ?? idx}`,
      title: `${b.itemName || 'Batch'} · ${b.batchNumber || 'Expiring'}`,
      meta: `Expires ${formatShortDate(b.expiryDate)}`,
      rightText: `${b.quantity ?? 0} units`,
      rightTone: 'warn' as const,
      path: '/app/inventory',
    })),
  ];

  const transferRows: DashboardActionRow[] = transfers.slice(0, 6).map((t) => ({
    id: t.id,
    title: t.transferNumber || 'Store transfer',
    meta: `${t.fromStoreName || 'Origin'} → ${t.toStoreName || 'Destination'}`,
    rightText: humanizeLabel(t.status),
    rightTone: t.status === 'RECEIVED' ? 'good' : t.status === 'IN_TRANSIT' ? 'warn' : 'neutral',
    path: '/app/inventory?tab=transfers',
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        logoUrl={logoUrl ?? undefined}
        logoAlt={entityName}
        initials={getEntityInitials(entityName)}
        mediaSize="lg"
        eyebrow={`${getGreeting()}, ${getFirstName(user?.fullName)} · Stores overview`}
        title={entityName}
        meta={['Storekeeper', activeContext?.campusName ?? 'Campus store']}
        actions={
          <>
            <button type="button" onClick={() => navigate('/app/inventory')} className={PAGE_HEADER_PRIMARY_BTN}>
              <Boxes className="w-3.5 h-3.5" />
              <span>View stock balances</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/app/inventory?tab=stocktakes')}
              className={PAGE_HEADER_SECONDARY_BTN}
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>Blind stocktakes</span>
            </button>
          </>
        }
      />

      <KpiStrip items={kpis} loading={loading} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <ActionListPanel
          className="lg:col-span-7"
          title="Low stock & expiring batches"
          subtitle="Items needing replenishment or FEFO rotation."
          viewAllPath="/app/inventory"
          rows={alertRows}
          loading={loading}
          emptyTitle="Stock levels look healthy"
          emptyBody="No items are below their reorder threshold or expiring within the next 60 days."
        />
        <ActionListPanel
          className="lg:col-span-5"
          title="Recent store transfers"
          subtitle="Inter-store movement and goods receiving status."
          viewAllPath="/app/inventory?tab=transfers"
          rows={transferRows}
          loading={loading}
          emptyTitle="No recent transfers"
          emptyBody="Create an inter-store transfer to move items between campus stores."
        />
      </div>

      <QuickModuleGrid
        title="Stores & receiving"
        items={[
          { title: 'Stores', description: 'Configure main, kitchen, lab, and uniform stores.', path: '/app/inventory?tab=stores', icon: Warehouse },
          { title: 'Fixed Assets', description: 'Serialized assets, custody assignments, and QR tags.', path: '/app/inventory?tab=assets', icon: ShieldCheck },
          { title: 'Transfers', description: 'Dispatch and receive stock between stores.', path: '/app/inventory?tab=transfers', icon: ArrowLeftRight },
          { title: 'Blind Stocktakes', description: 'Run blind count sheets and reconcile variances.', path: '/app/inventory?tab=stocktakes', icon: ClipboardCheck },
          { title: 'Procurement (GRN)', description: 'Receive deliveries against approved LPOs.', path: '/app/procurement', icon: ShoppingCart },
        ]}
      />
    </div>
  );
}

export function AuditorDashboard({ logoUrl }: { logoUrl?: string | null }) {
  const { user, activeContext } = useAuth();
  const { navigate } = useRouter();
  const schoolId = activeContext?.schoolId ?? null;
  const entityName = activeContext?.schoolName ?? activeContext?.organizationName ?? 'Darasa360°';

  const [loading, setLoading] = useState(true);
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [logTotal, setLogTotal] = useState(0);
  const [finance, setFinance] = useState<FinanceOverview | null>(null);
  const [procurement, setProcurement] = useState<ProcurementSummary | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const [auditRes, finRes, procRes] = await Promise.all([
          apiFetch<{ items: AuditLogRecord[]; total: number }>('/audit-logs?limit=8&offset=0').catch(() => null),
          schoolId ? apiFetch<FinanceOverview>('/v1/finance/reports/overview').catch(() => null) : Promise.resolve(null),
          schoolId
            ? apiFetch<{ summary: ProcurementSummary }>(`/v1/procurement/schools/${schoolId}/summary`).catch(() => null)
            : Promise.resolve(null),
        ]);
        if (cancelled) return;
        setLogs(auditRes?.items ?? []);
        setLogTotal(auditRes?.total ?? auditRes?.items?.length ?? 0);
        setFinance(finRes);
        setProcurement(procRes?.summary ?? null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [schoolId]);

  const kpis: DashboardKpi[] = [
    { label: 'Audit events', value: loading ? null : logTotal, hint: 'Append-only compliance ledger', path: '/app/audit' },
    {
      label: 'Fee collection rate',
      value: finance ? `${finance.collectionRatePercent}%` : loading ? null : '—',
      hint: finance ? `${formatKes(finance.totalArrears, finance.currency)} arrears` : 'Read-only finance view',
      path: '/app/finance/reports',
    },
    {
      label: 'Pending approvals',
      value: finance ? finance.pendingApprovalsCount : loading ? null : '—',
      hint: 'Waivers, bursaries & reversals',
      path: '/app/finance/adjustments',
    },
    {
      label: 'Compliance exceptions',
      value: procurement ? procurement.expiredTccVendorsCount : loading ? null : '—',
      hint: 'Suppliers with expired KRA TCC',
      path: '/app/procurement?tab=vendors',
    },
  ];

  const auditRows: DashboardActionRow[] = logs.map((log) => ({
    id: log.id,
    title: humanizeLabel(log.action),
    meta: `${log.actorEmail || 'System'} · ${log.entityType}`,
    rightText: formatShortTime(log.createdAt),
    path: '/app/audit',
  }));

  const checkRows: DashboardActionRow[] = [
    {
      id: 'fin-audit',
      title: 'Finance audit trail',
      meta: 'Immutable receipts, allocations, and reversal records',
      rightText: 'Inspect',
      path: '/app/finance/audit-logs',
    },
    {
      id: 'ledger-tb',
      title: 'Trial balance & statements',
      meta: 'Verify DR = CR balance across fiscal periods',
      rightText: 'Inspect',
      path: '/app/ledger/trial-balance',
    },
    {
      id: 'p9a-audit',
      title: 'KRA P9A & payroll audit',
      meta: 'Cross-check statutory filings against payroll runs',
      rightText: 'Inspect',
      path: '/app/payroll/p9a',
    },
    {
      id: 'proc-lpo',
      title: 'Procurement compliance',
      meta: procurement ? `${procurement.pendingApprovalLposCount} LPOs pending · ${procurement.expiredTccVendorsCount} expired TCC` : 'Review RFQs, LPOs, and three-way matching',
      rightText: procurement && procurement.expiredTccVendorsCount > 0 ? 'Review' : 'OK',
      rightTone: procurement && procurement.expiredTccVendorsCount > 0 ? 'warn' : 'good',
      path: '/app/procurement',
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        logoUrl={logoUrl ?? undefined}
        logoAlt={entityName}
        initials={getEntityInitials(entityName)}
        mediaSize="lg"
        eyebrow={`${getGreeting()}, ${getFirstName(user?.fullName)} · Audit & compliance`}
        title={entityName}
        meta={['Auditor', 'Read-only oversight']}
        actions={
          <>
            <button type="button" onClick={() => navigate('/app/audit')} className={PAGE_HEADER_PRIMARY_BTN}>
              <ScrollText className="w-3.5 h-3.5" />
              <span>Audit logs</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/app/ledger/trial-balance')}
              className={PAGE_HEADER_SECONDARY_BTN}
            >
              <Landmark className="w-3.5 h-3.5" />
              <span>Trial balance</span>
            </button>
          </>
        }
      />

      <KpiStrip items={kpis} loading={loading} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <ActionListPanel
          className="lg:col-span-7"
          title="Recent system & access events"
          subtitle="Latest actions captured across tenant scopes."
          viewAllPath="/app/audit"
          rows={auditRows}
          loading={loading}
          emptyTitle="No audit entries"
          emptyBody="User actions, sign-ins, and approvals will appear here."
        />
        <ActionListPanel
          className="lg:col-span-5"
          title="Compliance checkpoints"
          subtitle="Direct read-only review destinations."
          rows={checkRows}
          loading={false}
          emptyTitle="No checkpoints"
          emptyBody=""
        />
      </div>

      <QuickModuleGrid
        title="Oversight directories"
        items={[
          { title: 'Audit Logs', description: 'Filter full immutable activity logs and exports.', path: '/app/audit', icon: ScrollText },
          { title: 'Finance Reports', description: 'Aged arrears, votehead collections, and EOD summaries.', path: '/app/finance/reports', icon: Banknote },
          { title: 'General Ledger', description: 'Inspect posted journals, trial balance, and balance sheet.', path: '/app/ledger', icon: Landmark },
          { title: 'Procurement', description: 'Verify supplier KYC, three-quote RFQs, and LPOs.', path: '/app/procurement', icon: AlertTriangle },
          { title: 'Roles & Permissions', description: 'Review segregation of duties across role assignments.', path: '/app/roles', icon: ShieldCheck },
          { title: 'Payroll & P9A', description: 'Audit statutory rates, runs, and annual tax returns.', path: '/app/payroll', icon: Wallet },
        ]}
      />
    </div>
  );
}
