import crypto from 'node:crypto';
import type { DarasaDatabase } from '../../core/db.ts';
import type { ReportCardRecord } from '../parent/index.ts';
import {
  createEmptyExamsState,
  type BulkReportPdfJobRecord,
  type ExamCycleRecord,
  type ExamMarkRecord,
  type ExamStudentRemarkRecord,
  type ExamsStoreState,
  type FeeClearanceBypassRecord,
  type ReportCardTemplateRecord,
} from './exams.types.ts';

export class ExamsRepository {
  constructor(private readonly db: DarasaDatabase) {}

  public getDb(): DarasaDatabase {
    return this.db;
  }

  public get store(): ExamsStoreState {
    const tables = this.db.tables as { exams?: Partial<ExamsStoreState> };
    if (!tables.exams) {
      tables.exams = createEmptyExamsState();
    }
    if (!Array.isArray(tables.exams.examCycles)) {
      tables.exams.examCycles = [];
    }
    if (!Array.isArray(tables.exams.examMarks)) {
      tables.exams.examMarks = [];
    }
    if (!Array.isArray(tables.exams.examStudentRemarks)) {
      tables.exams.examStudentRemarks = [];
    }
    if (!Array.isArray(tables.exams.templates)) {
      tables.exams.templates = [];
    }
    if (!Array.isArray(tables.exams.bulkJobs)) {
      tables.exams.bulkJobs = [];
    }
    if (!Array.isArray(tables.exams.feeClearanceBypasses)) {
      tables.exams.feeClearanceBypasses = [];
    }
    return tables.exams as ExamsStoreState;
  }

  public persist(): void {
    this.db.flushFinanceState();
  }

  public getTemplate(schoolId: string): ReportCardTemplateRecord {
    const existing = this.store.templates.find((t) => t.schoolId === schoolId);
    if (existing) return existing;
    return {
      schoolId,
      version: 1,
      headerColorHex: '#228B22',
      showCbcCompetencies: true,
      footerNote: 'Verify online using the QR code above. Tampering invalidates this transcript.',
      updatedAt: new Date().toISOString(),
    };
  }

  public upsertTemplate(template: ReportCardTemplateRecord): ReportCardTemplateRecord {
    const idx = this.store.templates.findIndex((t) => t.schoolId === template.schoolId);
    if (idx === -1) this.store.templates.push(template);
    else this.store.templates[idx] = template;
    this.persist();
    return template;
  }

  public resolveExamCycleId(rc: ReportCardRecord): string {
    return rc.examCycleId?.trim() || rc.academicTermId;
  }

  public listReportCardsForSchool(schoolId: string): ReportCardRecord[] {
    return this.db.tables.reportCards
      .filter((r) => r.schoolId === schoolId)
      .sort((a, b) => (b.publishedAt ?? b.createdAt).localeCompare(a.publishedAt ?? a.createdAt));
  }

  public listPublishedReportCardsForCycle(schoolId: string, cycleId: string): ReportCardRecord[] {
    return this.db.tables.reportCards.filter(
      (r) =>
        r.schoolId === schoolId &&
        Boolean(r.publishedAt) &&
        (r.examCycleId ? r.examCycleId === cycleId : r.academicTermId === cycleId)
    );
  }

  public findReportCardById(schoolId: string, reportCardId: string): ReportCardRecord | null {
    return (
      this.db.tables.reportCards.find((r) => r.schoolId === schoolId && r.id === reportCardId) ?? null
    );
  }

  public findReportCardByCycleAndStudent(
    schoolId: string,
    cycleId: string,
    studentId: string
  ): ReportCardRecord | null {
    return (
      this.db.tables.reportCards.find(
        (r) =>
          r.schoolId === schoolId &&
          r.studentId === studentId &&
          (r.examCycleId ? r.examCycleId === cycleId : r.academicTermId === cycleId)
      ) ?? null
    );
  }

