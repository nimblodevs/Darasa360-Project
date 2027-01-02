import type { AuthzContext } from '../../common/types/authz-context.ts';
import { generateUuid } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import {
  assertCampusScope,
  assertParentGuardianLink,
  canSeeCampus,
  resolveFinanceActor,
  resolveParentFinanceActor,
  resolveStudentIdForUser,
} from './finance.policy.ts';
import type { PostSystemJournalInput } from '../ledger/index.ts';
import type { FinanceRepository } from './finance.repository.ts';
import {
  addMoney,
  fromCents,
  resolveItemApplicability,
  subtractMoney,
  toCents,
  type FeeStructureHydratedItem,
  type FeeStructureItemRecord,
  type FeeStructureStatus,
  type FeeStructureWithItems,
  type FeeVoteheadRecord,
  type FinanceInvoiceStatus,
  type ItemApplicability,
  type StudentBoardingType,
  type StudentInvoiceItemRecord,
  type StudentInvoiceWithItems,
} from './finance.types.ts';

export interface GradeSummaryItem {
  gradeLevelId: string;
  name: string;
  code: string;
  sortOrder: number;
  dayStatus: 'published' | 'draft' | 'none';
  boardingStatus: 'published' | 'draft' | 'none';
}

export interface GradeWorkspacePayload {
  campusId: string;
  academicTermId: string;
  gradeSummaryStrip: GradeSummaryItem[];
  voteheads: Array<{
    id: string;
    name: string;
    code: string;
    allocationPriority: number;
    isActive: boolean;
  }>;
  activeGrade: {
    gradeLevelId: string;
    gradeName: string;
    day: FeeStructureWithItems | null;
    boarding: FeeStructureWithItems | null;
  } | null;
  currency: string;
}

export interface PublishedFeeScheduleView {
  currency: string;
  student: {
    id: string;
    fullName: string;
    admissionNumber: string;
    campusId: string;
    gradeLevelId: string;
    gradeName: string;
    boardingType: StudentBoardingType;
  };
  academicTerm: {
    id: string;
    name: string;
  };
  feeStructure: {
    id: string;
    name: string;
    status: 'published';
    publishedAt: string | null;
  } | null;
  totals: {
    mandatoryAll: string;
    newAdmissionsOnly: string;
    optionalOptIn: string;
  };
  groups: {
    termlyMandatoryFees: FeeStructureHydratedItem[];
    oneTimeAdmissionFees: FeeStructureHydratedItem[];
    optionalAddOns: FeeStructureHydratedItem[];
  };
}

export interface BulkInvoicingSummary {
  jobId: string;
  campusId: string;
  academicTermId: string;
  gradeLevelId: string | null;
  dueDate: string;
  includeCarryForward: boolean;
  invoicedCount: number;
  skippedExistingCount: number;
  missingStructureCount: number;
  totalBilled: number;
  totalCarryForwardApplied: number;
  totalCreditAutoApplied: number;
}

interface RawFeeItemInput {
  voteheadId: string;
  amount: number;
  isOptional?: boolean;
  applicability?: ItemApplicability;
  notes?: string | null;
}

function formatMoney2(value: number): string {
  return fromCents(toCents(value)).toFixed(2);
}

function roundAdjustedMoney(amount: number, pct: number): number {
  return Math.round(amount * (1 + pct / 100) * 100) / 100;
}

export class FinanceInvoicingService {
  constructor(
    private readonly repo: FinanceRepository,
    private readonly postLedgerJournal?: (input: PostSystemJournalInput) => unknown
  ) {}

  // ---- Voteheads ----
  public createVotehead(
    ctx: AuthzContext,
    input: { name: string; code: string; allocationPriority: number; isActive?: boolean }
  ): FeeVoteheadRecord {
    const actor = resolveFinanceActor(ctx, ['school_admin']);
    const now = new Date().toISOString();
    const record = this.repo.insertVotehead({
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      name: input.name,
      code: input.code.toUpperCase(),
      allocationPriority: input.allocationPriority,
      isActive: input.isActive ?? true,
      createdAt: now,
      updatedAt: now,
    });
    this.repo.appendAuditLog({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      actorUserId: actor.userId,
      actorRole: actor.roleKey,
      action: 'votehead_created',
      entityType: 'fee_votehead',
      entityId: record.id,
      metadataJson: { name: record.name, code: record.code, allocationPriority: record.allocationPriority },
    });
    return record;
  }

  public updateVotehead(
    ctx: AuthzContext,
    id: string,
    patch: { name?: string; code?: string; allocationPriority?: number; isActive?: boolean }
  ): FeeVoteheadRecord {
    const actor = resolveFinanceActor(ctx, ['school_admin']);
    const updated = this.repo.updateVotehead(actor.schoolId, id, patch);
    if (!updated) {
      throw new ApiError(404, 'VOTEHEAD_NOT_FOUND', 'Votehead not found in this school.');
    }
    this.repo.appendAuditLog({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      actorUserId: actor.userId,
      actorRole: actor.roleKey,
      action: 'votehead_updated',
      entityType: 'fee_votehead',
      entityId: updated.id,
      metadataJson: patch,
    });
    return updated;
  }

  public listVoteheads(ctx: AuthzContext, includeInactive = false): FeeVoteheadRecord[] {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin', 'auditor']);
    return this.repo.listVoteheads(actor.schoolId, includeInactive);
  }

  // ---- Shared Validation Helpers ----
  private validateCampusTermGrade(
    schoolId: string,
    organizationId: string,
    campusId: string,
    academicTermId: string,
    gradeLevelId?: string
  ) {
    const db = this.repo.getDb();
    const campus = db.tables.campuses.find(
      (c) =>
        c.id === campusId &&
        c.schoolId === schoolId &&
        c.organizationId === organizationId &&
        c.deletedAt === null
    );
    if (!campus) {
      throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Campus not found in this school.');
    }
    const term = db.tables.terms.find(
      (t) =>
        t.id === academicTermId &&
        t.schoolId === schoolId &&
        t.organizationId === organizationId &&
        t.deletedAt === null
    );
    if (!term) {
      throw new ApiError(404, 'TERM_NOT_FOUND', 'Academic term not found in this school.');
    }
    const grade = gradeLevelId
      ? db.tables.gradeLevels.find(
          (g) =>
            g.id === gradeLevelId &&
            g.schoolId === schoolId &&
            g.organizationId === organizationId &&
            g.deletedAt === null
        ) ?? null
      : null;
    if (gradeLevelId && !grade) {
      throw new ApiError(404, 'GRADE_NOT_FOUND', 'Grade level not found in this school.');
    }
    return { campus, term, grade };
  }

