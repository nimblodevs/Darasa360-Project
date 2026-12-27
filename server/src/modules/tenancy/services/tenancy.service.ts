import type {
  CampusRecord,
  OperatingModel,
  OrganizationDocumentRecord,
  OrganizationDocumentType,
  OrganizationSchoolStructure,
  RecordStatus,
  SchoolDocumentRecord,
  SchoolDocumentType,
  SchoolRecord,
  SchoolType,
  TenantRecord,
} from '../../../../../shared/types.ts';
import type { DarasaDatabase } from '../../../core/db.ts';
import { generateUuid } from '../../../core/crypto.ts';
import { ApiError } from '../../../core/errors.ts';
import type { DomainEventBus } from '../../../core/eventBus.ts';
import type { AuditService } from '../../audit/public.ts';
import type { AvailabilityCheckField } from '../../../../../shared/schemas.ts';
import {
  normalizeCodeKey,
  normalizeEmailKey,
  normalizeNameKey,
  normalizePhoneCanonical,
  normalizeRegCodeKey,
  normalizeSlugKey,
} from '../../../common/utils/uniqueness.ts';
import {
  MPESA_PHONE_ERROR_MESSAGE,
  assertValidMpesaPhone,
} from '../../../common/utils/phone.ts';

export interface FieldAvailabilityResult {
  available: boolean;
  code?: string;
  message?: string;
}

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || `org-${generateUuid().slice(0, 8)}`;
}

export class TenancyService {
  constructor(
    private readonly db: DarasaDatabase,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus
  ) {}

  public getTenantById(tenantId: string): TenantRecord | null {
    return (
      this.db.tables.tenants.find((t) => t.id === tenantId && t.deletedAt === null) ?? null
    );
  }

