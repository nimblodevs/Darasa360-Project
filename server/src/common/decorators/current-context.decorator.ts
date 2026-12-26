import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { getAuthContext, type AuthFastifyRequest } from '../utils/http.helpers.ts';

export const CurrentContext = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const req = ctx.switchToHttp().getRequest<AuthFastifyRequest>();
  return getAuthContext(req);
});
