import { Inject, Injectable } from '@nestjs/common';
import { ApiError } from '../../common/errors/app-error.ts';
import { generateUuid } from '../../core/crypto.ts';
import { CbaRepository } from './cba.repository.ts';
import type { CreateCbaAssessmentInput, RecordCbaScoresInput } from './cba.schema.ts';
import type {
  CbaAssessmentRecord,
  CbaAssessmentWithStats,
  CbaDistribution,
  CbaScoreRecord,
  PerformanceLevel,
} from './cba.types.ts';

function csvCell(value: unknown): string {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function computeKnecPerformanceLevel(percentage: number): PerformanceLevel {
  if (percentage >= 80) return 'EE';
  if (percentage >= 60) return 'ME';
  if (percentage >= 40) return 'AE';
  return 'BE';
}

@Injectable()
export class CbaService {
  constructor(@Inject(CbaRepository) private readonly repo: CbaRepository) {}

  private buildDistribution(scores: CbaScoreRecord[]): CbaDistribution {
    const dist: CbaDistribution = {
      EE: 0,
      ME: 0,
      AE: 0,
      BE: 0,
      totalScored: scores.length,
      averagePercentage: 0,
    };
    if (scores.length === 0) return dist;
    let sum = 0;
    for (const s of scores) {
      dist[s.performanceLevel] += 1;
      sum += s.percentage;
    }
    dist.averagePercentage = Math.round((sum / scores.length) * 100) / 100;
    return dist;
  }

  public listAssessments(
    schoolId: string,
    filters?: { gradeLevel?: string; academicYear?: string; term?: string }
  ): CbaAssessmentWithStats[] {
    return this.repo
      .listAssessmentsBySchool(schoolId)
      .filter((a) => (!filters?.gradeLevel ? true : a.gradeLevel === filters.gradeLevel))
      .filter((a) => (!filters?.academicYear ? true : a.academicYear === filters.academicYear))
      .filter((a) => (!filters?.term ? true : a.term === filters.term))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((a) => ({
        ...a,
        distribution: this.buildDistribution(this.repo.listScores(schoolId, a.id)),
      }));
  }

  public createAssessment(
    schoolId: string,
    actorUserId: string,
    input: CreateCbaAssessmentInput
  ): CbaAssessmentRecord {
    const now = new Date().toISOString();
    const record: CbaAssessmentRecord = {
      id: generateUuid(),
      schoolId,
      gradeLevel: input.gradeLevel,
      academicYear: input.academicYear,
      term: input.term,
      learningArea: input.learningArea,
      assessmentType: input.assessmentType,
      outOf: input.outOf,
      title: input.title ?? null,
      createdByUserId: actorUserId,
      createdAt: now,
      updatedAt: now,
    };
    return this.repo.insertAssessment(record);
  }

  public listScores(
    schoolId: string,
    assessmentId: string
  ): { assessment: CbaAssessmentRecord; scores: CbaScoreRecord[]; distribution: CbaDistribution } {
    const assessment = this.repo.findAssessmentById(schoolId, assessmentId);
    if (!assessment) {
      throw new ApiError(404, 'NOT_FOUND', 'CBA assessment not found.');
    }
    const scores = this.repo.listScores(schoolId, assessmentId);
    return { assessment, scores, distribution: this.buildDistribution(scores) };
  }

  public recordScores(
    schoolId: string,
    assessmentId: string,
    actorUserId: string,
    input: RecordCbaScoresInput
  ): { scores: CbaScoreRecord[]; distribution: CbaDistribution } {
    const assessment = this.repo.findAssessmentById(schoolId, assessmentId);
    if (!assessment) {
      throw new ApiError(404, 'NOT_FOUND', 'CBA assessment not found.');
    }

    const now = new Date().toISOString();
    const saved: CbaScoreRecord[] = [];
    for (const entry of input.scores) {
      if (entry.score > assessment.outOf) {
        throw new ApiError(
          400,
          'VALIDATION_ERROR',
          `Score ${entry.score} for student ${entry.studentId} exceeds outOf (${assessment.outOf}).`
        );
      }
      const percentage = Math.round(((entry.score / assessment.outOf) * 100) * 100) / 100;
      const record = this.repo.upsertScore({
        id: generateUuid(),
        schoolId,
        assessmentId,
        studentId: entry.studentId,
        assessmentNumber: entry.assessmentNumber ?? null,
        studentName: entry.studentName ?? null,
        score: entry.score,
        percentage,
        performanceLevel: computeKnecPerformanceLevel(percentage),
        remarks: entry.remarks ?? null,
        recordedByUserId: actorUserId,
        recordedAt: now,
      });
      saved.push(record);
    }

    this.repo.save();
    const allScores = this.repo.listScores(schoolId, assessmentId);
    return { scores: saved, distribution: this.buildDistribution(allScores) };
  }

  public exportKnecCsv(schoolId: string, assessmentId: string): { filename: string; csv: string } {
    const { assessment, scores } = this.listScores(schoolId, assessmentId);
    const headers = [
      'Assessment Number',
      'Learner Name',
      'Student ID',
      'Grade Level',
      'Academic Year',
      'Term',
      'Learning Area',
      'Assessment Type',
      'Raw Score',
      'Out Of',
      'Percentage',
      'KNEC Performance Level',
      'Remarks',
    ];
    const lines = [headers.map(csvCell).join(',')];
    for (const s of scores) {
      lines.push(
        [
          s.assessmentNumber ?? '',
          s.studentName ?? '',
          s.studentId,
          assessment.gradeLevel,
          assessment.academicYear,
          assessment.term,
          assessment.learningArea,
          assessment.assessmentType,
          s.score,
          assessment.outOf,
          `${s.percentage.toFixed(2)}%`,
          s.performanceLevel,
          s.remarks ?? '',
        ]
          .map(csvCell)
          .join(',')
      );
    }
    const slug = `${assessment.gradeLevel}_${assessment.learningArea}_${assessment.term}_${assessment.academicYear}`
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .toLowerCase();
    return {
      filename: `knec_cba_${slug}.csv`,
      csv: lines.join('\r\n'),
    };
  }
}
