import type { ScopeLevel } from '../../common/types/domain.ts';

export interface RoleRecord {
  id: string;
  key: string;
  name: string;
  description?: string | null;
  scopeDefault: ScopeLevel;
  isSystem: boolean;
  organizationId?: string | null;
  createdAt: string;
}

export interface RoleWithPermissions extends RoleRecord {
  permissions: string[];
  isCustomized?: boolean;
  assignedCount?: number;
}

export interface PermissionRecord {
  id: string;
  key: string;
  resource: string;
  action: string;
  description: string;
}

export const SYSTEM_PERMISSIONS: Array<{
  key: string;
  resource: string;
  action: string;
  description: string;
}> = [
  { key: 'platform.organizations.read', resource: 'platform', action: 'organizations.read', description: 'View all organizations across the platform' },
  { key: 'platform.organizations.manage', resource: 'platform', action: 'organizations.manage', description: 'Manage organization structure and platform-level governance' },
  { key: 'platform.roles.manage', resource: 'platform', action: 'roles.manage', description: 'Manage Platform Administrator role permissions' },
  { key: 'organization.read', resource: 'organization', action: 'read', description: 'View organization account details' },
  { key: 'organization.create', resource: 'organization', action: 'create', description: 'Create a new organization' },
  { key: 'school.read', resource: 'school', action: 'read', description: 'View schools within authorized scope' },
  { key: 'school.create', resource: 'school', action: 'create', description: 'Create schools under an organization' },
  { key: 'school.update', resource: 'school', action: 'update', description: 'Update school metadata and status' },
  { key: 'campus.read', resource: 'campus', action: 'read', description: 'View campuses within authorized scope' },
  { key: 'campus.create', resource: 'campus', action: 'create', description: 'Create additional campuses for multi-campus schools' },
  { key: 'campus.update', resource: 'campus', action: 'update', description: 'Update campus details' },
  { key: 'campus.deactivate', resource: 'campus', action: 'deactivate', description: 'Deactivate a campus with no active dependents' },
  { key: 'membership.read', resource: 'membership', action: 'read', description: 'View school and campus memberships' },
  { key: 'membership.create', resource: 'membership', action: 'create', description: 'Add users to a school or campus' },
  { key: 'membership.role.assign', resource: 'membership', action: 'role.assign', description: 'Assign or revoke roles on a membership' },
  { key: 'audit.read', resource: 'audit', action: 'read', description: 'Query scoped audit logs' },
  { key: 'student.read', resource: 'student', action: 'read', description: 'Read student and guardian records' },
  { key: 'student.create', resource: 'student', action: 'create', description: 'Enroll new students' },
  { key: 'student.update', resource: 'student', action: 'update', description: 'Update student profiles and guardians' },
  { key: 'student.delete', resource: 'student', action: 'delete', description: 'Archive (soft-delete) student records' },
  { key: 'application.read', resource: 'application', action: 'read', description: 'View student slot applications and workflow history' },
  { key: 'application.create', resource: 'application', action: 'create', description: 'Submit walk-in or staff-assisted student applications' },
  { key: 'application.review', resource: 'application', action: 'review', description: 'Screen, interview, waitlist, or recommend student applications' },
  { key: 'application.approve', resource: 'application', action: 'approve', description: 'Approve, reject, withdraw, or reassign branch for applications' },
  { key: 'application.enroll', resource: 'application', action: 'enroll', description: 'Convert approved applicants into enrolled students' },
  { key: 'application.self.read', resource: 'application', action: 'self.read', description: 'View own submitted applications and upload supporting documents' },
  { key: 'application.self.submit', resource: 'application', action: 'self.submit', description: 'Submit own student application through the Application Form' },
  { key: 'student.self.read', resource: 'student', action: 'self.read', description: 'View own enrolled student profile and documents' },
  { key: 'academic.read', resource: 'academic', action: 'read', description: 'View academic years, terms, curricula, classes, and subjects' },
  { key: 'academic.manage', resource: 'academic', action: 'manage', description: 'Configure academic years, terms, curricula, classes, subjects, and enrollments' },
  { key: 'staff.read', resource: 'staff', action: 'read', description: 'View staff directory and teacher assignments' },
  { key: 'staff.manage', resource: 'staff', action: 'manage', description: 'Manage staff profiles and assign teachers to classes and subjects' },
  { key: 'finance.read', resource: 'finance', action: 'read', description: 'Read finance & fee records (Phase 5 enforcement)' },
];

