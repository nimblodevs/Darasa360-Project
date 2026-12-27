import {
  Body,
  Controller,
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
  branchExportQuerySchema,
  createCampusSchema,
  createSchoolSchema,
  createTenantSchema,
  updateCampusSchema,
  updateSchoolSchema,
  updateTenantSchema,
} from '../../../../../shared/schemas.ts';
import {
  buildCsvBuffer,
  buildXlsxBuffer,
  formatExportDate,
  parseExportDate,
  sanitizeExportFilename,
  type ExportColumnDef,
} from '../../../common/utils/export.helpers.ts';
import type { CampusRecord } from '../../../../../shared/types.ts';
import type { DarasaDatabase } from '../../../core/db.ts';
import { ApiError } from '../../../core/errors.ts';
import type { AuthzService } from '../../authz/public.ts';
import type { IdentityService } from '../../identity/public.ts';
import type { MailService } from '../../mail/public.ts';
import type { MembershipService } from '../../memberships/public.ts';
import type { TenancyService } from '../public.ts';
import { JwtAuthGuard } from '../../../common/guards/auth.guard.ts';
import {
  getAuthContext,
  getRequestBaseUrl,
  type AuthFastifyRequest,
} from '../../../common/utils/http.helpers.ts';
import { TOKENS } from '../../../common/constants/tokens.ts';

@Controller()
@UseGuards(JwtAuthGuard)
export class TenancyController {
  constructor(
    @Inject(TOKENS.DB) private readonly db: DarasaDatabase,
    @Inject(TOKENS.TENANCY) private readonly tenancy: TenancyService,
    @Inject(TOKENS.MEMBERSHIPS) private readonly memberships: MembershipService,
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService,
    @Inject(TOKENS.IDENTITY) private readonly identity: IdentityService,
    @Inject(TOKENS.MAIL) private readonly mail: MailService
  ) {}

