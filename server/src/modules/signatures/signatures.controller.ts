import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { TOKENS } from '../../common/constants/tokens.ts';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import { getAuthContext, type AuthFastifyRequest } from '../../common/utils/http.helpers.ts';
import { ApiError } from '../../core/errors.ts';
import {
  previewSignatureSchema,
  revokeSignatureSchema,
  uploadSignatureSchema,
  uuidParamSchema,
} from './signatures.schema.ts';
import type { SignaturesService } from './signatures.service.ts';

function parseUuid(value: string, label: string): string {
  const parsed = uuidParamSchema.safeParse(value);
  if (!parsed.success) {
    throw new ApiError(400, 'INVALID_ID', `Invalid ${label} identifier.`);
  }
  return parsed.data;
}

/**
 * Authenticated Digital Signature Controller.
 * All previews and stored signature images stream privately with Cache-Control: private, no-store.
 * No public URLs are ever created, stored, or returned.
 */
@Controller('v1/signatures')
@UseGuards(JwtAuthGuard)
export class SignaturesController {
  constructor(@Inject(TOKENS.SIGNATURES) private readonly signatures: SignaturesService) {}

  @Post('preview')
  @HttpCode(200)
  preview(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest, @Res() reply: FastifyReply) {
    const body = previewSignatureSchema.parse(rawBody);
    const result = this.signatures.preview(getAuthContext(req), body);
    reply
      .header('Content-Type', 'image/png')
      .header('Cache-Control', 'private, no-store, max-age=0, must-revalidate')
      .header('Pragma', 'no-cache')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cross-Origin-Resource-Policy', 'same-origin')
      .header('X-Signature-Threshold', String(result.threshold))
      .header('X-Signature-Sha256', result.sha256Hex)
      .header('X-Signature-Dimensions', `${result.width}x${result.height}`)
      .send(result.buffer);
  }

  @Post()
  @HttpCode(201)
  upload(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = uploadSignatureSchema.parse(rawBody);
    return this.signatures.upload(ctx, body, {
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Get('me')
  listMine(@Req() req: AuthFastifyRequest) {
    return this.signatures.listMine(getAuthContext(req));
  }

  @Get()
  listSchool(@Req() req: AuthFastifyRequest) {
    return this.signatures.listForSchool(getAuthContext(req));
  }

  @Get(':signatureId/image')
  streamPrivateImage(
    @Param('signatureId') signatureId: string,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const { buffer, record } = this.signatures.getSignatureImageForStreaming(
      getAuthContext(req),
      parseUuid(signatureId, 'signature')
    );
    reply
      .header('Content-Type', 'image/png')
      .header('Cache-Control', 'private, no-store, max-age=0, must-revalidate')
      .header('Pragma', 'no-cache')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cross-Origin-Resource-Policy', 'same-origin')
      .header('X-Signature-Sha256', record.sha256Hex)
      .header('X-Signature-Status', record.status)
      .send(buffer);
  }

  @Post(':signatureId/revoke')
  @HttpCode(200)
  revokePost(
    @Param('signatureId') signatureId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = revokeSignatureSchema.parse(rawBody ?? {});
    return this.signatures.revoke(ctx, parseUuid(signatureId, 'signature'), body, {
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Delete(':signatureId')
  revokeDelete(
    @Param('signatureId') signatureId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = revokeSignatureSchema.parse(rawBody ?? {});
    return this.signatures.revoke(ctx, parseUuid(signatureId, 'signature'), body, {
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }
}
