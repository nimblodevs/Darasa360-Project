import type { DarasaDatabase } from '../../core/db.ts';
import {
  createEmptyLibraryState,
  type LibraryStoreState,
} from './library.types.ts';

export class LibraryRepository {
  constructor(private readonly db: DarasaDatabase) {}

  public get store(): LibraryStoreState {
    const tables = this.db.tables as { library?: LibraryStoreState };
    if (!tables.library) {
      tables.library = createEmptyLibraryState();
    }
    return tables.library;
  }

  public getDb(): DarasaDatabase {
    return this.db;
  }

  public persist(): void {
    this.db.flushLibraryState();
  }
}
