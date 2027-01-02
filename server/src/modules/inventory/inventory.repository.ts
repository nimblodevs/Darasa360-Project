import type { DarasaDatabase } from '../../core/db.ts';
import {
  createEmptyInventoryState,
  type InventoryStoreState,
} from './inventory.types.ts';

export class InventoryRepository {
  constructor(private readonly db: DarasaDatabase) {}

  public get store(): InventoryStoreState {
    const tables = this.db.tables as { inventory?: InventoryStoreState };
    if (!tables.inventory) {
      tables.inventory = createEmptyInventoryState();
    }
    return tables.inventory;
  }

  public getDb(): DarasaDatabase {
    return this.db;
  }

  public persist(): void {
    this.db.flushInventoryState();
  }
}
