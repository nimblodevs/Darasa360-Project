import { Inject, Injectable } from '@nestjs/common';
import { TOKENS } from '../../common/constants/tokens.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import type { PromissoryNoteRecord } from './promissory.types.ts';

@Injectable()
export class PromissoryRepository {
  constructor(@Inject(TOKENS.DB) private readonly db: DarasaDatabase) {}

  private get notes(): PromissoryNoteRecord[] {
    const tables = this.db.tables as { promissoryNotes?: PromissoryNoteRecord[] };
    if (!Array.isArray(tables.promissoryNotes)) {
      tables.promissoryNotes = [];
    }
    return tables.promissoryNotes;
  }

  public listBySchool(schoolId: string): PromissoryNoteRecord[] {
    return this.notes.filter((n) => n.schoolId === schoolId);
  }

  public findById(schoolId: string, noteId: string): PromissoryNoteRecord | null {
    return this.notes.find((n) => n.schoolId === schoolId && n.id === noteId) ?? null;
  }

  public insert(record: PromissoryNoteRecord): PromissoryNoteRecord {
    this.notes.push(record);
    this.db.flushPromissoryState();
    return record;
  }

  public save(): void {
    this.db.flushPromissoryState();
  }
}