  public findReportCardByVerificationHash(verificationHash: string): ReportCardRecord | null {
    const normalized = verificationHash.trim().toUpperCase();
    if (!/^[A-F0-9]{12,64}$/.test(normalized)) return null;
    const providedBuf = Buffer.from(normalized, 'utf8');
    return (
      this.db.tables.reportCards.find((r) => {
        if (!r.verificationHash || !r.publishedAt) return false;
        const candidate = r.verificationHash.trim().toUpperCase();
        const candidateBuf = Buffer.from(candidate, 'utf8');
        return (
          candidateBuf.length === providedBuf.length &&
          crypto.timingSafeEqual(candidateBuf, providedBuf)
        );
      }) ?? null
    );
  }

  public updateReportCardPdfCache(
    reportCard: ReportCardRecord,
    patch: Pick<
      ReportCardRecord,
      'verificationHash' | 'pdfFileKey' | 'templateVersionRendered' | 'pageCount'
    >
  ): ReportCardRecord {
    return this.db.upsertReportCard({
      ...reportCard,
      ...patch,
      updatedAt: new Date().toISOString(),
    });
  }

  public pinReportCardSignature(
    reportCard: ReportCardRecord,
    pin: { signatureId: string; signatureSha256Hex: string; signedByUserId: string }
  ): ReportCardRecord {
    // Historical immutability: never overwrite an already-pinned signatureId on a published report card.
    if (reportCard.signatureId) {
      return reportCard;
    }
    return this.db.upsertReportCard({
      ...reportCard,
      signatureId: pin.signatureId,
      signatureSha256Hex: pin.signatureSha256Hex,
      signedByUserId: pin.signedByUserId,
      // Force PDF re-render on next download so the pinned signature appears visually
      pdfFileKey: null,
      templateVersionRendered: null,
      updatedAt: new Date().toISOString(),
    });
  }

  public insertBulkJob(job: BulkReportPdfJobRecord): BulkReportPdfJobRecord {
    this.store.bulkJobs.unshift(job);
    if (this.store.bulkJobs.length > 200) {
      this.store.bulkJobs.length = 200;
    }
    this.persist();
    return job;
  }

  public updateBulkJob(
    jobId: string,
    patch: Partial<BulkReportPdfJobRecord>
  ): BulkReportPdfJobRecord | null {
    const idx = this.store.bulkJobs.findIndex((j) => j.id === jobId);
    if (idx === -1) return null;
    this.store.bulkJobs[idx] = { ...this.store.bulkJobs[idx], ...patch };
    this.persist();
    return this.store.bulkJobs[idx];
  }

  public findBulkJob(schoolId: string, jobId: string): BulkReportPdfJobRecord | null {
    return this.store.bulkJobs.find((j) => j.schoolId === schoolId && j.id === jobId) ?? null;
  }

  public listBulkJobs(schoolId: string): BulkReportPdfJobRecord[] {
    return this.store.bulkJobs.filter((j) => j.schoolId === schoolId);
  }

  public listFeeClearanceBypasses(schoolId: string): FeeClearanceBypassRecord[] {
    return this.store.feeClearanceBypasses
      .filter((b) => b.schoolId === schoolId)
      .sort((a, b) => b.grantedAt.localeCompare(a.grantedAt));
  }

  public findActiveFeeClearanceBypass(
    schoolId: string,
    studentId: string,
    reportCardId?: string | null
  ): FeeClearanceBypassRecord | null {
    const nowMs = Date.now();
    const candidates = this.store.feeClearanceBypasses.filter((b) => {
      if (b.schoolId !== schoolId || b.studentId !== studentId) return false;
      if (b.revokedAt) return false;
      if (b.expiresAt && Date.parse(b.expiresAt) <= nowMs) return false;
      return b.reportCardId === null || (Boolean(reportCardId) && b.reportCardId === reportCardId);
    });
    if (candidates.length === 0) return null;
    // Prefer an exact report-card-scoped bypass over a student-wide bypass, then newest first.
    candidates.sort((a, b) => {
      const aExact = reportCardId && a.reportCardId === reportCardId ? 1 : 0;
      const bExact = reportCardId && b.reportCardId === reportCardId ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      return b.grantedAt.localeCompare(a.grantedAt);
    });
    return candidates[0];
  }

