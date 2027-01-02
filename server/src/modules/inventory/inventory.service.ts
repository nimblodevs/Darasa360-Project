import { generateUuid } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../core/eventBus.ts';
import type { AuditService } from '../audit/index.ts';
import { buildAssetTagsPdf, buildBlindStocktakeSheetPdf } from './inventory-pdf.ts';
import type { InventoryRepository } from './inventory.repository.ts';
import {
  computeStocktakeVariance,
  recalculateWeightedAverageCost,
} from './inventory-valuation.engine.ts';
import type {
  InventoryAssetCondition,
  InventoryAssetRecord,
  InventoryBatchRecord,
  InventoryCategory,
  InventoryItemRecord,
  InventoryStockMovementRecord,
  InventoryStocktakeLineRecord,
  InventoryStocktakeRecord,
  InventoryStocktakeWithLines,
  InventoryStoreBalanceRecord,
  InventoryStoreBalanceView,
  InventoryStoreRecord,
  InventoryStoreType,
  InventoryTrackingMode,
  InventoryTransferRecord,
} from './inventory.types.ts';

export interface InventoryActorMeta {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  actorUserId: string;
  requestId: string;
  ip: string | null;
  userAgent: string | null;
}

function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

function daysUntil(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((Date.UTC(y, (m || 1) - 1, d || 1) - todayUtc) / 86_400_000);
}

export class InventoryService {
  constructor(
    private readonly repo: InventoryRepository,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus
  ) {}

  public registerEventListeners(): void {
    // 1. Receive goods from approved Procurement GRNs automatically and recompute WAC
    this.events.on('procurement.grn_approved', (event) => {
      if (!event.schoolId || !event.organizationId) return;
      const lines = Array.isArray(event.payload?.lines)
        ? (event.payload.lines as Array<{
            itemId?: string | null;
            storeId?: string | null;
            quantityAccepted: number;
            unitCostCents: number;
            batchNumber?: string | null;
            expiryDate?: string | null;
            description?: string;
          }>)
        : [];
      const grnId = String(event.payload?.grnId ?? '');
      const lpoNumber = String(event.payload?.lpoNumber ?? '');
      const defaultStore = this.repo.store.stores.find(
        (s) => s.schoolId === event.schoolId && s.storeType === 'MAIN_STORE'
      ) ?? this.repo.store.stores.find((s) => s.schoolId === event.schoolId);

      for (const line of lines) {
        if (!line.itemId || line.quantityAccepted <= 0) continue;
        const store = line.storeId
          ? this.repo.store.stores.find((s) => s.id === line.storeId && s.schoolId === event.schoolId)
          : defaultStore;
        if (!store) continue;
        const item = this.repo.store.items.find(
          (i) => i.id === line.itemId && i.schoolId === event.schoolId
        );
        if (!item) continue;
        this.receiveStockInternal({
          organizationId: event.organizationId,
          schoolId: event.schoolId,
          store,
          item,
          quantity: line.quantityAccepted,
          unitCostCents: line.unitCostCents,
          movementType: 'PROCUREMENT_RECEIPT',
          referenceType: 'PROCUREMENT_GRN',
          referenceId: grnId,
          reason: `GRN receipt against LPO ${lpoNumber}`,
          actorUserId: event.actorUserId,
          batchNumber: line.batchNumber ?? null,
          expiryDate: line.expiryDate ?? null,
          requestId: event.requestId,
        });
      }
    });

    // 2. Answer HR offboarding asset clearance checks
    this.events.on('hr.exit_clearance_requested', (event) => {
      if (!event.schoolId) return;
      const staffId = String(event.payload?.staffId ?? '');
      if (!staffId) return;
      const clearance = this.getStaffAssetClearance(event.schoolId, staffId);
      if (!clearance.isCleared) {
        this.audit.record({
          organizationId: event.organizationId ?? 'system',
          schoolId: event.schoolId,
          campusId: event.campusId,
          actorUserId: event.actorUserId,
          action: 'inventory.exit_clearance_blocked',
          entityType: 'staff',
          entityId: staffId,
          metadata: { assignedAssetsCount: clearance.assignedAssets.length },
          requestId: event.requestId,
          ip: null,
          userAgent: null,
        });
      }
    });
  }

  private resolveDefaultCampusId(schoolId: string, provided?: string): string {
    if (provided) return provided;
    const campus = this.repo
      .getDb()
      .tables.campuses.find((c) => c.schoolId === schoolId && c.deletedAt === null);
    if (!campus) throw new ApiError(400, 'CAMPUS_REQUIRED', 'A valid campus is required.');
    return campus.id;
  }

  private resolveStaffName(staffId: string | null | undefined): string | null {
    if (!staffId) return null;
    return this.repo.getDb().tables.staffProfiles.find((s) => s.id === staffId)?.fullName ?? null;
  }

  private resolveSchoolName(schoolId: string): string {
    return this.repo.getDb().tables.schools.find((s) => s.id === schoolId)?.name ?? 'Darasa360 School';
  }

