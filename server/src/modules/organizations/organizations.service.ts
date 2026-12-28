import type {
  CampusDocumentRecord,
  CampusDocumentType,
  CampusRecord,
  OrganizationDocumentRecord,
  OrganizationDocumentType,
  OrganizationSchoolStructure,
  SchoolDocumentRecord,
  SchoolDocumentType,
  SchoolRecord,
  SchoolType,
  OrganizationRecord,
} from './organizations.types.ts';
import type { OperatingModel, RecordStatus } from '../../common/types/domain.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { generateUuid } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../core/eventBus.ts';
import type { AuditService } from '../audit/index.ts';
import type { AvailabilityCheckField } from './organizations.schema.ts';
import {
  normalizeCodeKey,
  normalizeEmailKey,
  normalizeNameKey,
  normalizePhoneCanonical,
  normalizeRegCodeKey,
  normalizeSlugKey,
} from '../../common/utils/uniqueness.ts';
import {
  MPESA_PHONE_ERROR_MESSAGE,
  assertValidMpesaPhone,
} from '../../common/utils/phone.ts';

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

export class OrganizationsService {
  constructor(
    private readonly db: DarasaDatabase,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus
  ) {}

  public getOrganizationById(organizationId: string): OrganizationRecord | null {
    return (
      this.db.tables.organizations.find((t) => t.id === organizationId && t.deletedAt === null) ?? null
    );
  }

