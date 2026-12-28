import type { RecordStatus } from '../../common/types/domain.ts';
import type { MembershipSummary } from '../memberships/index.ts';
import type { CampusRecord, SchoolRecord } from '../organizations/index.ts';
import type { RoleWithPermissions } from '../rbac/index.ts';

export interface PlatformMembershipSummary extends MembershipSummary {
  organizationName: string;
  organizationSlug: string;
  schoolName: string;
  schoolCode: string;
}

export interface PlatformOrganizationMembershipItem {
  id: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  status: RecordStatus;
  createdAt: string;
}

export interface PlatformUserSummary {
  id: string;
  userCode?: string | null;
  email: string;
  fullName: string;
  avatarUrl?: string | null;
  status: RecordStatus;
  roleKey?: string | null;
  isPlatformAdmin: boolean;
  mustChangePassword?: boolean;
  emailVerified: boolean;
  emailVerifiedAt?: string | null;
  twoFactorEnabled: boolean;
  twoFactorMethod?: 'TOTP' | 'EMAIL_OTP' | null;
  organizationMemberships: PlatformOrganizationMembershipItem[];
  schoolMemberships: PlatformMembershipSummary[];
  createdAt: string;
  updatedAt: string;
}

export interface PlatformOverviewStats {
  organizations: number;
  schools: number;
  branches: number;
  activeBranches: number;
  suspendedBranches: number;
  inactiveBranches: number;
  users: number;
  activeUsers: number;
  staff: number;
  students: number;
  roles: number;
  permissions: number;
  memberships: number;
}

export interface PlatformSchoolItem extends SchoolRecord {
  organizationName: string;
  organizationSlug: string;
  campusCount: number;
}

export interface PlatformBranchItem extends CampusRecord {
  organizationName: string;
  organizationSlug: string;
  schoolName: string;
  schoolCode: string;
}

export interface PlatformRoleItem extends RoleWithPermissions {
  organizationName?: string | null;
}
