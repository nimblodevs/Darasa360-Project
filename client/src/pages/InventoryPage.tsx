import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Boxes,
  ClipboardCheck,
  Download,
  ExternalLink,
  History,
  Loader2,
  PackagePlus,
  Plus,
  RefreshCw,
  Warehouse,
  X,
} from 'lucide-react';
import { AppShell } from '../components/AppShell.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch, apiFetchBlob, downloadBlob } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

type InventoryTab = 'balances' | 'stores' | 'assets' | 'batches' | 'transfers' | 'stocktakes' | 'ledger';

interface StoreRecord {
  id: string;
  code: string;
  name: string;
  storeType: string;
  custodianName: string | null;
  campusId: string;
}

interface ItemRecord {
  id: string;
  sku: string;
  name: string;
  category: string;
  trackingMode: string;
  unitOfMeasure: string;
  reorderLevel: number;
  glExpenseAccountCode: string;
}

interface BalanceView {
  id: string;
  storeId: string;
  storeName: string;
  storeCode: string;
  itemId: string;
  itemName: string;
  sku: string;
  category: string;
  unitOfMeasure: string;
  quantityOnHand: number;
  reorderLevel: number;
  weightedAvgUnitCostCents: number;
  totalValuationCents: number;
  isLowStock: boolean;
}

interface AssetRecord {
  id: string;
  assetTag: string;
  itemName: string;
  sku: string;
  serialNumber: string | null;
  storeName: string;
  condition: string;
  unitCostCents: number;
  assignedToStaffId: string | null;
  assignedToStaffName: string | null;
  assignedRoomCode: string | null;
}

interface BatchAlert {
  id: string;
  batchNumber: string;
  itemName: string;
  sku: string;
  expiryDate: string;
  quantityRemaining: number;
  daysRemaining: number;
  severity: 'EXPIRED' | 'EXPIRING_SOON';
}

interface TransferRecord {
  id: string;
  transferNumber: string;
  fromStoreName: string;
  toStoreName: string;
  itemName: string;
  sku: string;
  quantity: number;
  unitCostCents: number;
  status: string;
  dispatchedAt: string;
  receivedAt: string | null;
}

interface StocktakeLine {
  id: string;
  sku: string;
  itemName: string;
  unitOfMeasure: string;
  physicalCountedQty: number | null;
  recountQty: number | null;
  varianceQty: number | null;
  varianceValueCents: number | null;
}

interface StocktakeRecord {
  id: string;
  stocktakeNumber: string;
  storeId: string;
  storeName: string;
  status: string;
  submittedByUserId: string | null;
  totalVarianceValueCents: number;
  createdAt: string;
  lines: StocktakeLine[];
}

interface MovementRecord {
  id: string;
  createdAt: string;
  storeName: string;
  itemName: string;
  sku: string;
  movementType: string;
  quantityDelta: number;
  unitCostCents: number;
  totalValueCents: number;
  balanceAfterQty: number;
  departmentCode: string | null;
  reason: string | null;
}

interface StaffOption {
  id: string;
  fullName: string;
  staffNumber?: string;
}