  public insertFeeClearanceBypass(record: FeeClearanceBypassRecord): FeeClearanceBypassRecord {
    this.store.feeClearanceBypasses.unshift(record);
    this.persist();
    return record;
  }

  public revokeFeeClearanceBypass(
    schoolId: string,
    bypassId: string,
    revokedByUserId: string
  ): FeeClearanceBypassRecord | null {
    const record = this.store.feeClearanceBypasses.find(
      (b) => b.schoolId === schoolId && b.id === bypassId
    );
    if (!record) return null;
    if (!record.revokedAt) {
      record.revokedAt = new Date().toISOString();
      record.revokedByUserId = revokedByUserId;
      this.persist();
    }
    return record;
  }

  public resolveStudentClassSectionKey(student: { campusId: string; gradeLevel: string; stream: string | null }): {
    id: string;
    label: string;
  } {
    const stream = student.stream?.trim() || 'All';
    const raw = `${student.campusId}::${student.gradeLevel.trim()}::${stream}`.toLowerCase();
    // Deterministic UUIDv5-like identifier derived from campus+grade+stream so it works seamlessly with UUID params
    const hash = crypto.createHash('sha256').update(raw).digest('hex');
    const deterministicUuid = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
    return {
      id: deterministicUuid,
      label: student.stream?.trim() ? `${student.gradeLevel} ${student.stream}` : student.gradeLevel,
    };
  }

