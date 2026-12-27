import type {
  CampusRecord,
  OperatingModel,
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
    actorUserId: string;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): TenantRecord {
    const now = new Date().toISOString();
    const schoolStructure: OrganizationSchoolStructure = input.schoolStructure ?? 'MULTIPLE';
    let slug = input.slug ? input.slug.trim().toLowerCase() : slugify(input.name);
    if (this.db.tables.tenants.some((t) => t.slug === slug && t.deletedAt === null)) {
      slug = `${slug}-${generateUuid().slice(0, 4)}`;
    }

    const code = input.code?.trim().toUpperCase() || null;
    const logoUrl = input.logoUrl?.trim() || null;
    const motto = input.motto?.trim() || null;
    const vision = input.vision?.trim() || null;
    const mission = input.mission?.trim() || null;
    const county = input.county?.trim() || null;
    const subCounty = input.subCounty?.trim() || null;
    const poAddress = input.poAddress?.trim() || null;
    const phoneNumber = input.phoneNumber?.trim() || null;
    const email = input.email?.trim().toLowerCase() || null;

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
    if (input.name !== undefined) patch.name = input.name.trim();
    if (input.code !== undefined) patch.code = input.code?.trim().toUpperCase() || null;
    if (input.schoolStructure !== undefined) patch.schoolStructure = input.schoolStructure;
    if (input.logoUrl !== undefined) patch.logoUrl = input.logoUrl?.trim() || null;
    if (input.motto !== undefined) patch.motto = input.motto?.trim() || null;
    if (input.vision !== undefined) patch.vision = input.vision?.trim() || null;
    if (input.mission !== undefined) patch.mission = input.mission?.trim() || null;
    if (input.county !== undefined) patch.county = input.county?.trim() || null;
    if (input.subCounty !== undefined) patch.subCounty = input.subCounty?.trim() || null;
    if (input.poAddress !== undefined) patch.poAddress = input.poAddress?.trim() || null;
    if (input.phoneNumber !== undefined) patch.phoneNumber = input.phoneNumber?.trim() || null;
    if (input.email !== undefined) patch.email = input.email?.trim().toLowerCase() || null;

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
    defaultCampusName?: string;
    email?: string | null;
    phoneNumber?: string | null;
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

    const exists = this.db.tables.schools.some(
      (s) => s.tenantId === input.tenantId && s.code === code && s.deletedAt === null
    );
    if (exists) {
      throw new ApiError(409, 'SCHOOL_CODE_EXISTS', `School code "${code}" already exists in this tenant.`);
    }

    const hasCoords =
      typeof input.latitude === 'number' && typeof input.longitude === 'number';
    const latitude = hasCoords ? Number(input.latitude!.toFixed(6)) : null;
    const longitude = hasCoords ? Number(input.longitude!.toFixed(6)) : null;
    const formattedCoords = hasCoords ? `${latitude!.toFixed(6)}, ${longitude!.toFixed(6)}` : null;
    const location = input.location?.trim() || formattedCoords;
    const nearestLandmark = input.nearestLandmark?.trim() || null;
    const phoneNumber = input.phoneNumber?.trim() || null;
    const poAddress = input.poAddress?.trim() || null;
    const email = input.email?.trim().toLowerCase() || null;
    const website = input.website?.trim() || null;
    const registrationNumber = input.registrationNumber?.trim() || null;
    const nemisNumber = input.nemisNumber?.trim().toUpperCase() || null;
    const knecCentreNumber = input.knecCentreNumber?.trim().toUpperCase() || null;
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

    const school = this.db.insertSchool({
      id: generateUuid(),
      tenantId: input.tenantId,
      name: input.name.trim(),
      code,
      operatingModel: input.operatingModel,
      schoolType: input.schoolType ?? 'PRIVATE',
      email,
      phoneNumber,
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
      county,
      subCounty,
      location,
      latitude,
      longitude,
      nearestLandmark,
      email,
      phoneNumber,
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
    email?: string | null;
    phoneNumber?: string | null;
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
    if (input.name !== undefined) patch.name = input.name.trim();
    if (input.operatingModel !== undefined) patch.operatingModel = input.operatingModel;
    if (input.schoolType !== undefined) patch.schoolType = input.schoolType;
    if (input.email !== undefined) patch.email = input.email?.trim().toLowerCase() || null;
    if (input.phoneNumber !== undefined) patch.phoneNumber = input.phoneNumber?.trim() || null;
    if (input.poAddress !== undefined) patch.poAddress = input.poAddress?.trim() || null;
    if (input.website !== undefined) patch.website = input.website?.trim() || null;
    if (input.registrationNumber !== undefined) patch.registrationNumber = input.registrationNumber?.trim() || null;
    if (input.nemisNumber !== undefined) patch.nemisNumber = input.nemisNumber?.trim().toUpperCase() || null;
    if (input.knecCentreNumber !== undefined) patch.knecCentreNumber = input.knecCentreNumber?.trim().toUpperCase() || null;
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

    this.audit.record({
      tenantId: input.tenantId,
      schoolId: updated.id,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'school.updated',
      entityType: 'school',
      entityId: updated.id,
      metadata: patch,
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
    county?: string | null;
    subCounty?: string | null;
    location?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    nearestLandmark?: string | null;
    email?: string | null;
    phoneNumber?: string | null;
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

    const now = new Date().toISOString();
    const campus = this.db.insertCampus({
      id: generateUuid(),
      tenantId: school.tenantId,
      schoolId: school.id,
      name: input.name.trim(),
      code,
      county: input.county?.trim() || null,
      subCounty: input.subCounty?.trim() || null,
      location: input.location?.trim() || formattedCoords,
      latitude,
      longitude,
      nearestLandmark: input.nearestLandmark?.trim() || null,
      email,
      phoneNumber: input.phoneNumber?.trim() || null,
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
    county?: string | null;
    subCounty?: string | null;
    location?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    nearestLandmark?: string | null;
    email?: string | null;
    phoneNumber?: string | null;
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
    if (input.email !== undefined) patch.email = input.email?.trim().toLowerCase() || null;
    if (input.phoneNumber !== undefined) patch.phoneNumber = input.phoneNumber?.trim() || null;
    if (input.poAddress !== undefined) patch.poAddress = input.poAddress?.trim() || null;
    if (input.status !== undefined) patch.status = input.status;

    const updated = this.db.updateCampus(input.campusId, input.schoolId, input.tenantId, patch);
    if (!updated) {
      throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Campus not found in authorized scope.');
    }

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
        ...patch,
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
