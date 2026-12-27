import {
  Body,
  Controller,
  Get,
  Inject,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  updateCampusSettingsSchema,
  updateComplianceSettingsSchema,
  updateFinanceSettingsSchema,
  updatePlatformSettingsSchema,
  updatePreferencesSchema,
  updateSchoolSettingsSchema,
  updateTenantSettingsSchema,
} from '../../../../../shared/schemas.ts';
import {
  DEFAULT_CAMPUS_SETTINGS,
  DEFAULT_COMPLIANCE_SETTINGS,
  DEFAULT_FINANCE_SETTINGS,
  DEFAULT_PLATFORM_SETTINGS,
  DEFAULT_SCHOOL_SETTINGS,
  DEFAULT_TENANT_SETTINGS,
  DEFAULT_USER_PREFERENCES,
  type ScopedSettingsResponse,
  type SettingsCapabilities,
} from '../../../../../shared/types.ts';
import { TOKENS } from '../../../common/constants/tokens.ts';
import { JwtAuthGuard } from '../../../common/guards/auth.guard.ts';
import { getAuthContext, type AuthFastifyRequest } from '../../../common/utils/http.helpers.ts';
import type { DarasaDatabase, DbSettingsStore } from '../../../core/db.ts';
import { ApiError } from '../../../core/errors.ts';
import type { AuditService } from '../../audit/public.ts';
import type { AuthzService } from '../../authz/public.ts';
import type { TenancyService } from '../../tenancy/public.ts';

@Controller('settings')
@UseGuards(JwtAuthGuard)
export class SettingsController {
  constructor(
    @Inject(TOKENS.DB) private readonly db: DarasaDatabase,
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService,
    @Inject(TOKENS.TENANCY) private readonly tenancy: TenancyService,
    @Inject(TOKENS.AUDIT) private readonly audit: AuditService
  ) {}

  private ensureStore(): DbSettingsStore {
    return this.db.getSettingsStore();
  }

  private getCapabilities(ctx: ReturnType<typeof getAuthContext>): SettingsCapabilities {
    const roleKey = ctx.isPlatformAdmin
      ? 'platform_admin'
      : ctx.roleKeys[0] ?? null;
    const isPlatformAdmin = Boolean(ctx.isPlatformAdmin);
    const isTenantAdmin = roleKey === 'tenant_admin';
    const isSchoolAdmin = roleKey === 'school_admin';
    const isCampusAdmin = roleKey === 'campus_admin';
    const isBursar = roleKey === 'bursar';
    const isAuditor = roleKey === 'auditor';

    const hasTenant = Boolean(ctx.tenantId);
    const hasSchool = Boolean(ctx.schoolId);
    const hasCampus = Boolean(ctx.campusId);

    return {
      canViewPlatform: isPlatformAdmin,
      canEditPlatform: isPlatformAdmin,
      canViewTenant: hasTenant && (isPlatformAdmin || isTenantAdmin || isAuditor),
      canEditTenant: hasTenant && (isPlatformAdmin || isTenantAdmin),
      canViewSchool: hasSchool && (isPlatformAdmin || isTenantAdmin || isSchoolAdmin || isAuditor),
      canEditSchool: hasSchool && (isPlatformAdmin || isTenantAdmin || isSchoolAdmin),
      canViewCampus:
        hasCampus && (isPlatformAdmin || isTenantAdmin || isSchoolAdmin || isCampusAdmin || isAuditor),
      canEditCampus:
        hasCampus && (isPlatformAdmin || isTenantAdmin || isSchoolAdmin || isCampusAdmin),
      canViewFinance:
        (hasSchool || hasTenant) &&
        (isPlatformAdmin || isTenantAdmin || isSchoolAdmin || isBursar || isAuditor),
      canEditFinance:
        (hasSchool || hasTenant) && (isPlatformAdmin || isTenantAdmin || isSchoolAdmin || isBursar),
      canViewCompliance:
        hasTenant && (isPlatformAdmin || isTenantAdmin || isSchoolAdmin || isAuditor),
      canEditCompliance:
        hasTenant && (isPlatformAdmin || isTenantAdmin || isSchoolAdmin),
    };
  }

  private resolveFinanceKey(ctx: ReturnType<typeof getAuthContext>): string | null {
    if (ctx.schoolId) return `school:${ctx.schoolId}`;
    if (ctx.tenantId) return `tenant:${ctx.tenantId}`;
    return null;
  }

  private resolveComplianceKey(ctx: ReturnType<typeof getAuthContext>): string | null {
    if (ctx.schoolId && !ctx.isPlatformAdmin && ctx.roleKeys[0] === 'school_admin') {
      return `school:${ctx.schoolId}`;
    }
    if (ctx.tenantId) return `tenant:${ctx.tenantId}`;
    return null;
  }

