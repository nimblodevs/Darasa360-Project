import { Readable } from 'node:stream';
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
import { z } from 'zod';
import { TOKENS } from '../../common/constants/tokens.ts';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import { getAuthContext, type AuthFastifyRequest } from '../../common/utils/http.helpers.ts';
import { ApiError } from '../../core/errors.ts';
import {
  analyticsOverviewQuerySchema,
  chronicAbsenteeismQuerySchema,
  createCalendarExceptionSchema,
  dailyMonitorQuerySchema,
  exportTermRegisterQuerySchema,
  gateCheckoutSchema,
  gateLateArrivalSchema,
  listAttendanceAuditLogsQuerySchema,
  listAttendanceSessionsQuerySchema,
  listCalendarExceptionsQuerySchema,
  prepareAttendanceSessionSchema,
  runCutoffEscalationBodySchema,
  studentAttendanceMonthQuerySchema,
  submitAttendanceSessionSchema,
  updateAttendanceSettingsSchema,
} from './attendance.schema.ts';
import type { AttendanceService } from './attendance.service.ts';

const uuidSchema = z.string().uuid('Valid UUID identifier required.');

function parseUuid(value: string, label: string): string {
  const parsed = uuidSchema.safeParse(value);
  if (!parsed.success) {
    throw new ApiError(400, 'INVALID_ID', `Invalid ${label} identifier.`);
  }
  return parsed.data;
}

@Controller('v1')
@UseGuards(JwtAuthGuard)
export class AttendanceController {
  constructor(@Inject(TOKENS.ATTENDANCE) private readonly attendance: AttendanceService) {}

  // ---- Phase 1: Settings & Calendar Exceptions ----

  @Get('attendance/settings')
  getSettings(@Req() req: AuthFastifyRequest) {
    return this.attendance.getSettings(getAuthContext(req));
  }

  @Patch('attendance/settings')
  updateSettings(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = updateAttendanceSettingsSchema.parse(rawBody);
    return this.attendance.updateSettings(ctx, body, {
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Get('attendance/calendar-exceptions')
  listCalendarExceptions(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const query = listCalendarExceptionsQuerySchema.parse(rawQuery ?? {});
    return this.attendance.listCalendarExceptions(getAuthContext(req), query);
  }

  @Post('attendance/calendar-exceptions')
  @HttpCode(201)
  createCalendarException(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = createCalendarExceptionSchema.parse(rawBody);
    return this.attendance.createCalendarException(ctx, body, {
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Delete('attendance/calendar-exceptions/:id')
  deleteCalendarException(@Param('id') rawId: string, @Req() req: AuthFastifyRequest) {
    const id = parseUuid(rawId, 'calendar exception');
    return this.attendance.deleteCalendarException(getAuthContext(req), id);
  }

  // ---- Phase 1 & 2: Attendance Sessions & Roll-Call Submission ----

  @Get('attendance/sessions')
  listSessions(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const query = listAttendanceSessionsQuerySchema.parse(rawQuery ?? {});
    return this.attendance.listSessions(getAuthContext(req), query);
  }

  @Post('attendance/sessions/prepare')
  @HttpCode(200)
  prepareSession(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const body = prepareAttendanceSessionSchema.parse(rawBody);
    return this.attendance.prepareSession(getAuthContext(req), body);
  }

  @Post('attendance/sessions/:id/submit')
  @HttpCode(200)
  submitSession(
    @Param('id') rawId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const id = parseUuid(rawId, 'attendance session');
    const ctx = getAuthContext(req);
    const body = submitAttendanceSessionSchema.parse(rawBody);
    return this.attendance.submitSession(ctx, id, body, {
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  // ---- Phase 2: Gate Late Arrival & Welfare Checkout + Student Self-View ----

  @Post('attendance/gate/late-arrival')
  @HttpCode(200)
  recordGateLateArrival(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = gateLateArrivalSchema.parse(rawBody);
    return this.attendance.recordGateLateArrival(ctx, body, {
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Post('attendance/gate/checkout')
  @HttpCode(200)
  recordGateCheckout(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = gateCheckoutSchema.parse(rawBody);
    return this.attendance.recordGateCheckout(ctx, body, {
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Get('student/attendance')
  getStudentOwnAttendance(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const query = studentAttendanceMonthQuerySchema.parse(rawQuery ?? {});
    return this.attendance.getStudentOwnAttendance(getAuthContext(req), query.month);
  }

  // ---- Phase 3: Daily Campus Monitor & Cutoff Escalation ----

  @Get('attendance/monitor/daily')
  getDailyMonitor(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const query = dailyMonitorQuerySchema.parse(rawQuery ?? {});
    return this.attendance.getDailyMonitor(getAuthContext(req), query);
  }

  @Post('attendance/monitor/escalate-cutoff')
  @HttpCode(200)
  runManualCutoffEscalation(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const body = runCutoffEscalationBodySchema.parse(rawBody ?? {});
    return this.attendance.runManualCutoffEscalation(getAuthContext(req), body);
  }

  @Get('attendance/audit-logs')
  listAuditLogs(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const query = listAttendanceAuditLogsQuerySchema.parse(rawQuery ?? {});
    return this.attendance.listAuditLogs(getAuthContext(req), query);
  }

  // ---- Phase 4: Chronic Absenteeism Analytics & Term CSV Export ----

  @Get('attendance/analytics/overview')
  getAnalyticsOverview(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const query = analyticsOverviewQuerySchema.parse(rawQuery ?? {});
    return this.attendance.getAnalyticsOverview(getAuthContext(req), query);
  }

  @Get('attendance/analytics/chronic-absenteeism')
  getChronicAbsenteeism(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const query = chronicAbsenteeismQuerySchema.parse(rawQuery ?? {});
    return this.attendance.getChronicAbsenteeismList(getAuthContext(req), query);
  }

  @Get('attendance/exports/term-register.csv')
  exportTermRegisterCsv(
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    const query = exportTermRegisterQuerySchema.parse(rawQuery ?? {});
    const generator = this.attendance.generateTermRegisterCsvChunks(ctx, query);
    const first = generator.next();
    async function* streamChunks() {
      if (!first.done) yield first.value;
      for (const chunk of generator) yield chunk;
    }
    reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="attendance-term-register.csv"')
      .header('X-Content-Type-Options', 'nosniff')
      .send(Readable.from(streamChunks()));
  }
}
