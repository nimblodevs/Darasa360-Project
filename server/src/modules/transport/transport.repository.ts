import type { DarasaDatabase } from '../../core/db.ts';
import {
  createEmptyTransportState,
  type TransportStoreState,
} from './transport.types.ts';

export class TransportRepository {
  constructor(private readonly db: DarasaDatabase) {}

  public get store(): TransportStoreState {
    const tables = this.db.tables as { transport?: TransportStoreState };
    if (!tables.transport) {
      tables.transport = createEmptyTransportState();
    }
    return tables.transport;
  }

  public getDb(): DarasaDatabase {
    return this.db;
  }

  public persist(): void {
    this.db.flushTransportState();
  }
}