  @Get()
  getSettings(@Req() req: AuthFastifyRequest): ScopedSettingsResponse {
    const ctx = getAuthContext(req);
    const store = this.ensureStore();
    const capabilities = this.getCapabilities(ctx);
    const roleKey = ctx.isPlatformAdmin ? 'platform_admin' : ctx.roleKeys[0] ?? null;

    const tenant = ctx.tenantId ? this.tenancy.getTenantById(ctx.tenantId) : null;
    const school =
      ctx.tenantId && ctx.schoolId
        ? this.tenancy.getSchoolScoped(ctx.tenantId, ctx.schoolId)
        : null;
    const campus = ctx.campusId ? this.tenancy.getCampusById(ctx.campusId) : null;
    const scopedCampus = campus && campus.tenantId === ctx.tenantId ? campus : null;
    const schoolCampuses =
      capabilities.canViewSchool && ctx.tenantId && ctx.schoolId
        ? this.tenancy
            .listCampusesBySchool(ctx.tenantId, ctx.schoolId)
            .map((c) => c.code)
            .filter(Boolean)
            .slice(0, 6)
        : [];
    const financeKey = this.resolveFinanceKey(ctx);
    const complianceKey = this.resolveComplianceKey(ctx);

    return {
      roleKey,
      context: {
        tenantId: tenant?.id ?? ctx.tenantId,
        tenantName: tenant?.name ?? null,
        schoolId: school?.id ?? ctx.schoolId,
        schoolName: school?.name ?? null,
        schoolCode: school?.code ?? null,
        schoolOperatingModel: school?.operatingModel ?? null,
        campusId: scopedCampus?.id ?? null,
        campusName: scopedCampus?.name ?? null,
        campusCode: scopedCampus?.code ?? null,
        campusCodes: schoolCampuses,
      },
      capabilities,
      preferences: {
        ...DEFAULT_USER_PREFERENCES,
        ...(store.userPreferences[ctx.userId] ?? {}),
      },
      platform: capabilities.canViewPlatform
        ? { ...DEFAULT_PLATFORM_SETTINGS, ...(store.platform ?? {}) }
        : null,
      tenant:
        capabilities.canViewTenant && ctx.tenantId
          ? { ...DEFAULT_TENANT_SETTINGS, ...(store.tenants[ctx.tenantId] ?? {}) }
          : null,
      school:
        capabilities.canViewSchool && ctx.schoolId
          ? { ...DEFAULT_SCHOOL_SETTINGS, ...(store.schools[ctx.schoolId] ?? {}) }
          : null,
      campus:
        capabilities.canViewCampus && ctx.campusId
          ? { ...DEFAULT_CAMPUS_SETTINGS, ...(store.campuses[ctx.campusId] ?? {}) }
          : null,
      finance:
        capabilities.canViewFinance && financeKey
          ? { ...DEFAULT_FINANCE_SETTINGS, ...(store.finance[financeKey] ?? {}) }
          : null,
      compliance:
        capabilities.canViewCompliance && complianceKey
          ? { ...DEFAULT_COMPLIANCE_SETTINGS, ...(store.compliance[complianceKey] ?? {}) }
          : null,
    };
  }

  @Get('effective')
  getEffectiveSettings(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const store = this.ensureStore();
    const tenantSettings = ctx.tenantId ? store.tenants[ctx.tenantId] : undefined;
    const platformSettings = store.platform;
    return {
      defaultExportFormat: tenantSettings?.defaultExportFormat ?? DEFAULT_TENANT_SETTINGS.defaultExportFormat,
      requireSchoolEmailVerification:
        platformSettings?.requireSchoolEmailVerification ??
        DEFAULT_PLATFORM_SETTINGS.requireSchoolEmailVerification,
      requireSchoolPhoneVerification:
        platformSettings?.requireSchoolPhoneVerification ??
        DEFAULT_PLATFORM_SETTINGS.requireSchoolPhoneVerification,
    };
  }

