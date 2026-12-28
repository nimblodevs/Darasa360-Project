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
  updateOrganizationSettingsSchema,
} from './settings.schema.ts';
import {
  DEFAULT_CAMPUS_SETTINGS,
  DEFAULT_COMPLIANCE_SETTINGS,
  DEFAULT_FINANCE_SETTINGS,
  DEFAULT_PLATFORM_SETTINGS,
  DEFAULT_SCHOOL_SETTINGS,
  DEFAULT_ORGANIZATION_SETTINGS,
  DEFAULT_USER_PREFERENCES,
} from './settings.defaults.ts';
import type {
  ScopedSettingsResponse,
  SettingsCapabilities,
} from './settings.types.ts';
import { TOKENS } from '../../common/constants/tokens.ts';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import { getAuthContext, type AuthFastifyRequest } from '../../common/utils/http.helpers.ts';
import type { DarasaDatabase, DbSettingsStore } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import type { AuditService } from '../audit/index.ts';
import type { AuthzService } from '../authz/index.ts';
import type { OrganizationsService } from '../organizations/index.ts';

@Controller('settings')
@UseGuards(JwtAuthGuard)
export class SettingsController {
  constructor(
    @Inject(TOKENS.DB) private readonly db: DarasaDatabase,
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService,
    @Inject(TOKENS.ORGANIZATIONS) private readonly organizations: OrganizationsService,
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
    const isOrganizationAdmin = roleKey === 'organization_admin';
    const isSchoolAdmin = roleKey === 'school_admin';
    const isCampusAdmin = roleKey === 'campus_admin';
    const isBursar = roleKey === 'bursar';
    const isAuditor = roleKey === 'auditor';

    const hasOrganization = Boolean(ctx.organizationId);
    const hasSchool = Boolean(ctx.schoolId);
    const hasCampus = Boolean(ctx.campusId);

    return {
      canViewPlatform: isPlatformAdmin,
      canEditPlatform: isPlatformAdmin,
      canViewOrganization: hasOrganization && (isPlatformAdmin || isOrganizationAdmin || isAuditor),
      canEditOrganization: hasOrganization && (isPlatformAdmin || isOrganizationAdmin),
      canViewSchool: hasSchool && (isPlatformAdmin || isOrganizationAdmin || isSchoolAdmin || isAuditor),
      canEditSchool: hasSchool && (isPlatformAdmin || isOrganizationAdmin || isSchoolAdmin),
      canViewCampus:
        hasCampus && (isPlatformAdmin || isOrganizationAdmin || isSchoolAdmin || isCampusAdmin || isAuditor),
      canEditCampus:
        hasCampus && (isPlatformAdmin || isOrganizationAdmin || isSchoolAdmin || isCampusAdmin),
      canViewFinance:
        (hasSchool || hasOrganization) &&
        (isPlatformAdmin || isOrganizationAdmin || isSchoolAdmin || isBursar || isAuditor),
      canEditFinance:
        (hasSchool || hasOrganization) && (isPlatformAdmin || isOrganizationAdmin || isSchoolAdmin || isBursar),
      canViewCompliance:
        hasOrganization && (isPlatformAdmin || isOrganizationAdmin || isSchoolAdmin || isAuditor),
      canEditCompliance:
        hasOrganization && (isPlatformAdmin || isOrganizationAdmin || isSchoolAdmin),
    };
  }

  private resolveFinanceKey(ctx: ReturnType<typeof getAuthContext>): string | null {
    if (ctx.schoolId) return `school:${ctx.schoolId}`;
    if (ctx.organizationId) return `organization:${ctx.organizationId}`;
    return null;
  }

  private resolveComplianceKey(ctx: ReturnType<typeof getAuthContext>): string | null {
    if (ctx.schoolId && !ctx.isPlatformAdmin && ctx.roleKeys[0] === 'school_admin') {
      return `school:${ctx.schoolId}`;
    }
    if (ctx.organizationId) return `organization:${ctx.organizationId}`;
    return null;
  }

