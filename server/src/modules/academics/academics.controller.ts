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
  bulkCreateClassesSchema,
  bulkCreateGradeLevelsSchema,
  bulkCreateSubjectsSchema,
  bulkRecordSubmissionsSchema,
  cancelPlacementSchema,
  confirmPlacementSchema,
  createAcademicYearSchema,
  createClassSchema,
  createGradeLevelSchema,
  createGradingScaleBandSchema,
  createPlacementSchema,
  createStudentAssignmentSchema,
  createSubjectSchema,
  createTermEnrollmentSchema,
  createTermSchema,
  placeStudentSchema,
  placementQuerySchema,
  reassignPlacementSchema,
  resetGradingScaleSchema,
  rolloverAcademicYearSchema,
  setCurriculumSchema,
  studentAssignmentQuerySchema,
  syncCourseEnrollmentsSchema,
  termEnrollmentQuerySchema,
  transitionEnrollmentSchema,
  transitionTermEnrollmentSchema,
  updateAcademicYearSchema,
  updateClassSchema,
  updateCourseEnrollmentSchema,
  updateCurriculumSchema,
  updateEnrollmentSchema,
  updateGradeLevelSchema,
  updateGradingScaleBandSchema,
  updateStudentAssignmentSchema,
  updateSubjectSchema,
  updateTermSchema,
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
      name: body.name,
      description: body.description,
      isEnabled: body.isEnabled,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Patch('schools/:schoolId/curricula/:curriculumCode')
  updateCurriculum(
    @Param('schoolId') schoolId: string,
    @Param('curriculumCode') curriculumCode: string,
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
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide or organization admins can edit curricula.');
    }
    const body = updateCurriculumSchema.parse(rawBody);
    const schoolCurriculum = this.academics.updateCurriculum({
      organizationId,
      schoolId,
      curriculumCode,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { schoolCurriculum };
  }

  @Post('schools/:schoolId/grading-scales')
  @HttpCode(201)
  createGradingScaleBand(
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
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide or organization admins can manage grading scales.');
    }
    const body = createGradingScaleBandSchema.parse(rawBody);
    const gradingScaleBand = this.academics.createGradingScaleBand({
      organizationId,
      schoolId,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { gradingScaleBand };
  }

  @Post('schools/:schoolId/grading-scales/reset')
  @HttpCode(200)
  resetGradingScaleDefaults(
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
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide or organization admins can reset grading scales.');
    }
    const body = resetGradingScaleSchema.parse(rawBody ?? {});
    const gradingScaleBands = this.academics.resetGradingScaleDefaults({
      organizationId,
      schoolId,
      curriculumCode: body.curriculumCode,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { gradingScaleBands };
  }

  @Patch('grading-scales/:bandId')
  updateGradingScaleBand(
    @Param('bandId') bandId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.academics.getGradingScaleBandById(bandId);
    if (!raw) throw new ApiError(404, 'GRADING_BAND_NOT_FOUND', 'Grading scale band not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'academic.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide or organization admins can edit grading scales.');
    }
    const body = updateGradingScaleBandSchema.parse(rawBody);
    const gradingScaleBand = this.academics.updateGradingScaleBand({
      organizationId,
      schoolId: raw.schoolId,
      bandId,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { gradingScaleBand };
  }

  @Delete('grading-scales/:bandId')
  deleteGradingScaleBand(@Param('bandId') bandId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const raw = this.academics.getGradingScaleBandById(bandId);
    if (!raw) throw new ApiError(404, 'GRADING_BAND_NOT_FOUND', 'Grading scale band not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'academic.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide or organization admins can delete grading scales.');
    }
    const gradingScaleBand = this.academics.deleteGradingScaleBand({
      organizationId,
      schoolId: raw.schoolId,
      bandId,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { gradingScaleBand };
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

  @Patch('academic-years/:yearId')
  updateAcademicYear(
    @Param('yearId') yearId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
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
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide or organization admins can edit academic years.');
    }
    const body = updateAcademicYearSchema.parse(rawBody);
    const academicYear = this.academics.updateAcademicYear({
      organizationId,
      schoolId: raw.schoolId,
      yearId: raw.id,
      ...body,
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

  @Patch('terms/:termId')
  updateTerm(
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
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide or organization admins can edit terms.');
    }
    const body = updateTermSchema.parse(rawBody);
    const term = this.academics.updateTermDetails({
      organizationId,
      schoolId: raw.schoolId,
      termId: raw.id,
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

  @Post('schools/:schoolId/grades/bulk')
  @HttpCode(200)
  bulkCreateGrades(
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
    const body = bulkCreateGradeLevelsSchema.parse(rawBody);
    return this.academics.bulkCreateGradeLevels({
      organizationId,
      schoolId,
      items: body.items,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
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

  @Post('schools/:schoolId/classes/bulk')
  @HttpCode(200)
  bulkCreateClasses(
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
    const body = bulkCreateClassesSchema.parse(rawBody);
    return this.academics.bulkCreateClasses({
      organizationId,
      schoolId,
      allowedCampusIds,
      items: body.items,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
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

  @Post('schools/:schoolId/subjects/bulk')
  @HttpCode(200)
  bulkCreateSubjects(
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
    const body = bulkCreateSubjectsSchema.parse(rawBody);
    return this.academics.bulkCreateSubjects({
      organizationId,
      schoolId,
      items: body.items,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Patch('grades/:gradeId')
  updateGrade(
    @Param('gradeId') gradeId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.academics.getGradeLevelById(gradeId);
    if (!raw) throw new ApiError(404, 'GRADE_NOT_FOUND', 'Grade level not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'academic.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide or organization admins can edit grade levels.');
    }
    const body = updateGradeLevelSchema.parse(rawBody);
    const gradeLevel = this.academics.updateGradeLevel({
      organizationId,
      schoolId: raw.schoolId,
      gradeId: raw.id,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { gradeLevel };
  }

  @Patch('classes/:classId')
  updateClass(
    @Param('classId') classId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.academics.getClassById(classId);
    if (!raw) throw new ApiError(404, 'CLASS_NOT_FOUND', 'Class not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'academic.manage',
      this.authz,
      this.memberships
    );
    const body = updateClassSchema.parse(rawBody);
    const classRoom = this.academics.updateClass({
      organizationId,
      schoolId: raw.schoolId,
      classId: raw.id,
      allowedCampusIds,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { class: classRoom };
  }

  @Patch('subjects/:subjectId')
  updateSubject(
    @Param('subjectId') subjectId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.academics.getSubjectById(subjectId);
    if (!raw) throw new ApiError(404, 'SUBJECT_NOT_FOUND', 'Subject not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'academic.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide or organization admins can edit subjects.');
    }
    const body = updateSubjectSchema.parse(rawBody);
    const subject = this.academics.updateSubject({
      organizationId,
      schoolId: raw.schoolId,
      subjectId: raw.id,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { subject };
  }

  @Patch('enrollments/:enrollmentId')
  updateEnrollment(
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
    const body = updateEnrollmentSchema.parse(rawBody);
    const enrollment = this.academics.updateEnrollmentNotes({
      organizationId,
      schoolId: raw.schoolId,
      enrollmentId: raw.id,
      allowedCampusIds,
      notes: body.notes,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { enrollment };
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

  private resolveCourseworkManageScope(ctx: ReturnType<typeof getAuthContext>, schoolId: string) {
    return resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      ['academic.coursework.manage', 'academic.manage'],
      this.authz,
      this.memberships
    );
  }

  @Get('schools/:schoolId/student-assignments')
  listStudentAssignments(
    @Param('schoolId') schoolId: string,
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'academic.read',
      this.authz,
      this.memberships
    );
    const query = studentAssignmentQuerySchema.parse(rawQuery);
    return this.academics.listStudentAssignments({
      organizationId,
      schoolId,
      allowedCampusIds,
      ...query,
    });
  }

  @Post('schools/:schoolId/student-assignments')
  @HttpCode(201)
  createStudentAssignment(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = this.resolveCourseworkManageScope(ctx, schoolId);
    const body = createStudentAssignmentSchema.parse(rawBody);
    const assignment = this.academics.createStudentAssignment({
      organizationId,
      schoolId,
      allowedCampusIds,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { assignment };
  }

  @Get('student-assignments/:assignmentId')
  getStudentAssignment(
    @Param('assignmentId') assignmentId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.academics.getStudentAssignmentById(assignmentId);
    if (!raw) throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'academic.read',
      this.authz,
      this.memberships
    );
    return this.academics.getStudentAssignmentDetail(
      organizationId,
      raw.schoolId,
      allowedCampusIds,
      raw.id
    );
  }

  @Patch('student-assignments/:assignmentId')
  updateStudentAssignment(
    @Param('assignmentId') assignmentId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.academics.getStudentAssignmentById(assignmentId);
    if (!raw) throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
    const { organizationId, allowedCampusIds } = this.resolveCourseworkManageScope(ctx, raw.schoolId);
    const patch = updateStudentAssignmentSchema.parse(rawBody);
    const assignment = this.academics.updateStudentAssignment({
      organizationId,
      schoolId: raw.schoolId,
      allowedCampusIds,
      assignmentId: raw.id,
      patch,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { assignment };
  }

  @Delete('student-assignments/:assignmentId')
  deleteStudentAssignment(
    @Param('assignmentId') assignmentId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.academics.getStudentAssignmentById(assignmentId);
    if (!raw) throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
    const { organizationId, allowedCampusIds } = this.resolveCourseworkManageScope(ctx, raw.schoolId);
    return this.academics.deleteStudentAssignment({
      organizationId,
      schoolId: raw.schoolId,
      allowedCampusIds,
      assignmentId: raw.id,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Post('student-assignments/:assignmentId/submissions/bulk-record')
  @HttpCode(200)
  bulkRecordSubmissions(
    @Param('assignmentId') assignmentId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.academics.getStudentAssignmentById(assignmentId);
    if (!raw) throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
    const { organizationId, allowedCampusIds } = this.resolveCourseworkManageScope(ctx, raw.schoolId);
    const body = bulkRecordSubmissionsSchema.parse(rawBody);
    return this.academics.bulkRecordSubmissions({
      organizationId,
      schoolId: raw.schoolId,
      allowedCampusIds,
      assignmentId: raw.id,
      entries: body.entries,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Get('schools/:schoolId/placements')
  listPlacements(
    @Param('schoolId') schoolId: string,
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      ['academic.read', 'placement.manage'],
      this.authz,
      this.memberships
    );
    const query = placementQuerySchema.parse(rawQuery);
    return {
      placements: this.academics.listPlacements({
        organizationId,
        schoolId,
        allowedCampusIds,
        ...query,
      }),
    };
  }

  @Post('schools/:schoolId/placements')
  @HttpCode(201)
  createPlacement(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      ['academic.manage', 'placement.manage'],
      this.authz,
      this.memberships
    );
    const body = createPlacementSchema.parse(rawBody);
    const placement = this.academics.createPlacement({
      organizationId,
      schoolId,
      allowedCampusIds,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { placement };
  }

  @Post('placements/:placementId/confirm')
  @HttpCode(200)
  confirmPlacement(
    @Param('placementId') placementId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.academics.getPlacementById(placementId);
    if (!raw) throw new ApiError(404, 'PLACEMENT_NOT_FOUND', 'Placement not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      ['academic.manage', 'placement.manage'],
      this.authz,
      this.memberships
    );
    const body = confirmPlacementSchema.parse(rawBody ?? {});
    const placement = this.academics.confirmPlacement({
      organizationId,
      schoolId: raw.schoolId,
      allowedCampusIds,
      placementId: raw.id,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { placement };
  }

  @Post('placements/:placementId/reassign')
  @HttpCode(200)
  reassignPlacement(
    @Param('placementId') placementId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.academics.getPlacementById(placementId);
    if (!raw) throw new ApiError(404, 'PLACEMENT_NOT_FOUND', 'Placement not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      ['academic.manage', 'placement.manage'],
      this.authz,
      this.memberships
    );
    const body = reassignPlacementSchema.parse(rawBody);
    return this.academics.reassignStudentPlacement({
      organizationId,
      schoolId: raw.schoolId,
      allowedCampusIds,
      placementId: raw.id,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Post('placements/:placementId/cancel')
  @HttpCode(200)
  cancelPlacement(
    @Param('placementId') placementId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.academics.getPlacementById(placementId);
    if (!raw) throw new ApiError(404, 'PLACEMENT_NOT_FOUND', 'Placement not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      ['academic.manage', 'placement.manage'],
      this.authz,
      this.memberships
    );
    const body = cancelPlacementSchema.parse(rawBody ?? {});
    const placement = this.academics.cancelPlacement({
      organizationId,
      schoolId: raw.schoolId,
      allowedCampusIds,
      placementId: raw.id,
      reason: body.reason,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { placement };
  }

  @Get('schools/:schoolId/term-enrollments')
  listTermEnrollments(
    @Param('schoolId') schoolId: string,
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      ['academic.read', 'enrollment.manage'],
      this.authz,
      this.memberships
    );
    const query = termEnrollmentQuerySchema.parse(rawQuery);
    return {
      termEnrollments: this.academics.listTermEnrollments({
        organizationId,
        schoolId,
        allowedCampusIds,
        ...query,
      }),
    };
  }

  @Post('schools/:schoolId/term-enrollments')
  @HttpCode(201)
  createTermEnrollment(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      ['academic.manage', 'enrollment.manage'],
      this.authz,
      this.memberships
    );
    const body = createTermEnrollmentSchema.parse(rawBody);
    const termEnrollment = this.academics.createTermEnrollment({
      organizationId,
      schoolId,
      allowedCampusIds,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { termEnrollment };
  }

  @Patch('term-enrollments/:termEnrollmentId/status')
  transitionTermEnrollmentStatus(
    @Param('termEnrollmentId') termEnrollmentId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.academics.getTermEnrollmentById(termEnrollmentId);
    if (!raw) throw new ApiError(404, 'TERM_ENROLLMENT_NOT_FOUND', 'Term enrollment not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      ['academic.manage', 'enrollment.manage'],
      this.authz,
      this.memberships
    );
    const body = transitionTermEnrollmentSchema.parse(rawBody);
    const termEnrollment = this.academics.transitionTermEnrollmentStatus({
      organizationId,
      schoolId: raw.schoolId,
      allowedCampusIds,
      termEnrollmentId: raw.id,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { termEnrollment };
  }

  @Get('term-enrollments/:termEnrollmentId/courses')
  listCourseEnrollments(
    @Param('termEnrollmentId') termEnrollmentId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.academics.getTermEnrollmentById(termEnrollmentId);
    if (!raw) throw new ApiError(404, 'TERM_ENROLLMENT_NOT_FOUND', 'Term enrollment not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      ['academic.read', 'enrollment.manage'],
      this.authz,
      this.memberships
    );
    return {
      courseEnrollments: this.academics.listCourseEnrollments({
        organizationId,
        schoolId: raw.schoolId,
        allowedCampusIds,
        termEnrollmentId: raw.id,
      }),
    };
  }

  @Post('term-enrollments/:termEnrollmentId/courses/sync')
  @HttpCode(200)
  syncCourseEnrollments(
    @Param('termEnrollmentId') termEnrollmentId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.academics.getTermEnrollmentById(termEnrollmentId);
    if (!raw) throw new ApiError(404, 'TERM_ENROLLMENT_NOT_FOUND', 'Term enrollment not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      ['academic.manage', 'enrollment.manage'],
      this.authz,
      this.memberships
    );
    const body = syncCourseEnrollmentsSchema.parse(rawBody);
    return {
      courseEnrollments: this.academics.syncCourseEnrollments({
        organizationId,
        schoolId: raw.schoolId,
        allowedCampusIds,
        termEnrollmentId: raw.id,
        ...body,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      }),
    };
  }

  @Patch('course-enrollments/:courseEnrollmentId')
  updateCourseEnrollment(
    @Param('courseEnrollmentId') courseEnrollmentId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.academics.getCourseEnrollmentById(courseEnrollmentId);
    if (!raw) throw new ApiError(404, 'COURSE_ENROLLMENT_NOT_FOUND', 'Course enrollment not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      ['academic.manage', 'enrollment.manage'],
      this.authz,
      this.memberships
    );
    const body = updateCourseEnrollmentSchema.parse(rawBody);
    const courseEnrollment = this.academics.updateCourseEnrollmentStatus({
      organizationId,
      schoolId: raw.schoolId,
      allowedCampusIds,
      courseEnrollmentId: raw.id,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { courseEnrollment };
  }

  @Post('schools/:schoolId/academic-years/rollover')
  @HttpCode(200)
  rolloverAcademicYear(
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
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide or organization admins can roll over academic years.');
    }
    const body = rolloverAcademicYearSchema.parse(rawBody);
    return this.academics.rolloverAcademicYear({
      organizationId,
      schoolId,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }
}
