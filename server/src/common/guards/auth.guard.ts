import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { ApiError } from '../errors/app-error.ts';
import {
  AUTH_CONTEXT_RESOLVER,
  type AuthContextResolver,
} from '../types/authz-context.ts';
import {
  getClientIp,
  getHeader,
  parseActiveRoleHeader,
  parseContextHeader,
  type AuthFastifyRequest,
} from '../utils/http.helpers.ts';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    @Inject(AUTH_CONTEXT_RESOLVER) private readonly resolver: AuthContextResolver
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AuthFastifyRequest>();
    const header = getHeader(req, 'authorization');
    if (!header || !header.startsWith('Bearer ')) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Authentication required.');
    }
    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Missing bearer token.');
    }

    const requested = parseContextHeader(req);
    const requestedRoleKey = parseActiveRoleHeader(req);
    req.authContext = this.resolver.resolveFromBearerToken({
      token,
      requestedTenantId: requested.tenantId,
      requestedSchoolId: requested.schoolId,
      requestedCampusId: requested.campusId,
      requestedRoleKey,
      correlationId: req.correlationId ?? 'unknown',
      ip: getClientIp(req),
      userAgent: getHeader(req, 'user-agent') ?? null,
    });
    return true;
  }
}
