import type { AuthzContext } from '../../common/types/authz-context.ts';
import { generateUuid } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import type { AuditService } from '../audit/index.ts';
import type { FinanceInvoicingService, FinanceRepository } from '../finance/index.ts';
import { verifyGuardianLink, type ReportCardRecord } from '../parent/index.ts';
import type { BulkReportPdfWorker } from './bulk-report-pdf.worker.ts';
import type { ExamsRepository } from './exams.repository.ts';
import type {
  BulkReportPdfRequestInput,
  CreateExamCycleInput,
  CreateFeeClearanceBypassInput,
  MarksSheetQueryInput,
  PublishExamCycleInput,
  UpdateExamCycleInput,
  UpdateFeeClearanceSettingInput,
  UpdateReportCardTemplateInput,
  UpsertExamMarksInput,
} from './exams.schema.ts';
import type {
  BulkReportPdfJobRecord,
  ExamBroadsheetRow,
  ExamCycleRecord,
  ExamCycleSummary,
  ExamMarkRecord,
  ExamMarksSheetRow,
  FeeClearanceBypassRecord,
  FeeClearanceOutcome,
  FeeClearanceStudentRow,
  PublicReportVerificationSummary,
  ReportCardTemplateRecord,
} from './exams.types.ts';
import type { ReportCardPdfService } from './report-card-pdf.service.ts';
import type { ReportCardStorageService } from './report-card-storage.ts';

type ExamsActorTier =
  | 'school_admin'
  | 'academic_head'
  | 'campus_admin'
  | 'parent'
  | 'student'
  | 'teacher'
  | 'unauthorized';

interface ExamsScope {
  organizationId: string;
  schoolId: string;
  userId: string;
  roleTier: Exclude<ExamsActorTier, 'unauthorized'>;
  allowedCampusIds: string[] | null;
  canBypassFeeClearance: boolean;
  canManageExams: boolean;
}

function requireSchoolContext(ctx: AuthzContext): { organizationId: string; schoolId: string } {
  if (!ctx.organizationId || !ctx.schoolId) {
    throw new ApiError(
      400,
      'SCHOOL_CONTEXT_REQUIRED',
      'Select an active school context before accessing report cards.'
    );
  }
  return { organizationId: ctx.organizationId, schoolId: ctx.schoolId };
}

function resolveActorScope(ctx: AuthzContext): ExamsScope {
  const { organizationId, schoolId } = requireSchoolContext(ctx);
  const roles = new Set((ctx.roleKeys ?? []).map((r) => r.toLowerCase()));
  const perms = new Set(ctx.permissions ?? []);
  let roleTier: ExamsActorTier = 'unauthorized';

  if (ctx.isPlatformAdmin || roles.has('organization_admin') || roles.has('school_admin')) {
    roleTier = 'school_admin';
  } else if (roles.has('academic_head')) {
    roleTier = 'academic_head';
  } else if (roles.has('campus_admin')) {
    roleTier = 'campus_admin';
  } else if (roles.has('parent')) {
    roleTier = 'parent';
  } else if (roles.has('student')) {
    roleTier = 'student';
  } else if (roles.has('teacher')) {
    roleTier = 'teacher';
  } else if (perms.has('exams.manage') || perms.has('exams.fee_clearance.bypass')) {
    roleTier = ctx.scope === 'CAMPUS' ? 'campus_admin' : 'school_admin';
  } else if (perms.has('parent.self.portal') || perms.has('student.guardian.self.read')) {
    roleTier = 'parent';
  } else if (perms.has('student.self.read')) {
    roleTier = 'student';
  } else if (perms.has('exams.read')) {
    roleTier = 'teacher';
  }

  if (roleTier === 'unauthorized') {
    throw new ApiError(403, 'FORBIDDEN_REPORT_ACCESS', 'You do not have permission to access report cards.');
  }

  const isSchoolWide =
    roleTier === 'school_admin' ||
    roleTier === 'academic_head' ||
    Boolean(ctx.isPlatformAdmin);
  const allowedCampusIds = isSchoolWide
    ? null
    : ctx.authorizedCampusIds && ctx.authorizedCampusIds.length > 0
      ? ctx.authorizedCampusIds.slice()
      : ctx.campusId
        ? [ctx.campusId]
        : [];

  const canBypassFeeClearance =
    roleTier === 'school_admin' || perms.has('exams.fee_clearance.bypass');
  const canManageExams =
    roleTier === 'school_admin' ||
    roleTier === 'academic_head' ||
    roleTier === 'campus_admin' ||
    perms.has('exams.manage');

  return {
    organizationId,
    schoolId,
    userId: ctx.userId,
    roleTier,
    allowedCampusIds,
    canBypassFeeClearance,
    canManageExams,
  };
}

function assertCampusInScope(scope: ExamsScope, campusId: string): void {
  if (scope.allowedCampusIds === null) return;
  if (!scope.allowedCampusIds.includes(campusId)) {
    throw new ApiError(403, 'FORBIDDEN_CAMPUS_SCOPE', 'You are not assigned to this student’s campus.');
  }
}

export interface ExamsSignatureResolvers {
  findActiveForUser: (schoolId: string, userId: string) => { id: string; sha256Hex: string } | null;
  resolveImmutablePng: (schoolId: string, signatureId: string) => { buffer: Buffer; sha256Hex: string } | null;
}

export class ExamsService {
  constructor(
    private readonly repo: ExamsRepository,
    private readonly pdf: ReportCardPdfService,
    private readonly storage: ReportCardStorageService,
    private readonly worker: BulkReportPdfWorker,
    private readonly financeRepo: FinanceRepository,
    private readonly financeInvoicing: FinanceInvoicingService,
    private readonly audit: AuditService,
    private readonly signatures?: ExamsSignatureResolvers
  ) {}

  private ensureVerificationHash(reportCard: ReportCardRecord): ReportCardRecord {
    if (reportCard.verificationHash && reportCard.verificationHash.trim()) {
      return reportCard;
    }
    const hash = this.pdf.computeVerificationHash({
      schoolId: reportCard.schoolId,
      studentId: reportCard.studentId,
      reportCardId: reportCard.id,
      overallGrade: reportCard.overallGrade,
    });
    return this.repo.updateReportCardPdfCache(reportCard, {
      verificationHash: hash,
      pdfFileKey: reportCard.pdfFileKey ?? null,
      templateVersionRendered: reportCard.templateVersionRendered ?? null,
      pageCount: reportCard.pageCount ?? null,
    });
  }

