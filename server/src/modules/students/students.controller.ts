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
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import {
  archiveStudentSchema,
  createGuardianSchema,
  createStudentSchema,
  guardianPersonLookupQuerySchema,
  guardianQuerySchema,
  linkGuardianSchema,
  linkStudentSearchQuerySchema,
  linkStudentToGuardianSchema,
  studentDocumentSchema,
  studentQuerySchema,
  transitionStudentStatusSchema,
  updateGuardianSchema,
  updateStudentSchema,
} from './students.schema.ts';
import type { ConfigService } from '../../config/config.service.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import { assertValidMpesaPhone } from '../../common/utils/phone.ts';
import {
  createMedicalHistorySchema,
  createMedicalLeaveSchema,
  medicalNotesSchema,
  updateMedicalHistorySchema,
  updateMedicalLeaveSchema,
} from '../../common/utils/medical.ts';
import type { AuthzService } from '../authz/index.ts';
import type { MembershipService } from '../memberships/index.ts';
import {
  buildStudentExportColumns,
  formatStudentStatusLabel,
  type StudentsService,
} from './index.ts';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import {
  buildCsvBuffer,
  buildXlsxBuffer,
  formatExportDate,
  sanitizeExportFilename,
} from '../../common/utils/export.helpers.ts';
import {
  getContactVerificationPolicy,
  verifyEmailVerificationProof,
  verifyPhoneVerificationProof,
} from '../../common/utils/contact-verification.ts';
import {
  canRestoreArchivedRecords,
  canViewArchivedRecords,
  getAuthContext,
  parseArchiveScope,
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

  private getAuthorizedSchoolScopes(
    ctx: ReturnType<typeof getAuthContext>,
    permission: string | string[]
  ): Array<{ schoolId: string; organizationId: string; allowedCampusIds: string[] | null }> {
    const activeSchools = this.db.withRls(
      { currentOrganizationId: null, currentUserId: ctx.userId, systemBypass: true },
      () =>
        this.db.tables.schools.filter(
          (s) =>
            s.deletedAt === null &&
            (ctx.isPlatformAdmin || !ctx.organizationId || s.organizationId === ctx.organizationId)
        )
    );
    const scopes: Array<{ schoolId: string; organizationId: string; allowedCampusIds: string[] | null }> = [];
    for (const s of activeSchools) {
      if (ctx.isPlatformAdmin) {
        scopes.push({ schoolId: s.id, organizationId: s.organizationId, allowedCampusIds: null });
        continue;
      }
      try {
        const resolved = resolveSchoolScopeAndPermission(
          ctx,
          s.id,
          permission,
          this.authz,
          this.memberships
        );
        scopes.push({
          schoolId: s.id,
          organizationId: resolved.organizationId,
          allowedCampusIds: resolved.allowedCampusIds,
        });
      } catch {
        // School outside caller scope or missing permission — skip cleanly.
      }
    }
    return scopes;
  }

  @Get('students/link-search')
  searchLinkableStudents(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const query = linkStudentSearchQuerySchema.parse(rawQuery ?? {});
    const authorizedScopes = this.getAuthorizedSchoolScopes(ctx, 'student.read');
    if (authorizedScopes.length === 0) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'No authorized schools found for student lookup.');
    }
    const items = this.students.searchLinkableStudents({
      actorUserId: ctx.userId,
      authorizedScopes,
      search: query.search,
      schoolId: query.schoolId,
      excludeGuardianId: query.excludeGuardianId,
      limit: query.limit,
    });
    return { items };
  }

  @Get('guardians/person-search')
  searchGuardianPeople(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const query = guardianPersonLookupQuerySchema.parse(rawQuery ?? {});
    const authorizedScopes = this.getAuthorizedSchoolScopes(ctx, 'guardian.manage');
    if (authorizedScopes.length === 0) {
      throw new ApiError(
        403,
        'FORBIDDEN_SCOPE',
        'No authorized schools found for parent/guardian lookup.'
      );
    }
    const items = this.students.searchStaffAndGuardians({
      actorUserId: ctx.userId,
      authorizedScopes,
      search: query.search,
      limit: query.limit,
    });
    return { items };
  }

  @Get('guardians')
  listGuardians(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const query = guardianQuerySchema.parse(rawQuery ?? {});
    const authorizedScopes = this.getAuthorizedSchoolScopes(ctx, 'guardian.read');
    if (authorizedScopes.length === 0) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'No authorized schools found for guardian records.');
    }
    const result = this.students.listGuardians({
      actorUserId: ctx.userId,
      authorizedScopes,
      search: query.search,
      schoolId: query.schoolId,
      filter: query.filter,
      limit: query.limit,
      offset: query.offset,
    });
    const schools = this.db.withRls(
      { currentOrganizationId: null, currentUserId: ctx.userId, systemBypass: true },
      () => {
        const ids = new Set(authorizedScopes.map((s) => s.schoolId));
        return this.db.tables.schools
          .filter((s) => s.deletedAt === null && ids.has(s.id))
          .map((s) => ({ id: s.id, name: s.name, organizationId: s.organizationId, code: s.code }))
          .sort((a, b) => a.name.localeCompare(b.name));
      }
    );
    return { ...result, schools };
  }

  @Post('guardians')
  @HttpCode(201)
  createGuardian(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = createGuardianSchema.parse(rawBody);
    const authorizedUpdateScopes = this.getAuthorizedSchoolScopes(ctx, 'guardian.manage');
    if (authorizedUpdateScopes.length === 0) {
      throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'You do not have permission to add parent/guardian records.');
    }
    const targetSchoolScope = body.schoolId
      ? authorizedUpdateScopes.find((s) => s.schoolId === body.schoolId)
      : (ctx.schoolId
          ? authorizedUpdateScopes.find((s) => s.schoolId === ctx.schoolId)
          : undefined) ?? authorizedUpdateScopes[0];
    if (!targetSchoolScope) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Selected school is outside your authorized scope.');
    }
    const guardian = this.students.createGuardianStandalone({
      actorUserId: ctx.userId,
      organizationId: targetSchoolScope.organizationId,
      schoolId: targetSchoolScope.schoolId,
      authorizedUpdateScopes,
      data: body,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { guardian };
  }

  @Get('guardians/:guardianId')
  getGuardianDetail(@Param('guardianId') guardianId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const authorizedScopes = this.getAuthorizedSchoolScopes(ctx, 'guardian.read');
    if (authorizedScopes.length === 0) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'No authorized schools found for guardian records.');
    }
    const guardian = this.students.getGuardianDetail({
      actorUserId: ctx.userId,
      guardianId,
      authorizedScopes,
    });
    return { guardian };
  }

  @Patch('guardians/:guardianId')
  updateGuardian(
    @Param('guardianId') guardianId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = updateGuardianSchema.parse(rawBody);
    const authorizedUpdateScopes = this.getAuthorizedSchoolScopes(ctx, 'guardian.manage');
    if (authorizedUpdateScopes.length === 0) {
      throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'You do not have permission to update parent/guardian records.');
    }
    const guardian = this.students.updateGuardianProfile({
      actorUserId: ctx.userId,
      guardianId,
      authorizedUpdateScopes,
      patch: body,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { guardian };
  }

  @Post('guardians/:guardianId/students')
  @HttpCode(201)
  linkStudentToGuardian(
    @Param('guardianId') guardianId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = linkStudentToGuardianSchema.parse(rawBody);
    const authorizedUpdateScopes = this.getAuthorizedSchoolScopes(ctx, 'guardian.manage');
    if (authorizedUpdateScopes.length === 0) {
      throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'You do not have permission to link students.');
    }
    const guardian = this.students.linkStudentToGuardianProfile({
      actorUserId: ctx.userId,
      guardianId,
      authorizedUpdateScopes,
      data: body,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { guardian };
  }

  @Delete('guardians/:guardianId/students/:studentId')
  unlinkStudentFromGuardian(
    @Param('guardianId') guardianId: string,
    @Param('studentId') studentId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const authorizedUpdateScopes = this.getAuthorizedSchoolScopes(ctx, 'guardian.manage');
    if (authorizedUpdateScopes.length === 0) {
      throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'You do not have permission to unlink students.');
    }
    const guardian = this.students.unlinkStudentFromGuardianProfile({
      actorUserId: ctx.userId,
      guardianId,
      studentId,
      authorizedUpdateScopes,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { guardian };
  }

  @Get('students/me')
  getMyStudentProfile(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertAnyPermission(ctx, ['student.self.read', 'student.read']);
    const record = this.db.tables.students.find(
      (s) => s.deletedAt === null && s.userId === ctx.userId
    );
    if (!record) {
      return { student: null };
    }
    const school = this.db.tables.schools.find((s) => s.id === record.schoolId);
    const campus = this.db.tables.campuses.find((c) => c.id === record.campusId);
    const links = this.db.tables.studentGuardians.filter(
      (l) => l.studentId === record.id && l.deletedAt === null
    );
    const guardians = links
      .map((link) => {
        const g = this.db.tables.guardians.find(
          (row) => row.id === link.guardianId && row.deletedAt === null
        );
        if (!g) return null;
        return {
          linkId: link.id,
          guardianId: g.id,
          fullName: g.fullName,
          phone: g.phone,
          email: g.email,
          occupation: g.occupation,
          relationship: link.relationship,
          isPrimary: link.isPrimary,
          isEmergencyContact: link.isEmergencyContact,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    return {
      student: {
        ...record,
        documents: record.documents ?? [],
        schoolName: school?.name ?? null,
        campusName: campus?.name ?? null,
        guardians,
      },
    };
  }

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
        'You do not have permission to view archived students.'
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

  @Get('schools/:schoolId/students/export')
  async exportStudents(
    @Param('schoolId') schoolId: string,
    @Query() rawQuery: Record<string, unknown>,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'student.read',
      this.authz,
      this.memberships
    );
    const format = rawQuery.format === 'csv' ? 'csv' : 'xlsx';
    const search = typeof rawQuery.search === 'string' && rawQuery.search.trim() ? rawQuery.search.trim() : undefined;
    const status =
      rawQuery.status === 'PENDING' ||
      rawQuery.status === 'ACTIVE' ||
      rawQuery.status === 'SUSPENDED' ||
      rawQuery.status === 'INACTIVE' ||
      rawQuery.status === 'GRADUATED' ||
      rawQuery.status === 'TRANSFERRED' ||
      rawQuery.status === 'WITHDRAWN'
        ? rawQuery.status
        : undefined;
    const campusId =
      typeof rawQuery.campusId === 'string' && rawQuery.campusId && rawQuery.campusId !== 'ALL'
        ? rawQuery.campusId
        : undefined;
    const archiveScope = parseArchiveScope(rawQuery.archiveScope);
    const allowArchived = canViewArchivedRecords(ctx, organizationId, this.memberships);
    if (archiveScope !== 'active' && !allowArchived) {
      throw new ApiError(
        403,
        'FORBIDDEN_PERMISSION',
        'You do not have permission to export archived students.'
      );
    }

    const result = this.students.listStudents({
      organizationId,
      schoolId,
      allowedCampusIds,
      search,
      status,
      campusId,
      archiveScope,
      includeArchivedCount: false,
      limit: 100000,
      offset: 0,
    });

    const school = this.db.tables.schools.find((s) => s.id === schoolId && s.deletedAt === null);
    const schoolName = school?.name ?? 'School';
    const schoolCode = school?.code ?? '';
    const rows = result.items.map((s) => ({
      ...s,
      schoolName,
      schoolCode,
    }));
    const columns = buildStudentExportColumns({ includeSchool: false });
    const filename = sanitizeExportFilename(`${schoolName}-students`, format);

    if (format === 'xlsx') {
      const campusName = campusId
        ? this.db.tables.campuses.find((c) => c.id === campusId && c.deletedAt === null)?.name
        : null;
      const filterParts = [
        campusName ? `Campus: ${campusName}` : 'All campuses',
        status ? formatStudentStatusLabel(status) : 'All statuses',
        archiveScope === 'archived'
          ? 'Archived only'
          : archiveScope === 'all'
            ? 'Active & Archived'
            : 'Active records',
        search ? `Search: "${search}"` : null,
      ].filter((part): part is string => Boolean(part));

      const buffer = await buildXlsxBuffer('Students', columns, rows, {
        title: schoolName,
        subtitle: 'Student Enrollment & Guardian Registry',
        metadata: [
          { label: 'Exported', value: formatExportDate(new Date()) },
          { label: 'Records', value: String(rows.length) },
          { label: 'Filters', value: filterParts.join(' · ') },
          ...(ctx.email ? [{ label: 'By', value: ctx.email }] : []),
        ],
      });
      return reply
        .header(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        )
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .header('X-Content-Type-Options', 'nosniff')
        .send(buffer);
    }

    const csv = buildCsvBuffer(columns, rows);
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(csv);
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
    const school = this.db.tables.schools.find((s) => s.id === student.schoolId && s.deletedAt === null);
    const organization = this.db.tables.organizations.find(
      (o) => o.id === student.organizationId && o.deletedAt === null
    );
    const linkedUser = student.userId
      ? (this.db.tables.users.find((u) => u.id === student.userId && u.deletedAt === null) ?? null)
      : null;
    const account = linkedUser
      ? {
          id: linkedUser.id,
          userCode: linkedUser.userCode ?? null,
          fullName: linkedUser.fullName,
          email: linkedUser.email,
          status: linkedUser.status,
        }
      : null;
    return {
      student: {
        ...student,
        schoolName: school?.name,
        organizationName: organization?.name,
        account,
      },
    };
  }

  @Get('students/:studentId/activity')
  getStudentActivity(@Param('studentId') studentId: string, @Req() req: AuthFastifyRequest) {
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

    const items = this.db.withRls(
      { currentOrganizationId: organizationId, currentUserId: ctx.userId, systemBypass: false },
      () => {
        const usersById = new Map(
          this.db.tables.users.map((u) => [u.id, { email: u.email, fullName: u.fullName }])
        );
        const enrollmentIds = new Set(
          this.db
            .selectStudentEnrollments()
            .filter((e) => e.studentId === raw.id)
            .map((e) => e.id)
        );
        return this.db
          .selectAuditLogs()
          .filter((log) => {
            if (log.entityType === 'student' && log.entityId === raw.id) return true;
            if (
              log.entityType === 'student_enrollment' &&
              ((log.entityId && enrollmentIds.has(log.entityId)) ||
                log.metadata?.studentId === raw.id)
            ) {
              return true;
            }
            if (
              (log.entityType === 'placement' ||
                log.entityType === 'term_enrollment' ||
                log.entityType === 'course_enrollment' ||
                log.entityType === 'invoice' ||
                log.entityType === 'credit_note' ||
                log.entityType === 'payment' ||
                log.entityType === 'credit_balance') &&
              log.metadata?.studentId === raw.id
            ) {
              return true;
            }
            return false;
          })
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 100)
          .map((log) => {
            const actor = log.actorUserId ? usersById.get(log.actorUserId) : undefined;
            return {
              id: log.id,
              action: log.action,
              entityType: log.entityType,
              entityId: log.entityId,
              metadata: log.metadata ?? {},
              actorEmail: actor?.email ?? null,
              actorName: actor?.fullName ?? null,
              createdAt: log.createdAt,
            };
          });
      }
    );

    return { items };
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

  @Patch('students/:studentId/status')
  transitionStudentStatus(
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
    const body = transitionStudentStatusSchema.parse(rawBody);
    const student = this.students.transitionStudentStatus({
      organizationId,
      schoolId: raw.schoolId,
      studentId: raw.id,
      allowedCampusIds,
      status: body.status,
      reason: body.reason ?? null,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { student };
  }

  @Get('students/:studentId/status-history')
  getStudentStatusHistory(@Param('studentId') studentId: string, @Req() req: AuthFastifyRequest) {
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
    const items = this.students.listStatusAuditLogs({
      organizationId,
      schoolId: raw.schoolId,
      allowedCampusIds,
      studentId: raw.id,
      includeArchived: allowArchived,
    });
    return { items };
  }

  @Delete('students/:studentId')
  archiveStudent(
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
      'student.delete',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this student campus scope.');
    }
    const body = archiveStudentSchema.parse(rawBody ?? {});
    this.students.archiveStudent({
      organizationId,
      schoolId: raw.schoolId,
      studentId: raw.id,
      allowedCampusIds,
      reason: body.reason,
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
      ['student.restore', 'student.read'],
      this.authz,
      this.memberships
    );
    if (!canRestoreArchivedRecords(ctx, organizationId, this.memberships)) {
      throw new ApiError(
        403,
        'FORBIDDEN_PERMISSION',
        'You do not have permission to reactivate archived students.'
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
      'guardian.manage',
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
      'guardian.manage',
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

  @Get('students/:studentId/medical')
  getStudentMedical(@Param('studentId') studentId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const raw = this.students.getStudentById(studentId, true);
    if (!raw) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'student.medical.read',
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
    return this.students.getMedicalSummary(
      organizationId,
      raw.schoolId,
      allowedCampusIds,
      raw.id,
      allowArchived
    );
  }

  @Patch('students/:studentId/medical/notes')
  updateStudentMedicalNotes(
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
      'student.medical.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this student campus scope.');
    }
    const body = medicalNotesSchema.parse(rawBody);
    return this.students.updateMedicalNotes({
      organizationId,
      schoolId: raw.schoolId,
      studentId: raw.id,
      allowedCampusIds,
      medicalNotes: body.medicalNotes,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Post('students/:studentId/medical/history')
  @HttpCode(201)
  addStudentMedicalHistory(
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
      'student.medical.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this student campus scope.');
    }
    const body = createMedicalHistorySchema.parse(rawBody);
    const entry = this.students.addMedicalHistory({
      organizationId,
      schoolId: raw.schoolId,
      studentId: raw.id,
      allowedCampusIds,
      actorUserId: ctx.userId,
      actorName: ctx.fullName || ctx.email,
      data: body,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { entry };
  }

  @Patch('students/:studentId/medical/history/:entryId')
  updateStudentMedicalHistory(
    @Param('studentId') studentId: string,
    @Param('entryId') entryId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.students.getStudentById(studentId);
    if (!raw) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'student.medical.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this student campus scope.');
    }
    const body = updateMedicalHistorySchema.parse(rawBody);
    const entry = this.students.updateMedicalHistory({
      organizationId,
      schoolId: raw.schoolId,
      studentId: raw.id,
      entryId,
      allowedCampusIds,
      patch: body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { entry };
  }

  @Delete('students/:studentId/medical/history/:entryId')
  removeStudentMedicalHistory(
    @Param('studentId') studentId: string,
    @Param('entryId') entryId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.students.getStudentById(studentId);
    if (!raw) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'student.medical.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this student campus scope.');
    }
    this.students.removeMedicalHistory({
      organizationId,
      schoolId: raw.schoolId,
      studentId: raw.id,
      entryId,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { ok: true };
  }

  @Post('students/:studentId/medical/leaves')
  @HttpCode(201)
  addStudentMedicalLeave(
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
      'student.medical.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this student campus scope.');
    }
    const body = createMedicalLeaveSchema.parse(rawBody);
    const leave = this.students.addMedicalLeave({
      organizationId,
      schoolId: raw.schoolId,
      studentId: raw.id,
      allowedCampusIds,
      actorUserId: ctx.userId,
      actorName: ctx.fullName || ctx.email,
      data: body,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { leave };
  }

  @Patch('students/:studentId/medical/leaves/:leaveId')
  updateStudentMedicalLeave(
    @Param('studentId') studentId: string,
    @Param('leaveId') leaveId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.students.getStudentById(studentId);
    if (!raw) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'student.medical.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this student campus scope.');
    }
    const body = updateMedicalLeaveSchema.parse(rawBody);
    const leave = this.students.updateMedicalLeave({
      organizationId,
      schoolId: raw.schoolId,
      studentId: raw.id,
      leaveId,
      allowedCampusIds,
      patch: body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { leave };
  }

  @Delete('students/:studentId/medical/leaves/:leaveId')
  removeStudentMedicalLeave(
    @Param('studentId') studentId: string,
    @Param('leaveId') leaveId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.students.getStudentById(studentId);
    if (!raw) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'student.medical.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this student campus scope.');
    }
    this.students.removeMedicalLeave({
      organizationId,
      schoolId: raw.schoolId,
      studentId: raw.id,
      leaveId,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { ok: true };
  }

  @Post('students/:studentId/documents')
  @HttpCode(201)
  addStudentDocument(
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
    const body = studentDocumentSchema.parse(rawBody);
    const student = this.students.addDocument({
      organizationId,
      schoolId: raw.schoolId,
      studentId: raw.id,
      allowedCampusIds,
      document: body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { student };
  }

  @Delete('students/:studentId/documents/:documentId')
  removeStudentDocument(
    @Param('studentId') studentId: string,
    @Param('documentId') documentId: string,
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
    const student = this.students.removeDocument({
      organizationId,
      schoolId: raw.schoolId,
      studentId: raw.id,
      documentId,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { student };
  }
}
