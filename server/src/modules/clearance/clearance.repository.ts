import { Inject, Injectable } from '@nestjs/common';
import { TOKENS } from '../../common/constants/tokens.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import type { StudentClearanceRecord } from './clearance.types.ts';

@Injectable()
export class ClearanceRepository {
  constructor(@Inject(TOKENS.DB) private readonly db: DarasaDatabase) {}

  private get clearances(): StudentClearanceRecord[] {
    const tables = this.db.tables as { studentClearances?: StudentClearanceRecord[] };
    if (!Array.isArray(tables.studentClearances)) {
      tables.studentClearances = [];
    }
    return tables.studentClearances;
  }

  public listBySchool(schoolId: string): StudentClearanceRecord[] {
    return this.clearances.filter((c) => c.schoolId === schoolId);
  }

  public findById(schoolId: string, clearanceId: string): StudentClearanceRecord | null {
    return this.clearances.find((c) => c.schoolId === schoolId && c.id === clearanceId) ?? null;
  }

  public findSchoolName(schoolId: string): string {
    const school = this.db.tables.schools.find((s) => s.id === schoolId);
    return school?.name ?? 'Darasa360° School';
  }

  public insert(record: StudentClearanceRecord): StudentClearanceRecord {
    this.clearances.push(record);
    this.db.flushClearanceState();
    return record;
  }

  public save(): void {
    this.db.flushClearanceState();
  }
}
