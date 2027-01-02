export { InventoryModule } from './inventory.module.ts';
export { InventoryRepository } from './inventory.repository.ts';
export { InventoryService } from './inventory.service.ts';
export {
  computeStocktakeVariance,
  recalculateWeightedAverageCost,
  type WacCalculationInput,
  type WacCalculationResult,
} from './inventory-valuation.engine.ts';
export {
  createEmptyInventoryState,
  type InventoryAssetCondition,
  type InventoryAssetRecord,
  type InventoryBatchRecord,
  type InventoryCategory,
  type InventoryItemRecord,
  type InventoryMovementType,
  type InventoryStockMovementRecord,
  type InventoryStocktakeLineRecord,
  type InventoryStocktakeRecord,
  type InventoryStocktakeStatus,
  type InventoryStocktakeWithLines,
  type InventoryStoreBalanceRecord,
  type InventoryStoreBalanceView,
  type InventoryStoreRecord,
  type InventoryStoreState,
  type InventoryStoreType,
  type InventoryTrackingMode,
  type InventoryTransferRecord,
  type InventoryTransferStatus,
} from './inventory.types.ts';

export const INVENTORY_CONTRACT = Symbol('INVENTORY_CONTRACT');
