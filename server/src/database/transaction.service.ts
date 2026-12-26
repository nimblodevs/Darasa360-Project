import type { DarasaDatabase } from '../core/db.ts';

export class TransactionService {
  constructor(private readonly db: DarasaDatabase) {}

  withTransaction<T>(fn: () => T): T {
    return this.db.transaction(fn);
  }
}
