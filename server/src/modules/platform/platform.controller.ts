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
  platformOrganizationMembershipSchema,
  schoolExportQuerySchema,
  updateMembershipSchema,
  updateMembershipStatusSchema,
  updatePlatformUserSchema,
  updateRolePermissionsSchema,
  updateUserStatusSchema,
  userExportQuerySchema,
} from './platform.schema.ts';
import {
  getContactVerificationPolicy,
  verifyEmailVerificationProof,
} from '../../common/utils/contact-verification.ts';
import type { ConfigService } from '../../config/config.service.ts';
import {
  buildCsvBuffer,
  buildXlsxBuffer,
  formatExportDate,
  parseExportDate,
  sanitizeExportFilename,
  type ExportColumnDef,
} from '../../common/utils/export.helpers.ts';
import type {
  PlatformBranchItem,
  PlatformMembershipSummary,
  PlatformOverviewStats,
  PlatformRoleItem,
  PlatformSchoolItem,
  PlatformOrganizationMembershipItem,
  PlatformUserSummary,
} from './platform.types.ts';
import {
  buildStaffExportColumns,
  formatStaffStatusLabel,
  type StaffExportRow,
  type StaffWithAssignments,
} from '../staff/index.ts';
import {
  buildStudentExportColumns,
  formatStudentStatusLabel,
  type StudentExportRow,
  type StudentSummaryStats,
  type StudentWithGuardians,
} from '../students/index.ts';
import { generateUuid, hashPassword } from '../../core/crypto.ts';
import type { DarasaDatabase, DbSchoolMembershipRow } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import type { AuditService } from '../audit/index.ts';
import type { AuthzService } from '../authz/index.ts';
import type { IdentityService } from '../identity/index.ts';
import type { MailService } from '../mail/index.ts';
import type { MembershipService } from '../memberships/index.ts';
import {
  LOCKED_PLATFORM_ADMIN_PERMISSIONS,
  LOCKED_ORGANIZATION_ADMIN_PERMISSIONS,
  type RbacService,
} from '../rbac/index.ts';
import type { OrganizationsService } from '../organizations/index.ts';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import {
  getAuthContext,
  getRequestBaseUrl,
  type AuthFastifyRequest,
} from '../../common/utils/http.helpers.ts';
import { TOKENS } from '../../common/constants/tokens.ts';

@Controller('platform')
@UseGuards(JwtAuthGuard)
export class PlatformController {
  constructor(
    @Inject(TOKENS.CONFIG) private readonly config: ConfigService,
    @Inject(TOKENS.DB) private readonly db: DarasaDatabase,
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService,
    @Inject(TOKENS.ORGANIZATIONS) private readonly organizations: OrganizationsService,
    @Inject(TOKENS.IDENTITY) private readonly identity: IdentityService,
    @Inject(TOKENS.MEMBERSHIPS) private readonly memberships: MembershipService,
    @Inject(TOKENS.RBAC) private readonly rbac: RbacService,
    @Inject(TOKENS.AUDIT) private readonly audit: AuditService,
    @Inject(TOKENS.MAIL) private readonly mail: MailService
  ) {}

  private withPlatformRead<T>(userId: string, fn: () => T): T {
    return this.db.withRls(
      { currentOrganizationId: null, currentUserId: userId, systemBypass: true },
      fn
    );
  }

  private buildPlatformMembershipSummary(m: DbSchoolMembershipRow): PlatformMembershipSummary {
    const user = this.db.tables.users.find((u) => u.id === m.userId && u.deletedAt === null);
    const organization = this.db.tables.organizations.find((t) => t.id === m.organizationId && t.deletedAt === null);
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
      organizationId: m.organizationId,
      organizationName: organization?.name ?? 'Unknown Organization',
      organizationSlug: organization?.slug ?? '',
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
    const organizationsById = new Map(
      this.db.tables.organizations.filter((t) => t.deletedAt === null).map((t) => [t.id, t])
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
        const organization = role.organizationId ? organizationsById.get(role.organizationId) : null;
        return {
          ...role,
          organizationName: organization?.name ?? null,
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
      const organizations = this.db.tables.organizations.filter((t) => t.deletedAt === null);
      const schools = this.db.tables.schools.filter((s) => s.deletedAt === null);
      const branches = this.db.tables.campuses.filter((c) => c.deletedAt === null);
      const users = this.db.tables.users.filter((u) => u.deletedAt === null);
      const staff = this.db.tables.staffProfiles.filter((s) => s.deletedAt === null);
      const students = this.db.tables.students.filter((s) => s.deletedAt === null);
      const schoolMemberships = this.db.tables.schoolMemberships.filter(
        (m) => m.deletedAt === null
      );
      const organizationMemberships = this.db.tables.organizationMemberships.filter(
        (m) => m.deletedAt === null
      );

      return {
        organizations: organizations.length,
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
        memberships: schoolMemberships.length + organizationMemberships.length,
      };
    });

    return { stats };
  }

