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
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import { TOKENS } from '../../common/constants/tokens.ts';
import { getAuthContext, type AuthFastifyRequest } from '../../common/utils/http.helpers.ts';
import { ApiError } from '../../core/errors.ts';
import {
  attachmentMetadataSchema,
  bulkReviewSubmissionsSchema,
  completeAssignmentSchema,
  listSubmissionsQuerySchema,
  presignUploadSchema,
  reviewSubmissionSchema,
  submitAssignmentSchema,
} from './assignments.validation.ts';
import type { SubmissionsService } from './submissions.service.ts';

const uuidSchema = z.string().uuid();
const attachmentTypeSchema = z.enum(['assignment', 'submission']);

function parseUuid(value: string, label: string): string {
  const parsed = uuidSchema.safeParse(value);
  if (!parsed.success) throw new ApiError(400, 'INVALID_ID', `Invalid ${label} identifier.`);
  return parsed.data;
}

@Controller('v1')
@UseGuards(JwtAuthGuard)
export class SubmissionsController {
  constructor(
    @Inject(TOKENS.ASSIGNMENT_SUBMISSIONS) private readonly submissions: SubmissionsService
  ) {}

  @Post('assignments/uploads/presign')
  @HttpCode(200)
  presignUpload(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = presignUploadSchema.parse(rawBody);
    return this.submissions.presignUpload(ctx, body);
  }

  @Post('assignments/:id/attachments')
  @HttpCode(201)
  addAssignmentAttachment(
    @Param('id') id: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const assignmentId = parseUuid(id, 'assignment');
    const body = attachmentMetadataSchema.parse(rawBody);
    const attachment = this.submissions.addAssignmentAttachment(ctx, assignmentId, body);
    return { attachment };
  }

  @Get('assignments/attachments/:type/:attachmentId/download')
  presignDownload(
    @Param('type') type: string,
    @Param('attachmentId') attachmentId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const parsedType = attachmentTypeSchema.safeParse(type);
    if (!parsedType.success) {
      throw new ApiError(400, 'INVALID_ATTACHMENT_TYPE', 'Type must be "assignment" or "submission".');
    }
    const validAttachmentId = parseUuid(attachmentId, 'attachment');
    return this.submissions.presignDownload(ctx, parsedType.data, validAttachmentId);
  }

  @Post('student/assignments/:id/submit')
  @HttpCode(200)
  submitDigital(
    @Param('id') id: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const assignmentId = parseUuid(id, 'assignment');
    const body = submitAssignmentSchema.parse(rawBody ?? {});
    return this.submissions.submitDigitalAssignment(ctx, assignmentId, body);
  }

  @Post('student/assignments/:id/complete')
  @HttpCode(200)
  completeNoSubmission(
    @Param('id') id: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const assignmentId = parseUuid(id, 'assignment');
    const body = completeAssignmentSchema.parse(rawBody ?? {});
    return this.submissions.completeNoSubmissionAssignment(ctx, assignmentId, body);
  }

  @Get('assignments/:id/submissions')
  listRosterSubmissions(
    @Param('id') id: string,
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const assignmentId = parseUuid(id, 'assignment');
    const query = listSubmissionsQuerySchema.parse(rawQuery ?? {});
    return this.submissions.listRosterSubmissions(ctx, assignmentId, query);
  }

  @Post('assignments/:id/submissions/bulk-review')
  @HttpCode(200)
  bulkReview(
    @Param('id') id: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const assignmentId = parseUuid(id, 'assignment');
    const body = bulkReviewSubmissionsSchema.parse(rawBody);
    return this.submissions.bulkReviewSubmissions(ctx, assignmentId, body, {
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Patch('submissions/:submissionId/review')
  reviewSubmission(
    @Param('submissionId') submissionId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const validSubmissionId = parseUuid(submissionId, 'submission');
    const body = reviewSubmissionSchema.parse(rawBody);
    const submission = this.submissions.reviewSubmission(ctx, validSubmissionId, body, {
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { submission };
  }
}
