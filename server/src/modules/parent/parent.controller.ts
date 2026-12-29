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
import { TOKENS } from '../../common/constants/tokens.ts';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import { getAuthContext, type AuthFastifyRequest } from '../../common/utils/http.helpers.ts';
import { ApiError } from '../../core/errors.ts';
import {
  acknowledgeAnnouncementSchema,
  acknowledgeLeaveRequestSchema,
  adminLinkParentSchema,
  attendanceMonthQuerySchema,
  claimChildSchema,
  createAnnouncementSchema,
  createAuthorizedPickupSchema,
  createLeaveRequestSchema,
  listAdminParentLinksQuerySchema,
  listLeaveRequestsQuerySchema,
  updateAuthorizedPickupSchema,
  updateParentLinkSchema,
  updateParentProfileSchema,
} from './parent.schema.ts';
import type { ParentService } from './parent.service.ts';
import type { ExamsService } from '../exams/index.ts';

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
export class ParentController {
  constructor(
    @Inject(TOKENS.PARENT) private readonly parent: ParentService,
    @Inject(TOKENS.EXAMS) private readonly exams: ExamsService
  ) {}

  // =========================================================================
  // Phase 1: Admin Linking & Parent Self-Service
  // =========================================================================

  @Post('admin/parents/link')
  @HttpCode(201)
  adminLinkParent(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = adminLinkParentSchema.parse(rawBody);
    return this.parent.adminLinkParent(ctx, body, {
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Get('admin/parents/links')
  listAdminParentLinks(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const query = listAdminParentLinksQuerySchema.parse(rawQuery ?? {});
    return this.parent.listAdminParentLinks(ctx, query);
  }

  @Patch('admin/parents/links/:linkId')
  updateParentLink(
    @Param('linkId') linkId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = updateParentLinkSchema.parse(rawBody);
    return this.parent.updateParentLink(ctx, parseUuidParam(linkId, 'link'), body, {
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Post('parent/claim-child')
  @HttpCode(201)
  claimChild(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = claimChildSchema.parse(rawBody);
    return this.parent.claimChild(ctx, body, {
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Get('parent/children')
  listParentChildren(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return this.parent.listParentChildren(ctx);
  }

  @Get('parent/profile')
  getParentProfile(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return this.parent.getParentProfile(ctx);
  }

  @Patch('parent/profile')
  updateParentProfile(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = updateParentProfileSchema.parse(rawBody);
    return this.parent.updateParentProfile(ctx, body);
  }

  // =========================================================================
  // Phase 2: Unified Multi-Child Dashboard & Deep-Dive Portal
  // =========================================================================

  @Get('parent/dashboard')
  getParentDashboard(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return this.parent.getParentDashboard(ctx);
  }

  @Get('parent/children/:studentId/overview')
  getChildOverview(@Param('studentId') studentId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return this.parent.getChildOverview(ctx, parseUuidParam(studentId, 'student'));
  }

  @Get('parent/children/:studentId/attendance')
  getChildAttendance(
    @Param('studentId') studentId: string,
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const query = attendanceMonthQuerySchema.parse(rawQuery ?? {});
    return this.parent.getChildAttendance(ctx, parseUuidParam(studentId, 'student'), query.month);
  }

  @Get('parent/children/:studentId/report-cards')
  listChildReportCards(@Param('studentId') studentId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const result = this.parent.listChildReportCards(ctx, parseUuidParam(studentId, 'student'));
    return {
      reportCards: result.reportCards.map((rc) => ({
        ...rc,
        verificationHash: this.exams.ensureReportCardHashForListing(rc),
      })),
    };
  }

  @Get('parent/children/:studentId/report-cards/:reportCardId/pdf')
  async downloadChildReportCardPdf(
    @Param('studentId') studentId: string,
    @Param('reportCardId') reportCardId: string,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    const parsedStudentId = parseUuidParam(studentId, 'student');
    const result = await this.exams.getOrRenderReportCardPdf(ctx, {
      studentId: parsedStudentId,
      reportCardId: parseUuidParam(reportCardId, 'reportCard'),
    });
    reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="${result.filename}"`)
      .header('X-Report-Signature', result.verificationHash)
      .header('X-Report-Cache', result.cacheStatus)
      .header('X-Report-Template-Version', String(result.templateVersion))
      .header('X-Content-Type-Options', 'nosniff');

    if (result.feeClearance.bypassed) {
      reply.header('X-Fee-Clearance-Bypassed', 'true');
      if (result.feeClearance.bypassSource) {
        reply.header('X-Fee-Clearance-Source', result.feeClearance.bypassSource);
      }
      if (result.actorRole === 'school_admin' || result.actorRole === 'campus_admin') {
        reply.header('X-Fee-Outstanding-Balance', String(result.feeClearance.outstandingBalance));
      }
    }

    reply.send(result.buffer);
  }

  // =========================================================================
  // Phase 3: Absence/Leave Notes & Gate Pickup Security
  // =========================================================================

  @Post('parent/children/:studentId/leave-requests')
  @HttpCode(201)
  createLeaveRequest(
    @Param('studentId') studentId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = createLeaveRequestSchema.parse(rawBody);
    return this.parent.createLeaveRequest(ctx, parseUuidParam(studentId, 'student'), body, {
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Get('parent/children/:studentId/leave-requests')
  listChildLeaveRequests(@Param('studentId') studentId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return this.parent.listChildLeaveRequests(ctx, parseUuidParam(studentId, 'student'));
  }

  @Get('leave-requests')
  listStaffLeaveRequests(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const query = listLeaveRequestsQuerySchema.parse(rawQuery ?? {});
    return this.parent.listStaffLeaveRequests(ctx, query);
  }

  @Patch('leave-requests/:id/acknowledge')
  acknowledgeLeaveRequest(
    @Param('id') id: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = acknowledgeLeaveRequestSchema.parse(rawBody ?? {});
    return this.parent.acknowledgeLeaveRequest(ctx, parseUuidParam(id, 'leaveRequest'), body, {
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Get('parent/children/:studentId/authorized-pickups')
  listChildAuthorizedPickups(
    @Param('studentId') studentId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    return this.parent.listChildAuthorizedPickups(ctx, parseUuidParam(studentId, 'student'));
  }

  @Post('parent/children/:studentId/authorized-pickups')
  @HttpCode(201)
  createChildAuthorizedPickup(
    @Param('studentId') studentId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = createAuthorizedPickupSchema.parse(rawBody);
    return this.parent.createChildAuthorizedPickup(
      ctx,
      parseUuidParam(studentId, 'student'),
      body,
      {
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      }
    );
  }

  @Patch('parent/children/:studentId/authorized-pickups/:pickupId')
  updateChildAuthorizedPickup(
    @Param('studentId') studentId: string,
    @Param('pickupId') pickupId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = updateAuthorizedPickupSchema.parse(rawBody);
    return this.parent.updateChildAuthorizedPickup(
      ctx,
      parseUuidParam(studentId, 'student'),
      parseUuidParam(pickupId, 'pickup'),
      body
    );
  }

  @Get('campus/students/:studentId/authorized-pickups')
  getCampusGateAuthorizedPickups(
    @Param('studentId') studentId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    return this.parent.getCampusGateAuthorizedPickups(ctx, parseUuidParam(studentId, 'student'));
  }

  // =========================================================================
  // Phase 4: School Circulars, Digital Consent & Consolidated Digests
  // =========================================================================

  @Get('parent/announcements')
  listParentAnnouncements(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return this.parent.listParentAnnouncements(ctx);
  }

  @Post('parent/announcements/:announcementId/acknowledge')
  @HttpCode(200)
  acknowledgeAnnouncement(
    @Param('announcementId') announcementId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = acknowledgeAnnouncementSchema.parse(rawBody);
    return this.parent.acknowledgeAnnouncement(
      ctx,
      parseUuidParam(announcementId, 'announcement'),
      body,
      {
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      }
    );
  }

  @Get('admin/announcements')
  listAdminAnnouncements(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return this.parent.listAdminAnnouncements(ctx);
  }

  @Post('admin/announcements')
  @HttpCode(201)
  createAdminAnnouncement(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = createAnnouncementSchema.parse(rawBody);
    return this.parent.createAdminAnnouncement(ctx, body, {
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Get('admin/announcements/:announcementId/acknowledgments')
  getAnnouncementAcknowledgments(
    @Param('announcementId') announcementId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    return this.parent.getAnnouncementAcknowledgments(
      ctx,
      parseUuidParam(announcementId, 'announcement')
    );
  }

  @Post('admin/parent-digest/run')
  @HttpCode(200)
  runWeeklyDigest(
    @Body() rawBody: { forceIgnoreQuietHours?: boolean } | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    return this.parent.runWeeklyDigestAdmin(ctx, Boolean(rawBody?.forceIgnoreQuietHours));
  }

  @Get('parent/notifications')
  listParentNotifications(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return this.parent.listParentNotifications(ctx);
  }
}