export const SYSTEM_ROLES: Array<{
  key: string;
  name: string;
  scopeDefault: ScopeLevel;
  permissionKeys: string[];
}> = [
  {
    key: 'platform_admin',
    name: 'Platform Administrator',
    scopeDefault: 'ORGANIZATION',
    permissionKeys: [
      'platform.organizations.read',
      'platform.organizations.manage',
      'platform.roles.manage',
      'organization.read',
      'organization.create',
      'school.read',
      'school.create',
      'school.update',
      'campus.read',
      'campus.create',
      'campus.update',
      'campus.deactivate',
      'membership.read',
      'membership.create',
      'membership.role.assign',
      'audit.read',
      'student.read',
      'student.create',
      'student.update',
      'student.delete',
      'application.read',
      'application.create',
      'application.review',
      'application.approve',
      'application.enroll',
      'academic.read',
      'academic.manage',
      'staff.read',
      'staff.manage',
      'finance.read',
    ],
  },
  {
    key: 'organization_admin',
    name: 'Organization Administrator',
    scopeDefault: 'ORGANIZATION',
    permissionKeys: [
      'organization.read',
      'organization.create',
      'school.read',
      'school.create',
      'school.update',
      'campus.read',
      'campus.create',
      'campus.update',
      'campus.deactivate',
      'membership.read',
      'membership.create',
      'membership.role.assign',
      'audit.read',
      'student.read',
      'student.create',
      'student.update',
      'student.delete',
      'application.read',
      'application.create',
      'application.review',
      'application.approve',
      'application.enroll',
      'academic.read',
      'academic.manage',
      'staff.read',
      'staff.manage',
    ],
  },
  {
    key: 'school_admin',
    name: 'School Administrator',
    scopeDefault: 'SCHOOL',
    permissionKeys: [
      'organization.read',
      'school.read',
      'school.update',
      'campus.read',
      'campus.create',
      'campus.update',
      'campus.deactivate',
      'membership.read',
      'membership.create',
      'membership.role.assign',
      'audit.read',
      'student.read',
      'student.create',
      'student.update',
      'student.delete',
      'application.read',
      'application.create',
      'application.review',
      'application.approve',
      'application.enroll',
      'academic.read',
      'academic.manage',
      'staff.read',
      'staff.manage',
    ],
  },
  {
    key: 'campus_admin',
    name: 'Campus Administrator',
    scopeDefault: 'CAMPUS',
    permissionKeys: [
      'school.read',
      'campus.read',
      'campus.update',
      'membership.read',
      'membership.create',
      'audit.read',
      'student.read',
      'student.create',
      'student.update',
      'application.read',
      'application.create',
      'application.review',
      'application.enroll',
      'academic.read',
      'academic.manage',
      'staff.read',
      'staff.manage',
    ],
  },
  {
    key: 'teacher',
    name: 'Teacher',
    scopeDefault: 'CAMPUS',
    permissionKeys: ['school.read', 'campus.read', 'student.read', 'application.read', 'academic.read', 'staff.read'],
  },
  {
    key: 'bursar',
    name: 'Bursar',
    scopeDefault: 'CAMPUS',
    permissionKeys: ['school.read', 'campus.read', 'academic.read', 'finance.read'],
  },
  {
    key: 'auditor',
    name: 'Auditor',
    scopeDefault: 'SCHOOL',
    permissionKeys: ['organization.read', 'school.read', 'campus.read', 'membership.read', 'academic.read', 'staff.read', 'audit.read'],
  },
  {
    key: 'user',
    name: 'User',
    scopeDefault: 'SCHOOL',
    permissionKeys: ['application.self.read', 'application.self.submit'],
  },
  {
    key: 'student',
    name: 'Student',
    scopeDefault: 'SCHOOL',
    permissionKeys: ['student.self.read'],
  },
];

