import type { AuthzContext } from '../../common/types/authz-context.ts';
import { generateUuid } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import type { AuditService } from '../audit/index.ts';
import type { SignaturesRepository } from './signatures.repository.ts';
import { processSignaturePng } from './signature-processor.ts';
import type {
  PreviewSignatureInput,
  RevokeSignatureInput,
  UploadSignatureInput,
} from './signatures.schema.ts';
import type { SignatureStorageService } from './signature-storage.ts';
import type { SignatureSummaryView, StaffSignatureRecord } from './signatures.types.ts';

function requireSchoolContext(ctx: AuthzContext): {
  organizationId: string;
  schoolId: string;
  campusId: string | null;
} {
  if (!ctx.organizationId || !ctx.schoolId) {
    throw new ApiError(
      400,
      'SCHOOL_CONTEXT_REQUIRED',
      'Select an active school context before managing signatures.'
    );
  }
  return {
    organizationId: ctx.organizationId,
    schoolId: ctx.schoolId,
    campusId: ctx.campusId ?? null,
  };
}

const STAFF_SIGNATURE_ROLES = new Set([
  'platform_admin',
  'organization_admin',
  'school_admin',
  'campus_admin',
  'academic_head',
  'bursar',
  'teacher',
  'admissions_officer',
  'hr_officer',
  'nurse',
]);

function isSchoolAdmin(ctx: AuthzContext): boolean {
  const roles = new Set((ctx.roleKeys ?? []).map((r) => r.toLowerCase()));
  const perms = new Set(ctx.permissions ?? []);
  return (
    Boolean(ctx.isPlatformAdmin) ||
    roles.has('school_admin') ||
    roles.has('organization_admin') ||
    (perms.has('signature.manage') && ctx.scope !== 'CAMPUS')
  );
}

function isCampusAdmin(ctx: AuthzContext): boolean {
  const roles = new Set((ctx.roleKeys ?? []).map((r) => r.toLowerCase()));
  const perms = new Set(ctx.permissions ?? []);
  return roles.has('campus_admin') || (perms.has('signature.manage') && ctx.scope === 'CAMPUS');
}

function assertCanManageOwnSignature(ctx: AuthzContext): void {
  if (isSchoolAdmin(ctx) || isCampusAdmin(ctx)) return;
  const perms = new Set(ctx.permissions ?? []);
  if (perms.has('signature.self.manage') || perms.has('signature.manage')) return;
  const roles = (ctx.roleKeys ?? []).map((r) => r.toLowerCase());
  if (roles.some((r) => STAFF_SIGNATURE_ROLES.has(r))) return;
  throw new ApiError(
    403,
    'FORBIDDEN_SIGNATURE_ROLE',
    'Digital signatures are restricted to authorized school staff accounts.'
  );
}

function toSummaryView(record: StaffSignatureRecord): SignatureSummaryView {
  return {
    id: record.id,
    schoolId: record.schoolId,
    campusId: record.campusId,
    userId: record.userId,
    sha256Hex: record.sha256Hex,
    width: record.width,
    height: record.height,
    sizeBytes: record.sizeBytes,
    threshold: record.threshold,
    source: record.source,
    status: record.status,
    previewEndpoint: `/api/v1/signatures/${encodeURIComponent(record.id)}/image`,
    createdAt: record.createdAt,
    supersededAt: record.supersededAt,
    revokedAt: record.revokedAt,
    revokeReason: record.revokeReason,
  };
}

export class SignaturesService {
  constructor(
    private readonly repo: SignaturesRepository,
    private readonly storage: SignatureStorageService,
    private readonly audit: AuditService
  ) {}

  public preview(ctx: AuthzContext, input: PreviewSignatureInput) {
    requireSchoolContext(ctx);
    assertCanManageOwnSignature(ctx);
    const processed = processSignaturePng(input.imageBase64, input.threshold);
    return {
      buffer: processed.buffer,
      width: processed.width,
      height: processed.height,
      sha256Hex: processed.sha256Hex,
      threshold: input.threshold,
      inkCoverageRatio: processed.inkCoverageRatio,
    };
  }

