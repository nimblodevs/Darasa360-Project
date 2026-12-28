import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  createStaffSchema,
  createTeacherAssignmentSchema,
  updateStaffSchema,
} from './staff.schema.ts';
import type { ConfigService } from '../../config/config.service.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import type { AuthzService } from '../authz/index.ts';
import type { MembershipService } from '../memberships/index.ts';
import type { StaffService } from './index.ts';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import { assertValidMpesaPhone } from '../../common/utils/phone.ts';
import {
  getContactVerificationPolicy,
  verifyEmailVerificationProof,
  verifyPhoneVerificationProof,
} from '../../common/utils/contact-verification.ts';
import {
  canViewArchivedRecords,
  getAuthContext,
  parseArchiveScope,
  resolveSchoolScopeAndPermission,
  type AuthFastifyRequest,
} from '../../common/utils/http.helpers.ts';
import { TOKENS } from '../../common/constants/tokens.ts';

@Controller()
@UseGuards(JwtAuthGuard)
export class StaffController {
  constructor(
    @Inject(TOKENS.DB) private readonly db: DarasaDatabase,
    @Inject(TOKENS.CONFIG) private readonly config: ConfigService,
    @Inject(TOKENS.STAFF) private readonly staff: StaffService,
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService,
    @Inject(TOKENS.MEMBERSHIPS) private readonly memberships: MembershipService
  ) {}

  @Get('schools/:schoolId/staff')
  listStaff(
    @Param('schoolId') schoolId: string,
    @Query() rawQuery: Record<string, unknown>,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.read',
      this.authz,
      this.memberships
    );
    const search = typeof rawQuery.search === 'string' ? rawQuery.search : undefined;
    const status =
      rawQuery.status === 'ACTIVE' ||
      rawQuery.status === 'ON_LEAVE' ||
      rawQuery.status === 'SUSPENDED' ||
      rawQuery.status === 'INACTIVE'
        ? rawQuery.status
        : undefined;
    const campusId =
      typeof rawQuery.campusId === 'string' && rawQuery.campusId ? rawQuery.campusId : undefined;
    const archiveScope = parseArchiveScope(rawQuery.archiveScope);
    const allowArchived = canViewArchivedRecords(ctx, organizationId, this.memberships);
    if (archiveScope !== 'active' && !allowArchived) {
      throw new ApiError(
        403,
        'FORBIDDEN_PERMISSION',
        'Only platform administrators and organization administrators can view archived staff.'
      );
    }
    const items = this.staff.listStaff({
      organizationId,
      schoolId,
      allowedCampusIds,
      search,
      status,
      campusId,
      archiveScope,
    });
    const archivedCount = allowArchived
      ? this.staff.countArchivedStaff(organizationId, schoolId, allowedCampusIds)
      : undefined;
    return { staff: items, ...(archivedCount !== undefined ? { archivedCount } : {}) };
  }

  @Post('schools/:schoolId/staff')
  @HttpCode(201)
  createStaff(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    const body = createStaffSchema.parse(rawBody);
    const secret = this.config.get().jwtAccessSecret;
    const policy = getContactVerificationPolicy(this.db);
    if (policy.requireEmail) {
      if (!verifyEmailVerificationProof(body.emailVerificationToken, ctx.userId, body.email, secret)) {
        throw new ApiError(
          400,
          'STAFF_EMAIL_NOT_VERIFIED',
          `Verify the staff email "${body.email}" with an OTP code before creating the staff record.`
        );
      }
    }
    const parsedPhone = body.phone?.trim()
      ? assertValidMpesaPhone(body.phone, 'Staff phone number')
      : null;
    if (policy.requirePhone && parsedPhone) {
      if (!verifyPhoneVerificationProof(body.phoneVerificationToken, ctx.userId, parsedPhone.e164, secret)) {
        throw new ApiError(
          400,
          'STAFF_PHONE_NOT_VERIFIED',
          `Verify the staff phone number "${parsedPhone.display}" with an OTP code before creating the staff record.`
        );
      }
    }
    const emailVerifiedAt = verifyEmailVerificationProof(
      body.emailVerificationToken,
      ctx.userId,
      body.email,
      secret
    )
      ? new Date().toISOString()
      : null;
    const phoneVerifiedAt =
      parsedPhone &&
      verifyPhoneVerificationProof(body.phoneVerificationToken, ctx.userId, parsedPhone.e164, secret)
        ? new Date().toISOString()
        : null;
    const member = this.staff.createStaff({
      organizationId,
      schoolId,
      allowedCampusIds,
      data: {
        ...body,
        emailVerifiedAt,
        phoneVerifiedAt,
      },
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { staff: member };
  }

  @Post('schools/:schoolId/staff/seed-sample')
  @HttpCode(201)
  seedSampleStaff(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    return this.staff.seedSampleStaff({
      organizationId,
      schoolId,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Patch('staff/:staffId')
  updateStaff(
    @Param('staffId') staffId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.staff.getStaffById(staffId);
    if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
    }
    const body = updateStaffSchema.parse(rawBody);
    const secret = this.config.get().jwtAccessSecret;
    const rawTargetPhone =
      body.phone !== undefined ? (body.phone ?? '').trim() : (raw.phone ?? '').trim();
    const parsedTargetPhone = rawTargetPhone
      ? assertValidMpesaPhone(rawTargetPhone, 'Staff phone number')
      : null;
    const phoneVerifiedAt =
      body.phoneVerificationToken &&
      parsedTargetPhone &&
      verifyPhoneVerificationProof(body.phoneVerificationToken, ctx.userId, parsedTargetPhone.e164, secret)
        ? new Date().toISOString()
        : undefined;
    const member = this.staff.updateStaff({
      organizationId,
      schoolId: raw.schoolId,
      staffId: raw.id,
      allowedCampusIds,
      patch: {
        ...body,
        phoneVerifiedAt,
      },
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { staff: member };
  }

  @Delete('staff/:staffId')
  archiveStaff(@Param('staffId') staffId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const raw = this.staff.getStaffById(staffId);
    if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
    }
    this.staff.archiveStaff({
      organizationId,
      schoolId: raw.schoolId,
      staffId: raw.id,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { ok: true };
  }

  @Post('staff/:staffId/restore')
  @HttpCode(200)
  restoreStaff(@Param('staffId') staffId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const raw = this.staff.getStaffById(staffId, true);
    if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'staff.read',
      this.authz,
      this.memberships
    );
    if (!canViewArchivedRecords(ctx, organizationId, this.memberships)) {
      throw new ApiError(
        403,
        'FORBIDDEN_PERMISSION',
        'Only platform administrators and organization administrators can reactivate archived staff.'
      );
    }
    const member = this.staff.restoreStaff({
      organizationId,
      schoolId: raw.schoolId,
      staffId: raw.id,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { staff: member };
  }

  @Post('staff/:staffId/assignments')
  @HttpCode(201)
  assignTeacher(
    @Param('staffId') staffId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.staff.getStaffById(staffId);
    if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
    }
    const body = createTeacherAssignmentSchema.parse(rawBody);
    const member = this.staff.assignTeacher({
      organizationId,
      schoolId: raw.schoolId,
      staffId: raw.id,
      ...body,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { staff: member };
  }

  @Delete('staff/:staffId/assignments/:assignmentId')
  removeAssignment(
    @Param('staffId') staffId: string,
    @Param('assignmentId') assignmentId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.staff.getStaffById(staffId);
    if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
    }
    const member = this.staff.removeAssignment({
      organizationId,
      schoolId: raw.schoolId,
      staffId: raw.id,
      assignmentId,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { staff: member };
  }
}