  private buildFeeItemRecords(
    schoolId: string,
    feeStructureId: string,
    rawItems: RawFeeItemInput[],
    now: string
  ): FeeStructureItemRecord[] {
    const seen = new Set<string>();
    const items: FeeStructureItemRecord[] = [];
    for (const item of rawItems) {
      if (seen.has(item.voteheadId)) {
        throw new ApiError(
          400,
          'DUPLICATE_VOTEHEAD_ITEM',
          `Duplicate voteheadId "${item.voteheadId}" in fee structure items.`
        );
      }
      seen.add(item.voteheadId);
      const vh = this.repo.findVoteheadById(schoolId, item.voteheadId);
      if (!vh) {
        throw new ApiError(400, 'VOTEHEAD_NOT_FOUND', `Votehead "${item.voteheadId}" does not belong to this school.`);
      }
      const applicability = resolveItemApplicability(item);
      items.push({
        id: generateUuid(),
        schoolId,
        feeStructureId,
        voteheadId: item.voteheadId,
        amount: fromCents(toCents(item.amount)),
        isOptional: applicability === 'optional_opt_in',
        applicability,
        notes: item.notes?.trim() ? item.notes.trim() : null,
        createdAt: now,
      });
    }
    return items;
  }

  private formatStructureName(
    gradeName: string,
    termName: string,
    boardingType: StudentBoardingType,
    customName?: string
  ): string {
    if (customName && customName.trim()) return customName.trim();
    return `${gradeName} ${boardingType === 'boarding' ? 'Boarding' : 'Day'} — ${termName}`;
  }

  private assertPublishable(items: FeeStructureItemRecord[]): void {
    if (items.length === 0) {
      throw new ApiError(400, 'EMPTY_FEE_STRUCTURE', 'Cannot publish a fee structure with no items.');
    }
    const mandatoryItems = items.filter((i) => resolveItemApplicability(i) === 'mandatory_all');
    const mandatoryCents = mandatoryItems.reduce((acc, i) => acc + toCents(i.amount), 0);
    if (mandatoryItems.length === 0 || mandatoryCents <= 0) {
      throw new ApiError(
        400,
        'MANDATORY_FEE_REQUIRED',
        'Cannot publish a fee structure without at least one mandatory fee item totaling more than zero.'
      );
    }
  }

  // ---- Legacy Single Fee Structures ----
  public createFeeStructure(
    ctx: AuthzContext,
    input: {
      campusId: string;
      academicTermId: string;
      gradeLevelId: string;
      boardingType: StudentBoardingType;
      name?: string;
      items: RawFeeItemInput[];
    }
  ): FeeStructureWithItems {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    assertCampusScope(actor, input.campusId);

    const { term, grade } = this.validateCampusTermGrade(
      actor.schoolId,
      actor.organizationId,
      input.campusId,
      input.academicTermId,
      input.gradeLevelId
    );

    const structureId = generateUuid();
    const now = new Date().toISOString();
    const header = {
      id: structureId,
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: input.campusId,
      academicTermId: input.academicTermId,
      gradeLevelId: input.gradeLevelId,
      boardingType: input.boardingType,
      name: this.formatStructureName(grade!.name, term.name, input.boardingType, input.name),
      status: 'draft' as const,
      publishedAt: null,
      publishedBy: null,
      createdBy: actor.userId,
      createdAt: now,
      updatedAt: now,
    };
    const items = this.buildFeeItemRecords(actor.schoolId, structureId, input.items, now);

    this.repo.insertFeeStructure(header, items);
    this.repo.appendAuditLog({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: header.campusId,
      actorUserId: actor.userId,
      actorRole: actor.roleKey,
      action: 'fee_structure_created',
      entityType: 'fee_structure',
      entityId: header.id,
      metadataJson: { name: header.name, boardingType: header.boardingType, itemCount: items.length },
    });

    return this.hydrateFeeStructure(actor.schoolId, header.id);
  }

  public publishFeeStructure(ctx: AuthzContext, id: string): FeeStructureWithItems {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    const existing = this.repo.findFeeStructureById(actor.schoolId, id);
    if (!existing) {
      throw new ApiError(404, 'FEE_STRUCTURE_NOT_FOUND', 'Fee structure not found.');
    }
    assertCampusScope(actor, existing.campusId);
    if (existing.status === 'archived') {
      throw new ApiError(409, 'FEE_STRUCTURE_ARCHIVED', 'Archived fee structure cannot be published.');
    }
    if (existing.status === 'published') {
      return this.hydrateFeeStructure(actor.schoolId, id);
    }
    const items = this.repo.listFeeStructureItems(actor.schoolId, id);
    this.assertPublishable(items);
    const now = new Date().toISOString();
    this.repo.updateFeeStructure(actor.schoolId, id, {
      status: 'published',
      publishedAt: now,
      publishedBy: actor.userId,
    });
    this.repo.appendAuditLog({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: existing.campusId,
      actorUserId: actor.userId,
      actorRole: actor.roleKey,
      action: 'fee_structure_published',
      entityType: 'fee_structure',
      entityId: id,
      metadataJson: {
        name: existing.name,
        boardingType: existing.boardingType,
        gradeLevelId: existing.gradeLevelId,
        academicTermId: existing.academicTermId,
        publishedBy: actor.userId,
      },
    });
    return this.hydrateFeeStructure(actor.schoolId, id);
  }

  public listFeeStructures(
    ctx: AuthzContext,
    filters: { campusId?: string; academicTermId?: string; gradeLevelId?: string; status?: FeeStructureStatus }
  ): FeeStructureWithItems[] {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin', 'auditor']);
    if (filters.campusId) assertCampusScope(actor, filters.campusId);
    return this.repo
      .listFeeStructures(actor.schoolId, filters)
      .filter((fs) => canSeeCampus(actor, fs.campusId))
      .map((fs) => this.hydrateFeeStructure(actor.schoolId, fs.id));
  }