  public listActiveOrganizations(): OrganizationRecord[] {
    return this.db.tables.organizations
      .filter((t) => t.deletedAt === null)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  public getInitialSchoolForOrganization(organizationId: string): SchoolRecord | null {
    const active = this.db.tables.schools.filter(
      (s) => s.organizationId === organizationId && s.deletedAt === null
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

  public canSchoolUseParentOrganizationContact(input: {
    organizationId: string;
    schoolId?: string;
  }): boolean {
    const initialSchool = this.getInitialSchoolForOrganization(input.organizationId);
    if (!initialSchool) return true;
    if (input.schoolId) return initialSchool.id === input.schoolId;
    return false;
  }

  public checkFieldAvailability(input: {
    field: AvailabilityCheckField;
    value: string;
    excludeOrganizationId?: string;
    excludeSchoolId?: string;
    parentOrganizationId?: string;
  }): FieldAvailabilityResult {
    const activeOrganizations = this.db.tables.organizations.filter((t) => t.deletedAt === null);
    const activeSchools = this.db.tables.schools.filter((s) => s.deletedAt === null);

    switch (input.field) {
      case 'orgName': {
        const key = normalizeNameKey(input.value);
        if (!key) return { available: true };
        const taken = activeOrganizations.some(
          (t) => t.id !== input.excludeOrganizationId && normalizeNameKey(t.name) === key
        );
        return taken
          ? {
              available: false,
              code: 'ORGANIZATION_NAME_EXISTS',
              message: 'This organization name is already registered. Choose a different name.',
            }
          : { available: true };
      }

      case 'orgCode': {
        const key = normalizeCodeKey(input.value);
        if (!key) return { available: true };
        const taken = activeOrganizations.some(
          (t) => t.id !== input.excludeOrganizationId && normalizeCodeKey(t.code) === key
        );
        return taken
          ? {
              available: false,
              code: 'ORGANIZATION_CODE_EXISTS',
              message: 'This organization code is already in use. Choose a different code.',
            }
          : { available: true };
      }

      case 'orgSlug': {
        const key = normalizeSlugKey(input.value);
        if (!key) return { available: true };
        const taken = activeOrganizations.some(
          (t) => t.id !== input.excludeOrganizationId && normalizeSlugKey(t.slug) === key
        );
        return taken
          ? {
              available: false,
              code: 'ORGANIZATION_SLUG_EXISTS',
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
        const sameOrg = Boolean(input.parentOrganizationId && match.organizationId === input.parentOrganizationId);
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
        const sameOrg = Boolean(input.parentOrganizationId && match.organizationId === input.parentOrganizationId);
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
        const sameOrg = Boolean(input.parentOrganizationId && match.organizationId === input.parentOrganizationId);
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
        const sameOrg = Boolean(input.parentOrganizationId && match.organizationId === input.parentOrganizationId);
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
        const sameOrg = Boolean(input.parentOrganizationId && match.organizationId === input.parentOrganizationId);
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
        const takenByOrganization = activeOrganizations.some(
          (t) => t.id !== input.excludeOrganizationId && normalizeEmailKey(t.email) === key
        );
        if (takenByOrganization) {
          return {
            available: false,
            code: 'EMAIL_ALREADY_REGISTERED',
            message: 'This email address is already registered. Use a different email.',
          };
        }
        const initialSchoolForOrg = input.excludeOrganizationId
          ? this.getInitialSchoolForOrganization(input.excludeOrganizationId)
          : null;
        const collidingSchool = activeSchools.find(
          (s) =>
            s.id !== input.excludeSchoolId &&
            s.id !== initialSchoolForOrg?.id &&
            normalizeEmailKey(s.email) === key
        );
        if (collidingSchool) {
          if (input.excludeOrganizationId && collidingSchool.organizationId === input.excludeOrganizationId) {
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
        const allowParentContact = input.parentOrganizationId
          ? this.canSchoolUseParentOrganizationContact({
              organizationId: input.parentOrganizationId,
              schoolId: input.excludeSchoolId,
            })
          : false;
        const collidingOrganization = activeOrganizations.find(
          (t) => t.id !== input.excludeOrganizationId && normalizeEmailKey(t.email) === key
        );
        if (collidingOrganization) {
          const isParentOrganization = Boolean(
            input.parentOrganizationId && collidingOrganization.id === input.parentOrganizationId
          );
          if (!isParentOrganization) {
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
          input.parentOrganizationId && collidingSchool.organizationId === input.parentOrganizationId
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
        const takenByOrganization = activeOrganizations.some(
          (t) => t.id !== input.excludeOrganizationId && normalizeEmailKey(t.email) === key
        );
        const takenBySchool = activeSchools.some(
          (s) => s.id !== input.excludeSchoolId && normalizeEmailKey(s.email) === key
        );
        return takenByOrganization || takenBySchool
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
        const takenByOrganization = activeOrganizations.some(
          (t) => t.id !== input.excludeOrganizationId && normalizePhoneCanonical(t.phoneNumber) === key
        );
        if (takenByOrganization) {
          return {
            available: false,
            code: 'PHONE_ALREADY_REGISTERED',
            message: 'This phone number is already registered. Use a different phone number.',
          };
        }
        const initialSchoolForOrg = input.excludeOrganizationId
          ? this.getInitialSchoolForOrganization(input.excludeOrganizationId)
          : null;
        const collidingSchool = activeSchools.find(
          (s) =>
            s.id !== input.excludeSchoolId &&
            s.id !== initialSchoolForOrg?.id &&
            normalizePhoneCanonical(s.phoneNumber) === key
        );
        if (collidingSchool) {
          if (input.excludeOrganizationId && collidingSchool.organizationId === input.excludeOrganizationId) {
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
        const allowParentContact = input.parentOrganizationId
          ? this.canSchoolUseParentOrganizationContact({
              organizationId: input.parentOrganizationId,
              schoolId: input.excludeSchoolId,
            })
          : false;
        const collidingOrganization = activeOrganizations.find(
          (t) => t.id !== input.excludeOrganizationId && normalizePhoneCanonical(t.phoneNumber) === key
        );
        if (collidingOrganization) {
          const isParentOrganization = Boolean(
            input.parentOrganizationId && collidingOrganization.id === input.parentOrganizationId
          );
          if (!isParentOrganization) {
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
          input.parentOrganizationId && collidingSchool.organizationId === input.parentOrganizationId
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
        const takenByOrganization = activeOrganizations.some(
          (t) => t.id !== input.excludeOrganizationId && normalizePhoneCanonical(t.phoneNumber) === key
        );
        const takenBySchool = activeSchools.some(
          (s) => s.id !== input.excludeSchoolId && normalizePhoneCanonical(s.phoneNumber) === key
        );
        return takenByOrganization || takenBySchool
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
    excludeOrganizationId?: string;
    excludeSchoolId?: string;
    parentOrganizationId?: string;
  }): void {
    if (!input.value || !input.value.trim()) return;
    const result = this.checkFieldAvailability({
      field: input.field,
      value: input.value,
      excludeOrganizationId: input.excludeOrganizationId,
      excludeSchoolId: input.excludeSchoolId,
      parentOrganizationId: input.parentOrganizationId,
    });
    if (!result.available) {
      throw new ApiError(
        409,
        result.code ?? 'FIELD_ALREADY_EXISTS',
        result.message ?? 'This value is already registered.'
      );
    }
  }

  public createOrganization(input: {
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
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): OrganizationRecord {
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
      if (this.db.tables.organizations.some((t) => t.slug === slug && t.deletedAt === null)) {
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

    const organization = this.db.insertOrganization({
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
      organizationId: organization.id,
      schoolId: null,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'organization.created',
      entityType: 'organization',
      entityId: organization.id,
      metadata: {
        name: organization.name,
        ...(code ? { code } : {}),
        slug: organization.slug,
        schoolStructure: organization.schoolStructure,
        hasLogo: Boolean(logoUrl),
        motto: organization.motto,
        ...(county ? { county } : {}),
        ...(subCounty ? { subCounty } : {}),
        ...(documents.length > 0
          ? {
              documentCount: documents.length,
              documentTypes: documents.map((d) => d.type),
            }
          : {}),
      },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    this.events.emit({
      name: 'OrganizationCreated',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: organization.id,
      schoolId: null,
      campusId: null,
      payload: {
        name: organization.name,
        ...(code ? { code } : {}),
        slug: organization.slug,
        schoolStructure: organization.schoolStructure,
      },
    });

    return organization;
  }

  public updateOrganization(input: {
    organizationId: string;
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
    reason?: string;
    actorUserId: string;
    actorIsPlatformAdmin?: boolean;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): OrganizationRecord {
    const organization = this.getOrganizationById(input.organizationId);
    if (!organization) {
      throw new ApiError(404, 'ORGANIZATION_NOT_FOUND', 'Organization not found.');
    }

    const currentStructure: OrganizationSchoolStructure = organization.schoolStructure ?? 'MULTIPLE';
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
      input.status !== organization.status &&
      input.actorIsPlatformAdmin === false
    ) {
      throw new ApiError(
        403,
        'PLATFORM_ADMIN_REQUIRED',
        'Only a platform administrator can change an organization status.'
      );
    }

    if (input.schoolStructure === 'SINGLE') {
      const activeSchools = this.listSchoolsByOrganization(organization.id);
      if (activeSchools.length > 1) {
        throw new ApiError(
          409,
          'TOO_MANY_SCHOOLS',
          `Cannot switch to a single-school organization while ${activeSchools.length} schools are active.`
        );
      }
    }

    const patch: Partial<OrganizationRecord> = {};
    if (input.name !== undefined) {
      const nextName = input.name.trim();
      this.assertFieldAvailable({ field: 'orgName', value: nextName, excludeOrganizationId: organization.id });
      patch.name = nextName;
    }
    if (input.code !== undefined) {
      const nextCode = input.code?.trim().toUpperCase() || null;
      if (nextCode) {
        this.assertFieldAvailable({ field: 'orgCode', value: nextCode, excludeOrganizationId: organization.id });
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
        this.assertFieldAvailable({ field: 'orgPhone', value: nextPhone, excludeOrganizationId: organization.id });
      }
      const phoneChanged =
        normalizePhoneCanonical(organization.phoneNumber) !== normalizePhoneCanonical(nextPhone);
      patch.phoneNumber = nextPhone;
      if (!nextPhone) {
        patch.phoneVerifiedAt = null;
      } else if (phoneChanged) {
        patch.phoneVerifiedAt = input.phoneVerifiedAt ?? null;
      } else if (input.phoneVerifiedAt !== undefined) {
        patch.phoneVerifiedAt = input.phoneVerifiedAt;
      }
    } else if (input.phoneVerifiedAt !== undefined && organization.phoneNumber) {
      patch.phoneVerifiedAt = input.phoneVerifiedAt;
    }
    if (input.email !== undefined) {
      const nextEmail = input.email?.trim().toLowerCase() || null;
      if (nextEmail) {
        this.assertFieldAvailable({ field: 'orgEmail', value: nextEmail, excludeOrganizationId: organization.id });
      }
      const emailChanged =
        normalizeEmailKey(organization.email) !== normalizeEmailKey(nextEmail);
      patch.email = nextEmail;
      if (!nextEmail) {
        patch.emailVerifiedAt = null;
      } else if (emailChanged) {
        patch.emailVerifiedAt = input.emailVerifiedAt ?? null;
      } else if (input.emailVerifiedAt !== undefined) {
        patch.emailVerifiedAt = input.emailVerifiedAt;
      }
    } else if (input.emailVerifiedAt !== undefined && organization.email) {
      patch.emailVerifiedAt = input.emailVerifiedAt;
    }
    if (input.status !== undefined) {
      patch.status = input.status;
    }

    const updated = this.db.updateOrganization(organization.id, patch);
    if (!updated) {
      throw new ApiError(404, 'ORGANIZATION_NOT_FOUND', 'Organization not found.');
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
      ...(patch.status !== undefined ? { previousStatus: organization.status, status: patch.status } : {}),
      ...(input.reason ? { reason: input.reason } : {}),
      ...(input.actorIsPlatformAdmin ? { updatedByPlatformAdmin: true } : {}),
    };

    this.audit.record({
      organizationId: updated.id,
      schoolId: null,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'organization.updated',
      entityType: 'organization',
      entityId: updated.id,
      metadata: auditMeta,
      requestId: input.requestId,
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
    organizationId: string;
    name: string;
    code: string;
    operatingModel: OperatingModel;
    schoolType?: SchoolType;
    logoUrl?: string | null;
    motto?: string | null;
    vision?: string | null;
    mission?: string | null;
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
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): { school: SchoolRecord; defaultCampus: CampusRecord } {
    const now = new Date().toISOString();
    const code = input.code.trim().toUpperCase();

    const organization = this.getOrganizationById(input.organizationId);
    if (!organization) {
      throw new ApiError(404, 'ORGANIZATION_NOT_FOUND', 'Organization not found.');
    }
    if ((organization.schoolStructure ?? 'MULTIPLE') === 'SINGLE') {
      const existingCount = this.db.tables.schools.filter(
        (s) => s.organizationId === input.organizationId && s.deletedAt === null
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
      parentOrganizationId: input.organizationId,
    });
    this.assertFieldAvailable({
      field: 'schoolCode',
      value: code,
      parentOrganizationId: input.organizationId,
    });
    if (email) {
      this.assertFieldAvailable({
        field: 'schoolEmail',
        value: email,
        parentOrganizationId: input.organizationId,
      });
    }
    if (phoneNumber) {
      this.assertFieldAvailable({
        field: 'schoolPhone',
        value: phoneNumber,
        parentOrganizationId: input.organizationId,
      });
    }
    if (registrationNumber) {
      this.assertFieldAvailable({
        field: 'registrationNumber',
        value: registrationNumber,
        parentOrganizationId: input.organizationId,
      });
    }
    if (nemisNumber) {
      this.assertFieldAvailable({
        field: 'nemisNumber',
        value: nemisNumber,
        parentOrganizationId: input.organizationId,
      });
    }
    if (knecCentreNumber) {
      this.assertFieldAvailable({
        field: 'knecCentreNumber',
        value: knecCentreNumber,
        parentOrganizationId: input.organizationId,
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

    const isInitial = this.getInitialSchoolForOrganization(input.organizationId) === null;

    const school = this.db.insertSchool({
      id: generateUuid(),
      organizationId: input.organizationId,
      name: input.name.trim(),
      code,
      operatingModel: input.operatingModel,
      schoolType: input.schoolType ?? 'PRIVATE',
      logoUrl: input.logoUrl?.trim() || null,
      motto: input.motto?.trim() || null,
      vision: input.vision?.trim() || null,
      mission: input.mission?.trim() || null,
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
      organizationId: school.organizationId,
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
      organizationId: school.organizationId,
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
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    this.events.emit({
      name: 'SchoolCreated',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: school.organizationId,
      schoolId: school.id,
      campusId: defaultCampus.id,
      payload: {
        operatingModel: school.operatingModel,
        defaultCampusId: defaultCampus.id,
      },
    });

    return { school, defaultCampus };
  }

  public listSchoolsByOrganization(organizationId: string): SchoolRecord[] {
    return this.db.withRls({ currentOrganizationId: organizationId, currentUserId: null }, () =>
      this.db.selectSchools()
    );
  }

  public getSchoolById(schoolId: string): SchoolRecord | null {
    return (
      this.db.tables.schools.find((s) => s.id === schoolId && s.deletedAt === null) ?? null
    );
  }

  public getSchoolScoped(organizationId: string, schoolId: string): SchoolRecord | null {
    return this.db.withRls({ currentOrganizationId: organizationId, currentUserId: null }, () =>
      this.db.selectSchools().find((s) => s.id === schoolId) ?? null
    );
  }

  public updateSchool(input: {
    organizationId: string;
    schoolId: string;
    name?: string;
    operatingModel?: OperatingModel;
    schoolType?: SchoolType;
    logoUrl?: string | null;
    motto?: string | null;
    vision?: string | null;
    mission?: string | null;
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
    reason?: string;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): SchoolRecord {
    const existing = this.getSchoolScoped(input.organizationId, input.schoolId);
    if (!existing) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found in active organization scope.');
    }

    if (input.operatingModel === 'STANDALONE' && existing.operatingModel === 'MULTI_CAMPUS') {
      const activeCampusCount = this.db.tables.campuses.filter(
        (c) =>
          c.organizationId === input.organizationId &&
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
        parentOrganizationId: input.organizationId,
      });
      patch.name = nextName;
    }
    if (input.operatingModel !== undefined) patch.operatingModel = input.operatingModel;
    if (input.schoolType !== undefined) patch.schoolType = input.schoolType;
    if (input.logoUrl !== undefined) patch.logoUrl = input.logoUrl?.trim() || null;
    if (input.motto !== undefined) patch.motto = input.motto?.trim() || null;
    if (input.vision !== undefined) patch.vision = input.vision?.trim() || null;
    if (input.mission !== undefined) patch.mission = input.mission?.trim() || null;
    if (input.email !== undefined) {
      const nextEmail = input.email?.trim().toLowerCase() || null;
      if (nextEmail) {
        this.assertFieldAvailable({
          field: 'schoolEmail',
          value: nextEmail,
          excludeSchoolId: existing.id,
          parentOrganizationId: input.organizationId,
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
          parentOrganizationId: input.organizationId,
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
          parentOrganizationId: input.organizationId,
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
          parentOrganizationId: input.organizationId,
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
          parentOrganizationId: input.organizationId,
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

    const updated = this.db.updateSchool(input.schoolId, input.organizationId, patch);
    if (!updated) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found in active organization scope.');
    }

    const { logoUrl: _schoolLogoUrl, ...schoolAuditPatch } = patch;
    this.audit.record({
      organizationId: input.organizationId,
      schoolId: updated.id,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'school.updated',
      entityType: 'school',
      entityId: updated.id,
      metadata: {
        ...schoolAuditPatch,
        ...(patch.logoUrl !== undefined ? { hasLogo: Boolean(patch.logoUrl) } : {}),
        ...(input.reason ? { reason: input.reason } : {}),
      },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return updated;
  }

  public createCampus(input: {
    organizationId: string;
    schoolId: string;
    name: string;
    code: string;
    logoUrl?: string | null;
    motto?: string | null;
    vision?: string | null;
    mission?: string | null;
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
    documents?: Array<{
      type: CampusDocumentType;
      name: string;
      mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
      sizeBytes: number;
      dataUrl: string;
    }>;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): CampusRecord {
    const school = this.getSchoolScoped(input.organizationId, input.schoolId);
    if (!school) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found in active organization scope.');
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
    const documents: CampusDocumentRecord[] = (input.documents ?? []).map((doc) => ({
      id: generateUuid(),
      type: doc.type,
      name: doc.name.trim(),
      mimeType: doc.mimeType,
      sizeBytes: doc.sizeBytes,
      dataUrl: doc.dataUrl,
      uploadedAt: now,
    }));

    const campus = this.db.insertCampus({
      id: generateUuid(),
      organizationId: school.organizationId,
      schoolId: school.id,
      name: input.name.trim(),
      code,
      logoUrl: input.logoUrl?.trim() || null,
      motto: input.motto?.trim() || null,
      vision: input.vision?.trim() || null,
      mission: input.mission?.trim() || null,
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
      ...(documents.length > 0 ? { documents } : {}),
      isDefault: false,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    this.audit.record({
      organizationId: school.organizationId,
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
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    this.events.emit({
      name: 'CampusCreated',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: school.organizationId,
      schoolId: school.id,
      campusId: campus.id,
      payload: { name: campus.name, code: campus.code },
    });

    return campus;
  }

  public listCampusesBySchool(
    organizationId: string,
    schoolId: string,
    allowedCampusIds?: string[] | null
  ): CampusRecord[] {
    return this.db.withRls({ currentOrganizationId: organizationId, currentUserId: null }, () =>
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

  public getDefaultCampus(organizationId: string, schoolId: string): CampusRecord | null {
    return (
      this.listCampusesBySchool(organizationId, schoolId).find((c) => c.isDefault) ?? null
    );
  }

  public updateCampus(input: {
    organizationId: string;
    schoolId: string;
    campusId: string;
    name?: string;
    logoUrl?: string | null;
    motto?: string | null;
    vision?: string | null;
    mission?: string | null;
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
    reason?: string;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): CampusRecord {
    const existing = this.getCampusById(input.campusId);
    if (!existing || existing.organizationId !== input.organizationId || existing.schoolId !== input.schoolId) {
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
    if (input.motto !== undefined) patch.motto = input.motto?.trim() || null;
    if (input.vision !== undefined) patch.vision = input.vision?.trim() || null;
    if (input.mission !== undefined) patch.mission = input.mission?.trim() || null;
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

    const updated = this.db.updateCampus(input.campusId, input.schoolId, input.organizationId, patch);
    if (!updated) {
      throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Campus not found in authorized scope.');
    }

    const { logoUrl: _campusLogoUrl, ...campusAuditPatch } = patch;
    this.audit.record({
      organizationId: input.organizationId,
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
        ...(input.reason ? { reason: input.reason } : {}),
      },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return updated;
  }

  public deactivateCampus(input: {
    organizationId: string;
    schoolId: string;
    campusId: string;
    reason?: string;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): CampusRecord {
    const campus = this.getCampusById(input.campusId);
    if (!campus || campus.organizationId !== input.organizationId || campus.schoolId !== input.schoolId) {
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

    const updated = this.db.updateCampus(campus.id, campus.schoolId, campus.organizationId, {
      status: 'INACTIVE',
    });
    if (!updated) {
      throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Campus not found.');
    }

    this.audit.record({
      organizationId: updated.organizationId,
      schoolId: updated.schoolId,
      campusId: updated.id,
      actorUserId: input.actorUserId,
      action: 'campus.deactivated',
      entityType: 'campus',
      entityId: updated.id,
      metadata: {
        name: updated.name,
        code: updated.code,
        ...(input.reason ? { reason: input.reason } : {}),
      },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    this.events.emit({
      name: 'CampusDeactivated',
      occurredAt: new Date().toISOString(),
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: updated.organizationId,
      schoolId: updated.schoolId,
      campusId: updated.id,
      payload: { code: updated.code },
    });

    return updated;
  }

  public addOrganizationDocument(input: {
    organizationId: string;
    document: {
      type: OrganizationDocumentType;
      name: string;
      mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
      sizeBytes: number;
      dataUrl: string;
    };
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): OrganizationRecord {
    const existing = this.getOrganizationById(input.organizationId);
    if (!existing) {
      throw new ApiError(404, 'ORGANIZATION_NOT_FOUND', 'Organization not found.');
    }
    const current = existing.documents ?? [];
    if (current.length >= 12) {
      throw new ApiError(400, 'DOCUMENT_LIMIT_REACHED', 'Maximum of 12 documents allowed per organization.');
    }
    const newDoc: OrganizationDocumentRecord = {
      id: generateUuid(),
      type: input.document.type,
      name: input.document.name.trim(),
      mimeType: input.document.mimeType,
      sizeBytes: input.document.sizeBytes,
      dataUrl: input.document.dataUrl,
      uploadedAt: new Date().toISOString(),
    };
    const updated = this.db.updateOrganization(existing.id, {
      documents: [...current, newDoc],
    });
    if (!updated) {
      throw new ApiError(404, 'ORGANIZATION_NOT_FOUND', 'Organization not found.');
    }
    this.audit.record({
      organizationId: updated.id,
      schoolId: null,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'organization.document_added',
      entityType: 'organization',
      entityId: updated.id,
      metadata: { documentId: newDoc.id, documentType: newDoc.type, name: newDoc.name },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });
    return updated;
  }

  public removeOrganizationDocument(input: {
    organizationId: string;
    documentId: string;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): OrganizationRecord {
    const existing = this.getOrganizationById(input.organizationId);
    if (!existing) {
      throw new ApiError(404, 'ORGANIZATION_NOT_FOUND', 'Organization not found.');
    }
    const current = existing.documents ?? [];
    const target = current.find((d) => d.id === input.documentId);
    if (!target) {
      throw new ApiError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
    }
    const updated = this.db.updateOrganization(existing.id, {
      documents: current.filter((d) => d.id !== input.documentId),
    });
    if (!updated) {
      throw new ApiError(404, 'ORGANIZATION_NOT_FOUND', 'Organization not found.');
    }
    this.audit.record({
      organizationId: updated.id,
      schoolId: null,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'organization.document_removed',
      entityType: 'organization',
      entityId: updated.id,
      metadata: { documentId: target.id, documentType: target.type, name: target.name },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });
    return updated;
  }

  public addSchoolDocument(input: {
    organizationId: string;
    schoolId: string;
    document: {
      type: SchoolDocumentType;
      name: string;
      mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
      sizeBytes: number;
      dataUrl: string;
    };
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): SchoolRecord {
    const existing = this.getSchoolScoped(input.organizationId, input.schoolId);
    if (!existing) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found in active organization scope.');
    }
    const current = existing.documents ?? [];
    if (current.length >= 12) {
      throw new ApiError(400, 'DOCUMENT_LIMIT_REACHED', 'Maximum of 12 documents allowed per school.');
    }
    const newDoc: SchoolDocumentRecord = {
      id: generateUuid(),
      type: input.document.type,
      name: input.document.name.trim(),
      mimeType: input.document.mimeType,
      sizeBytes: input.document.sizeBytes,
      dataUrl: input.document.dataUrl,
      uploadedAt: new Date().toISOString(),
    };
    const updated = this.db.updateSchool(existing.id, input.organizationId, {
      documents: [...current, newDoc],
    });
    if (!updated) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found.');
    }
    this.audit.record({
      organizationId: updated.organizationId,
      schoolId: updated.id,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'school.document_added',
      entityType: 'school',
      entityId: updated.id,
      metadata: { documentId: newDoc.id, documentType: newDoc.type, name: newDoc.name },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });
    return updated;
  }

  public removeSchoolDocument(input: {
    organizationId: string;
    schoolId: string;
    documentId: string;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): SchoolRecord {
    const existing = this.getSchoolScoped(input.organizationId, input.schoolId);
    if (!existing) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found in active organization scope.');
    }
    const current = existing.documents ?? [];
    const target = current.find((d) => d.id === input.documentId);
    if (!target) {
      throw new ApiError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
    }
    const updated = this.db.updateSchool(existing.id, input.organizationId, {
      documents: current.filter((d) => d.id !== input.documentId),
    });
    if (!updated) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found.');
    }
    this.audit.record({
      organizationId: updated.organizationId,
      schoolId: updated.id,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'school.document_removed',
      entityType: 'school',
      entityId: updated.id,
      metadata: { documentId: target.id, documentType: target.type, name: target.name },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });
    return updated;
  }

  public addCampusDocument(input: {
    organizationId: string;
    schoolId: string;
    campusId: string;
    document: {
      type: CampusDocumentType;
      name: string;
      mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
      sizeBytes: number;
      dataUrl: string;
    };
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): CampusRecord {
    const existing = this.getCampusById(input.campusId);
    if (!existing || existing.organizationId !== input.organizationId || existing.schoolId !== input.schoolId) {
      throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Campus not found in authorized scope.');
    }
    const current = existing.documents ?? [];
    if (current.length >= 12) {
      throw new ApiError(400, 'DOCUMENT_LIMIT_REACHED', 'Maximum of 12 documents allowed per branch.');
    }
    const newDoc: CampusDocumentRecord = {
      id: generateUuid(),
      type: input.document.type,
      name: input.document.name.trim(),
      mimeType: input.document.mimeType,
      sizeBytes: input.document.sizeBytes,
      dataUrl: input.document.dataUrl,
      uploadedAt: new Date().toISOString(),
    };
    const updated = this.db.updateCampus(existing.id, existing.schoolId, existing.organizationId, {
      documents: [...current, newDoc],
    });
    if (!updated) {
      throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Campus not found.');
    }
    this.audit.record({
      organizationId: updated.organizationId,
      schoolId: updated.schoolId,
      campusId: updated.id,
      actorUserId: input.actorUserId,
      action: 'campus.document_added',
      entityType: 'campus',
      entityId: updated.id,
      metadata: { documentId: newDoc.id, documentType: newDoc.type, name: newDoc.name },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });
    return updated;
  }

  public removeCampusDocument(input: {
    organizationId: string;
    schoolId: string;
    campusId: string;
    documentId: string;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): CampusRecord {
    const existing = this.getCampusById(input.campusId);
    if (!existing || existing.organizationId !== input.organizationId || existing.schoolId !== input.schoolId) {
      throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Campus not found in authorized scope.');
    }
    const current = existing.documents ?? [];
    const target = current.find((d) => d.id === input.documentId);
    if (!target) {
      throw new ApiError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
    }
    const updated = this.db.updateCampus(existing.id, existing.schoolId, existing.organizationId, {
      documents: current.filter((d) => d.id !== input.documentId),
    });
    if (!updated) {
      throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Campus not found.');
    }
    this.audit.record({
      organizationId: updated.organizationId,
      schoolId: updated.schoolId,
      campusId: updated.id,
      actorUserId: input.actorUserId,
      action: 'campus.document_removed',
      entityType: 'campus',
      entityId: updated.id,
      metadata: { documentId: target.id, documentType: target.type, name: target.name },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });
    return updated;
  }
}
