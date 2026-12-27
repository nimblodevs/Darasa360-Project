import type { PermissionRecord, RoleRecord, RoleWithPermissions } from '../../../../../shared/types.ts';
import type { DarasaDatabase } from '../../../core/db.ts';
import { generateUuid } from '../../../core/crypto.ts';
import { ApiError } from '../../../core/errors.ts';
import type { AuditService } from '../../audit/public.ts';

export const LOCKED_TENANT_ADMIN_PERMISSIONS = [
  'tenant.read',
  'membership.read',
  'membership.role.assign',
  'audit.read',
] as const;

export const LOCKED_PLATFORM_ADMIN_PERMISSIONS = [
  'platform.tenants.read',
  'platform.tenants.manage',
  'platform.roles.manage',
  'tenant.read',
  'membership.read',
  'membership.role.assign',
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

  public getEffectivePermissionKeys(role: RoleRecord, tenantId?: string | null): {
    permissions: string[];
    isCustomized: boolean;
  } {
    if (tenantId) {
      const override = this.db.tables.tenantRolePermissionOverrides.find(
        (o) => o.tenantId === tenantId && o.roleId === role.id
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

  public listRoles(tenantId?: string | null): RoleWithPermissions[] {
    const tenantMembershipIds = tenantId
      ? new Set(
          this.db.tables.schoolMemberships
            .filter((m) => m.tenantId === tenantId && m.deletedAt === null)
            .map((m) => m.id)
        )
      : null;

    return this.db.tables.roles
      .filter((role) => role.tenantId == null || (tenantId != null && role.tenantId === tenantId))
      .map((role) => {
        const { permissions, isCustomized } = this.getEffectivePermissionKeys(role, tenantId);
        const assignedCount = tenantMembershipIds
          ? this.db.tables.membershipRoles.filter(
              (mr) => mr.roleId === role.id && tenantMembershipIds.has(mr.schoolMembershipId)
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

  public getRoleByKey(key: string, tenantId?: string | null): RoleRecord | null {
    if (tenantId) {
      const custom = this.db.tables.roles.find((r) => r.key === key && r.tenantId === tenantId);
      if (custom) return custom;
    }
    return this.db.tables.roles.find((r) => r.key === key && r.tenantId == null) ?? null;
  }

  public getRoleById(id: string): RoleRecord | null {
    return this.db.tables.roles.find((r) => r.id === id) ?? null;
  }

  public getRoleScoped(id: string, tenantId: string): RoleWithPermissions | null {
    const role = this.db.tables.roles.find(
      (r) => r.id === id && (r.tenantId == null || r.tenantId === tenantId)
    );
    if (!role) return null;
    const { permissions, isCustomized } = this.getEffectivePermissionKeys(role, tenantId);
    const tenantMembershipIds = new Set(
      this.db.tables.schoolMemberships
        .filter((m) => m.tenantId === tenantId && m.deletedAt === null)
        .map((m) => m.id)
    );
    const assignedCount = this.db.tables.membershipRoles.filter(
      (mr) => mr.roleId === role.id && tenantMembershipIds.has(mr.schoolMembershipId)
    ).length;
    return { ...role, permissions, isCustomized, assignedCount };
  }

  public getPermissionsForRoleKeys(roleKeys: string[], tenantId?: string | null): string[] {
    const keySet = new Set(roleKeys);
    const roles = this.db.tables.roles.filter(
      (r) => keySet.has(r.key) && (r.tenantId == null || (tenantId != null && r.tenantId === tenantId))
    );
    const out = new Set<string>();
    for (const role of roles) {
      const { permissions } = this.getEffectivePermissionKeys(role, tenantId);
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
    tenantId: string;
    name: string;
    key?: string;
    description?: string | null;
    scopeDefault: 'SCHOOL' | 'CAMPUS';
    permissionKeys: string[];
    actorUserId: string;
    correlationId: string;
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
        tenantId: input.tenantId,
        createdAt: now,
      },
      perms.map((p) => p.id)
    );

    this.audit.record({
      tenantId: input.tenantId,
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
      correlationId: input.correlationId,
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
    tenantId: string;
    roleId: string;
    patch: {
      name?: string;
      description?: string | null;
      scopeDefault?: 'SCHOOL' | 'CAMPUS';
    };
    actorUserId: string;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): RoleWithPermissions {
    const existing = this.getRoleById(input.roleId);
    if (!existing || (existing.tenantId != null && existing.tenantId !== input.tenantId)) {
      throw new ApiError(404, 'ROLE_NOT_FOUND', 'Role not found in this organization.');
    }
    if (existing.isSystem) {
      throw new ApiError(
        400,
        'SYSTEM_ROLE_LOCKED',
        'System role metadata cannot be edited. Duplicate it as a custom role instead.'
      );
    }

    const updated = this.db.updateRole(input.roleId, input.tenantId, {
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
      tenantId: input.tenantId,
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
      correlationId: input.correlationId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return this.getRoleScoped(updated.id, input.tenantId)!;
  }

  public deleteCustomRole(input: {
    tenantId: string;
    roleId: string;
    actorUserId: string;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): { removedAssignments: number } {
    const existing = this.getRoleById(input.roleId);
    if (!existing || (existing.tenantId != null && existing.tenantId !== input.tenantId)) {
      throw new ApiError(404, 'ROLE_NOT_FOUND', 'Role not found in this organization.');
    }
    if (existing.isSystem) {
      throw new ApiError(400, 'SYSTEM_ROLE_LOCKED', 'System roles cannot be deleted.');
    }

    const tenantMembershipIds = new Set(
      this.db.tables.schoolMemberships
        .filter((m) => m.tenantId === input.tenantId && m.deletedAt === null)
        .map((m) => m.id)
    );
    const removedAssignments = this.db.tables.membershipRoles.filter(
      (mr) => mr.roleId === existing.id && tenantMembershipIds.has(mr.schoolMembershipId)
    ).length;

    const deleted = this.db.deleteRole(existing.id, input.tenantId);
    if (!deleted) {
      throw new ApiError(404, 'ROLE_NOT_FOUND', 'Custom role not found.');
    }

    this.audit.record({
      tenantId: input.tenantId,
      schoolId: null,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'role.deleted',
      entityType: 'role',
      entityId: existing.id,
      metadata: { roleKey: existing.key, roleName: existing.name, removedAssignments },
      correlationId: input.correlationId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return { removedAssignments };
  }

  public updateRolePermissions(input: {
    tenantId: string;
    roleId: string;
    permissionKeys: string[];
    actorIsTenantScope: boolean;
    actorIsPlatformAdmin?: boolean;
    actorUserId: string;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): RoleWithPermissions {
    const role = this.getRoleById(input.roleId);
    if (!role || (role.tenantId != null && role.tenantId !== input.tenantId)) {
      throw new ApiError(404, 'ROLE_NOT_FOUND', 'Role not found in this organization.');
    }

    if (role.key === 'platform_admin' && !input.actorIsPlatformAdmin) {
      throw new ApiError(
        403,
        'PLATFORM_ADMIN_REQUIRED',
        'Only platform administrators can modify Platform Administrator permissions.'
      );
    }

    if (role.key === 'tenant_admin' && !input.actorIsTenantScope && !input.actorIsPlatformAdmin) {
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

    if (role.key === 'tenant_admin') {
      const missing = LOCKED_TENANT_ADMIN_PERMISSIONS.filter((k) => !nextKeys.has(k));
      if (missing.length > 0) {
        throw new ApiError(
          400,
          'LOCKED_PERMISSIONS',
          `Cannot remove core Organization Administrator permissions: ${missing.join(', ')}`
        );
      }
    }

    const prev = this.getEffectivePermissionKeys(role, input.tenantId).permissions;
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
        this.db.deleteTenantRolePermissionOverride(input.tenantId, role.id);
      } else {
        this.db.upsertTenantRolePermissionOverride(input.tenantId, role.id, sortedNext);
      }
    } else {
      this.db.setRolePermissionsDirect(
        role.id,
        validated.map((p) => p.id)
      );
    }

    this.audit.record({
      tenantId: input.tenantId,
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
      correlationId: input.correlationId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return this.getRoleScoped(role.id, input.tenantId)!;
  }

  public resetRolePermissions(input: {
    tenantId: string;
    roleId: string;
    actorIsTenantScope: boolean;
    actorIsPlatformAdmin?: boolean;
    actorUserId: string;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): RoleWithPermissions {
    const role = this.getRoleById(input.roleId);
    if (!role || (role.tenantId != null && role.tenantId !== input.tenantId)) {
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
    if (role.key === 'tenant_admin' && !input.actorIsTenantScope && !input.actorIsPlatformAdmin) {
      throw new ApiError(
        403,
        'FORBIDDEN_SCOPE',
        'Only organization administrators can reset Organization Administrator permissions.'
      );
    }

    this.db.deleteTenantRolePermissionOverride(input.tenantId, role.id);

    this.audit.record({
      tenantId: input.tenantId,
      schoolId: null,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'role.permissions.reset',
      entityType: 'role',
      entityId: role.id,
      metadata: { roleKey: role.key },
      correlationId: input.correlationId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return this.getRoleScoped(role.id, input.tenantId)!;
  }

  public assignRole(input: {
    schoolMembershipId: string;
    roleId?: string;
    roleKey?: string;
    tenantId: string;
    schoolId: string;
    actorUserId: string;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): RoleRecord {
    const role = input.roleId
      ? this.getRoleById(input.roleId)
      : input.roleKey
      ? this.getRoleByKey(input.roleKey, input.tenantId)
      : null;

    if (!role || (role.tenantId != null && role.tenantId !== input.tenantId)) {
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
      tenantId: input.tenantId,
      schoolId: input.schoolId,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'membership.role.assigned',
      entityType: 'membership_role',
      entityId: `${input.schoolMembershipId}:${role.id}`,
      metadata: { roleKey: role.key, roleName: role.name },
      correlationId: input.correlationId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return role;
  }

  public removeRole(input: {
    schoolMembershipId: string;
    roleId: string;
    tenantId: string;
    schoolId: string;
    actorUserId: string;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): void {
    const role = this.getRoleById(input.roleId);
    const removed = this.db.deleteMembershipRole(input.schoolMembershipId, input.roleId);
    if (!removed) {
      throw new ApiError(404, 'ROLE_ASSIGNMENT_NOT_FOUND', 'Role is not assigned to this membership.');
    }

    this.audit.record({
      tenantId: input.tenantId,
      schoolId: input.schoolId,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'membership.role.removed',
      entityType: 'membership_role',
      entityId: `${input.schoolMembershipId}:${input.roleId}`,
      metadata: { roleKey: role?.key ?? input.roleId },
      correlationId: input.correlationId,
      ip: input.ip,
      userAgent: input.userAgent,
    });
  }

  public hasPermission(userPermissions: string[], required: string): boolean {
    return userPermissions.includes(required);
  }
}
