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
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { TOKENS } from '../../common/constants/tokens.ts';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import { getAuthContext, type AuthFastifyRequest } from '../../common/utils/http.helpers.ts';
import { ApiError } from '../../core/errors.ts';
import type { SlidingWindowRateLimiter } from '../../core/rateLimiter.ts';
import {
  bulkReportPdfRequestSchema,
  createExamCycleSchema,
  createFeeClearanceBypassSchema,
  marksSheetQuerySchema,
  publishExamCycleSchema,
  updateExamCycleSchema,
  updateFeeClearanceSettingSchema,
  updateReportCardTemplateSchema,
  upsertExamMarksSchema,
  uuidParamSchema,
} from './exams.schema.ts';
import type { ExamsService } from './exams.service.ts';

function parseUuid(value: string, label: string): string {
  const parsed = uuidParamSchema.safeParse(value);
  if (!parsed.success) {
    throw new ApiError(400, 'INVALID_ID', `Invalid ${label} identifier.`);
  }
  return parsed.data;
}

/**
 * Authenticated Exams & Report Card Print Bundles Controller.
 */
@Controller('v1/exams')
@UseGuards(JwtAuthGuard)
export class ExamsController {
  constructor(@Inject(TOKENS.EXAMS) private readonly exams: ExamsService) {}

  @Get('workspace')
  getWorkspace(@Req() req: AuthFastifyRequest) {
    return this.exams.getMarksWorkspaceMeta(getAuthContext(req));
  }

  @Get('cycles')
  listCycles(
    @Query('includeDrafts') includeDrafts: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    return this.exams.listExamCycles(getAuthContext(req), {
      includeDrafts: includeDrafts === 'true' || includeDrafts === '1',
    });
  }