  private assertCampus(allowedCampusIds: string[] | null, campusId: string): void {
    if (allowedCampusIds !== null && !allowedCampusIds.includes(campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this campus.');
    }
  }

  private getOrCreateBalance(
    schoolId: string,
    campusId: string,
    storeId: string,
    itemId: string
  ): InventoryStoreBalanceRecord {
    let bal = this.repo.store.balances.find(
      (b) => b.schoolId === schoolId && b.storeId === storeId && b.itemId === itemId
    );
    if (!bal) {
      bal = {
        id: generateUuid(),
        schoolId,
        campusId,
        storeId,
        itemId,
        quantityOnHand: 0,
        reservedQuantity: 0,
        weightedAvgUnitCostCents: 0,
        totalValuationCents: 0,
        updatedAt: new Date().toISOString(),
      };
      this.repo.store.balances.push(bal);
    }
    return bal;
  }

  private receiveStockInternal(params: {
    organizationId: string;
    schoolId: string;
    store: InventoryStoreRecord;
    item: InventoryItemRecord;
    quantity: number;
    unitCostCents: number;
    movementType: 'OPENING_BALANCE' | 'PROCUREMENT_RECEIPT' | 'INTER_CAMPUS_RECEIVE';
    referenceType: string | null;
    referenceId: string | null;
    reason: string | null;
    actorUserId: string | null;
    batchNumber?: string | null;
    expiryDate?: string | null;
    requestId: string;
  }): InventoryStoreBalanceRecord {
    const now = new Date().toISOString();
    const bal = this.getOrCreateBalance(
      params.schoolId,
      params.store.campusId,
      params.store.id,
      params.item.id
    );
    const wac = recalculateWeightedAverageCost({
      existingQty: bal.quantityOnHand,
      existingUnitCostCents: bal.weightedAvgUnitCostCents,
      receivedQty: params.quantity,
      receivedUnitCostCents: params.unitCostCents,
    });
    bal.quantityOnHand = wac.newTotalQty;
    bal.weightedAvgUnitCostCents = wac.newWeightedAvgUnitCostCents;
    bal.totalValuationCents = wac.newTotalValuationCents;
    bal.updatedAt = now;

    if (params.item.trackingMode === 'BATCH_EXPIRY' && (params.batchNumber || params.expiryDate)) {
      this.repo.store.batches.push({
        id: generateUuid(),
        schoolId: params.schoolId,
        campusId: params.store.campusId,
        storeId: params.store.id,
        itemId: params.item.id,
        itemName: params.item.name,
        sku: params.item.sku,
        batchNumber: params.batchNumber ?? `B-${todayYmd().replace(/-/g, '')}`,
        expiryDate: params.expiryDate ?? todayYmd(),
        quantityRemaining: params.quantity,
        unitCostCents: params.unitCostCents,
        createdAt: now,
        updatedAt: now,
      });
    }

    this.repo.store.movements.push({
      id: generateUuid(),
      organizationId: params.organizationId,
      schoolId: params.schoolId,
      campusId: params.store.campusId,
      storeId: params.store.id,
      storeName: params.store.name,
      itemId: params.item.id,
      itemName: params.item.name,
      sku: params.item.sku,
      movementType: params.movementType,
      quantityDelta: params.quantity,
      unitCostCents: params.unitCostCents,
      totalValueCents: Math.round(params.quantity * params.unitCostCents),
      balanceAfterQty: bal.quantityOnHand,
      referenceType: params.referenceType,
      referenceId: params.referenceId,
      departmentCode: null,
      issuedToStaffId: null,
      issuedToStaffName: null,
      reason: params.reason,
      actorUserId: params.actorUserId,
      createdAt: now,
    });

    this.repo.persist();
    return bal;
  }

  private checkLowStockAlert(
    organizationId: string,
    schoolId: string,
    store: InventoryStoreRecord,
    item: InventoryItemRecord,
    bal: InventoryStoreBalanceRecord,
    requestId: string,
    actorUserId: string | null
  ): void {
    if (bal.quantityOnHand <= item.reorderLevel) {
      this.events.emit({
        name: 'inventory.low_stock_alert',
        occurredAt: new Date().toISOString(),
        requestId,
        actorUserId,
        organizationId,
        schoolId,
        campusId: store.campusId,
        payload: {
          storeId: store.id,
          storeName: store.name,
          itemId: item.id,
          sku: item.sku,
          itemName: item.name,
          quantityOnHand: bal.quantityOnHand,
          reorderLevel: item.reorderLevel,
          suggestedReorderQty: Math.max(item.reorderLevel * 2 - bal.quantityOnHand, item.reorderLevel),
        },
      });
    }
  }

  // ---- Stores ----
  public listStores(schoolId: string, allowedCampusIds: string[] | null): InventoryStoreRecord[] {
    return this.repo.store.stores
      .filter((s) => s.schoolId === schoolId && (allowedCampusIds === null || allowedCampusIds.includes(s.campusId)))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  public createStore(
    actor: InventoryActorMeta,
    input: { campusId?: string; code: string; name: string; storeType: InventoryStoreType; custodianStaffId?: string | null }
  ): InventoryStoreRecord {
    const campusId = this.resolveDefaultCampusId(actor.schoolId, input.campusId);
    this.assertCampus(actor.allowedCampusIds, campusId);
    if (this.repo.store.stores.some((s) => s.schoolId === actor.schoolId && s.code === input.code)) {
      throw new ApiError(409, 'STORE_CODE_EXISTS', `Store code ${input.code} already exists.`);
    }
    const now = new Date().toISOString();
    const record: InventoryStoreRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId,
      code: input.code,
      name: input.name,
      storeType: input.storeType,
      custodianStaffId: input.custodianStaffId ?? null,
      custodianName: this.resolveStaffName(input.custodianStaffId),
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    this.repo.store.stores.push(record);
    this.repo.persist();
    return record;
  }

  // ---- Items & Balances ----
  public listItems(schoolId: string): InventoryItemRecord[] {
    return this.repo.store.items
      .filter((i) => i.schoolId === schoolId)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  public createItem(
    actor: InventoryActorMeta,
    input: {
      sku: string;
      name: string;
      category: InventoryCategory;
      trackingMode: InventoryTrackingMode;
      unitOfMeasure: string;
      reorderLevel: number;
      minStockLevel: number;
      glAssetAccountCode: string;
      glExpenseAccountCode: string;
      description?: string | null;
      openingStoreId?: string | null;
      openingQty?: number;
      openingUnitCostCents?: number;
      openingBatchNumber?: string | null;
      openingExpiryDate?: string | null;
    }
  ): InventoryItemRecord {
    if (this.repo.store.items.some((i) => i.schoolId === actor.schoolId && i.sku === input.sku)) {
      throw new ApiError(409, 'SKU_EXISTS', `SKU ${input.sku} already exists.`);
    }
    const now = new Date().toISOString();
    const item: InventoryItemRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      sku: input.sku,
      name: input.name,
      category: input.category,
      trackingMode: input.trackingMode,
      unitOfMeasure: input.unitOfMeasure,
      reorderLevel: input.reorderLevel,
      minStockLevel: input.minStockLevel,
      glAssetAccountCode: input.glAssetAccountCode,
      glExpenseAccountCode: input.glExpenseAccountCode,
      description: input.description ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.repo.store.items.push(item);

    if (input.openingStoreId && (input.openingQty ?? 0) > 0) {
      const store = this.repo.store.stores.find(
        (s) => s.id === input.openingStoreId && s.schoolId === actor.schoolId
      );
      if (store) {
        this.receiveStockInternal({
          organizationId: actor.organizationId,
          schoolId: actor.schoolId,
          store,
          item,
          quantity: input.openingQty!,
          unitCostCents: input.openingUnitCostCents ?? 0,
          movementType: 'OPENING_BALANCE',
          referenceType: 'OPENING_BALANCE',
          referenceId: item.id,
          reason: 'Initial opening stock balance',
          actorUserId: actor.actorUserId,
          batchNumber: input.openingBatchNumber ?? null,
          expiryDate: input.openingExpiryDate ?? null,
          requestId: actor.requestId,
        });
      }
    }

    this.repo.persist();
    return item;
  }

  public listBalances(
    schoolId: string,
    allowedCampusIds: string[] | null,
    storeId?: string
  ): InventoryStoreBalanceView[] {
    return this.repo.store.balances
      .filter((b) => {
        if (b.schoolId !== schoolId) return false;
        if (allowedCampusIds !== null && !allowedCampusIds.includes(b.campusId)) return false;
        if (storeId && b.storeId !== storeId) return false;
        return true;
      })
      .map((b) => {
        const store = this.repo.store.stores.find((s) => s.id === b.storeId);
        const item = this.repo.store.items.find((i) => i.id === b.itemId);
        return {
          ...b,
          storeName: store?.name ?? 'Unknown Store',
          storeCode: store?.code ?? '—',
          itemName: item?.name ?? 'Unknown Item',
          sku: item?.sku ?? '—',
          category: item?.category ?? 'STATIONERY',
          unitOfMeasure: item?.unitOfMeasure ?? 'PIECE',
          reorderLevel: item?.reorderLevel ?? 0,
          isLowStock: item ? b.quantityOnHand <= item.reorderLevel : false,
        };
      })
      .sort((a, b) => a.itemName.localeCompare(b.itemName));
  }

  public getLowStockAlerts(schoolId: string, allowedCampusIds: string[] | null): InventoryStoreBalanceView[] {
    return this.listBalances(schoolId, allowedCampusIds).filter((b) => b.isLowStock);
  }

  public getExpiringBatches(
    schoolId: string,
    allowedCampusIds: string[] | null,
    windowDays = 30
  ): Array<InventoryBatchRecord & { daysRemaining: number; severity: 'EXPIRED' | 'EXPIRING_SOON' }> {
    return this.repo.store.batches
      .filter((b) => {
        if (b.schoolId !== schoolId || b.quantityRemaining <= 0) return false;
        if (allowedCampusIds !== null && !allowedCampusIds.includes(b.campusId)) return false;
        return daysUntil(b.expiryDate) <= windowDays;
      })
      .map((b) => {
        const daysRemaining = daysUntil(b.expiryDate);
        return {
          ...b,
          daysRemaining,
          severity: daysRemaining < 0 ? ('EXPIRED' as const) : ('EXPIRING_SOON' as const),
        };
      })
      .sort((a, b) => a.daysRemaining - b.daysRemaining);
  }

  // ---- Serialized Assets & HR Clearance ----
  public listAssets(schoolId: string, allowedCampusIds: string[] | null): InventoryAssetRecord[] {
    return this.repo.store.assets
      .filter((a) => a.schoolId === schoolId && (allowedCampusIds === null || allowedCampusIds.includes(a.campusId)))
      .sort((a, b) => a.assetTag.localeCompare(b.assetTag));
  }

  public createAsset(
    actor: InventoryActorMeta,
    input: {
      storeId: string;
      itemId: string;
      assetTag?: string;
      serialNumber?: string | null;
      condition: InventoryAssetCondition;
      unitCostCents: number;
      notes?: string | null;
    }
  ): InventoryAssetRecord {
    const store = this.repo.store.stores.find((s) => s.id === input.storeId && s.schoolId === actor.schoolId);
    if (!store) throw new ApiError(404, 'STORE_NOT_FOUND', 'Store not found.');
    const item = this.repo.store.items.find((i) => i.id === input.itemId && i.schoolId === actor.schoolId);
    if (!item) throw new ApiError(404, 'ITEM_NOT_FOUND', 'Inventory item not found.');

    const seq = this.repo.store.assets.filter((a) => a.schoolId === actor.schoolId).length + 1;
    const now = new Date().toISOString();
    const record: InventoryAssetRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: store.campusId,
      storeId: store.id,
      storeName: store.name,
      itemId: item.id,
      itemName: item.name,
      sku: item.sku,
      assetTag: input.assetTag?.toUpperCase() || `AST-${new Date().getUTCFullYear()}-${String(seq).padStart(4, '0')}`,
      serialNumber: input.serialNumber ?? null,
      condition: input.condition,
      unitCostCents: input.unitCostCents,
      assignedToStaffId: null,
      assignedToStaffName: null,
      assignedRoomCode: null,
      assignedAt: null,
      notes: input.notes ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.repo.store.assets.push(record);
    this.repo.persist();
    return record;
  }

  public assignAsset(
    actor: InventoryActorMeta,
    assetId: string,
    input: { assignedToStaffId?: string | null; assignedRoomCode?: string | null; notes?: string | null }
  ): InventoryAssetRecord {
    const asset = this.repo.store.assets.find((a) => a.id === assetId && a.schoolId === actor.schoolId);
    if (!asset) throw new ApiError(404, 'ASSET_NOT_FOUND', 'Asset not found.');
    asset.assignedToStaffId = input.assignedToStaffId ?? null;
    asset.assignedToStaffName = this.resolveStaffName(input.assignedToStaffId);
    asset.assignedRoomCode = input.assignedRoomCode ?? null;
    asset.assignedAt = new Date().toISOString();
    if (input.notes !== undefined) asset.notes = input.notes;
    asset.updatedAt = asset.assignedAt;
    this.repo.persist();
    return asset;
  }

  public returnAsset(
    actor: InventoryActorMeta,
    assetId: string,
    input: { condition: InventoryAssetCondition; notes?: string | null }
  ): InventoryAssetRecord {
    const asset = this.repo.store.assets.find((a) => a.id === assetId && a.schoolId === actor.schoolId);
    if (!asset) throw new ApiError(404, 'ASSET_NOT_FOUND', 'Asset not found.');
    asset.assignedToStaffId = null;
    asset.assignedToStaffName = null;
    asset.assignedRoomCode = null;
    asset.assignedAt = null;
    asset.condition = input.condition;
    if (input.notes) asset.notes = input.notes;
    asset.updatedAt = new Date().toISOString();
    this.repo.persist();
    return asset;
  }

  public getStaffAssetClearance(schoolId: string, staffId: string) {
    const assignedAssets = this.repo.store.assets.filter(
      (a) => a.schoolId === schoolId && a.assignedToStaffId === staffId
    );
    return {
      staffId,
      isCleared: assignedAssets.length === 0,
      assignedCount: assignedAssets.length,
      assignedAssets: assignedAssets.map((a) => ({
        id: a.id,
        assetTag: a.assetTag,
        itemName: a.itemName,
        serialNumber: a.serialNumber,
        condition: a.condition,
      })),
    };
  }

  public buildAssetTagsPdf(schoolId: string): Buffer {
    return buildAssetTagsPdf(this.resolveSchoolName(schoolId), this.listAssets(schoolId, null));
  }

  // ---- Movements: Department Issue, Write-Off, Ledger ----
  public issueStock(
    actor: InventoryActorMeta,
    input: { storeId: string; itemId: string; quantity: number; departmentCode: string; issuedToStaffId?: string | null; reason?: string | null }
  ): InventoryStockMovementRecord {
    const store = this.repo.store.stores.find((s) => s.id === input.storeId && s.schoolId === actor.schoolId);
    if (!store) throw new ApiError(404, 'STORE_NOT_FOUND', 'Store not found.');
    this.assertCampus(actor.allowedCampusIds, store.campusId);
    const item = this.repo.store.items.find((i) => i.id === input.itemId && i.schoolId === actor.schoolId);
    if (!item) throw new ApiError(404, 'ITEM_NOT_FOUND', 'Item not found.');

    const bal = this.getOrCreateBalance(actor.schoolId, store.campusId, store.id, item.id);
    const available = bal.quantityOnHand - bal.reservedQuantity;
    if (input.quantity > available) {
      throw new ApiError(409, 'INSUFFICIENT_STOCK', `Only ${available} ${item.unitOfMeasure} available in ${store.name}.`);
    }

    // FEFO deduction for BATCH_EXPIRY items
    if (item.trackingMode === 'BATCH_EXPIRY') {
      let remaining = input.quantity;
      const batches = this.repo.store.batches
        .filter((b) => b.storeId === store.id && b.itemId === item.id && b.quantityRemaining > 0)
        .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
      for (const batch of batches) {
        if (remaining <= 0) break;
        const take = Math.min(batch.quantityRemaining, remaining);
        batch.quantityRemaining = Number((batch.quantityRemaining - take).toFixed(3));
        remaining = Number((remaining - take).toFixed(3));
        batch.updatedAt = new Date().toISOString();
      }
    }

    const unitCost = bal.weightedAvgUnitCostCents;
    const totalValueCents = Math.round(input.quantity * unitCost);
    bal.quantityOnHand = Number((bal.quantityOnHand - input.quantity).toFixed(3));
    bal.totalValuationCents = Math.round(bal.quantityOnHand * unitCost);
    bal.updatedAt = new Date().toISOString();

    const movement: InventoryStockMovementRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: store.campusId,
      storeId: store.id,
      storeName: store.name,
      itemId: item.id,
      itemName: item.name,
      sku: item.sku,
      movementType: 'DEPARTMENT_ISSUE',
      quantityDelta: -input.quantity,
      unitCostCents: unitCost,
      totalValueCents,
      balanceAfterQty: bal.quantityOnHand,
      referenceType: 'DEPARTMENT_ISSUE',
      referenceId: input.departmentCode,
      departmentCode: input.departmentCode,
      issuedToStaffId: input.issuedToStaffId ?? null,
      issuedToStaffName: this.resolveStaffName(input.issuedToStaffId),
      reason: input.reason ?? `Issued to ${input.departmentCode}`,
      actorUserId: actor.actorUserId,
      createdAt: bal.updatedAt,
    };
    this.repo.store.movements.push(movement);
    this.repo.persist();

    // Emit accounting event: DR 5310/5320 / CR 1310
    if (totalValueCents > 0) {
      this.events.emit({
        name: 'inventory.department_issued',
        occurredAt: movement.createdAt,
        requestId: actor.requestId,
        actorUserId: actor.actorUserId,
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        campusId: store.campusId,
        payload: {
          movementId: movement.id,
          itemName: item.name,
          sku: item.sku,
          departmentCode: input.departmentCode,
          glAssetAccountCode: item.glAssetAccountCode || '1310',
          glExpenseAccountCode: item.glExpenseAccountCode || '5310',
          amountCents: totalValueCents,
        },
      });
    }

    this.checkLowStockAlert(actor.organizationId, actor.schoolId, store, item, bal, actor.requestId, actor.actorUserId);
    return movement;
  }

  public writeOffStock(
    actor: InventoryActorMeta,
    input: { storeId: string; itemId: string; quantity: number; reason: string; batchId?: string | null }
  ): InventoryStockMovementRecord {
    const store = this.repo.store.stores.find((s) => s.id === input.storeId && s.schoolId === actor.schoolId);
    if (!store) throw new ApiError(404, 'STORE_NOT_FOUND', 'Store not found.');
    const item = this.repo.store.items.find((i) => i.id === input.itemId && i.schoolId === actor.schoolId);
    if (!item) throw new ApiError(404, 'ITEM_NOT_FOUND', 'Item not found.');

    const bal = this.getOrCreateBalance(actor.schoolId, store.campusId, store.id, item.id);
    if (input.quantity > bal.quantityOnHand) {
      throw new ApiError(409, 'INSUFFICIENT_STOCK', `Cannot write off more than ${bal.quantityOnHand}.`);
    }
    const unitCost = bal.weightedAvgUnitCostCents;
    const totalValueCents = Math.round(input.quantity * unitCost);
    bal.quantityOnHand = Number((bal.quantityOnHand - input.quantity).toFixed(3));
    bal.totalValuationCents = Math.round(bal.quantityOnHand * unitCost);
    bal.updatedAt = new Date().toISOString();

    if (input.batchId) {
      const batch = this.repo.store.batches.find((b) => b.id === input.batchId && b.schoolId === actor.schoolId);
      if (batch) {
        batch.quantityRemaining = Math.max(0, Number((batch.quantityRemaining - input.quantity).toFixed(3)));
        batch.updatedAt = bal.updatedAt;
      }
    }

    const movement: InventoryStockMovementRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: store.campusId,
      storeId: store.id,
      storeName: store.name,
      itemId: item.id,
      itemName: item.name,
      sku: item.sku,
      movementType: 'WRITE_OFF',
      quantityDelta: -input.quantity,
      unitCostCents: unitCost,
      totalValueCents,
      balanceAfterQty: bal.quantityOnHand,
      referenceType: 'WRITE_OFF',
      referenceId: null,
      departmentCode: null,
      issuedToStaffId: null,
      issuedToStaffName: null,
      reason: input.reason,
      actorUserId: actor.actorUserId,
      createdAt: bal.updatedAt,
    };
    this.repo.store.movements.push(movement);
    this.repo.persist();

    if (totalValueCents > 0) {
      this.events.emit({
        name: 'inventory.stocktake_adjusted',
        occurredAt: movement.createdAt,
        requestId: actor.requestId,
        actorUserId: actor.actorUserId,
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        campusId: store.campusId,
        payload: {
          referenceId: movement.id,
          varianceValueCents: -totalValueCents,
          description: `Stock write-off: ${item.name} (${input.reason})`,
        },
      });
    }
    return movement;
  }

  public getItemLedger(schoolId: string, itemId?: string): InventoryStockMovementRecord[] {
    return this.repo.store.movements
      .filter((m) => m.schoolId === schoolId && (!itemId || m.itemId === itemId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  // ---- Inter-Campus Transfers ----
  public listTransfers(schoolId: string): InventoryTransferRecord[] {
    return this.repo.store.transfers
      .filter((t) => t.schoolId === schoolId)
      .sort((a, b) => b.dispatchedAt.localeCompare(a.dispatchedAt));
  }

  public dispatchTransfer(
    actor: InventoryActorMeta,
    input: { fromStoreId: string; toStoreId: string; itemId: string; quantity: number; notes?: string | null }
  ): InventoryTransferRecord {
    if (input.fromStoreId === input.toStoreId) {
      throw new ApiError(400, 'SAME_STORE', 'Source and destination stores must be different.');
    }
    const fromStore = this.repo.store.stores.find((s) => s.id === input.fromStoreId && s.schoolId === actor.schoolId);
    const toStore = this.repo.store.stores.find((s) => s.id === input.toStoreId && s.schoolId === actor.schoolId);
    if (!fromStore || !toStore) throw new ApiError(404, 'STORE_NOT_FOUND', 'Store not found.');
    const item = this.repo.store.items.find((i) => i.id === input.itemId && i.schoolId === actor.schoolId);
    if (!item) throw new ApiError(404, 'ITEM_NOT_FOUND', 'Item not found.');

    const bal = this.getOrCreateBalance(actor.schoolId, fromStore.campusId, fromStore.id, item.id);
    if (input.quantity > bal.quantityOnHand - bal.reservedQuantity) {
      throw new ApiError(409, 'INSUFFICIENT_STOCK', 'Insufficient available stock to transfer.');
    }
    const unitCost = bal.weightedAvgUnitCostCents;
    bal.quantityOnHand = Number((bal.quantityOnHand - input.quantity).toFixed(3));
    bal.totalValuationCents = Math.round(bal.quantityOnHand * unitCost);
    const now = new Date().toISOString();
    bal.updatedAt = now;

    const seq = this.repo.store.transfers.filter((t) => t.schoolId === actor.schoolId).length + 1;
    const transfer: InventoryTransferRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      transferNumber: `TRF-${new Date().getUTCFullYear()}-${String(seq).padStart(4, '0')}`,
      fromStoreId: fromStore.id,
      fromStoreName: fromStore.name,
      fromCampusId: fromStore.campusId,
      toStoreId: toStore.id,
      toStoreName: toStore.name,
      toCampusId: toStore.campusId,
      itemId: item.id,
      itemName: item.name,
      sku: item.sku,
      quantity: input.quantity,
      unitCostCents: unitCost,
      status: 'IN_TRANSIT',
      dispatchedByUserId: actor.actorUserId,
      dispatchedAt: now,
      receivedByUserId: null,
      receivedAt: null,
      notes: input.notes ?? null,
    };
    this.repo.store.transfers.push(transfer);
    this.repo.store.movements.push({
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: fromStore.campusId,
      storeId: fromStore.id,
      storeName: fromStore.name,
      itemId: item.id,
      itemName: item.name,
      sku: item.sku,
      movementType: 'INTER_CAMPUS_DISPATCH',
      quantityDelta: -input.quantity,
      unitCostCents: unitCost,
      totalValueCents: Math.round(input.quantity * unitCost),
      balanceAfterQty: bal.quantityOnHand,
      referenceType: 'TRANSFER',
      referenceId: transfer.id,
      departmentCode: null,
      issuedToStaffId: null,
      issuedToStaffName: null,
      reason: `Dispatched to ${toStore.name} (${transfer.transferNumber})`,
      actorUserId: actor.actorUserId,
      createdAt: now,
    });
    this.repo.persist();
    return transfer;
  }

  public receiveTransfer(actor: InventoryActorMeta, transferId: string): InventoryTransferRecord {
    const transfer = this.repo.store.transfers.find(
      (t) => t.id === transferId && t.schoolId === actor.schoolId
    );
    if (!transfer) throw new ApiError(404, 'TRANSFER_NOT_FOUND', 'Transfer not found.');
    if (transfer.status !== 'IN_TRANSIT') {
      throw new ApiError(409, 'INVALID_TRANSFER_STATUS', `Transfer is already ${transfer.status}.`);
    }
    const toStore = this.repo.store.stores.find((s) => s.id === transfer.toStoreId);
    const item = this.repo.store.items.find((i) => i.id === transfer.itemId);
    if (!toStore || !item) throw new ApiError(404, 'TRANSFER_TARGET_MISSING', 'Store or item missing.');

    this.receiveStockInternal({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      store: toStore,
      item,
      quantity: transfer.quantity,
      unitCostCents: transfer.unitCostCents,
      movementType: 'INTER_CAMPUS_RECEIVE',
      referenceType: 'TRANSFER',
      referenceId: transfer.id,
      reason: `Received from ${transfer.fromStoreName} (${transfer.transferNumber})`,
      actorUserId: actor.actorUserId,
      requestId: actor.requestId,
    });

    transfer.status = 'RECEIVED';
    transfer.receivedByUserId = actor.actorUserId;
    transfer.receivedAt = new Date().toISOString();
    this.repo.persist();
    return transfer;
  }

  // ---- Blind Physical Stocktakes ----
  public listStocktakes(schoolId: string): InventoryStocktakeWithLines[] {
    return this.repo.store.stocktakes
      .filter((st) => st.schoolId === schoolId)
      .map((st) => ({
        ...st,
        lines: this.repo.store.stocktakeLines.filter((l) => l.stocktakeId === st.id),
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public createStocktake(
    actor: InventoryActorMeta,
    input: { storeId: string; notes?: string | null }
  ): InventoryStocktakeWithLines {
    const store = this.repo.store.stores.find((s) => s.id === input.storeId && s.schoolId === actor.schoolId);
    if (!store) throw new ApiError(404, 'STORE_NOT_FOUND', 'Store not found.');
    const now = new Date().toISOString();
    const seq = this.repo.store.stocktakes.filter((s) => s.schoolId === actor.schoolId).length + 1;
    const record: InventoryStocktakeRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: store.campusId,
      stocktakeNumber: `STK-${new Date().getUTCFullYear()}-${String(seq).padStart(4, '0')}`,
      storeId: store.id,
      storeName: store.name,
      status: 'COUNTING',
      createdByUserId: actor.actorUserId,
      submittedByUserId: null,
      submittedAt: null,
      approvedByUserId: null,
      approvedAt: null,
      totalVarianceValueCents: 0,
      notes: input.notes ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.repo.store.stocktakes.push(record);

    const storeBalances = this.repo.store.balances.filter(
      (b) => b.schoolId === actor.schoolId && b.storeId === store.id
    );
    const lines: InventoryStocktakeLineRecord[] = storeBalances.map((b) => {
      const item = this.repo.store.items.find((i) => i.id === b.itemId);
      const line: InventoryStocktakeLineRecord = {
        id: generateUuid(),
        stocktakeId: record.id,
        itemId: b.itemId,
        sku: item?.sku ?? '—',
        itemName: item?.name ?? 'Unknown Item',
        unitOfMeasure: item?.unitOfMeasure ?? 'PIECE',
        systemSnapshotQty: b.quantityOnHand,
        snapshotUnitCostCents: b.weightedAvgUnitCostCents,
        physicalCountedQty: null,
        recountQty: null,
        varianceQty: null,
        varianceValueCents: null,
      };
      this.repo.store.stocktakeLines.push(line);
      return line;
    });

    this.repo.persist();
    return { ...record, lines };
  }

  public getBlindSheetPdf(schoolId: string, stocktakeId: string): Buffer {
    const st = this.listStocktakes(schoolId).find((s) => s.id === stocktakeId);
    if (!st) throw new ApiError(404, 'STOCKTAKE_NOT_FOUND', 'Stocktake not found.');
    return buildBlindStocktakeSheetPdf(this.resolveSchoolName(schoolId), st);
  }

  public submitStocktakeCounts(
    actor: InventoryActorMeta,
    stocktakeId: string,
    counts: Array<{ lineId: string; physicalCountedQty: number; recountQty?: number | null }>
  ): InventoryStocktakeWithLines {
    const st = this.repo.store.stocktakes.find(
      (s) => s.id === stocktakeId && s.schoolId === actor.schoolId
    );
    if (!st) throw new ApiError(404, 'STOCKTAKE_NOT_FOUND', 'Stocktake not found.');
    if (st.status === 'APPROVED') {
      throw new ApiError(409, 'STOCKTAKE_LOCKED', 'Approved stocktakes cannot be edited.');
    }

    let totalVarCents = 0;
    const lines = this.repo.store.stocktakeLines.filter((l) => l.stocktakeId === st.id);
    for (const c of counts) {
      const line = lines.find((l) => l.id === c.lineId);
      if (!line) continue;
      line.physicalCountedQty = c.physicalCountedQty;
      line.recountQty = c.recountQty ?? null;
      const effectiveQty = c.recountQty ?? c.physicalCountedQty;
      const v = computeStocktakeVariance(line.systemSnapshotQty, effectiveQty, line.snapshotUnitCostCents);
      line.varianceQty = v.varianceQty;
      line.varianceValueCents = v.varianceValueCents;
      totalVarCents += v.varianceValueCents;
    }

    st.status = 'SUBMITTED';
    st.submittedByUserId = actor.actorUserId;
    st.submittedAt = new Date().toISOString();
    st.totalVarianceValueCents = totalVarCents;
    st.updatedAt = st.submittedAt;
    this.repo.persist();
    return { ...st, lines };
  }

  public approveStocktake(actor: InventoryActorMeta, stocktakeId: string): InventoryStocktakeWithLines {
    const st = this.repo.store.stocktakes.find(
      (s) => s.id === stocktakeId && s.schoolId === actor.schoolId
    );
    if (!st) throw new ApiError(404, 'STOCKTAKE_NOT_FOUND', 'Stocktake not found.');
    if (st.status !== 'SUBMITTED') {
      throw new ApiError(409, 'INVALID_STOCKTAKE_STATUS', 'Only submitted stocktakes can be approved.');
    }
    if (st.submittedByUserId === actor.actorUserId) {
      throw new ApiError(
        403,
        'MAKER_CHECKER_VIOLATION',
        'Segregation of duties: the submitter cannot approve their own physical stocktake.'
      );
    }

    const store = this.repo.store.stores.find((s) => s.id === st.storeId);
    const lines = this.repo.store.stocktakeLines.filter((l) => l.stocktakeId === st.id);
    const now = new Date().toISOString();

    for (const line of lines) {
      const variance = line.varianceQty ?? 0;
      if (variance === 0 || !store) continue;
      const bal = this.getOrCreateBalance(actor.schoolId, store.campusId, store.id, line.itemId);
      bal.quantityOnHand = Math.max(0, Number((bal.quantityOnHand + variance).toFixed(3)));
      bal.totalValuationCents = Math.round(bal.quantityOnHand * bal.weightedAvgUnitCostCents);
      bal.updatedAt = now;

      this.repo.store.movements.push({
        id: generateUuid(),
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        campusId: store.campusId,
        storeId: store.id,
        storeName: store.name,
        itemId: line.itemId,
        itemName: line.itemName,
        sku: line.sku,
        movementType: 'STOCKTAKE_ADJUSTMENT',
        quantityDelta: variance,
        unitCostCents: line.snapshotUnitCostCents,
        totalValueCents: Math.abs(line.varianceValueCents ?? 0),
        balanceAfterQty: bal.quantityOnHand,
        referenceType: 'STOCKTAKE',
        referenceId: st.id,
        departmentCode: null,
        issuedToStaffId: null,
        issuedToStaffName: null,
        reason: `Approved blind stocktake ${st.stocktakeNumber}`,
        actorUserId: actor.actorUserId,
        createdAt: now,
      });
    }

    st.status = 'APPROVED';
    st.approvedByUserId = actor.actorUserId;
    st.approvedAt = now;
    st.updatedAt = now;
    this.repo.persist();

    if (st.totalVarianceValueCents !== 0) {
      this.events.emit({
        name: 'inventory.stocktake_adjusted',
        occurredAt: now,
        requestId: actor.requestId,
        actorUserId: actor.actorUserId,
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        campusId: st.campusId,
        payload: {
          referenceId: st.id,
          varianceValueCents: st.totalVarianceValueCents,
          description: `Approved physical stocktake variance (${st.stocktakeNumber})`,
        },
      });
    }

    return { ...st, lines };
  }
}
