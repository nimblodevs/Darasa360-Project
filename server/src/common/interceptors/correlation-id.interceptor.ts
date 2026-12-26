import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import type { Observable } from 'rxjs';
import type { AuthFastifyRequest } from '../utils/http.helpers.ts';

@Injectable()
export class CorrelationIdInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<AuthFastifyRequest>();
    const reply = context.switchToHttp().getResponse<FastifyReply>();
    if (req?.correlationId && reply?.raw && !reply.raw.headersSent) {
      reply.raw.setHeader('x-correlation-id', req.correlationId);
    }
    return next.handle();
  }
}
