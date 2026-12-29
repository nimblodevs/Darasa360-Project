import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AuthorizedContext, RequestAuthContext } from '../types/authz-context.ts';
import { ApiError } from '../../core/errors.ts';
import type { SlidingWindowRateLimiter } from '../../core/rateLimiter.ts';

export type AuthFastifyRequest = FastifyRequest & {
  requestId: string;
  authContext?: RequestAuthContext;
};

export interface SchoolAccessAsserter {
  assertSchoolAccess(ctx: RequestAuthContext, schoolId: string): { organizationId: string };
}

export interface AuthorizedContextsReader {
  getAuthorizedContextsForUser(userId: string): AuthorizedContext[];
}

export function getHeader(req: FastifyRequest, name: string): string | undefined {
  const val = req.headers[name.toLowerCase()];
  if (Array.isArray(val)) return val[0];
  return typeof val === 'string' ? val : undefined;
}

export function getClientIp(req: FastifyRequest): string {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function getRequestBaseUrl(req: FastifyRequest): string | null {
  const origin = getHeader(req, 'origin');
  if (origin) {
    try {
      const parsed = new URL(origin);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // fall through
    }
  }
  const forwardedProto = getHeader(req, 'x-forwarded-proto')?.split(',')[0]?.trim();
  const forwardedHost = getHeader(req, 'x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || getHeader(req, 'host');
  if (!host) return null;
  const proto = forwardedProto === 'https' || forwardedProto === 'http' ? forwardedProto : 'http';
  try {
    const parsed = new URL(`${proto}://${host}`);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
  } catch {
    return null;
  }
  return null;
}

export function getAuthContext(req: AuthFastifyRequest): RequestAuthContext {
  if (!req.authContext) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Authentication required.');
  }
  return req.authContext;
}

export function applyRateLimit(
  limiter: SlidingWindowRateLimiter,
  key: string,
  reply: FastifyReply
): void {
  const decision = limiter.check(key);
  reply.header('X-RateLimit-Limit', String(decision.limit));
  reply.header('X-RateLimit-Remaining', String(decision.remaining));
  if (!decision.allowed) {
    reply.header('Retry-After', String(decision.retryAfterSeconds));
    throw new ApiError(
      429,
      'RATE_LIMITED',
      `Too many requests. Please wait ${decision.retryAfterSeconds} seconds and try again.`
    );
  }
}

export function parseContextHeader(req: FastifyRequest): {
  organizationId: string | null;
  schoolId: string | null;
  campusId: string | null;
} {
  const raw = getHeader(req, 'x-darasa-context');
  if (!raw) return { organizationId: null, schoolId: null, campusId: null };
  const [organizationId, schoolId, campusId] = raw.split('|').map((v) => v.trim() || null);
  return { organizationId: organizationId || null, schoolId: schoolId || null, campusId: campusId || null };
}

export function parseActiveRoleHeader(req: FastifyRequest): string | null {
  const raw = getHeader(req, 'x-darasa-active-role');
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if (!/^[a-z0-9_-]{2,64}$/.test(normalized)) return null;
  return normalized;
}

export function resolveSchoolScopeAndPermission(
  ctx: RequestAuthContext,
  schoolId: string,
  permission: string | string[],
  authz: SchoolAccessAsserter,
  memberships: AuthorizedContextsReader
): { organizationId: string; allowedCampusIds: string[] | null } {
  const { organizationId } = authz.assertSchoolAccess(ctx, schoolId);
  const requiredList = Array.isArray(permission) ? permission : [permission];
  const hasRequired = (perms: string[]) => requiredList.some((p) => perms.includes(p));

  if (ctx.isPlatformAdmin || ctx.isDevRoleOverride) {
    if (!hasRequired(ctx.permissions)) {
      throw new ApiError(403, 'FORBIDDEN_PERMISSION', `Missing required permission: ${requiredList[0]}`);
    }
    const hasSchoolWide = ctx.isPlatformAdmin || ctx.scope === 'ORGANIZATION' || ctx.scope === 'SCHOOL';
    const allowedCampusIds = hasSchoolWide
      ? null
      : ctx.campusId
        ? [ctx.campusId]
        : [];
    return { organizationId, allowedCampusIds };
  }
  const matchingContexts = memberships
    .getAuthorizedContextsForUser(ctx.userId)
    .filter(
      (c) =>
        c.organizationId === organizationId &&
        (c.scope === 'ORGANIZATION' || c.schoolId === schoolId)
    );
  const permitted = matchingContexts.filter((c) => hasRequired(c.permissions));
  if (permitted.length === 0) {
    throw new ApiError(403, 'FORBIDDEN_PERMISSION', `Missing required permission: ${requiredList[0]}`);
  }
  const hasSchoolWide = permitted.some(
    (c) => c.scope === 'ORGANIZATION' || (c.scope === 'SCHOOL' && c.schoolId === schoolId)
  );
  const allowedCampusIds = hasSchoolWide
    ? null
    : permitted
        .filter((c) => c.schoolId === schoolId && c.campusId)
        .map((c) => c.campusId!);
  return { organizationId, allowedCampusIds };
}

export type ArchiveScope = 'active' | 'archived' | 'all';

export function parseArchiveScope(raw: unknown): ArchiveScope {
  if (raw === 'archived' || raw === 'all' || raw === 'active') return raw;
  return 'active';
}

export function canViewArchivedRecords(
  ctx: RequestAuthContext,
  organizationId: string,
  memberships: AuthorizedContextsReader
): boolean {
  if (ctx.isPlatformAdmin) return true;
  if (ctx.isDevRoleOverride) {
    return (
      ctx.organizationId === organizationId &&
      (ctx.permissions.includes('student.archive.read') ||
        ctx.permissions.includes('student.restore'))
    );
  }
  return memberships
    .getAuthorizedContextsForUser(ctx.userId)
    .some(
      (c) =>
        c.organizationId === organizationId &&
        (c.permissions.includes('student.archive.read') ||
          c.permissions.includes('student.restore'))
    );
}

export function canRestoreArchivedRecords(
  ctx: RequestAuthContext,
  organizationId: string,
  memberships: AuthorizedContextsReader
): boolean {
  if (ctx.isPlatformAdmin) return true;
  if (ctx.isDevRoleOverride) {
    return (
      ctx.organizationId === organizationId &&
      ctx.permissions.includes('student.restore')
    );
  }
  return memberships
    .getAuthorizedContextsForUser(ctx.userId)
    .some(
      (c) =>
        c.organizationId === organizationId &&
        c.permissions.includes('student.restore')
    );
}

