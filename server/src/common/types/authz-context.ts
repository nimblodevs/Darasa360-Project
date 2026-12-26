import type { RequestAuthContext } from '../../../../shared/types.ts';

export type AuthzContext = RequestAuthContext;

export interface ResolveAuthContextInput {
  token: string;
  requestedTenantId: string | null;
  requestedSchoolId: string | null;
  requestedCampusId: string | null;
  requestedRoleKey?: string | null;
  correlationId: string;
  ip: string;
  userAgent: string | null;
}

export interface AuthContextResolver {
  resolveFromBearerToken(input: ResolveAuthContextInput): AuthzContext;
}

export const AUTH_CONTEXT_RESOLVER = Symbol('AUTH_CONTEXT_RESOLVER');
