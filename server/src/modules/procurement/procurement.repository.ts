import type { DarasaDatabase } from '../../core/db.ts';
import {
  createEmptyProcurementState,
  type ProcurementStoreState,
} from './procurement.types.ts';

export class ProcurementRepository {
  constructor(private readonly db: DarasaDatabase) {}

  public get store(): ProcurementStoreState {
    const tables = this.db.tables as { procurement?: ProcurementStoreState };
    if (!tables.procurement) {
      tables.procurement = createEmptyProcurementState();
    }
    return tables.procurement;
  }

  public getDb(): DarasaDatabase {
    return this.db;
  }

  public persist(): void {
    this.db.flushProcurementState();
  }
}
