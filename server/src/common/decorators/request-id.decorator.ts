import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthFastifyRequest } from '../utils/http.helpers.ts';

export const RequestId = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const req = ctx.switchToHttp().getRequest<AuthFastifyRequest>();
  return req.requestId ?? 'unknown';
});
