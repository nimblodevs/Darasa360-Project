import type { AuthorizedContext, MembershipSummary } from '../../../../../shared/types.ts';
import type { DarasaDatabase, DbSchoolMembershipRow } from '../../../core/db.ts';
import { generateUuid } from '../../../core/crypto.ts';
import { ApiError } from '../../../core/errors.ts';
import type { DomainEventBus } from '../../../core/eventBus.ts';
import type { AuditService } from '../../audit/public.ts';
import type { IdentityService } from '../../identity/public.ts';
import type { RbacService } from '../../rbac/public.ts';
import type { TenancyService } from '../../tenancy/public.ts';

export class MembershipService {
  constructor(
    private readonly db: DarasaDatabase,
    private readonly tenancy: TenancyService,
    private readonly rbac: RbacService,
    private readonly identity: IdentityService,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus
  ) {}

  public addTenantMembership(input: {
    tenantId: string;
    userId: string;
    actorUserId: string;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }) {
    const now = new Date().toISOString();
    const existing = this.db.tables.tenantMemberships.find(
      (m) => m.tenantId === input.tenantId && m.userId === input.userId && m.deletedAt === null
    );
    if (existing) return existing;

    const membership = this.db.insertTenantMembership({
      id: generateUuid(),
      tenantId: input.tenantId,
      userId: input.userId,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    this.audit.record({
      tenantId: input.tenantId,
      schoolId: null,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'membership.tenant.created',
      entityType: 'tenant_membership',
      entityId: membership.id,
      metadata: { userId: input.userId },
      correlationId: input.correlationId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return membership;
  }

  public addSchoolMembership(input: {
    tenantId: string;
    schoolId: string;
    userId: string;
    scope: 'SCHOOL' | 'CAMPUS';
    campusIds?: string[];
    roleKey: string;
    actorUserId: string;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): MembershipSummary {
    const school = this.tenancy.getSchoolScoped(input.tenantId, input.schoolId);
    if (!school) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found in active tenant scope.');
    }

    const role = this.rbac.getRoleByKey(input.roleKey, input.tenantId);
    if (!role) {
      throw new ApiError(400, 'INVALID_ROLE', `Role "${input.roleKey}" does not exist.`);
    }

    let campusIdsToAssign: string[] = [];
    if (input.scope === 'CAMPUS') {
      if (input.campusIds && input.campusIds.length > 0) {
        for (const cid of input.campusIds) {
          const campus = this.tenancy.getCampusById(cid);
          if (!campus || campus.schoolId !== school.id || campus.tenantId !== school.tenantId) {
            throw new ApiError(
              403,
              'FORBIDDEN_SCOPE',
              'One or more requested campuses do not belong to this school.'
            );
          }
        }
        campusIdsToAssign = Array.from(new Set(input.campusIds));
      } else {
        const defaultCampus = this.tenancy.getDefaultCampus(school.tenantId, school.id);
        if (defaultCampus) {
          campusIdsToAssign = [defaultCampus.id];
        }
      }
    }

    const now = new Date().toISOString();
    let sm = this.db.tables.schoolMemberships.find(
      (m) => m.schoolId === school.id && m.userId === input.userId && m.deletedAt === null
    );
    if (!sm) {
      sm = this.db.insertSchoolMembership({
        id: generateUuid(),
        tenantId: school.tenantId,
        schoolId: school.id,
        userId: input.userId,
        scope: input.scope,
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
    }

    for (const campusId of campusIdsToAssign) {
      const already = this.db.tables.campusMemberships.some(
        (cm) =>
          cm.schoolMembershipId === sm!.id && cm.campusId === campusId && cm.deletedAt === null
      );
      if (!already) {
        this.db.insertCampusMembership({
          id: generateUuid(),
          schoolMembershipId: sm.id,
          campusId,
          tenantId: school.tenantId,
          schoolId: school.id,
          createdAt: now,
          deletedAt: null,
        });
      }
    }

    this.rbac.assignRole({
      schoolMembershipId: sm.id,
      roleKey: role.key,
      tenantId: school.tenantId,
      schoolId: school.id,
      actorUserId: input.actorUserId,
      correlationId: input.correlationId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    this.audit.record({
      tenantId: school.tenantId,
      schoolId: school.id,
      campusId: campusIdsToAssign[0] ?? null,
      actorUserId: input.actorUserId,
      action: 'membership.created',
      entityType: 'school_membership',
      entityId: sm.id,
      metadata: {
        userId: input.userId,
        scope: input.scope,
        roleKey: role.key,
        campusCount: campusIdsToAssign.length,
      },
      correlationId: input.correlationId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    this.events.emit({
      name: 'MembershipCreated',
      occurredAt: now,
      correlationId: input.correlationId,
      actorUserId: input.actorUserId,
      tenantId: school.tenantId,
      schoolId: school.id,
      campusId: campusIdsToAssign[0] ?? null,
      payload: { userId: input.userId, scope: input.scope, roleKey: role.key },
    });

    return this.buildMembershipSummary(sm);
  }

  public getSchoolMembershipById(membershipId: string): DbSchoolMembershipRow | null {
    return (
      this.db.tables.schoolMemberships.find(
        (m) => m.id === membershipId && m.deletedAt === null
      ) ?? null
    );
  }

  public listSchoolMemberships(tenantId: string, schoolId: string): MembershipSummary[] {
    return this.db.withRls({ currentTenantId: tenantId, currentUserId: null }, () =>
      this.db
        .selectSchoolMemberships()
        .filter((m) => m.schoolId === schoolId)
        .map((m) => this.buildMembershipSummary(m))
    );
  }

  private buildMembershipSummary(m: DbSchoolMembershipRow): MembershipSummary {
    const user = this.identity.findRawById(m.userId);
    const campusIds = this.db.tables.campusMemberships
      .filter((cm) => cm.schoolMembershipId === m.id && cm.deletedAt === null)
      .map((cm) => cm.campusId);

    const campuses = this.db.tables.campuses
      .filter((c) => campusIds.includes(c.id) && c.deletedAt === null)
      .map((c) => ({ id: c.id, name: c.name, code: c.code, isDefault: c.isDefault }));

    const roles = this.rbac
      .getRolesForMembership(m.id)
      .map((r) => ({ id: r.id, key: r.key, name: r.name, scopeDefault: r.scopeDefault }));

    return {
      id: m.id,
      tenantId: m.tenantId,
      schoolId: m.schoolId,
      userId: m.userId,
      userEmail: user?.email ?? 'unknown',
      userFullName: user?.fullName ?? 'Unknown User',
      scope: m.scope,
      status: m.status,
      campuses,
      roles,
      createdAt: m.createdAt,
    };
  }

  public getAuthorizedContextsForUser(userId: string): AuthorizedContext[] {
    const contexts: AuthorizedContext[] = [];
    const seen = new Set<string>();

    // 1. Tenant-level memberships
    const tenantMemberships = this.db.withRls(
      { currentTenantId: null, currentUserId: userId },
      () => this.db.selectTenantMemberships().filter((tm) => tm.userId === userId && tm.status === 'ACTIVE')
    );

    for (const tm of tenantMemberships) {
      const tenant = this.tenancy.getTenantById(tm.tenantId);
      if (!tenant || tenant.status !== 'ACTIVE') continue;
      const tenantAdminPerms = this.rbac.getPermissionsForRoleKeys(['tenant_admin'], tenant.id);

      const key = `TENANT:${tenant.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        contexts.push({
          key,
          scope: 'TENANT',
          tenantId: tenant.id,
          tenantName: tenant.name,
          schoolId: null,
          schoolName: null,
          schoolCode: null,
          operatingModel: null,
          campusId: null,
          campusName: null,
          campusCode: null,
          isDefaultCampus: false,
          roleKeys: ['tenant_admin'],
          permissions: tenantAdminPerms,
        });
      }
    }

    // 2. School & Campus-level memberships
    const schoolMemberships = this.db.withRls(
      { currentTenantId: null, currentUserId: userId },
      () => this.db.selectSchoolMemberships().filter((sm) => sm.userId === userId && sm.status === 'ACTIVE')
    );

    for (const sm of schoolMemberships) {
      const tenant = this.tenancy.getTenantById(sm.tenantId);
      const school = this.tenancy.getSchoolById(sm.schoolId);
      if (!tenant || !school || tenant.status !== 'ACTIVE') continue;

      const roles = this.rbac.getRolesForMembership(sm.id);
      const roleKeys = roles.map((r) => r.key);
      const permissions = this.rbac.getPermissionsForRoleKeys(roleKeys, tenant.id);

      if (sm.scope === 'SCHOOL') {
        const key = `SCHOOL:${tenant.id}:${school.id}`;
        if (!seen.has(key)) {
          seen.add(key);
          contexts.push({
            key,
            scope: 'SCHOOL',
            tenantId: tenant.id,
            tenantName: tenant.name,
            schoolId: school.id,
            schoolName: school.name,
            schoolCode: school.code,
            operatingModel: school.operatingModel,
            campusId: null,
            campusName: null,
            campusCode: null,
            isDefaultCampus: false,
            roleKeys,
            permissions,
          });
        }
      } else {
        const assignedCampusIds = this.db.tables.campusMemberships
          .filter((cm) => cm.schoolMembershipId === sm.id && cm.deletedAt === null)
          .map((cm) => cm.campusId);

        const campuses = this.tenancy.listCampusesBySchool(
          tenant.id,
          school.id,
          assignedCampusIds
        );

        for (const campus of campuses) {
          if (campus.status !== 'ACTIVE') continue;
          const key = `CAMPUS:${tenant.id}:${school.id}:${campus.id}`;
          if (!seen.has(key)) {
            seen.add(key);
            contexts.push({
              key,
              scope: 'CAMPUS',
              tenantId: tenant.id,
              tenantName: tenant.name,
              schoolId: school.id,
              schoolName: school.name,
              schoolCode: school.code,
              operatingModel: school.operatingModel,
              campusId: campus.id,
              campusName: campus.name,
              campusCode: campus.code,
              isDefaultCampus: campus.isDefault,
              roleKeys,
              permissions,
            });
          }
        }
      }
    }

    return contexts;
  }
}
