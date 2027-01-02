import { Inject, Injectable } from '@nestjs/common';
import { ApiError } from '../../common/errors/app-error.ts';
import { generateUuid } from '../../core/crypto.ts';
import { ClearanceRepository } from './clearance.repository.ts';
import type { CreateClearanceInput, UpdateClearanceChecklistInput } from './clearance.schema.ts';
import type {
  ClearanceType,
  LeavingCertificatePayload,
  StudentClearanceRecord,
} from './clearance.types.ts';

@Injectable()
export class ClearanceService {
  constructor(@Inject(ClearanceRepository) private readonly repo: ClearanceRepository) {}

  private getMissingDepartments(record: StudentClearanceRecord): string[] {
    const missing: string[] = [];
    if (!record.feesCleared) missing.push('Finance / Fees');
    if (!record.libraryCleared) missing.push('Library');
    if (!record.examsCleared) missing.push('Examinations');
    if (record.clearanceType !== 'WITHDRAWAL' && !record.attachmentCompleted) {
      missing.push('Industrial Attachment / Projects');
    }
    return missing;
  }

  public listClearances(
    schoolId: string,
    filters?: { clearanceType?: ClearanceType; clearedOnly?: boolean }
  ): StudentClearanceRecord[] {
    return this.repo
      .listBySchool(schoolId)
      .filter((c) => (!filters?.clearanceType ? true : c.clearanceType === filters.clearanceType))
      .filter((c) => (!filters?.clearedOnly ? true : c.isFullyCleared))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public getClearance(schoolId: string, clearanceId: string): StudentClearanceRecord {
    const record = this.repo.findById(schoolId, clearanceId);
    if (!record) {
      throw new ApiError(404, 'NOT_FOUND', 'Student clearance record not found.');
    }
    return record;
  }

  public createClearance(
    schoolId: string,
    actorUserId: string,
    input: CreateClearanceInput
  ): StudentClearanceRecord {
    const now = new Date().toISOString();
    const year = now.slice(0, 4);
    const seq = this.repo.listBySchool(schoolId).length + 1;

    const record: StudentClearanceRecord = {
      id: generateUuid(),
      certificateNumber: `CLR-${year}-${String(seq).padStart(4, '0')}`,
      schoolId,
      studentId: input.studentId,
      studentName: input.studentName ?? null,
      admissionNumber: input.admissionNumber ?? null,
      clearanceType: input.clearanceType,
      feesCleared: false,
      libraryCleared: false,
      attachmentCompleted: false,
      examsCleared: false,
      certificateCollected: false,
      isFullyCleared: false,
      headteacherReport: input.headteacherReport ?? null,
      remarks: input.remarks ?? null,
      clearedDate: null,
      createdByUserId: actorUserId,
      updatedByUserId: actorUserId,
      createdAt: now,
      updatedAt: now,
    };

    return this.repo.insert(record);
  }

  public updateChecklist(
    schoolId: string,
    clearanceId: string,
    actorUserId: string,
    input: UpdateClearanceChecklistInput
  ): StudentClearanceRecord {
    const record = this.getClearance(schoolId, clearanceId);
    if (input.feesCleared !== undefined) record.feesCleared = input.feesCleared;
    if (input.libraryCleared !== undefined) record.libraryCleared = input.libraryCleared;
    if (input.attachmentCompleted !== undefined) record.attachmentCompleted = input.attachmentCompleted;
    if (input.examsCleared !== undefined) record.examsCleared = input.examsCleared;
    if (input.certificateCollected !== undefined) record.certificateCollected = input.certificateCollected;
    if (input.headteacherReport !== undefined) record.headteacherReport = input.headteacherReport;
    if (input.remarks !== undefined) record.remarks = input.remarks;

    const missing = this.getMissingDepartments(record);
    const now = new Date().toISOString();
    record.isFullyCleared = missing.length === 0;
    record.clearedDate = record.isFullyCleared ? (record.clearedDate ?? now.slice(0, 10)) : null;
    record.updatedByUserId = actorUserId;
    record.updatedAt = now;
    this.repo.save();
    return record;
  }

  public getLeavingCertificate(schoolId: string, clearanceId: string): LeavingCertificatePayload {
    const record = this.getClearance(schoolId, clearanceId);
    const missing = this.getMissingDepartments(record);
    if (missing.length > 0) {
      throw new ApiError(
        409,
        'CLEARANCE_INCOMPLETE',
        `Student has not been cleared by: ${missing.join(', ')}.`
      );
    }

    const departmentsCleared = ['Finance / Fees', 'Library', 'Examinations'];
    if (record.clearanceType !== 'WITHDRAWAL') {
      departmentsCleared.push('Industrial Attachment / Projects');
    }

    return {
      certificateNumber: record.certificateNumber,
      schoolId,
      schoolName: this.repo.findSchoolName(schoolId),
      studentId: record.studentId,
      studentName: record.studentName ?? record.studentId,
      admissionNumber: record.admissionNumber,
      clearanceType: record.clearanceType,
      clearedDate: record.clearedDate ?? new Date().toISOString().slice(0, 10),
      headteacherReport: record.headteacherReport,
      departmentsCleared,
      issuedAt: new Date().toISOString(),
    };
  }
}