  public listActiveTenants(): TenantRecord[] {
    return this.db.tables.tenants
      .filter((t) => t.deletedAt === null)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  public getInitialSchoolForTenant(tenantId: string): SchoolRecord | null {
    const active = this.db.tables.schools.filter(
      (s) => s.tenantId === tenantId && s.deletedAt === null
    );
    if (active.length === 0) return null;
    const explicit = active.find((s) => s.isInitial === true);
    if (explicit) return explicit;
    return (
      [...active].sort((a, b) => {
        const timeDiff = a.createdAt.localeCompare(b.createdAt);
        return timeDiff !== 0 ? timeDiff : a.id.localeCompare(b.id);
      })[0] ?? null
    );
  }

  public canSchoolUseParentTenantContact(input: {
    tenantId: string;
    schoolId?: string;
  }): boolean {
    const initialSchool = this.getInitialSchoolForTenant(input.tenantId);
    if (!initialSchool) return true;
    if (input.schoolId) return initialSchool.id === input.schoolId;
    return false;
  }

  public checkFieldAvailability(input: {
    field: AvailabilityCheckField;
    value: string;
    excludeTenantId?: string;
    excludeSchoolId?: string;
    parentTenantId?: string;
  }): FieldAvailabilityResult {
    const activeTenants = this.db.tables.tenants.filter((t) => t.deletedAt === null);
    const activeSchools = this.db.tables.schools.filter((s) => s.deletedAt === null);

    switch (input.field) {
      case 'orgName': {
        const key = normalizeNameKey(input.value);
        if (!key) return { available: true };
        const taken = activeTenants.some(
          (t) => t.id !== input.excludeTenantId && normalizeNameKey(t.name) === key
        );
        return taken
          ? {
              available: false,
              code: 'TENANT_NAME_EXISTS',
              message: 'This organization name is already registered. Choose a different name.',
            }
          : { available: true };
      }

      case 'orgCode': {
        const key = normalizeCodeKey(input.value);
        if (!key) return { available: true };
        const taken = activeTenants.some(
          (t) => t.id !== input.excludeTenantId && normalizeCodeKey(t.code) === key
        );
        return taken
          ? {
              available: false,
              code: 'TENANT_CODE_EXISTS',
              message: 'This organization code is already in use. Choose a different code.',
            }
          : { available: true };
      }

      case 'orgSlug': {
        const key = normalizeSlugKey(input.value);
        if (!key) return { available: true };
        const taken = activeTenants.some(
          (t) => t.id !== input.excludeTenantId && normalizeSlugKey(t.slug) === key
        );
        return taken
          ? {
              available: false,
              code: 'TENANT_SLUG_EXISTS',
              message: 'This workspace URL is already taken. Choose a different URL.',
            }
          : { available: true };
      }

      case 'schoolName': {
        const key = normalizeNameKey(input.value);
        if (!key) return { available: true };
        const match = activeSchools.find(
          (s) => s.id !== input.excludeSchoolId && normalizeNameKey(s.name) === key
        );
        if (!match) return { available: true };
        const sameOrg = Boolean(input.parentTenantId && match.tenantId === input.parentTenantId);
        return {
          available: false,
          code: 'SCHOOL_NAME_EXISTS',
          message: sameOrg
            ? 'A school with this name already exists in this organization. Choose a different name.'
            : 'This school name is already registered. Choose a different name.',
        };
      }

      case 'schoolCode': {
        const key = normalizeCodeKey(input.value);
        if (!key) return { available: true };
        const match = activeSchools.find(
          (s) => s.id !== input.excludeSchoolId && normalizeCodeKey(s.code) === key
        );
        if (!match) return { available: true };
        const sameOrg = Boolean(input.parentTenantId && match.tenantId === input.parentTenantId);
        return {
          available: false,
          code: 'SCHOOL_CODE_EXISTS',
          message: sameOrg
            ? 'This school code is already used by another school in this organization. Choose a different code.'
            : 'This school code is already in use. Choose a different code.',
        };
      }

      case 'registrationNumber': {
        const key = normalizeRegCodeKey(input.value);
        if (!key) return { available: true };
        const match = activeSchools.find(
          (s) =>
            s.id !== input.excludeSchoolId &&
            normalizeRegCodeKey(s.registrationNumber) === key
        );
        if (!match) return { available: true };
        const sameOrg = Boolean(input.parentTenantId && match.tenantId === input.parentTenantId);
        return {
          available: false,
          code: 'SCHOOL_REG_NUMBER_EXISTS',
          message: sameOrg
            ? 'This registration / MoE number is already used by another school in this organization.'
            : 'This registration / MoE number is already registered to another school.',
        };
      }

      case 'nemisNumber': {
        const key = normalizeRegCodeKey(input.value);
        if (!key) return { available: true };
        const match = activeSchools.find(
          (s) =>
            s.id !== input.excludeSchoolId && normalizeRegCodeKey(s.nemisNumber) === key
        );
        if (!match) return { available: true };
        const sameOrg = Boolean(input.parentTenantId && match.tenantId === input.parentTenantId);
        return {
          available: false,
          code: 'SCHOOL_NEMIS_EXISTS',
          message: sameOrg
            ? 'This NEMIS code is already used by another school in this organization.'
            : 'This NEMIS code is already registered to another school.',
        };
      }

      case 'knecCentreNumber': {
        const key = normalizeRegCodeKey(input.value);
        if (!key) return { available: true };
        const match = activeSchools.find(
          (s) =>
            s.id !== input.excludeSchoolId &&
            normalizeRegCodeKey(s.knecCentreNumber) === key
        );
        if (!match) return { available: true };
        const sameOrg = Boolean(input.parentTenantId && match.tenantId === input.parentTenantId);
        return {
          available: false,
          code: 'SCHOOL_KNEC_EXISTS',
          message: sameOrg
            ? 'This KNEC centre code is already used by another school in this organization.'
            : 'This KNEC centre code is already registered to another school.',
        };
      }

      case 'orgEmail': {
        const key = normalizeEmailKey(input.value);
        if (!key) return { available: true };
        const takenByTenant = activeTenants.some(
          (t) => t.id !== input.excludeTenantId && normalizeEmailKey(t.email) === key
        );
        if (takenByTenant) {
          return {
            available: false,
            code: 'EMAIL_ALREADY_REGISTERED',
            message: 'This email address is already registered. Use a different email.',
          };
        }
        const initialSchoolForOrg = input.excludeTenantId
          ? this.getInitialSchoolForTenant(input.excludeTenantId)
          : null;
        const collidingSchool = activeSchools.find(
          (s) =>
            s.id !== input.excludeSchoolId &&
            s.id !== initialSchoolForOrg?.id &&
            normalizeEmailKey(s.email) === key
        );
        if (collidingSchool) {
          if (input.excludeTenantId && collidingSchool.tenantId === input.excludeTenantId) {
            return {
              available: false,
              code: 'ORG_EMAIL_RESERVED_FOR_INITIAL_SCHOOL',
              message:
                'This email address is already used by an additional school. An organization can only share its email with its initial school.',
            };
          }
          return {
            available: false,
            code: 'EMAIL_ALREADY_REGISTERED',
            message: 'This email address is already registered. Use a different email.',
          };
        }
        return { available: true };
      }

      case 'schoolEmail': {
        const key = normalizeEmailKey(input.value);
        if (!key) return { available: true };
        const allowParentContact = input.parentTenantId
          ? this.canSchoolUseParentTenantContact({
              tenantId: input.parentTenantId,
              schoolId: input.excludeSchoolId,
            })
          : false;
        const collidingTenant = activeTenants.find(
          (t) => t.id !== input.excludeTenantId && normalizeEmailKey(t.email) === key
        );
        if (collidingTenant) {
          const isParentTenant = Boolean(
            input.parentTenantId && collidingTenant.id === input.parentTenantId
          );
          if (!isParentTenant) {
            return {
              available: false,
              code: 'EMAIL_ALREADY_REGISTERED',
              message: 'This email address is already registered. Use a different email.',
            };
          }
          if (!allowParentContact) {
            return {
              available: false,
              code: 'ORG_EMAIL_RESERVED_FOR_INITIAL_SCHOOL',
              message:
                'Only the initial school in this organization can use the organization email address. Use a unique email for additional schools.',
            };
          }
        }
        const collidingSchool = activeSchools.find(
          (s) => s.id !== input.excludeSchoolId && normalizeEmailKey(s.email) === key
        );
        if (!collidingSchool) return { available: true };
        const sameOrg = Boolean(
          input.parentTenantId && collidingSchool.tenantId === input.parentTenantId
        );
        return {
          available: false,
          code: 'EMAIL_ALREADY_REGISTERED',
          message: sameOrg
            ? 'This email address is already used by another school in this organization. Use a different email.'
            : 'This email address is already registered. Use a different email.',
        };
      }

      case 'email': {
        const key = normalizeEmailKey(input.value);
        if (!key) return { available: true };
        const takenByTenant = activeTenants.some(
          (t) => t.id !== input.excludeTenantId && normalizeEmailKey(t.email) === key
        );
        const takenBySchool = activeSchools.some(
          (s) => s.id !== input.excludeSchoolId && normalizeEmailKey(s.email) === key
        );
        return takenByTenant || takenBySchool
          ? {
              available: false,
              code: 'EMAIL_ALREADY_REGISTERED',
              message: 'This email address is already registered. Use a different email.',
            }
          : { available: true };
      }

      case 'orgPhone': {
        const key = normalizePhoneCanonical(input.value);
        if (!key) {
          return {
            available: false,
            code: 'INVALID_PHONE_NUMBER',
            message: MPESA_PHONE_ERROR_MESSAGE,
          };
        }
        const takenByTenant = activeTenants.some(
          (t) => t.id !== input.excludeTenantId && normalizePhoneCanonical(t.phoneNumber) === key
        );
        if (takenByTenant) {
          return {
            available: false,
            code: 'PHONE_ALREADY_REGISTERED',
            message: 'This phone number is already registered. Use a different phone number.',
          };
        }
        const initialSchoolForOrg = input.excludeTenantId
          ? this.getInitialSchoolForTenant(input.excludeTenantId)
          : null;
        const collidingSchool = activeSchools.find(
          (s) =>
            s.id !== input.excludeSchoolId &&
            s.id !== initialSchoolForOrg?.id &&
            normalizePhoneCanonical(s.phoneNumber) === key
        );
        if (collidingSchool) {
          if (input.excludeTenantId && collidingSchool.tenantId === input.excludeTenantId) {
            return {
              available: false,
              code: 'ORG_PHONE_RESERVED_FOR_INITIAL_SCHOOL',
              message:
                'This phone number is already used by an additional school. An organization can only share its phone number with its initial school.',
            };
          }
          return {
            available: false,
            code: 'PHONE_ALREADY_REGISTERED',
            message: 'This phone number is already registered. Use a different phone number.',
          };
        }
        return { available: true };
      }

      case 'schoolPhone': {
        const key = normalizePhoneCanonical(input.value);
        if (!key) {
          return {
            available: false,
            code: 'INVALID_PHONE_NUMBER',
            message: MPESA_PHONE_ERROR_MESSAGE,
          };
        }
        const allowParentContact = input.parentTenantId
          ? this.canSchoolUseParentTenantContact({
              tenantId: input.parentTenantId,
              schoolId: input.excludeSchoolId,
            })
          : false;
        const collidingTenant = activeTenants.find(
          (t) => t.id !== input.excludeTenantId && normalizePhoneCanonical(t.phoneNumber) === key
        );
        if (collidingTenant) {
          const isParentTenant = Boolean(
            input.parentTenantId && collidingTenant.id === input.parentTenantId
          );
          if (!isParentTenant) {
            return {
              available: false,
              code: 'PHONE_ALREADY_REGISTERED',
              message: 'This phone number is already registered. Use a different phone number.',
            };
          }
          if (!allowParentContact) {
            return {
              available: false,
              code: 'ORG_PHONE_RESERVED_FOR_INITIAL_SCHOOL',
              message:
                'Only the initial school in this organization can use the organization phone number. Use a unique phone number for additional schools.',
            };
          }
        }
        const collidingSchool = activeSchools.find(
          (s) => s.id !== input.excludeSchoolId && normalizePhoneCanonical(s.phoneNumber) === key
        );
        if (!collidingSchool) return { available: true };
        const sameOrg = Boolean(
          input.parentTenantId && collidingSchool.tenantId === input.parentTenantId
        );
        return {
          available: false,
          code: 'PHONE_ALREADY_REGISTERED',
          message: sameOrg
            ? 'This phone number is already used by another school in this organization. Use a different phone number.'
            : 'This phone number is already registered. Use a different phone number.',
        };
      }

      case 'phone': {
        const key = normalizePhoneCanonical(input.value);
        if (!key) {
          return {
            available: false,
            code: 'INVALID_PHONE_NUMBER',
            message: MPESA_PHONE_ERROR_MESSAGE,
          };
        }
        const takenByTenant = activeTenants.some(
          (t) => t.id !== input.excludeTenantId && normalizePhoneCanonical(t.phoneNumber) === key
        );
        const takenBySchool = activeSchools.some(
          (s) => s.id !== input.excludeSchoolId && normalizePhoneCanonical(s.phoneNumber) === key
        );
        return takenByTenant || takenBySchool
          ? {
              available: false,
              code: 'PHONE_ALREADY_REGISTERED',
              message: 'This phone number is already registered. Use a different phone number.',
            }
          : { available: true };
      }
    }
  }

  private assertFieldAvailable(input: {
    field: AvailabilityCheckField;
    value: string | null | undefined;
    excludeTenantId?: string;
    excludeSchoolId?: string;
    parentTenantId?: string;
  }): void {
    if (!input.value || !input.value.trim()) return;
    const result = this.checkFieldAvailability({
      field: input.field,
      value: input.value,
      excludeTenantId: input.excludeTenantId,
      excludeSchoolId: input.excludeSchoolId,
      parentTenantId: input.parentTenantId,
    });
    if (!result.available) {
      throw new ApiError(
        409,
        result.code ?? 'FIELD_ALREADY_EXISTS',
        result.message ?? 'This value is already registered.'
      );
    }
  }

  public createTenant(input: {
    name: string;
    code?: string | null;
    slug?: string;
    schoolStructure?: OrganizationSchoolStructure;
    logoUrl?: string | null;
    motto?: string | null;
    vision?: string | null;
    mission?: string | null;
    county?: string | null;
    subCounty?: string | null;
    poAddress?: string | null;
    phoneNumber?: string | null;
    email?: string | null;
    emailVerifiedAt?: string | null;
    phoneVerifiedAt?: string | null;
    documents?: Array<{
      type: OrganizationDocumentType;
      name: string;
      mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
      sizeBytes: number;
      dataUrl: string;
    }>;
    actorUserId: string;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): TenantRecord {
    const now = new Date().toISOString();
    const schoolStructure: OrganizationSchoolStructure = input.schoolStructure ?? 'MULTIPLE';
    const trimmedName = input.name.trim();
    const code = input.code?.trim().toUpperCase() || null;
    const rawPhone = input.phoneNumber?.trim() || null;
    const phoneNumber = rawPhone
      ? assertValidMpesaPhone(rawPhone, 'Organization phone number').display
      : null;
    const email = input.email?.trim().toLowerCase() || null;

    this.assertFieldAvailable({ field: 'orgName', value: trimmedName });
    if (code) {
      this.assertFieldAvailable({ field: 'orgCode', value: code });
    }
    let slug: string;
    if (input.slug && input.slug.trim()) {
      slug = input.slug.trim().toLowerCase();
      this.assertFieldAvailable({ field: 'orgSlug', value: slug });
    } else {
      slug = slugify(trimmedName);
      if (this.db.tables.tenants.some((t) => t.slug === slug && t.deletedAt === null)) {
        slug = `${slug}-${generateUuid().slice(0, 4)}`;
      }
    }
    if (phoneNumber) {
      this.assertFieldAvailable({ field: 'orgPhone', value: phoneNumber });
    }
    if (email) {
      this.assertFieldAvailable({ field: 'orgEmail', value: email });
    }

    const logoUrl = input.logoUrl?.trim() || null;
    const motto = input.motto?.trim() || null;
    const vision = input.vision?.trim() || null;
    const mission = input.mission?.trim() || null;
    const county = input.county?.trim() || null;
    const subCounty = input.subCounty?.trim() || null;
    const poAddress = input.poAddress?.trim() || null;
    const documents: OrganizationDocumentRecord[] = (input.documents ?? []).map((doc) => ({
      id: generateUuid(),
      type: doc.type,
      name: doc.name.trim(),
      mimeType: doc.mimeType,
      sizeBytes: doc.sizeBytes,
      dataUrl: doc.dataUrl,
      uploadedAt: now,
    }));

    const tenant = this.db.insertTenant({
      id: generateUuid(),
      name: input.name.trim(),
      code,
      slug,
      schoolStructure,
      logoUrl,
      motto,
      vision,
      mission,
      county,
      subCounty,
      poAddress,
      phoneNumber,
      email,
      emailVerifiedAt: email ? (input.emailVerifiedAt ?? null) : null,
      phoneVerifiedAt: phoneNumber ? (input.phoneVerifiedAt ?? null) : null,
      ...(documents.length > 0 ? { documents } : {}),
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    this.audit.record({
      tenantId: tenant.id,
      schoolId: null,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'tenant.created',
      entityType: 'tenant',
      entityId: tenant.id,
      metadata: {
        name: tenant.name,
        ...(code ? { code } : {}),
        slug: tenant.slug,
        schoolStructure: tenant.schoolStructure,
        hasLogo: Boolean(logoUrl),
        motto: tenant.motto,
        ...(county ? { county } : {}),
        ...(subCounty ? { subCounty } : {}),
        ...(documents.length > 0
          ? {
              documentCount: documents.length,
              documentTypes: documents.map((d) => d.type),
            }
          : {}),
      },
      correlationId: input.correlationId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    this.events.emit({
      name: 'TenantCreated',
      occurredAt: now,
      correlationId: input.correlationId,
      actorUserId: input.actorUserId,
      tenantId: tenant.id,
      schoolId: null,
      campusId: null,
      payload: {
        name: tenant.name,
        ...(code ? { code } : {}),
        slug: tenant.slug,
        schoolStructure: tenant.schoolStructure,
      },
    });

    return tenant;
  }

  public updateTenant(input: {
    tenantId: string;
    name?: string;
    code?: string | null;
    schoolStructure?: OrganizationSchoolStructure;
    logoUrl?: string | null;
    motto?: string | null;
    vision?: string | null;
    mission?: string | null;
    county?: string | null;
    subCounty?: string | null;
    poAddress?: string | null;
    phoneNumber?: string | null;
    email?: string | null;
    emailVerifiedAt?: string | null;
    phoneVerifiedAt?: string | null;
    status?: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
    actorUserId: string;
    actorIsPlatformAdmin?: boolean;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): TenantRecord {
    const tenant = this.getTenantById(input.tenantId);
    if (!tenant) {
      throw new ApiError(404, 'TENANT_NOT_FOUND', 'Organization not found.');
    }

    const currentStructure: OrganizationSchoolStructure = tenant.schoolStructure ?? 'MULTIPLE';
    if (
      input.schoolStructure === 'MULTIPLE' &&
      currentStructure === 'SINGLE' &&
      input.actorIsPlatformAdmin === false
    ) {
      throw new ApiError(
        403,
        'PLATFORM_ADMIN_REQUIRED',
        'Only a platform administrator can allow multiple schools after an organization is created.'
      );
    }

    if (
      input.status !== undefined &&
      input.status !== tenant.status &&
      input.actorIsPlatformAdmin === false
    ) {
      throw new ApiError(
        403,
        'PLATFORM_ADMIN_REQUIRED',
        'Only a platform administrator can change an organization status.'
      );
    }

    if (input.schoolStructure === 'SINGLE') {
      const activeSchools = this.listSchoolsByTenant(tenant.id);
      if (activeSchools.length > 1) {
        throw new ApiError(
          409,
          'TOO_MANY_SCHOOLS',
          `Cannot switch to a single-school organization while ${activeSchools.length} schools are active.`
        );
      }
    }

    const patch: Partial<TenantRecord> = {};
    if (input.name !== undefined) {
      const nextName = input.name.trim();
      this.assertFieldAvailable({ field: 'orgName', value: nextName, excludeTenantId: tenant.id });
      patch.name = nextName;
    }
    if (input.code !== undefined) {
      const nextCode = input.code?.trim().toUpperCase() || null;
      if (nextCode) {
        this.assertFieldAvailable({ field: 'orgCode', value: nextCode, excludeTenantId: tenant.id });
      }
      patch.code = nextCode;
    }
    if (input.schoolStructure !== undefined) patch.schoolStructure = input.schoolStructure;
    if (input.logoUrl !== undefined) patch.logoUrl = input.logoUrl?.trim() || null;
    if (input.motto !== undefined) patch.motto = input.motto?.trim() || null;
    if (input.vision !== undefined) patch.vision = input.vision?.trim() || null;
    if (input.mission !== undefined) patch.mission = input.mission?.trim() || null;
    if (input.county !== undefined) patch.county = input.county?.trim() || null;
    if (input.subCounty !== undefined) patch.subCounty = input.subCounty?.trim() || null;
    if (input.poAddress !== undefined) patch.poAddress = input.poAddress?.trim() || null;
    if (input.phoneNumber !== undefined) {
      const rawPhone = input.phoneNumber?.trim() || null;
      const nextPhone = rawPhone
        ? assertValidMpesaPhone(rawPhone, 'Organization phone number').display
        : null;
      if (nextPhone) {
        this.assertFieldAvailable({ field: 'orgPhone', value: nextPhone, excludeTenantId: tenant.id });
      }
      const phoneChanged =
        normalizePhoneCanonical(tenant.phoneNumber) !== normalizePhoneCanonical(nextPhone);
      patch.phoneNumber = nextPhone;
      if (!nextPhone) {
        patch.phoneVerifiedAt = null;
      } else if (phoneChanged) {
        patch.phoneVerifiedAt = input.phoneVerifiedAt ?? null;
      } else if (input.phoneVerifiedAt !== undefined) {
        patch.phoneVerifiedAt = input.phoneVerifiedAt;
      }
    } else if (input.phoneVerifiedAt !== undefined && tenant.phoneNumber) {
      patch.phoneVerifiedAt = input.phoneVerifiedAt;
    }
    if (input.email !== undefined) {
      const nextEmail = input.email?.trim().toLowerCase() || null;
      if (nextEmail) {
        this.assertFieldAvailable({ field: 'orgEmail', value: nextEmail, excludeTenantId: tenant.id });
      }
      const emailChanged =
        normalizeEmailKey(tenant.email) !== normalizeEmailKey(nextEmail);
      patch.email = nextEmail;
      if (!nextEmail) {
        patch.emailVerifiedAt = null;
      } else if (emailChanged) {
        patch.emailVerifiedAt = input.emailVerifiedAt ?? null;
      } else if (input.emailVerifiedAt !== undefined) {
        patch.emailVerifiedAt = input.emailVerifiedAt;
      }
    } else if (input.emailVerifiedAt !== undefined && tenant.email) {
      patch.emailVerifiedAt = input.emailVerifiedAt;
    }
    if (input.status !== undefined) {
      patch.status = input.status;
    }

    const updated = this.db.updateTenant(tenant.id, patch);
    if (!updated) {
      throw new ApiError(404, 'TENANT_NOT_FOUND', 'Organization not found.');
    }

    const auditMeta: Record<string, unknown> = {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.code !== undefined ? { code: patch.code } : {}),
      ...(patch.schoolStructure !== undefined ? { schoolStructure: patch.schoolStructure } : {}),
      ...(patch.logoUrl !== undefined ? { hasLogo: Boolean(patch.logoUrl) } : {}),
      ...(patch.motto !== undefined ? { motto: patch.motto } : {}),
      ...(patch.vision !== undefined ? { hasVision: Boolean(patch.vision) } : {}),
      ...(patch.mission !== undefined ? { hasMission: Boolean(patch.mission) } : {}),
      ...(patch.county !== undefined ? { county: patch.county } : {}),
      ...(patch.subCounty !== undefined ? { subCounty: patch.subCounty } : {}),
      ...(patch.poAddress !== undefined ? { hasAddress: Boolean(patch.poAddress) } : {}),
      ...(patch.phoneNumber !== undefined ? { hasPhone: Boolean(patch.phoneNumber) } : {}),
      ...(patch.email !== undefined ? { hasEmail: Boolean(patch.email) } : {}),
      ...(patch.status !== undefined ? { previousStatus: tenant.status, status: patch.status } : {}),
      ...(input.actorIsPlatformAdmin ? { updatedByPlatformAdmin: true } : {}),
    };

    this.audit.record({
      tenantId: updated.id,
      schoolId: null,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'tenant.updated',
      entityType: 'tenant',
      entityId: updated.id,
      metadata: auditMeta,
      correlationId: input.correlationId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return updated;
  }

  /**
   * Creates a school AND automatically creates exactly one default campus
   * in the same DB transaction (AC-10 / ADR-006).
   */
  public createSchool(input: {
    tenantId: string;
    name: string;
    code: string;
    operatingModel: OperatingModel;
    schoolType?: SchoolType;
    logoUrl?: string | null;
    defaultCampusName?: string;
    email?: string | null;
    phoneNumber?: string | null;
    emailVerifiedAt?: string | null;
    phoneVerifiedAt?: string | null;
    poAddress?: string | null;
    website?: string | null;
    registrationNumber?: string | null;
    nemisNumber?: string | null;
    knecCentreNumber?: string | null;
    establishedYear?: number | null;
    county?: string | null;
    subCounty?: string | null;
    location?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    nearestLandmark?: string | null;
    documents?: Array<{
      type: SchoolDocumentType;
      name: string;
      mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
      sizeBytes: number;
      dataUrl: string;
    }>;
    actorUserId: string;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): { school: SchoolRecord; defaultCampus: CampusRecord } {
    const now = new Date().toISOString();
    const code = input.code.trim().toUpperCase();

    const tenant = this.getTenantById(input.tenantId);
    if (!tenant) {
      throw new ApiError(404, 'TENANT_NOT_FOUND', 'Organization not found.');
    }
    if ((tenant.schoolStructure ?? 'MULTIPLE') === 'SINGLE') {
      const existingCount = this.db.tables.schools.filter(
        (s) => s.tenantId === input.tenantId && s.deletedAt === null
      ).length;
      if (existingCount >= 1) {
        throw new ApiError(
          409,
          'SINGLE_SCHOOL_ORG',
          'This organization is configured for one school. Switch it to Multiple schools to add another school.'
        );
      }
    }

    const rawPhone = input.phoneNumber?.trim() || null;
    const phoneNumber = rawPhone
      ? assertValidMpesaPhone(rawPhone, 'School phone number').display
      : null;
    const poAddress = input.poAddress?.trim() || null;
    const email = input.email?.trim().toLowerCase() || null;
    const website = input.website?.trim() || null;
    const registrationNumber = input.registrationNumber?.trim() || null;
    const nemisNumber = input.nemisNumber?.trim().toUpperCase() || null;
    const knecCentreNumber = input.knecCentreNumber?.trim().toUpperCase() || null;

    this.assertFieldAvailable({
      field: 'schoolName',
      value: input.name,
      parentTenantId: input.tenantId,
    });
    this.assertFieldAvailable({
      field: 'schoolCode',
      value: code,
      parentTenantId: input.tenantId,
    });
    if (email) {
      this.assertFieldAvailable({
        field: 'schoolEmail',
        value: email,
        parentTenantId: input.tenantId,
      });
    }
    if (phoneNumber) {
      this.assertFieldAvailable({
        field: 'schoolPhone',
        value: phoneNumber,
        parentTenantId: input.tenantId,
      });
    }
    if (registrationNumber) {
      this.assertFieldAvailable({
        field: 'registrationNumber',
        value: registrationNumber,
        parentTenantId: input.tenantId,
      });
    }
    if (nemisNumber) {
      this.assertFieldAvailable({
        field: 'nemisNumber',
        value: nemisNumber,
        parentTenantId: input.tenantId,
      });
    }
    if (knecCentreNumber) {
      this.assertFieldAvailable({
        field: 'knecCentreNumber',
        value: knecCentreNumber,
        parentTenantId: input.tenantId,
      });
    }

    const hasCoords =
      typeof input.latitude === 'number' && typeof input.longitude === 'number';
    const latitude = hasCoords ? Number(input.latitude!.toFixed(6)) : null;
    const longitude = hasCoords ? Number(input.longitude!.toFixed(6)) : null;
    const formattedCoords = hasCoords ? `${latitude!.toFixed(6)}, ${longitude!.toFixed(6)}` : null;
    const location = input.location?.trim() || formattedCoords;
    const nearestLandmark = input.nearestLandmark?.trim() || null;
    const county = input.county?.trim() || null;
    const subCounty = input.subCounty?.trim() || null;
    const establishedYear =
      typeof input.establishedYear === 'number' ? Math.trunc(input.establishedYear) : null;
    const documents: SchoolDocumentRecord[] = (input.documents ?? []).map((doc) => ({
      id: generateUuid(),
      type: doc.type,
      name: doc.name.trim(),
      mimeType: doc.mimeType,
      sizeBytes: doc.sizeBytes,
      dataUrl: doc.dataUrl,
      uploadedAt: now,
    }));

    const isInitial = this.getInitialSchoolForTenant(input.tenantId) === null;

    const school = this.db.insertSchool({
      id: generateUuid(),
      tenantId: input.tenantId,
      name: input.name.trim(),
      code,
      operatingModel: input.operatingModel,
      schoolType: input.schoolType ?? 'PRIVATE',
      logoUrl: input.logoUrl?.trim() || null,
      isInitial,
      email,
      phoneNumber,
      emailVerifiedAt: email ? (input.emailVerifiedAt ?? null) : null,
      phoneVerifiedAt: phoneNumber ? (input.phoneVerifiedAt ?? null) : null,
      poAddress,
      website,
      registrationNumber,
      nemisNumber,
      knecCentreNumber,
      establishedYear,
      county,
      subCounty,
      location,
      latitude,
      longitude,
      nearestLandmark,
      ...(documents.length > 0 ? { documents } : {}),
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const defaultCampus = this.db.insertCampus({
      id: generateUuid(),
      tenantId: school.tenantId,
      schoolId: school.id,
      name:
        input.defaultCampusName?.trim() ||
        (input.operatingModel === 'STANDALONE' ? `${school.name} (Main)` : 'Main Campus'),
      code: 'MAIN',
      logoUrl: input.logoUrl?.trim() || null,
      county,
      subCounty,
      location,
      latitude,
      longitude,
      nearestLandmark,
      email,
      phoneNumber,
      emailVerifiedAt: email ? (input.emailVerifiedAt ?? null) : null,
      phoneVerifiedAt: phoneNumber ? (input.phoneVerifiedAt ?? null) : null,
      poAddress,
      isDefault: true,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    this.audit.record({
      tenantId: school.tenantId,
      schoolId: school.id,
      campusId: defaultCampus.id,
      actorUserId: input.actorUserId,
      action: 'school.created',
      entityType: 'school',
      entityId: school.id,
      metadata: {
        name: school.name,
        code: school.code,
        operatingModel: school.operatingModel,
        schoolType: school.schoolType ?? 'PRIVATE',
        isInitial: Boolean(school.isInitial),
        defaultCampusId: defaultCampus.id,
        location: school.location,
        county: school.county,
        subCounty: school.subCounty,
        nearestLandmark: school.nearestLandmark,
        phoneNumber: school.phoneNumber,
        poAddress: school.poAddress,
        email: school.email,
        registrationNumber: school.registrationNumber,
        nemisNumber: school.nemisNumber,
        knecCentreNumber: school.knecCentreNumber,
        ...(documents.length > 0
          ? {
              documentCount: documents.length,
              documentTypes: documents.map((d) => d.type),
            }
          : {}),
      },
      correlationId: input.correlationId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    this.events.emit({
      name: 'SchoolCreated',
      occurredAt: now,
      correlationId: input.correlationId,
      actorUserId: input.actorUserId,
      tenantId: school.tenantId,
      schoolId: school.id,
      campusId: defaultCampus.id,
      payload: {
        operatingModel: school.operatingModel,
        defaultCampusId: defaultCampus.id,
      },
    });

    return { school, defaultCampus };
  }

  public listSchoolsByTenant(tenantId: string): SchoolRecord[] {
    return this.db.withRls({ currentTenantId: tenantId, currentUserId: null }, () =>
      this.db.selectSchools()
    );
  }

  public getSchoolById(schoolId: string): SchoolRecord | null {
    return (
      this.db.tables.schools.find((s) => s.id === schoolId && s.deletedAt === null) ?? null
    );
  }

  public getSchoolScoped(tenantId: string, schoolId: string): SchoolRecord | null {
    return this.db.withRls({ currentTenantId: tenantId, currentUserId: null }, () =>
      this.db.selectSchools().find((s) => s.id === schoolId) ?? null
    );
  }

  public updateSchool(input: {
    tenantId: string;
    schoolId: string;
    name?: string;
    operatingModel?: OperatingModel;
    schoolType?: SchoolType;
    logoUrl?: string | null;
    email?: string | null;
    phoneNumber?: string | null;
    emailVerifiedAt?: string | null;
    phoneVerifiedAt?: string | null;
    poAddress?: string | null;
    website?: string | null;
    registrationNumber?: string | null;
    nemisNumber?: string | null;
    knecCentreNumber?: string | null;
    establishedYear?: number | null;
    county?: string | null;
    subCounty?: string | null;
    location?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    nearestLandmark?: string | null;
    status?: RecordStatus;
    actorUserId: string;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): SchoolRecord {
    const existing = this.getSchoolScoped(input.tenantId, input.schoolId);
    if (!existing) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found in active tenant scope.');
    }

    if (input.operatingModel === 'STANDALONE' && existing.operatingModel === 'MULTI_CAMPUS') {
      const activeCampusCount = this.db.tables.campuses.filter(
        (c) =>
          c.tenantId === input.tenantId &&
          c.schoolId === input.schoolId &&
          c.status === 'ACTIVE' &&
          c.deletedAt === null
      ).length;
      if (activeCampusCount > 1) {
        throw new ApiError(
          409,
          'MULTI_CAMPUS_IN_USE',
          'Cannot switch to standalone mode while multiple active campuses exist.'
        );
      }
    }

    const patch: Partial<SchoolRecord> = {};
    if (input.name !== undefined) {
      const nextName = input.name.trim();
      this.assertFieldAvailable({
        field: 'schoolName',
        value: nextName,
        excludeSchoolId: existing.id,
        parentTenantId: input.tenantId,
      });
      patch.name = nextName;
    }
    if (input.operatingModel !== undefined) patch.operatingModel = input.operatingModel;
    if (input.schoolType !== undefined) patch.schoolType = input.schoolType;
    if (input.logoUrl !== undefined) patch.logoUrl = input.logoUrl?.trim() || null;
    if (input.email !== undefined) {
      const nextEmail = input.email?.trim().toLowerCase() || null;
      if (nextEmail) {
        this.assertFieldAvailable({
          field: 'schoolEmail',
          value: nextEmail,
          excludeSchoolId: existing.id,
          parentTenantId: input.tenantId,
        });
      }
      const emailChanged =
        normalizeEmailKey(existing.email) !== normalizeEmailKey(nextEmail);
      patch.email = nextEmail;
      if (!nextEmail) {
        patch.emailVerifiedAt = null;
      } else if (emailChanged) {
        patch.emailVerifiedAt = input.emailVerifiedAt ?? null;
      } else if (input.emailVerifiedAt !== undefined) {
        patch.emailVerifiedAt = input.emailVerifiedAt;
      }
    } else if (input.emailVerifiedAt !== undefined && existing.email) {
      patch.emailVerifiedAt = input.emailVerifiedAt;
    }
    if (input.phoneNumber !== undefined) {
      const rawPhone = input.phoneNumber?.trim() || null;
      const nextPhone = rawPhone
        ? assertValidMpesaPhone(rawPhone, 'School phone number').display
        : null;
      if (nextPhone) {
        this.assertFieldAvailable({
          field: 'schoolPhone',
          value: nextPhone,
          excludeSchoolId: existing.id,
          parentTenantId: input.tenantId,
        });
      }
      const phoneChanged =
        normalizePhoneCanonical(existing.phoneNumber) !== normalizePhoneCanonical(nextPhone);
      patch.phoneNumber = nextPhone;
      if (!nextPhone) {
        patch.phoneVerifiedAt = null;
      } else if (phoneChanged) {
        patch.phoneVerifiedAt = input.phoneVerifiedAt ?? null;
      } else if (input.phoneVerifiedAt !== undefined) {
        patch.phoneVerifiedAt = input.phoneVerifiedAt;
      }
    } else if (input.phoneVerifiedAt !== undefined && existing.phoneNumber) {
      patch.phoneVerifiedAt = input.phoneVerifiedAt;
    }
    if (input.poAddress !== undefined) patch.poAddress = input.poAddress?.trim() || null;
    if (input.website !== undefined) patch.website = input.website?.trim() || null;
    if (input.registrationNumber !== undefined) {
      const nextReg = input.registrationNumber?.trim() || null;
      if (nextReg) {
        this.assertFieldAvailable({
          field: 'registrationNumber',
          value: nextReg,
          excludeSchoolId: existing.id,
          parentTenantId: input.tenantId,
        });
      }
      patch.registrationNumber = nextReg;
    }
    if (input.nemisNumber !== undefined) {
      const nextNemis = input.nemisNumber?.trim().toUpperCase() || null;
      if (nextNemis) {
        this.assertFieldAvailable({
          field: 'nemisNumber',
          value: nextNemis,
          excludeSchoolId: existing.id,
          parentTenantId: input.tenantId,
        });
      }
      patch.nemisNumber = nextNemis;
    }
    if (input.knecCentreNumber !== undefined) {
      const nextKnec = input.knecCentreNumber?.trim().toUpperCase() || null;
      if (nextKnec) {
        this.assertFieldAvailable({
          field: 'knecCentreNumber',
          value: nextKnec,
          excludeSchoolId: existing.id,
          parentTenantId: input.tenantId,
        });
      }
      patch.knecCentreNumber = nextKnec;
    }
    if (input.county !== undefined) patch.county = input.county?.trim() || null;
    if (input.subCounty !== undefined) patch.subCounty = input.subCounty?.trim() || null;
    if (input.establishedYear !== undefined) {
      patch.establishedYear =
        typeof input.establishedYear === 'number' ? Math.trunc(input.establishedYear) : null;
    }
    if (input.location !== undefined) patch.location = input.location?.trim() || null;
    if (input.latitude !== undefined) {
      patch.latitude = typeof input.latitude === 'number' ? Number(input.latitude.toFixed(6)) : null;
    }
    if (input.longitude !== undefined) {
      patch.longitude = typeof input.longitude === 'number' ? Number(input.longitude.toFixed(6)) : null;
    }
    if (
      input.location === undefined &&
      typeof patch.latitude === 'number' &&
      typeof patch.longitude === 'number'
    ) {
      patch.location = `${patch.latitude.toFixed(6)}, ${patch.longitude.toFixed(6)}`;
    }
    if (input.nearestLandmark !== undefined) patch.nearestLandmark = input.nearestLandmark?.trim() || null;
    if (input.status !== undefined) patch.status = input.status;

    const updated = this.db.updateSchool(input.schoolId, input.tenantId, patch);
    if (!updated) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found in active tenant scope.');
    }

    const { logoUrl: _schoolLogoUrl, ...schoolAuditPatch } = patch;
    this.audit.record({
      tenantId: input.tenantId,
      schoolId: updated.id,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'school.updated',
      entityType: 'school',
      entityId: updated.id,
      metadata: {
        ...schoolAuditPatch,
        ...(patch.logoUrl !== undefined ? { hasLogo: Boolean(patch.logoUrl) } : {}),
      },
      correlationId: input.correlationId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return updated;
  }

  public createCampus(input: {
    tenantId: string;
    schoolId: string;
    name: string;
    code: string;
    logoUrl?: string | null;
    county?: string | null;
    subCounty?: string | null;
    location?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    nearestLandmark?: string | null;
    email?: string | null;
    phoneNumber?: string | null;
    emailVerifiedAt?: string | null;
    phoneVerifiedAt?: string | null;
    poAddress?: string | null;
    actorUserId: string;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): CampusRecord {
    const school = this.getSchoolScoped(input.tenantId, input.schoolId);
    if (!school) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found in active tenant scope.');
    }
    if (school.operatingModel !== 'MULTI_CAMPUS') {
      throw new ApiError(
        400,
        'STANDALONE_SCHOOL',
        'Additional campuses can only be created for MULTI_CAMPUS schools.'
      );
    }

    const code = input.code.trim().toUpperCase();
    const duplicate = this.db.tables.campuses.some(
      (c) => c.schoolId === school.id && c.code === code && c.deletedAt === null
    );
    if (duplicate) {
      throw new ApiError(409, 'CAMPUS_CODE_EXISTS', `Campus code "${code}" already exists in this school.`);
    }

    const hasCoords =
      typeof input.latitude === 'number' && typeof input.longitude === 'number';
    const latitude = hasCoords ? Number(input.latitude!.toFixed(6)) : null;
    const longitude = hasCoords ? Number(input.longitude!.toFixed(6)) : null;
    const formattedCoords = hasCoords ? `${latitude!.toFixed(6)}, ${longitude!.toFixed(6)}` : null;

    const email = input.email?.trim().toLowerCase() || null;
    const phoneNumber = input.phoneNumber?.trim()
      ? assertValidMpesaPhone(input.phoneNumber, 'Branch phone number').display
      : null;

    const now = new Date().toISOString();
    const campus = this.db.insertCampus({
      id: generateUuid(),
      tenantId: school.tenantId,
      schoolId: school.id,
      name: input.name.trim(),
      code,
      logoUrl: input.logoUrl?.trim() || null,
      county: input.county?.trim() || null,
      subCounty: input.subCounty?.trim() || null,
      location: input.location?.trim() || formattedCoords,
      latitude,
      longitude,
      nearestLandmark: input.nearestLandmark?.trim() || null,
      email,
      phoneNumber,
      emailVerifiedAt: email ? (input.emailVerifiedAt ?? null) : null,
      phoneVerifiedAt: phoneNumber ? (input.phoneVerifiedAt ?? null) : null,
      poAddress: input.poAddress?.trim() || null,
      isDefault: false,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    this.audit.record({
      tenantId: school.tenantId,
      schoolId: school.id,
      campusId: campus.id,
      actorUserId: input.actorUserId,
      action: 'campus.created',
      entityType: 'campus',
      entityId: campus.id,
      metadata: {
        name: campus.name,
        code: campus.code,
        county: campus.county,
        subCounty: campus.subCounty,
        location: campus.location,
        latitude: campus.latitude,
        longitude: campus.longitude,
        nearestLandmark: campus.nearestLandmark,
        email: campus.email,
        phoneNumber: campus.phoneNumber,
        poAddress: campus.poAddress,
      },
      correlationId: input.correlationId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    this.events.emit({
      name: 'CampusCreated',
      occurredAt: now,
      correlationId: input.correlationId,
      actorUserId: input.actorUserId,
      tenantId: school.tenantId,
      schoolId: school.id,
      campusId: campus.id,
      payload: { name: campus.name, code: campus.code },
    });

    return campus;
  }

  public listCampusesBySchool(
    tenantId: string,
    schoolId: string,
    allowedCampusIds?: string[] | null
  ): CampusRecord[] {
    return this.db.withRls({ currentTenantId: tenantId, currentUserId: null }, () =>
      this.db
        .selectCampuses()
        .filter((c) => {
          if (c.schoolId !== schoolId) return false;
          if (allowedCampusIds && !allowedCampusIds.includes(c.id)) return false;
          return true;
        })
    );
  }

  public getCampusById(campusId: string): CampusRecord | null {
    return (
      this.db.tables.campuses.find((c) => c.id === campusId && c.deletedAt === null) ?? null
    );
  }

  public getDefaultCampus(tenantId: string, schoolId: string): CampusRecord | null {
    return (
      this.listCampusesBySchool(tenantId, schoolId).find((c) => c.isDefault) ?? null
    );
  }

  public updateCampus(input: {
    tenantId: string;
    schoolId: string;
    campusId: string;
    name?: string;
    logoUrl?: string | null;
    county?: string | null;
    subCounty?: string | null;
    location?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    nearestLandmark?: string | null;
    email?: string | null;
    phoneNumber?: string | null;
    emailVerifiedAt?: string | null;
    phoneVerifiedAt?: string | null;
    poAddress?: string | null;
    status?: RecordStatus;
    actorUserId: string;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): CampusRecord {
    const existing = this.getCampusById(input.campusId);
    if (!existing || existing.tenantId !== input.tenantId || existing.schoolId !== input.schoolId) {
      throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Campus not found in authorized scope.');
    }

    if (input.status === 'INACTIVE' || input.status === 'SUSPENDED') {
      if (existing.isDefault) {
        throw new ApiError(
          409,
          'CANNOT_DEACTIVATE_DEFAULT_CAMPUS',
          'A school must retain its active default operational campus.'
        );
      }
      if (input.status === 'INACTIVE') {
        const activeAssignments = this.db.tables.campusMemberships.filter(
          (cm) => cm.campusId === existing.id && cm.deletedAt === null
        );
        if (activeAssignments.length > 0) {
          throw new ApiError(
            409,
            'CAMPUS_HAS_DEPENDENTS',
            `Cannot deactivate campus while ${activeAssignments.length} active membership assignment(s) depend on it.`
          );
        }
      }
    }

    const patch: Partial<CampusRecord> = {};
    if (input.name !== undefined) patch.name = input.name.trim();
    if (input.logoUrl !== undefined) patch.logoUrl = input.logoUrl?.trim() || null;
    if (input.county !== undefined) patch.county = input.county?.trim() || null;
    if (input.subCounty !== undefined) patch.subCounty = input.subCounty?.trim() || null;
    if (input.location !== undefined) patch.location = input.location?.trim() || null;
    if (input.latitude !== undefined) {
      patch.latitude = typeof input.latitude === 'number' ? Number(input.latitude.toFixed(6)) : null;
    }
    if (input.longitude !== undefined) {
      patch.longitude = typeof input.longitude === 'number' ? Number(input.longitude.toFixed(6)) : null;
    }
    if (
      input.location === undefined &&
      typeof patch.latitude === 'number' &&
      typeof patch.longitude === 'number'
    ) {
      patch.location = `${patch.latitude.toFixed(6)}, ${patch.longitude.toFixed(6)}`;
    }
    if (input.nearestLandmark !== undefined) patch.nearestLandmark = input.nearestLandmark?.trim() || null;
    if (input.email !== undefined) {
      const nextEmail = input.email?.trim().toLowerCase() || null;
      const emailChanged =
        normalizeEmailKey(existing.email) !== normalizeEmailKey(nextEmail);
      patch.email = nextEmail;
      if (!nextEmail) {
        patch.emailVerifiedAt = null;
      } else if (emailChanged) {
        patch.emailVerifiedAt = input.emailVerifiedAt ?? null;
      } else if (input.emailVerifiedAt !== undefined) {
        patch.emailVerifiedAt = input.emailVerifiedAt;
      }
    } else if (input.emailVerifiedAt !== undefined && existing.email) {
      patch.emailVerifiedAt = input.emailVerifiedAt;
    }
    if (input.phoneNumber !== undefined) {
      const rawPhone = input.phoneNumber?.trim() || null;
      const nextPhone = rawPhone
        ? assertValidMpesaPhone(rawPhone, 'Branch phone number').display
        : null;
      const phoneChanged =
        normalizePhoneCanonical(existing.phoneNumber) !== normalizePhoneCanonical(nextPhone);
      patch.phoneNumber = nextPhone;
      if (!nextPhone) {
        patch.phoneVerifiedAt = null;
      } else if (phoneChanged) {
        patch.phoneVerifiedAt = input.phoneVerifiedAt ?? null;
      } else if (input.phoneVerifiedAt !== undefined) {
        patch.phoneVerifiedAt = input.phoneVerifiedAt;
      }
    } else if (input.phoneVerifiedAt !== undefined && existing.phoneNumber) {
      patch.phoneVerifiedAt = input.phoneVerifiedAt;
    }
    if (input.poAddress !== undefined) patch.poAddress = input.poAddress?.trim() || null;
    if (input.status !== undefined) patch.status = input.status;

    const updated = this.db.updateCampus(input.campusId, input.schoolId, input.tenantId, patch);
    if (!updated) {
      throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Campus not found in authorized scope.');
    }

    const { logoUrl: _campusLogoUrl, ...campusAuditPatch } = patch;
    this.audit.record({
      tenantId: input.tenantId,
      schoolId: input.schoolId,
      campusId: updated.id,
      actorUserId: input.actorUserId,
      action:
        input.status && input.status !== existing.status
          ? input.status === 'ACTIVE'
            ? 'campus.activated'
            : input.status === 'SUSPENDED'
              ? 'campus.suspended'
              : 'campus.deactivated'
          : 'campus.updated',
      entityType: 'campus',
      entityId: updated.id,
      metadata: {
        ...campusAuditPatch,
        ...(patch.logoUrl !== undefined ? { hasLogo: Boolean(patch.logoUrl) } : {}),
        ...(input.status && input.status !== existing.status
          ? { previousStatus: existing.status }
          : {}),
      },
      correlationId: input.correlationId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return updated;
  }

  public deactivateCampus(input: {
    tenantId: string;
    schoolId: string;
    campusId: string;
    actorUserId: string;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): CampusRecord {
    const campus = this.getCampusById(input.campusId);
    if (!campus || campus.tenantId !== input.tenantId || campus.schoolId !== input.schoolId) {
      throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Campus not found in authorized scope.');
    }
    if (campus.isDefault) {
      throw new ApiError(
        409,
        'CANNOT_DEACTIVATE_DEFAULT_CAMPUS',
        'A school must retain its default operational campus.'
      );
    }

    const activeAssignments = this.db.tables.campusMemberships.filter(
      (cm) => cm.campusId === campus.id && cm.deletedAt === null
    );
    if (activeAssignments.length > 0) {
      throw new ApiError(
        409,
        'CAMPUS_HAS_DEPENDENTS',
        `Cannot deactivate campus while ${activeAssignments.length} active membership assignment(s) depend on it.`
      );
    }

    const updated = this.db.updateCampus(campus.id, campus.schoolId, campus.tenantId, {
      status: 'INACTIVE',
    });
    if (!updated) {
      throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Campus not found.');
    }

    this.audit.record({
      tenantId: updated.tenantId,
      schoolId: updated.schoolId,
      campusId: updated.id,
      actorUserId: input.actorUserId,
      action: 'campus.deactivated',
      entityType: 'campus',
      entityId: updated.id,
      metadata: { name: updated.name, code: updated.code },
      correlationId: input.correlationId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    this.events.emit({
      name: 'CampusDeactivated',
      occurredAt: new Date().toISOString(),
      correlationId: input.correlationId,
      actorUserId: input.actorUserId,
      tenantId: updated.tenantId,
      schoolId: updated.schoolId,
      campusId: updated.id,
      payload: { code: updated.code },
    });

    return updated;
  }
}