  private assertFeeClearanceIfRequired(
    ctx: AuthzContext,
    scope: ExamsScope,
    reportCard: ReportCardRecord,
    studentCampusId: string
  ): FeeClearanceOutcome {
    const settings = this.financeRepo.getSettings(scope.schoolId, scope.organizationId);
    const threshold = Math.max(0, Number(settings.feeClearanceThreshold ?? 0));
    const gateEnabled = Boolean(settings.requireFeeClearanceForReportCard);

    if (!gateEnabled) {
      return {
        required: false,
        bypassed: false,
        bypassSource: null,
        bypassId: null,
        outstandingBalance: 0,
        threshold,
        currency: settings.currency,
      };
    }

    const outstandingBalance = this.financeInvoicing.getStudentOutstandingBalance(
      scope.schoolId,
      reportCard.studentId
    );
    const exceedsThreshold = outstandingBalance > threshold;

    // School Admins & Campus Admins bypass fee clearance gate unconditionally even with an outstanding balance.
    if (scope.roleTier === 'school_admin' || scope.roleTier === 'campus_admin') {
      if (exceedsThreshold) {
        this.audit.record({
          organizationId: scope.organizationId,
          schoolId: scope.schoolId,
          campusId: studentCampusId,
          actorUserId: scope.userId,
          action: 'report_cards.fee_clearance_bypassed',
          entityType: 'report_card',
          entityId: reportCard.id,
          metadata: {
            studentId: reportCard.studentId,
            bypassSource: 'admin_role',
            actorRole: scope.roleTier,
            outstandingBalance,
            threshold,
            currency: settings.currency,
          },
          requestId: ctx.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });
      }
      return {
        required: exceedsThreshold,
        bypassed: exceedsThreshold,
        bypassSource: exceedsThreshold ? 'admin_role' : null,
        bypassId: null,
        outstandingBalance,
        threshold,
        currency: settings.currency,
      };
    }

    if (!exceedsThreshold) {
      return {
        required: false,
        bypassed: false,
        bypassSource: null,
        bypassId: null,
        outstandingBalance,
        threshold,
        currency: settings.currency,
      };
    }

    // Check if a School Admin granted an active fee clearance bypass for this student/report card.
    const activeBypass = this.repo.findActiveFeeClearanceBypass(
      scope.schoolId,
      reportCard.studentId,
      reportCard.id
    );
    if (activeBypass) {
      this.audit.record({
        organizationId: scope.organizationId,
        schoolId: scope.schoolId,
        campusId: studentCampusId,
        actorUserId: scope.userId,
        action: 'report_cards.fee_clearance_bypassed',
        entityType: 'report_card',
        entityId: reportCard.id,
        metadata: {
          studentId: reportCard.studentId,
          bypassSource: 'waiver',
          bypassId: activeBypass.id,
          reason: activeBypass.reason,
          actorRole: scope.roleTier,
          outstandingBalance,
          threshold,
          currency: settings.currency,
        },
        requestId: ctx.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return {
        required: true,
        bypassed: true,
        bypassSource: 'waiver',
        bypassId: activeBypass.id,
        outstandingBalance,
        threshold,
        currency: settings.currency,
      };
    }

    throw new ApiError(
      403,
      'FEE_CLEARANCE_REQUIRED',
      `Fee clearance is required before downloading this report card. Outstanding balance: ${settings.currency} ${outstandingBalance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`,
      {
        outstandingBalance,
        threshold,
        currency: settings.currency,
      }
    );
  }

  private authorizeStudentReportAccess(ctx: AuthzContext, scope: ExamsScope, studentId: string) {
    const db = this.repo.getDb();
    const student = db.tables.students.find(
      (s) => s.id === studentId && s.schoolId === scope.schoolId && s.deletedAt === null
    );
    if (!student) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found in this school.');
    }

    if (scope.roleTier === 'school_admin' || scope.roleTier === 'academic_head') {
      return student;
    }
    if (scope.roleTier === 'campus_admin' || scope.roleTier === 'teacher') {
      assertCampusInScope(scope, student.campusId);
      return student;
    }
    if (scope.roleTier === 'parent') {
      verifyGuardianLink(
        db,
        {
          schoolId: scope.schoolId,
          organizationId: scope.organizationId,
          parentUserId: scope.userId,
          studentId: student.id,
        },
        { requireAcademics: true }
      );
      return student;
    }
    if (scope.roleTier === 'student') {
      if (!student.userId || student.userId !== ctx.userId) {
        throw new ApiError(
          403,
          'FORBIDDEN_STUDENT_SELF',
          'Students can only download their own report card.'
        );
      }
      return student;
    }
    throw new ApiError(403, 'FORBIDDEN_REPORT_ACCESS', 'Access denied.');
  }

  public getFeeClearanceSettings(ctx: AuthzContext) {
    const scope = resolveActorScope(ctx);
    if (!scope.canManageExams) {
      throw new ApiError(403, 'FORBIDDEN_ADMIN_ONLY', 'Only school or campus admins can view report card settings.');
    }
    const finance = this.financeRepo.getSettings(scope.schoolId, scope.organizationId);
    const template = this.repo.getTemplate(scope.schoolId);
    return {
      requireFeeClearanceForReportCard: Boolean(finance.requireFeeClearanceForReportCard),
      feeClearanceThreshold: Number(finance.feeClearanceThreshold ?? 0),
      currency: finance.currency,
      template,
    };
  }

  public updateFeeClearanceSettings(ctx: AuthzContext, input: UpdateFeeClearanceSettingInput) {
    const scope = resolveActorScope(ctx);
    if (!scope.canBypassFeeClearance) {
      throw new ApiError(403, 'FORBIDDEN_SCHOOL_ADMIN_ONLY', 'Only school admins can change fee clearance rules.');
    }
    const current = this.financeRepo.getSettings(scope.schoolId, scope.organizationId);
    const updated = this.financeRepo.upsertSettings({
      ...current,
      requireFeeClearanceForReportCard: input.requireFeeClearanceForReportCard,
      feeClearanceThreshold: input.feeClearanceThreshold,
      updatedAt: new Date().toISOString(),
    });
    return {
      requireFeeClearanceForReportCard: Boolean(updated.requireFeeClearanceForReportCard),
      feeClearanceThreshold: Number(updated.feeClearanceThreshold ?? 0),
      currency: updated.currency,
    };
  }

  public listFeeClearanceStudents(ctx: AuthzContext): {
    gateEnabled: boolean;
    threshold: number;
    currency: string;
    students: FeeClearanceStudentRow[];
  } {
    const scope = resolveActorScope(ctx);
    if (!scope.canManageExams) {
      throw new ApiError(
        403,
        'FORBIDDEN_ADMIN_ONLY',
        'Only school or campus admins can view student fee clearance status.'
      );
    }
    const db = this.repo.getDb();
    const finance = this.financeRepo.getSettings(scope.schoolId, scope.organizationId);
    const gateEnabled = Boolean(finance.requireFeeClearanceForReportCard);
    const threshold = Math.max(0, Number(finance.feeClearanceThreshold ?? 0));

    const published = this.repo
      .listReportCardsForSchool(scope.schoolId)
      .filter((rc) => Boolean(rc.publishedAt))
      .filter((rc) => scope.allowedCampusIds === null || scope.allowedCampusIds.includes(rc.campusId));

    const rows: FeeClearanceStudentRow[] = [];
    for (const rc of published) {
      const student = db.tables.students.find((s) => s.id === rc.studentId && s.deletedAt === null);
      if (!student) continue;
      const campus = db.tables.campuses.find((c) => c.id === student.campusId);
      const outstandingBalance = this.financeInvoicing.getStudentOutstandingBalance(
        scope.schoolId,
        student.id
      );
      const activeBypass = this.repo.findActiveFeeClearanceBypass(scope.schoolId, student.id, rc.id);
      const isBlockedForFamily = gateEnabled && outstandingBalance > threshold && !activeBypass;
      rows.push({
        studentId: student.id,
        studentName: [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' '),
        admissionNumber: student.admissionNumber,
        campusId: student.campusId,
        campusName: campus?.name ?? 'Main Campus',
        gradeLevel: student.gradeLevel,
        stream: student.stream,
        reportCardId: rc.id,
        cycleId: this.repo.resolveExamCycleId(rc),
        termLabel: rc.termLabel,
        overallGrade: rc.overallGrade,
        outstandingBalance,
        threshold,
        currency: finance.currency,
        gateEnabled,
        isBlockedForFamily,
        activeBypass,
      });
    }

    rows.sort((a, b) => {
      if (a.isBlockedForFamily !== b.isBlockedForFamily) return a.isBlockedForFamily ? -1 : 1;
      if (b.outstandingBalance !== a.outstandingBalance) return b.outstandingBalance - a.outstandingBalance;
      return a.studentName.localeCompare(b.studentName);
    });

    return {
      gateEnabled,
      threshold,
      currency: finance.currency,
      students: rows,
    };
  }

  public grantFeeClearanceBypass(
    ctx: AuthzContext,
    input: CreateFeeClearanceBypassInput,
    meta: { requestId: string; ip: string | null; userAgent: string | null }
  ): { bypass: FeeClearanceBypassRecord } {
    const scope = resolveActorScope(ctx);
    if (!scope.canBypassFeeClearance) {
      throw new ApiError(
        403,
        'FORBIDDEN_SCHOOL_ADMIN_ONLY',
        'Only school admins can grant a fee clearance bypass.'
      );
    }
    const db = this.repo.getDb();
    const student = db.tables.students.find(
      (s) => s.id === input.studentId && s.schoolId === scope.schoolId && s.deletedAt === null
    );
    if (!student) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found in this school.');
    }

    const reportCardId = input.reportCardId ?? null;
    if (reportCardId) {
      const reportCard = this.repo.findReportCardById(scope.schoolId, reportCardId);
      if (!reportCard || reportCard.studentId !== student.id) {
        throw new ApiError(404, 'REPORT_CARD_NOT_FOUND', 'Report card not found for this student.');
      }
    }

    const finance = this.financeRepo.getSettings(scope.schoolId, scope.organizationId);
    const threshold = Math.max(0, Number(finance.feeClearanceThreshold ?? 0));
    const outstandingBalance = this.financeInvoicing.getStudentOutstandingBalance(
      scope.schoolId,
      student.id
    );

    const bypass: FeeClearanceBypassRecord = {
      id: generateUuid(),
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: student.campusId,
      studentId: student.id,
      reportCardId,
      reason: input.reason.trim(),
      outstandingBalanceAtGrant: outstandingBalance,
      thresholdAtGrant: threshold,
      currency: finance.currency,
      grantedByUserId: scope.userId,
      grantedByName: ctx.fullName || ctx.email || 'School Admin',
      grantedAt: new Date().toISOString(),
      expiresAt: input.expiresAt ? new Date(input.expiresAt).toISOString() : null,
      revokedAt: null,
      revokedByUserId: null,
    };

    this.repo.insertFeeClearanceBypass(bypass);
    this.audit.record({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: student.campusId,
      actorUserId: scope.userId,
      action: 'report_cards.fee_clearance_bypass_granted',
      entityType: 'fee_clearance_bypass',
      entityId: bypass.id,
      metadata: {
        studentId: student.id,
        reportCardId,
        outstandingBalance,
        threshold,
        currency: finance.currency,
        reason: bypass.reason,
        expiresAt: bypass.expiresAt,
      },
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    return { bypass };
  }

  public revokeFeeClearanceBypass(
    ctx: AuthzContext,
    bypassId: string,
    meta: { requestId: string; ip: string | null; userAgent: string | null }
  ): { bypass: FeeClearanceBypassRecord } {
    const scope = resolveActorScope(ctx);
    if (!scope.canBypassFeeClearance) {
      throw new ApiError(
        403,
        'FORBIDDEN_SCHOOL_ADMIN_ONLY',
        'Only school admins can revoke a fee clearance bypass.'
      );
    }
    const revoked = this.repo.revokeFeeClearanceBypass(scope.schoolId, bypassId, scope.userId);
    if (!revoked) {
      throw new ApiError(404, 'BYPASS_NOT_FOUND', 'Fee clearance bypass not found.');
    }
    this.audit.record({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: revoked.campusId,
      actorUserId: scope.userId,
      action: 'report_cards.fee_clearance_bypass_revoked',
      entityType: 'fee_clearance_bypass',
      entityId: revoked.id,
      metadata: {
        studentId: revoked.studentId,
        reportCardId: revoked.reportCardId,
      },
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    return { bypass: revoked };
  }

  public updateTemplate(ctx: AuthzContext, input: UpdateReportCardTemplateInput): ReportCardTemplateRecord {
    const scope = resolveActorScope(ctx);
    if (scope.roleTier !== 'school_admin' && scope.roleTier !== 'academic_head') {
      throw new ApiError(403, 'FORBIDDEN_SCHOOL_ADMIN_ONLY', 'Only school admins can update report card templates.');
    }
    const current = this.repo.getTemplate(scope.schoolId);
    const updated: ReportCardTemplateRecord = {
      schoolId: scope.schoolId,
      version: input.bumpVersion ? current.version + 1 : current.version,
      headerColorHex: input.headerColorHex ?? current.headerColorHex,
      showCbcCompetencies: input.showCbcCompetencies ?? current.showCbcCompetencies,
      footerNote: input.footerNote ?? current.footerNote,
      updatedAt: new Date().toISOString(),
    };
    return this.repo.upsertTemplate(updated);
  }

  public listExamCycles(
    ctx: AuthzContext,
    options?: { includeDrafts?: boolean }
  ): { cycles: ExamCycleSummary[] } {
    const scope = resolveActorScope(ctx);
    if (!scope.canManageExams && scope.roleTier !== 'teacher') {
      throw new ApiError(403, 'FORBIDDEN_ADMIN_ONLY', 'Only school staff can view exam cycles and print bundles.');
    }
    const db = this.repo.getDb();
    const template = this.repo.getTemplate(scope.schoolId);
    const reportCards = this.repo
      .listReportCardsForSchool(scope.schoolId)
      .filter((r) => Boolean(r.publishedAt))
      .filter((r) => scope.allowedCampusIds === null || scope.allowedCampusIds.includes(r.campusId));

    const storedCycles = this.repo.listStoredExamCycles(scope.schoolId);
    const storedById = new Map(storedCycles.map((c) => [c.id, c]));
    const cycleMap = new Map<string, ExamCycleSummary>();
    const sectionCounts = new Map<
      string,
      Map<
        string,
        {
          published: number;
          cached: number;
          label: string;
          campusId: string;
          campusName: string;
          gradeLevel: string;
          stream: string | null;
        }
      >
    >();

    // Seed map with explicitly created exam cycles when requested
    if (options?.includeDrafts) {
      for (const sc of storedCycles) {
        const year = db.tables.academicYears.find((y) => y.id === sc.academicYearId);
        const term = db.tables.terms.find((t) => t.id === sc.academicTermId);
        const marksCount = this.repo
          .listMarksForCycle(scope.schoolId, sc.id)
          .filter((m) => scope.allowedCampusIds === null || scope.allowedCampusIds.includes(m.campusId))
          .length;
        cycleMap.set(sc.id, {
          id: sc.id,
          academicYearId: sc.academicYearId,
          academicYearName: year?.name ?? 'Academic Year',
          academicTermId: sc.academicTermId,
          termName: term?.name ?? 'Term',
          name: sc.name,
          code: sc.code,
          examType: sc.examType,
          curriculumCode: sc.curriculumCode,
          maxScore: sc.maxScore,
          status: sc.status,
          startsAt: sc.startsAt,
          endsAt: sc.endsAt,
          publishedAt: sc.publishedAt,
          marksEnteredCount: marksCount,
          isLegacyTermCycle: false,
          publishedReportCount: 0,
          classSections: [],
        });
        sectionCounts.set(sc.id, new Map());
      }
    }

    for (const rc of reportCards) {
      const cycleId = this.repo.resolveExamCycleId(rc);
      const student = db.tables.students.find((s) => s.id === rc.studentId && s.deletedAt === null);
      if (!student) continue;

      if (!cycleMap.has(cycleId)) {
        const stored = storedById.get(cycleId);
        const year = db.tables.academicYears.find((y) => y.id === rc.academicYearId);
        const term = db.tables.terms.find((t) => t.id === rc.academicTermId);
        const marksCount = stored
          ? this.repo
              .listMarksForCycle(scope.schoolId, stored.id)
              .filter((m) => scope.allowedCampusIds === null || scope.allowedCampusIds.includes(m.campusId))
              .length
          : 0;
        cycleMap.set(cycleId, {
          id: cycleId,
          academicYearId: rc.academicYearId,
          academicYearName: year?.name ?? rc.termLabel,
          academicTermId: rc.academicTermId,
          termName: term?.name ?? rc.termLabel,
          name: stored?.name ?? `${term?.name ?? rc.termLabel} Final Assessment`,
          code: stored?.code,
          examType: stored?.examType ?? 'end_term',
          curriculumCode: stored?.curriculumCode ?? rc.curriculumCode,
          maxScore: stored?.maxScore ?? 100,
          status: stored?.status ?? 'published',
          startsAt: stored?.startsAt ?? null,
          endsAt: stored?.endsAt ?? null,
          publishedAt: stored?.publishedAt ?? rc.publishedAt,
          marksEnteredCount: marksCount,
          isLegacyTermCycle: !stored,
          publishedReportCount: 0,
          classSections: [],
        });
        sectionCounts.set(cycleId, new Map());
      }
      const cycle = cycleMap.get(cycleId)!;
      cycle.publishedReportCount += 1;

      const sectionInfo = this.repo.resolveStudentClassSectionKey(student);
      const campus = db.tables.campuses.find((c) => c.id === student.campusId);
      const cycleSections = sectionCounts.get(cycleId)!;
      const existingSection = cycleSections.get(sectionInfo.id) ?? {
        published: 0,
        cached: 0,
        label: sectionInfo.label,
        campusId: student.campusId,
        campusName: campus?.name ?? 'Main Campus',
        gradeLevel: student.gradeLevel,
        stream: student.stream,
      };
      existingSection.published += 1;
      if (rc.templateVersionRendered === template.version && rc.pdfFileKey && this.storage.exists(rc.pdfFileKey)) {
        existingSection.cached += 1;
      }
      cycleSections.set(sectionInfo.id, existingSection);
    }

    for (const [cycleId, cycle] of cycleMap.entries()) {
      const map = sectionCounts.get(cycleId)!;
      cycle.classSections = Array.from(map.entries())
        .map(([id, info]) => ({
          id,
          label: info.label,
          campusId: info.campusId,
          campusName: info.campusName,
          gradeLevel: info.gradeLevel,
          stream: info.stream,
          publishedReportCount: info.published,
          cachedPdfCount: info.cached,
        }))
        .sort((a, b) => a.campusName.localeCompare(b.campusName) || a.label.localeCompare(b.label));
    }

    return { cycles: Array.from(cycleMap.values()) };
  }

  public async getOrRenderReportCardPdf(
    ctx: AuthzContext,
    input: { reportCardId?: string; cycleId?: string; studentId?: string }
  ): Promise<{
    buffer: Buffer;
    filename: string;
    verificationHash: string;
    cacheStatus: 'HIT' | 'MISS';
    fileKey: string;
    templateVersion: number;
    pageCount: number;
    actorRole: ExamsScope['roleTier'];
    feeClearance: FeeClearanceOutcome;
    signedUrl: { downloadUrl: string; expiresAt: string; expiresIn: number };
  }> {
    const scope = resolveActorScope(ctx);
    const db = this.repo.getDb();

    let reportCard: ReportCardRecord | null = null;
    if (input.reportCardId) {
      reportCard = this.repo.findReportCardById(scope.schoolId, input.reportCardId);
    } else if (input.cycleId && input.studentId) {
      reportCard = this.repo.findReportCardByCycleAndStudent(scope.schoolId, input.cycleId, input.studentId);
    }

    if (!reportCard || (input.studentId && reportCard.studentId !== input.studentId)) {
      throw new ApiError(404, 'REPORT_CARD_NOT_FOUND', 'Report card not found.');
    }

    // 1. Verify RBAC (school_admin, campus_admin campus scope, parent guardian link with academics, student self)
    const student = this.authorizeStudentReportAccess(ctx, scope, reportCard.studentId);

    // Ensure published before parent/student download
    if (!reportCard.publishedAt && (scope.roleTier === 'parent' || scope.roleTier === 'student')) {
      throw new ApiError(404, 'REPORT_CARD_NOT_PUBLISHED', 'This report card has not been published yet.');
    }

    // 2. Fee Clearance Gate (school_admin & campus_admin bypass unconditionally; family may use active school-admin waiver)
    const feeClearance = this.assertFeeClearanceIfRequired(ctx, scope, reportCard, student.campusId);

    // 3. Cache check (pdf_file_key exists AND template_version_rendered === template.version)
    const template = this.repo.getTemplate(scope.schoolId);
    const cycleId = this.repo.resolveExamCycleId(reportCard);
    const ensured = this.ensureVerificationHash(reportCard);

    if (
      ensured.pdfFileKey &&
      ensured.templateVersionRendered === template.version &&
      this.storage.exists(ensured.pdfFileKey)
    ) {
      const cachedBuffer = this.storage.readBuffer(ensured.pdfFileKey);
      if (cachedBuffer) {
        const safeAdm = student.admissionNumber.replace(/[^a-zA-Z0-9_-]/g, '');
        const safeTerm = ensured.termLabel.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40);
        return {
          buffer: cachedBuffer,
          filename: `report-card-${safeAdm}-${safeTerm}.pdf`,
          verificationHash: ensured.verificationHash!,
          cacheStatus: 'HIT',
          fileKey: ensured.pdfFileKey,
          templateVersion: template.version,
          pageCount: ensured.pageCount ?? 1,
          actorRole: scope.roleTier,
          feeClearance,
          signedUrl: this.storage.createSignedDownloadUrl(ensured.pdfFileKey),
        };
      }
    }

    // Cache miss or template updated -> render fresh PDF with embedded QR code + immutable pinned signature & cache it
    const school = db.tables.schools.find((s) => s.id === scope.schoolId);
    const campus = db.tables.campuses.find((c) => c.id === student.campusId);
    const term = db.tables.terms.find((t) => t.id === ensured.academicTermId);
    const storedCycle = ensured.examCycleId
      ? this.repo.findExamCycleById(scope.schoolId, ensured.examCycleId)
      : null;
    const pinnedSig =
      ensured.signatureId && this.signatures
        ? this.signatures.resolveImmutablePng(scope.schoolId, ensured.signatureId)
        : null;
    const rendered = await this.pdf.renderReportCardPdf({
      schoolName: school?.name ?? 'Darasa360 School',
      campusName: campus?.name ?? 'Main Campus',
      studentName: [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' '),
      admissionNumber: student.admissionNumber,
      gradeLevel: student.gradeLevel,
      stream: student.stream,
      examCycleName:
        storedCycle?.name ?? (term?.name ? `${term.name} Assessment` : ensured.termLabel),
      reportCard: ensured,
      template,
      signatureImagePng: pinnedSig?.buffer ?? null,
      signatureId: ensured.signatureId ?? null,
    });

    const fileKey = this.storage.buildIndividualPdfKey(scope.schoolId, cycleId, student.id);
    this.storage.writeBuffer(fileKey, rendered.buffer);
    this.repo.updateReportCardPdfCache(ensured, {
      verificationHash: rendered.verificationHash,
      pdfFileKey: fileKey,
      templateVersionRendered: template.version,
      pageCount: rendered.pageCount,
    });

    return {
      buffer: rendered.buffer,
      filename: rendered.filename,
      verificationHash: rendered.verificationHash,
      cacheStatus: 'MISS',
      fileKey,
      templateVersion: template.version,
      pageCount: rendered.pageCount,
      actorRole: scope.roleTier,
      feeClearance,
      signedUrl: this.storage.createSignedDownloadUrl(fileKey),
    };
  }

  public ensureReportCardHashForListing(reportCard: ReportCardRecord): string {
    return this.ensureVerificationHash(reportCard).verificationHash!;
  }

  public pinReportCardSignature(
    ctx: AuthzContext,
    reportCardId: string,
    meta: { requestId: string; ip: string | null; userAgent: string | null }
  ): { reportCard: ReportCardRecord; alreadyPinned: boolean } {
    const scope = resolveActorScope(ctx);
    if (!scope.canManageExams) {
      throw new ApiError(
        403,
        'FORBIDDEN_ADMIN_ONLY',
        'Only school or campus admins can sign published report cards.'
      );
    }
    const rc = this.repo.findReportCardById(scope.schoolId, reportCardId);
    if (!rc) {
      throw new ApiError(404, 'REPORT_CARD_NOT_FOUND', 'Report card not found.');
    }
    if (scope.roleTier === 'campus_admin') {
      assertCampusInScope(scope, rc.campusId);
    }
    if (rc.signatureId) {
      return { reportCard: rc, alreadyPinned: true };
    }
    const activeSig = this.signatures?.findActiveForUser(scope.schoolId, scope.userId) ?? null;
    if (!activeSig) {
      throw new ApiError(
        400,
        'ACTIVE_SIGNATURE_REQUIRED',
        'Upload an active staff signature in your profile before signing report cards.'
      );
    }
    const updated = this.repo.pinReportCardSignature(rc, {
      signatureId: activeSig.id,
      signatureSha256Hex: activeSig.sha256Hex,
      signedByUserId: scope.userId,
    });
    this.audit.record({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: rc.campusId,
      actorUserId: scope.userId,
      action: 'REPORT_CARD_SIGNED',
      entityType: 'report_card',
      entityId: rc.id,
      metadata: {
        studentId: rc.studentId,
        signatureId: activeSig.id,
        sha256Hex: activeSig.sha256Hex,
        tenantId: scope.schoolId,
        ipAddress: meta.ip,
      },
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return { reportCard: updated, alreadyPinned: false };
  }

  public verifyPublicReport(verificationHash: string): PublicReportVerificationSummary {
    const db = this.repo.getDb();
    const reportCard = this.repo.findReportCardByVerificationHash(verificationHash);
    if (!reportCard) {
      throw new ApiError(
        404,
        'REPORT_VERIFICATION_NOT_FOUND',
        'No published official report card matched this verification code.'
      );
    }
    const school = db.tables.schools.find((s) => s.id === reportCard.schoolId && s.deletedAt === null);
    const student = db.tables.students.find((s) => s.id === reportCard.studentId && s.deletedAt === null);
    const term = db.tables.terms.find((t) => t.id === reportCard.academicTermId);
    const storedCycle = reportCard.examCycleId
      ? this.repo.findExamCycleById(reportCard.schoolId, reportCard.examCycleId)
      : null;
    if (!school || !student) {
      throw new ApiError(
        404,
        'REPORT_VERIFICATION_NOT_FOUND',
        'No published official report card matched this verification code.'
      );
    }
    return {
      verified: true,
      verificationHash: reportCard.verificationHash!.toUpperCase(),
      schoolName: school.name,
      studentName: [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' '),
      admissionNumber: student.admissionNumber,
      examCycle:
        storedCycle?.name ??
        (term?.name ? `${term.name} Final Assessment` : reportCard.termLabel),
      term: reportCard.termLabel,
      overallGrade: reportCard.overallGrade,
      publishedDate: reportCard.publishedAt,
    };
  }

  public enqueueBulkReportBundle(
    ctx: AuthzContext,
    cycleId: string,
    input: BulkReportPdfRequestInput,
    meta: { requestId: string; ip: string | null; userAgent: string | null }
  ) {
    const scope = resolveActorScope(ctx);
    if (!scope.canManageExams) {
      throw new ApiError(
        403,
        'FORBIDDEN_BULK_PRINT',
        'Only School Admins and Campus Admins can generate bulk report card print bundles.'
      );
    }

    const db = this.repo.getDb();
    const school = db.tables.schools.find((s) => s.id === scope.schoolId && s.deletedAt === null);
    if (!school) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found.');
    }

    const published = this.repo.listPublishedReportCardsForCycle(scope.schoolId, cycleId);
    if (published.length === 0) {
      throw new ApiError(404, 'NO_PUBLISHED_REPORT_CARDS', 'No published report cards found for this exam cycle.');
    }

    const items = [];
    let resolvedLabel = 'Selected Stream';
    let resolvedCampusId: string | null = null;

    for (const rc of published) {
      const student = db.tables.students.find((s) => s.id === rc.studentId && s.deletedAt === null);
      if (!student) continue;
      const section = this.repo.resolveStudentClassSectionKey(student);
      if (section.id !== input.classSectionId) continue;

      resolvedLabel = section.label;
      resolvedCampusId = student.campusId;
      assertCampusInScope(scope, student.campusId);

      const campus = db.tables.campuses.find((c) => c.id === student.campusId);
      items.push({
        reportCard: this.ensureVerificationHash(rc),
        studentName: [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' '),
        admissionNumber: student.admissionNumber,
        gradeLevel: student.gradeLevel,
        stream: student.stream,
        campusName: campus?.name ?? 'Main Campus',
      });
    }

    if (items.length === 0) {
      throw new ApiError(
        404,
        'NO_REPORTS_IN_SECTION',
        'No published report cards were found for that class/stream section in this exam cycle.'
      );
    }

    if (resolvedCampusId) {
      assertCampusInScope(scope, resolvedCampusId);
    }

    const storedCycle = this.repo.findExamCycleById(scope.schoolId, cycleId);
    const term = db.tables.terms.find((t) => t.id === (storedCycle?.academicTermId ?? cycleId));
    const cycleName =
      storedCycle?.name ??
      (term?.name ? `${term.name} Final Assessment` : published[0].termLabel);

    const job = this.worker.enqueue({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      schoolName: school.name,
      cycleId,
      cycleName,
      classSectionId: input.classSectionId,
      classSectionLabel: resolvedLabel,
      requestedByUserId: scope.userId,
      duplexSafe: input.duplexSafe,
      includeZipArchive: input.includeZipArchive,
      items,
    });

    this.audit.record({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: resolvedCampusId,
      actorUserId: scope.userId,
      action: 'report_cards.bulk_bundle_enqueued',
      entityType: 'bulk_report_pdf_job',
      entityId: job.id,
      metadata: {
        cycleId,
        classSectionId: input.classSectionId,
        classSectionLabel: resolvedLabel,
        totalStudents: items.length,
        duplexSafe: input.duplexSafe,
        includeZipArchive: input.includeZipArchive,
      },
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    return {
      jobId: job.id,
      queue: job.queue,
      status: job.status,
      cycleId: job.cycleId,
      classSectionId: job.classSectionId,
      classSectionLabel: job.classSectionLabel,
      totalStudents: job.totalStudents,
    };
  }

  public hydrateJobWithSignedLinks(job: BulkReportPdfJobRecord) {
    return {
      ...job,
      bundleDownloadUrl: job.bundleFileKey
        ? this.storage.createSignedDownloadUrl(job.bundleFileKey).downloadUrl
        : null,
      zipDownloadUrl: job.zipFileKey
        ? this.storage.createSignedDownloadUrl(job.zipFileKey).downloadUrl
        : null,
    };
  }

  public listBulkJobs(ctx: AuthzContext) {
    const scope = resolveActorScope(ctx);
    if (!scope.canManageExams) {
      throw new ApiError(403, 'FORBIDDEN_BULK_PRINT', 'Only School Admins and Campus Admins can view print bundle jobs.');
    }
    return {
      jobs: this.repo.listBulkJobs(scope.schoolId).map((j) => this.hydrateJobWithSignedLinks(j)),
    };
  }

  public getBulkJob(ctx: AuthzContext, jobId: string) {
    const scope = resolveActorScope(ctx);
    if (!scope.canManageExams) {
      throw new ApiError(403, 'FORBIDDEN_BULK_PRINT', 'Only School Admins and Campus Admins can view print bundle jobs.');
    }
    const job = this.repo.findBulkJob(scope.schoolId, jobId);
    if (!job) {
      throw new ApiError(404, 'JOB_NOT_FOUND', 'Bulk report bundle job not found.');
    }
    return { job: this.hydrateJobWithSignedLinks(job) };
  }

  public serveSignedDownload(input: {
    fileKey: string;
    expires: string;
    signature: string;
  }): { buffer: Buffer; contentType: string; filename: string } {
    const verifiedKey = this.storage.verifySignedDownload(input);
    const buffer = this.storage.readBuffer(verifiedKey);
    if (!buffer) {
      throw new ApiError(404, 'FILE_NOT_FOUND', 'Requested report file was not found in storage.');
    }
    const isZip = verifiedKey.toLowerCase().endsWith('.zip');
    const filename = verifiedKey.split('/').pop() ?? (isZip ? 'report-cards.zip' : 'report-card.pdf');
    return {
      buffer,
      contentType: isZip ? 'application/zip' : 'application/pdf',
      filename: filename.replace(/[^a-zA-Z0-9._-]/g, '_'),
    };
  }

  public getMarksWorkspaceMeta(ctx: AuthzContext) {
    const scope = resolveActorScope(ctx);
    if (!scope.canManageExams && scope.roleTier !== 'teacher') {
      throw new ApiError(
        403,
        'FORBIDDEN_EXAMS_ACCESS',
        'Only school academic staff can access the exam marks workspace.'
      );
    }

    const db = this.repo.getDb();
    const academicYears = db.tables.academicYears
      .filter((y) => y.schoolId === scope.schoolId && y.deletedAt === null)
      .sort((a, b) => b.startDate.localeCompare(a.startDate));
    const terms = db.tables.terms
      .filter((t) => t.schoolId === scope.schoolId && t.deletedAt === null)
      .sort((a, b) => a.sequenceOrder - b.sequenceOrder);

    const campusById = new Map(
      db.tables.campuses
        .filter((c) => c.schoolId === scope.schoolId && c.deletedAt === null)
        .map((c) => [c.id, c])
    );
    const gradeById = new Map(
      db.tables.gradeLevels
        .filter((g) => g.schoolId === scope.schoolId && g.deletedAt === null)
        .map((g) => [g.id, g])
    );

    const allocations =
      scope.roleTier === 'teacher'
        ? this.repo.resolveTeacherAllocations({
            schoolId: scope.schoolId,
            organizationId: scope.organizationId,
            userId: scope.userId,
          })
        : null;

    const classes = db.tables.classes
      .filter((c) => {
        if (c.schoolId !== scope.schoolId || c.deletedAt !== null || c.status === 'INACTIVE') {
          return false;
        }
        if (scope.allowedCampusIds !== null && !scope.allowedCampusIds.includes(c.campusId)) {
          return false;
        }
        if (scope.roleTier === 'teacher' && allocations) {
          return allocations.assignedClassIds.has(c.id);
        }
        return true;
      })
      .map((c) => {
        const grade = gradeById.get(c.gradeLevelId);
        const campus = campusById.get(c.campusId);
        return {
          id: c.id,
          campusId: c.campusId,
          campusName: campus?.name ?? 'Main Campus',
          gradeLevelId: c.gradeLevelId,
          gradeLevelName: grade?.name ?? c.name,
          curriculumCode: grade?.curriculumCode ?? c.curriculumCode ?? 'CBE',
          name: c.name,
          streamName: c.streamName,
          code: c.code,
        };
      })
      .sort((a, b) => a.campusName.localeCompare(b.campusName) || a.name.localeCompare(b.name));

    const subjects = db.tables.subjects
      .filter(
        (s) => s.schoolId === scope.schoolId && s.deletedAt === null && s.status !== 'INACTIVE'
      )
      .map((s) => ({
        id: s.id,
        name: s.name,
        code: s.code,
        curriculumCode: s.curriculumCode,
        isElective: s.isElective,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    const curricula = db.tables.schoolCurricula
      .filter((sc) => sc.schoolId === scope.schoolId && sc.isEnabled)
      .map((sc) => sc.curriculumCode);

    const gradingScaleBands = db.tables.gradingScaleBands
      .filter((b) => b.schoolId === scope.schoolId && b.deletedAt === null)
      .sort((a, b) => b.minPercentage - a.minPercentage || a.sequenceOrder - b.sequenceOrder);

    return {
      academicYears,
      terms,
      classes,
      subjects,
      curricula: curricula.length > 0 ? curricula : ['CBE'],
      gradingScaleBands,
      capabilities: {
        roleTier: scope.roleTier,
        canManageCycles: scope.canManageExams,
        canEnterMarks: scope.canManageExams || scope.roleTier === 'teacher',
        canPublish: scope.canManageExams,
        isTeacherScoped: scope.roleTier === 'teacher',
        classTeacherClassIds: allocations ? Array.from(allocations.classTeacherClassIds) : [],
        assignedSubjectPairs: allocations ? Array.from(allocations.subjectPairs) : [],
      },
    };
  }

  public createExamCycle(
    ctx: AuthzContext,
    input: CreateExamCycleInput,
    meta: { requestId: string; ip: string | null; userAgent: string | null }
  ): { cycle: ExamCycleRecord } {
    const scope = resolveActorScope(ctx);
    if (!scope.canManageExams) {
      throw new ApiError(
        403,
        'FORBIDDEN_EXAMS_MANAGE',
        'Only school admins, campus admins, or academic heads can create exam cycles.'
      );
    }

    const db = this.repo.getDb();
    const year = db.tables.academicYears.find(
      (y) => y.id === input.academicYearId && y.schoolId === scope.schoolId && y.deletedAt === null
    );
    if (!year) {
      throw new ApiError(404, 'ACADEMIC_YEAR_NOT_FOUND', 'Academic year not found in this school.');
    }

    const term = db.tables.terms.find(
      (t) =>
        t.id === input.academicTermId &&
        t.schoolId === scope.schoolId &&
        t.academicYearId === year.id &&
        t.deletedAt === null
    );
    if (!term) {
      throw new ApiError(404, 'TERM_NOT_FOUND', 'Academic term not found for the selected academic year.');
    }

    const normalizedCode = (
      input.code?.trim() ||
      `${term.code}-${input.examType.toUpperCase().slice(0, 4)}-${Date.now().toString().slice(-4)}`
    )
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '-');

    const duplicateCode = this.repo
      .listStoredExamCycles(scope.schoolId)
      .some((c) => c.code.toUpperCase() === normalizedCode);
    if (duplicateCode) {
      throw new ApiError(
        409,
        'EXAM_CYCLE_CODE_EXISTS',
        `An exam cycle with code "${normalizedCode}" already exists.`
      );
    }

    if (input.startsAt && input.endsAt && input.startsAt > input.endsAt) {
      throw new ApiError(400, 'INVALID_DATE_RANGE', 'End date must be on or after start date.');
    }

    const now = new Date().toISOString();
    const record: ExamCycleRecord = {
      id: generateUuid(),
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      academicYearId: year.id,
      academicTermId: term.id,
      name: input.name.trim(),
      code: normalizedCode,
      examType: input.examType,
      curriculumCode: input.curriculumCode.trim().toUpperCase(),
      maxScore: Number(input.maxScore),
      status: input.status,
      startsAt: input.startsAt ?? null,
      endsAt: input.endsAt ?? null,
      publishedAt: null,
      createdByUserId: scope.userId,
      createdAt: now,
      updatedAt: now,
    };

    this.repo.insertExamCycle(record);
    this.audit.record({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: ctx.campusId ?? null,
      actorUserId: scope.userId,
      action: 'exams.cycle_created',
      entityType: 'exam_cycle',
      entityId: record.id,
      metadata: {
        name: record.name,
        code: record.code,
        examType: record.examType,
        curriculumCode: record.curriculumCode,
        maxScore: record.maxScore,
        status: record.status,
      },
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    return { cycle: record };
  }

  public updateExamCycle(
    ctx: AuthzContext,
    cycleId: string,
    input: UpdateExamCycleInput,
    meta: { requestId: string; ip: string | null; userAgent: string | null }
  ): { cycle: ExamCycleRecord } {
    const scope = resolveActorScope(ctx);
    if (!scope.canManageExams) {
      throw new ApiError(
        403,
        'FORBIDDEN_EXAMS_MANAGE',
        'Only school admins, campus admins, or academic heads can update exam cycles.'
      );
    }

    const existing = this.resolveExamCycleOrLegacyTerm(scope.schoolId, cycleId, true);
    if (!existing) {
      throw new ApiError(404, 'EXAM_CYCLE_NOT_FOUND', 'Exam cycle not found.');
    }

    if (
      input.maxScore !== undefined &&
      input.maxScore !== existing.maxScore &&
      this.repo.listMarksForCycle(scope.schoolId, cycleId).length > 0
    ) {
      throw new ApiError(
        409,
        'MARKS_ALREADY_ENTERED',
        'Cannot change maximum score after marks have already been recorded for this exam cycle.'
      );
    }

    const nextStart = input.startsAt !== undefined ? input.startsAt : existing.startsAt;
    const nextEnd = input.endsAt !== undefined ? input.endsAt : existing.endsAt;
    if (nextStart && nextEnd && nextStart > nextEnd) {
      throw new ApiError(400, 'INVALID_DATE_RANGE', 'End date must be on or after start date.');
    }

    const updated = this.repo.updateExamCycle(scope.schoolId, cycleId, {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.examType !== undefined ? { examType: input.examType } : {}),
      ...(input.curriculumCode !== undefined
        ? { curriculumCode: input.curriculumCode.trim().toUpperCase() }
        : {}),
      ...(input.maxScore !== undefined ? { maxScore: Number(input.maxScore) } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.startsAt !== undefined ? { startsAt: input.startsAt } : {}),
      ...(input.endsAt !== undefined ? { endsAt: input.endsAt } : {}),
    });

    if (!updated) {
      throw new ApiError(404, 'EXAM_CYCLE_NOT_FOUND', 'Exam cycle not found.');
    }

    this.audit.record({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: ctx.campusId ?? null,
      actorUserId: scope.userId,
      action: 'exams.cycle_updated',
      entityType: 'exam_cycle',
      entityId: updated.id,
      metadata: {
        previousStatus: existing.status,
        nextStatus: updated.status,
        name: updated.name,
      },
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    return { cycle: updated };
  }

  public getMarksSheet(ctx: AuthzContext, cycleId: string, query: MarksSheetQueryInput) {
    const scope = resolveActorScope(ctx);
    if (!scope.canManageExams && scope.roleTier !== 'teacher') {
      throw new ApiError(403, 'FORBIDDEN_EXAMS_ACCESS', 'You do not have permission to view exam marks.');
    }

    const cycle = this.resolveExamCycleOrLegacyTerm(scope.schoolId, cycleId, false);
    if (!cycle) {
      throw new ApiError(404, 'EXAM_CYCLE_NOT_FOUND', 'Exam cycle not found.');
    }

    const db = this.repo.getDb();
    const cls = db.tables.classes.find(
      (c) => c.id === query.classId && c.schoolId === scope.schoolId && c.deletedAt === null
    );
    if (!cls) {
      throw new ApiError(404, 'CLASS_NOT_FOUND', 'Class section not found in this school.');
    }
    assertCampusInScope(scope, cls.campusId);

    const allocations =
      scope.roleTier === 'teacher'
        ? this.repo.resolveTeacherAllocations({
            schoolId: scope.schoolId,
            organizationId: scope.organizationId,
            userId: scope.userId,
            academicYearId: cycle.academicYearId,
          })
        : null;

    if (scope.roleTier === 'teacher' && allocations && !allocations.assignedClassIds.has(cls.id)) {
      throw new ApiError(
        403,
        'FORBIDDEN_TEACHER_ASSIGNMENT',
        'You are not assigned to teach or manage this class in the active academic year.'
      );
    }

    const gradeLevel = db.tables.gradeLevels.find((g) => g.id === cls.gradeLevelId);
    const campus = db.tables.campuses.find((c) => c.id === cls.campusId);
    const classCurriculum = (gradeLevel?.curriculumCode ?? cls.curriculumCode ?? cycle.curriculumCode).toUpperCase();

    const students = this.repo.listClassStudents({
      schoolId: scope.schoolId,
      academicYearId: cycle.academicYearId,
      academicTermId: cycle.academicTermId,
      classId: cls.id,
    });

    const subjects = db.tables.subjects
      .filter((s) => {
        if (s.schoolId !== scope.schoolId || s.deletedAt !== null || s.status === 'INACTIVE') {
          return false;
        }
        const subjCurr = s.curriculumCode.toUpperCase();
        return subjCurr === 'SHARED' || subjCurr === classCurriculum || subjCurr === cycle.curriculumCode.toUpperCase();
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const classMarks = this.repo.listMarksForCycle(scope.schoolId, cycle.id, { classId: cls.id });
    const markByStudentSubject = new Map<string, ExamMarkRecord>();
    for (const m of classMarks) {
      markByStudentSubject.set(`${m.studentId}|${m.subjectId}`, m);
    }

    const remarks = this.repo.listStudentRemarksForCycle(scope.schoolId, cycle.id);
    const remarkByStudent = new Map(remarks.map((r) => [r.studentId, r]));

    const publishedCardsForCycle = this.repo.listPublishedReportCardsForCycle(scope.schoolId, cycle.id);
    const publishedCardStudentIds = new Set(publishedCardsForCycle.map((rc) => rc.studentId));
    const subjectByIdOrCode = new Map<string, string>();
    for (const s of subjects) {
      subjectByIdOrCode.set(s.id, s.id);
      subjectByIdOrCode.set(s.code.toUpperCase(), s.id);
    }
    for (const rc of publishedCardsForCycle) {
      if (!remarkByStudent.has(rc.studentId) && (rc.classTeacherComment || rc.principalComment)) {
        remarkByStudent.set(rc.studentId, {
          id: `legacy-${rc.id}`,
          organizationId: rc.organizationId,
          schoolId: rc.schoolId,
          campusId: rc.campusId,
          examCycleId: cycle.id,
          studentId: rc.studentId,
          classTeacherComment: rc.classTeacherComment ?? null,
          principalComment: rc.principalComment ?? null,
          updatedByUserId: rc.signedByUserId ?? 'system',
          updatedAt: rc.updatedAt,
        });
      }
      for (const sr of rc.subjectResults) {
        const resolvedSubjId =
          subjectByIdOrCode.get(sr.subjectId) ??
          subjectByIdOrCode.get(sr.subjectCode.toUpperCase()) ??
          sr.subjectId;
        const key = `${rc.studentId}|${resolvedSubjId}`;
        if (!markByStudentSubject.has(key)) {
          const pct = sr.score === null ? null : Math.round(Number(sr.score) * 10) / 10;
          const band =
            pct !== null
              ? this.repo.resolveGradeFromBands(scope.schoolId, cycle.curriculumCode, pct)
              : null;
          markByStudentSubject.set(key, {
            id: `legacy-${rc.id}-${resolvedSubjId}`,
            organizationId: rc.organizationId,
            schoolId: rc.schoolId,
            campusId: rc.campusId,
            examCycleId: cycle.id,
            academicYearId: rc.academicYearId,
            academicTermId: rc.academicTermId,
            classId: cls.id,
            subjectId: resolvedSubjId,
            studentId: rc.studentId,
            rawScore: pct,
            maxScore: cycle.maxScore,
            percentage: pct,
            grade: sr.grade || band?.grade || 'ABS',
            points: band?.points ?? null,
            cbcLevel: sr.cbcLevel ?? band?.label ?? null,
            isAbsent: pct === null,
            teacherComment: sr.teacherComment ?? null,
            enteredByUserId: 'system',
            enteredByName: 'Published Record',
            enteredAt: rc.publishedAt ?? rc.createdAt,
            updatedAt: rc.updatedAt,
          });
        }
      }
    }

    const isClassTeacher =
      scope.canManageExams || Boolean(allocations?.classTeacherClassIds.has(cls.id));
    const canEditPrincipalRemarks =
      scope.roleTier === 'school_admin' || scope.roleTier === 'academic_head';
    const cycleWritableForActor =
      cycle.status === 'open_for_marks' || (scope.canManageExams && cycle.status === 'draft');

    const subjectOverview = subjects.map((subj) => {
      let gradedCount = 0;
      let absentCount = 0;
      let pctSum = 0;
      let pctCount = 0;
      for (const stu of students) {
        const mark = markByStudentSubject.get(`${stu.id}|${subj.id}`);
        if (!mark) continue;
        if (mark.isAbsent) {
          absentCount += 1;
        } else if (mark.percentage !== null) {
          gradedCount += 1;
          pctSum += mark.percentage;
          pctCount += 1;
        }
      }
      const isTeacherAssignedSubj =
        scope.canManageExams ||
        Boolean(
          allocations &&
            (allocations.classTeacherClassIds.has(cls.id) ||
              allocations.subjectPairs.has(`${cls.id}|${subj.id}`))
        );
      return {
        subjectId: subj.id,
        subjectCode: subj.code,
        subjectName: subj.name,
        gradedCount,
        absentCount,
        totalStudents: students.length,
        averagePercentage: pctCount > 0 ? Math.round((pctSum / pctCount) * 10) / 10 : null,
        canEdit: cycleWritableForActor && isTeacherAssignedSubj,
      };
    });

    const selectedSubject = query.subjectId
      ? subjects.find((s) => s.id === query.subjectId) ??
        db.tables.subjects.find(
          (s) => s.id === query.subjectId && s.schoolId === scope.schoolId && s.deletedAt === null
        ) ??
        null
      : subjects[0] ?? null;

    if (query.subjectId && !selectedSubject) {
      throw new ApiError(404, 'SUBJECT_NOT_FOUND', 'Subject not found in this school.');
    }

    const canEditSelectedSubject = Boolean(
      selectedSubject &&
        cycleWritableForActor &&
        (scope.canManageExams ||
          (allocations &&
            (allocations.classTeacherClassIds.has(cls.id) ||
              allocations.subjectPairs.has(`${cls.id}|${selectedSubject.id}`))))
    );

    const rows: ExamMarksSheetRow[] = selectedSubject
      ? students.map((stu) => {
          const mark = markByStudentSubject.get(`${stu.id}|${selectedSubject.id}`);
          const remark = remarkByStudent.get(stu.id);
          return {
            studentId: stu.id,
            admissionNumber: stu.admissionNumber,
            fullName: [stu.firstName, stu.middleName, stu.lastName].filter(Boolean).join(' '),
            campusId: stu.campusId,
            gradeLevel: stu.gradeLevel,
            stream: stu.stream,
            markId: mark?.id ?? null,
            rawScore: mark?.rawScore ?? null,
            maxScore: mark?.maxScore ?? cycle.maxScore,
            percentage: mark?.percentage ?? null,
            grade: mark?.grade ?? '',
            points: mark?.points ?? null,
            cbcLevel: mark?.cbcLevel ?? null,
            isAbsent: mark?.isAbsent ?? false,
            teacherComment: mark?.teacherComment ?? null,
            enteredByName: mark?.enteredByName ?? null,
            updatedAt: mark?.updatedAt ?? null,
            classTeacherComment: remark?.classTeacherComment ?? null,
            principalComment: remark?.principalComment ?? null,
            reportCardPublished: publishedCardStudentIds.has(stu.id),
          };
        })
      : [];

    const numericRows = rows.filter((r) => !r.isAbsent && r.percentage !== null && r.rawScore !== null);
    const absentRows = rows.filter((r) => r.isAbsent);
    const missingRows = rows.filter((r) => !r.isAbsent && r.rawScore === null);
    const rawSum = numericRows.reduce((acc, r) => acc + (r.rawScore ?? 0), 0);
    const pctSum = numericRows.reduce((acc, r) => acc + (r.percentage ?? 0), 0);
    const highestPct =
      numericRows.length > 0 ? Math.max(...numericRows.map((r) => r.percentage ?? 0)) : null;
    const passCount = numericRows.filter((r) => (r.percentage ?? 0) >= 50).length;

    const broadsheet: ExamBroadsheetRow[] = students.map((stu) => {
      const cells = subjects.map((subj) => {
        const mark = markByStudentSubject.get(`${stu.id}|${subj.id}`);
        return {
          subjectId: subj.id,
          subjectCode: subj.code,
          subjectName: subj.name,
          rawScore: mark?.rawScore ?? null,
          percentage: mark?.percentage ?? null,
          grade: mark?.grade ?? '',
          isAbsent: mark?.isAbsent ?? false,
        };
      });
      const gradedCells = cells.filter((c) => !c.isAbsent && c.percentage !== null);
      const avgPct =
        gradedCells.length > 0
          ? Math.round(
              (gradedCells.reduce((sum, c) => sum + (c.percentage ?? 0), 0) / gradedCells.length) * 10
            ) / 10
          : null;
      const overallBand =
        avgPct !== null
          ? this.repo.resolveGradeFromBands(scope.schoolId, cycle.curriculumCode, avgPct)
          : null;
      const remark = remarkByStudent.get(stu.id);
      return {
        studentId: stu.id,
        admissionNumber: stu.admissionNumber,
        fullName: [stu.firstName, stu.middleName, stu.lastName].filter(Boolean).join(' '),
        subjectsGradedCount: gradedCells.length,
        averagePercentage: avgPct,
        overallGrade: overallBand?.grade ?? '—',
        classTeacherComment: remark?.classTeacherComment ?? null,
        principalComment: remark?.principalComment ?? null,
        reportCardPublished: publishedCardStudentIds.has(stu.id),
        cells,
      };
    });

    const gradingScaleBands = this.repo.getGradingScaleBands(scope.schoolId, cycle.curriculumCode);

    return {
      cycle,
      classInfo: {
        id: cls.id,
        name: cls.name,
        code: cls.code,
        campusId: cls.campusId,
        campusName: campus?.name ?? 'Main Campus',
        gradeLevelName: gradeLevel?.name ?? cls.name,
        streamName: cls.streamName,
        curriculumCode: classCurriculum,
      },
      subjectInfo: selectedSubject
        ? {
            id: selectedSubject.id,
            code: selectedSubject.code,
            name: selectedSubject.name,
            curriculumCode: selectedSubject.curriculumCode,
          }
        : null,
      gradingScaleBands,
      subjectOverview,
      rows,
      broadsheet,
      permissions: {
        canEditSelectedSubject,
        canEditClassTeacherRemarks: cycleWritableForActor && isClassTeacher,
        canEditPrincipalRemarks: cycleWritableForActor && canEditPrincipalRemarks,
        canManageCycle: scope.canManageExams,
      },
      summary: {
        totalStudents: rows.length,
        enteredCount: numericRows.length,
        absentCount: absentRows.length,
        missingCount: missingRows.length,
        averageRawScore:
          numericRows.length > 0 ? Math.round((rawSum / numericRows.length) * 10) / 10 : null,
        averagePercentage:
          numericRows.length > 0 ? Math.round((pctSum / numericRows.length) * 10) / 10 : null,
        highestPercentage: highestPct,
        passCount,
      },
    };
  }

  public saveMarksSheet(
    ctx: AuthzContext,
    cycleId: string,
    input: UpsertExamMarksInput,
    meta: { requestId: string; ip: string | null; userAgent: string | null }
  ): { savedCount: number; deletedCount: number; remarksUpdatedCount: number } {
    const scope = resolveActorScope(ctx);
    if (!scope.canManageExams && scope.roleTier !== 'teacher') {
      throw new ApiError(403, 'FORBIDDEN_EXAMS_ACCESS', 'You do not have permission to enter exam marks.');
    }

    const cycle = this.resolveExamCycleOrLegacyTerm(scope.schoolId, cycleId, false);
    if (!cycle) {
      throw new ApiError(404, 'EXAM_CYCLE_NOT_FOUND', 'Exam cycle not found.');
    }

    if (cycle.status === 'locked' || cycle.status === 'published') {
      throw new ApiError(
        409,
        'EXAM_CYCLE_LOCKED',
        'This exam cycle is locked or published. Reopen it for marks before editing scores.'
      );
    }

    if (scope.roleTier === 'teacher' && cycle.status !== 'open_for_marks') {
      throw new ApiError(
        403,
        'EXAM_CYCLE_NOT_OPEN',
        'Teachers can only submit marks when the exam cycle status is Open for Marks.'
      );
    }

    const db = this.repo.getDb();
    const cls = db.tables.classes.find(
      (c) => c.id === input.classId && c.schoolId === scope.schoolId && c.deletedAt === null
    );
    if (!cls) {
      throw new ApiError(404, 'CLASS_NOT_FOUND', 'Class section not found in this school.');
    }
    assertCampusInScope(scope, cls.campusId);

    const subject = db.tables.subjects.find(
      (s) => s.id === input.subjectId && s.schoolId === scope.schoolId && s.deletedAt === null
    );
    if (!subject) {
      throw new ApiError(404, 'SUBJECT_NOT_FOUND', 'Subject not found in this school.');
    }

    const allocations =
      scope.roleTier === 'teacher'
        ? this.repo.resolveTeacherAllocations({
            schoolId: scope.schoolId,
            organizationId: scope.organizationId,
            userId: scope.userId,
            academicYearId: cycle.academicYearId,
          })
        : null;

    if (
      scope.roleTier === 'teacher' &&
      allocations &&
      !allocations.classTeacherClassIds.has(cls.id) &&
      !allocations.subjectPairs.has(`${cls.id}|${subject.id}`)
    ) {
      throw new ApiError(
        403,
        'FORBIDDEN_TEACHER_ASSIGNMENT',
        'Teachers can only enter marks for classes and subjects assigned to them.'
      );
    }

    const classStudents = this.repo.listClassStudents({
      schoolId: scope.schoolId,
      academicYearId: cycle.academicYearId,
      academicTermId: cycle.academicTermId,
      classId: cls.id,
    });
    const studentById = new Map(classStudents.map((s) => [s.id, s]));

    // Validate all scores before mutating store
    for (const entry of input.entries) {
      if (!studentById.has(entry.studentId)) {
        throw new ApiError(
          400,
          'STUDENT_NOT_IN_CLASS',
          'One or more selected students do not belong to this class section.'
        );
      }
      if (!entry.isAbsent && entry.rawScore !== null) {
        if (entry.rawScore < 0 || entry.rawScore > cycle.maxScore) {
          throw new ApiError(
            400,
            'INVALID_SCORE',
            `Score must be between 0 and ${cycle.maxScore}.`
          );
        }
      }
    }

    if (input.remarks && input.remarks.length > 0) {
      const canEditClassTeacher =
        scope.canManageExams || Boolean(allocations?.classTeacherClassIds.has(cls.id));
      const canEditPrincipal =
        scope.roleTier === 'school_admin' || scope.roleTier === 'academic_head';
      for (const r of input.remarks) {
        if (!studentById.has(r.studentId)) {
          throw new ApiError(
            400,
            'STUDENT_NOT_IN_CLASS',
            'Remark student does not belong to this class section.'
          );
        }
        if (r.classTeacherComment !== undefined && !canEditClassTeacher) {
          throw new ApiError(
            403,
            'FORBIDDEN_CLASS_TEACHER_REMARK',
            'Only the assigned class teacher or an academic admin can edit class teacher remarks.'
          );
        }
        if (r.principalComment !== undefined && !canEditPrincipal) {
          throw new ApiError(
            403,
            'FORBIDDEN_PRINCIPAL_REMARK',
            'Only the School Admin or Academic Head can edit principal remarks.'
          );
        }
      }
    }

    const now = new Date().toISOString();
    const actorName = ctx.fullName || ctx.email || 'Staff Member';
    let savedCount = 0;
    let deletedCount = 0;

    for (const entry of input.entries) {
      const stu = studentById.get(entry.studentId)!;
      if (!entry.isAbsent && entry.rawScore === null) {
        const deleted = this.repo.deleteExamMark(
          scope.schoolId,
          cycle.id,
          cls.id,
          subject.id,
          stu.id
        );
        if (deleted) deletedCount += 1;
        continue;
      }

      if (entry.isAbsent) {
        this.repo.upsertExamMark({
          id: generateUuid(),
          organizationId: scope.organizationId,
          schoolId: scope.schoolId,
          campusId: stu.campusId,
          examCycleId: cycle.id,
          academicYearId: cycle.academicYearId,
          academicTermId: cycle.academicTermId,
          classId: cls.id,
          subjectId: subject.id,
          studentId: stu.id,
          rawScore: null,
          maxScore: cycle.maxScore,
          percentage: null,
          grade: 'ABS',
          points: null,
          cbcLevel: 'Absent',
          isAbsent: true,
          teacherComment: entry.teacherComment?.trim() || null,
          enteredByUserId: scope.userId,
          enteredByName: actorName,
          enteredAt: now,
          updatedAt: now,
        });
        savedCount += 1;
        continue;
      }

      const rawScore = Math.round((entry.rawScore as number) * 100) / 100;
      const percentage = Math.round((rawScore / cycle.maxScore) * 1000) / 10;
      const band = this.repo.resolveGradeFromBands(scope.schoolId, cycle.curriculumCode, percentage);

      this.repo.upsertExamMark({
        id: generateUuid(),
        organizationId: scope.organizationId,
        schoolId: scope.schoolId,
        campusId: stu.campusId,
        examCycleId: cycle.id,
        academicYearId: cycle.academicYearId,
        academicTermId: cycle.academicTermId,
        classId: cls.id,
        subjectId: subject.id,
        studentId: stu.id,
        rawScore,
        maxScore: cycle.maxScore,
        percentage,
        grade: band.grade,
        points: band.points,
        cbcLevel: band.label,
        isAbsent: false,
        teacherComment: entry.teacherComment?.trim() || null,
        enteredByUserId: scope.userId,
        enteredByName: actorName,
        enteredAt: now,
        updatedAt: now,
      });
      savedCount += 1;
    }

    let remarksUpdatedCount = 0;
    const existingRemarks = new Map(
      this.repo.listStudentRemarksForCycle(scope.schoolId, cycle.id).map((r) => [r.studentId, r])
    );
    for (const r of input.remarks ?? []) {
      const stu = studentById.get(r.studentId)!;
      const prev = existingRemarks.get(stu.id);
      this.repo.upsertStudentRemark({
        id: prev?.id ?? generateUuid(),
        organizationId: scope.organizationId,
        schoolId: scope.schoolId,
        campusId: stu.campusId,
        examCycleId: cycle.id,
        studentId: stu.id,
        classTeacherComment:
          r.classTeacherComment !== undefined
            ? r.classTeacherComment?.trim() || null
            : prev?.classTeacherComment ?? null,
        principalComment:
          r.principalComment !== undefined
            ? r.principalComment?.trim() || null
            : prev?.principalComment ?? null,
        updatedByUserId: scope.userId,
        updatedAt: now,
      });
      remarksUpdatedCount += 1;
    }

    this.repo.persist();

    this.audit.record({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: cls.campusId,
      actorUserId: scope.userId,
      action: 'exams.marks_saved',
      entityType: 'exam_cycle',
      entityId: cycle.id,
      metadata: {
        classId: cls.id,
        subjectId: subject.id,
        subjectCode: subject.code,
        savedCount,
        deletedCount,
        remarksUpdatedCount,
      },
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    return { savedCount, deletedCount, remarksUpdatedCount };
  }

  public publishExamCycle(
    ctx: AuthzContext,
    cycleId: string,
    input: PublishExamCycleInput,
    meta: { requestId: string; ip: string | null; userAgent: string | null }
  ) {
    const scope = resolveActorScope(ctx);
    if (!scope.canManageExams) {
      throw new ApiError(
        403,
        'FORBIDDEN_EXAMS_PUBLISH',
        'Only school admins, campus admins, or academic heads can publish exam report cards.'
      );
    }

    const cycle = this.resolveExamCycleOrLegacyTerm(scope.schoolId, cycleId, true);
    if (!cycle) {
      throw new ApiError(404, 'EXAM_CYCLE_NOT_FOUND', 'Exam cycle not found.');
    }

    const db = this.repo.getDb();
    let targetClass: (typeof db.tables.classes)[number] | null = null;
    if (input.classId) {
      targetClass =
        db.tables.classes.find(
          (c) => c.id === input.classId && c.schoolId === scope.schoolId && c.deletedAt === null
        ) ?? null;
      if (!targetClass) {
        throw new ApiError(404, 'CLASS_NOT_FOUND', 'Class section not found in this school.');
      }
      assertCampusInScope(scope, targetClass.campusId);
    }

    const marks = this.repo.listMarksForCycle(scope.schoolId, cycle.id, {
      ...(targetClass ? { classId: targetClass.id } : {}),
    });

    const marksByStudent = new Map<string, ExamMarkRecord[]>();
    for (const m of marks) {
      if (scope.allowedCampusIds !== null && !scope.allowedCampusIds.includes(m.campusId)) {
        continue;
      }
      const list = marksByStudent.get(m.studentId) ?? [];
      list.push(m);
      marksByStudent.set(m.studentId, list);
    }

    if (marksByStudent.size === 0) {
      throw new ApiError(
        400,
        'NO_MARKS_TO_PUBLISH',
        'Enter at least one student exam mark before publishing report cards.'
      );
    }

    const year = db.tables.academicYears.find((y) => y.id === cycle.academicYearId);
    const term = db.tables.terms.find((t) => t.id === cycle.academicTermId);
    const termLabel = term && year ? `${term.name} (${year.name})` : cycle.name;
    const subjectById = new Map(db.tables.subjects.map((s) => [s.id, s]));
    const remarksByStudent = new Map(
      this.repo.listStudentRemarksForCycle(scope.schoolId, cycle.id).map((r) => [r.studentId, r])
    );

    const now = new Date().toISOString();
    let publishedCount = 0;
    let skippedNoMarksCount = 0;

    for (const [studentId, studentMarks] of marksByStudent.entries()) {
      const student = db.tables.students.find(
        (s) => s.id === studentId && s.schoolId === scope.schoolId && s.deletedAt === null
      );
      if (!student) {
        skippedNoMarksCount += 1;
        continue;
      }

      const subjectResults = studentMarks
        .map((m) => {
          const subj = subjectById.get(m.subjectId);
          return {
            subjectId: m.subjectId,
            subjectCode: subj?.code ?? 'SUBJ',
            subjectName: subj?.name ?? 'Subject',
            score: m.isAbsent ? null : m.percentage,
            grade: m.grade,
            cbcLevel: m.cbcLevel ?? null,
            teacherComment: m.teacherComment ?? null,
          };
        })
        .sort((a, b) => a.subjectName.localeCompare(b.subjectName));

      const numericScores = subjectResults
        .map((sr) => sr.score)
        .filter((s): s is number => s !== null);
      const overallScore =
        numericScores.length > 0
          ? Math.round((numericScores.reduce((acc, s) => acc + s, 0) / numericScores.length) * 10) / 10
          : null;
      const overallBand =
        overallScore !== null
          ? this.repo.resolveGradeFromBands(scope.schoolId, cycle.curriculumCode, overallScore)
          : { grade: 'ABS', label: 'Absent', points: null, remark: 'Learner absent across subjects.' };

      const existingCard = this.repo.findReportCardByCycleAndStudent(
        scope.schoolId,
        cycle.id,
        student.id
      );
      if (existingCard?.publishedAt && !input.republish) {
        continue;
      }

      const remark = remarksByStudent.get(student.id);
      const sectionKey = this.repo.resolveStudentClassSectionKey(student);
      const cardId = existingCard?.id ?? generateUuid();
      const verificationHash =
        existingCard?.verificationHash ??
        this.pdf.computeVerificationHash({
          schoolId: scope.schoolId,
          studentId: student.id,
          reportCardId: cardId,
          overallGrade: overallBand.grade,
        });

      db.upsertReportCard({
        id: cardId,
        organizationId: scope.organizationId,
        schoolId: scope.schoolId,
        campusId: student.campusId,
        studentId: student.id,
        academicYearId: cycle.academicYearId,
        academicTermId: cycle.academicTermId,
        termLabel,
        curriculumCode: cycle.curriculumCode,
        overallGrade: overallBand.grade,
        overallScore,
        cbcCompetencySummary: overallBand.remark ?? overallBand.label,
        classTeacherComment:
          remark?.classTeacherComment ??
          existingCard?.classTeacherComment ??
          `${overallBand.label} across assessed subjects in ${cycle.name}.`,
        principalComment:
          remark?.principalComment ??
          existingCard?.principalComment ??
          null,
        subjectResults,
        examCycleId: cycle.id,
        classSectionId: sectionKey.id,
        verificationHash,
        // Force fresh PDF render on next download with updated scores
        pdfFileKey: null,
        templateVersionRendered: null,
        pageCount: null,
        signatureId: existingCard?.signatureId ?? null,
        signatureSha256Hex: existingCard?.signatureSha256Hex ?? null,
        signedByUserId: existingCard?.signedByUserId ?? null,
        publishedAt: now,
        createdAt: existingCard?.createdAt ?? now,
        updatedAt: now,
      });

      publishedCount += 1;
    }

    const markCyclePublished = !targetClass && scope.allowedCampusIds === null;
    const nextCycleStatus = markCyclePublished
      ? 'published'
      : cycle.status === 'draft'
        ? 'open_for_marks'
        : cycle.status;
    const updatedCycle =
      this.repo.updateExamCycle(scope.schoolId, cycle.id, {
        status: nextCycleStatus,
        publishedAt: cycle.publishedAt ?? now,
      }) ?? cycle;

    this.audit.record({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: targetClass?.campusId ?? ctx.campusId ?? null,
      actorUserId: scope.userId,
      action: 'exams.report_cards_published',
      entityType: 'exam_cycle',
      entityId: cycle.id,
      metadata: {
        cycleName: cycle.name,
        classId: targetClass?.id ?? null,
        publishedCount,
        skippedNoMarksCount,
      },
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    return {
      publishedCount,
      skippedNoMarksCount,
      cycle: updatedCycle,
    };
  }

  private resolveExamCycleOrLegacyTerm(
    schoolId: string,
    cycleId: string,
    materializeIfLegacy: boolean
  ): ExamCycleRecord | null {
    const stored = this.repo.findExamCycleById(schoolId, cycleId);
    if (stored) return stored;

    const db = this.repo.getDb();
    const legacyCards = db.tables.reportCards.filter(
      (rc) =>
        rc.schoolId === schoolId &&
        !rc.examCycleId &&
        rc.academicTermId === cycleId
    );
    const term = db.tables.terms.find(
      (t) => t.id === cycleId && t.schoolId === schoolId && t.deletedAt === null
    );

    if (legacyCards.length === 0 && !term) {
      return null;
    }

    const firstCard = legacyCards[0];
    const now = new Date().toISOString();
    const record: ExamCycleRecord = {
      id: cycleId,
      organizationId: term?.organizationId ?? firstCard.organizationId,
      schoolId,
      academicYearId: term?.academicYearId ?? firstCard.academicYearId,
      academicTermId: cycleId,
      name: term?.name ? `${term.name} Final Assessment` : firstCard.termLabel,
      code: (term?.code ?? `TERM-${cycleId.slice(0, 6)}`).toUpperCase(),
      examType: 'end_term',
      curriculumCode: (firstCard?.curriculumCode ?? 'CBE').toUpperCase(),
      maxScore: 100,
      status: legacyCards.length > 0 ? 'published' : 'draft',
      startsAt: term?.startDate ?? null,
      endsAt: term?.endDate ?? null,
      publishedAt: firstCard?.publishedAt ?? null,
      createdByUserId: 'system',
      createdAt: firstCard?.createdAt ?? term?.createdAt ?? now,
      updatedAt: firstCard?.updatedAt ?? term?.updatedAt ?? now,
    };

    if (materializeIfLegacy) {
      this.repo.insertExamCycle(record);
    }

    return record;
  }
}
