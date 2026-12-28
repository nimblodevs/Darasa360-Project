import type { AuthorizedContext } from '../../common/types/authz-context.ts';
import type { MembershipSummary } from './memberships.types.ts';
import type { DarasaDatabase, DbSchoolMembershipRow } from '../../core/db.ts';
import { generateUuid } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../core/eventBus.ts';
import type { AuditService } from '../audit/index.ts';
import type { IdentityService } from '../identity/index.ts';
import type { RbacService } from '../rbac/index.ts';
import type { OrganizationsService } from '../organizations/index.ts';

export class MembershipService {
  constructor(
    private readonly db: DarasaDatabase,
    private readonly organizations: OrganizationsService,
    private readonly rbac: RbacService,
    private readonly identity: IdentityService,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus
  ) {}

  public addOrganizationMembership(input: {
    organizationId: string;
    userId: string;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }) {
    const now = new Date().toISOString();
    const existing = this.db.tables.organizationMemberships.find(
      (m) => m.organizationId === input.organizationId && m.userId === input.userId && m.deletedAt === null
    );
    if (existing) return existing;

    const membership = this.db.insertOrganizationMembership({
      id: generateUuid(),
      organizationId: input.organizationId,
      userId: input.userId,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: null,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'membership.organization.created',
      entityType: 'organization_membership',
      entityId: membership.id,
      metadata: { userId: input.userId },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return membership;
  }

  public addSchoolMembership(input: {
    organizationId: string;
    schoolId: string;
    userId: string;
    scope: 'SCHOOL' | 'CAMPUS';
    campusIds?: string[];
    roleKey: string;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): MembershipSummary {
    const school = this.organizations.getSchoolScoped(input.organizationId, input.schoolId);
    if (!school) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found in active organization scope.');
    }

    const role = this.rbac.getRoleByKey(input.roleKey, input.organizationId);
    if (!role) {
      throw new ApiError(400, 'INVALID_ROLE', `Role "${input.roleKey}" does not exist.`);
    }

    let campusIdsToAssign: string[] = [];
    if (input.scope === 'CAMPUS') {
      if (input.campusIds && input.campusIds.length > 0) {
        for (const cid of input.campusIds) {
          const campus = this.organizations.getCampusById(cid);
          if (!campus || campus.schoolId !== school.id || campus.organizationId !== school.organizationId) {
            throw new ApiError(
              403,
              'FORBIDDEN_SCOPE',
              'One or more requested campuses do not belong to this school.'
            );
          }
        }
        campusIdsToAssign = Array.from(new Set(input.campusIds));
      } else {
        const defaultCampus = this.organizations.getDefaultCampus(school.organizationId, school.id);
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
        organizationId: school.organizationId,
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
          organizationId: school.organizationId,
          schoolId: school.id,
          createdAt: now,
          deletedAt: null,
        });
      }
    }

    this.rbac.assignRole({
      schoolMembershipId: sm.id,
      roleKey: role.key,
      organizationId: school.organizationId,
      schoolId: school.id,
      actorUserId: input.actorUserId,
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    this.audit.record({
      organizationId: school.organizationId,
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
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    this.events.emit({
      name: 'MembershipCreated',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: school.organizationId,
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

  public listSchoolMemberships(organizationId: string, schoolId: string): MembershipSummary[] {
    return this.db.withRls({ currentOrganizationId: organizationId, currentUserId: null }, () =>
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
      organizationId: m.organizationId,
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

    // 1. Organization-level memberships
    const organizationMemberships = this.db.withRls(
      { currentOrganizationId: null, currentUserId: userId },
      () => this.db.selectOrganizationMemberships().filter((tm) => tm.userId === userId && tm.status === 'ACTIVE')
    );

    for (const tm of organizationMemberships) {
      const organization = this.organizations.getOrganizationById(tm.organizationId);
      if (!organization || organization.status !== 'ACTIVE') continue;
      const organizationAdminPerms = this.rbac.getPermissionsForRoleKeys(['organization_admin'], organization.id);

      const key = `ORGANIZATION:${organization.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        contexts.push({
          key,
          scope: 'ORGANIZATION',
          organizationId: organization.id,
          organizationName: organization.name,
          schoolId: null,
          schoolName: null,
          schoolCode: null,
          operatingModel: null,
          campusId: null,
          campusName: null,
          campusCode: null,
          isDefaultCampus: false,
          roleKeys: ['organization_admin'],
          permissions: organizationAdminPerms,
        });
      }
    }

    // 2. School & Campus-level memberships
    const schoolMemberships = this.db.withRls(
      { currentOrganizationId: null, currentUserId: userId },
      () => this.db.selectSchoolMemberships().filter((sm) => sm.userId === userId && sm.status === 'ACTIVE')
    );

    for (const sm of schoolMemberships) {
      const organization = this.organizations.getOrganizationById(sm.organizationId);
      const school = this.organizations.getSchoolById(sm.schoolId);
      if (!organization || !school || organization.status !== 'ACTIVE') continue;

      const roles = this.rbac.getRolesForMembership(sm.id);
      const roleKeys = roles.map((r) => r.key);
      const permissions = this.rbac.getPermissionsForRoleKeys(roleKeys, organization.id);

      if (sm.scope === 'SCHOOL') {
        const key = `SCHOOL:${organization.id}:${school.id}`;
        if (!seen.has(key)) {
          seen.add(key);
          contexts.push({
            key,
            scope: 'SCHOOL',
            organizationId: organization.id,
            organizationName: organization.name,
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

        const campuses = this.organizations.listCampusesBySchool(
          organization.id,
          school.id,
          assignedCampusIds
        );

        for (const campus of campuses) {
          if (campus.status !== 'ACTIVE') continue;
          const key = `CAMPUS:${organization.id}:${school.id}:${campus.id}`;
          if (!seen.has(key)) {
            seen.add(key);
            contexts.push({
              key,
              scope: 'CAMPUS',
              organizationId: organization.id,
              organizationName: organization.name,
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