  @Post('cycles')
  @HttpCode(201)
  createCycle(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = createExamCycleSchema.parse(rawBody);
    return this.exams.createExamCycle(ctx, body, {
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Patch('cycles/:cycleId')
  updateCycle(
    @Param('cycleId') cycleId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = updateExamCycleSchema.parse(rawBody);
    return this.exams.updateExamCycle(ctx, parseUuid(cycleId, 'cycle'), body, {
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Get('cycles/:cycleId/marks')
  getMarksSheet(
    @Param('cycleId') cycleId: string,
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const query = marksSheetQuerySchema.parse(rawQuery);
    return this.exams.getMarksSheet(getAuthContext(req), parseUuid(cycleId, 'cycle'), query);
  }

  @Put('cycles/:cycleId/marks')
  saveMarksSheet(
    @Param('cycleId') cycleId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = upsertExamMarksSchema.parse(rawBody);
    return this.exams.saveMarksSheet(ctx, parseUuid(cycleId, 'cycle'), body, {
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Post('cycles/:cycleId/publish')
  @HttpCode(200)
  publishCycle(
    @Param('cycleId') cycleId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = publishExamCycleSchema.parse(rawBody ?? {});
    return this.exams.publishExamCycle(ctx, parseUuid(cycleId, 'cycle'), body, {
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Get('settings/fee-clearance')
  getFeeClearanceSettings(@Req() req: AuthFastifyRequest) {
    return this.exams.getFeeClearanceSettings(getAuthContext(req));
  }

  @Patch('settings/fee-clearance')
  updateFeeClearanceSettings(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const body = updateFeeClearanceSettingSchema.parse(rawBody);
    return this.exams.updateFeeClearanceSettings(getAuthContext(req), body);
  }

  @Get('fee-clearance/students')
  listFeeClearanceStudents(@Req() req: AuthFastifyRequest) {
    return this.exams.listFeeClearanceStudents(getAuthContext(req));
  }

  @Post('fee-clearance/bypasses')
  @HttpCode(201)
  grantFeeClearanceBypass(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = createFeeClearanceBypassSchema.parse(rawBody);
    return this.exams.grantFeeClearanceBypass(ctx, body, {
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Delete('fee-clearance/bypasses/:bypassId')
  revokeFeeClearanceBypass(@Param('bypassId') bypassId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return this.exams.revokeFeeClearanceBypass(ctx, parseUuid(bypassId, 'bypass'), {
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Post('report-cards/:reportCardId/sign')
  @HttpCode(200)
  signReportCard(@Param('reportCardId') reportCardId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return this.exams.pinReportCardSignature(ctx, parseUuid(reportCardId, 'reportCard'), {
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Patch('settings/template')
  updateTemplate(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const body = updateReportCardTemplateSchema.parse(rawBody);
    return { template: this.exams.updateTemplate(getAuthContext(req), body) };
  }

  @Get('cycles/:cycleId/report-cards/:studentId/pdf')
  async downloadCycleReportCardPdf(
    @Param('cycleId') cycleId: string,
    @Param('studentId') studentId: string,
    @Query('format') format: string | undefined,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const result = await this.exams.getOrRenderReportCardPdf(getAuthContext(req), {
      cycleId: parseUuid(cycleId, 'cycle'),
      studentId: parseUuid(studentId, 'student'),
    });

    const isAdminActor = result.actorRole === 'school_admin' || result.actorRole === 'campus_admin';

    if (format === 'url') {
      reply.send({
        downloadUrl: result.signedUrl.downloadUrl,
        expiresAt: result.signedUrl.expiresAt,
        expiresIn: result.signedUrl.expiresIn,
        verificationHash: result.verificationHash,
        cacheStatus: result.cacheStatus,
        templateVersion: result.templateVersion,
        pageCount: result.pageCount,
        feeClearanceBypassed: result.feeClearance.bypassed,
        ...(result.feeClearance.bypassed
          ? {
              feeClearanceBypassSource: result.feeClearance.bypassSource,
              outstandingBalance: result.feeClearance.outstandingBalance,
              currency: result.feeClearance.currency,
            }
          : isAdminActor
            ? {
                outstandingBalance: result.feeClearance.outstandingBalance,
                currency: result.feeClearance.currency,
              }
            : {}),
      });
      return;
    }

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
      if (isAdminActor) {
        reply.header('X-Fee-Outstanding-Balance', String(result.feeClearance.outstandingBalance));
      }
    }

    reply.send(result.buffer);
  }

  @Post('cycles/:cycleId/report-cards/bulk-pdf')
  @HttpCode(202)
  enqueueBulkPdf(
    @Param('cycleId') cycleId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = bulkReportPdfRequestSchema.parse(rawBody);
    return this.exams.enqueueBulkReportBundle(ctx, parseUuid(cycleId, 'cycle'), body, {
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Get('report-card-jobs')
  listBulkJobs(@Req() req: AuthFastifyRequest) {
    return this.exams.listBulkJobs(getAuthContext(req));
  }

  @Get('report-card-jobs/:jobId')
  getBulkJob(@Param('jobId') jobId: string, @Req() req: AuthFastifyRequest) {
    return this.exams.getBulkJob(getAuthContext(req), parseUuid(jobId, 'job'));
  }
}

/**
 * Public & Signed-URL Report Card Controllers (no JWT required):
 * - GET /api/v1/public/verify-report/:verificationHash (rate-limited authenticity check)
 * - GET /api/v1/exams/report-bundles/download (HMAC-signed time-limited download)
 */
@Controller('v1')
export class PublicExamsController {
  constructor(
    @Inject(TOKENS.EXAMS) private readonly exams: ExamsService,
    @Inject(TOKENS.EXAMS_VERIFY_LIMITER) private readonly verifyLimiter: SlidingWindowRateLimiter
  ) {}

  @Get('public/verify-report/:verificationHash')
  verifyReport(
    @Param('verificationHash') verificationHash: string,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ip = req.ip || 'unknown';
    const decision = this.verifyLimiter.check(`verify:${ip}`);
    reply.header('X-RateLimit-Limit', String(decision.limit));
    reply.header('X-RateLimit-Remaining', String(decision.remaining));
    if (!decision.allowed) {
      reply.header('Retry-After', String(decision.retryAfterSeconds));
      throw new ApiError(
        429,
        'RATE_LIMIT_EXCEEDED',
        'Too many verification requests. Please wait a minute and try again.'
      );
    }

    const summary = this.exams.verifyPublicReport(verificationHash);
    reply.header('Cache-Control', 'no-store').send(summary);
  }

  @Get('exams/report-bundles/download')
  downloadSignedBundle(
    @Query('key') key: string | undefined,
    @Query('expires') expires: string | undefined,
    @Query('sig') sig: string | undefined,
    @Res() reply: FastifyReply
  ) {
    if (!key || !expires || !sig) {
      throw new ApiError(400, 'INVALID_DOWNLOAD_PARAMS', 'Signed download parameters are missing.');
    }
    const result = this.exams.serveSignedDownload({
      fileKey: key,
      expires,
      signature: sig,
    });
    reply
      .header('Content-Type', result.contentType)
      .header('Content-Disposition', `attachment; filename="${result.filename}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'private, max-age=300')
      .send(result.buffer);
  }
}
