import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import {
  createPlatformUserSchema,
  platformSchoolMembershipSchema,
  platformTenantMembershipSchema,
  schoolExportQuerySchema,
  updateMembershipSchema,
  updateMembershipStatusSchema,
  updatePlatformUserSchema,
  updateRolePermissionsSchema,
  updateUserStatusSchema,
  userExportQuerySchema,
} from '../../../../../shared/schemas.ts';
import {
  getContactVerificationPolicy,
  verifyEmailVerificationProof,
} from '../../../common/utils/contact-verification.ts';
import type { ConfigService } from '../../../config/config.service.ts';
import {
  buildCsvBuffer,
  buildXlsxBuffer,
  formatExportDate,
  parseExportDate,
  sanitizeExportFilename,
  type ExportColumnDef,
} from '../../../common/utils/export.helpers.ts';
import type {
  PlatformBranchItem,
  PlatformMembershipSummary,
  PlatformOverviewStats,
  PlatformRoleItem,
  PlatformSchoolItem,
  PlatformTenantMembershipItem,
  PlatformUserSummary,
  StaffWithAssignments,
  StudentSummaryStats,
  StudentWithGuardians,
} from '../../../../../shared/types.ts';
import { generateUuid, hashPassword } from '../../../core/crypto.ts';
import type { DarasaDatabase, DbSchoolMembershipRow } from '../../../core/db.ts';
import { ApiError } from '../../../core/errors.ts';
import type { AuditService } from '../../audit/public.ts';
import type { AuthzService } from '../../authz/public.ts';
import type { IdentityService } from '../../identity/public.ts';
import type { MailService } from '../../mail/public.ts';
import type { MembershipService } from '../../memberships/public.ts';
import {
  LOCKED_PLATFORM_ADMIN_PERMISSIONS,
  LOCKED_TENANT_ADMIN_PERMISSIONS,
  type RbacService,
} from '../../rbac/public.ts';
import type { TenancyService } from '../../tenancy/public.ts';
import { JwtAuthGuard } from '../../../common/guards/auth.guard.ts';
import {
  getAuthContext,
  getRequestBaseUrl,
  type AuthFastifyRequest,
} from '../../../common/utils/http.helpers.ts';
import { TOKENS } from '../../../common/constants/tokens.ts';

@Controller('platform')
@UseGuards(JwtAuthGuard)
export class PlatformController {
  constructor(
    @Inject(TOKENS.CONFIG) private readonly config: ConfigService,
    @Inject(TOKENS.DB) private readonly db: DarasaDatabase,
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService,
    @Inject(TOKENS.TENANCY) private readonly tenancy: TenancyService,
    @Inject(TOKENS.IDENTITY) private readonly identity: IdentityService,
    @Inject(TOKENS.MEMBERSHIPS) private readonly memberships: MembershipService,
    @Inject(TOKENS.RBAC) private readonly rbac: RbacService,
    @Inject(TOKENS.AUDIT) private readonly audit: AuditService,
    @Inject(TOKENS.MAIL) private readonly mail: MailService
  ) {}

  private withPlatformRead<T>(userId: string, fn: () => T): T {
    return this.db.withRls(
      { currentTenantId: null, currentUserId: userId, systemBypass: true },
      fn
    );
  }

