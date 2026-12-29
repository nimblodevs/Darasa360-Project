import type { PermissionRecord, RoleRecord, RoleWithPermissions } from './rbac.types.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { generateUuid } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import type { AuditService } from '../audit/index.ts';

export const LOCKED_ORGANIZATION_ADMIN_PERMISSIONS = [
  'organization.read',
  'membership.read',
  'membership.role.assign',
  'rbac.read',
  'rbac.manage',
  'audit.read',
] as const;

export const LOCKED_PLATFORM_ADMIN_PERMISSIONS = [
  'platform.organizations.read',
  'platform.organizations.manage',
  'platform.roles.manage',
  'organization.read',
  'membership.read',
  'membership.role.assign',
  'rbac.read',
  'rbac.manage',
  'audit.read',
] as const;

export class RbacService {
  constructor(
    private readonly db: DarasaDatabase,
    private readonly audit: AuditService
  ) {}

  private getDefaultPermissionKeysForRole(roleId: string): string[] {
    const permsById = new Map(this.db.tables.permissions.map((p) => [p.id, p.key]));
    return this.db.tables.rolePermissions
      .filter((rp) => rp.roleId === roleId)
      .map((rp) => permsById.get(rp.permissionId))
      .filter((k): k is string => Boolean(k))
      .sort();
  }

  public getEffectivePermissionKeys(role: RoleRecord, organizationId?: string | null): {
    permissions: string[];
    isCustomized: boolean;
  } {
    if (organizationId) {
      const override = this.db.tables.organizationRolePermissionOverrides.find(
        (o) => o.organizationId === organizationId && o.roleId === role.id
      );
      if (override) {
        return { permissions: override.permissionKeys.slice().sort(), isCustomized: true };
      }
    }
    return {
      permissions: this.getDefaultPermissionKeysForRole(role.id),
      isCustomized: false,
    };
  }

  public listRoles(organizationId?: string | null): RoleWithPermissions[] {
    const organizationMembershipIds = organizationId
      ? new Set(
          this.db.tables.schoolMemberships
            .filter((m) => m.organizationId === organizationId && m.deletedAt === null)
            .map((m) => m.id)
        )
      : null;

    return this.db.tables.roles
      .filter((role) => role.organizationId == null || (organizationId != null && role.organizationId === organizationId))
      .map((role) => {
        const { permissions, isCustomized } = this.getEffectivePermissionKeys(role, organizationId);
        const assignedCount = organizationMembershipIds
          ? this.db.tables.membershipRoles.filter(
              (mr) => mr.roleId === role.id && organizationMembershipIds.has(mr.schoolMembershipId)
            ).length
          : 0;
        return {
          ...role,
          permissions,
          isCustomized,
          assignedCount,
        };
      });
  }

  public listPermissions(): PermissionRecord[] {
    return this.db.tables.permissions.slice();
  }

  public getRoleByKey(key: string, organizationId?: string | null): RoleRecord | null {
    if (organizationId) {
      const custom = this.db.tables.roles.find((r) => r.key === key && r.organizationId === organizationId);
      if (custom) return custom;
    }
    return this.db.tables.roles.find((r) => r.key === key && r.organizationId == null) ?? null;
  }

  public getRoleById(id: string): RoleRecord | null {
    return this.db.tables.roles.find((r) => r.id === id) ?? null;
  }

  public getRoleScoped(id: string, organizationId: string): RoleWithPermissions | null {
    const role = this.db.tables.roles.find(
      (r) => r.id === id && (r.organizationId == null || r.organizationId === organizationId)
    );
    if (!role) return null;
    const { permissions, isCustomized } = this.getEffectivePermissionKeys(role, organizationId);
    const organizationMembershipIds = new Set(
      this.db.tables.schoolMemberships
        .filter((m) => m.organizationId === organizationId && m.deletedAt === null)
        .map((m) => m.id)
    );
    const assignedCount = this.db.tables.membershipRoles.filter(
      (mr) => mr.roleId === role.id && organizationMembershipIds.has(mr.schoolMembershipId)
    ).length;
    return { ...role, permissions, isCustomized, assignedCount };
  }

