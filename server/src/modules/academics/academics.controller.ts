import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  createAcademicYearSchema,
  createClassSchema,
  createGradeLevelSchema,
  createSubjectSchema,
  createTermSchema,
  placeStudentSchema,
  setCurriculumSchema,
  transitionEnrollmentSchema,
  updateTermStatusSchema,
} from './academics.schema.ts';
import { ApiError } from '../../core/errors.ts';
import type { AcademicsService } from './index.ts';
import type { AuthzService } from '../authz/index.ts';
import type { MembershipService } from '../memberships/index.ts';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import {
  getAuthContext,
  resolveSchoolScopeAndPermission,
  type AuthFastifyRequest,
} from '../../common/utils/http.helpers.ts';
import { TOKENS } from '../../common/constants/tokens.ts';

@Controller()
@UseGuards(JwtAuthGuard)
export class AcademicsController {
  constructor(
    @Inject(TOKENS.ACADEMICS) private readonly academics: AcademicsService,
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService,
    @Inject(TOKENS.MEMBERSHIPS) private readonly memberships: MembershipService
  ) {}

  @Get('schools/:schoolId/academics')
  getOverview(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'academic.read',
      this.authz,
      this.memberships
    );
    return this.academics.getOverview(organizationId, schoolId, allowedCampusIds);
  }

  @Post('schools/:schoolId/academics/seed-sample')
  @HttpCode(201)
  seedSample(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'academic.manage',
      this.authz,
      this.memberships
    );
    return this.academics.seedSampleAcademics({
      organizationId,
      schoolId,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Post('schools/:schoolId/curricula')
  @HttpCode(200)
  setCurriculum(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'academic.manage',
      this.authz,
      this.memberships
    );
    const body = setCurriculumSchema.parse(rawBody);
    return this.academics.setCurriculum({
      organizationId,
      schoolId,
      campusId: body.campusId,
      curriculumCode: body.curriculumCode,
      isEnabled: body.isEnabled,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Post('schools/:schoolId/academic-years')
  @HttpCode(201)
  createAcademicYear(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'academic.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide or organization admins can manage academic years.');
    }
    const body = createAcademicYearSchema.parse(rawBody);
    const academicYear = this.academics.createAcademicYear({
      organizationId,
      schoolId,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { academicYear };
  }

  @Post('academic-years/:yearId/activate')
  @HttpCode(200)
  activateAcademicYear(@Param('yearId') yearId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const raw = this.academics.getAcademicYearById(yearId);
    if (!raw) throw new ApiError(404, 'ACADEMIC_YEAR_NOT_FOUND', 'Academic year not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'academic.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide or organization admins can activate academic years.');
    }
    const academicYear = this.academics.activateAcademicYear(organizationId, raw.schoolId, raw.id, {
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { academicYear };
  }

  @Post('schools/:schoolId/terms')
  @HttpCode(201)
  createTerm(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'academic.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide or organization admins can manage terms.');
    }
    const body = createTermSchema.parse(rawBody);
    const term = this.academics.createTerm({
      organizationId,
      schoolId,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { term };
  }

  @Patch('terms/:termId/status')
  updateTermStatus(
    @Param('termId') termId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.academics.getTermById(termId);
    if (!raw) throw new ApiError(404, 'TERM_NOT_FOUND', 'Term not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'academic.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide or organization admins can update term status.');
    }
    const body = updateTermStatusSchema.parse(rawBody);
    const term = this.academics.updateTermStatus({
      organizationId,
      schoolId: raw.schoolId,
      termId: raw.id,
      status: body.status,
      setCurrent: body.setCurrent,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { term };
  }

  @Post('schools/:schoolId/grades')
  @HttpCode(201)
  createGrade(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'academic.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide or organization admins can configure grade levels.');
    }
    const body = createGradeLevelSchema.parse(rawBody);
    const gradeLevel = this.academics.createGradeLevel({
      organizationId,
      schoolId,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { gradeLevel };
  }

  @Post('schools/:schoolId/classes')
  @HttpCode(201)
  createClass(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'academic.manage',
      this.authz,
      this.memberships
    );
    const body = createClassSchema.parse(rawBody);
    const classRoom = this.academics.createClass({
      organizationId,
      schoolId,
      ...body,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { class: classRoom };
  }

  @Post('schools/:schoolId/subjects')
  @HttpCode(201)
  createSubject(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'academic.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide or organization admins can manage subjects.');
    }
    const body = createSubjectSchema.parse(rawBody);
    const subject = this.academics.createSubject({
      organizationId,
      schoolId,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { subject };
  }

  @Post('schools/:schoolId/enrollments')
  @HttpCode(201)
  placeStudent(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'academic.manage',
      this.authz,
      this.memberships
    );
    const body = placeStudentSchema.parse(rawBody);
    const enrollment = this.academics.placeStudent({
      organizationId,
      schoolId,
      ...body,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { enrollment };
  }

  @Post('enrollments/:enrollmentId/transition')
  @HttpCode(200)
  transitionEnrollment(
    @Param('enrollmentId') enrollmentId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.academics.getEnrollmentById(enrollmentId);
    if (!raw) throw new ApiError(404, 'ENROLLMENT_NOT_FOUND', 'Enrollment not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'academic.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this enrollment campus scope.');
    }
    const body = transitionEnrollmentSchema.parse(rawBody);
    return this.academics.transitionEnrollment({
      organizationId,
      schoolId: raw.schoolId,
      enrollmentId: raw.id,
      ...body,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }
}