  private buildPlatformMembershipSummary(m: DbSchoolMembershipRow): PlatformMembershipSummary {
    const user = this.db.tables.users.find((u) => u.id === m.userId && u.deletedAt === null);
    const tenant = this.db.tables.tenants.find((t) => t.id === m.tenantId && t.deletedAt === null);
    const school = this.db.tables.schools.find((s) => s.id === m.schoolId && s.deletedAt === null);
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
      tenantName: tenant?.name ?? 'Unknown Organization',
      tenantSlug: tenant?.slug ?? '',
      schoolId: m.schoolId,
      schoolName: school?.name ?? 'Unknown School',
      schoolCode: school?.code ?? '',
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

  private buildRoleItems(): PlatformRoleItem[] {
    const tenantsById = new Map(
      this.db.tables.tenants.filter((t) => t.deletedAt === null).map((t) => [t.id, t])
    );
    const activeMembershipIds = new Set(
      this.db.tables.schoolMemberships.filter((m) => m.deletedAt === null).map((m) => m.id)
    );
    const permsById = new Map(this.db.tables.permissions.map((p) => [p.id, p.key]));

    return this.db.tables.roles
      .map((role) => {
        const permissions = this.db.tables.rolePermissions
          .filter((rp) => rp.roleId === role.id)
          .map((rp) => permsById.get(rp.permissionId))
          .filter((k): k is string => Boolean(k))
          .sort();
        const assignedCount = this.db.tables.membershipRoles.filter(
          (mr) => mr.roleId === role.id && activeMembershipIds.has(mr.schoolMembershipId)
        ).length;
        const tenant = role.tenantId ? tenantsById.get(role.tenantId) : null;
        return {
          ...role,
          tenantName: tenant?.name ?? null,
          permissions,
          isCustomized: false,
          assignedCount,
        };
      })
      .sort((a, b) => {
        if (a.isSystem !== b.isSystem) return a.isSystem ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  }

  @Get('overview')
  getOverview(@Req() req: AuthFastifyRequest): { stats: PlatformOverviewStats } {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);

    const stats = this.withPlatformRead(ctx.userId, (): PlatformOverviewStats => {
      const tenants = this.db.tables.tenants.filter((t) => t.deletedAt === null);
      const schools = this.db.tables.schools.filter((s) => s.deletedAt === null);
      const branches = this.db.tables.campuses.filter((c) => c.deletedAt === null);
      const users = this.db.tables.users.filter((u) => u.deletedAt === null);
      const staff = this.db.tables.staffProfiles.filter((s) => s.deletedAt === null);
      const students = this.db.tables.students.filter((s) => s.deletedAt === null);
      const schoolMemberships = this.db.tables.schoolMemberships.filter(
        (m) => m.deletedAt === null
      );
      const tenantMemberships = this.db.tables.tenantMemberships.filter(
        (m) => m.deletedAt === null
      );

      return {
        organizations: tenants.length,
        schools: schools.length,
        branches: branches.length,
        activeBranches: branches.filter((b) => b.status === 'ACTIVE').length,
        suspendedBranches: branches.filter((b) => b.status === 'SUSPENDED').length,
        inactiveBranches: branches.filter((b) => b.status === 'INACTIVE').length,
        users: users.length,
        activeUsers: users.filter((u) => u.status === 'ACTIVE').length,
        staff: staff.length,
        students: students.length,
        roles: this.db.tables.roles.length,
        permissions: this.db.tables.permissions.length,
        memberships: schoolMemberships.length + tenantMemberships.length,
      };
    });

    return { stats };
  }

  @Get('schools')
  listAllSchools(@Query() rawQuery: Record<string, unknown>, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const tenantFilter =
      typeof rawQuery.tenantId === 'string' && rawQuery.tenantId && rawQuery.tenantId !== 'ALL'
        ? rawQuery.tenantId
        : null;
    const statusFilter =
      rawQuery.status === 'ACTIVE' || rawQuery.status === 'INACTIVE' || rawQuery.status === 'SUSPENDED'
        ? rawQuery.status
        : null;
    const search = typeof rawQuery.search === 'string' ? rawQuery.search.trim().toLowerCase() : '';

    return this.withPlatformRead(ctx.userId, () => {
      const tenants = this.db.tables.tenants
        .filter((t) => t.deletedAt === null)
        .map((t) => ({ id: t.id, name: t.name, slug: t.slug }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const tenantsById = new Map(tenants.map((t) => [t.id, t]));

      const schools: PlatformSchoolItem[] = this.db.tables.schools
        .filter((s) => s.deletedAt === null)
        .filter((s) => (!tenantFilter ? true : s.tenantId === tenantFilter))
        .filter((s) => (!statusFilter ? true : s.status === statusFilter))
        .filter((s) => {
          if (!search) return true;
          const tenantName = tenantsById.get(s.tenantId)?.name ?? '';
          return (
            s.name.toLowerCase().includes(search) ||
            s.code.toLowerCase().includes(search) ||
            tenantName.toLowerCase().includes(search)
          );
        })
        .map((s) => {
          const tenant = tenantsById.get(s.tenantId);
          const campusCount = this.db.tables.campuses.filter(
            (c) => c.schoolId === s.id && c.tenantId === s.tenantId && c.deletedAt === null
          ).length;
          return {
            ...s,
            tenantName: tenant?.name ?? 'Unknown Organization',
            tenantSlug: tenant?.slug ?? '',
            campusCount,
          };
        })
        .sort((a, b) => {
          if (a.tenantName !== b.tenantName) return a.tenantName.localeCompare(b.tenantName);
          return a.name.localeCompare(b.name);
        });

      return { schools, tenants };
    });
  }

  @Get('schools/export')
  async exportAllSchools(
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const query = schoolExportQuerySchema.parse(rawQuery);
    const tenantFilter = query.tenantId && query.tenantId !== 'ALL' ? query.tenantId : null;
    const search = (query.search ?? '').trim().toLowerCase();

    const { tenants, filtered } = this.withPlatformRead(ctx.userId, () => {
      const tenantList = this.db.tables.tenants
        .filter((t) => t.deletedAt === null)
        .map((t) => ({ id: t.id, name: t.name, slug: t.slug }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const tenantsById = new Map(tenantList.map((t) => [t.id, t]));

      const rows: PlatformSchoolItem[] = this.db.tables.schools
        .filter((s) => s.deletedAt === null)
        .filter((s) => (!tenantFilter ? true : s.tenantId === tenantFilter))
        .filter((s) =>
          query.operatingModel === 'ALL' ? true : s.operatingModel === query.operatingModel
        )
        .filter((s) =>
          query.schoolType === 'ALL' ? true : (s.schoolType ?? 'PRIVATE') === query.schoolType
        )
        .filter((s) => (query.status === 'ALL' ? true : s.status === query.status))
        .map((s) => {
          const tenant = tenantsById.get(s.tenantId);
          const campusCount = this.db.tables.campuses.filter(
            (c) => c.schoolId === s.id && c.tenantId === s.tenantId && c.deletedAt === null
          ).length;
          return {
            ...s,
            tenantName: tenant?.name ?? 'Unknown Organization',
            tenantSlug: tenant?.slug ?? '',
            campusCount,
          };
        })
        .filter((s) => {
          if (!search) return true;
          return (
            s.name.toLowerCase().includes(search) ||
            s.code.toLowerCase().includes(search) ||
            s.tenantName.toLowerCase().includes(search) ||
            (s.county ?? '').toLowerCase().includes(search) ||
            (s.subCounty ?? '').toLowerCase().includes(search) ||
            (s.location ?? '').toLowerCase().includes(search) ||
            (s.email ?? '').toLowerCase().includes(search) ||
            (s.phoneNumber ?? '').toLowerCase().includes(search) ||
            (s.registrationNumber ?? '').toLowerCase().includes(search) ||
            (s.nemisNumber ?? '').toLowerCase().includes(search) ||
            (s.knecCentreNumber ?? '').toLowerCase().includes(search)
          );
        })
        .sort((a, b) => {
          if (a.tenantName !== b.tenantName) return a.tenantName.localeCompare(b.tenantName);
          return a.name.localeCompare(b.name);
        });

      return { tenants: tenantList, filtered: rows };
    });

    type ExportSchool = (typeof filtered)[number];
    const columns: ExportColumnDef<ExportSchool>[] = [
      { header: 'Organization', key: 'tenantName', width: 26, value: (s) => s.tenantName },
      { header: 'School Name', key: 'name', width: 28, value: (s) => s.name },
      { header: 'School Code', key: 'code', width: 14, value: (s) => s.code },
      {
        header: 'Type',
        key: 'schoolType',
        width: 12,
        value: (s) => ((s.schoolType ?? 'PRIVATE') === 'PUBLIC' ? 'Public' : 'Private'),
      },
      {
        header: 'Operating Model',
        key: 'operatingModel',
        width: 16,
        value: (s) => (s.operatingModel === 'MULTI_CAMPUS' ? 'Multi-campus' : 'Standalone'),
      },
      { header: 'Branches', key: 'campusCount', width: 12, value: (s) => s.campusCount },
      { header: 'Registration No.', key: 'registrationNumber', width: 20, asText: true, value: (s) => s.registrationNumber ?? '' },
      { header: 'NEMIS Code', key: 'nemisNumber', width: 16, asText: true, value: (s) => s.nemisNumber ?? '' },
      { header: 'KNEC Centre No.', key: 'knecCentreNumber', width: 18, asText: true, value: (s) => s.knecCentreNumber ?? '' },
      {
        header: 'Established',
        key: 'establishedYear',
        width: 13,
        value: (s) => (typeof s.establishedYear === 'number' ? s.establishedYear : ''),
      },
      { header: 'County', key: 'county', width: 18, value: (s) => s.county ?? '' },
      { header: 'Sub-county', key: 'subCounty', width: 20, value: (s) => s.subCounty ?? '' },
      { header: 'Area / Location', key: 'location', value: (s) => s.location ?? '' },
      { header: 'Nearest Landmark', key: 'nearestLandmark', value: (s) => s.nearestLandmark ?? '' },
      { header: 'Latitude', key: 'latitude', width: 14, value: (s) => (typeof s.latitude === 'number' ? s.latitude : '') },
      { header: 'Longitude', key: 'longitude', width: 14, value: (s) => (typeof s.longitude === 'number' ? s.longitude : '') },
      { header: 'Address', key: 'poAddress', value: (s) => s.poAddress ?? '' },
      { header: 'Phone Number', key: 'phoneNumber', width: 18, asText: true, value: (s) => s.phoneNumber ?? '' },
      { header: 'Email', key: 'email', width: 26, value: (s) => s.email ?? '' },
      { header: 'Website', key: 'website', width: 26, value: (s) => s.website ?? '' },
      {
        header: 'Status',
        key: 'status',
        width: 14,
        value: (s) =>
          s.status === 'ACTIVE' ? 'Active' : s.status === 'SUSPENDED' ? 'Suspended' : 'Inactive',
      },
      {
        header: 'Created',
        key: 'createdAt',
        width: 14,
        value: (s) => parseExportDate(s.createdAt),
      },
    ];

    const matchedTenant = tenantFilter ? tenants.find((t) => t.id === tenantFilter) : null;
    const fileBase = matchedTenant ? `${matchedTenant.name}-schools` : 'darasa360-schools';
    const filename = sanitizeExportFilename(fileBase, query.format);

    if (query.format === 'xlsx') {
      const typeLabel =
        query.schoolType === 'PUBLIC'
          ? 'Public'
          : query.schoolType === 'PRIVATE'
            ? 'Private'
            : 'All types';
      const modelLabel =
        query.operatingModel === 'MULTI_CAMPUS'
          ? 'Multi-campus'
          : query.operatingModel === 'STANDALONE'
            ? 'Standalone'
            : 'All models';
      const statusLabel =
        query.status === 'ACTIVE'
          ? 'Active'
          : query.status === 'SUSPENDED'
            ? 'Suspended'
            : query.status === 'INACTIVE'
              ? 'Inactive'
              : 'All statuses';
      const filterParts = [
        matchedTenant ? `Org: ${matchedTenant.name}` : 'All organizations',
        typeLabel,
        modelLabel,
        statusLabel,
        search ? `Search: "${query.search!.trim()}"` : null,
      ].filter((part): part is string => Boolean(part));

      const buffer = await buildXlsxBuffer('Schools', columns, filtered, {
        title: matchedTenant?.name || 'Darasa360',
        subtitle: 'Schools Directory Report',
        metadata: [
          { label: 'Exported', value: formatExportDate(new Date()) },
          { label: 'Records', value: String(filtered.length) },
          { label: 'Filters', value: filterParts.join(' · ') },
          ...(ctx.email ? [{ label: 'By', value: ctx.email }] : []),
        ],
      });
      return reply
        .header(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        )
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .header('X-Content-Type-Options', 'nosniff')
        .send(buffer);
    }

    const csv = buildCsvBuffer(columns, filtered);
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(csv);
  }

  @Get('branches')
  listAllBranches(@Query() rawQuery: Record<string, unknown>, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const tenantFilter =
      typeof rawQuery.tenantId === 'string' && rawQuery.tenantId && rawQuery.tenantId !== 'ALL'
        ? rawQuery.tenantId
        : null;
    const schoolFilter =
      typeof rawQuery.schoolId === 'string' && rawQuery.schoolId && rawQuery.schoolId !== 'ALL'
        ? rawQuery.schoolId
        : null;
    const statusFilter =
      rawQuery.status === 'ACTIVE' || rawQuery.status === 'INACTIVE' || rawQuery.status === 'SUSPENDED'
        ? rawQuery.status
        : null;
    const search = typeof rawQuery.search === 'string' ? rawQuery.search.trim().toLowerCase() : '';

    return this.withPlatformRead(ctx.userId, () => {
      const tenants = this.db.tables.tenants
        .filter((t) => t.deletedAt === null)
        .map((t) => ({ id: t.id, name: t.name, slug: t.slug }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const tenantsById = new Map(tenants.map((t) => [t.id, t]));

      const allSchools = this.db.tables.schools.filter((s) => s.deletedAt === null);
      const schoolsById = new Map(allSchools.map((s) => [s.id, s]));

      const schools = allSchools
        .filter((s) => (!tenantFilter ? true : s.tenantId === tenantFilter))
        .map((s) => ({
          ...s,
          tenantName: tenantsById.get(s.tenantId)?.name ?? 'Unknown Organization',
          tenantSlug: tenantsById.get(s.tenantId)?.slug ?? '',
          campusCount: this.db.tables.campuses.filter(
            (c) => c.schoolId === s.id && c.deletedAt === null
          ).length,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));

      const branches: PlatformBranchItem[] = this.db.tables.campuses
        .filter((c) => c.deletedAt === null)
        .filter((c) => (!tenantFilter ? true : c.tenantId === tenantFilter))
        .filter((c) => (!schoolFilter ? true : c.schoolId === schoolFilter))
        .filter((c) => (!statusFilter ? true : c.status === statusFilter))
        .map((c) => {
          const tenant = tenantsById.get(c.tenantId);
          const school = schoolsById.get(c.schoolId);
          return {
            ...c,
            county: c.county ?? (c.isDefault ? school?.county ?? null : null),
            subCounty: c.subCounty ?? (c.isDefault ? school?.subCounty ?? null : null),
            email: c.email ?? (c.isDefault ? school?.email ?? null : null),
            tenantName: tenant?.name ?? 'Unknown Organization',
            tenantSlug: tenant?.slug ?? '',
            schoolName: school?.name ?? 'Unknown School',
            schoolCode: school?.code ?? '',
          };
        })
        .filter((b) => {
          if (!search) return true;
          return (
            b.name.toLowerCase().includes(search) ||
            b.code.toLowerCase().includes(search) ||
            b.schoolName.toLowerCase().includes(search) ||
            b.tenantName.toLowerCase().includes(search) ||
            (b.county ?? '').toLowerCase().includes(search) ||
            (b.subCounty ?? '').toLowerCase().includes(search)
          );
        })
        .sort((a, b) => {
          if (a.tenantName !== b.tenantName) return a.tenantName.localeCompare(b.tenantName);
          if (a.schoolName !== b.schoolName) return a.schoolName.localeCompare(b.schoolName);
          if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
          return a.name.localeCompare(b.name);
        });

      return { branches, schools, tenants };
    });
  }

  @Get('staff')
  listAllStaff(@Query() rawQuery: Record<string, unknown>, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const tenantFilter =
      typeof rawQuery.tenantId === 'string' && rawQuery.tenantId && rawQuery.tenantId !== 'ALL'
        ? rawQuery.tenantId
        : null;
    const schoolFilter =
      typeof rawQuery.schoolId === 'string' && rawQuery.schoolId && rawQuery.schoolId !== 'ALL'
        ? rawQuery.schoolId
        : null;
    const statusFilter =
      rawQuery.status === 'ACTIVE' ||
      rawQuery.status === 'ON_LEAVE' ||
      rawQuery.status === 'SUSPENDED' ||
      rawQuery.status === 'INACTIVE'
        ? rawQuery.status
        : null;
    const search = typeof rawQuery.search === 'string' ? rawQuery.search.trim().toLowerCase() : '';
    const archiveScope =
      rawQuery.archiveScope === 'archived' || rawQuery.archiveScope === 'all'
        ? rawQuery.archiveScope
        : 'active';

    return this.withPlatformRead(ctx.userId, () => {
      const tenantsById = new Map(
        this.db.tables.tenants.filter((t) => t.deletedAt === null).map((t) => [t.id, t])
      );
      const schoolsById = new Map(
        this.db.tables.schools.filter((s) => s.deletedAt === null).map((s) => [s.id, s])
      );
      const campusesById = new Map(
        this.db.tables.campuses.filter((c) => c.deletedAt === null).map((c) => [c.id, c])
      );
      const yearsById = new Map(
        this.db.tables.academicYears.filter((y) => y.deletedAt === null).map((y) => [y.id, y])
      );
      const classesById = new Map(
        this.db.tables.classes.filter((c) => c.deletedAt === null).map((c) => [c.id, c])
      );
      const subjectsById = new Map(
        this.db.tables.subjects.filter((s) => s.deletedAt === null).map((s) => [s.id, s])
      );

      const scopedAll = this.db.tables.staffProfiles
        .filter((sp) => (!tenantFilter ? true : sp.tenantId === tenantFilter))
        .filter((sp) => (!schoolFilter ? true : sp.schoolId === schoolFilter));

      const archivedCount = scopedAll.filter((sp) => sp.deletedAt !== null).length;

      const staff: Array<StaffWithAssignments & { tenantName: string; schoolName: string }> =
        scopedAll
          .filter((sp) =>
            archiveScope === 'archived'
              ? sp.deletedAt !== null
              : archiveScope === 'all'
                ? true
                : sp.deletedAt === null
          )
          .filter((sp) => (!statusFilter ? true : sp.status === statusFilter))
          .filter((sp) => {
            if (!search) return true;
            return (
              sp.fullName.toLowerCase().includes(search) ||
              sp.email.toLowerCase().includes(search) ||
              sp.staffNumber.toLowerCase().includes(search) ||
              sp.designation.toLowerCase().includes(search) ||
              (sp.department ?? '').toLowerCase().includes(search)
            );
          })
          .map((sp) => {
            const assignments = this.db.tables.teacherAssignments
              .filter((ta) => ta.staffId === sp.id && ta.deletedAt === null)
              .map((ta) => ({
                ...ta,
                campusName: campusesById.get(ta.campusId)?.name,
                staffName: sp.fullName,
                academicYearName: yearsById.get(ta.academicYearId)?.name,
                className: classesById.get(ta.classId)?.name,
                subjectName: ta.subjectId ? subjectsById.get(ta.subjectId)?.name ?? null : null,
              }));
            return {
              ...sp,
              campusName: campusesById.get(sp.campusId)?.name,
              tenantName: tenantsById.get(sp.tenantId)?.name ?? 'Unknown Organization',
              schoolName: schoolsById.get(sp.schoolId)?.name ?? 'Unknown School',
              assignments,
            };
          })
          .sort((a, b) => a.fullName.localeCompare(b.fullName));

      return { staff, archivedCount };
    });
  }

  @Get('students')
  listAllStudents(@Query() rawQuery: Record<string, unknown>, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const tenantFilter =
      typeof rawQuery.tenantId === 'string' && rawQuery.tenantId && rawQuery.tenantId !== 'ALL'
        ? rawQuery.tenantId
        : null;
    const schoolFilter =
      typeof rawQuery.schoolId === 'string' && rawQuery.schoolId && rawQuery.schoolId !== 'ALL'
        ? rawQuery.schoolId
        : null;
    const statusFilter =
      rawQuery.status === 'ACTIVE' ||
      rawQuery.status === 'SUSPENDED' ||
      rawQuery.status === 'INACTIVE' ||
      rawQuery.status === 'GRADUATED' ||
      rawQuery.status === 'TRANSFERRED' ||
      rawQuery.status === 'WITHDRAWN'
        ? rawQuery.status
        : null;
    const search = typeof rawQuery.search === 'string' ? rawQuery.search.trim().toLowerCase() : '';
    const archiveScope =
      rawQuery.archiveScope === 'archived' || rawQuery.archiveScope === 'all'
        ? rawQuery.archiveScope
        : 'active';

    return this.withPlatformRead(ctx.userId, () => {
      const tenantsById = new Map(
        this.db.tables.tenants.filter((t) => t.deletedAt === null).map((t) => [t.id, t])
      );
      const schoolsById = new Map(
        this.db.tables.schools.filter((s) => s.deletedAt === null).map((s) => [s.id, s])
      );
      const campusesById = new Map(
        this.db.tables.campuses.filter((c) => c.deletedAt === null).map((c) => [c.id, c])
      );
      const guardiansById = new Map(
        this.db.tables.guardians.filter((g) => g.deletedAt === null).map((g) => [g.id, g])
      );

      const allTenantStudents = this.db.tables.students
        .filter((s) => (!tenantFilter ? true : s.tenantId === tenantFilter))
        .filter((s) => (!schoolFilter ? true : s.schoolId === schoolFilter));

      const activeAll = allTenantStudents.filter((s) => s.deletedAt === null);
      const archivedCount = allTenantStudents.length - activeAll.length;
      const scopedAll =
        archiveScope === 'archived'
          ? allTenantStudents.filter((s) => s.deletedAt !== null)
          : archiveScope === 'all'
            ? allTenantStudents
            : activeAll;

      const stats: StudentSummaryStats = {
        total: activeAll.length,
        active: activeAll.filter((s) => s.status === 'ACTIVE').length,
        graduated: activeAll.filter((s) => s.status === 'GRADUATED').length,
        transferred: activeAll.filter((s) => s.status === 'TRANSFERRED').length,
        withdrawn: activeAll.filter((s) => s.status === 'WITHDRAWN').length,
        inactive: activeAll.filter((s) => s.status === 'INACTIVE').length,
        suspended: activeAll.filter((s) => s.status === 'SUSPENDED').length,
        guardiansLinked: this.db.tables.studentGuardians.filter(
          (sg) =>
            sg.deletedAt === null &&
            (!tenantFilter || sg.tenantId === tenantFilter) &&
            (!schoolFilter || sg.schoolId === schoolFilter)
        ).length,
        archived: archivedCount,
      };

      const students: Array<StudentWithGuardians & { tenantName: string; schoolName: string }> =
        scopedAll
          .filter((s) => (!statusFilter ? true : s.status === statusFilter))
          .filter((s) => {
            if (!search) return true;
            const fullName = `${s.firstName} ${s.middleName ?? ''} ${s.lastName}`.toLowerCase();
            return (
              fullName.includes(search) ||
              s.admissionNumber.toLowerCase().includes(search) ||
              s.gradeLevel.toLowerCase().includes(search)
            );
          })
          .map((s) => {
            const guardians = this.db.tables.studentGuardians
              .filter((sg) => sg.studentId === s.id && sg.deletedAt === null)
              .map((sg) => {
                const g = guardiansById.get(sg.guardianId);
                if (!g) return null;
                return {
                  linkId: sg.id,
                  guardianId: g.id,
                  fullName: g.fullName,
                  phone: g.phone,
                  email: g.email,
                  phoneVerifiedAt: g.phoneVerifiedAt ?? null,
                  emailVerifiedAt: g.emailVerifiedAt ?? null,
                  occupation: g.occupation,
                  relationship: sg.relationship,
                  isPrimary: sg.isPrimary,
                  isEmergencyContact: sg.isEmergencyContact,
                };
              })
              .filter((item): item is NonNullable<typeof item> => item !== null);
            return {
              ...s,
              campusName: campusesById.get(s.campusId)?.name,
              tenantName: tenantsById.get(s.tenantId)?.name ?? 'Unknown Organization',
              schoolName: schoolsById.get(s.schoolId)?.name ?? 'Unknown School',
              guardians,
            };
          })
          .sort((a, b) => a.admissionNumber.localeCompare(b.admissionNumber));

      return { students, total: students.length, stats };
    });
  }

  @Get('roles')
  listAllRoles(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);

    return this.withPlatformRead(ctx.userId, () => ({
      roles: this.buildRoleItems(),
      permissions: this.rbac.listPermissions(),
      lockedTenantAdminPermissions: LOCKED_TENANT_ADMIN_PERMISSIONS,
      lockedPlatformAdminPermissions: LOCKED_PLATFORM_ADMIN_PERMISSIONS,
    }));
  }

  @Patch('roles/:roleId/permissions')
  updateGlobalRolePermissions(
    @Param('roleId') roleId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const body = updateRolePermissionsSchema.parse(rawBody);

    return this.db.transaction(() => {
      const role = this.rbac.getRoleById(roleId);
      if (!role) {
        throw new ApiError(404, 'ROLE_NOT_FOUND', 'Role not found.');
      }

      const allPerms = this.rbac.listPermissions();
      const permByKey = new Map(allPerms.map((p) => [p.key, p]));
      const uniqueKeys = Array.from(new Set(body.permissionKeys));
      const invalid = uniqueKeys.filter((k) => !permByKey.has(k));
      if (invalid.length > 0) {
        throw new ApiError(
          400,
          'INVALID_PERMISSION',
          `Unknown permission key(s): ${invalid.join(', ')}`
        );
      }

      const nextSet = new Set(uniqueKeys);
      if (role.key === 'platform_admin') {
        const missing = LOCKED_PLATFORM_ADMIN_PERMISSIONS.filter((k) => !nextSet.has(k));
        if (missing.length > 0) {
          throw new ApiError(
            400,
            'LOCKED_PERMISSIONS',
            `Cannot remove core Platform Administrator permissions: ${missing.join(', ')}`
          );
        }
      }
      if (role.key === 'tenant_admin') {
        const missing = LOCKED_TENANT_ADMIN_PERMISSIONS.filter((k) => !nextSet.has(k));
        if (missing.length > 0) {
          throw new ApiError(
            400,
            'LOCKED_PERMISSIONS',
            `Cannot remove core Organization Administrator permissions: ${missing.join(', ')}`
          );
        }
      }

      const permIds = uniqueKeys.map((k) => permByKey.get(k)!.id);
      this.db.setRolePermissionsDirect(role.id, permIds);

      this.audit.record({
        tenantId: role.tenantId ?? null,
        schoolId: null,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'platform.role.permissions.updated',
        entityType: 'role',
        entityId: role.id,
        metadata: {
          roleKey: role.key,
          totalPermissions: uniqueKeys.length,
        },
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      const updated = this.buildRoleItems().find((r) => r.id === role.id)!;
      return { role: updated };
    });
  }

  @Get('memberships')
  listAllMemberships(@Query() rawQuery: Record<string, unknown>, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const tenantFilter =
      typeof rawQuery.tenantId === 'string' && rawQuery.tenantId && rawQuery.tenantId !== 'ALL'
        ? rawQuery.tenantId
        : null;
    const schoolFilter =
      typeof rawQuery.schoolId === 'string' && rawQuery.schoolId && rawQuery.schoolId !== 'ALL'
        ? rawQuery.schoolId
        : null;

    return this.withPlatformRead(ctx.userId, () => {
      const memberships = this.db.tables.schoolMemberships
        .filter((m) => m.deletedAt === null)
        .filter((m) => (!tenantFilter ? true : m.tenantId === tenantFilter))
        .filter((m) => (!schoolFilter ? true : m.schoolId === schoolFilter))
        .map((m) => this.buildPlatformMembershipSummary(m))
        .sort((a, b) => {
          if (a.tenantName !== b.tenantName) return a.tenantName.localeCompare(b.tenantName);
          if (a.schoolName !== b.schoolName) return a.schoolName.localeCompare(b.schoolName);
          return a.userFullName.localeCompare(b.userFullName);
        });

      const tenants = this.db.tables.tenants
        .filter((t) => t.deletedAt === null)
        .map((t) => ({ id: t.id, name: t.name, slug: t.slug }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const schools = this.db.tables.schools
        .filter((s) => s.deletedAt === null)
        .map((s) => ({ id: s.id, tenantId: s.tenantId, name: s.name, code: s.code }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const campuses = this.db.tables.campuses
        .filter((c) => c.deletedAt === null)
        .map((c) => ({
          id: c.id,
          tenantId: c.tenantId,
          schoolId: c.schoolId,
          name: c.name,
          code: c.code,
          isDefault: c.isDefault,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const roles = this.buildRoleItems();

      return { memberships, tenants, schools, campuses, roles };
    });
  }

  private buildPlatformUserSummary(
    userId: string,
    tenantsById: Map<string, { id: string; name: string; slug: string }>
  ): PlatformUserSummary | null {
    const u = this.db.tables.users.find((row) => row.id === userId && row.deletedAt === null);
    if (!u) return null;

    const tenantMemberships: PlatformTenantMembershipItem[] = this.db.tables.tenantMemberships
      .filter((tm) => tm.userId === u.id && tm.deletedAt === null)
      .map((tm) => {
        const t = tenantsById.get(tm.tenantId);
        return {
          id: tm.id,
          tenantId: tm.tenantId,
          tenantName: t?.name ?? 'Unknown Organization',
          tenantSlug: t?.slug ?? '',
          status: tm.status,
          createdAt: tm.createdAt,
        };
      })
      .sort((a, b) => a.tenantName.localeCompare(b.tenantName));

    const schoolMemberships: PlatformMembershipSummary[] = this.db.tables.schoolMemberships
      .filter((sm) => sm.userId === u.id && sm.deletedAt === null)
      .map((sm) => this.buildPlatformMembershipSummary(sm))
      .sort((a, b) => a.schoolName.localeCompare(b.schoolName));

    return {
      id: u.id,
      userCode: u.userCode ?? null,
      email: u.email,
      fullName: u.fullName,
      avatarUrl: u.avatarUrl ?? null,
      status: u.status,
      isPlatformAdmin: Boolean(u.isPlatformAdmin),
      mustChangePassword: Boolean(u.mustChangePassword),
      emailVerified: Boolean(u.emailVerified),
      emailVerifiedAt: u.emailVerifiedAt ?? null,
      twoFactorEnabled: Boolean(u.twoFactorEnabled),
      twoFactorMethod: u.twoFactorEnabled ? (u.twoFactorMethod ?? 'TOTP') : null,
      tenantMemberships,
      schoolMemberships,
      createdAt: u.createdAt,
      updatedAt: u.updatedAt,
    };
  }

  private buildPlatformDirectoryRefs() {
    const tenantsById = new Map(
      this.db.tables.tenants.filter((t) => t.deletedAt === null).map((t) => [t.id, t])
    );
    const tenants = Array.from(tenantsById.values())
      .map((t) => ({ id: t.id, name: t.name, slug: t.slug }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const schools = this.db.tables.schools
      .filter((s) => s.deletedAt === null)
      .map((s) => ({ id: s.id, tenantId: s.tenantId, name: s.name, code: s.code }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const campuses = this.db.tables.campuses
      .filter((c) => c.deletedAt === null)
      .map((c) => ({
        id: c.id,
        tenantId: c.tenantId,
        schoolId: c.schoolId,
        name: c.name,
        code: c.code,
        isDefault: c.isDefault,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const roles = this.buildRoleItems();
    return { tenantsById, tenants, schools, campuses, roles };
  }

  @Get('users')
  listAllUsers(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);

    return this.withPlatformRead(ctx.userId, () => {
      const { tenantsById, tenants, schools, campuses, roles } = this.buildPlatformDirectoryRefs();

      const users: PlatformUserSummary[] = this.db.tables.users
        .filter((u) => u.deletedAt === null)
        .map((u) => this.buildPlatformUserSummary(u.id, tenantsById))
        .filter((u): u is PlatformUserSummary => u !== null)
        .sort((a, b) => a.fullName.localeCompare(b.fullName));

      return { users, tenants, schools, campuses, roles };
    });
  }

  @Get('users/export')
  async exportUsers(
    @Query() rawQuery: Record<string, unknown>,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const query = userExportQuerySchema.parse(rawQuery);
    const search = (query.search ?? '').trim().toLowerCase();

    const filtered = this.withPlatformRead(ctx.userId, () => {
      const { tenantsById } = this.buildPlatformDirectoryRefs();
      const allUsers: PlatformUserSummary[] = this.db.tables.users
        .filter((u) => u.deletedAt === null)
        .map((u) => this.buildPlatformUserSummary(u.id, tenantsById))
        .filter((u): u is PlatformUserSummary => u !== null)
        .sort((a, b) => a.fullName.localeCompare(b.fullName));

      return allUsers.filter((u) => {
        if (query.status !== 'ALL' && u.status !== query.status) return false;
        if (query.accessType === 'ADMIN' && !u.isPlatformAdmin) return false;
        if (
          query.accessType === 'ORG_ADMIN' &&
          (u.isPlatformAdmin || u.tenantMemberships.length === 0)
        ) {
          return false;
        }
        if (
          query.accessType === 'SCHOOL_MEMBER' &&
          (u.isPlatformAdmin || u.tenantMemberships.length > 0 || u.schoolMemberships.length === 0)
        ) {
          return false;
        }
        if (
          query.accessType === 'UNASSIGNED' &&
          (u.isPlatformAdmin || u.tenantMemberships.length > 0 || u.schoolMemberships.length > 0)
        ) {
          return false;
        }
        if (query.security === '2FA_ON' && !u.twoFactorEnabled) return false;
        if (query.security === '2FA_OFF' && u.twoFactorEnabled) return false;
        if (query.security === 'UNVERIFIED' && u.emailVerified) return false;
        if (!search) return true;
        const orgs = u.tenantMemberships.map((m) => m.tenantName).join(' ').toLowerCase();
        const schs = u.schoolMemberships
          .map((m) => `${m.schoolName} ${m.schoolCode}`)
          .join(' ')
          .toLowerCase();
        const roleNames = Array.from(
          new Set(u.schoolMemberships.flatMap((m) => m.roles.map((r) => r.name)))
        )
          .join(' ')
          .toLowerCase();
        return (
          u.fullName.toLowerCase().includes(search) ||
          u.email.toLowerCase().includes(search) ||
          (u.userCode ?? '').toLowerCase().includes(search) ||
          u.id.toLowerCase().includes(search) ||
          orgs.includes(search) ||
          schs.includes(search) ||
          roleNames.includes(search)
        );
      });
    });

    const columns: ExportColumnDef<PlatformUserSummary>[] = [
      { header: 'User ID', key: 'userCode', width: 16, asText: true, value: (u) => u.userCode ?? '' },
      { header: 'Full Name', key: 'fullName', width: 24, value: (u) => u.fullName },
      { header: 'Email', key: 'email', width: 28, value: (u) => u.email },
      {
        header: 'Account Type',
        key: 'accountType',
        width: 20,
        value: (u) =>
          u.isPlatformAdmin
            ? 'Platform Admin'
            : u.tenantMemberships.length > 0
              ? 'Organization Admin'
              : u.schoolMemberships.length > 0
                ? 'School Member'
                : 'Unassigned',
      },
      {
        header: 'Status',
        key: 'status',
        width: 14,
        value: (u) =>
          u.status === 'ACTIVE' ? 'Active' : u.status === 'SUSPENDED' ? 'Suspended' : 'Inactive',
      },
      {
        header: 'Email Verified',
        key: 'emailVerified',
        width: 15,
        value: (u) => (u.emailVerified ? 'Yes' : 'No'),
      },
      {
        header: '2FA',
        key: 'twoFactor',
        width: 18,
        value: (u) =>
          !u.twoFactorEnabled
            ? 'Off'
            : u.twoFactorMethod === 'EMAIL_OTP'
              ? 'Email OTP'
              : 'Authenticator App',
      },
      {
        header: 'Organizations',
        key: 'organizations',
        width: 26,
        value: (u) => u.tenantMemberships.map((tm) => tm.tenantName).join('; ') || '—',
      },
      {
        header: 'Schools',
        key: 'schools',
        width: 28,
        value: (u) =>
          u.schoolMemberships.map((sm) => `${sm.schoolName} (${sm.schoolCode})`).join('; ') || '—',
      },
      {
        header: 'Roles',
        key: 'roles',
        width: 26,
        value: (u) => {
          const names = Array.from(
            new Set(u.schoolMemberships.flatMap((sm) => sm.roles.map((r) => r.name)))
          );
          if (u.isPlatformAdmin) names.unshift('Platform Admin');
          return names.join('; ') || '—';
        },
      },
      {
        header: 'Joined',
        key: 'createdAt',
        width: 14,
        value: (u) => parseExportDate(u.createdAt),
      },
      {
        header: 'Updated',
        key: 'updatedAt',
        width: 14,
        value: (u) => parseExportDate(u.updatedAt),
      },
    ];

    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename = sanitizeExportFilename(`darasa360-users-${dateStamp}`, query.format);

    this.audit.record({
      tenantId: null,
      schoolId: null,
      campusId: null,
      actorUserId: ctx.userId,
      action: 'platform.users.exported',
      entityType: 'user',
      entityId: null,
      metadata: {
        format: query.format,
        count: filtered.length,
        status: query.status,
        accessType: query.accessType,
        security: query.security,
        hasSearch: Boolean(search),
      },
      correlationId: req.correlationId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });

    if (query.format === 'xlsx') {
      const filterParts = [
        query.accessType === 'ALL' ? 'All account types' : query.accessType,
        query.security === 'ALL' ? 'All security' : query.security,
        query.status === 'ALL' ? 'All statuses' : query.status,
        search ? `Search: "${query.search!.trim()}"` : null,
      ].filter((part): part is string => Boolean(part));

      const buffer = await buildXlsxBuffer('Users', columns, filtered, {
        title: 'Darasa360',
        subtitle: 'Users & Memberships Directory Report',
        metadata: [
          { label: 'Exported', value: formatExportDate(new Date()) },
          { label: 'Records', value: String(filtered.length) },
          { label: 'Filters', value: filterParts.join(' · ') },
          ...(ctx.email ? [{ label: 'By', value: ctx.email }] : []),
        ],
      });
      return reply
        .header(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        )
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .header('X-Content-Type-Options', 'nosniff')
        .send(buffer);
    }

    const csv = buildCsvBuffer(columns, filtered);
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(csv);
  }

  @Post('users')
  @HttpCode(201)
  async createPlatformUser(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const body = createPlatformUserSchema.parse(rawBody);

    const normalizedEmail = body.email.trim().toLowerCase();
    const jwtSecret = this.config.get().jwtAccessSecret;
    const requireEmail = Boolean(getContactVerificationPolicy(this.db).requireEmail);

    if (
      requireEmail &&
      !verifyEmailVerificationProof(body.emailVerificationToken, ctx.userId, normalizedEmail, jwtSecret)
    ) {
      throw new ApiError(
        400,
        'EMAIL_VERIFICATION_REQUIRED',
        'Please verify this email address with an OTP code before creating the user.'
      );
    }

    const emailVerified = Boolean(
      body.emailVerificationToken &&
        verifyEmailVerificationProof(body.emailVerificationToken, ctx.userId, normalizedEmail, jwtSecret)
    );

    const existing = this.identity.findRawByEmail(normalizedEmail);
    if (existing) {
      throw new ApiError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
    }

    const created = this.db.transaction(() => {
      const now = new Date().toISOString();
      const userId = generateUuid();
      const userCode = this.db.generateNextUserCode();
      this.db.insertUser({
        id: userId,
        userCode,
        email: normalizedEmail,
        passwordHash: hashPassword(body.password),
        fullName: body.fullName.trim(),
        status: body.status,
        isPlatformAdmin: false,
        mustChangePassword: true,
        emailVerified,
        emailVerifiedAt: emailVerified ? now : null,
        emailVerificationTokenHash: null,
        emailVerificationExpiresAt: null,
        twoFactorEnabled: false,
        twoFactorMethod: null,
        twoFactorSecretEncrypted: null,
        twoFactorEmailOtpHash: null,
        twoFactorEmailOtpExpiresAt: null,
        twoFactorRecoveryCodesHash: [],
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });

      let workspaceLabel: string | null = null;
      let roleLabel: string | null = null;

      if (body.tenantId) {
        const tenant = this.tenancy.getTenantById(body.tenantId);
        if (!tenant) {
          throw new ApiError(404, 'TENANT_NOT_FOUND', 'Organization not found.');
        }
        workspaceLabel = tenant.name;
        roleLabel = 'Organization Administrator';
        this.memberships.addTenantMembership({
          tenantId: tenant.id,
          userId,
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });
      }

      if (body.schoolId && body.roleKey) {
        const school = this.tenancy.getSchoolById(body.schoolId);
        if (!school) {
          throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found.');
        }
        const roleObj = this.rbac.getRoleByKey(body.roleKey, school.tenantId);
        workspaceLabel = school.name;
        roleLabel = roleObj?.name ?? body.roleKey;
        this.memberships.addSchoolMembership({
          tenantId: school.tenantId,
          schoolId: school.id,
          userId,
          scope: body.scope ?? 'SCHOOL',
          campusIds: body.scope === 'CAMPUS' ? (body.campusIds ?? []) : undefined,
          roleKey: body.roleKey,
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });
      }

      this.audit.record({
        tenantId: null,
        schoolId: null,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'platform.user.created',
        entityType: 'user',
        entityId: userId,
        metadata: {
          userCode,
          email: normalizedEmail,
          status: body.status,
          isPlatformAdmin: false,
          mustChangePassword: true,
          emailVerified,
          initialTenantId: body.tenantId ?? null,
          initialSchoolId: body.schoolId ?? null,
        },
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      const tenantsById = new Map(
        this.db.tables.tenants.filter((t) => t.deletedAt === null).map((t) => [t.id, t])
      );
      const user = this.buildPlatformUserSummary(userId, tenantsById);
      return { user, userCode, workspaceLabel, roleLabel };
    });

    const emailDelivery = await this.mail.sendAccountCreatedEmail({
      to: normalizedEmail,
      fullName: body.fullName.trim(),
      userCode: created.userCode,
      temporaryPassword: body.password,
      workspaceLabel: created.workspaceLabel,
      roleLabel: created.roleLabel,
      baseUrl: getRequestBaseUrl(req),
    });

    return { user: created.user, emailDelivery };
  }

  @Get('users/:userId')
  getUserById(@Param('userId') userId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);

    return this.withPlatformRead(ctx.userId, () => {
      const { tenantsById, tenants, schools, campuses, roles } = this.buildPlatformDirectoryRefs();
      const user = this.buildPlatformUserSummary(userId, tenantsById);
      if (!user) {
        throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
      }
      return { user, tenants, schools, campuses, roles };
    });
  }

  @Patch('users/:userId')
  updatePlatformUser(
    @Param('userId') userId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const body = updatePlatformUserSchema.parse(rawBody);

    if (userId === ctx.userId && body.status !== undefined && body.status !== 'ACTIVE') {
      throw new ApiError(
        400,
        'CANNOT_DISABLE_SELF',
        'You cannot suspend or deactivate your own administrator account.'
      );
    }

    return this.db.transaction(() => {
      const target = this.identity.findRawById(userId);
      if (!target) {
        throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
      }
      const patch: { fullName?: string; status?: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED' } = {};
      if (body.fullName !== undefined) patch.fullName = body.fullName;
      if (body.status !== undefined) patch.status = body.status;

      const updated = this.db.updateUser(userId, patch);
      if (!updated) {
        throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
      }

      this.audit.record({
        tenantId: null,
        schoolId: null,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'platform.user.updated',
        entityType: 'user',
        entityId: userId,
        metadata: {
          previousFullName: target.fullName,
          fullName: updated.fullName,
          previousStatus: target.status,
          status: updated.status,
        },
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      const tenantsById = new Map(
        this.db.tables.tenants.filter((t) => t.deletedAt === null).map((t) => [t.id, t])
      );
      const user = this.buildPlatformUserSummary(userId, tenantsById);
      return { user };
    });
  }

  @Patch('users/:userId/status')
  updateUserStatus(
    @Param('userId') userId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const body = updateUserStatusSchema.parse(rawBody);

    if (userId === ctx.userId && body.status !== 'ACTIVE') {
      throw new ApiError(
        400,
        'CANNOT_DISABLE_SELF',
        'You cannot suspend or deactivate your own administrator account.'
      );
    }

    return this.db.transaction(() => {
      const target = this.identity.findRawById(userId);
      if (!target) {
        throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
      }
      const updated = this.db.updateUser(userId, { status: body.status });
      if (!updated) {
        throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
      }
      this.audit.record({
        tenantId: null,
        schoolId: null,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'platform.user.status.updated',
        entityType: 'user',
        entityId: userId,
        metadata: { previousStatus: target.status, status: body.status },
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return { user: this.identity.getSafeUser(userId) };
    });
  }

  @Post('users/:userId/tenant-memberships')
  @HttpCode(201)
  addUserTenantMembership(
    @Param('userId') userId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const body = platformTenantMembershipSchema.parse(rawBody);

    const target = this.identity.findRawById(userId);
    if (!target) throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
    const tenant = this.tenancy.getTenantById(body.tenantId);
    if (!tenant) throw new ApiError(404, 'TENANT_NOT_FOUND', 'Organization not found.');

    const membership = this.db.transaction(() =>
      this.memberships.addTenantMembership({
        tenantId: tenant.id,
        userId: target.id,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    return {
      membership: {
        id: membership.id,
        tenantId: tenant.id,
        tenantName: tenant.name,
        tenantSlug: tenant.slug,
        status: membership.status,
        createdAt: membership.createdAt,
      },
    };
  }

  @Patch('users/:userId/tenant-memberships/:membershipId')
  updateUserTenantMembership(
    @Param('userId') userId: string,
    @Param('membershipId') membershipId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const body = updateMembershipStatusSchema.parse(rawBody);

    return this.db.transaction(() => {
      const existing = this.db.tables.tenantMemberships.find(
        (m) => m.id === membershipId && m.userId === userId && m.deletedAt === null
      );
      if (!existing) {
        throw new ApiError(404, 'MEMBERSHIP_NOT_FOUND', 'Organization membership not found.');
      }
      const updated = this.db.updateTenantMembership(existing.id, { status: body.status });
      this.audit.record({
        tenantId: existing.tenantId,
        schoolId: null,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'platform.tenant_membership.updated',
        entityType: 'tenant_membership',
        entityId: existing.id,
        metadata: { userId, previousStatus: existing.status, status: body.status },
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return { membership: updated };
    });
  }

  @Delete('users/:userId/tenant-memberships/:membershipId')
  removeUserTenantMembership(
    @Param('userId') userId: string,
    @Param('membershipId') membershipId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);

    return this.db.transaction(() => {
      const existing = this.db.tables.tenantMemberships.find(
        (m) => m.id === membershipId && m.userId === userId && m.deletedAt === null
      );
      if (!existing) {
        throw new ApiError(404, 'MEMBERSHIP_NOT_FOUND', 'Organization membership not found.');
      }
      this.db.softDeleteTenantMembership(existing.id);
      this.audit.record({
        tenantId: existing.tenantId,
        schoolId: null,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'platform.tenant_membership.removed',
        entityType: 'tenant_membership',
        entityId: existing.id,
        metadata: { userId },
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return { ok: true };
    });
  }

  @Post('users/:userId/school-memberships')
  @HttpCode(201)
  addUserSchoolMembership(
    @Param('userId') userId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const body = platformSchoolMembershipSchema.parse(rawBody);

    const target = this.identity.findRawById(userId);
    if (!target) throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
    const school = this.tenancy.getSchoolById(body.schoolId);
    if (!school) throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found.');

    const summary = this.db.transaction(() =>
      this.memberships.addSchoolMembership({
        tenantId: school.tenantId,
        schoolId: school.id,
        userId: target.id,
        scope: body.scope,
        campusIds: body.campusIds,
        roleKey: body.roleKey,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );

    const row = this.memberships.getSchoolMembershipById(summary.id);
    return {
      membership: row ? this.buildPlatformMembershipSummary(row) : summary,
    };
  }

  @Patch('memberships/:membershipId')
  updateSchoolMembership(
    @Param('membershipId') membershipId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const body = updateMembershipSchema.parse(rawBody);

    return this.db.transaction(() => {
      const existing = this.memberships.getSchoolMembershipById(membershipId);
      if (!existing) {
        throw new ApiError(404, 'MEMBERSHIP_NOT_FOUND', 'Membership not found.');
      }

      const targetSchool = body.schoolId
        ? this.tenancy.getSchoolById(body.schoolId)
        : this.tenancy.getSchoolById(existing.schoolId);
      if (!targetSchool) {
        throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'Target school not found.');
      }

      const nextScope = body.scope ?? existing.scope;
      const nextStatus = body.status ?? existing.status;

      const updated = this.db.updateSchoolMembership(existing.id, {
        tenantId: targetSchool.tenantId,
        schoolId: targetSchool.id,
        scope: nextScope,
        status: nextStatus,
      });
      if (!updated) {
        throw new ApiError(404, 'MEMBERSHIP_NOT_FOUND', 'Membership not found.');
      }

      const schoolChanged = targetSchool.id !== existing.schoolId;
      if (nextScope === 'SCHOOL') {
        this.db.replaceCampusMemberships(
          updated.id,
          targetSchool.tenantId,
          targetSchool.id,
          []
        );
      } else if (body.campusIds !== undefined || schoolChanged) {
        let targetCampusIds = body.campusIds ?? [];
        if (targetCampusIds.length === 0) {
          const def = this.tenancy.getDefaultCampus(targetSchool.tenantId, targetSchool.id);
          if (def) targetCampusIds = [def.id];
        }
        this.db.replaceCampusMemberships(
          updated.id,
          targetSchool.tenantId,
          targetSchool.id,
          targetCampusIds
        );
      }

      if (body.roleIds !== undefined) {
        const uniqueRoleIds = Array.from(new Set(body.roleIds));
        const validRoles = uniqueRoleIds.map((rid) => {
          const r = this.rbac.getRoleById(rid);
          if (!r || (r.tenantId != null && r.tenantId !== targetSchool.tenantId)) {
            throw new ApiError(
              400,
              'INVALID_ROLE',
              'One or more selected roles are not valid for the target organization.'
            );
          }
          return r;
        });

        const existingRoleLinks = this.db.tables.membershipRoles.filter(
          (mr) => mr.schoolMembershipId === updated.id
        );
        const existingRoleIds = new Set(existingRoleLinks.map((mr) => mr.roleId));
        const nextRoleIds = new Set(validRoles.map((r) => r.id));

        for (const oldLink of existingRoleLinks) {
          if (!nextRoleIds.has(oldLink.roleId)) {
            this.db.deleteMembershipRole(updated.id, oldLink.roleId);
          }
        }
        const now = new Date().toISOString();
        for (const role of validRoles) {
          if (!existingRoleIds.has(role.id)) {
            this.db.insertMembershipRole({
              id: generateUuid(),
              schoolMembershipId: updated.id,
              roleId: role.id,
              grantedBy: ctx.userId,
              grantedAt: now,
            });
          }
        }
      }

      this.audit.record({
        tenantId: updated.tenantId,
        schoolId: updated.schoolId,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'platform.membership.updated',
        entityType: 'school_membership',
        entityId: updated.id,
        metadata: {
          userId: updated.userId,
          schoolId: updated.schoolId,
          scope: updated.scope,
          status: updated.status,
          campusCount: body.campusIds?.length,
          roleCount: body.roleIds?.length,
        },
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      return { membership: this.buildPlatformMembershipSummary(updated) };
    });
  }

  @Delete('memberships/:membershipId')
  removeSchoolMembership(
    @Param('membershipId') membershipId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);

    return this.db.transaction(() => {
      const existing = this.memberships.getSchoolMembershipById(membershipId);
      if (!existing) {
        throw new ApiError(404, 'MEMBERSHIP_NOT_FOUND', 'Membership not found.');
      }
      this.db.softDeleteSchoolMembership(existing.id);
      this.audit.record({
        tenantId: existing.tenantId,
        schoolId: existing.schoolId,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'platform.membership.removed',
        entityType: 'school_membership',
        entityId: existing.id,
        metadata: { userId: existing.userId },
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return { ok: true };
    });
  }
}