function fmtKes(cents: number): string {
  return `KES ${(cents / 100).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function getTabFromSearch(): InventoryTab {
  if (typeof window === 'undefined') return 'balances';
  const raw = new URLSearchParams(window.location.search).get('tab');
  const allowed: InventoryTab[] = ['balances', 'stores', 'assets', 'batches', 'transfers', 'stocktakes', 'ledger'];
  return allowed.includes(raw as InventoryTab) ? (raw as InventoryTab) : 'balances';
}

const INPUT_CLS =
  'h-10 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]/40';
const BTN_PRIMARY =
  'h-10 px-4 inline-flex items-center justify-center gap-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-sm font-medium transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]/50';
const BTN_OUTLINE =
  'h-10 px-3.5 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-medium transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]/40';

export function InventoryPage() {
  const { activeContext, hasPermission, user } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();
  const schoolId = activeContext?.schoolId ?? null;

  const [tab, setTab] = useState<InventoryTab>(getTabFromSearch);
  const [loading, setLoading] = useState(true);
  const [stores, setStores] = useState<StoreRecord[]>([]);
  const [items, setItems] = useState<ItemRecord[]>([]);
  const [balances, setBalances] = useState<BalanceView[]>([]);
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [batches, setBatches] = useState<BatchAlert[]>([]);
  const [transfers, setTransfers] = useState<TransferRecord[]>([]);
  const [stocktakes, setStocktakes] = useState<StocktakeRecord[]>([]);
  const [movements, setMovements] = useState<MovementRecord[]>([]);
  const [staffOptions, setStaffOptions] = useState<StaffOption[]>([]);

  const [showStoreModal, setShowStoreModal] = useState(false);
  const [showItemModal, setShowItemModal] = useState(false);
  const [showIssueModal, setShowIssueModal] = useState<BalanceView | null>(null);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [showAssignModal, setShowAssignModal] = useState<AssetRecord | null>(null);
  const [showStocktakeModal, setShowStocktakeModal] = useState(false);
  const [countModal, setCountModal] = useState<StocktakeRecord | null>(null);
  const [countDrafts, setCountDrafts] = useState<Record<string, string>>({});

  const [storeForm, setStoreForm] = useState({ code: '', name: '', storeType: 'MAIN_STORE' });
  const [itemForm, setItemForm] = useState({
    sku: '',
    name: '',
    category: 'STATIONERY',
    trackingMode: 'CONSUMABLE_QUANTITY',
    unitOfMeasure: 'PIECE',
    reorderLevel: '10',
    minStockLevel: '5',
    glExpenseAccountCode: '5320',
    openingStoreId: '',
    openingQty: '0',
    openingUnitCostKes: '0',
  });
  const [issueForm, setIssueForm] = useState({ quantity: '1', departmentCode: 'CATERING', issuedToStaffId: '', reason: '' });
  const [transferForm, setTransferForm] = useState({ fromStoreId: '', toStoreId: '', itemId: '', quantity: '1', notes: '' });
  const [assignForm, setAssignForm] = useState({ assignedToStaffId: '', assignedRoomCode: '', notes: '' });
  const [stocktakeStoreId, setStocktakeStoreId] = useState('');
  const [busy, setBusy] = useState(false);

  const canManage = hasPermission('inventory.manage');
  const canIssue = hasPermission('inventory.issue');
  const canApprove = hasPermission('inventory.approve');

  useEffect(() => {
    const sync = () => setTab(getTabFromSearch());
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  const switchTab = (next: InventoryTab) => {
    setTab(next);
    navigate(next === 'balances' ? '/app/inventory' : `/app/inventory?tab=${next}`);
  };

  const loadAll = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    try {
      const [sRes, iRes, bRes, aRes, btRes, tRes, stRes, lRes, staffRes] = await Promise.all([
        apiFetch<{ stores: StoreRecord[] }>(`/v1/inventory/schools/${schoolId}/stores`),
        apiFetch<{ items: ItemRecord[] }>(`/v1/inventory/schools/${schoolId}/items`),
        apiFetch<{ balances: BalanceView[] }>(`/v1/inventory/schools/${schoolId}/balances`),
        apiFetch<{ assets: AssetRecord[] }>(`/v1/inventory/schools/${schoolId}/assets`),
        apiFetch<{ batches: BatchAlert[] }>(`/v1/inventory/schools/${schoolId}/alerts/expiring-batches?days=60`),
        apiFetch<{ transfers: TransferRecord[] }>(`/v1/inventory/schools/${schoolId}/transfers`),
        apiFetch<{ stocktakes: StocktakeRecord[] }>(`/v1/inventory/schools/${schoolId}/stocktakes`),
        apiFetch<{ movements: MovementRecord[] }>(`/v1/inventory/schools/${schoolId}/ledger`),
        apiFetch<{ staff: StaffOption[] }>(`/schools/${schoolId}/staff`).catch(() => ({ staff: [] as StaffOption[] })),
      ]);
      setStores(Array.isArray(sRes.stores) ? sRes.stores : []);
      setItems(Array.isArray(iRes.items) ? iRes.items : []);
      setBalances(Array.isArray(bRes.balances) ? bRes.balances : []);
      setAssets(Array.isArray(aRes.assets) ? aRes.assets : []);
      setBatches(Array.isArray(btRes.batches) ? btRes.batches : []);
      setTransfers(Array.isArray(tRes.transfers) ? tRes.transfers : []);
      setStocktakes(Array.isArray(stRes.stocktakes) ? stRes.stocktakes : []);
      setMovements(Array.isArray(lRes.movements) ? lRes.movements : []);
      setStaffOptions(Array.isArray(staffRes.staff) ? staffRes.staff : []);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load inventory records.');
    } finally {
      setLoading(false);
    }
  }, [schoolId, notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const totalValuationCents = useMemo(
    () => balances.reduce((sum, b) => sum + (b.totalValuationCents || 0), 0),
    [balances]
  );
  const lowStockCount = useMemo(() => balances.filter((b) => b.isLowStock).length, [balances]);
  const inTransitCount = useMemo(() => transfers.filter((t) => t.status === 'IN_TRANSIT').length, [transfers]);

  const handleCreateStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolId) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/inventory/schools/${schoolId}/stores`, {
        method: 'POST',
        body: JSON.stringify(storeForm),
      });
      notify('success', 'Store created.');
      setShowStoreModal(false);
      setStoreForm({ code: '', name: '', storeType: 'MAIN_STORE' });
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not create store.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolId) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/inventory/schools/${schoolId}/items`, {
        method: 'POST',
        body: JSON.stringify({
          sku: itemForm.sku,
          name: itemForm.name,
          category: itemForm.category,
          trackingMode: itemForm.trackingMode,
          unitOfMeasure: itemForm.unitOfMeasure,
          reorderLevel: Number(itemForm.reorderLevel) || 0,
          minStockLevel: Number(itemForm.minStockLevel) || 0,
          glAssetAccountCode: '1310',
          glExpenseAccountCode: itemForm.glExpenseAccountCode,
          openingStoreId: itemForm.openingStoreId || null,
          openingQty: Number(itemForm.openingQty) || 0,
          openingUnitCostCents: Math.round((Number(itemForm.openingUnitCostKes) || 0) * 100),
        }),
      });
      notify('success', 'Inventory item added.');
      setShowItemModal(false);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not create item.');
    } finally {
      setBusy(false);
    }
  };

  const handleIssueStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolId || !showIssueModal) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/inventory/schools/${schoolId}/movements/issue`, {
        method: 'POST',
        body: JSON.stringify({
          storeId: showIssueModal.storeId,
          itemId: showIssueModal.itemId,
          quantity: Number(issueForm.quantity),
          departmentCode: issueForm.departmentCode,
          issuedToStaffId: issueForm.issuedToStaffId || null,
          reason: issueForm.reason || null,
        }),
      });
      notify('success', 'Stock issued and GL expense journal queued.');
      setShowIssueModal(null);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not issue stock.');
    } finally {
      setBusy(false);
    }
  };

  const handleDispatchTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolId) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/inventory/schools/${schoolId}/transfers/dispatch`, {
        method: 'POST',
        body: JSON.stringify({
          fromStoreId: transferForm.fromStoreId,
          toStoreId: transferForm.toStoreId,
          itemId: transferForm.itemId,
          quantity: Number(transferForm.quantity),
          notes: transferForm.notes || null,
        }),
      });
      notify('success', 'Inter-campus transfer dispatched.');
      setShowTransferModal(false);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not dispatch transfer.');
    } finally {
      setBusy(false);
    }
  };

  const handleReceiveTransfer = async (transferId: string) => {
    if (!schoolId) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/inventory/schools/${schoolId}/transfers/${transferId}/receive`, {
        method: 'POST',
      });
      notify('success', 'Transfer received into destination store.');
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not receive transfer.');
    } finally {
      setBusy(false);
    }
  };

  const handleAssignAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolId || !showAssignModal) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/inventory/schools/${schoolId}/assets/${showAssignModal.id}/assign`, {
        method: 'POST',
        body: JSON.stringify({
          assignedToStaffId: assignForm.assignedToStaffId || null,
          assignedRoomCode: assignForm.assignedRoomCode || null,
          notes: assignForm.notes || null,
        }),
      });
      notify('success', 'Asset custody assigned.');
      setShowAssignModal(null);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not assign asset.');
    } finally {
      setBusy(false);
    }
  };

  const handleReturnAsset = async (assetId: string) => {
    if (!schoolId) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/inventory/schools/${schoolId}/assets/${assetId}/return`, {
        method: 'POST',
        body: JSON.stringify({ condition: 'GOOD' }),
      });
      notify('success', 'Asset returned to store custody.');
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not return asset.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateStocktake = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolId || !stocktakeStoreId) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/inventory/schools/${schoolId}/stocktakes`, {
        method: 'POST',
        body: JSON.stringify({ storeId: stocktakeStoreId }),
      });
      notify('success', 'Blind physical stocktake started.');
      setShowStocktakeModal(false);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not start stocktake.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitCounts = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolId || !countModal) return;
    setBusy(true);
    try {
      const counts = (countModal.lines ?? []).map((l) => ({
        lineId: l.id,
        physicalCountedQty: Number(countDrafts[l.id] ?? 0),
      }));
      await apiFetch(`/v1/inventory/schools/${schoolId}/stocktakes/${countModal.id}/submit-counts`, {
        method: 'POST',
        body: JSON.stringify({ counts }),
      });
      notify('success', 'Physical counts submitted for maker-checker approval.');
      setCountModal(null);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not submit counts.');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveStocktake = async (stocktakeId: string) => {
    if (!schoolId) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/inventory/schools/${schoolId}/stocktakes/${stocktakeId}/approve`, {
        method: 'POST',
      });
      notify('success', 'Stocktake approved and variances posted to GL 5390.');
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Approval blocked.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadBlindSheet = async (stocktake: StocktakeRecord) => {
    if (!schoolId) return;
    try {
      const { blob, filename } = await apiFetchBlob(
        `/v1/inventory/schools/${schoolId}/stocktakes/${stocktake.id}/blind-sheet.pdf`
      );
      downloadBlob(blob, filename ?? `${stocktake.stocktakeNumber}-blind-sheet.pdf`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to download blind sheet PDF.');
    }
  };

  const handleDownloadAssetTags = async () => {
    if (!schoolId) return;
    try {
      const { blob, filename } = await apiFetchBlob(`/v1/inventory/schools/${schoolId}/assets/tags.pdf`);
      downloadBlob(blob, filename ?? 'asset-tags.pdf');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to download asset tags PDF.');
    }
  };

  const tabs: Array<{ id: InventoryTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'balances', label: 'Stock Balances', icon: Boxes },
    { id: 'stores', label: 'Stores', icon: Warehouse },
    { id: 'assets', label: 'Fixed Assets', icon: PackagePlus },
    { id: 'batches', label: 'Batch & Expiry', icon: AlertTriangle },
    { id: 'transfers', label: 'Transfers', icon: ArrowLeftRight },
    { id: 'stocktakes', label: 'Blind Stocktakes', icon: ClipboardCheck },
    { id: 'ledger', label: 'Stock Ledger', icon: History },
  ];

  return (
    <AppShell
      title="Inventory & Stores"
      breadcrumb="Operations / Inventory"
      actions={
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => void loadAll()} className={BTN_OUTLINE}>
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {canManage && (
            <button type="button" onClick={() => setShowItemModal(true)} className={BTN_PRIMARY}>
              <Plus className="w-4 h-4" />
              New Item
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-6">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Multi-campus store valuation using Weighted Average Cost (WAC), FEFO batch expiry control, serialized asset custody, and maker-checker blind stocktakes.
        </p>

        {/* KPI Metrics Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Stock Valuation</p>
            <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {fmtKes(totalValuationCents)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Low Stock Alerts</p>
            <p className={`mt-1.5 text-xl font-bold font-mono tabular-nums ${lowStockCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-white'}`}>
              {lowStockCount}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Expiring Batches (60d)</p>
            <p className={`mt-1.5 text-xl font-bold font-mono tabular-nums ${batches.length > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'}`}>
              {batches.length}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Transfers In Transit</p>
            <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {inTransitCount}
            </p>
          </div>
        </div>

        {/* Flat Tab Bar */}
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
            Loading inventory data...
          </div>
        ) : (
          <>
            {tab === 'balances' && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                    <tr>
                      <th className="px-4 py-3">Item & SKU</th>
                      <th className="px-4 py-3">Store</th>
                      <th className="px-4 py-3 text-right">Qty on Hand</th>
                      <th className="px-4 py-3 text-right">Reorder</th>
                      <th className="px-4 py-3 text-right">WAC Unit Cost</th>
                      <th className="px-4 py-3 text-right">Total Value</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {balances.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                          No stock balances recorded yet.
                        </td>
                      </tr>
                    ) : (
                      balances.map((b) => (
                        <tr key={b.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-900 dark:text-slate-100">{b.itemName}</p>
                            <p className="text-xs font-mono text-slate-500">{b.sku}</p>
                          </td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{b.storeName}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            <span className={b.isLowStock ? 'text-amber-600 dark:text-amber-400 font-semibold' : ''}>
                              {b.quantityOnHand} {b.unitOfMeasure}
                            </span>
                            {b.isLowStock && (
                              <span className="block text-[11px] font-sans text-amber-600 dark:text-amber-400">
                                Low stock
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500">{b.reorderLevel}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">{fmtKes(b.weightedAvgUnitCostCents)}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-medium">{fmtKes(b.totalValuationCents)}</td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-2">
                              {b.isLowStock && (
                                <button
                                  type="button"
                                  onClick={() => navigate('/app/procurement?tab=requisitions')}
                                  className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline inline-flex items-center gap-1"
                                >
                                  Requisition
                                  <ExternalLink className="w-3 h-3" />
                                </button>
                              )}
                              {canIssue && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setIssueForm({ quantity: '1', departmentCode: 'CATERING', issuedToStaffId: '', reason: '' });
                                    setShowIssueModal(b);
                                  }}
                                  className="h-8 px-2.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  Issue
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'stores' && (
              <div className="space-y-4">
                {canManage && (
                  <div className="flex justify-end">
                    <button type="button" onClick={() => setShowStoreModal(true)} className={BTN_PRIMARY}>
                      <Plus className="w-4 h-4" />
                      Add Store
                    </button>
                  </div>
                )}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {stores.map((s) => (
                    <div key={s.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5">
                      <p className="text-xs font-mono text-slate-500">{s.code}</p>
                      <h3 className="text-base font-semibold text-slate-900 dark:text-white">{s.name}</h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400">Type: {s.storeType.replace(/_/g, ' ')}</p>
                      <p className="text-xs text-slate-500">Custodian: {s.custodianName ?? 'Unassigned'}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === 'assets' && (
              <div className="space-y-4">
                <div className="flex justify-end">
                  <button type="button" onClick={() => void handleDownloadAssetTags()} className={BTN_OUTLINE}>
                    <Download className="w-4 h-4" />
                    Asset Tags PDF
                  </button>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                      <tr>
                        <th className="px-4 py-3">Asset Tag</th>
                        <th className="px-4 py-3">Item & Serial</th>
                        <th className="px-4 py-3">Store</th>
                        <th className="px-4 py-3">Custodian / Room</th>
                        <th className="px-4 py-3">Condition</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {assets.map((a) => (
                        <tr key={a.id}>
                          <td className="px-4 py-3 font-mono font-medium">{a.assetTag}</td>
                          <td className="px-4 py-3">
                            <p className="font-medium">{a.itemName}</p>
                            <p className="text-xs font-mono text-slate-500">S/N: {a.serialNumber ?? '—'}</p>
                          </td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{a.storeName}</td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                            {a.assignedToStaffName ? a.assignedToStaffName : a.assignedRoomCode ? `Room ${a.assignedRoomCode}` : 'In Store'}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">{a.condition}</td>
                          <td className="px-4 py-3 text-right">
                            {canIssue && (a.assignedToStaffId ? (
                              <button type="button" onClick={() => void handleReturnAsset(a.id)} className="h-8 px-2.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800">
                                Return
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setAssignForm({ assignedToStaffId: '', assignedRoomCode: '', notes: '' });
                                  setShowAssignModal(a);
                                }}
                                className="h-8 px-2.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                Assign
                              </button>
                            ))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {tab === 'batches' && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                    <tr>
                      <th className="px-4 py-3">Batch #</th>
                      <th className="px-4 py-3">Item</th>
                      <th className="px-4 py-3">Expiry Date</th>
                      <th className="px-4 py-3 text-right">Remaining</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {batches.length === 0 ? (
                      <tr><td colSpan={5} className="px-4 py-10 text-center text-slate-500">No batches expiring within 60 days.</td></tr>
                    ) : batches.map((bt) => (
                      <tr key={bt.id}>
                        <td className="px-4 py-3 font-mono">{bt.batchNumber}</td>
                        <td className="px-4 py-3 font-medium">{bt.itemName}</td>
                        <td className="px-4 py-3 font-mono">{bt.expiryDate}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{bt.quantityRemaining}</td>
                        <td className={`px-4 py-3 text-xs font-medium ${bt.severity === 'EXPIRED' ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}`}>
                          {bt.daysRemaining < 0 ? `Expired (${Math.abs(bt.daysRemaining)}d ago)` : `Expires in ${bt.daysRemaining}d`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'transfers' && (
              <div className="space-y-4">
                {canManage && (
                  <div className="flex justify-end">
                    <button type="button" onClick={() => setShowTransferModal(true)} className={BTN_PRIMARY}>
                      <Plus className="w-4 h-4" />
                      Dispatch Transfer
                    </button>
                  </div>
                )}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                      <tr>
                        <th className="px-4 py-3">Transfer #</th>
                        <th className="px-4 py-3">Route</th>
                        <th className="px-4 py-3">Item</th>
                        <th className="px-4 py-3 text-right">Qty</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {transfers.map((tr) => (
                        <tr key={tr.id}>
                          <td className="px-4 py-3 font-mono">{tr.transferNumber}</td>
                          <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">{tr.fromStoreName} → {tr.toStoreName}</td>
                          <td className="px-4 py-3 font-medium">{tr.itemName}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">{tr.quantity}</td>
                          <td className="px-4 py-3 text-xs font-medium">{tr.status.replace(/_/g, ' ')}</td>
                          <td className="px-4 py-3 text-right">
                            {tr.status === 'IN_TRANSIT' && canIssue && (
                              <button type="button" onClick={() => void handleReceiveTransfer(tr.id)} className="h-8 px-2.5 rounded-md bg-[#228B22] text-white text-xs font-medium hover:bg-[#1B6E1B]">
                                Receive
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

            {tab === 'stocktakes' && (
              <div className="space-y-4">
                {canManage && (
                  <div className="flex justify-end">
                    <button type="button" onClick={() => setShowStocktakeModal(true)} className={BTN_PRIMARY}>
                      <Plus className="w-4 h-4" />
                      Start Blind Stocktake
                    </button>
                  </div>
                )}
                <div className="space-y-3">
                  {stocktakes.map((st) => (
                    <div key={st.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <p className="font-mono text-sm font-semibold">{st.stocktakeNumber}</p>
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          {st.storeName} · Status: {st.status} · {(st.lines ?? []).length} line(s)
                          {st.totalVarianceValueCents !== 0 && ` · Variance: ${fmtKes(st.totalVarianceValueCents)}`}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button type="button" onClick={() => void handleDownloadBlindSheet(st)} className={BTN_OUTLINE}>
                          <Download className="w-4 h-4" />
                          Blind Sheet PDF
                        </button>
                        {st.status === 'COUNTING' && canIssue && (
                          <button
                            type="button"
                            onClick={() => {
                              const draft: Record<string, string> = {};
                              (st.lines ?? []).forEach((l) => { draft[l.id] = l.physicalCountedQty != null ? String(l.physicalCountedQty) : ''; });
                              setCountDrafts(draft);
                              setCountModal(st);
                            }}
                            className={BTN_PRIMARY}
                          >
                            Enter Counts
                          </button>
                        )}
                        {st.status === 'SUBMITTED' && canApprove && st.submittedByUserId !== user?.id && (
                          <button type="button" onClick={() => void handleApproveStocktake(st.id)} className={BTN_PRIMARY}>
                            Approve Variance
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === 'ledger' && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                    <tr>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Item & Store</th>
                      <th className="px-4 py-3 text-right">Delta</th>
                      <th className="px-4 py-3 text-right">Balance After</th>
                      <th className="px-4 py-3 text-right">Value</th>
                      <th className="px-4 py-3">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {movements.map((m) => (
                      <tr key={m.id}>
                        <td className="px-4 py-3 font-mono text-xs text-slate-500">{m.createdAt.slice(0, 10)}</td>
                        <td className="px-4 py-3 text-xs font-medium">{m.movementType.replace(/_/g, ' ')}</td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-xs">{m.itemName}</p>
                          <p className="text-[11px] text-slate-500">{m.storeName}</p>
                        </td>
                        <td className={`px-4 py-3 text-right font-mono tabular-nums text-xs ${m.quantityDelta < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                          {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">{m.balanceAfterQty}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">{fmtKes(m.totalValueCents)}</td>
                        <td className="px-4 py-3 text-xs text-slate-500">{m.reason ?? '—'}</td>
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
      {showStoreModal && (
        <Modal title="Add Campus Store" onClose={() => setShowStoreModal(false)}>
          <form onSubmit={(e) => void handleCreateStore(e)} className="space-y-4">
            <Field label="Store Code"><input required className={INPUT_CLS} value={storeForm.code} onChange={(e) => setStoreForm({ ...storeForm, code: e.target.value.toUpperCase() })} placeholder="STR-UNIF" /></Field>
            <Field label="Store Name"><input required className={INPUT_CLS} value={storeForm.name} onChange={(e) => setStoreForm({ ...storeForm, name: e.target.value })} placeholder="Uniform Shop" /></Field>
            <Field label="Store Type">
              <select className={INPUT_CLS} value={storeForm.storeType} onChange={(e) => setStoreForm({ ...storeForm, storeType: e.target.value })}>
                <option value="MAIN_STORE">Main Store</option>
                <option value="CATERING_KITCHEN">Catering & Kitchen</option>
                <option value="SCIENCE_LAB">Science Lab</option>
                <option value="ICT_VAULT">ICT Vault</option>
                <option value="UNIFORM_SHOP">Uniform Shop</option>
              </select>
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowStoreModal(false)} className={BTN_OUTLINE}>Cancel</button>
              <button type="submit" disabled={busy} className={BTN_PRIMARY}>Save Store</button>
            </div>
          </form>
        </Modal>
      )}

      {showItemModal && (
        <Modal title="Add Inventory Item" onClose={() => setShowItemModal(false)}>
          <form onSubmit={(e) => void handleCreateItem(e)} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="SKU"><input required className={INPUT_CLS} value={itemForm.sku} onChange={(e) => setItemForm({ ...itemForm, sku: e.target.value.toUpperCase() })} placeholder="FOOD-MAIZE-90" /></Field>
              <Field label="Unit"><input required className={INPUT_CLS} value={itemForm.unitOfMeasure} onChange={(e) => setItemForm({ ...itemForm, unitOfMeasure: e.target.value.toUpperCase() })} placeholder="BAG" /></Field>
            </div>
            <Field label="Item Name"><input required className={INPUT_CLS} value={itemForm.name} onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Category">
                <select className={INPUT_CLS} value={itemForm.category} onChange={(e) => setItemForm({ ...itemForm, category: e.target.value })}>
                  <option value="FOOD">Food</option>
                  <option value="STATIONERY">Stationery</option>
                  <option value="LAB_CHEMICAL">Lab Chemical</option>
                  <option value="ICT_ASSET">ICT Asset</option>
                  <option value="CLEANING">Cleaning</option>
                  <option value="UNIFORM">Uniform</option>
                </select>
              </Field>
              <Field label="Tracking Mode">
                <select className={INPUT_CLS} value={itemForm.trackingMode} onChange={(e) => setItemForm({ ...itemForm, trackingMode: e.target.value })}>
                  <option value="CONSUMABLE_QUANTITY">Consumable Qty</option>
                  <option value="BATCH_EXPIRY">Batch & Expiry (FEFO)</option>
                  <option value="SERIALIZED_ASSET">Serialized Asset</option>
                </select>
              </Field>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Reorder Level"><input type="number" className={INPUT_CLS} value={itemForm.reorderLevel} onChange={(e) => setItemForm({ ...itemForm, reorderLevel: e.target.value })} /></Field>
              <Field label="GL Expense"><input className={INPUT_CLS} value={itemForm.glExpenseAccountCode} onChange={(e) => setItemForm({ ...itemForm, glExpenseAccountCode: e.target.value })} /></Field>
              <Field label="Opening Qty"><input type="number" className={INPUT_CLS} value={itemForm.openingQty} onChange={(e) => setItemForm({ ...itemForm, openingQty: e.target.value })} /></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Opening Store">
                <select className={INPUT_CLS} value={itemForm.openingStoreId} onChange={(e) => setItemForm({ ...itemForm, openingStoreId: e.target.value })}>
                  <option value="">None</option>
                  {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </Field>
              <Field label="Opening Unit Cost (KES)"><input type="number" step="0.01" className={INPUT_CLS} value={itemForm.openingUnitCostKes} onChange={(e) => setItemForm({ ...itemForm, openingUnitCostKes: e.target.value })} /></Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowItemModal(false)} className={BTN_OUTLINE}>Cancel</button>
              <button type="submit" disabled={busy} className={BTN_PRIMARY}>Create Item</button>
            </div>
          </form>
        </Modal>
      )}

      {showIssueModal && (
        <Modal title={`Issue Stock — ${showIssueModal.itemName}`} onClose={() => setShowIssueModal(null)}>
          <form onSubmit={(e) => void handleIssueStock(e)} className="space-y-3">
            <p className="text-xs text-slate-500">Available in {showIssueModal.storeName}: <strong className="font-mono">{showIssueModal.quantityOnHand} {showIssueModal.unitOfMeasure}</strong></p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Quantity"><input required type="number" min="0.1" step="any" className={INPUT_CLS} value={issueForm.quantity} onChange={(e) => setIssueForm({ ...issueForm, quantity: e.target.value })} /></Field>
              <Field label="Department"><input required className={INPUT_CLS} value={issueForm.departmentCode} onChange={(e) => setIssueForm({ ...issueForm, departmentCode: e.target.value.toUpperCase() })} /></Field>
            </div>
            <Field label="Issued To (Staff)">
              <select className={INPUT_CLS} value={issueForm.issuedToStaffId} onChange={(e) => setIssueForm({ ...issueForm, issuedToStaffId: e.target.value })}>
                <option value="">Optional</option>
                {staffOptions.map((st) => <option key={st.id} value={st.id}>{st.fullName}</option>)}
              </select>
            </Field>
            <Field label="Reason"><input className={INPUT_CLS} value={issueForm.reason} onChange={(e) => setIssueForm({ ...issueForm, reason: e.target.value })} placeholder="Weekly dining hall issue" /></Field>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowIssueModal(null)} className={BTN_OUTLINE}>Cancel</button>
              <button type="submit" disabled={busy} className={BTN_PRIMARY}>Confirm Issue</button>
            </div>
          </form>
        </Modal>
      )}

      {showTransferModal && (
        <Modal title="Dispatch Inter-Campus Transfer" onClose={() => setShowTransferModal(false)}>
          <form onSubmit={(e) => void handleDispatchTransfer(e)} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="From Store">
                <select required className={INPUT_CLS} value={transferForm.fromStoreId} onChange={(e) => setTransferForm({ ...transferForm, fromStoreId: e.target.value })}>
                  <option value="">Select</option>
                  {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </Field>
              <Field label="To Store">
                <select required className={INPUT_CLS} value={transferForm.toStoreId} onChange={(e) => setTransferForm({ ...transferForm, toStoreId: e.target.value })}>
                  <option value="">Select</option>
                  {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Item">
                <select required className={INPUT_CLS} value={transferForm.itemId} onChange={(e) => setTransferForm({ ...transferForm, itemId: e.target.value })}>
                  <option value="">Select</option>
                  {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                </select>
              </Field>
              <Field label="Quantity"><input required type="number" min="0.1" step="any" className={INPUT_CLS} value={transferForm.quantity} onChange={(e) => setTransferForm({ ...transferForm, quantity: e.target.value })} /></Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowTransferModal(false)} className={BTN_OUTLINE}>Cancel</button>
              <button type="submit" disabled={busy} className={BTN_PRIMARY}>Dispatch</button>
            </div>
          </form>
        </Modal>
      )}

      {showAssignModal && (
        <Modal title={`Assign Asset — ${showAssignModal.assetTag}`} onClose={() => setShowAssignModal(null)}>
          <form onSubmit={(e) => void handleAssignAsset(e)} className="space-y-3">
            <Field label="Staff Custodian">
              <select className={INPUT_CLS} value={assignForm.assignedToStaffId} onChange={(e) => setAssignForm({ ...assignForm, assignedToStaffId: e.target.value })}>
                <option value="">None (Room assignment)</option>
                {staffOptions.map((st) => <option key={st.id} value={st.id}>{st.fullName}</option>)}
              </select>
            </Field>
            <Field label="Room Code"><input className={INPUT_CLS} value={assignForm.assignedRoomCode} onChange={(e) => setAssignForm({ ...assignForm, assignedRoomCode: e.target.value })} placeholder="LAB-2" /></Field>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAssignModal(null)} className={BTN_OUTLINE}>Cancel</button>
              <button type="submit" disabled={busy} className={BTN_PRIMARY}>Assign Custody</button>
            </div>
          </form>
        </Modal>
      )}

      {showStocktakeModal && (
        <Modal title="Start Blind Physical Stocktake" onClose={() => setShowStocktakeModal(false)}>
          <form onSubmit={(e) => void handleCreateStocktake(e)} className="space-y-4">
            <Field label="Store">
              <select required className={INPUT_CLS} value={stocktakeStoreId} onChange={(e) => setStocktakeStoreId(e.target.value)}>
                <option value="">Select store</option>
                {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowStocktakeModal(false)} className={BTN_OUTLINE}>Cancel</button>
              <button type="submit" disabled={busy} className={BTN_PRIMARY}>Create Stocktake</button>
            </div>
          </form>
        </Modal>
      )}

      {countModal && (
        <Modal title={`Submit Physical Counts — ${countModal.stocktakeNumber}`} onClose={() => setCountModal(null)}>
          <form onSubmit={(e) => void handleSubmitCounts(e)} className="space-y-3">
            <p className="text-xs text-slate-500">System quantities are intentionally hidden for blind count integrity.</p>
            {(countModal.lines ?? []).map((line) => (
              <div key={line.id} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{line.itemName}</p>
                  <p className="text-xs font-mono text-slate-500">{line.sku} ({line.unitOfMeasure})</p>
                </div>
                <input
                  required
                  type="number"
                  min="0"
                  step="any"
                  className="h-10 w-28 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-mono text-right"
                  value={countDrafts[line.id] ?? ''}
                  onChange={(e) => setCountDrafts({ ...countDrafts, [line.id]: e.target.value })}
                />
              </div>
            ))}
            <div className="flex justify-end gap-2 pt-3">
              <button type="button" onClick={() => setCountModal(null)} className={BTN_OUTLINE}>Cancel</button>
              <button type="submit" disabled={busy} className={BTN_PRIMARY}>Submit for Approval</button>
            </div>
          </form>
        </Modal>
      )}
    </AppShell>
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
