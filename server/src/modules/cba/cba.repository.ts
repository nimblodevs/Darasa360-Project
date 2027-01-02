import { Inject, Injectable } from '@nestjs/common';
import { TOKENS } from '../../common/constants/tokens.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import type { CbaAssessmentRecord, CbaScoreRecord, CbaStoreState } from './cba.types.ts';

@Injectable()
export class CbaRepository {
  constructor(@Inject(TOKENS.DB) private readonly db: DarasaDatabase) {}

  private get store(): CbaStoreState {
    const tables = this.db.tables as { cba?: CbaStoreState };
    if (!tables.cba) {
      tables.cba = { assessments: [], scores: [] };
    }
    return tables.cba;
  }

  public listAssessmentsBySchool(schoolId: string): CbaAssessmentRecord[] {
    return this.store.assessments.filter((a) => a.schoolId === schoolId);
  }

  public findAssessmentById(schoolId: string, assessmentId: string): CbaAssessmentRecord | null {
    return this.store.assessments.find((a) => a.schoolId === schoolId && a.id === assessmentId) ?? null;
  }

  public insertAssessment(record: CbaAssessmentRecord): CbaAssessmentRecord {
    this.store.assessments.push(record);
    this.db.flushCbaState();
    return record;
  }

  public listScores(schoolId: string, assessmentId: string): CbaScoreRecord[] {
    return this.store.scores.filter((s) => s.schoolId === schoolId && s.assessmentId === assessmentId);
  }

  public upsertScore(record: CbaScoreRecord): CbaScoreRecord {
    const idx = this.store.scores.findIndex(
      (s) =>
        s.schoolId === record.schoolId &&
        s.assessmentId === record.assessmentId &&
        s.studentId === record.studentId
    );
    if (idx >= 0) {
      this.store.scores[idx] = { ...this.store.scores[idx], ...record, id: this.store.scores[idx].id };
      return this.store.scores[idx];
    }
    this.store.scores.push(record);
    return record;
  }

  public save(): void {
    this.db.flushCbaState();
  }
}
