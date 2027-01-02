import { Inject, Injectable } from '@nestjs/common';
import { ApiError } from '../../common/errors/app-error.ts';
import { generateUuid } from '../../core/crypto.ts';
import { PromissoryRepository } from './promissory.repository.ts';
import type {
  CreatePromissoryNoteInput,
  RecordPromissoryPaymentInput,
  UpdatePromissoryStatusInput,
} from './promissory.schema.ts';
import type { PromissoryNoteRecord, PromissoryStatus, PromissorySummary } from './promissory.types.ts';

@Injectable()
export class PromissoryService {
  constructor(@Inject(PromissoryRepository) private readonly repo: PromissoryRepository) {}

  private refreshOverdueStatuses(notes: PromissoryNoteRecord[]): boolean {
    const today = new Date().toISOString().slice(0, 10);
    let dirty = false;
    for (const note of notes) {
      if (note.status === 'PENDING' && note.promisedPaymentDate < today) {
        note.status = 'OVERDUE';
        note.updatedAt = new Date().toISOString();
        dirty = true;
      }
    }
    return dirty;
  }

  public listNotes(
    schoolId: string,
    filters?: { status?: PromissoryStatus; studentId?: string }
  ): { notes: PromissoryNoteRecord[]; summary: PromissorySummary } {
    const all = this.repo.listBySchool(schoolId);
    if (this.refreshOverdueStatuses(all)) {
      this.repo.save();
    }

    const summary: PromissorySummary = {
      totalNotes: all.length,
      pendingCount: 0,
      overdueCount: 0,
      honouredCount: 0,
      cancelledCount: 0,
      totalPromisedPendingCents: 0,
      totalCollectedCents: 0,
    };

    for (const n of all) {
      summary.totalCollectedCents += n.amountPaidCents;
      if (n.status === 'PENDING') {
        summary.pendingCount += 1;
        summary.totalPromisedPendingCents += Math.max(0, n.amountPromisedCents - n.amountPaidCents);
      } else if (n.status === 'OVERDUE') {
        summary.overdueCount += 1;
        summary.totalPromisedPendingCents += Math.max(0, n.amountPromisedCents - n.amountPaidCents);
      } else if (n.status === 'HONOURED') {
        summary.honouredCount += 1;
      } else if (n.status === 'CANCELLED') {
        summary.cancelledCount += 1;
      }
    }

    const filtered = all
      .filter((n) => (!filters?.status ? true : n.status === filters.status))
      .filter((n) => (!filters?.studentId ? true : n.studentId === filters.studentId))
      .sort((a, b) => a.promisedPaymentDate.localeCompare(b.promisedPaymentDate));

    return { notes: filtered, summary };
  }

  public createNote(
    schoolId: string,
    actorUserId: string,
    input: CreatePromissoryNoteInput
  ): PromissoryNoteRecord {
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const seq = this.repo.listBySchool(schoolId).length + 1;
    const year = now.slice(0, 4);

    const record: PromissoryNoteRecord = {
      id: generateUuid(),
      noteNumber: `PN-${year}-${String(seq).padStart(4, '0')}`,
      schoolId,
      studentId: input.studentId,
      studentName: input.studentName ?? null,
      parentName: input.parentName,
      parentPhone: input.parentPhone,
      amountPromisedCents: input.amountPromisedCents,
      amountPaidCents: 0,
      promisedPaymentDate: input.promisedPaymentDate,
      status: input.promisedPaymentDate < today ? 'OVERDUE' : 'PENDING',
      remarks: input.remarks ?? null,
      payments: [],
      honouredAt: null,
      createdByUserId: actorUserId,
      createdAt: now,
      updatedAt: now,
    };

    return this.repo.insert(record);
  }

  public recordPayment(
    schoolId: string,
    noteId: string,
    actorUserId: string,
    input: RecordPromissoryPaymentInput
  ): PromissoryNoteRecord {
    const note = this.repo.findById(schoolId, noteId);
    if (!note) {
      throw new ApiError(404, 'NOT_FOUND', 'Promissory note not found.');
    }
    if (note.status === 'CANCELLED') {
      throw new ApiError(409, 'INVALID_TRANSITION', 'Cannot record payment against a cancelled promissory note.');
    }
    if (note.status === 'HONOURED') {
      throw new ApiError(409, 'INVALID_TRANSITION', 'Promissory note is already fully honoured.');
    }

    const now = new Date().toISOString();
    note.payments.push({
      id: generateUuid(),
      amountCents: input.amountCents,
      reference: input.reference ?? null,
      recordedAt: now,
      recordedByUserId: actorUserId,
    });
    note.amountPaidCents += input.amountCents;
    if (note.amountPaidCents >= note.amountPromisedCents) {
      note.status = 'HONOURED';
      note.honouredAt = now;
    }
    note.updatedAt = now;
    this.repo.save();
    return note;
  }

  public updateStatus(
    schoolId: string,
    noteId: string,
    input: UpdatePromissoryStatusInput
  ): PromissoryNoteRecord {
    const note = this.repo.findById(schoolId, noteId);
    if (!note) {
      throw new ApiError(404, 'NOT_FOUND', 'Promissory note not found.');
    }
    if (note.status === 'HONOURED' && input.status === 'CANCELLED') {
      throw new ApiError(409, 'INVALID_TRANSITION', 'Cannot cancel an already honoured promissory note.');
    }

    const now = new Date().toISOString();
    note.status = input.status;
    if (input.remarks !== undefined) {
      note.remarks = input.remarks;
    }
    if (input.status === 'HONOURED' && !note.honouredAt) {
      note.honouredAt = now;
    }
    note.updatedAt = now;
    this.repo.save();
    return note;
  }
}