  @Get()
  getSettings(@Req() req: AuthFastifyRequest): ScopedSettingsResponse {
    const ctx = getAuthContext(req);
    const store = this.ensureStore();
    const capabilities = this.getCapabilities(ctx);
    const roleKey = ctx.isPlatformAdmin ? 'platform_admin' : ctx.roleKeys[0] ?? null;

    const organization = ctx.organizationId ? this.organizations.getOrganizationById(ctx.organizationId) : null;
    const school =
      ctx.organizationId && ctx.schoolId
        ? this.organizations.getSchoolScoped(ctx.organizationId, ctx.schoolId)
        : null;
    const campus = ctx.campusId ? this.organizations.getCampusById(ctx.campusId) : null;
    const scopedCampus = campus && campus.organizationId === ctx.organizationId ? campus : null;
    const schoolCampuses =
      capabilities.canViewSchool && ctx.organizationId && ctx.schoolId
        ? this.organizations
            .listCampusesBySchool(ctx.organizationId, ctx.schoolId)
            .map((c) => c.code)
            .filter(Boolean)
            .slice(0, 6)
        : [];
    const financeKey = this.resolveFinanceKey(ctx);
    const complianceKey = this.resolveComplianceKey(ctx);

    return {
      roleKey,
      context: {
        organizationId: organization?.id ?? ctx.organizationId,
        organizationName: organization?.name ?? null,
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
      organization:
        capabilities.canViewOrganization && ctx.organizationId
          ? { ...DEFAULT_ORGANIZATION_SETTINGS, ...(store.organizations[ctx.organizationId] ?? {}) }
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
    const organizationSettings = ctx.organizationId ? store.organizations[ctx.organizationId] : undefined;
    const platformSettings = store.platform;
    return {
      defaultExportFormat: organizationSettings?.defaultExportFormat ?? DEFAULT_ORGANIZATION_SETTINGS.defaultExportFormat,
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
        organizationId: ctx.organizationId,
        schoolId: ctx.schoolId,
        campusId: ctx.campusId,
        actorUserId: ctx.userId,
        action: 'settings.updated',
        entityType: 'user_preferences',
        entityId: ctx.userId,
        metadata: { scope: 'PREFERENCES' },
        requestId: req.requestId,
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
        organizationId: ctx.organizationId,
        schoolId: null,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'settings.updated',
        entityType: 'platform_settings',
        entityId: 'platform',
        metadata: { scope: 'PLATFORM' },
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return next;
    });

    return { platform: saved };
  }

  @Patch('organization')
  updateOrganization(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const caps = this.getCapabilities(ctx);
    if (!caps.canEditOrganization || !ctx.organizationId) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only an organization or platform administrator can update organization settings.');
    }
    this.authz.assertOrganizationAccess(ctx, ctx.organizationId);
    const parsed = updateOrganizationSettingsSchema.parse(rawBody);
    const updatedAt = new Date().toISOString();
    const organizationId = ctx.organizationId;

    const saved = this.db.transaction(() => {
      const store = this.ensureStore();
      const next = { ...parsed, updatedAt };
      store.organizations[organizationId] = next;
      this.audit.record({
        organizationId,
        schoolId: null,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'settings.updated',
        entityType: 'organization_settings',
        entityId: organizationId,
        metadata: { scope: 'ORGANIZATION' },
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return next;
    });

    return { organization: saved };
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
        organizationId: ctx.organizationId,
        schoolId,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'settings.updated',
        entityType: 'school_settings',
        entityId: schoolId,
        metadata: { scope: 'SCHOOL' },
        requestId: req.requestId,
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
        organizationId: ctx.organizationId,
        schoolId: ctx.schoolId,
        campusId,
        actorUserId: ctx.userId,
        action: 'settings.updated',
        entityType: 'campus_settings',
        entityId: campusId,
        metadata: { scope: 'CAMPUS' },
        requestId: req.requestId,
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
    } else if (ctx.organizationId) {
      this.authz.assertOrganizationAccess(ctx, ctx.organizationId);
    }
    const parsed = updateFinanceSettingsSchema.parse(rawBody);
    const updatedAt = new Date().toISOString();

    const saved = this.db.transaction(() => {
      const store = this.ensureStore();
      const next = { ...parsed, updatedAt };
      store.finance[financeKey] = next;
      this.audit.record({
        organizationId: ctx.organizationId,
        schoolId: ctx.schoolId,
        campusId: ctx.campusId,
        actorUserId: ctx.userId,
        action: 'settings.updated',
        entityType: 'finance_settings',
        entityId: financeKey,
        metadata: { scope: 'FINANCE' },
        requestId: req.requestId,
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
    } else if (ctx.organizationId) {
      this.authz.assertOrganizationAccess(ctx, ctx.organizationId);
    }
    const parsed = updateComplianceSettingsSchema.parse(rawBody);
    const updatedAt = new Date().toISOString();

    const saved = this.db.transaction(() => {
      const store = this.ensureStore();
      const next = { ...parsed, updatedAt };
      store.compliance[complianceKey] = next;
      this.audit.record({
        organizationId: ctx.organizationId,
        schoolId: ctx.schoolId,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'settings.updated',
        entityType: 'compliance_settings',
        entityId: complianceKey,
        metadata: { scope: 'COMPLIANCE' },
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return next;
    });

    return { compliance: saved };
  }
}