  @Patch('preferences')
  updatePreferences(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const parsed = updatePreferencesSchema.parse(rawBody);
    const updatedAt = new Date().toISOString();

    const saved = this.db.transaction(() => {
      const store = this.ensureStore();
      const next = { ...parsed, updatedAt };
      store.userPreferences[ctx.userId] = next;
      this.audit.record({
        tenantId: ctx.tenantId,
        schoolId: ctx.schoolId,
        campusId: ctx.campusId,
        actorUserId: ctx.userId,
        action: 'settings.updated',
        entityType: 'user_preferences',
        entityId: ctx.userId,
        metadata: { scope: 'PREFERENCES' },
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return next;
    });

    return { preferences: saved };
  }

  @Patch('platform')
  updatePlatform(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const parsed = updatePlatformSettingsSchema.parse(rawBody);
    const updatedAt = new Date().toISOString();

    const saved = this.db.transaction(() => {
      const store = this.ensureStore();
      const next = { ...parsed, updatedAt };
      store.platform = next;
      this.audit.record({
        tenantId: ctx.tenantId,
        schoolId: null,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'settings.updated',
        entityType: 'platform_settings',
        entityId: 'platform',
        metadata: { scope: 'PLATFORM' },
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return next;
    });

    return { platform: saved };
  }

  @Patch('tenant')
  updateTenant(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const caps = this.getCapabilities(ctx);
    if (!caps.canEditTenant || !ctx.tenantId) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only an organization or platform administrator can update organization settings.');
    }
    this.authz.assertTenantAccess(ctx, ctx.tenantId);
    const parsed = updateTenantSettingsSchema.parse(rawBody);
    const updatedAt = new Date().toISOString();
    const tenantId = ctx.tenantId;

    const saved = this.db.transaction(() => {
      const store = this.ensureStore();
      const next = { ...parsed, updatedAt };
      store.tenants[tenantId] = next;
      this.audit.record({
        tenantId,
        schoolId: null,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'settings.updated',
        entityType: 'tenant_settings',
        entityId: tenantId,
        metadata: { scope: 'TENANT' },
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return next;
    });

    return { tenant: saved };
  }

  @Patch('school')
  updateSchool(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const caps = this.getCapabilities(ctx);
    if (!caps.canEditSchool || !ctx.schoolId) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only a school, organization, or platform administrator can update school settings.');
    }
    this.authz.assertSchoolAccess(ctx, ctx.schoolId);
    const parsed = updateSchoolSettingsSchema.parse(rawBody);
    const updatedAt = new Date().toISOString();
    const schoolId = ctx.schoolId;

    const saved = this.db.transaction(() => {
      const store = this.ensureStore();
      const next = { ...parsed, updatedAt };
      store.schools[schoolId] = next;
      this.audit.record({
        tenantId: ctx.tenantId,
        schoolId,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'settings.updated',
        entityType: 'school_settings',
        entityId: schoolId,
        metadata: { scope: 'SCHOOL' },
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return next;
    });

    return { school: saved };
  }

  @Patch('campus')
  updateCampus(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const caps = this.getCapabilities(ctx);
    if (!caps.canEditCampus || !ctx.campusId) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only a branch, school, organization, or platform administrator can update branch settings.');
    }
    this.authz.assertCampusAccess(ctx, ctx.campusId);
    const parsed = updateCampusSettingsSchema.parse(rawBody);
    const updatedAt = new Date().toISOString();
    const campusId = ctx.campusId;

    const saved = this.db.transaction(() => {
      const store = this.ensureStore();
      const next = { ...parsed, updatedAt };
      store.campuses[campusId] = next;
      this.audit.record({
        tenantId: ctx.tenantId,
        schoolId: ctx.schoolId,
        campusId,
        actorUserId: ctx.userId,
        action: 'settings.updated',
        entityType: 'campus_settings',
        entityId: campusId,
        metadata: { scope: 'CAMPUS' },
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return next;
    });

    return { campus: saved };
  }

  @Patch('finance')
  updateFinance(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const caps = this.getCapabilities(ctx);
    const financeKey = this.resolveFinanceKey(ctx);
    if (!caps.canEditFinance || !financeKey) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only a bursar or administrator can update finance settings.');
    }
    if (ctx.schoolId) {
      this.authz.assertSchoolAccess(ctx, ctx.schoolId);
    } else if (ctx.tenantId) {
      this.authz.assertTenantAccess(ctx, ctx.tenantId);
    }
    const parsed = updateFinanceSettingsSchema.parse(rawBody);
    const updatedAt = new Date().toISOString();

    const saved = this.db.transaction(() => {
      const store = this.ensureStore();
      const next = { ...parsed, updatedAt };
      store.finance[financeKey] = next;
      this.audit.record({
        tenantId: ctx.tenantId,
        schoolId: ctx.schoolId,
        campusId: ctx.campusId,
        actorUserId: ctx.userId,
        action: 'settings.updated',
        entityType: 'finance_settings',
        entityId: financeKey,
        metadata: { scope: 'FINANCE' },
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return next;
    });

    return { finance: saved };
  }

  @Patch('compliance')
  updateCompliance(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const caps = this.getCapabilities(ctx);
    const complianceKey = this.resolveComplianceKey(ctx);
    if (!caps.canEditCompliance || !complianceKey) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only an administrator can update compliance settings.');
    }
    if (ctx.schoolId && complianceKey.startsWith('school:')) {
      this.authz.assertSchoolAccess(ctx, ctx.schoolId);
    } else if (ctx.tenantId) {
      this.authz.assertTenantAccess(ctx, ctx.tenantId);
    }
    const parsed = updateComplianceSettingsSchema.parse(rawBody);
    const updatedAt = new Date().toISOString();

    const saved = this.db.transaction(() => {
      const store = this.ensureStore();
      const next = { ...parsed, updatedAt };
      store.compliance[complianceKey] = next;
      this.audit.record({
        tenantId: ctx.tenantId,
        schoolId: ctx.schoolId,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'settings.updated',
        entityType: 'compliance_settings',
        entityId: complianceKey,
        metadata: { scope: 'COMPLIANCE' },
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return next;
    });

    return { compliance: saved };
  }
}