  public listStoredExamCycles(schoolId: string): ExamCycleRecord[] {
    return this.store.examCycles
      .filter((c) => c.schoolId === schoolId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public findExamCycleById(schoolId: string, cycleId: string): ExamCycleRecord | null {
    return (
      this.store.examCycles.find((c) => c.schoolId === schoolId && c.id === cycleId) ?? null
    );
  }

  public insertExamCycle(record: ExamCycleRecord): ExamCycleRecord {
    this.store.examCycles.unshift(record);
    this.persist();
    return record;
  }

  public updateExamCycle(
    schoolId: string,
    cycleId: string,
    patch: Partial<ExamCycleRecord>
  ): ExamCycleRecord | null {
    const idx = this.store.examCycles.findIndex(
      (c) => c.schoolId === schoolId && c.id === cycleId
    );
    if (idx === -1) return null;
    this.store.examCycles[idx] = {
      ...this.store.examCycles[idx],
      ...patch,
      id: this.store.examCycles[idx].id,
      schoolId: this.store.examCycles[idx].schoolId,
      organizationId: this.store.examCycles[idx].organizationId,
      updatedAt: new Date().toISOString(),
    };
    this.persist();
    return this.store.examCycles[idx];
  }

  public listMarksForCycle(
    schoolId: string,
    cycleId: string,
    filters?: { classId?: string; subjectId?: string; studentId?: string }
  ): ExamMarkRecord[] {
    return this.store.examMarks.filter((m) => {
      if (m.schoolId !== schoolId || m.examCycleId !== cycleId) return false;
      if (filters?.classId && m.classId !== filters.classId) return false;
      if (filters?.subjectId && m.subjectId !== filters.subjectId) return false;
      if (filters?.studentId && m.studentId !== filters.studentId) return false;
      return true;
    });
  }

  public upsertExamMark(record: ExamMarkRecord): ExamMarkRecord {
    const idx = this.store.examMarks.findIndex(
      (m) =>
        m.schoolId === record.schoolId &&
        m.examCycleId === record.examCycleId &&
        m.classId === record.classId &&
        m.subjectId === record.subjectId &&
        m.studentId === record.studentId
    );
    if (idx === -1) {
      this.store.examMarks.push(record);
      return record;
    }
    this.store.examMarks[idx] = {
      ...this.store.examMarks[idx],
      ...record,
      id: this.store.examMarks[idx].id,
      enteredAt: this.store.examMarks[idx].enteredAt,
      updatedAt: record.updatedAt,
    };
    return this.store.examMarks[idx];
  }

  public deleteExamMark(
    schoolId: string,
    cycleId: string,
    classId: string,
    subjectId: string,
    studentId: string
  ): boolean {
    const idx = this.store.examMarks.findIndex(
      (m) =>
        m.schoolId === schoolId &&
        m.examCycleId === cycleId &&
        m.classId === classId &&
        m.subjectId === subjectId &&
        m.studentId === studentId
    );
    if (idx === -1) return false;
    this.store.examMarks.splice(idx, 1);
    return true;
  }

  public listStudentRemarksForCycle(
    schoolId: string,
    cycleId: string
  ): ExamStudentRemarkRecord[] {
    return this.store.examStudentRemarks.filter(
      (r) => r.schoolId === schoolId && r.examCycleId === cycleId
    );
  }

  public upsertStudentRemark(record: ExamStudentRemarkRecord): ExamStudentRemarkRecord {
    const idx = this.store.examStudentRemarks.findIndex(
      (r) =>
        r.schoolId === record.schoolId &&
        r.examCycleId === record.examCycleId &&
        r.studentId === record.studentId
    );
    if (idx === -1) {
      this.store.examStudentRemarks.push(record);
      return record;
    }
    this.store.examStudentRemarks[idx] = {
      ...this.store.examStudentRemarks[idx],
      ...record,
      id: this.store.examStudentRemarks[idx].id,
    };
    return this.store.examStudentRemarks[idx];
  }

  public resolveTeacherAllocations(input: {
    schoolId: string;
    organizationId: string;
    userId: string;
    academicYearId?: string;
  }): {
    classTeacherClassIds: Set<string>;
    subjectPairs: Set<string>; // `${classId}|${subjectId}`
    assignedClassIds: Set<string>;
  } {
    const staffIds = new Set(
      this.db.tables.staffProfiles
        .filter(
          (sp) =>
            sp.schoolId === input.schoolId &&
            sp.organizationId === input.organizationId &&
            sp.userId === input.userId &&
            sp.deletedAt === null &&
            sp.status !== 'INACTIVE'
        )
        .map((sp) => sp.id)
    );

    const classTeacherClassIds = new Set<string>();
    const subjectPairs = new Set<string>();
    const assignedClassIds = new Set<string>();

    if (staffIds.size === 0) {
      return { classTeacherClassIds, subjectPairs, assignedClassIds };
    }

    for (const ta of this.db.tables.teacherAssignments) {
      if (
        ta.schoolId !== input.schoolId ||
        ta.organizationId !== input.organizationId ||
        ta.deletedAt !== null ||
        !staffIds.has(ta.staffId)
      ) {
        continue;
      }
      if (input.academicYearId && ta.academicYearId !== input.academicYearId) {
        continue;
      }
      assignedClassIds.add(ta.classId);
      if (ta.roleType === 'CLASS_TEACHER' || !ta.subjectId) {
        classTeacherClassIds.add(ta.classId);
      } else {
        subjectPairs.add(`${ta.classId}|${ta.subjectId}`);
      }
    }

    return { classTeacherClassIds, subjectPairs, assignedClassIds };
  }

  public listClassStudents(input: {
    schoolId: string;
    academicYearId: string;
    academicTermId: string;
    classId: string;
  }) {
    const cls = this.db.tables.classes.find(
      (c) => c.id === input.classId && c.schoolId === input.schoolId && c.deletedAt === null
    );
    if (!cls) return [];

    const matchedIds = new Set<string>();

    for (const p of this.db.tables.placements) {
      if (
        p.schoolId === input.schoolId &&
        p.academicYearId === input.academicYearId &&
        p.classId === input.classId &&
        p.status === 'ASSIGNED' &&
        p.endedAt === null
      ) {
        matchedIds.add(p.studentId);
      }
    }

    for (const e of this.db.tables.studentEnrollments) {
      if (
        e.schoolId === input.schoolId &&
        e.academicYearId === input.academicYearId &&
        e.classId === input.classId &&
        e.status === 'ENROLLED'
      ) {
        matchedIds.add(e.studentId);
      }
    }

    for (const te of this.db.tables.termEnrollments) {
      if (
        te.schoolId === input.schoolId &&
        te.termId === input.academicTermId &&
        te.status === 'ENROLLED'
      ) {
        const placement = this.db.tables.placements.find((p) => p.id === te.placementId);
        if (placement && placement.classId === input.classId) {
          matchedIds.add(te.studentId);
        }
      }
    }

    // Fallback to matching campus + gradeLevel + stream when no placement records exist for this class yet
    if (matchedIds.size === 0) {
      const grade = this.db.tables.gradeLevels.find((g) => g.id === cls.gradeLevelId);
      const targetGradeName = (grade?.name ?? cls.name ?? '').trim().toLowerCase();
      const targetStream = (cls.streamName ?? '').trim().toLowerCase();
      for (const s of this.db.tables.students) {
        if (
          s.schoolId !== input.schoolId ||
          s.campusId !== cls.campusId ||
          s.deletedAt !== null ||
          s.status !== 'ACTIVE'
        ) {
          continue;
        }
        const stuGrade = s.gradeLevel.trim().toLowerCase();
        const stuStream = (s.stream ?? '').trim().toLowerCase();
        if (stuGrade === targetGradeName && (!targetStream || stuStream === targetStream)) {
          matchedIds.add(s.id);
        }
      }
    }

    return this.db.tables.students
      .filter(
        (s) =>
          s.schoolId === input.schoolId &&
          s.deletedAt === null &&
          s.status === 'ACTIVE' &&
          matchedIds.has(s.id)
      )
      .sort((a, b) => {
        const aName = [a.firstName, a.middleName, a.lastName].filter(Boolean).join(' ');
        const bName = [b.firstName, b.middleName, b.lastName].filter(Boolean).join(' ');
        return aName.localeCompare(bName) || a.admissionNumber.localeCompare(b.admissionNumber);
      });
  }

  public getGradingScaleBands(schoolId: string, curriculumCode: string) {
    const active = this.db.tables.gradingScaleBands.filter(
      (b) => b.schoolId === schoolId && b.deletedAt === null
    );
    const matching = active.filter(
      (b) => b.curriculumCode.toUpperCase() === curriculumCode.toUpperCase()
    );
    const bands = matching.length > 0 ? matching : active;
    return bands
      .slice()
      .sort((a, b) => b.minPercentage - a.minPercentage || a.sequenceOrder - b.sequenceOrder);
  }

  public resolveGradeFromBands(
    schoolId: string,
    curriculumCode: string,
    percentage: number
  ): { grade: string; label: string; points: number | null; remark: string | null } {
    const bands = this.getGradingScaleBands(schoolId, curriculumCode);
    if (bands.length > 0) {
      const matched =
        bands.find((b) => percentage >= b.minPercentage && percentage <= b.maxPercentage) ??
        bands.find((b) => percentage >= b.minPercentage) ??
        bands[bands.length - 1];
      return {
        grade: matched.grade,
        label: matched.label,
        points: matched.points ?? null,
        remark: matched.remark ?? null,
      };
    }
    if (percentage >= 80) {
      return { grade: 'EE1', label: 'Exceeding Expectations', points: 12, remark: 'Exceeds target mastery.' };
    }
    if (percentage >= 65) {
      return { grade: 'ME1', label: 'Meeting Expectations', points: 9, remark: 'Meets curriculum expectations.' };
    }
    if (percentage >= 50) {
      return { grade: 'AE1', label: 'Approaching Expectations', points: 6, remark: 'Developing core competencies.' };
    }
    return { grade: 'BE1', label: 'Below Expectations', points: 3, remark: 'Needs targeted support.' };
  }
}