  @Get('schools')
  listAllSchools(@Query() rawQuery: Record<string, unknown>, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const organizationFilter =
      typeof rawQuery.organizationId === 'string' && rawQuery.organizationId && rawQuery.organizationId !== 'ALL'
        ? rawQuery.organizationId
        : null;
    const statusFilter =
      rawQuery.status === 'ACTIVE' || rawQuery.status === 'INACTIVE' || rawQuery.status === 'SUSPENDED'
        ? rawQuery.status
        : null;
    const search = typeof rawQuery.search === 'string' ? rawQuery.search.trim().toLowerCase() : '';

    return this.withPlatformRead(ctx.userId, () => {
      const organizations = this.db.tables.organizations
        .filter((t) => t.deletedAt === null)
        .map((t) => ({ id: t.id, name: t.name, slug: t.slug }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const organizationsById = new Map(organizations.map((t) => [t.id, t]));

      const schools: PlatformSchoolItem[] = this.db.tables.schools
        .filter((s) => s.deletedAt === null)
        .filter((s) => (!organizationFilter ? true : s.organizationId === organizationFilter))
        .filter((s) => (!statusFilter ? true : s.status === statusFilter))
        .filter((s) => {
          if (!search) return true;
          const organizationName = organizationsById.get(s.organizationId)?.name ?? '';
          return (
            s.name.toLowerCase().includes(search) ||
            s.code.toLowerCase().includes(search) ||
            organizationName.toLowerCase().includes(search)
          );
        })
        .map((s) => {
          const organization = organizationsById.get(s.organizationId);
          const campusCount = this.db.tables.campuses.filter(
            (c) => c.schoolId === s.id && c.organizationId === s.organizationId && c.deletedAt === null
          ).length;
          return {
            ...s,
            organizationName: organization?.name ?? 'Unknown Organization',
            organizationSlug: organization?.slug ?? '',
            campusCount,
          };
        })
        .sort((a, b) => {
          if (a.organizationName !== b.organizationName) return a.organizationName.localeCompare(b.organizationName);
          return a.name.localeCompare(b.name);
        });

      return { schools, organizations };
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
    const organizationFilter = query.organizationId && query.organizationId !== 'ALL' ? query.organizationId : null;
    const search = (query.search ?? '').trim().toLowerCase();

    const { organizations, filtered } = this.withPlatformRead(ctx.userId, () => {
      const organizationList = this.db.tables.organizations
        .filter((t) => t.deletedAt === null)
        .map((t) => ({ id: t.id, name: t.name, slug: t.slug }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const organizationsById = new Map(organizationList.map((t) => [t.id, t]));

      const rows: PlatformSchoolItem[] = this.db.tables.schools
        .filter((s) => s.deletedAt === null)
        .filter((s) => (!organizationFilter ? true : s.organizationId === organizationFilter))
        .filter((s) =>
          query.operatingModel === 'ALL' ? true : s.operatingModel === query.operatingModel
        )
        .filter((s) =>
          query.schoolType === 'ALL' ? true : (s.schoolType ?? 'PRIVATE') === query.schoolType
        )
        .filter((s) => (query.status === 'ALL' ? true : s.status === query.status))
        .map((s) => {
          const organization = organizationsById.get(s.organizationId);
          const campusCount = this.db.tables.campuses.filter(
            (c) => c.schoolId === s.id && c.organizationId === s.organizationId && c.deletedAt === null
          ).length;
          return {
            ...s,
            organizationName: organization?.name ?? 'Unknown Organization',
            organizationSlug: organization?.slug ?? '',
            campusCount,
          };
        })
        .filter((s) => {
          if (!search) return true;
          return (
            s.name.toLowerCase().includes(search) ||
            s.code.toLowerCase().includes(search) ||
            s.organizationName.toLowerCase().includes(search) ||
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
          if (a.organizationName !== b.organizationName) return a.organizationName.localeCompare(b.organizationName);
          return a.name.localeCompare(b.name);
        });

      return { organizations: organizationList, filtered: rows };
    });

    type ExportSchool = (typeof filtered)[number];
    const columns: ExportColumnDef<ExportSchool>[] = [
      { header: 'Organization', key: 'organizationName', width: 26, value: (s) => s.organizationName },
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

    const matchedOrganization = organizationFilter ? organizations.find((t) => t.id === organizationFilter) : null;
    const fileBase = matchedOrganization ? `${matchedOrganization.name}-schools` : 'darasa360-schools';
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
        matchedOrganization ? `Org: ${matchedOrganization.name}` : 'All organizations',
        typeLabel,
        modelLabel,
        statusLabel,
        search ? `Search: "${query.search!.trim()}"` : null,
      ].filter((part): part is string => Boolean(part));

      const buffer = await buildXlsxBuffer('Schools', columns, filtered, {
        title: matchedOrganization?.name || 'Darasa360°',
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
    const organizationFilter =
      typeof rawQuery.organizationId === 'string' && rawQuery.organizationId && rawQuery.organizationId !== 'ALL'
        ? rawQuery.organizationId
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
      const organizations = this.db.tables.organizations
        .filter((t) => t.deletedAt === null)
        .map((t) => ({ id: t.id, name: t.name, slug: t.slug }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const organizationsById = new Map(organizations.map((t) => [t.id, t]));

      const allSchools = this.db.tables.schools.filter((s) => s.deletedAt === null);
      const schoolsById = new Map(allSchools.map((s) => [s.id, s]));

      const schools = allSchools
        .filter((s) => (!organizationFilter ? true : s.organizationId === organizationFilter))
        .map((s) => ({
          ...s,
          organizationName: organizationsById.get(s.organizationId)?.name ?? 'Unknown Organization',
          organizationSlug: organizationsById.get(s.organizationId)?.slug ?? '',
          campusCount: this.db.tables.campuses.filter(
            (c) => c.schoolId === s.id && c.deletedAt === null
          ).length,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));

      const branches: PlatformBranchItem[] = this.db.tables.campuses
        .filter((c) => c.deletedAt === null)
        .filter((c) => (!organizationFilter ? true : c.organizationId === organizationFilter))
        .filter((c) => (!schoolFilter ? true : c.schoolId === schoolFilter))
        .filter((c) => (!statusFilter ? true : c.status === statusFilter))
        .map((c) => {
          const organization = organizationsById.get(c.organizationId);
          const school = schoolsById.get(c.schoolId);
          return {
            ...c,
            county: c.county ?? (c.isDefault ? school?.county ?? null : null),
            subCounty: c.subCounty ?? (c.isDefault ? school?.subCounty ?? null : null),
            email: c.email ?? (c.isDefault ? school?.email ?? null : null),
            organizationName: organization?.name ?? 'Unknown Organization',
            organizationSlug: organization?.slug ?? '',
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
            b.organizationName.toLowerCase().includes(search) ||
            (b.county ?? '').toLowerCase().includes(search) ||
            (b.subCounty ?? '').toLowerCase().includes(search)
          );
        })
        .sort((a, b) => {
          if (a.organizationName !== b.organizationName) return a.organizationName.localeCompare(b.organizationName);
          if (a.schoolName !== b.schoolName) return a.schoolName.localeCompare(b.schoolName);
          if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
          return a.name.localeCompare(b.name);
        });

      return { branches, schools, organizations };
    });
  }

  @Get('staff')
  listAllStaff(@Query() rawQuery: Record<string, unknown>, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const organizationFilter =
      typeof rawQuery.organizationId === 'string' && rawQuery.organizationId && rawQuery.organizationId !== 'ALL'
        ? rawQuery.organizationId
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
      const organizationsById = new Map(
        this.db.tables.organizations.filter((t) => t.deletedAt === null).map((t) => [t.id, t])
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
        .filter((sp) => (!organizationFilter ? true : sp.organizationId === organizationFilter))
        .filter((sp) => (!schoolFilter ? true : sp.schoolId === schoolFilter));

      const archivedCount = scopedAll.filter((sp) => sp.deletedAt !== null).length;

      const staff: Array<StaffWithAssignments & { organizationName: string; schoolName: string }> =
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
              organizationName: organizationsById.get(sp.organizationId)?.name ?? 'Unknown Organization',
              schoolName: schoolsById.get(sp.schoolId)?.name ?? 'Unknown School',
              assignments,
            };
          })
          .sort((a, b) => a.fullName.localeCompare(b.fullName));

      return { staff, archivedCount };
    });
  }

  @Get('staff/export')
  async exportAllStaff(
    @Query() rawQuery: Record<string, unknown>,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const format = rawQuery.format === 'csv' ? 'csv' : 'xlsx';
    const organizationFilter =
      typeof rawQuery.organizationId === 'string' && rawQuery.organizationId && rawQuery.organizationId !== 'ALL'
        ? rawQuery.organizationId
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
    const searchRaw = typeof rawQuery.search === 'string' ? rawQuery.search.trim() : '';
    const search = searchRaw.toLowerCase();
    const archiveScope =
      rawQuery.archiveScope === 'archived' || rawQuery.archiveScope === 'all'
        ? rawQuery.archiveScope
        : 'active';

    const rows = this.withPlatformRead(ctx.userId, (): StaffExportRow[] => {
      const organizationsById = new Map(
        this.db.tables.organizations.filter((t) => t.deletedAt === null).map((t) => [t.id, t])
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

      return this.db.tables.staffProfiles
        .filter((sp) => (!organizationFilter ? true : sp.organizationId === organizationFilter))
        .filter((sp) => (!schoolFilter ? true : sp.schoolId === schoolFilter))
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
          const school = schoolsById.get(sp.schoolId);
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
            organizationName: organizationsById.get(sp.organizationId)?.name ?? 'Unknown Organization',
            schoolName: school?.name ?? 'Unknown School',
            schoolCode: school?.code ?? '',
            assignments,
          };
        })
        .sort((a, b) => a.fullName.localeCompare(b.fullName));
    });

    const columns = buildStaffExportColumns({ includeOrganization: true, includeSchool: true });
    const filename = sanitizeExportFilename('darasa360-all-staff', format);

    if (format === 'xlsx') {
      const filterParts = [
        organizationFilter ? 'Filtered organization' : 'All organizations',
        schoolFilter ? 'Filtered school' : 'All schools',
        statusFilter ? formatStaffStatusLabel(statusFilter) : 'All statuses',
        archiveScope === 'archived'
          ? 'Archived only'
          : archiveScope === 'all'
            ? 'Active & Archived'
            : 'Active records',
        searchRaw ? `Search: "${searchRaw}"` : null,
      ].filter((part): part is string => Boolean(part));

      const buffer = await buildXlsxBuffer('Staff', columns, rows, {
        title: 'Darasa360° Platform',
        subtitle: 'All Schools Staff & Teacher Directory Report',
        metadata: [
          { label: 'Exported', value: formatExportDate(new Date()) },
          { label: 'Records', value: String(rows.length) },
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

    const csv = buildCsvBuffer(columns, rows);
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(csv);
  }

  @Get('students')
  listAllStudents(@Query() rawQuery: Record<string, unknown>, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const organizationFilter =
      typeof rawQuery.organizationId === 'string' && rawQuery.organizationId && rawQuery.organizationId !== 'ALL'
        ? rawQuery.organizationId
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
    const parsedLimit =
      typeof rawQuery.limit === 'string' && rawQuery.limit.trim() !== ''
        ? Number.parseInt(rawQuery.limit, 10)
        : NaN;
    const limit =
      Number.isFinite(parsedLimit) && parsedLimit > 0
        ? Math.min(parsedLimit, 200)
        : null;
    const archiveScope =
      rawQuery.archiveScope === 'archived' || rawQuery.archiveScope === 'all'
        ? rawQuery.archiveScope
        : 'active';

    return this.withPlatformRead(ctx.userId, () => {
      const organizationsById = new Map(
        this.db.tables.organizations.filter((t) => t.deletedAt === null).map((t) => [t.id, t])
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

      const allOrganizationStudents = this.db.tables.students
        .filter((s) => (!organizationFilter ? true : s.organizationId === organizationFilter))
        .filter((s) => (!schoolFilter ? true : s.schoolId === schoolFilter));

      const activeAll = allOrganizationStudents.filter((s) => s.deletedAt === null);
      const archivedCount = allOrganizationStudents.length - activeAll.length;
      const scopedAll =
        archiveScope === 'archived'
          ? allOrganizationStudents.filter((s) => s.deletedAt !== null)
          : archiveScope === 'all'
            ? allOrganizationStudents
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
            (!organizationFilter || sg.organizationId === organizationFilter) &&
            (!schoolFilter || sg.schoolId === schoolFilter)
        ).length,
        archived: archivedCount,
      };

      const matchedStudents: Array<StudentWithGuardians & { organizationName: string; schoolName: string }> =
        scopedAll
          .filter((s) => (!statusFilter ? true : s.status === statusFilter))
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
              organizationName: organizationsById.get(s.organizationId)?.name ?? 'Unknown Organization',
              schoolName: schoolsById.get(s.schoolId)?.name ?? 'Unknown School',
              guardians,
            };
          })
          .filter((s) => {
            if (!search) return true;
            const searchDigits = search.replace(/\D/g, '');
            const fullName = [s.firstName, s.middleName, s.lastName]
              .filter(Boolean)
              .join(' ')
              .toLowerCase();
            return (
              fullName.includes(search) ||
              s.admissionNumber.toLowerCase().includes(search) ||
              (s.nationalNemisUpi ?? '').toLowerCase().includes(search) ||
              s.guardians.some((g) => {
                if (g.phone.toLowerCase().includes(search)) return true;
                if (searchDigits.length >= 3) {
                  return g.phone.replace(/\D/g, '').includes(searchDigits);
                }
                return false;
              })
            );
          })
          .sort((a, b) => a.admissionNumber.localeCompare(b.admissionNumber));

      const students = limit !== null ? matchedStudents.slice(0, limit) : matchedStudents;
      return { students, total: matchedStudents.length, stats };
    });
  }

  @Get('students/export')
  async exportAllStudents(
    @Query() rawQuery: Record<string, unknown>,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const format = rawQuery.format === 'csv' ? 'csv' : 'xlsx';
    const organizationFilter =
      typeof rawQuery.organizationId === 'string' && rawQuery.organizationId && rawQuery.organizationId !== 'ALL'
        ? rawQuery.organizationId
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
    const searchRaw = typeof rawQuery.search === 'string' ? rawQuery.search.trim() : '';
    const search = searchRaw.toLowerCase();
    const archiveScope =
      rawQuery.archiveScope === 'archived' || rawQuery.archiveScope === 'all'
        ? rawQuery.archiveScope
        : 'active';

    const rows = this.withPlatformRead(ctx.userId, (): StudentExportRow[] => {
      const organizationsById = new Map(
        this.db.tables.organizations.filter((t) => t.deletedAt === null).map((t) => [t.id, t])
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

      return this.db.tables.students
        .filter((s) => (!organizationFilter ? true : s.organizationId === organizationFilter))
        .filter((s) => (!schoolFilter ? true : s.schoolId === schoolFilter))
        .filter((s) =>
          archiveScope === 'archived'
            ? s.deletedAt !== null
            : archiveScope === 'all'
              ? true
              : s.deletedAt === null
        )
        .filter((s) => (!statusFilter ? true : s.status === statusFilter))
        .filter((s) => {
          if (!search) return true;
          const fullName = `${s.firstName} ${s.middleName ?? ''} ${s.lastName}`.toLowerCase();
          return (
            fullName.includes(search) ||
            s.admissionNumber.toLowerCase().includes(search) ||
            s.gradeLevel.toLowerCase().includes(search) ||
            (s.stream ?? '').toLowerCase().includes(search) ||
            (s.nationalNemisUpi ?? '').toLowerCase().includes(search)
          );
        })
        .map((s) => {
          const school = schoolsById.get(s.schoolId);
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
            .filter((item): item is NonNullable<typeof item> => item !== null)
            .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
          return {
            ...s,
            campusName: campusesById.get(s.campusId)?.name,
            organizationName: organizationsById.get(s.organizationId)?.name ?? 'Unknown Organization',
            schoolName: school?.name ?? 'Unknown School',
            schoolCode: school?.code ?? '',
            guardians,
          };
        })
        .sort((a, b) => a.admissionNumber.localeCompare(b.admissionNumber));
    });

    const columns = buildStudentExportColumns({ includeOrganization: true, includeSchool: true });
    const filename = sanitizeExportFilename('darasa360-all-students', format);

    if (format === 'xlsx') {
      const filterParts = [
        organizationFilter ? 'Filtered organization' : 'All organizations',
        schoolFilter ? 'Filtered school' : 'All schools',
        statusFilter ? formatStudentStatusLabel(statusFilter) : 'All statuses',
        archiveScope === 'archived'
          ? 'Archived only'
          : archiveScope === 'all'
            ? 'Active & Archived'
            : 'Active records',
        searchRaw ? `Search: "${searchRaw}"` : null,
      ].filter((part): part is string => Boolean(part));

      const buffer = await buildXlsxBuffer('Students', columns, rows, {
        title: 'Darasa360° Platform',
        subtitle: 'All Schools Student Enrollment & Guardian Registry',
        metadata: [
          { label: 'Exported', value: formatExportDate(new Date()) },
          { label: 'Records', value: String(rows.length) },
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

    const csv = buildCsvBuffer(columns, rows);
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(csv);
  }

  @Get('roles')
  listAllRoles(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);

    return this.withPlatformRead(ctx.userId, () => ({
      roles: this.buildRoleItems(),
      permissions: this.rbac.listPermissions(),
      lockedOrganizationAdminPermissions: LOCKED_ORGANIZATION_ADMIN_PERMISSIONS,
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
      if (role.key === 'organization_admin') {
        const missing = LOCKED_ORGANIZATION_ADMIN_PERMISSIONS.filter((k) => !nextSet.has(k));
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
        organizationId: role.organizationId ?? null,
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
        requestId: req.requestId,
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
    const organizationFilter =
      typeof rawQuery.organizationId === 'string' && rawQuery.organizationId && rawQuery.organizationId !== 'ALL'
        ? rawQuery.organizationId
        : null;
    const schoolFilter =
      typeof rawQuery.schoolId === 'string' && rawQuery.schoolId && rawQuery.schoolId !== 'ALL'
        ? rawQuery.schoolId
        : null;

    return this.withPlatformRead(ctx.userId, () => {
      const memberships = this.db.tables.schoolMemberships
        .filter((m) => m.deletedAt === null)
        .filter((m) => (!organizationFilter ? true : m.organizationId === organizationFilter))
        .filter((m) => (!schoolFilter ? true : m.schoolId === schoolFilter))
        .map((m) => this.buildPlatformMembershipSummary(m))
        .sort((a, b) => {
          if (a.organizationName !== b.organizationName) return a.organizationName.localeCompare(b.organizationName);
          if (a.schoolName !== b.schoolName) return a.schoolName.localeCompare(b.schoolName);
          return a.userFullName.localeCompare(b.userFullName);
        });

      const organizations = this.db.tables.organizations
        .filter((t) => t.deletedAt === null)
        .map((t) => ({ id: t.id, name: t.name, slug: t.slug }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const schools = this.db.tables.schools
        .filter((s) => s.deletedAt === null)
        .map((s) => ({ id: s.id, organizationId: s.organizationId, name: s.name, code: s.code }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const campuses = this.db.tables.campuses
        .filter((c) => c.deletedAt === null)
        .map((c) => ({
          id: c.id,
          organizationId: c.organizationId,
          schoolId: c.schoolId,
          name: c.name,
          code: c.code,
          isDefault: c.isDefault,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const roles = this.buildRoleItems();

      return { memberships, organizations, schools, campuses, roles };
    });
  }

  private buildPlatformUserSummary(
    userId: string,
    organizationsById: Map<string, { id: string; name: string; slug: string }>
  ): PlatformUserSummary | null {
    const u = this.db.tables.users.find((row) => row.id === userId && row.deletedAt === null);
    if (!u) return null;

    const organizationMemberships: PlatformOrganizationMembershipItem[] = this.db.tables.organizationMemberships
      .filter((tm) => tm.userId === u.id && tm.deletedAt === null)
      .map((tm) => {
        const t = organizationsById.get(tm.organizationId);
        return {
          id: tm.id,
          organizationId: tm.organizationId,
          organizationName: t?.name ?? 'Unknown Organization',
          organizationSlug: t?.slug ?? '',
          status: tm.status,
          createdAt: tm.createdAt,
        };
      })
      .sort((a, b) => a.organizationName.localeCompare(b.organizationName));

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
      roleKey: u.isPlatformAdmin ? 'platform_admin' : (u.roleKey ?? 'user'),
      isPlatformAdmin: Boolean(u.isPlatformAdmin),
      mustChangePassword: Boolean(u.mustChangePassword),
      emailVerified: Boolean(u.emailVerified),
      emailVerifiedAt: u.emailVerifiedAt ?? null,
      twoFactorEnabled: Boolean(u.twoFactorEnabled),
      twoFactorMethod: u.twoFactorEnabled ? (u.twoFactorMethod ?? 'TOTP') : null,
      organizationMemberships,
      schoolMemberships,
      createdAt: u.createdAt,
      updatedAt: u.updatedAt,
    };
  }

  private buildPlatformDirectoryRefs() {
    const organizationsById = new Map(
      this.db.tables.organizations.filter((t) => t.deletedAt === null).map((t) => [t.id, t])
    );
    const organizations = Array.from(organizationsById.values())
      .map((t) => ({ id: t.id, name: t.name, slug: t.slug }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const schools = this.db.tables.schools
      .filter((s) => s.deletedAt === null)
      .map((s) => ({ id: s.id, organizationId: s.organizationId, name: s.name, code: s.code }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const campuses = this.db.tables.campuses
      .filter((c) => c.deletedAt === null)
      .map((c) => ({
        id: c.id,
        organizationId: c.organizationId,
        schoolId: c.schoolId,
        name: c.name,
        code: c.code,
        isDefault: c.isDefault,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const roles = this.buildRoleItems();
    return { organizationsById, organizations, schools, campuses, roles };
  }

  @Get('users')
  listAllUsers(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);

    return this.withPlatformRead(ctx.userId, () => {
      const { organizationsById, organizations, schools, campuses, roles } = this.buildPlatformDirectoryRefs();

      const users: PlatformUserSummary[] = this.db.tables.users
        .filter((u) => u.deletedAt === null)
        .map((u) => this.buildPlatformUserSummary(u.id, organizationsById))
        .filter((u): u is PlatformUserSummary => u !== null)
        .sort((a, b) => a.fullName.localeCompare(b.fullName));

      return { users, organizations, schools, campuses, roles };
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
      const { organizationsById } = this.buildPlatformDirectoryRefs();
      const allUsers: PlatformUserSummary[] = this.db.tables.users
        .filter((u) => u.deletedAt === null)
        .map((u) => this.buildPlatformUserSummary(u.id, organizationsById))
        .filter((u): u is PlatformUserSummary => u !== null)
        .sort((a, b) => a.fullName.localeCompare(b.fullName));

      return allUsers.filter((u) => {
        if (query.status !== 'ALL' && u.status !== query.status) return false;
        if (query.accessType === 'ADMIN' && !u.isPlatformAdmin) return false;
        if (
          query.accessType === 'ORG_ADMIN' &&
          (u.isPlatformAdmin || u.organizationMemberships.length === 0)
        ) {
          return false;
        }
        if (
          query.accessType === 'SCHOOL_MEMBER' &&
          (u.isPlatformAdmin || u.organizationMemberships.length > 0 || u.schoolMemberships.length === 0)
        ) {
          return false;
        }
        if (
          query.accessType === 'UNASSIGNED' &&
          (u.isPlatformAdmin || u.organizationMemberships.length > 0 || u.schoolMemberships.length > 0)
        ) {
          return false;
        }
        if (query.security === '2FA_ON' && !u.twoFactorEnabled) return false;
        if (query.security === '2FA_OFF' && u.twoFactorEnabled) return false;
        if (query.security === 'UNVERIFIED' && u.emailVerified) return false;
        if (!search) return true;
        const orgs = u.organizationMemberships.map((m) => m.organizationName).join(' ').toLowerCase();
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
            : u.organizationMemberships.length > 0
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
        value: (u) => u.organizationMemberships.map((tm) => tm.organizationName).join('; ') || '—',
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
      organizationId: null,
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
      requestId: req.requestId,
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
        title: 'Darasa360°',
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

      if (body.organizationId) {
        const organization = this.organizations.getOrganizationById(body.organizationId);
        if (!organization) {
          throw new ApiError(404, 'ORGANIZATION_NOT_FOUND', 'Organization not found.');
        }
        workspaceLabel = organization.name;
        roleLabel = 'Organization Administrator';
        this.memberships.addOrganizationMembership({
          organizationId: organization.id,
          userId,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });
      }

      if (body.schoolId && body.roleKey) {
        const school = this.organizations.getSchoolById(body.schoolId);
        if (!school) {
          throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found.');
        }
        const roleObj = this.rbac.getRoleByKey(body.roleKey, school.organizationId);
        workspaceLabel = school.name;
        roleLabel = roleObj?.name ?? body.roleKey;
        this.memberships.addSchoolMembership({
          organizationId: school.organizationId,
          schoolId: school.id,
          userId,
          scope: body.scope ?? 'SCHOOL',
          campusIds: body.scope === 'CAMPUS' ? (body.campusIds ?? []) : undefined,
          roleKey: body.roleKey,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });
      }

      this.audit.record({
        organizationId: null,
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
          initialOrganizationId: body.organizationId ?? null,
          initialSchoolId: body.schoolId ?? null,
        },
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      const organizationsById = new Map(
        this.db.tables.organizations.filter((t) => t.deletedAt === null).map((t) => [t.id, t])
      );
      const user = this.buildPlatformUserSummary(userId, organizationsById);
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
      const { organizationsById, organizations, schools, campuses, roles } = this.buildPlatformDirectoryRefs();
      const user = this.buildPlatformUserSummary(userId, organizationsById);
      if (!user) {
        throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
      }
      return { user, organizations, schools, campuses, roles };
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
        organizationId: null,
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
          ...(body.reason ? { reason: body.reason } : {}),
        },
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      const organizationsById = new Map(
        this.db.tables.organizations.filter((t) => t.deletedAt === null).map((t) => [t.id, t])
      );
      const user = this.buildPlatformUserSummary(userId, organizationsById);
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
        organizationId: null,
        schoolId: null,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'platform.user.status.updated',
        entityType: 'user',
        entityId: userId,
        metadata: {
          previousStatus: target.status,
          status: body.status,
          ...(body.reason ? { reason: body.reason } : {}),
        },
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return { user: this.identity.getSafeUser(userId) };
    });
  }

  @Post('users/:userId/organization-memberships')
  @HttpCode(201)
  addUserOrganizationMembership(
    @Param('userId') userId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const body = platformOrganizationMembershipSchema.parse(rawBody);

    const target = this.identity.findRawById(userId);
    if (!target) throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
    const organization = this.organizations.getOrganizationById(body.organizationId);
    if (!organization) throw new ApiError(404, 'ORGANIZATION_NOT_FOUND', 'Organization not found.');

    const membership = this.db.transaction(() =>
      this.memberships.addOrganizationMembership({
        organizationId: organization.id,
        userId: target.id,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    return {
      membership: {
        id: membership.id,
        organizationId: organization.id,
        organizationName: organization.name,
        organizationSlug: organization.slug,
        status: membership.status,
        createdAt: membership.createdAt,
      },
    };
  }

  @Patch('users/:userId/organization-memberships/:membershipId')
  updateUserOrganizationMembership(
    @Param('userId') userId: string,
    @Param('membershipId') membershipId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const body = updateMembershipStatusSchema.parse(rawBody);

    return this.db.transaction(() => {
      const existing = this.db.tables.organizationMemberships.find(
        (m) => m.id === membershipId && m.userId === userId && m.deletedAt === null
      );
      if (!existing) {
        throw new ApiError(404, 'MEMBERSHIP_NOT_FOUND', 'Organization membership not found.');
      }
      const updated = this.db.updateOrganizationMembership(existing.id, { status: body.status });
      this.audit.record({
        organizationId: existing.organizationId,
        schoolId: null,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'platform.organization_membership.updated',
        entityType: 'organization_membership',
        entityId: existing.id,
        metadata: { userId, previousStatus: existing.status, status: body.status },
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return { membership: updated };
    });
  }

  @Delete('users/:userId/organization-memberships/:membershipId')
  removeUserOrganizationMembership(
    @Param('userId') userId: string,
    @Param('membershipId') membershipId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);

    return this.db.transaction(() => {
      const existing = this.db.tables.organizationMemberships.find(
        (m) => m.id === membershipId && m.userId === userId && m.deletedAt === null
      );
      if (!existing) {
        throw new ApiError(404, 'MEMBERSHIP_NOT_FOUND', 'Organization membership not found.');
      }
      this.db.softDeleteOrganizationMembership(existing.id);
      this.audit.record({
        organizationId: existing.organizationId,
        schoolId: null,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'platform.organization_membership.removed',
        entityType: 'organization_membership',
        entityId: existing.id,
        metadata: { userId },
        requestId: req.requestId,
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
    const school = this.organizations.getSchoolById(body.schoolId);
    if (!school) throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found.');

    const summary = this.db.transaction(() =>
      this.memberships.addSchoolMembership({
        organizationId: school.organizationId,
        schoolId: school.id,
        userId: target.id,
        scope: body.scope,
        campusIds: body.campusIds,
        roleKey: body.roleKey,
        actorUserId: ctx.userId,
        requestId: req.requestId,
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
        ? this.organizations.getSchoolById(body.schoolId)
        : this.organizations.getSchoolById(existing.schoolId);
      if (!targetSchool) {
        throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'Target school not found.');
      }

      const nextScope = body.scope ?? existing.scope;
      const nextStatus = body.status ?? existing.status;

      const updated = this.db.updateSchoolMembership(existing.id, {
        organizationId: targetSchool.organizationId,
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
          targetSchool.organizationId,
          targetSchool.id,
          []
        );
      } else if (body.campusIds !== undefined || schoolChanged) {
        let targetCampusIds = body.campusIds ?? [];
        if (targetCampusIds.length === 0) {
          const def = this.organizations.getDefaultCampus(targetSchool.organizationId, targetSchool.id);
          if (def) targetCampusIds = [def.id];
        }
        this.db.replaceCampusMemberships(
          updated.id,
          targetSchool.organizationId,
          targetSchool.id,
          targetCampusIds
        );
      }

      if (body.roleIds !== undefined) {
        const uniqueRoleIds = Array.from(new Set(body.roleIds));
        const validRoles = uniqueRoleIds.map((rid) => {
          const r = this.rbac.getRoleById(rid);
          if (!r || (r.organizationId != null && r.organizationId !== targetSchool.organizationId)) {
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
        organizationId: updated.organizationId,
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
        requestId: req.requestId,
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
        organizationId: existing.organizationId,
        schoolId: existing.schoolId,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'platform.membership.removed',
        entityType: 'school_membership',
        entityId: existing.id,
        metadata: { userId: existing.userId },
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return { ok: true };
    });
  }
}
