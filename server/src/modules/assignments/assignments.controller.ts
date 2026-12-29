import { Readable } from 'node:stream';
import {
  Body,
  Controller,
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
import { z } from 'zod';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import { TOKENS } from '../../common/constants/tokens.ts';
import { getAuthContext, type AuthFastifyRequest } from '../../common/utils/http.helpers.ts';
import { ApiError } from '../../core/errors.ts';
import {
  auditLogsQuerySchema,
  createAssignmentSchema,
  exportTermSummaryQuerySchema,
  listAssignmentsQuerySchema,
  reassignAssignmentSchema,
  studentAssignmentsQuerySchema,
  updateAssignmentSchema,
} from './assignments.validation.ts';
import type { AssignmentsService } from './assignments.service.ts';
import type { AssignmentExportService } from './export.service.ts';

const uuidParamSchema = z.string().uuid('Valid UUID identifier required.');

function parseUuidParam(value: string, label: string): string {
  const parsed = uuidParamSchema.safeParse(value);
  if (!parsed.success) {
    throw new ApiError(400, 'INVALID_ID', `Invalid ${label} identifier.`);
  }
  return parsed.data;
}

@Controller('v1')
@UseGuards(JwtAuthGuard)
export class AssignmentsController {
  constructor(
    @Inject(TOKENS.ASSIGNMENTS) private readonly assignments: AssignmentsService,
    @Inject(TOKENS.ASSIGNMENT_EXPORTS) private readonly exportsService: AssignmentExportService
  ) {}

  @Post('assignments')
  @HttpCode(201)
  createAssignment(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = createAssignmentSchema.parse(rawBody);
    const result = this.assignments.createAssignment(ctx, body, {
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    const { workloadWarning, ...assignment } = result;
    return workloadWarning ? { assignment, workloadWarning } : { assignment };
  }

  @Get('assignments')
  listAssignments(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const query = listAssignmentsQuerySchema.parse(rawQuery ?? {});
    return this.assignments.listAssignments(ctx, query);
  }

  // Static export route MUST stay registered before dynamic assignments/:id
  @Get('assignments/exports/term-summary.csv')
  exportTermSummaryCsv(
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    const query = exportTermSummaryQuerySchema.parse(rawQuery ?? {});
    const generator = this.exportsService.generateTermSummaryCsvChunks(ctx, query);
    // Prime the generator once so auth/validation errors throw cleanly before streaming headers
    const first = generator.next();
    const safeTermId = query.academicTermId.replace(/[^a-zA-Z0-9-]/g, '');

    async function* streamChunks() {
      if (!first.done) yield first.value;
      for (const chunk of generator) {
        yield chunk;
      }
    }

    reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header(
        'Content-Disposition',
        `attachment; filename="assignments-term-${safeTermId}.csv"`
      )
      .header('X-Content-Type-Options', 'nosniff')
      .send(Readable.from(streamChunks()));
  }

  @Get('assignments/:id')
  getAssignment(@Param('id') id: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const assignmentId = parseUuidParam(id, 'assignment');
    const assignment = this.assignments.getAssignmentById(ctx, assignmentId);
    return { assignment };
  }

  @Patch('assignments/:id')
  updateAssignment(
    @Param('id') id: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const assignmentId = parseUuidParam(id, 'assignment');
    const patch = updateAssignmentSchema.parse(rawBody);
    const result = this.assignments.updateAssignment(ctx, assignmentId, patch, {
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    const { workloadWarning, ...assignment } = result;
    return workloadWarning ? { assignment, workloadWarning } : { assignment };
  }

  @Post('assignments/:id/publish')
  @HttpCode(200)
  publishAssignment(@Param('id') id: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const assignmentId = parseUuidParam(id, 'assignment');
    return this.assignments.publishAssignment(ctx, assignmentId, {
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Post('assignments/:id/close')
  @HttpCode(200)
  closeAssignment(@Param('id') id: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const assignmentId = parseUuidParam(id, 'assignment');
    const assignment = this.assignments.closeAssignment(ctx, assignmentId, {
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { assignment };
  }

  @Post('assignments/:id/reassign')
  @HttpCode(200)
  reassignAssignment(
    @Param('id') id: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const assignmentId = parseUuidParam(id, 'assignment');
    const body = reassignAssignmentSchema.parse(rawBody);
    const assignment = this.assignments.reassignAssignment(ctx, assignmentId, body, {
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { assignment };
  }

  @Get('assignments/:id/audit-logs')
  listAuditLogs(
    @Param('id') id: string,
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const assignmentId = parseUuidParam(id, 'assignment');
    const query = auditLogsQuerySchema.parse(rawQuery ?? {});
    return this.assignments.listAuditLogs(ctx, assignmentId, query);
  }

  @Get('student/assignments')
  listStudentAssignments(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const query = studentAssignmentsQuerySchema.parse(rawQuery ?? {});
    return this.assignments.listStudentAssignments(ctx, query);
  }

  @Get('student/cbc-portfolio')
  listStudentCbcPortfolio(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const query = studentAssignmentsQuerySchema.parse(rawQuery ?? {});
    return this.assignments.listStudentCbcPortfolio(ctx, query);
  }

  @Get('parent/children/:studentId/assignments')
  listParentChildAssignments(
    @Param('studentId') studentId: string,
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const validStudentId = parseUuidParam(studentId, 'student');
    const query = studentAssignmentsQuerySchema.parse(rawQuery ?? {});
    return this.assignments.listParentChildAssignments(ctx, validStudentId, query);
  }

  @Get('parent/children/:studentId/cbc-portfolio')
  listParentChildCbcPortfolio(
    @Param('studentId') studentId: string,
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const validStudentId = parseUuidParam(studentId, 'student');
    const query = studentAssignmentsQuerySchema.parse(rawQuery ?? {});
    return this.assignments.listParentChildCbcPortfolio(ctx, validStudentId, query);
  }
}
