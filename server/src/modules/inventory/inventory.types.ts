export type InventoryStoreType =
  | 'MAIN_STORE'
  | 'CATERING_KITCHEN'
  | 'SCIENCE_LAB'
  | 'ICT_VAULT'
  | 'UNIFORM_SHOP';

export type InventoryCategory =
  | 'CATERING_FOOD'
  | 'STATIONERY'
  | 'LAB_CHEMICALS'
  | 'CLEANING_MAINTENANCE'
  | 'UNIFORMS_SPORTS'
  | 'ICT_EQUIPMENT'
  | 'FURNITURE';

export type InventoryTrackingMode =
  | 'CONSUMABLE_QUANTITY'
  | 'BATCH_EXPIRY'
  | 'SERIALIZED_ASSET';

export type InventoryAssetCondition =
  | 'NEW'
  | 'GOOD'
  | 'FAIR'
  | 'NEEDS_REPAIR'
  | 'CONDEMNED';

export type InventoryMovementType =
  | 'OPENING_BALANCE'
  | 'PROCUREMENT_RECEIPT'
  | 'DEPARTMENT_ISSUE'
  | 'INTER_CAMPUS_DISPATCH'
  | 'INTER_CAMPUS_RECEIVE'
  | 'WRITE_OFF'
  | 'STOCKTAKE_ADJUSTMENT';

export type InventoryTransferStatus = 'IN_TRANSIT' | 'RECEIVED' | 'CANCELLED';

export type InventoryStocktakeStatus = 'DRAFT' | 'COUNTING' | 'SUBMITTED' | 'APPROVED';

export interface InventoryStoreRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  code: string;
  name: string;
  storeType: InventoryStoreType;
  custodianStaffId: string | null;
  custodianName: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryItemRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  sku: string;
  name: string;
  category: InventoryCategory;
  trackingMode: InventoryTrackingMode;
  unitOfMeasure: string;
  reorderLevel: number;
  minStockLevel: number;
  glAssetAccountCode: string; // default 1310
  glExpenseAccountCode: string; // 5310, 5320, 5330, etc.
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryStoreBalanceRecord {
  id: string;
  schoolId: string;
  campusId: string;
  storeId: string;
  itemId: string;
  quantityOnHand: number;
  reservedQuantity: number;
  weightedAvgUnitCostCents: number;
  totalValuationCents: number;
  updatedAt: string;
}

export interface InventoryStoreBalanceView extends InventoryStoreBalanceRecord {
  storeName: string;
  storeCode: string;
  itemName: string;
  sku: string;
  category: InventoryCategory;
  unitOfMeasure: string;
  reorderLevel: number;
  isLowStock: boolean;
}

export interface InventoryBatchRecord {
  id: string;
  schoolId: string;
  campusId: string;
  storeId: string;
  itemId: string;
  itemName: string;
  sku: string;
  batchNumber: string;
  expiryDate: string; // YYYY-MM-DD
  quantityRemaining: number;
  unitCostCents: number;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryAssetRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  storeId: string;
  storeName: string;
  itemId: string;
  itemName: string;
  sku: string;
  assetTag: string;
  serialNumber: string | null;
  condition: InventoryAssetCondition;
  unitCostCents: number;
  assignedToStaffId: string | null;
  assignedToStaffName: string | null;
  assignedRoomCode: string | null;
  assignedAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryStockMovementRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  storeId: string;
  storeName: string;
  itemId: string;
  itemName: string;
  sku: string;
  movementType: InventoryMovementType;
  quantityDelta: number; // + for receipt/receive, - for issue/dispatch/write-off
  unitCostCents: number;
  totalValueCents: number;
  balanceAfterQty: number;
  referenceType: string | null;
  referenceId: string | null;
  departmentCode: string | null;
  issuedToStaffId: string | null;
  issuedToStaffName: string | null;
  reason: string | null;
  actorUserId: string | null;
  createdAt: string;
}

export interface InventoryTransferRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  transferNumber: string;
  fromStoreId: string;
  fromStoreName: string;
  fromCampusId: string;
  toStoreId: string;
  toStoreName: string;
  toCampusId: string;
  itemId: string;
  itemName: string;
  sku: string;
  quantity: number;
  unitCostCents: number;
  status: InventoryTransferStatus;
  dispatchedByUserId: string;
  dispatchedAt: string;
  receivedByUserId: string | null;
  receivedAt: string | null;
  notes: string | null;
}

export interface InventoryStocktakeLineRecord {
  id: string;
  stocktakeId: string;
  itemId: string;
  sku: string;
  itemName: string;
  unitOfMeasure: string;
  systemSnapshotQty: number;
  snapshotUnitCostCents: number;
  physicalCountedQty: number | null;
  recountQty: number | null;
  varianceQty: number | null;
  varianceValueCents: number | null;
}

export interface InventoryStocktakeRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  stocktakeNumber: string;
  storeId: string;
  storeName: string;
  status: InventoryStocktakeStatus;
  createdByUserId: string;
  submittedByUserId: string | null;
  submittedAt: string | null;
  approvedByUserId: string | null;
  approvedAt: string | null;
  totalVarianceValueCents: number;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryStocktakeWithLines extends InventoryStocktakeRecord {
  lines: InventoryStocktakeLineRecord[];
}

export interface InventoryStoreState {
  stores: InventoryStoreRecord[];
  items: InventoryItemRecord[];
  balances: InventoryStoreBalanceRecord[];
  batches: InventoryBatchRecord[];
  assets: InventoryAssetRecord[];
  movements: InventoryStockMovementRecord[];
  transfers: InventoryTransferRecord[];
  stocktakes: InventoryStocktakeRecord[];
  stocktakeLines: InventoryStocktakeLineRecord[];
}

export function createEmptyInventoryState(): InventoryStoreState {
  return {
    stores: [],
    items: [],
    balances: [],
    batches: [],
    assets: [],
    movements: [],
    transfers: [],
    stocktakes: [],
    stocktakeLines: [],
  };
}