  public upload(
    ctx: AuthzContext,
    input: UploadSignatureInput,
    meta: { requestId: string; ip: string | null; userAgent: string | null }
  ): { signature: SignatureSummaryView; rotatedSignatureId: string | null } {
    const scope = requireSchoolContext(ctx);
    assertCanManageOwnSignature(ctx);
    const targetUserId = input.targetUserId ?? ctx.userId;

    if (targetUserId !== ctx.userId && !isSchoolAdmin(ctx)) {
      throw new ApiError(
        403,
        'FORBIDDEN_SIGNATURE_OWNER',
        'Only school admins can upload signatures for other staff members.'
      );
    }

    const db = this.repo.getDb();
    const targetUser = db.tables.users.find((u) => u.id === targetUserId && u.deletedAt === null);
    if (!targetUser) {
      throw new ApiError(404, 'USER_NOT_FOUND', 'Target staff account not found.');
    }

    // Never store public URLs — process & store privately in confined storage
    const processed = processSignaturePng(input.imageBase64, input.threshold);
    const signatureId = generateUuid();
    const storageKey = this.storage.buildPrivateKey(scope.schoolId, signatureId);
    this.storage.writePng(storageKey, processed.buffer);

    // Rotate previous active signature without deleting it so past receipts/report cards remain immutable
    const existingActive = this.repo.findActiveForUser(scope.schoolId, targetUserId);
    let rotatedSignatureId: string | null = null;
    if (existingActive) {
      this.repo.markRotated(scope.schoolId, existingActive.id, signatureId);
      rotatedSignatureId = existingActive.id;
    }

    const record: StaffSignatureRecord = {
      id: signatureId,
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: scope.campusId,
      userId: targetUserId,
      storageKey,
      sha256Hex: processed.sha256Hex,
      mimeType: 'image/png',
      width: processed.width,
      height: processed.height,
      sizeBytes: processed.buffer.length,
      threshold: input.threshold,
      source: input.source,
      status: 'active',
      createdByUserId: ctx.userId,
      createdAt: new Date().toISOString(),
      supersededAt: null,
      supersededBySignatureId: null,
      revokedAt: null,
      revokedByUserId: null,
      revokeReason: null,
    };

    this.repo.insertSignature(record);

    this.audit.record({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: scope.campusId,
      actorUserId: ctx.userId,
      action: 'SIGNATURE_UPLOADED',
      entityType: 'staff_signature',
      entityId: record.id,
      metadata: {
        userId: targetUserId,
        tenantId: scope.schoolId,
        campusId: scope.campusId,
        ipAddress: meta.ip,
        sha256Hex: record.sha256Hex,
        source: record.source,
        threshold: record.threshold,
        width: record.width,
        height: record.height,
        rotatedSignatureId,
      },
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return {
      signature: toSummaryView(record),
      rotatedSignatureId,
    };
  }

  public revoke(
    ctx: AuthzContext,
    signatureId: string,
    input: RevokeSignatureInput,
    meta: { requestId: string; ip: string | null; userAgent: string | null }
  ): { signature: SignatureSummaryView } {
    const scope = requireSchoolContext(ctx);
    const existing = this.repo.findById(scope.schoolId, signatureId);
    if (!existing) {
      throw new ApiError(404, 'SIGNATURE_NOT_FOUND', 'Signature not found in this school.');
    }
    if (existing.userId !== ctx.userId && !isSchoolAdmin(ctx)) {
      throw new ApiError(
        403,
        'FORBIDDEN_SIGNATURE_REVOKE',
        'You can only revoke your own signature unless you are a school admin.'
      );
    }

    const reason = input.reason?.trim() || null;
    const revoked = this.repo.revoke(scope.schoolId, signatureId, ctx.userId, reason);
    if (!revoked) {
      throw new ApiError(404, 'SIGNATURE_NOT_FOUND', 'Signature not found.');
    }

    this.audit.record({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: revoked.campusId,
      actorUserId: ctx.userId,
      action: 'SIGNATURE_REVOKED',
      entityType: 'staff_signature',
      entityId: revoked.id,
      metadata: {
        userId: revoked.userId,
        tenantId: scope.schoolId,
        campusId: revoked.campusId,
        ipAddress: meta.ip,
        sha256Hex: revoked.sha256Hex,
        reason,
      },
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return { signature: toSummaryView(revoked) };
  }

  public listMine(ctx: AuthzContext): {
    active: SignatureSummaryView | null;
    history: SignatureSummaryView[];
  } {
    const scope = requireSchoolContext(ctx);
    assertCanManageOwnSignature(ctx);
    const records = this.repo.listForUser(scope.schoolId, ctx.userId).map(toSummaryView);
    return {
      active: records.find((r) => r.status === 'active') ?? null,
      history: records,
    };
  }

  public listForSchool(ctx: AuthzContext): { signatures: SignatureSummaryView[] } {
    const scope = requireSchoolContext(ctx);
    if (!isSchoolAdmin(ctx) && !isCampusAdmin(ctx)) {
      throw new ApiError(
        403,
        'FORBIDDEN_ADMIN_ONLY',
        'Only school or campus admins can list staff signatures.'
      );
    }
    const allowedCampusIds = isSchoolAdmin(ctx)
      ? null
      : ctx.authorizedCampusIds && ctx.authorizedCampusIds.length > 0
        ? ctx.authorizedCampusIds.slice()
        : ctx.campusId
          ? [ctx.campusId]
          : [];
    return {
      signatures: this.repo
        .listForSchool(scope.schoolId, allowedCampusIds)
        .map(toSummaryView),
    };
  }

  public getSignatureImageForStreaming(
    ctx: AuthzContext,
    signatureId: string
  ): { buffer: Buffer; record: StaffSignatureRecord } {
    const scope = requireSchoolContext(ctx);
    const record = this.repo.findById(scope.schoolId, signatureId);
    if (!record) {
      throw new ApiError(404, 'SIGNATURE_NOT_FOUND', 'Signature not found in this school.');
    }

    const canAccess =
      record.userId === ctx.userId ||
      isSchoolAdmin(ctx) ||
      (isCampusAdmin(ctx) &&
        (!record.campusId ||
          (ctx.authorizedCampusIds ?? []).includes(record.campusId) ||
          ctx.campusId === record.campusId));
    if (!canAccess) {
      throw new ApiError(
        403,
        'FORBIDDEN_SIGNATURE_ACCESS',
        'You do not have permission to view this private signature.'
      );
    }

    const buffer = this.storage.readPng(record.storageKey);
    if (!buffer) {
      throw new ApiError(404, 'SIGNATURE_FILE_MISSING', 'Signature image was not found in private storage.');
    }
    return { buffer, record };
  }

  /**
   * Internal lookup used by Finance receipts & Exams report cards to pin signatureId at issue/publish time.
   */
  public findActiveSignatureForUser(
    schoolId: string,
    userId: string
  ): { id: string; sha256Hex: string } | null {
    const active = this.repo.findActiveForUser(schoolId, userId);
    return active ? { id: active.id, sha256Hex: active.sha256Hex } : null;
  }

  /**
   * Internal immutable resolver used when rendering historical receipts/report cards by pinned signatureId.
   * Works even if that signature was later rotated or revoked so past records remain unaltered.
   */
  public resolveImmutableSignaturePng(
    schoolId: string,
    signatureId: string
  ): { buffer: Buffer; sha256Hex: string; status: StaffSignatureRecord['status'] } | null {
    const record = this.repo.findById(schoolId, signatureId);
    if (!record) return null;
    const buffer = this.storage.readPng(record.storageKey);
    if (!buffer) return null;
    return {
      buffer,
      sha256Hex: record.sha256Hex,
      status: record.status,
    };
  }

  public findSignatureMetadata(
    schoolId: string,
    signatureId: string
  ): { id: string; sha256Hex: string; status: StaffSignatureRecord['status']; createdAt: string } | null {
    const record = this.repo.findById(schoolId, signatureId);
    if (!record) return null;
    return {
      id: record.id,
      sha256Hex: record.sha256Hex,
      status: record.status,
      createdAt: record.createdAt,
    };
  }
}