  // ---- Per-Grade Fee Structure Builder ----
  public getGradeWorkspace(
    ctx: AuthzContext,
    query: { campusId: string; academicTermId: string; gradeLevelId?: string }
  ): GradeWorkspacePayload {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'campus_admin']);
    assertCampusScope(actor, query.campusId);

    this.validateCampusTermGrade(
      actor.schoolId,
      actor.organizationId,
      query.campusId,
      query.academicTermId,
      query.gradeLevelId
    );

    const db = this.repo.getDb();
    const grades = db.tables.gradeLevels
      .filter(
        (g) =>
          g.schoolId === actor.schoolId &&
          g.organizationId === actor.organizationId &&
          g.deletedAt === null
      )
      .sort((a, b) => (a.sequenceOrder ?? 0) - (b.sequenceOrder ?? 0) || a.name.localeCompare(b.name));

    const structures = this.repo
      .listFeeStructures(actor.schoolId, {
        campusId: query.campusId,
        academicTermId: query.academicTermId,
      })
      .filter((fs) => fs.status !== 'archived');

    const byGradeTrack = new Map<string, (typeof structures)[number]>();
    for (const fs of structures) {
      byGradeTrack.set(`${fs.gradeLevelId}:${fs.boardingType}`, fs);
    }

    const gradeSummaryStrip: GradeSummaryItem[] = grades.map((g) => {
      const day = byGradeTrack.get(`${g.id}:day`);
      const boarding = byGradeTrack.get(`${g.id}:boarding`);
      return {
        gradeLevelId: g.id,
        name: g.name,
        code: g.code,
        sortOrder: g.sequenceOrder ?? 0,
        dayStatus: day ? (day.status as 'published' | 'draft') : 'none',
        boardingStatus: boarding ? (boarding.status as 'published' | 'draft') : 'none',
      };
    });

    const activeGradeRecord = query.gradeLevelId
      ? grades.find((g) => g.id === query.gradeLevelId) ?? null
      : grades[0] ?? null;

    const activeDay = activeGradeRecord ? byGradeTrack.get(`${activeGradeRecord.id}:day`) ?? null : null;
    const activeBoarding = activeGradeRecord
      ? byGradeTrack.get(`${activeGradeRecord.id}:boarding`) ?? null
      : null;

    return {
      campusId: query.campusId,
      academicTermId: query.academicTermId,
      currency: this.repo.getSchoolCurrency(actor.schoolId, actor.organizationId),
      gradeSummaryStrip,
      voteheads: this.repo.listVoteheads(actor.schoolId, false).map((v) => ({
        id: v.id,
        name: v.name,
        code: v.code,
        allocationPriority: v.allocationPriority,
        isActive: v.isActive,
      })),
      activeGrade: activeGradeRecord
        ? {
            gradeLevelId: activeGradeRecord.id,
            gradeName: activeGradeRecord.name,
            day: activeDay ? this.hydrateFeeStructure(actor.schoolId, activeDay.id) : null,
            boarding: activeBoarding
              ? this.hydrateFeeStructure(actor.schoolId, activeBoarding.id)
              : null,
          }
        : null,
    };
  }

  public saveByGradeFeeStructures(
    ctx: AuthzContext,
    input: {
      campusId: string;
      academicTermId: string;
      gradeLevelId: string;
      day: { enabled: boolean; name?: string; items: RawFeeItemInput[] };
      boarding: { enabled: boolean; name?: string; items: RawFeeItemInput[] };
    }
  ): GradeWorkspacePayload {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'campus_admin']);
    assertCampusScope(actor, input.campusId);

    if (!input.day.enabled && !input.boarding.enabled) {
      throw new ApiError(
        400,
        'NO_TRACK_ENABLED',
        'At least one of Day or Boarding fee schedules must be enabled.'
      );
    }

    const { term, grade } = this.validateCampusTermGrade(
      actor.schoolId,
      actor.organizationId,
      input.campusId,
      input.academicTermId,
      input.gradeLevelId
    );

    const tracks: Array<{
      boardingType: StudentBoardingType;
      payload: { enabled: boolean; name?: string; items: RawFeeItemInput[] };
    }> = [
      { boardingType: 'day', payload: input.day },
      { boardingType: 'boarding', payload: input.boarding },
    ];

    this.repo.transaction(() => {
      const now = new Date().toISOString();
      for (const { boardingType, payload } of tracks) {
        const existing = this.repo.findActiveFeeStructureByScope(
          actor.schoolId,
          input.campusId,
          input.academicTermId,
          input.gradeLevelId,
          boardingType
        );

        if (existing?.status === 'published') {
          if (!payload.enabled) {
            throw new ApiError(
              409,
              'FEE_STRUCTURE_PUBLISHED_LOCKED',
              `Published ${boardingType} fee structure cannot be disabled or modified. Use Credit Notes or Supplemental Invoices for mid-term adjustments.`
            );
          }
          // Check whether client attempted to mutate the locked published track
          const existingItems = this.repo.listFeeStructureItems(actor.schoolId, existing.id);
          const sameLength = existingItems.length === payload.items.length;
          const matchesExact =
            sameLength &&
            payload.items.every((incoming) => {
              const found = existingItems.find((e) => e.voteheadId === incoming.voteheadId);
              if (!found) return false;
              return (
                toCents(found.amount) === toCents(incoming.amount) &&
                resolveItemApplicability(found) === resolveItemApplicability(incoming) &&
                (found.notes ?? null) === (incoming.notes?.trim() ? incoming.notes.trim() : null)
              );
            });
          if (!matchesExact) {
            throw new ApiError(
              409,
              'FEE_STRUCTURE_PUBLISHED_LOCKED',
              `Published ${boardingType} fee structure cannot be modified. Use Credit Notes or Supplemental Invoices for mid-term adjustments.`
            );
          }
          continue;
        }

        if (!payload.enabled) {
          if (existing && existing.status === 'draft') {
            this.repo.deleteFeeStructureDraft(actor.schoolId, existing.id);
            this.repo.appendAuditLog({
              organizationId: actor.organizationId,
              schoolId: actor.schoolId,
              campusId: input.campusId,
              actorUserId: actor.userId,
              actorRole: actor.roleKey,
              action: 'fee_structure_draft_deleted',
              entityType: 'fee_structure',
              entityId: existing.id,
              metadataJson: {
                gradeLevelId: input.gradeLevelId,
                academicTermId: input.academicTermId,
                boardingType,
              },
            });
          }
          continue;
        }

        const structureName = this.formatStructureName(
          grade!.name,
          term.name,
          boardingType,
          payload.name ?? existing?.name
        );

        if (existing) {
          const itemRecords = this.buildFeeItemRecords(
            actor.schoolId,
            existing.id,
            payload.items,
            now
          );
          this.repo.updateFeeStructure(actor.schoolId, existing.id, {
            name: structureName,
            status: 'draft',
          });
          this.repo.replaceFeeStructureItems(actor.schoolId, existing.id, itemRecords);
          this.repo.appendAuditLog({
            organizationId: actor.organizationId,
            schoolId: actor.schoolId,
            campusId: input.campusId,
            actorUserId: actor.userId,
            actorRole: actor.roleKey,
            action: 'fee_structure_draft_saved',
            entityType: 'fee_structure',
            entityId: existing.id,
            metadataJson: {
              gradeLevelId: input.gradeLevelId,
              academicTermId: input.academicTermId,
              boardingType,
              itemCount: itemRecords.length,
            },
          });
        } else {
          const structureId = generateUuid();
          const itemRecords = this.buildFeeItemRecords(
            actor.schoolId,
            structureId,
            payload.items,
            now
          );
          this.repo.insertFeeStructure(
            {
              id: structureId,
              organizationId: actor.organizationId,
              schoolId: actor.schoolId,
              campusId: input.campusId,
              academicTermId: input.academicTermId,
              gradeLevelId: input.gradeLevelId,
              boardingType,
              name: structureName,
              status: 'draft',
              publishedAt: null,
              publishedBy: null,
              createdBy: actor.userId,
              createdAt: now,
              updatedAt: now,
            },
            itemRecords
          );
          this.repo.appendAuditLog({
            organizationId: actor.organizationId,
            schoolId: actor.schoolId,
            campusId: input.campusId,
            actorUserId: actor.userId,
            actorRole: actor.roleKey,
            action: 'fee_structure_created',
            entityType: 'fee_structure',
            entityId: structureId,
            metadataJson: {
              gradeLevelId: input.gradeLevelId,
              academicTermId: input.academicTermId,
              boardingType,
              itemCount: itemRecords.length,
            },
          });
        }
      }
    });

    return this.getGradeWorkspace(ctx, {
      campusId: input.campusId,
      academicTermId: input.academicTermId,
      gradeLevelId: input.gradeLevelId,
    });
  }

  public copyFeeStructuresFromGrade(
    ctx: AuthzContext,
    input: {
      campusId: string;
      academicTermId: string;
      sourceGradeLevelId: string;
      targetGradeLevelId: string;
      boardingTypes: StudentBoardingType[];
      overwriteExistingDrafts: boolean;
    }
  ): GradeWorkspacePayload {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'campus_admin']);
    assertCampusScope(actor, input.campusId);

    if (input.sourceGradeLevelId === input.targetGradeLevelId) {
      throw new ApiError(400, 'SAME_GRADE_LEVEL', 'Source and target grade levels must be different.');
    }

    const { term, grade: targetGrade } = this.validateCampusTermGrade(
      actor.schoolId,
      actor.organizationId,
      input.campusId,
      input.academicTermId,
      input.targetGradeLevelId
    );
    this.validateCampusTermGrade(
      actor.schoolId,
      actor.organizationId,
      input.campusId,
      input.academicTermId,
      input.sourceGradeLevelId
    );

    const uniqueTracks = Array.from(new Set(input.boardingTypes));

    this.repo.transaction(() => {
      const now = new Date().toISOString();
      let copiedAny = false;

      for (const boardingType of uniqueTracks) {
        const targetExisting = this.repo.findActiveFeeStructureByScope(
          actor.schoolId,
          input.campusId,
          input.academicTermId,
          input.targetGradeLevelId,
          boardingType
        );
        if (targetExisting?.status === 'published') {
          throw new ApiError(
            409,
            'FEE_STRUCTURE_PUBLISHED_LOCKED',
            `Target grade already has a published ${boardingType} fee structure and cannot be overwritten.`
          );
        }

        const source = this.repo.findActiveFeeStructureByScope(
          actor.schoolId,
          input.campusId,
          input.academicTermId,
          input.sourceGradeLevelId,
          boardingType
        );
        if (!source) continue;

        if (targetExisting && !input.overwriteExistingDrafts) {
          throw new ApiError(
            409,
            'DRAFT_ALREADY_EXISTS',
            `Target grade already has a ${boardingType} draft. Enable overwrite to replace it.`
          );
        }

        const sourceItems = this.repo.listFeeStructureItems(actor.schoolId, source.id);
        const targetId = targetExisting?.id ?? generateUuid();
        const clonedItems: FeeStructureItemRecord[] = sourceItems.map((it) => {
          const applicability = resolveItemApplicability(it);
          return {
            id: generateUuid(),
            schoolId: actor.schoolId,
            feeStructureId: targetId,
            voteheadId: it.voteheadId,
            amount: fromCents(toCents(it.amount)),
            isOptional: applicability === 'optional_opt_in',
            applicability,
            notes: it.notes ?? null,
            createdAt: now,
          };
        });

        const name = this.formatStructureName(targetGrade!.name, term.name, boardingType);
        if (targetExisting) {
          this.repo.updateFeeStructure(actor.schoolId, targetId, { name, status: 'draft' });
          this.repo.replaceFeeStructureItems(actor.schoolId, targetId, clonedItems);
        } else {
          this.repo.insertFeeStructure(
            {
              id: targetId,
              organizationId: actor.organizationId,
              schoolId: actor.schoolId,
              campusId: input.campusId,
              academicTermId: input.academicTermId,
              gradeLevelId: input.targetGradeLevelId,
              boardingType,
              name,
              status: 'draft',
              publishedAt: null,
              publishedBy: null,
              createdBy: actor.userId,
              createdAt: now,
              updatedAt: now,
            },
            clonedItems
          );
        }

        this.repo.appendAuditLog({
          organizationId: actor.organizationId,
          schoolId: actor.schoolId,
          campusId: input.campusId,
          actorUserId: actor.userId,
          actorRole: actor.roleKey,
          action: 'fee_structure_copied_from_grade',
          entityType: 'fee_structure',
          entityId: targetId,
          metadataJson: {
            sourceGradeLevelId: input.sourceGradeLevelId,
            targetGradeLevelId: input.targetGradeLevelId,
            boardingType,
            itemCount: clonedItems.length,
          },
        });
        copiedAny = true;
      }

      if (!copiedAny) {
        throw new ApiError(
          404,
          'SOURCE_FEE_STRUCTURE_NOT_FOUND',
          'No source fee structures found for the selected grade and track(s).'
        );
      }
    });

    return this.getGradeWorkspace(ctx, {
      campusId: input.campusId,
      academicTermId: input.academicTermId,
      gradeLevelId: input.targetGradeLevelId,
    });
  }

  public cloneGradeFromPreviousTerm(
    ctx: AuthzContext,
    input: {
      campusId: string;
      sourceAcademicTermId: string;
      targetAcademicTermId: string;
      gradeLevelId: string;
      percentageAdjustment: number;
      overwriteExistingDrafts?: boolean;
    }
  ): GradeWorkspacePayload {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'campus_admin']);
    assertCampusScope(actor, input.campusId);

    if (input.sourceAcademicTermId === input.targetAcademicTermId) {
      throw new ApiError(400, 'SAME_ACADEMIC_TERM', 'Source and target academic terms must be different.');
    }

    const { term: targetTerm, grade } = this.validateCampusTermGrade(
      actor.schoolId,
      actor.organizationId,
      input.campusId,
      input.targetAcademicTermId,
      input.gradeLevelId
    );
    this.validateCampusTermGrade(
      actor.schoolId,
      actor.organizationId,
      input.campusId,
      input.sourceAcademicTermId,
      input.gradeLevelId
    );

    const overwrite = input.overwriteExistingDrafts ?? true;

    this.repo.transaction(() => {
      const now = new Date().toISOString();
      let clonedAny = false;

      for (const boardingType of ['day', 'boarding'] as const) {
        const source = this.repo.findActiveFeeStructureByScope(
          actor.schoolId,
          input.campusId,
          input.sourceAcademicTermId,
          input.gradeLevelId,
          boardingType
        );
        if (!source) continue;

        const targetExisting = this.repo.findActiveFeeStructureByScope(
          actor.schoolId,
          input.campusId,
          input.targetAcademicTermId,
          input.gradeLevelId,
          boardingType
        );
        if (targetExisting?.status === 'published') {
          throw new ApiError(
            409,
            'FEE_STRUCTURE_PUBLISHED_LOCKED',
            `Target term already has a published ${boardingType} fee structure for this grade.`
          );
        }
        if (targetExisting && !overwrite) {
          throw new ApiError(
            409,
            'DRAFT_ALREADY_EXISTS',
            `Target term already has a ${boardingType} draft for this grade.`
          );
        }

        const sourceItems = this.repo.listFeeStructureItems(actor.schoolId, source.id);
        const targetId = targetExisting?.id ?? generateUuid();
        const clonedItems: FeeStructureItemRecord[] = sourceItems.map((it) => {
          const adjusted = roundAdjustedMoney(it.amount, input.percentageAdjustment);
          if (adjusted <= 0) {
            throw new ApiError(
              400,
              'INVALID_ADJUSTED_AMOUNT',
              'Percentage adjustment produced a non-positive fee line amount.'
            );
          }
          const applicability = resolveItemApplicability(it);
          return {
            id: generateUuid(),
            schoolId: actor.schoolId,
            feeStructureId: targetId,
            voteheadId: it.voteheadId,
            amount: adjusted,
            isOptional: applicability === 'optional_opt_in',
            applicability,
            notes: it.notes ?? null,
            createdAt: now,
          };
        });

        const name = this.formatStructureName(grade!.name, targetTerm.name, boardingType);
        if (targetExisting) {
          this.repo.updateFeeStructure(actor.schoolId, targetId, { name, status: 'draft' });
          this.repo.replaceFeeStructureItems(actor.schoolId, targetId, clonedItems);
        } else {
          this.repo.insertFeeStructure(
            {
              id: targetId,
              organizationId: actor.organizationId,
              schoolId: actor.schoolId,
              campusId: input.campusId,
              academicTermId: input.targetAcademicTermId,
              gradeLevelId: input.gradeLevelId,
              boardingType,
              name,
              status: 'draft',
              publishedAt: null,
              publishedBy: null,
              createdBy: actor.userId,
              createdAt: now,
              updatedAt: now,
            },
            clonedItems
          );
        }

        this.repo.appendAuditLog({
          organizationId: actor.organizationId,
          schoolId: actor.schoolId,
          campusId: input.campusId,
          actorUserId: actor.userId,
          actorRole: actor.roleKey,
          action: 'fee_structure_cloned_from_term',
          entityType: 'fee_structure',
          entityId: targetId,
          metadataJson: {
            sourceAcademicTermId: input.sourceAcademicTermId,
            targetAcademicTermId: input.targetAcademicTermId,
            gradeLevelId: input.gradeLevelId,
            boardingType,
            percentageAdjustment: input.percentageAdjustment,
            itemCount: clonedItems.length,
          },
        });
        clonedAny = true;
      }

      if (!clonedAny) {
        throw new ApiError(
          404,
          'SOURCE_TERM_STRUCTURE_NOT_FOUND',
          'No fee structures found in the selected source term for this grade.'
        );
      }
    });

    return this.getGradeWorkspace(ctx, {
      campusId: input.campusId,
      academicTermId: input.targetAcademicTermId,
      gradeLevelId: input.gradeLevelId,
    });
  }

  public publishByGradeFeeStructures(
    ctx: AuthzContext,
    input: {
      campusId: string;
      academicTermId: string;
      gradeLevelId: string;
      boardingTypes: StudentBoardingType[];
    }
  ): GradeWorkspacePayload {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'campus_admin']);
    assertCampusScope(actor, input.campusId);

    this.validateCampusTermGrade(
      actor.schoolId,
      actor.organizationId,
      input.campusId,
      input.academicTermId,
      input.gradeLevelId
    );

    const uniqueTracks = Array.from(new Set(input.boardingTypes));

    this.repo.transaction(() => {
      const now = new Date().toISOString();
      for (const boardingType of uniqueTracks) {
        const structure = this.repo.findActiveFeeStructureByScope(
          actor.schoolId,
          input.campusId,
          input.academicTermId,
          input.gradeLevelId,
          boardingType
        );
        if (!structure) {
          throw new ApiError(
            404,
            'FEE_STRUCTURE_NOT_FOUND',
            `No ${boardingType} draft fee structure found for this grade and term.`
          );
        }
        if (structure.status !== 'draft') {
          throw new ApiError(
            409,
            'FEE_STRUCTURE_NOT_DRAFT',
            `The ${boardingType} fee structure must be in draft status to publish.`
          );
        }
        const items = this.repo.listFeeStructureItems(actor.schoolId, structure.id);
        this.assertPublishable(items);

        this.repo.updateFeeStructure(actor.schoolId, structure.id, {
          status: 'published',
          publishedAt: now,
          publishedBy: actor.userId,
        });
        this.repo.appendAuditLog({
          organizationId: actor.organizationId,
          schoolId: actor.schoolId,
          campusId: input.campusId,
          actorUserId: actor.userId,
          actorRole: actor.roleKey,
          action: 'fee_structure_published',
          entityType: 'fee_structure',
          entityId: structure.id,
          metadataJson: {
            name: structure.name,
            boardingType,
            gradeLevelId: input.gradeLevelId,
            academicTermId: input.academicTermId,
            publishedBy: actor.userId,
          },
        });
      }
    });

    return this.getGradeWorkspace(ctx, {
      campusId: input.campusId,
      academicTermId: input.academicTermId,
      gradeLevelId: input.gradeLevelId,
    });
  }

  public setOptionalVoteheadSubscription(
    ctx: AuthzContext,
    input: { studentId: string; academicTermId: string; voteheadId: string; isActive: boolean }
  ) {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    const student = this.repo.getDb().tables.students.find(
      (s) => s.id === input.studentId && s.schoolId === actor.schoolId && s.deletedAt === null
    );
    if (!student) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    assertCampusScope(actor, student.campusId);
    const vh = this.repo.findVoteheadById(actor.schoolId, input.voteheadId);
    if (!vh) throw new ApiError(404, 'VOTEHEAD_NOT_FOUND', 'Votehead not found.');

    return this.repo.upsertOptionalVotehead({
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      studentId: input.studentId,
      academicTermId: input.academicTermId,
      voteheadId: input.voteheadId,
      isActive: input.isActive,
      createdAt: new Date().toISOString(),
    });
  }

  // ---- Bulk Term Invoicing (idempotent, batched, exact minor-unit math) ----
  public bulkGenerateInvoices(
    ctx: AuthzContext,
    input: {
      campusId: string;
      academicTermId: string;
      gradeLevelId?: string;
      dueDate: string;
      includeCarryForward: boolean;
    }
  ): BulkInvoicingSummary {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    assertCampusScope(actor, input.campusId);

    const db = this.repo.getDb();
    const term = db.tables.terms.find(
      (t) =>
        t.id === input.academicTermId &&
        t.schoolId === actor.schoolId &&
        t.organizationId === actor.organizationId &&
        t.deletedAt === null
    );
    if (!term) throw new ApiError(404, 'TERM_NOT_FOUND', 'Academic term not found.');

    const academicYear = db.tables.academicYears.find((y) => y.id === term.academicYearId);
    const yearNum = academicYear ? Number(academicYear.name.replace(/\D+/g, '')) || new Date().getFullYear() : new Date().getFullYear();
    const termNum = term.sequenceOrder || 1;

    // Load published fee structures indexed by gradeLevelId:boardingType
    const structures = this.repo.listFeeStructures(actor.schoolId, {
      campusId: input.campusId,
      academicTermId: input.academicTermId,
      gradeLevelId: input.gradeLevelId,
      status: 'published',
    });
    const structureMap = new Map<string, { id: string; items: ReturnType<FinanceRepository['listFeeStructureItems']> }>();
    for (const st of structures) {
      structureMap.set(`${st.gradeLevelId}:${st.boardingType}`, {
        id: st.id,
        items: this.repo.listFeeStructureItems(actor.schoolId, st.id),
      });
    }

    const gradeByName = new Map(
      db.tables.gradeLevels
        .filter((g) => g.schoolId === actor.schoolId && g.deletedAt === null)
        .map((g) => [g.name.trim().toLowerCase(), g.id])
    );
    const activeStudents = db.tables.students.filter(
      (s) =>
        s.schoolId === actor.schoolId &&
        s.organizationId === actor.organizationId &&
        s.campusId === input.campusId &&
        s.status === 'ACTIVE' &&
        s.deletedAt === null
    );

    const jobId = generateUuid();
    let invoicedCount = 0;
    let skippedExistingCount = 0;
    let missingStructureCount = 0;
    let totalBilledCents = 0;
    let totalCarryForwardCents = 0;
    let totalCreditAutoAppliedCents = 0;

    this.repo.transaction(() => {
      for (const student of activeStudents) {
        const placement = db.tables.placements.find(
          (p) =>
            p.schoolId === actor.schoolId &&
            p.studentId === student.id &&
            p.status === 'ASSIGNED'
        );
        const gradeLevelId =
          placement?.gradeLevelId ?? gradeByName.get(student.gradeLevel.trim().toLowerCase()) ?? null;
        if (!gradeLevelId) {
          missingStructureCount += 1;
          continue;
        }
        if (input.gradeLevelId && gradeLevelId !== input.gradeLevelId) {
          continue;
        }

        const boardingType: StudentBoardingType =
          (placement?.boardingType ?? student.boardingPreference) === 'BOARDING'
            ? 'boarding'
            : 'day';
        const matched = structureMap.get(`${gradeLevelId}:${boardingType}`);
        if (!matched) {
          missingStructureCount += 1;
          continue;
        }

        // Strict idempotency / anti-double-billing guard
        if (
          this.repo.findNonVoidedInvoiceForStructure(
            actor.schoolId,
            input.academicTermId,
            student.id,
            matched.id
          )
        ) {
          skippedExistingCount += 1;
          continue;
        }

        const optIns = this.repo.getOptedInVoteheadIds(
          actor.schoolId,
          student.id,
          input.academicTermId
        );
        const invoiceId = generateUuid();
        const invoiceItems: StudentInvoiceItemRecord[] = [];
        let subtotalCents = 0;

        for (const item of matched.items) {
          const applicability = resolveItemApplicability(item);
          if (applicability === 'optional_opt_in' && !optIns.has(item.voteheadId)) {
            continue;
          }
          if (applicability === 'new_admissions_only') {
            const isAdmissionTerm = student.admittedTermId === input.academicTermId;
            if (!isAdmissionTerm) continue;
            if (this.repo.hasPriorInvoiceWithVotehead(actor.schoolId, student.id, item.voteheadId)) {
              continue;
            }
          }
          const vh = this.repo.findVoteheadById(actor.schoolId, item.voteheadId);
          const amtCents = toCents(item.amount);
          subtotalCents += amtCents;
          invoiceItems.push({
            id: generateUuid(),
            schoolId: actor.schoolId,
            invoiceId,
            voteheadId: item.voteheadId,
            description: vh?.name ?? 'Fee Item',
            amount: fromCents(amtCents),
            amountPaid: 0,
            isCarryForward: false,
          });
        }

        // Carry-forward unpaid balances from prior terms
        if (input.includeCarryForward) {
          const priorUnpaidCents = this.repo.store.studentInvoices
            .filter(
              (inv) =>
                inv.schoolId === actor.schoolId &&
                inv.studentId === student.id &&
                inv.academicTermId !== input.academicTermId &&
                (inv.status === 'issued' || inv.status === 'partially_paid')
            )
            .reduce((acc, inv) => acc + Math.max(0, toCents(inv.totalAmount) - toCents(inv.amountPaid)), 0);

          if (priorUnpaidCents > 0) {
            subtotalCents += priorUnpaidCents;
            totalCarryForwardCents += priorUnpaidCents;
            invoiceItems.push({
              id: generateUuid(),
              schoolId: actor.schoolId,
              invoiceId,
              voteheadId: null,
              description: 'Balance Brought Forward',
              amount: fromCents(priorUnpaidCents),
              amountPaid: 0,
              isCarryForward: true,
            });
          }
        }

        // Auto-apply prior overpayment credit balance
        const availableCredit = this.repo.getAvailableCreditBalance(actor.schoolId, student.id);
        const autoAppliedCredit =
          availableCredit > 0
            ? this.repo.consumeCreditBalance(
                actor.schoolId,
                student.id,
                Math.min(availableCredit, fromCents(subtotalCents))
              )
            : 0;
        const creditCents = toCents(autoAppliedCredit);
        totalCreditAutoAppliedCents += creditCents;

        const netTotalCents = Math.max(0, subtotalCents - creditCents);
        const status: FinanceInvoiceStatus = netTotalCents === 0 ? 'paid' : 'issued';
        const now = new Date().toISOString();
        const invoiceNumber = this.repo.nextInvoiceNumber(
          actor.schoolId,
          input.academicTermId,
          yearNum,
          termNum
        );

        this.repo.insertInvoice(
          {
            id: invoiceId,
            organizationId: actor.organizationId,
            schoolId: actor.schoolId,
            campusId: input.campusId,
            academicTermId: input.academicTermId,
            studentId: student.id,
            feeStructureId: matched.id,
            invoiceNumber,
            subtotalAmount: fromCents(subtotalCents),
            discountAmount: fromCents(creditCents),
            totalAmount: fromCents(netTotalCents),
            amountPaid: 0,
            status,
            dueDate: input.dueDate,
            issuedAt: now,
            createdAt: now,
            updatedAt: now,
          },
          invoiceItems
        );

        if (this.postLedgerJournal && netTotalCents > 0) {
          this.postLedgerJournal({
            organizationId: actor.organizationId,
            schoolId: actor.schoolId,
            campusId: input.campusId,
            entryDate: now.slice(0, 10),
            sourceType: 'FEE_INVOICE',
            sourceId: invoiceId,
            idempotencyKey: `finance:invoice:${invoiceId}`,
            reference: invoiceNumber,
            description: `Student fee invoice ${invoiceNumber}`,
            actorUserId: actor.userId,
            lines: [
              { accountCode: '1210', debitCents: netTotalCents, creditCents: 0, description: `Receivable for ${invoiceNumber}` },
              { accountCode: '4100', debitCents: 0, creditCents: netTotalCents, description: `Tuition & fee income (${invoiceNumber})` },
            ],
          });
        }

        invoicedCount += 1;
        totalBilledCents += netTotalCents;
      }

      this.repo.appendAuditLog({
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        campusId: input.campusId,
        actorUserId: actor.userId,
        actorRole: actor.roleKey,
        action: 'bulk_invoices_generated',
        entityType: 'invoice_batch',
        entityId: jobId,
        metadataJson: {
          academicTermId: input.academicTermId,
          gradeLevelId: input.gradeLevelId ?? null,
          invoicedCount,
          skippedExistingCount,
          missingStructureCount,
          totalBilled: fromCents(totalBilledCents),
        },
      });
    });

    return {
      jobId,
      campusId: input.campusId,
      academicTermId: input.academicTermId,
      gradeLevelId: input.gradeLevelId ?? null,
      dueDate: input.dueDate,
      includeCarryForward: input.includeCarryForward,
      invoicedCount,
      skippedExistingCount,
      missingStructureCount,
      totalBilled: fromCents(totalBilledCents),
      totalCarryForwardApplied: fromCents(totalCarryForwardCents),
      totalCreditAutoApplied: fromCents(totalCreditAutoAppliedCents),
    };
  }

  public listInvoices(
    ctx: AuthzContext,
    query: {
      campusId?: string;
      academicTermId?: string;
      gradeLevelId?: string;
      studentId?: string;
      status?: FinanceInvoiceStatus;
      search?: string;
      limit: number;
      offset: number;
    }
  ): { items: StudentInvoiceWithItems[]; total: number; limit: number; offset: number } {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin', 'auditor']);
    if (query.campusId) assertCampusScope(actor, query.campusId);

    const studentsMap = this.repo.getStudentNameMap(actor.schoolId);
    const searchLower = query.search?.trim().toLowerCase();

    const filtered = this.repo.store.studentInvoices
      .filter((inv) => {
        if (inv.schoolId !== actor.schoolId) return false;
        if (!canSeeCampus(actor, inv.campusId)) return false;
        if (query.campusId && inv.campusId !== query.campusId) return false;
        if (query.academicTermId && inv.academicTermId !== query.academicTermId) return false;
        if (query.studentId && inv.studentId !== query.studentId) return false;
        if (query.status && inv.status !== query.status) return false;
        if (searchLower) {
          const st = studentsMap.get(inv.studentId);
          const hay = `${inv.invoiceNumber} ${st?.fullName ?? ''} ${st?.admissionNumber ?? ''}`.toLowerCase();
          if (!hay.includes(searchLower)) return false;
        }
        return true;
      })
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));

    const total = filtered.length;
    const page = filtered.slice(query.offset, query.offset + query.limit);
    return {
      items: page.map((inv) => this.hydrateInvoice(inv.schoolId, inv.id)),
      total,
      limit: query.limit,
      offset: query.offset,
    };
  }

  public getInvoiceById(ctx: AuthzContext, id: string): StudentInvoiceWithItems {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin', 'auditor']);
    const inv = this.repo.findInvoiceById(actor.schoolId, id);
    if (!inv) throw new ApiError(404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
    assertCampusScope(actor, inv.campusId);
    return this.hydrateInvoice(actor.schoolId, id);
  }

  public getParentChildFinanceSummary(ctx: AuthzContext, studentId: string) {
    const actor = resolveParentFinanceActor(ctx, this.repo.getDb());
    assertParentGuardianLink(this.repo.getDb(), actor, studentId);
    return this.buildStudentFinanceSummary(actor.schoolId, actor.organizationId, studentId);
  }

  public getParentChildPublishedFeeStructure(
    ctx: AuthzContext,
    studentId: string,
    academicTermId?: string
  ): PublishedFeeScheduleView {
    const actor = resolveParentFinanceActor(ctx, this.repo.getDb());
    assertParentGuardianLink(this.repo.getDb(), actor, studentId);
    return this.buildPublishedFeeScheduleForStudent(
      actor.schoolId,
      actor.organizationId,
      studentId,
      academicTermId
    );
  }

  public getStudentFinanceSummary(ctx: AuthzContext) {
    const actor = resolveFinanceActor(ctx, ['student']);
    const settings = this.repo.getSettings(actor.schoolId, actor.organizationId);
    if (!settings.allowStudentView) {
      throw new ApiError(
        403,
        'STUDENT_FINANCE_VIEW_DISABLED',
        'Student fee balance viewing is currently disabled by school settings.'
      );
    }
    const studentId = resolveStudentIdForUser(this.repo.getDb(), actor);
    return this.buildStudentFinanceSummary(actor.schoolId, actor.organizationId, studentId);
  }

  public getStudentPublishedFeeStructure(
    ctx: AuthzContext,
    academicTermId?: string
  ): PublishedFeeScheduleView {
    const actor = resolveFinanceActor(ctx, ['student']);
    const settings = this.repo.getSettings(actor.schoolId, actor.organizationId);
    if (!settings.allowStudentView) {
      throw new ApiError(
        403,
        'STUDENT_FINANCE_VIEW_DISABLED',
        'Student fee schedule viewing is currently disabled by school settings.'
      );
    }
    const studentId = resolveStudentIdForUser(this.repo.getDb(), actor);
    return this.buildPublishedFeeScheduleForStudent(
      actor.schoolId,
      actor.organizationId,
      studentId,
      academicTermId
    );
  }

  private buildPublishedFeeScheduleForStudent(
    schoolId: string,
    organizationId: string,
    studentId: string,
    academicTermId?: string
  ): PublishedFeeScheduleView {
    const db = this.repo.getDb();
    const student = db.tables.students.find(
      (s) => s.id === studentId && s.schoolId === schoolId && s.deletedAt === null
    );
    if (!student) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');

    const terms = db.tables.terms
      .filter((t) => t.schoolId === schoolId && t.deletedAt === null)
      .sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || b.sequenceOrder - a.sequenceOrder);
    const term = academicTermId
      ? terms.find((t) => t.id === academicTermId) ?? null
      : terms[0] ?? null;
    if (!term) throw new ApiError(404, 'TERM_NOT_FOUND', 'Academic term not found.');

    const placement = db.tables.placements.find(
      (p) => p.schoolId === schoolId && p.studentId === student.id && p.status === 'ASSIGNED'
    );
    const grades = db.tables.gradeLevels.filter(
      (g) => g.schoolId === schoolId && g.deletedAt === null
    );
    const grade =
      (placement ? grades.find((g) => g.id === placement.gradeLevelId) : null) ??
      grades.find((g) => g.name.trim().toLowerCase() === student.gradeLevel.trim().toLowerCase()) ??
      null;
    if (!grade) {
      throw new ApiError(404, 'GRADE_NOT_FOUND', 'Could not resolve the student grade level.');
    }

    const boardingType: StudentBoardingType =
      (placement?.boardingType ?? student.boardingPreference) === 'BOARDING' ? 'boarding' : 'day';

    const structure = this.repo
      .listFeeStructures(schoolId, {
        campusId: student.campusId,
        academicTermId: term.id,
        gradeLevelId: grade.id,
        status: 'published',
      })
      .find((fs) => fs.boardingType === boardingType);

    const hydrated = structure ? this.hydrateFeeStructure(schoolId, structure.id) : null;
    const items = hydrated?.items ?? [];

    return {
      currency: this.repo.getSchoolCurrency(schoolId, organizationId),
      student: {
        id: student.id,
        fullName: [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' '),
        admissionNumber: student.admissionNumber,
        campusId: student.campusId,
        gradeLevelId: grade.id,
        gradeName: grade.name,
        boardingType,
      },
      academicTerm: {
        id: term.id,
        name: term.name,
      },
      feeStructure: hydrated
        ? {
            id: hydrated.id,
            name: hydrated.name,
            status: 'published',
            publishedAt: hydrated.publishedAt,
          }
        : null,
      totals: hydrated?.totals ?? {
        mandatoryAll: '0.00',
        newAdmissionsOnly: '0.00',
        optionalOptIn: '0.00',
      },
      groups: {
        termlyMandatoryFees: items.filter((i) => i.applicability === 'mandatory_all'),
        oneTimeAdmissionFees: items.filter((i) => i.applicability === 'new_admissions_only'),
        optionalAddOns: items.filter((i) => i.applicability === 'optional_opt_in'),
      },
    };
  }

  public buildStudentFinanceSummary(schoolId: string, organizationId: string, studentId: string) {
    const student = this.repo.getDb().tables.students.find(
      (s) => s.id === studentId && s.schoolId === schoolId && s.deletedAt === null
    );
    if (!student) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');

    const invoices = this.repo.store.studentInvoices
      .filter((i) => i.schoolId === schoolId && i.studentId === studentId && i.status !== 'voided')
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
      .map((i) => this.hydrateInvoice(schoolId, i.id));

    const payments = this.repo.store.feePayments
      .filter((p) => p.schoolId === schoolId && p.studentId === studentId)
      .sort((a, b) => b.paidAt.localeCompare(a.paidAt));

    const adjustments = this.repo.store.feeAdjustments
      .filter((a) => a.schoolId === schoolId && a.studentId === studentId && a.status === 'approved')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const totalInvoiced = invoices.reduce((acc, inv) => addMoney(acc, inv.totalAmount), 0);
    const totalPaidOnInvoices = invoices.reduce((acc, inv) => addMoney(acc, inv.amountPaid), 0);
    const outstandingBalance = fromCents(
      Math.max(0, toCents(subtractMoney(totalInvoiced, totalPaidOnInvoices)))
    );
    const creditBalance = this.repo.getAvailableCreditBalance(schoolId, studentId);

    return {
      currency: this.repo.getSchoolCurrency(schoolId, organizationId),
      student: {
        id: student.id,
        fullName: [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' '),
        admissionNumber: student.admissionNumber,
        gradeLevel: student.gradeLevel,
        stream: student.stream,
        campusId: student.campusId,
      },
      summary: {
        totalInvoiced,
        totalPaid: totalPaidOnInvoices,
        outstandingBalance,
        creditBalance,
        netBalance: subtractMoney(outstandingBalance, creditBalance),
      },
      invoices,
      payments,
      adjustments,
      mpesaEnabled: false,
    };
  }

  public getStudentOutstandingBalance(schoolId: string, studentId: string): number {
    const invoices = this.repo.store.studentInvoices.filter(
      (i) => i.schoolId === schoolId && i.studentId === studentId && i.status !== 'voided'
    );
    const totalInvoiced = invoices.reduce((acc, inv) => addMoney(acc, inv.totalAmount), 0);
    const totalPaid = invoices.reduce((acc, inv) => addMoney(acc, inv.amountPaid), 0);
    return fromCents(Math.max(0, toCents(subtractMoney(totalInvoiced, totalPaid))));
  }

  public hydrateFeeStructure(schoolId: string, id: string): FeeStructureWithItems {
    const header = this.repo.findFeeStructureById(schoolId, id);
    if (!header) throw new ApiError(404, 'FEE_STRUCTURE_NOT_FOUND', 'Fee structure not found.');
    const rawItems = this.repo.listFeeStructureItems(schoolId, id);
    const items: FeeStructureHydratedItem[] = rawItems
      .map((it) => {
        const vh = this.repo.findVoteheadById(schoolId, it.voteheadId);
        const applicability = resolveItemApplicability(it);
        return {
          ...it,
          isOptional: applicability === 'optional_opt_in',
          applicability,
          notes: it.notes ?? null,
          createdAt: it.createdAt ?? header.createdAt,
          voteheadName: vh?.name ?? 'Unknown Votehead',
          voteheadCode: vh?.code ?? 'UNK',
          allocationPriority: vh?.allocationPriority ?? 10,
        };
      })
      .sort((a, b) => a.allocationPriority - b.allocationPriority || a.voteheadName.localeCompare(b.voteheadName));

    const totalMandatory = items
      .filter((i) => i.applicability === 'mandatory_all')
      .reduce((acc, i) => addMoney(acc, i.amount), 0);
    const totalNewAdmissions = items
      .filter((i) => i.applicability === 'new_admissions_only')
      .reduce((acc, i) => addMoney(acc, i.amount), 0);
    const totalOptional = items
      .filter((i) => i.applicability === 'optional_opt_in')
      .reduce((acc, i) => addMoney(acc, i.amount), 0);

    return {
      ...header,
      publishedBy: header.publishedBy ?? null,
      items,
      totalMandatory,
      totalNewAdmissions,
      totalOptional,
      totals: {
        mandatoryAll: formatMoney2(totalMandatory),
        newAdmissionsOnly: formatMoney2(totalNewAdmissions),
        optionalOptIn: formatMoney2(totalOptional),
      },
    };
  }

  public hydrateInvoice(schoolId: string, id: string): StudentInvoiceWithItems {
    const inv = this.repo.findInvoiceById(schoolId, id);
    if (!inv) throw new ApiError(404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
    const items = this.repo.listInvoiceItems(schoolId, id);
    const db = this.repo.getDb();
    const stu = db.tables.students.find((s) => s.id === inv.studentId);
    const campus = db.tables.campuses.find((c) => c.id === inv.campusId);
    const term = db.tables.terms.find((t) => t.id === inv.academicTermId);
    return {
      ...inv,
      items,
      balanceDue: fromCents(Math.max(0, toCents(inv.totalAmount) - toCents(inv.amountPaid))),
      studentName: stu ? [stu.firstName, stu.middleName, stu.lastName].filter(Boolean).join(' ') : undefined,
      admissionNumber: stu?.admissionNumber,
      campusName: campus?.name,
      termName: term?.name,
    };
  }
}
