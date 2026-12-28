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
  createStudentSchema,
  linkGuardianSchema,
  studentQuerySchema,
  updateStudentSchema,
} from './students.schema.ts';
import type { ConfigService } from '../../config/config.service.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import { assertValidMpesaPhone } from '../../common/utils/phone.ts';
import type { AuthzService } from '../authz/index.ts';
import type { MembershipService } from '../memberships/index.ts';
import type { StudentsService } from './index.ts';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import {
  getContactVerificationPolicy,
  verifyEmailVerificationProof,
  verifyPhoneVerificationProof,
} from '../../common/utils/contact-verification.ts';
import {
  canViewArchivedRecords,
  getAuthContext,
  resolveSchoolScopeAndPermission,
  type AuthFastifyRequest,
} from '../../common/utils/http.helpers.ts';
import { TOKENS } from '../../common/constants/tokens.ts';

@Controller()
@UseGuards(JwtAuthGuard)
export class StudentsController {
  constructor(
    @Inject(TOKENS.DB) private readonly db: DarasaDatabase,
    @Inject(TOKENS.CONFIG) private readonly config: ConfigService,
    @Inject(TOKENS.STUDENTS) private readonly students: StudentsService,
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService,
    @Inject(TOKENS.MEMBERSHIPS) private readonly memberships: MembershipService
  ) {}

  @Get('schools/:schoolId/students')
  listStudents(
    @Param('schoolId') schoolId: string,
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'student.read',
      this.authz,
      this.memberships
    );
    const query = studentQuerySchema.parse(rawQuery);
    const allowArchived = canViewArchivedRecords(ctx, organizationId, this.memberships);
    if (query.archiveScope !== 'active' && !allowArchived) {
      throw new ApiError(
        403,
        'FORBIDDEN_PERMISSION',
        'Only platform administrators and organization administrators can view archived students.'
      );
    }
    return this.students.listStudents({
      organizationId,
      schoolId,
      allowedCampusIds,
      search: query.search,
      status: query.status,
      campusId: query.campusId,
      archiveScope: query.archiveScope,
      includeArchivedCount: allowArchived,
      limit: query.limit,
      offset: query.offset,
    });
  }

  @Post('schools/:schoolId/students')
  @HttpCode(201)
  enrollStudent(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'student.create',
      this.authz,
      this.memberships
    );
    const body = createStudentSchema.parse(rawBody);
    const student = this.students.enrollStudent({
      organizationId,
      schoolId,
      allowedCampusIds,
      data: body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { student };
  }

  @Post('schools/:schoolId/students/seed-sample')
  @HttpCode(201)
  seedSampleStudents(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'student.create',
      this.authz,
      this.memberships
    );
    return this.students.seedSampleStudents({
      organizationId,
      schoolId,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Get('students/:studentId')
  getStudent(@Param('studentId') studentId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const raw = this.students.getStudentById(studentId, true);
    if (!raw) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'student.read',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this student campus scope.');
    }
    const allowArchived = canViewArchivedRecords(ctx, organizationId, this.memberships);
    if (raw.deletedAt !== null && !allowArchived) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    }
    const student = this.students.getStudentScoped(
      organizationId,
      raw.schoolId,
      allowedCampusIds,
      raw.id,
      allowArchived
    );
    if (!student) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    return { student };
  }

  @Patch('students/:studentId')
  updateStudent(
    @Param('studentId') studentId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.students.getStudentById(studentId);
    if (!raw) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'student.update',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this student campus scope.');
    }
    const body = updateStudentSchema.parse(rawBody);
    const student = this.students.updateStudent({
      organizationId,
      schoolId: raw.schoolId,
      studentId: raw.id,
      allowedCampusIds,
      patch: body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { student };
  }

  @Delete('students/:studentId')
  archiveStudent(@Param('studentId') studentId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const raw = this.students.getStudentById(studentId);
    if (!raw) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'student.delete',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this student campus scope.');
    }
    this.students.archiveStudent({
      organizationId,
      schoolId: raw.schoolId,
      studentId: raw.id,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { ok: true };
  }

  @Post('students/:studentId/restore')
  @HttpCode(200)
  restoreStudent(@Param('studentId') studentId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const raw = this.students.getStudentById(studentId, true);
    if (!raw) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'student.read',
      this.authz,
      this.memberships
    );
    if (!canViewArchivedRecords(ctx, organizationId, this.memberships)) {
      throw new ApiError(
        403,
        'FORBIDDEN_PERMISSION',
        'Only platform administrators and organization administrators can reactivate archived students.'
      );
    }
    const student = this.students.restoreStudent({
      organizationId,
      schoolId: raw.schoolId,
      studentId: raw.id,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { student };
  }

  @Post('students/:studentId/guardians')
  @HttpCode(201)
  linkGuardian(
    @Param('studentId') studentId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.students.getStudentById(studentId);
    if (!raw) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'student.update',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this student campus scope.');
    }
    const body = linkGuardianSchema.parse(rawBody);
    const parsedGuardianPhone = assertValidMpesaPhone(body.phone, 'Guardian phone number');
    const guardianEmail = (body.email ?? '').trim().toLowerCase();
    const secret = this.config.get().jwtAccessSecret;
    const policy = getContactVerificationPolicy(this.db);
    if (policy.requirePhone) {
      if (!verifyPhoneVerificationProof(body.phoneVerificationToken, ctx.userId, parsedGuardianPhone.e164, secret)) {
        throw new ApiError(
          400,
          'GUARDIAN_PHONE_NOT_VERIFIED',
          `Verify the guardian phone number "${parsedGuardianPhone.display}" with an OTP code before saving.`
        );
      }
    }
    if (policy.requireEmail && guardianEmail) {
      if (!verifyEmailVerificationProof(body.emailVerificationToken, ctx.userId, guardianEmail, secret)) {
        throw new ApiError(
          400,
          'GUARDIAN_EMAIL_NOT_VERIFIED',
          `Verify the guardian email "${guardianEmail}" with an OTP code before saving.`
        );
      }
    }
    const phoneVerifiedAt = verifyPhoneVerificationProof(
      body.phoneVerificationToken,
      ctx.userId,
      parsedGuardianPhone.e164,
      secret
    )
      ? new Date().toISOString()
      : null;
    const emailVerifiedAt =
      guardianEmail &&
      verifyEmailVerificationProof(body.emailVerificationToken, ctx.userId, guardianEmail, secret)
        ? new Date().toISOString()
        : null;
    const student = this.students.linkGuardian({
      organizationId,
      schoolId: raw.schoolId,
      studentId: raw.id,
      allowedCampusIds,
      data: {
        ...body,
        phoneVerifiedAt,
        emailVerifiedAt,
      },
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { student };
  }

  @Delete('students/:studentId/guardians/:guardianId')
  unlinkGuardian(
    @Param('studentId') studentId: string,
    @Param('guardianId') guardianId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.students.getStudentById(studentId);
    if (!raw) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'student.update',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this student campus scope.');
    }
    const student = this.students.unlinkGuardian({
      organizationId,
      schoolId: raw.schoolId,
      studentId: raw.id,
      guardianId,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { student };
  }
}
