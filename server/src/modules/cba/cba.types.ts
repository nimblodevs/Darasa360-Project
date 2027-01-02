export type AssessmentType = 'PROJECT' | 'PRACTICAL' | 'WRITTEN_TEST' | 'PORTFOLIO' | 'OBSERVATION';
export type PerformanceLevel = 'EE' | 'ME' | 'AE' | 'BE';

export interface CbaAssessmentRecord {
  id: string;
  schoolId: string;
  gradeLevel: string;
  academicYear: string;
  term: string;
  learningArea: string;
  assessmentType: AssessmentType;
  outOf: number;
  title: string | null;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface CbaScoreRecord {
  id: string;
  schoolId: string;
  assessmentId: string;
  studentId: string;
  assessmentNumber: string | null;
  studentName: string | null;
  score: number;
  percentage: number;
  performanceLevel: PerformanceLevel;
  remarks: string | null;
  recordedByUserId: string;
  recordedAt: string;
}

export interface CbaDistribution {
  EE: number;
  ME: number;
  AE: number;
  BE: number;
  totalScored: number;
  averagePercentage: number;
}

export interface CbaAssessmentWithStats extends CbaAssessmentRecord {
  distribution: CbaDistribution;
}

export interface CbaStoreState {
  assessments: CbaAssessmentRecord[];
  scores: CbaScoreRecord[];
}
