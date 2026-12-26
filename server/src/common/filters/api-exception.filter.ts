import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { DbConstraintError } from '../../core/db.ts';
import { ApiError, formatErrorEnvelope } from '../../core/errors.ts';
import type { AuthFastifyRequest } from '../utils/http.helpers.ts';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(err: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<AuthFastifyRequest>();
    const reply = ctx.getResponse<FastifyReply>();
    const cid = req?.correlationId ?? 'unknown';

    if (err instanceof ApiError) {
      reply.code(err.statusCode).send(formatErrorEnvelope(err, cid));
      return;
    }

    if (err instanceof DbConstraintError) {
      reply
        .code(409)
        .send(formatErrorEnvelope(new ApiError(409, 'DB_CONSTRAINT_VIOLATION', err.message), cid));
      return;
    }

    if (
      err &&
      typeof err === 'object' &&
      'name' in err &&
      err.name === 'ZodError' &&
      'issues' in err
    ) {
      const issues = (err as { issues: Array<{ path: (string | number)[]; message: string }> }).issues;
      const msg = issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
      reply
        .code(400)
        .send(formatErrorEnvelope(new ApiError(400, 'VALIDATION_ERROR', msg, issues), cid));
      return;
    }

    if (err instanceof HttpException) {
      const status = err.getStatus();
      const response = err.getResponse();
      const message =
        typeof response === 'string'
          ? response
          : typeof response === 'object' && response && 'message' in response
          ? Array.isArray((response as { message: unknown }).message)
            ? (response as { message: string[] }).message.join('; ')
            : String((response as { message: unknown }).message)
          : err.message;
      const code = status === 404 ? 'NOT_FOUND' : status === 400 ? 'BAD_REQUEST' : `HTTP_${status}`;
      const finalMsg =
        status === 404 && typeof req?.url === 'string' && req.url.startsWith('/api')
          ? 'API endpoint not found.'
          : message;
      reply.code(status).send(formatErrorEnvelope(new ApiError(status, code, finalMsg), cid));
      return;
    }

    if (
      err &&
      typeof err === 'object' &&
      'statusCode' in err &&
      typeof (err as { statusCode?: unknown }).statusCode === 'number'
    ) {
      const status = (err as { statusCode: number }).statusCode;
      const message =
        'message' in err && typeof (err as { message?: unknown }).message === 'string'
          ? (err as { message: string }).message
          : 'Request error.';
      const code =
        status === 413
          ? 'PAYLOAD_TOO_LARGE'
          : status === 400
          ? 'BAD_REQUEST'
          : status === 404
          ? 'NOT_FOUND'
          : `HTTP_${status}`;
      reply.code(status).send(formatErrorEnvelope(new ApiError(status, code, message), cid));
      return;
    }

    this.logger.error({ err, correlationId: cid }, 'Unhandled API error');
    reply
      .code(500)
      .send(
        formatErrorEnvelope(
          new ApiError(500, 'INTERNAL_ERROR', 'An unexpected server error occurred.'),
          cid
        )
      );
  }
}