  @Post('onboarding/seed-sample')
  @HttpCode(201)
  seedSample(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return this.db.transaction(() => {
      const tenant = this.tenancy.createTenant({
        name: 'Rift Valley Education Group',
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      this.memberships.addTenantMembership({
        tenantId: tenant.id,
        userId: ctx.userId,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      const standalone = this.tenancy.createSchool({
        tenantId: tenant.id,
        name: 'Mlimani Preparatory',
        code: 'MLM-01',
        operatingModel: 'STANDALONE',
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      const multi = this.tenancy.createSchool({
        tenantId: tenant.id,
        name: 'Savanna Academy',
        code: 'SAV-01',
        operatingModel: 'MULTI_CAMPUS',
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      const westlands = this.tenancy.createCampus({
        tenantId: tenant.id,
        schoolId: multi.school.id,
        name: 'Westlands Branch',
        code: 'WST',
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      const karen = this.tenancy.createCampus({
        tenantId: tenant.id,
        schoolId: multi.school.id,
        name: 'Karen Branch',
        code: 'KRN',
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      this.memberships.addSchoolMembership({
        tenantId: tenant.id,
        schoolId: standalone.school.id,
        userId: ctx.userId,
        scope: 'SCHOOL',
        roleKey: 'school_admin',
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      this.memberships.addSchoolMembership({
        tenantId: tenant.id,
        schoolId: multi.school.id,
        userId: ctx.userId,
        scope: 'SCHOOL',
        roleKey: 'school_admin',
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      return {
        tenant,
        schools: [standalone.school, multi.school],
        campuses: [standalone.defaultCampus, multi.defaultCampus, westlands, karen],
      };
    });
  }

  @Post('tenants')
  @HttpCode(201)
  createTenant(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = createTenantSchema.parse(rawBody);
    const result = this.db.transaction(() => {
      const tenant = this.tenancy.createTenant({
        name: body.name,
        slug: body.slug,
        schoolStructure: body.schoolStructure,
        logoUrl: body.logoUrl,
        motto: body.motto,
        vision: body.vision,
        mission: body.mission,
        county: body.county,
        subCounty: body.subCounty,
        poAddress: body.poAddress,
        phoneNumber: body.phoneNumber,
        email: body.email,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      this.memberships.addTenantMembership({
        tenantId: tenant.id,
        userId: ctx.userId,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      const schools = [];
      const campuses = [];
      for (const schoolInput of body.initialSchools ?? []) {
        const out = this.tenancy.createSchool({
          tenantId: tenant.id,
          name: schoolInput.name,
          code: schoolInput.code,
          operatingModel: schoolInput.operatingModel,
          schoolType: schoolInput.schoolType,
          defaultCampusName: schoolInput.defaultCampusName,
          email: schoolInput.email,
          phoneNumber: schoolInput.phoneNumber,
          poAddress: schoolInput.poAddress,
          website: schoolInput.website,
          registrationNumber: schoolInput.registrationNumber,
          nemisNumber: schoolInput.nemisNumber,
          knecCentreNumber: schoolInput.knecCentreNumber,
          establishedYear: schoolInput.establishedYear,
          county: schoolInput.county,
          subCounty: schoolInput.subCounty,
          location: schoolInput.location,
          latitude: schoolInput.latitude,
          longitude: schoolInput.longitude,
          nearestLandmark: schoolInput.nearestLandmark,
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });
        this.memberships.addSchoolMembership({
          tenantId: tenant.id,
          schoolId: out.school.id,
          userId: ctx.userId,
          scope: 'SCHOOL',
          roleKey: 'school_admin',
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });
        schools.push(out.school);
        campuses.push(out.defaultCampus);
      }

      return { tenant, schools, campuses };
    });

    if (this.mail.isConfigured()) {
      const owner = this.identity.getSafeUser(ctx.userId);
      void this.mail.sendOrganizationReadyEmail({
        to: owner.email,
        fullName: owner.fullName,
        organizationName: result.tenant.name,
        organizationSlug: result.tenant.slug,
        schoolStructure: result.tenant.schoolStructure ?? 'MULTIPLE',
        schoolCount: result.schools.length,
        baseUrl: getRequestBaseUrl(req),
      });
    }

    return result;
  }

  @Get('platform/tenants')
  listAllTenantsForPlatformAdmin(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const tenants = this.db.withRls({ currentTenantId: null, currentUserId: ctx.userId, systemBypass: true }, () =>
      this.db.tables.tenants
        .filter((t) => t.deletedAt === null)
        .map((t) => {
          const schoolCount = this.db.tables.schools.filter(
            (s) => s.tenantId === t.id && s.deletedAt === null
          ).length;
          const campusCount = this.db.tables.campuses.filter(
            (c) => c.tenantId === t.id && c.deletedAt === null
          ).length;
          return {
            ...t,
            schoolStructure: t.schoolStructure ?? 'MULTIPLE',
            schoolCount,
            campusCount,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name))
    );
    return { tenants };
  }

  @Get('tenants')
  listMyTenants(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    if (ctx.isPlatformAdmin) {
      const tenants = this.db.withRls({ currentTenantId: null, currentUserId: ctx.userId, systemBypass: true }, () =>
        this.db.tables.tenants
          .filter((t) => t.deletedAt === null)
          .map((t) => {
            const schoolCount = this.db.tables.schools.filter(
              (s) => s.tenantId === t.id && s.deletedAt === null
            ).length;
            const campusCount = this.db.tables.campuses.filter(
              (c) => c.tenantId === t.id && c.deletedAt === null
            ).length;
            return {
              ...t,
              schoolStructure: t.schoolStructure ?? 'MULTIPLE',
              schoolCount,
              campusCount,
              canEdit: true,
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name))
      );
      return { tenants };
    }
    if (ctx.isDevRoleOverride) {
      if (!ctx.tenantId) return { tenants: [] };
      const tenant = this.tenancy.getTenantById(ctx.tenantId);
      if (!tenant) return { tenants: [] };
      const schools = this.tenancy.listSchoolsByTenant(tenant.id);
      const visibleSchools =
        ctx.scope === 'TENANT'
          ? schools
          : schools.filter((s) => s.id === ctx.schoolId || ctx.authorizedSchoolIds.includes(s.id));
      const campusCount = visibleSchools.reduce((sum, s) => {
        const allowedCampusIds =
          ctx.scope === 'TENANT' || (ctx.scope === 'SCHOOL' && ctx.schoolId === s.id)
            ? null
            : ctx.campusId
              ? [ctx.campusId]
              : [];
        return sum + this.tenancy.listCampusesBySchool(tenant.id, s.id, allowedCampusIds).length;
      }, 0);
      return {
        tenants: [
          {
            ...tenant,
            schoolStructure: tenant.schoolStructure ?? 'MULTIPLE',
            schoolCount: visibleSchools.length,
            campusCount,
            canEdit: ctx.scope === 'TENANT',
          },
        ],
      };
    }
    const userContexts = this.memberships.getAuthorizedContextsForUser(ctx.userId);
    const tenantScopeMap = new Map<string, { hasTenantScope: boolean }>();
    for (const c of userContexts) {
      const prev = tenantScopeMap.get(c.tenantId);
      tenantScopeMap.set(c.tenantId, {
        hasTenantScope: Boolean(prev?.hasTenantScope || c.scope === 'TENANT'),
      });
    }

    const tenants = Array.from(tenantScopeMap.entries())
      .map(([tenantId, meta]) => {
        const tenant = this.tenancy.getTenantById(tenantId);
        if (!tenant) return null;
        const schools = this.tenancy.listSchoolsByTenant(tenant.id);
        const allowedSchoolIds = new Set(
          userContexts
            .filter((c) => c.tenantId === tenant.id && c.schoolId)
            .map((c) => c.schoolId!)
        );
        const visibleSchools = meta.hasTenantScope
          ? schools
          : schools.filter((s) => allowedSchoolIds.has(s.id));
        const campusCount = visibleSchools.reduce(
          (sum, s) => sum + this.tenancy.listCampusesBySchool(tenant.id, s.id).length,
          0
        );
        return {
          ...tenant,
          schoolStructure: tenant.schoolStructure ?? 'MULTIPLE',
          schoolCount: visibleSchools.length,
          campusCount,
          canEdit: ctx.isDevRoleOverride
            ? Boolean(ctx.isPlatformAdmin || ctx.scope === 'TENANT')
            : Boolean(ctx.isPlatformAdmin || meta.hasTenantScope),
        };
      })
      .filter((t): t is NonNullable<typeof t> => t !== null)
      .sort((a, b) => a.name.localeCompare(b.name));

    return { tenants };
  }

  @Get('tenants/:id')
  getTenant(@Param('id') id: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    if (!ctx.isPlatformAdmin) {
      this.authz.assertTenantAccess(ctx, id);
    }
    const tenant = this.tenancy.getTenantById(id);
    if (!tenant) throw new ApiError(404, 'TENANT_NOT_FOUND', 'Tenant not found.');
    const schoolCount = this.tenancy.listSchoolsByTenant(tenant.id).length;
    return { tenant: { ...tenant, schoolStructure: tenant.schoolStructure ?? 'MULTIPLE' }, schoolCount };
  }

  @Patch('tenants/:id')
  updateTenant(@Param('id') id: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const isPlatformAdmin = Boolean(ctx.isPlatformAdmin);
    if (!isPlatformAdmin) {
      this.authz.assertTenantAccess(ctx, id);
      if (ctx.isDevRoleOverride) {
        if (ctx.scope !== 'TENANT') {
          throw new ApiError(
            403,
            'FORBIDDEN_SCOPE',
            'Only organization administrators can update organization settings.'
          );
        }
      } else {
        const tenantContexts = this.memberships
          .getAuthorizedContextsForUser(ctx.userId)
          .filter((c) => c.tenantId === id && c.scope === 'TENANT');
        if (tenantContexts.length === 0) {
          throw new ApiError(
            403,
            'FORBIDDEN_SCOPE',
            'Only organization administrators can update organization settings.'
          );
        }
      }
    }
    const body = updateTenantSchema.parse(rawBody);
    const existing = this.tenancy.getTenantById(id);
    if (!existing) {
      throw new ApiError(404, 'TENANT_NOT_FOUND', 'Organization not found.');
    }
    const currentStructure = existing.schoolStructure ?? 'MULTIPLE';
    if (body.schoolStructure === 'MULTIPLE' && currentStructure === 'SINGLE' && !isPlatformAdmin) {
      throw new ApiError(
        403,
        'PLATFORM_ADMIN_REQUIRED',
        'Only a platform administrator can allow multiple schools after an organization is created.'
      );
    }
    const tenant = this.db.transaction(() =>
      this.tenancy.updateTenant({
        tenantId: id,
        name: body.name,
        schoolStructure: body.schoolStructure,
        logoUrl: body.logoUrl,
        motto: body.motto,
        vision: body.vision,
        mission: body.mission,
        county: body.county,
        subCounty: body.subCounty,
        poAddress: body.poAddress,
        phoneNumber: body.phoneNumber,
        email: body.email,
        actorUserId: ctx.userId,
        actorIsPlatformAdmin: isPlatformAdmin,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    const schoolCount = this.tenancy.listSchoolsByTenant(tenant.id).length;
    return { tenant, schoolCount };
  }

  @Post('tenants/:tenantId/schools')
  @HttpCode(201)
  createSchool(
    @Param('tenantId') tenantId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    this.authz.assertTenantAccess(ctx, tenantId);
    if (ctx.isPlatformAdmin || ctx.isDevRoleOverride) {
      if (!ctx.permissions.includes('school.create')) {
        throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'Missing required permission: school.create');
      }
    } else {
      const tenantContexts = this.memberships
        .getAuthorizedContextsForUser(ctx.userId)
        .filter((c) => c.tenantId === tenantId);
      if (!tenantContexts.some((c) => c.permissions.includes('school.create'))) {
        throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'Missing required permission: school.create');
      }
    }

    const body = createSchoolSchema.parse(rawBody);
    return this.db.transaction(() => {
      const out = this.tenancy.createSchool({
        tenantId,
        name: body.name,
        code: body.code,
        operatingModel: body.operatingModel,
        schoolType: body.schoolType,
        defaultCampusName: body.defaultCampusName,
        email: body.email,
        phoneNumber: body.phoneNumber,
        poAddress: body.poAddress,
        website: body.website,
        registrationNumber: body.registrationNumber,
        nemisNumber: body.nemisNumber,
        knecCentreNumber: body.knecCentreNumber,
        establishedYear: body.establishedYear,
        county: body.county,
        subCounty: body.subCounty,
        location: body.location,
        latitude: body.latitude,
        longitude: body.longitude,
        nearestLandmark: body.nearestLandmark,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      this.memberships.addSchoolMembership({
        tenantId,
        schoolId: out.school.id,
        userId: ctx.userId,
        scope: 'SCHOOL',
        roleKey: 'school_admin',
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return out;
    });
  }

  @Get('tenants/:tenantId/schools')
  listSchools(@Param('tenantId') tenantId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertTenantAccess(ctx, tenantId);
    const hasTenantWide = ctx.isPlatformAdmin || ctx.isDevRoleOverride
      ? Boolean(ctx.isPlatformAdmin || ctx.scope === 'TENANT')
      : this.memberships
          .getAuthorizedContextsForUser(ctx.userId)
          .filter((c) => c.tenantId === tenantId)
          .some((c) => c.scope === 'TENANT');
    const allowedSchoolIds = ctx.isPlatformAdmin || ctx.isDevRoleOverride
      ? new Set(ctx.schoolId ? [ctx.schoolId] : ctx.authorizedSchoolIds)
      : new Set(
          this.memberships
            .getAuthorizedContextsForUser(ctx.userId)
            .filter((c) => c.tenantId === tenantId)
            .map((c) => c.schoolId)
            .filter((id): id is string => Boolean(id))
        );

    const schools = this.tenancy
      .listSchoolsByTenant(tenantId)
      .filter((s) => hasTenantWide || allowedSchoolIds.has(s.id))
      .map((school) => {
        const campusCount = this.tenancy.listCampusesBySchool(tenantId, school.id).length;
        return { ...school, campusCount };
      });

    return { schools };
  }

  private getAuthorizedBranchesForTenant(ctx: ReturnType<typeof getAuthContext>, tenantId: string) {
    this.authz.assertTenantAccess(ctx, tenantId);
    const tenant = this.tenancy.getTenantById(tenantId);
    const userContexts = ctx.isPlatformAdmin || ctx.isDevRoleOverride
      ? []
      : this.memberships
          .getAuthorizedContextsForUser(ctx.userId)
          .filter((c) => c.tenantId === tenantId);

    const hasTenantWide = ctx.isPlatformAdmin || ctx.isDevRoleOverride
      ? Boolean(ctx.isPlatformAdmin || ctx.scope === 'TENANT')
      : userContexts.some((c) => c.scope === 'TENANT');

    const allowedSchoolIds = ctx.isPlatformAdmin || ctx.isDevRoleOverride
      ? new Set(ctx.schoolId ? [ctx.schoolId] : ctx.authorizedSchoolIds)
      : new Set(
          userContexts
            .map((c) => c.schoolId)
            .filter((id): id is string => Boolean(id))
        );

    const schools = this.tenancy
      .listSchoolsByTenant(tenantId)
      .filter((s) => hasTenantWide || allowedSchoolIds.has(s.id))
      .map((school) => {
        const campusCount = this.tenancy.listCampusesBySchool(tenantId, school.id).length;
        return { ...school, campusCount };
      });

    type BranchRow = CampusRecord & { schoolName: string; schoolCode: string };
    const branches: BranchRow[] = [];

    for (const school of schools) {
      const hasSchoolWide = ctx.isPlatformAdmin || ctx.isDevRoleOverride
        ? Boolean(
            ctx.isPlatformAdmin ||
              ctx.scope === 'TENANT' ||
              (ctx.scope === 'SCHOOL' && ctx.schoolId === school.id)
          )
        : userContexts.some(
            (c) => c.scope === 'TENANT' || (c.scope === 'SCHOOL' && c.schoolId === school.id)
          );

      const allowedCampusIds = hasSchoolWide
        ? null
        : ctx.isDevRoleOverride
          ? ctx.campusId
            ? [ctx.campusId]
            : []
          : userContexts
              .filter((c) => c.schoolId === school.id && c.campusId)
              .map((c) => c.campusId!);

      const campuses = this.tenancy.listCampusesBySchool(tenantId, school.id, allowedCampusIds);
      for (const c of campuses) {
        branches.push({
          ...c,
          county: c.county ?? (c.isDefault ? school.county ?? null : null),
          subCounty: c.subCounty ?? (c.isDefault ? school.subCounty ?? null : null),
          email: c.email ?? (c.isDefault ? school.email ?? null : null),
          schoolName: school.name,
          schoolCode: school.code,
        });
      }
    }

    branches.sort((a, b) => {
      if (a.schoolName !== b.schoolName) return a.schoolName.localeCompare(b.schoolName);
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    return { tenant, schools, branches };
  }

  @Get('tenants/:tenantId/branches')
  listTenantBranches(@Param('tenantId') tenantId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return this.getAuthorizedBranchesForTenant(ctx, tenantId);
  }

  @Get('tenants/:tenantId/branches/export')
  async exportTenantBranches(
    @Param('tenantId') tenantId: string,
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    const query = branchExportQuerySchema.parse(rawQuery);
    const { tenant, schools, branches } = this.getAuthorizedBranchesForTenant(ctx, tenantId);

    const search = (query.search ?? '').trim().toLowerCase();
    const filtered = branches.filter((b) => {
      if (query.schoolId && query.schoolId !== 'ALL' && b.schoolId !== query.schoolId) {
        return false;
      }
      if (query.status && query.status !== 'ALL' && b.status !== query.status) {
        return false;
      }
      if (!search) return true;
      return (
        b.name.toLowerCase().includes(search) ||
        b.code.toLowerCase().includes(search) ||
        b.schoolName.toLowerCase().includes(search) ||
        (b.county ?? '').toLowerCase().includes(search) ||
        (b.subCounty ?? '').toLowerCase().includes(search) ||
        (b.location ?? '').toLowerCase().includes(search) ||
        (b.nearestLandmark ?? '').toLowerCase().includes(search) ||
        (b.email ?? '').toLowerCase().includes(search) ||
        (b.phoneNumber ?? '').toLowerCase().includes(search) ||
        (b.poAddress ?? '').toLowerCase().includes(search)
      );
    });

    type ExportBranch = (typeof filtered)[number];
    const columns: ExportColumnDef<ExportBranch>[] = [
      { header: 'School', key: 'schoolName', value: (b) => b.schoolName },
      { header: 'School Code', key: 'schoolCode', width: 14, value: (b) => b.schoolCode },
      { header: 'Branch Name', key: 'name', value: (b) => b.name },
      { header: 'Branch Code', key: 'code', width: 14, value: (b) => b.code },
      { header: 'Type', key: 'type', width: 14, value: (b) => (b.isDefault ? 'Default HQ' : 'Campus branch') },
      { header: 'County', key: 'county', width: 18, value: (b) => b.county ?? '' },
      { header: 'Sub-county', key: 'subCounty', width: 20, value: (b) => b.subCounty ?? '' },
      { header: 'Area / Location', key: 'location', value: (b) => b.location ?? '' },
      { header: 'Nearest Landmark', key: 'nearestLandmark', value: (b) => b.nearestLandmark ?? '' },
      { header: 'Latitude', key: 'latitude', width: 14, value: (b) => (typeof b.latitude === 'number' ? b.latitude : '') },
      { header: 'Longitude', key: 'longitude', width: 14, value: (b) => (typeof b.longitude === 'number' ? b.longitude : '') },
      { header: 'Address', key: 'poAddress', value: (b) => b.poAddress ?? '' },
      { header: 'Phone Number', key: 'phoneNumber', width: 18, asText: true, value: (b) => b.phoneNumber ?? '' },
      { header: 'Email', key: 'email', width: 26, value: (b) => b.email ?? '' },
      {
        header: 'Status',
        key: 'status',
        width: 14,
        value: (b) =>
          b.status === 'ACTIVE' ? 'Active' : b.status === 'SUSPENDED' ? 'Suspended' : 'Inactive',
      },
      {
        header: 'Created',
        key: 'createdAt',
        width: 14,
        value: (b) => parseExportDate(b.createdAt),
      },
    ];

    const fileBase = tenant?.name ? `${tenant.name}-branches` : 'branches';
    const filename = sanitizeExportFilename(fileBase, query.format);

    if (query.format === 'xlsx') {
      const schoolMatch =
        query.schoolId && query.schoolId !== 'ALL'
          ? schools.find((s) => s.id === query.schoolId)
          : null;
      const statusLabel =
        query.status === 'ACTIVE'
          ? 'Active'
          : query.status === 'SUSPENDED'
            ? 'Suspended'
            : query.status === 'INACTIVE'
              ? 'Inactive'
              : 'All statuses';
      const filterParts = [
        schoolMatch ? `School: ${schoolMatch.name}` : 'All schools',
        statusLabel,
        search ? `Search: "${query.search!.trim()}"` : null,
      ].filter((part): part is string => Boolean(part));

      const exportedBy = ctx.email || '';

      const buffer = await buildXlsxBuffer('Branches', columns, filtered, {
        title: tenant?.name || 'Darasa360',
        subtitle: 'Branches Directory Report',
        metadata: [
          { label: 'Exported', value: formatExportDate(new Date()) },
          { label: 'Records', value: String(filtered.length) },
          { label: 'Filters', value: filterParts.join(' · ') },
          ...(exportedBy ? [{ label: 'By', value: exportedBy }] : []),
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

  @Get('schools/:schoolId')
  getSchool(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { tenantId } = this.authz.assertSchoolAccess(ctx, schoolId);
    const school = this.tenancy.getSchoolScoped(tenantId, schoolId);
    if (!school) throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found.');
    return { school };
  }

  @Patch('schools/:schoolId')
  updateSchool(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { tenantId } = this.authz.assertSchoolAccess(ctx, schoolId);
    this.authz.assertPermission(ctx, 'school.update');
    const body = updateSchoolSchema.parse(rawBody);
    const school = this.db.transaction(() =>
      this.tenancy.updateSchool({
        tenantId,
        schoolId,
        name: body.name,
        operatingModel: body.operatingModel,
        schoolType: body.schoolType,
        email: body.email,
        phoneNumber: body.phoneNumber,
        poAddress: body.poAddress,
        website: body.website,
        registrationNumber: body.registrationNumber,
        nemisNumber: body.nemisNumber,
        knecCentreNumber: body.knecCentreNumber,
        establishedYear: body.establishedYear,
        county: body.county,
        subCounty: body.subCounty,
        location: body.location,
        latitude: body.latitude,
        longitude: body.longitude,
        nearestLandmark: body.nearestLandmark,
        status: body.status,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    return { school };
  }

  @Post('schools/:schoolId/campuses')
  @HttpCode(201)
  createCampus(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { tenantId } = this.authz.assertSchoolAccess(ctx, schoolId);
    if (ctx.isPlatformAdmin || ctx.isDevRoleOverride) {
      if (!ctx.isPlatformAdmin && !ctx.permissions.includes('campus.create') && ctx.scope !== 'TENANT') {
        throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'Missing required permission: campus.create');
      }
    } else {
      const schoolContexts = this.memberships
        .getAuthorizedContextsForUser(ctx.userId)
        .filter((c) => c.tenantId === tenantId && (c.scope === 'TENANT' || c.schoolId === schoolId));
      if (!schoolContexts.some((c) => c.permissions.includes('campus.create') || c.scope === 'TENANT')) {
        throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'Missing required permission: campus.create');
      }
    }

    const body = createCampusSchema.parse(rawBody);
    const campus = this.db.transaction(() =>
      this.tenancy.createCampus({
        tenantId,
        schoolId,
        name: body.name,
        code: body.code,
        county: body.county,
        subCounty: body.subCounty,
        location: body.location,
        latitude: body.latitude,
        longitude: body.longitude,
        nearestLandmark: body.nearestLandmark,
        email: body.email,
        phoneNumber: body.phoneNumber,
        poAddress: body.poAddress,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    return { campus };
  }

  @Get('schools/:schoolId/campuses')
  listCampuses(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { tenantId } = this.authz.assertSchoolAccess(ctx, schoolId);
    if (ctx.isPlatformAdmin || ctx.isDevRoleOverride) {
      const hasSchoolWide = Boolean(
        ctx.isPlatformAdmin || ctx.scope === 'TENANT' || (ctx.scope === 'SCHOOL' && ctx.schoolId === schoolId)
      );
      const allowedCampusIds = hasSchoolWide ? null : ctx.campusId ? [ctx.campusId] : [];
      const campuses = this.tenancy.listCampusesBySchool(tenantId, schoolId, allowedCampusIds);
      return { campuses };
    }
    const userContexts = this.memberships
      .getAuthorizedContextsForUser(ctx.userId)
      .filter((c) => c.tenantId === tenantId);
    const hasSchoolWide = userContexts.some(
      (c) => c.scope === 'TENANT' || (c.scope === 'SCHOOL' && c.schoolId === schoolId)
    );
    const allowedCampusIds = hasSchoolWide
      ? null
      : userContexts
          .filter((c) => c.schoolId === schoolId && c.campusId)
          .map((c) => c.campusId!);

    const campuses = this.tenancy.listCampusesBySchool(tenantId, schoolId, allowedCampusIds);
    return { campuses };
  }

  @Patch('campuses/:campusId')
  updateCampus(
    @Param('campusId') campusId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { tenantId, schoolId } = this.authz.assertCampusAccess(ctx, campusId);
    if (ctx.isPlatformAdmin || ctx.isDevRoleOverride) {
      if (!ctx.permissions.includes('campus.update')) {
        throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'Missing required permission: campus.update');
      }
    } else {
      const schoolContexts = this.memberships
        .getAuthorizedContextsForUser(ctx.userId)
        .filter((c) => c.tenantId === tenantId && (c.scope === 'TENANT' || c.schoolId === schoolId));
      if (!schoolContexts.some((c) => c.permissions.includes('campus.update'))) {
        throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'Missing required permission: campus.update');
      }
    }
    const body = updateCampusSchema.parse(rawBody);
    const campus = this.db.transaction(() =>
      this.tenancy.updateCampus({
        tenantId,
        schoolId,
        campusId,
        name: body.name,
        county: body.county,
        subCounty: body.subCounty,
        location: body.location,
        latitude: body.latitude,
        longitude: body.longitude,
        nearestLandmark: body.nearestLandmark,
        email: body.email,
        phoneNumber: body.phoneNumber,
        poAddress: body.poAddress,
        status: body.status,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    return { campus };
  }

  @Post('campuses/:campusId/deactivate')
  @HttpCode(200)
  deactivateCampus(@Param('campusId') campusId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { tenantId, schoolId } = this.authz.assertCampusAccess(ctx, campusId);
    if (ctx.isPlatformAdmin || ctx.isDevRoleOverride) {
      if (!ctx.permissions.includes('campus.deactivate')) {
        throw new ApiError(
          403,
          'FORBIDDEN_PERMISSION',
          'Missing required permission: campus.deactivate'
        );
      }
    } else {
      const schoolContexts = this.memberships
        .getAuthorizedContextsForUser(ctx.userId)
        .filter((c) => c.tenantId === tenantId && (c.scope === 'TENANT' || c.schoolId === schoolId));
      if (!schoolContexts.some((c) => c.permissions.includes('campus.deactivate'))) {
        throw new ApiError(
          403,
          'FORBIDDEN_PERMISSION',
          'Missing required permission: campus.deactivate'
        );
      }
    }
    const campus = this.db.transaction(() =>
      this.tenancy.deactivateCampus({
        tenantId,
        schoolId,
        campusId,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    return { campus };
  }
}