  public getPermissionsForRoleKeys(roleKeys: string[], organizationId?: string | null): string[] {
    const keySet = new Set(roleKeys);
    const roles = this.db.tables.roles.filter(
      (r) => keySet.has(r.key) && (r.organizationId == null || (organizationId != null && r.organizationId === organizationId))
    );
    const out = new Set<string>();
    for (const role of roles) {
      const { permissions } = this.getEffectivePermissionKeys(role, organizationId);
      for (const permKey of permissions) out.add(permKey);
    }
    return Array.from(out).sort();
  }

  public getRolesForMembership(schoolMembershipId: string): RoleRecord[] {
    const assignedIds = new Set(
      this.db.tables.membershipRoles
        .filter((mr) => mr.schoolMembershipId === schoolMembershipId)
        .map((mr) => mr.roleId)
    );
    return this.db.tables.roles.filter((r) => assignedIds.has(r.id));
  }

  private validatePermissionKeys(permissionKeys: string[]): PermissionRecord[] {
    const permByKey = new Map(this.db.tables.permissions.map((p) => [p.key, p]));
    const resolved: PermissionRecord[] = [];
    const invalid: string[] = [];
    for (const key of Array.from(new Set(permissionKeys))) {
      const perm = permByKey.get(key);
      if (!perm) invalid.push(key);
      else resolved.push(perm);
    }
    if (invalid.length > 0) {
      throw new ApiError(
        400,
        'INVALID_PERMISSION',
        `Unknown permission key(s): ${invalid.join(', ')}`
      );
    }
    return resolved;
  }

  public createCustomRole(input: {
    organizationId: string;
    name: string;
    key?: string;
    description?: string | null;
    scopeDefault: 'SCHOOL' | 'CAMPUS';
    permissionKeys: string[];
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): RoleWithPermissions {
    const rawKey =
      input.key?.trim().toLowerCase() ||
      input.name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 48);

    if (!rawKey || rawKey.length < 2) {
      throw new ApiError(400, 'INVALID_ROLE_KEY', 'Role key must contain at least 2 characters.');
    }

    const perms = this.validatePermissionKeys(input.permissionKeys);
    const now = new Date().toISOString();

    const created = this.db.insertRole(
      {
        id: generateUuid(),
        key: rawKey,
        name: input.name.trim(),
        description: input.description?.trim() || null,
        scopeDefault: input.scopeDefault,
        isSystem: false,
        organizationId: input.organizationId,
        createdAt: now,
      },
      perms.map((p) => p.id)
    );

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: null,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'role.created',
      entityType: 'role',
      entityId: created.id,
      metadata: {
        roleKey: created.key,
        roleName: created.name,
        scopeDefault: created.scopeDefault,
        permissionCount: perms.length,
      },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return {
      ...created,
      permissions: perms.map((p) => p.key).sort(),
      isCustomized: false,
      assignedCount: 0,
    };
  }

