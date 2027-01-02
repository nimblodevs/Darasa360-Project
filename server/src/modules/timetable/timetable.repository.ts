import { Injectable } from '@nestjs/common';
import type { DarasaDatabase } from '../../core/db.ts';

@Injectable()
export class TimetableRepository {
  constructor(private readonly db: DarasaDatabase) {}

  public async getTimetableById(id: string) {
    return { id, status: 'DRAFT', schoolId: 'default-school' };
  }

  public async listSlots(timetableId: string) {
    return [];
  }

  public async saveSlot(slot: any) {
    return slot;
  }
}
