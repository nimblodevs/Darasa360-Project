import type { OperatingModel, ScopeLevel } from './domain.ts';

export interface AuthorizedContext {
  key: string;
  scope: ScopeLevel;
  organizationId: string;
  organizationName: string;
  schoolId: string | null;
  schoolName: string | null;
  schoolCode: string | null;
  operatingModel: OperatingModel | null;
  campusId: string | null;
  campusName: string | null;
  campusCode: string | null;
  isDefaultCampus: boolean;
  roleKeys: string[];
  permissions: string[];
}

export interface RequestAuthContext {
  userId: string;
  sessionId: string;
  email: string;
  fullName: string;
  twoFactorEnabled: boolean;
  isPlatformAdmin?: boolean;
  isPlatformAdminAccount?: boolean;
  isDevRoleOverride?: boolean;
  mustChangePassword?: boolean;
  organizationId: string | null;
  schoolId: string | null;
  campusId: string | null;
  scope: ScopeLevel | null;
  roleKeys: string[];
  permissions: string[];
  authorizedCampusIds: string[];
  authorizedSchoolIds: string[];
  requestId: string;
  ip: string | null;
  userAgent: string | null;
}

export type AuthzContext = RequestAuthContext;

export interface ResolveAuthContextInput {
  token: string;
  requestedOrganizationId: string | null;
  requestedSchoolId: string | null;
  requestedCampusId: string | null;
  requestedRoleKey?: string | null;
  requestId: string;
  ip: string;
  userAgent: string | null;
}

export interface AuthContextResolver {
  resolveFromBearerToken(input: ResolveAuthContextInput): AuthzContext;
}

export const AUTH_CONTEXT_RESOLVER = Symbol('AUTH_CONTEXT_RESOLVER');