  public updateCustomRole(input: {
    organizationId: string;
    roleId: string;
    patch: {
      name?: string;
      description?: string | null;
      scopeDefault?: 'SCHOOL' | 'CAMPUS';
    };
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): RoleWithPermissions {
    const existing = this.getRoleById(input.roleId);
    if (!existing || (existing.organizationId != null && existing.organizationId !== input.organizationId)) {
      throw new ApiError(404, 'ROLE_NOT_FOUND', 'Role not found in this organization.');
    }
    if (existing.isSystem) {
      throw new ApiError(
        400,
        'SYSTEM_ROLE_LOCKED',
        'System role metadata cannot be edited. Duplicate it as a custom role instead.'
      );
    }

    const updated = this.db.updateRole(input.roleId, input.organizationId, {
      ...(input.patch.name !== undefined ? { name: input.patch.name.trim() } : {}),
      ...(input.patch.description !== undefined
        ? { description: input.patch.description?.trim() || null }
        : {}),
      ...(input.patch.scopeDefault !== undefined ? { scopeDefault: input.patch.scopeDefault } : {}),
    });
    if (!updated) {
      throw new ApiError(404, 'ROLE_NOT_FOUND', 'Custom role not found.');
    }

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: null,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'role.updated',
      entityType: 'role',
      entityId: updated.id,
      metadata: {
        roleKey: updated.key,
        updatedFields: Object.keys(input.patch),
      },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return this.getRoleScoped(updated.id, input.organizationId)!;
  }

  public deleteCustomRole(input: {
    organizationId: string;
    roleId: string;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): { removedAssignments: number } {
    const existing = this.getRoleById(input.roleId);
    if (!existing || (existing.organizationId != null && existing.organizationId !== input.organizationId)) {
      throw new ApiError(404, 'ROLE_NOT_FOUND', 'Role not found in this organization.');
    }
    if (existing.isSystem) {
      throw new ApiError(400, 'SYSTEM_ROLE_LOCKED', 'System roles cannot be deleted.');
    }

    const organizationMembershipIds = new Set(
      this.db.tables.schoolMemberships
        .filter((m) => m.organizationId === input.organizationId && m.deletedAt === null)
        .map((m) => m.id)
    );
    const removedAssignments = this.db.tables.membershipRoles.filter(
      (mr) => mr.roleId === existing.id && organizationMembershipIds.has(mr.schoolMembershipId)
    ).length;

    const deleted = this.db.deleteRole(existing.id, input.organizationId);
    if (!deleted) {
      throw new ApiError(404, 'ROLE_NOT_FOUND', 'Custom role not found.');
    }

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: null,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'role.deleted',
      entityType: 'role',
      entityId: existing.id,
      metadata: { roleKey: existing.key, roleName: existing.name, removedAssignments },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return { removedAssignments };
  }

  public updateRolePermissions(input: {
    organizationId: string;
    roleId: string;
    permissionKeys: string[];
    actorIsOrganizationScope: boolean;
    actorIsPlatformAdmin?: boolean;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): RoleWithPermissions {
    const role = this.getRoleById(input.roleId);
    if (!role || (role.organizationId != null && role.organizationId !== input.organizationId)) {
      throw new ApiError(404, 'ROLE_NOT_FOUND', 'Role not found in this organization.');
    }

    if (role.key === 'platform_admin' && !input.actorIsPlatformAdmin) {
      throw new ApiError(
        403,
        'PLATFORM_ADMIN_REQUIRED',
        'Only platform administrators can modify Platform Administrator permissions.'
      );
    }

    if (role.key === 'organization_admin' && !input.actorIsOrganizationScope && !input.actorIsPlatformAdmin) {
      throw new ApiError(
        403,
        'FORBIDDEN_SCOPE',
        'Only organization administrators can modify Organization Administrator permissions.'
      );
    }

    const validated = this.validatePermissionKeys(input.permissionKeys);
    const nextKeys = new Set(validated.map((p) => p.key));

    if (role.key === 'platform_admin') {
      const missing = LOCKED_PLATFORM_ADMIN_PERMISSIONS.filter((k) => !nextKeys.has(k));
      if (missing.length > 0) {
        throw new ApiError(
          400,
          'LOCKED_PERMISSIONS',
          `Cannot remove core Platform Administrator permissions: ${missing.join(', ')}`
        );
      }
    }

    if (role.key === 'organization_admin') {
      const missing = LOCKED_ORGANIZATION_ADMIN_PERMISSIONS.filter((k) => !nextKeys.has(k));
      if (missing.length > 0) {
        throw new ApiError(
          400,
          'LOCKED_PERMISSIONS',
          `Cannot remove core Organization Administrator permissions: ${missing.join(', ')}`
        );
      }
    }

    const prev = this.getEffectivePermissionKeys(role, input.organizationId).permissions;
    const prevSet = new Set(prev);
    const added = Array.from(nextKeys).filter((k) => !prevSet.has(k)).sort();
    const removed = prev.filter((k) => !nextKeys.has(k)).sort();

    if (role.isSystem) {
      const defaultKeys = this.getDefaultPermissionKeysForRole(role.id);
      const sortedNext = Array.from(nextKeys).sort();
      const matchesDefault =
        defaultKeys.length === sortedNext.length &&
        defaultKeys.every((k, idx) => k === sortedNext[idx]);

      if (matchesDefault) {
        this.db.deleteOrganizationRolePermissionOverride(input.organizationId, role.id);
      } else {
        this.db.upsertOrganizationRolePermissionOverride(input.organizationId, role.id, sortedNext);
      }
    } else {
      this.db.setRolePermissionsDirect(
        role.id,
        validated.map((p) => p.id)
      );
    }

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: null,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'role.permissions.updated',
      entityType: 'role',
      entityId: role.id,
      metadata: {
        roleKey: role.key,
        added,
        removed,
        totalPermissions: nextKeys.size,
      },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return this.getRoleScoped(role.id, input.organizationId)!;
  }

  public resetRolePermissions(input: {
    organizationId: string;
    roleId: string;
    actorIsOrganizationScope: boolean;
    actorIsPlatformAdmin?: boolean;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): RoleWithPermissions {
    const role = this.getRoleById(input.roleId);
    if (!role || (role.organizationId != null && role.organizationId !== input.organizationId)) {
      throw new ApiError(404, 'ROLE_NOT_FOUND', 'Role not found in this organization.');
    }
    if (!role.isSystem) {
      throw new ApiError(400, 'NOT_SYSTEM_ROLE', 'Only system roles have default permissions to reset.');
    }
    if (role.key === 'platform_admin' && !input.actorIsPlatformAdmin) {
      throw new ApiError(
        403,
        'PLATFORM_ADMIN_REQUIRED',
        'Only platform administrators can reset Platform Administrator permissions.'
      );
    }
    if (role.key === 'organization_admin' && !input.actorIsOrganizationScope && !input.actorIsPlatformAdmin) {
      throw new ApiError(
        403,
        'FORBIDDEN_SCOPE',
        'Only organization administrators can reset Organization Administrator permissions.'
      );
    }

    this.db.deleteOrganizationRolePermissionOverride(input.organizationId, role.id);

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: null,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'role.permissions.reset',
      entityType: 'role',
      entityId: role.id,
      metadata: { roleKey: role.key },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return this.getRoleScoped(role.id, input.organizationId)!;
  }

  public assignRole(input: {
    schoolMembershipId: string;
    roleId?: string;
    roleKey?: string;
    organizationId: string;
    schoolId: string;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): RoleRecord {
    const role = input.roleId
      ? this.getRoleById(input.roleId)
      : input.roleKey
      ? this.getRoleByKey(input.roleKey, input.organizationId)
      : null;

    if (!role || (role.organizationId != null && role.organizationId !== input.organizationId)) {
      throw new ApiError(404, 'ROLE_NOT_FOUND', 'Requested role does not exist in this organization.');
    }

    const exists = this.db.tables.membershipRoles.some(
      (mr) => mr.schoolMembershipId === input.schoolMembershipId && mr.roleId === role.id
    );
    if (!exists) {
      this.db.insertMembershipRole({
        id: generateUuid(),
        schoolMembershipId: input.schoolMembershipId,
        roleId: role.id,
        grantedBy: input.actorUserId,
        grantedAt: new Date().toISOString(),
      });
    }

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'membership.role.assigned',
      entityType: 'membership_role',
      entityId: `${input.schoolMembershipId}:${role.id}`,
      metadata: { roleKey: role.key, roleName: role.name },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return role;
  }

  public removeRole(input: {
    schoolMembershipId: string;
    roleId: string;
    organizationId: string;
    schoolId: string;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): void {
    const role = this.getRoleById(input.roleId);
    const removed = this.db.deleteMembershipRole(input.schoolMembershipId, input.roleId);
    if (!removed) {
      throw new ApiError(404, 'ROLE_ASSIGNMENT_NOT_FOUND', 'Role is not assigned to this membership.');
    }

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'membership.role.removed',
      entityType: 'membership_role',
      entityId: `${input.schoolMembershipId}:${input.roleId}`,
      metadata: { roleKey: role?.key ?? input.roleId },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });
  }

  public hasPermission(userPermissions: string[], required: string): boolean {
    return userPermissions.includes(required);
  }
}
