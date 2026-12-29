import type {
  AcademicYearRecord,
  ClassRecord,
  GradeLevelRecord,
  SubjectCurriculumScope,
  SubjectRecord,
  TermRecord,
} from '../modules/academics/index.ts';
import type { AuditLogRecord } from '../modules/audit/index.ts';
import type { CampusRecord, SchoolRecord, OrganizationRecord } from '../modules/organizations/index.ts';
import type { GuardianRelationship, StudentRecord } from '../modules/students/index.ts';
import type { StaffProfileRecord } from '../modules/staff/index.ts';
import { buildDefaultFeeLineItems } from '../modules/billing/index.ts';
import { generateUuid, hashPassword } from './crypto.ts';
import type { DarasaDatabase } from './db.ts';

const DEMO_PASSWORD = 'Password123!';

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

export function seedDemoDataIfEmpty(db: DarasaDatabase): boolean {
  if (process.env.NODE_ENV === 'production') {
    return false;
  }
  // Idempotent: skip if demo organizations are already seeded, preserving any user-created data.
  const hasDemoOrganizations = db.tables.organizations.some(
    (t) =>
      (t.slug === 'savanna-scholars' || t.slug === 'rift-valley-trust') && t.deletedAt === null
  );
  if (hasDemoOrganizations) {
    return false;
  }

  const demoPasswordHash = hashPassword(DEMO_PASSWORD);
  const rolesByKey = new Map(db.tables.roles.map((r) => [r.key, r]));
  const platformAdmin = db.tables.users.find((u) => u.isPlatformAdmin && u.deletedAt === null) ?? null;

  const ensureUser = (input: {
    email: string;
    fullName: string;
    status?: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
    twoFactorEnabled?: boolean;
    daysAgo?: number;
  }) => {
    const existing = db.tables.users.find(
      (u) => u.email.toLowerCase() === input.email.toLowerCase() && u.deletedAt === null
    );
    if (existing) return existing;
    const ts = daysAgoIso(input.daysAgo ?? 90);
    return db.insertUser({
      id: generateUuid(),
      email: input.email,
      passwordHash: demoPasswordHash,
      fullName: input.fullName,
      status: input.status ?? 'ACTIVE',
      isPlatformAdmin: false,
      emailVerified: true,
      emailVerifiedAt: ts,
      emailVerificationTokenHash: null,
      emailVerificationExpiresAt: null,
      twoFactorEnabled: Boolean(input.twoFactorEnabled),
      twoFactorMethod: input.twoFactorEnabled ? 'EMAIL_OTP' : null,
      twoFactorSecretEncrypted: null,
      twoFactorEmailOtpHash: null,
      twoFactorEmailOtpExpiresAt: null,
      twoFactorRecoveryCodesHash: [],
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    });
  };

  const assignSchoolMembership = (input: {
    organizationId: string;
    schoolId: string;
    userId: string;
    scope: 'SCHOOL' | 'CAMPUS';
    campusIds?: string[];
    roleKeys: string[];
    daysAgo?: number;
  }) => {
    const ts = daysAgoIso(input.daysAgo ?? 60);
    const membership = db.insertSchoolMembership({
      id: generateUuid(),
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      userId: input.userId,
      scope: input.scope,
      status: 'ACTIVE',
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    });
    for (const campusId of input.campusIds ?? []) {
      db.insertCampusMembership({
        id: generateUuid(),
        schoolMembershipId: membership.id,
        campusId,
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        createdAt: ts,
        deletedAt: null,
      });
    }
    for (const rk of input.roleKeys) {
      const role = rolesByKey.get(rk);
      if (!role) continue;
      db.insertMembershipRole({
        id: generateUuid(),
        schoolMembershipId: membership.id,
        roleId: role.id,
        grantedBy: platformAdmin?.id ?? null,
        grantedAt: ts,
      });
    }
    return membership;
  };

  const logAudit = (input: {
    organizationId: string | null;
    schoolId?: string | null;
    campusId?: string | null;
    actorUserId?: string | null;
    actorEmail?: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    metadata?: Record<string, unknown>;
    daysAgo: number;
  }) => {
    const entry: AuditLogRecord = {
      id: generateUuid(),
      organizationId: input.organizationId,
      schoolId: input.schoolId ?? null,
      campusId: input.campusId ?? null,
      actorUserId: input.actorUserId ?? platformAdmin?.id ?? null,
      actorEmail: input.actorEmail ?? platformAdmin?.email ?? 'system@darasa360.local',
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      metadata: input.metadata ?? {},
      ip: '127.0.0.1',
      userAgent: 'Darasa360°-Seed/1.0',
      requestId: generateUuid(),
      createdAt: daysAgoIso(input.daysAgo),
    };
    db.insertAuditLog(entry);
  };

  db.transaction(() => {
    // 1. Demo Users
    const wanjiku = ensureUser({ email: 'orgadmin@savanna.ac.ke', fullName: 'Wanjiku Kamau', daysAgo: 120 });
    const david = ensureUser({ email: 'principal@acaciaridge.ac.ke', fullName: 'David Ochieng', daysAgo: 110 });
    const faith = ensureUser({ email: 'campus@acaciaridge.ac.ke', fullName: 'Faith Mwangi', daysAgo: 100 });
    const brian = ensureUser({ email: 'teacher@acaciaridge.ac.ke', fullName: 'Brian Kiprop', daysAgo: 95 });
    const grace = ensureUser({ email: 'bursar@acaciaridge.ac.ke', fullName: 'Grace Nyambura', daysAgo: 90 });
    const samuel = ensureUser({ email: 'auditor@savanna.ac.ke', fullName: 'Samuel Mutua', daysAgo: 85 });
    const peter = ensureUser({ email: 'orgadmin@riftvalley.ac.ke', fullName: 'Peter Njoroge', daysAgo: 105 });
    const amina = ensureUser({ email: 'principal@flamingopeak.ac.ke', fullName: 'Amina Hassan', daysAgo: 98 });

    // 2. Organizations (Organizations)
    const savanna: OrganizationRecord = db.insertOrganization({
      id: generateUuid(),
      name: 'Savanna Scholars Group',
      slug: 'savanna-scholars',
      schoolStructure: 'MULTIPLE',
      motto: 'Excellence Rooted in Character',
      vision: 'To nurture globally competitive, ethical African leaders.',
      mission: 'Delivering holistic CBE and IGCSE education across modern learning campuses.',
      county: 'Nairobi',
      subCounty: 'Westlands',
      poAddress: 'P.O. Box 48210-00100, Nairobi',
      phoneNumber: '+254 720 112 340',
      email: 'info@savanna.ac.ke',
      status: 'ACTIVE',
      createdAt: daysAgoIso(120),
      updatedAt: daysAgoIso(14),
      deletedAt: null,
    });

    const riftValley: OrganizationRecord = db.insertOrganization({
      id: generateUuid(),
      name: 'Rift Valley Learning Trust',
      slug: 'rift-valley-trust',
      schoolStructure: 'MULTIPLE',
      motto: 'Knowledge, Integrity, Service',
      vision: 'Empowering every learner in the Rift Valley region to thrive.',
      mission: 'Accessible, high-quality secondary education anchored in community values.',
      county: 'Nakuru',
      subCounty: 'Nakuru Town East',
      poAddress: 'P.O. Box 1194-20100, Nakuru',
      phoneNumber: '+254 722 448 910',
      email: 'office@riftvalley.ac.ke',
      status: 'ACTIVE',
      createdAt: daysAgoIso(105),
      updatedAt: daysAgoIso(20),
      deletedAt: null,
    });

    logAudit({
      organizationId: savanna.id,
      action: 'organization.created',
      entityType: 'organization',
      entityId: savanna.id,
      metadata: { name: savanna.name, slug: savanna.slug },
      daysAgo: 120,
    });
    logAudit({
      organizationId: riftValley.id,
      action: 'organization.created',
      entityType: 'organization',
      entityId: riftValley.id,
      metadata: { name: riftValley.name, slug: riftValley.slug },
      daysAgo: 105,
    });

    // Organization Memberships — strictly for Organization Admins only.
    // School/campus roles receive scoped schoolMemberships below so they never inherit organization_admin privileges.
    for (const [organizationId, userId, daysAgo] of [
      [savanna.id, wanjiku.id, 120],
      [riftValley.id, peter.id, 105],
    ] as const) {
      db.insertOrganizationMembership({
        id: generateUuid(),
        organizationId,
        userId,
        status: 'ACTIVE',
        createdAt: daysAgoIso(daysAgo),
        updatedAt: daysAgoIso(daysAgo),
        deletedAt: null,
      });
    }

    // 3. Schools
    const acacia: SchoolRecord = db.insertSchool({
      id: generateUuid(),
      organizationId: savanna.id,
      name: 'Acacia Ridge Academy',
      code: 'ARA',
      operatingModel: 'MULTI_CAMPUS',
      schoolType: 'PRIVATE',
      email: 'admissions@acaciaridge.ac.ke',
      phoneNumber: '+254 711 230 400',
      poAddress: 'P.O. Box 48215-00100, Nairobi',
      website: 'https://acaciaridge.ac.ke',
      registrationNumber: 'MOE/PRV/2018/4412',
      nemisNumber: '47019283',
      knecCentreNumber: '20401128',
      establishedYear: 2016,
      county: 'Nairobi',
      subCounty: 'Westlands',
      location: 'Waiyaki Way, Westlands',
      latitude: -1.2649,
      longitude: 36.8047,
      nearestLandmark: 'Sarit Centre',
      status: 'ACTIVE',
      createdAt: daysAgoIso(118),
      updatedAt: daysAgoIso(10),
      deletedAt: null,
    });

    const greenwood: SchoolRecord = db.insertSchool({
      id: generateUuid(),
      organizationId: savanna.id,
      name: 'Greenwood Preparatory',
      code: 'GWP',
      operatingModel: 'STANDALONE',
      schoolType: 'PRIVATE',
      email: 'hello@greenwoodprep.ac.ke',
      phoneNumber: '+254 713 554 210',
      poAddress: 'P.O. Box 712-00902, Kikuyu',
      website: 'https://greenwoodprep.ac.ke',
      registrationNumber: 'MOE/PRV/2020/6109',
      nemisNumber: '22048811',
      knecCentreNumber: '22103402',
      establishedYear: 2020,
      county: 'Kiambu',
      subCounty: 'Kikuyu',
      location: 'Kikuyu Town Road',
      latitude: -1.2462,
      longitude: 36.6629,
      nearestLandmark: 'Alliance Junction',
      status: 'ACTIVE',
      createdAt: daysAgoIso(100),
      updatedAt: daysAgoIso(12),
      deletedAt: null,
    });

    const flamingo: SchoolRecord = db.insertSchool({
      id: generateUuid(),
      organizationId: riftValley.id,
      name: 'Flamingo Peak High',
      code: 'FPH',
      operatingModel: 'MULTI_CAMPUS',
      schoolType: 'PUBLIC',
      email: 'registry@flamingopeak.ac.ke',
      phoneNumber: '+254 723 891 004',
      poAddress: 'P.O. Box 2045-20100, Nakuru',
      website: 'https://flamingopeak.ac.ke',
      registrationNumber: 'MOE/PUB/2014/1892',
      nemisNumber: '32071455',
      knecCentreNumber: '32402219',
      establishedYear: 2014,
      county: 'Nakuru',
      subCounty: 'Nakuru Town East',
      location: 'Milimani Estate, Nakuru',
      latitude: -0.2833,
      longitude: 36.0667,
      nearestLandmark: 'State House Nakuru Gate',
      status: 'ACTIVE',
      createdAt: daysAgoIso(102),
      updatedAt: daysAgoIso(8),
      deletedAt: null,
    });

    // 4. Campuses (Branches)
    const araMain: CampusRecord = db.insertCampus({
      id: generateUuid(),
      organizationId: savanna.id,
      schoolId: acacia.id,
      name: 'Westlands Main Campus',
      code: 'ARA-WST',
      county: 'Nairobi',
      subCounty: 'Westlands',
      location: 'Peponi Road, Westlands',
      latitude: -1.2649,
      longitude: 36.8047,
      nearestLandmark: 'Sarit Centre',
      email: 'westlands@acaciaridge.ac.ke',
      phoneNumber: '+254 711 230 401',
      poAddress: 'P.O. Box 48215-00100, Nairobi',
      isDefault: true,
      status: 'ACTIVE',
      createdAt: daysAgoIso(118),
      updatedAt: daysAgoIso(10),
      deletedAt: null,
    });

    const araKaren: CampusRecord = db.insertCampus({
      id: generateUuid(),
      organizationId: savanna.id,
      schoolId: acacia.id,
      name: 'Karen Annex',
      code: 'ARA-KRN',
      county: 'Nairobi',
      subCounty: "Lang'ata",
      location: 'Hardy Road, Karen',
      latitude: -1.3374,
      longitude: 36.7185,
      nearestLandmark: 'Karen Blixen Roundabout',
      email: 'karen@acaciaridge.ac.ke',
      phoneNumber: '+254 711 230 402',
      poAddress: 'P.O. Box 48215-00100, Nairobi',
      isDefault: false,
      status: 'ACTIVE',
      createdAt: daysAgoIso(112),
      updatedAt: daysAgoIso(15),
      deletedAt: null,
    });

    const araRuiru: CampusRecord = db.insertCampus({
      id: generateUuid(),
      organizationId: savanna.id,
      schoolId: acacia.id,
      name: 'Ruiru Learning Centre',
      code: 'ARA-RIR',
      county: 'Kiambu',
      subCounty: 'Ruiru',
      location: 'Eastern Bypass, Ruiru',
      latitude: -1.1483,
      longitude: 36.9606,
      nearestLandmark: 'Tatu City Turnoff',
      email: 'ruiru@acaciaridge.ac.ke',
      phoneNumber: '+254 711 230 403',
      poAddress: 'P.O. Box 48215-00100, Nairobi',
      isDefault: false,
      status: 'INACTIVE',
      createdAt: daysAgoIso(80),
      updatedAt: daysAgoIso(5),
      deletedAt: null,
    });

    const gwpMain: CampusRecord = db.insertCampus({
      id: generateUuid(),
      organizationId: savanna.id,
      schoolId: greenwood.id,
      name: 'Kikuyu Main Campus',
      code: 'GWP-KKY',
      county: 'Kiambu',
      subCounty: 'Kikuyu',
      location: 'Kikuyu Town Road',
      latitude: -1.2462,
      longitude: 36.6629,
      nearestLandmark: 'Alliance Junction',
      email: 'campus@greenwoodprep.ac.ke',
      phoneNumber: '+254 713 554 211',
      poAddress: 'P.O. Box 712-00902, Kikuyu',
      isDefault: true,
      status: 'ACTIVE',
      createdAt: daysAgoIso(100),
      updatedAt: daysAgoIso(12),
      deletedAt: null,
    });

    const fphMain: CampusRecord = db.insertCampus({
      id: generateUuid(),
      organizationId: riftValley.id,
      schoolId: flamingo.id,
      name: 'Milimani Main Campus',
      code: 'FPH-MLM',
      county: 'Nakuru',
      subCounty: 'Nakuru Town East',
      location: 'Milimani Road, Nakuru',
      latitude: -0.2833,
      longitude: 36.0667,
      nearestLandmark: 'State House Nakuru Gate',
      email: 'milimani@flamingopeak.ac.ke',
      phoneNumber: '+254 723 891 005',
      poAddress: 'P.O. Box 2045-20100, Nakuru',
      isDefault: true,
      status: 'ACTIVE',
      createdAt: daysAgoIso(102),
      updatedAt: daysAgoIso(8),
      deletedAt: null,
    });

    const fphNaivasha: CampusRecord = db.insertCampus({
      id: generateUuid(),
      organizationId: riftValley.id,
      schoolId: flamingo.id,
      name: 'Naivasha Annex',
      code: 'FPH-NVS',
      county: 'Nakuru',
      subCounty: 'Naivasha',
      location: 'Moi South Lake Road, Naivasha',
      latitude: -0.7172,
      longitude: 36.431,
      nearestLandmark: 'Buffalo Mall',
      email: 'naivasha@flamingopeak.ac.ke',
      phoneNumber: '+254 723 891 006',
      poAddress: 'P.O. Box 2045-20100, Nakuru',
      isDefault: false,
      status: 'ACTIVE',
      createdAt: daysAgoIso(92),
      updatedAt: daysAgoIso(11),
      deletedAt: null,
    });

    const fphGilgil: CampusRecord = db.insertCampus({
      id: generateUuid(),
      organizationId: riftValley.id,
      schoolId: flamingo.id,
      name: 'Gilgil Study Annex',
      code: 'FPH-GLG',
      county: 'Nakuru',
      subCounty: 'Gilgil',
      location: 'Kenyatta Avenue, Gilgil',
      latitude: -0.4945,
      longitude: 36.3189,
      nearestLandmark: 'Gilgil Stage',
      email: 'gilgil@flamingopeak.ac.ke',
      phoneNumber: '+254 723 891 007',
      poAddress: 'P.O. Box 2045-20100, Nakuru',
      isDefault: false,
      status: 'SUSPENDED',
      createdAt: daysAgoIso(75),
      updatedAt: daysAgoIso(4),
      deletedAt: null,
    });

    logAudit({
      organizationId: savanna.id,
      schoolId: acacia.id,
      action: 'school.created',
      entityType: 'school',
      entityId: acacia.id,
      metadata: { name: acacia.name, code: acacia.code, operatingModel: acacia.operatingModel },
      daysAgo: 118,
    });
    logAudit({
      organizationId: savanna.id,
      schoolId: greenwood.id,
      action: 'school.created',
      entityType: 'school',
      entityId: greenwood.id,
      metadata: { name: greenwood.name, code: greenwood.code, operatingModel: greenwood.operatingModel },
      daysAgo: 100,
    });
    logAudit({
      organizationId: riftValley.id,
      schoolId: flamingo.id,
      action: 'school.created',
      entityType: 'school',
      entityId: flamingo.id,
      metadata: { name: flamingo.name, code: flamingo.code, operatingModel: flamingo.operatingModel },
      daysAgo: 102,
    });
    logAudit({
      organizationId: riftValley.id,
      schoolId: flamingo.id,
      campusId: fphGilgil.id,
      action: 'campus.status_changed',
      entityType: 'campus',
      entityId: fphGilgil.id,
      metadata: { name: fphGilgil.name, status: 'SUSPENDED', reason: 'Renovation in progress' },
      daysAgo: 4,
    });

    // 5. School Memberships & Roles
    assignSchoolMembership({
      organizationId: savanna.id,
      schoolId: acacia.id,
      userId: wanjiku.id,
      scope: 'SCHOOL',
      roleKeys: ['organization_admin'],
      daysAgo: 118,
    });
    assignSchoolMembership({
      organizationId: savanna.id,
      schoolId: greenwood.id,
      userId: wanjiku.id,
      scope: 'SCHOOL',
      roleKeys: ['organization_admin'],
      daysAgo: 100,
    });
    assignSchoolMembership({
      organizationId: savanna.id,
      schoolId: acacia.id,
      userId: david.id,
      scope: 'SCHOOL',
      roleKeys: ['school_admin'],
      daysAgo: 110,
    });
    assignSchoolMembership({
      organizationId: savanna.id,
      schoolId: acacia.id,
      userId: faith.id,
      scope: 'CAMPUS',
      campusIds: [araMain.id],
      roleKeys: ['campus_admin'],
      daysAgo: 100,
    });
    assignSchoolMembership({
      organizationId: savanna.id,
      schoolId: acacia.id,
      userId: brian.id,
      scope: 'CAMPUS',
      campusIds: [araMain.id],
      roleKeys: ['teacher'],
      daysAgo: 95,
    });
    assignSchoolMembership({
      organizationId: savanna.id,
      schoolId: acacia.id,
      userId: grace.id,
      scope: 'SCHOOL',
      roleKeys: ['bursar'],
      daysAgo: 90,
    });
    assignSchoolMembership({
      organizationId: savanna.id,
      schoolId: acacia.id,
      userId: samuel.id,
      scope: 'SCHOOL',
      roleKeys: ['auditor'],
      daysAgo: 85,
    });
    assignSchoolMembership({
      organizationId: riftValley.id,
      schoolId: flamingo.id,
      userId: peter.id,
      scope: 'SCHOOL',
      roleKeys: ['organization_admin'],
      daysAgo: 102,
    });
    assignSchoolMembership({
      organizationId: riftValley.id,
      schoolId: flamingo.id,
      userId: amina.id,
      scope: 'SCHOOL',
      roleKeys: ['school_admin'],
      daysAgo: 98,
    });

    // Helper to seed academic foundation per school
    const seedSchoolAcademics = (opts: {
      organizationId: string;
      school: SchoolRecord;
      campuses: CampusRecord[];
      curricula: Array<'CBE' | 'IGCSE'>;
    }) => {
      const ts = daysAgoIso(90);
      for (const code of opts.curricula) {
        db.upsertSchoolCurriculum({
          id: generateUuid(),
          organizationId: opts.organizationId,
          schoolId: opts.school.id,
          curriculumCode: code,
          isEnabled: true,
          createdAt: ts,
          updatedAt: ts,
        });
        for (const campus of opts.campuses) {
          db.upsertCampusCurriculum({
            id: generateUuid(),
            organizationId: opts.organizationId,
            schoolId: opts.school.id,
            campusId: campus.id,
            curriculumCode: code,
            isEnabled: true,
            createdAt: ts,
            updatedAt: ts,
          });
        }
      }

      const year2026: AcademicYearRecord = db.insertAcademicYear({
        id: generateUuid(),
        organizationId: opts.organizationId,
        schoolId: opts.school.id,
        code: 'AY-2026',
        name: '2026',
        startDate: '2026-01-05',
        endDate: '2026-11-27',
        status: 'ACTIVE',
        isCurrent: true,
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
      });

      const terms: Array<{ code: string; name: string; order: number; start: string; end: string; status: TermRecord['status']; current: boolean }> = [
        { code: 'AY-2026-T1', name: 'Term 1', order: 1, start: '2026-01-05', end: '2026-04-03', status: 'CLOSED', current: false },
        { code: 'AY-2026-T2', name: 'Term 2', order: 2, start: '2026-05-04', end: '2026-08-07', status: 'ACTIVE', current: true },
        { code: 'AY-2026-T3', name: 'Term 3', order: 3, start: '2026-08-31', end: '2026-11-27', status: 'PLANNED', current: false },
      ];
      for (const t of terms) {
        db.insertTerm({
          id: generateUuid(),
          organizationId: opts.organizationId,
          schoolId: opts.school.id,
          academicYearId: year2026.id,
          code: t.code,
          name: t.name,
          sequenceOrder: t.order,
          startDate: t.start,
          endDate: t.end,
          status: t.status,
          isCurrent: t.current,
          createdAt: ts,
          updatedAt: ts,
          deletedAt: null,
        });
      }

      const gradeDefs: Array<{ name: string; code: string; scope: SubjectCurriculumScope; order: number }> =
        opts.curricula.includes('IGCSE')
          ? [
              { name: 'Grade 7', code: 'GR7', scope: 'CBE', order: 1 },
              { name: 'Grade 8', code: 'GR8', scope: 'CBE', order: 2 },
              { name: 'Grade 9', code: 'GR9', scope: 'CBE', order: 3 },
              { name: 'Year 10', code: 'YR10', scope: 'IGCSE', order: 4 },
            ]
          : [
              { name: 'Grade 7', code: 'GR7', scope: 'CBE', order: 1 },
              { name: 'Grade 8', code: 'GR8', scope: 'CBE', order: 2 },
              { name: 'Grade 9', code: 'GR9', scope: 'CBE', order: 3 },
              { name: 'Grade 10', code: 'GR10', scope: 'CBE', order: 4 },
            ];

      const grades: GradeLevelRecord[] = gradeDefs.map((g) =>
        db.insertGradeLevel({
          id: generateUuid(),
          organizationId: opts.organizationId,
          schoolId: opts.school.id,
          name: g.name,
          code: g.code,
          curriculumCode: g.scope,
          sequenceOrder: g.order,
          createdAt: ts,
          deletedAt: null,
        })
      );

      const subjectDefs: Array<{ name: string; code: string; scope: SubjectCurriculumScope; elective: boolean; syllabus: string | null }> = [
        { name: 'Mathematics', code: 'MATH', scope: 'SHARED', elective: false, syllabus: 'Core Numeracy' },
        { name: 'English', code: 'ENG', scope: 'SHARED', elective: false, syllabus: 'Language & Literature' },
        { name: 'Kiswahili', code: 'KSW', scope: 'CBE', elective: false, syllabus: 'KICD Kiswahili' },
        { name: 'Integrated Science', code: 'SCI', scope: 'CBE', elective: false, syllabus: 'KICD Science' },
        { name: 'Computer Studies', code: 'ICT', scope: 'SHARED', elective: true, syllabus: 'Computing Foundations' },
        { name: 'Business Studies', code: 'BUS', scope: opts.curricula.includes('IGCSE') ? 'IGCSE' : 'CBE', elective: true, syllabus: 'Enterprise & Economics' },
      ];

      const subjects: SubjectRecord[] = subjectDefs.map((s) =>
        db.insertSubject({
          id: generateUuid(),
          organizationId: opts.organizationId,
          schoolId: opts.school.id,
          name: s.name,
          code: s.code,
          curriculumCode: s.scope,
          syllabusRef: s.syllabus,
          isElective: s.elective,
          status: 'ACTIVE',
          createdAt: ts,
          updatedAt: ts,
          deletedAt: null,
        })
      );

      const classes: ClassRecord[] = [];
      for (const campus of opts.campuses) {
        if (campus.status !== 'ACTIVE') continue;
        const shortCampus = campus.code.split('-')[1] ?? campus.code;
        classes.push(
          db.insertClass({
            id: generateUuid(),
            organizationId: opts.organizationId,
            schoolId: opts.school.id,
            campusId: campus.id,
            gradeLevelId: grades[0].id,
            name: `${grades[0].name} North`,
            streamName: 'North',
            code: `${shortCampus}-${grades[0].code}-N`,
            capacity: 35,
            status: 'ACTIVE',
            createdAt: ts,
            updatedAt: ts,
            deletedAt: null,
          }),
          db.insertClass({
            id: generateUuid(),
            organizationId: opts.organizationId,
            schoolId: opts.school.id,
            campusId: campus.id,
            gradeLevelId: grades[1].id,
            name: `${grades[1].name} East`,
            streamName: 'East',
            code: `${shortCampus}-${grades[1].code}-E`,
            capacity: 35,
            status: 'ACTIVE',
            createdAt: ts,
            updatedAt: ts,
            deletedAt: null,
          }),
          db.insertClass({
            id: generateUuid(),
            organizationId: opts.organizationId,
            schoolId: opts.school.id,
            campusId: campus.id,
            gradeLevelId: grades[2].id,
            name: `${grades[2].name} West`,
            streamName: 'West',
            code: `${shortCampus}-${grades[2].code}-W`,
            capacity: 32,
            status: 'ACTIVE',
            createdAt: ts,
            updatedAt: ts,
            deletedAt: null,
          })
        );
      }

      logAudit({
        organizationId: opts.organizationId,
        schoolId: opts.school.id,
        action: 'academic.year.activated',
        entityType: 'academic_year',
        entityId: year2026.id,
        metadata: { name: year2026.name, school: opts.school.name },
        daysAgo: 88,
      });

      return { year2026, grades, subjects, classes };
    };

    const araAcad = seedSchoolAcademics({
      organizationId: savanna.id,
      school: acacia,
      campuses: [araMain, araKaren, araRuiru],
      curricula: ['CBE', 'IGCSE'],
    });
    const gwpAcad = seedSchoolAcademics({
      organizationId: savanna.id,
      school: greenwood,
      campuses: [gwpMain],
      curricula: ['CBE'],
    });
    const fphAcad = seedSchoolAcademics({
      organizationId: riftValley.id,
      school: flamingo,
      campuses: [fphMain, fphNaivasha, fphGilgil],
      curricula: ['CBE'],
    });

    // 6. Staff Profiles & Teacher Assignments
    const insertStaff = (input: {
      organizationId: string;
      schoolId: string;
      campusId: string;
      userId?: string | null;
      staffNumber: string;
      fullName: string;
      email: string;
      phone: string;
      department: string;
      designation: string;
      employmentType: StaffProfileRecord['employmentType'];
      status?: StaffProfileRecord['status'];
    }) => {
      const ts = daysAgoIso(80);
      return db.insertStaffProfile({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: input.campusId,
        userId: input.userId ?? null,
        staffNumber: input.staffNumber,
        fullName: input.fullName,
        email: input.email,
        phone: input.phone,
        department: input.department,
        designation: input.designation,
        employmentType: input.employmentType,
        status: input.status ?? 'ACTIVE',
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
      });
    };

    const araStaffBrian = insertStaff({
      organizationId: savanna.id,
      schoolId: acacia.id,
      campusId: araMain.id,
      userId: brian.id,
      staffNumber: 'ARA-STF-001',
      fullName: 'Brian Kiprop',
      email: 'teacher@acaciaridge.ac.ke',
      phone: '+254 720 331 901',
      department: 'Mathematics',
      designation: 'Senior Mathematics Teacher',
      employmentType: 'PERMANENT',
    });
    const araStaffMercy = insertStaff({
      organizationId: savanna.id,
      schoolId: acacia.id,
      campusId: araMain.id,
      staffNumber: 'ARA-STF-002',
      fullName: 'Mercy Wambui',
      email: 'm.wambui@acaciaridge.ac.ke',
      phone: '+254 721 440 812',
      department: 'Languages',
      designation: 'Head of Languages',
      employmentType: 'PERMANENT',
    });
    const araStaffJoseph = insertStaff({
      organizationId: savanna.id,
      schoolId: acacia.id,
      campusId: araKaren.id,
      staffNumber: 'ARA-STF-003',
      fullName: 'Joseph Karanja',
      email: 'j.karanja@acaciaridge.ac.ke',
      phone: '+254 722 509 321',
      department: 'Sciences',
      designation: 'Integrated Science Teacher',
      employmentType: 'CONTRACT',
    });
    const araStaffGrace = insertStaff({
      organizationId: savanna.id,
      schoolId: acacia.id,
      campusId: araMain.id,
      userId: grace.id,
      staffNumber: 'ARA-STF-004',
      fullName: 'Grace Nyambura',
      email: 'bursar@acaciaridge.ac.ke',
      phone: '+254 723 612 440',
      department: 'Finance',
      designation: 'School Bursar',
      employmentType: 'PERMANENT',
    });
    const gwpStaffEsther = insertStaff({
      organizationId: savanna.id,
      schoolId: greenwood.id,
      campusId: gwpMain.id,
      staffNumber: 'GWP-STF-001',
      fullName: 'Esther Njeri',
      email: 'e.njeri@greenwoodprep.ac.ke',
      phone: '+254 724 778 102',
      department: 'Mathematics',
      designation: 'Deputy Principal (Academics)',
      employmentType: 'PERMANENT',
    });
    const fphStaffDaniel = insertStaff({
      organizationId: riftValley.id,
      schoolId: flamingo.id,
      campusId: fphMain.id,
      staffNumber: 'FPH-STF-001',
      fullName: 'Daniel Rotich',
      email: 'd.rotich@flamingopeak.ac.ke',
      phone: '+254 725 890 213',
      department: 'Sciences',
      designation: 'Science HOD',
      employmentType: 'PERMANENT',
    });
    const fphStaffBeatrice = insertStaff({
      organizationId: riftValley.id,
      schoolId: flamingo.id,
      campusId: fphNaivasha.id,
      staffNumber: 'FPH-STF-002',
      fullName: 'Beatrice Akinyi',
      email: 'b.akinyi@flamingopeak.ac.ke',
      phone: '+254 726 301 445',
      department: 'ICT',
      designation: 'Computer Studies Teacher',
      employmentType: 'PART_TIME',
      status: 'ON_LEAVE',
    });

    // Teacher Assignments
    const assignTeacher = (input: {
      organizationId: string;
      schoolId: string;
      campusId: string;
      staffId: string;
      academicYearId: string;
      classId: string;
      subjectId: string | null;
      roleType: 'CLASS_TEACHER' | 'SUBJECT_TEACHER';
    }) => {
      db.insertTeacherAssignment({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: input.campusId,
        staffId: input.staffId,
        academicYearId: input.academicYearId,
        classId: input.classId,
        subjectId: input.subjectId,
        roleType: input.roleType,
        createdAt: daysAgoIso(70),
        deletedAt: null,
      });
    };

    if (araAcad.classes[0]) {
      assignTeacher({
        organizationId: savanna.id,
        schoolId: acacia.id,
        campusId: araMain.id,
        staffId: araStaffBrian.id,
        academicYearId: araAcad.year2026.id,
        classId: araAcad.classes[0].id,
        subjectId: araAcad.subjects[0].id,
        roleType: 'CLASS_TEACHER',
      });
      assignTeacher({
        organizationId: savanna.id,
        schoolId: acacia.id,
        campusId: araMain.id,
        staffId: araStaffMercy.id,
        academicYearId: araAcad.year2026.id,
        classId: araAcad.classes[0].id,
        subjectId: araAcad.subjects[1].id,
        roleType: 'SUBJECT_TEACHER',
      });
    }
    if (araAcad.classes[3]) {
      assignTeacher({
        organizationId: savanna.id,
        schoolId: acacia.id,
        campusId: araKaren.id,
        staffId: araStaffJoseph.id,
        academicYearId: araAcad.year2026.id,
        classId: araAcad.classes[3].id,
        subjectId: araAcad.subjects[3].id,
        roleType: 'CLASS_TEACHER',
      });
    }
    if (gwpAcad.classes[0]) {
      assignTeacher({
        organizationId: savanna.id,
        schoolId: greenwood.id,
        campusId: gwpMain.id,
        staffId: gwpStaffEsther.id,
        academicYearId: gwpAcad.year2026.id,
        classId: gwpAcad.classes[0].id,
        subjectId: gwpAcad.subjects[0].id,
        roleType: 'CLASS_TEACHER',
      });
    }
    if (fphAcad.classes[0]) {
      assignTeacher({
        organizationId: riftValley.id,
        schoolId: flamingo.id,
        campusId: fphMain.id,
        staffId: fphStaffDaniel.id,
        academicYearId: fphAcad.year2026.id,
        classId: fphAcad.classes[0].id,
        subjectId: fphAcad.subjects[3].id,
        roleType: 'CLASS_TEACHER',
      });
    }
    if (fphAcad.classes[3]) {
      assignTeacher({
        organizationId: riftValley.id,
        schoolId: flamingo.id,
        campusId: fphNaivasha.id,
        staffId: fphStaffBeatrice.id,
        academicYearId: fphAcad.year2026.id,
        classId: fphAcad.classes[3].id,
        subjectId: fphAcad.subjects[4].id,
        roleType: 'SUBJECT_TEACHER',
      });
    }

    // Silence unused var check for Bursar profile kept in DB
    void araStaffGrace;

    // 7. Students, Guardians & Enrollments
    const seedStudent = (input: {
      organizationId: string;
      schoolId: string;
      campusId: string;
      admissionNumber: string;
      firstName: string;
      middleName?: string | null;
      lastName: string;
      dateOfBirth: string;
      gender: StudentRecord['gender'];
      gradeLevel: string;
      stream: string | null;
      status?: StudentRecord['status'];
      nemisUpi?: string | null;
      medicalNotes?: string | null;
      guardian: {
        fullName: string;
        phone: string;
        email?: string | null;
        occupation?: string | null;
        relationship: GuardianRelationship;
      };
      enroll?: {
        academicYearId: string;
        classId: string;
      };
      daysAgo: number;
    }) => {
      const ts = daysAgoIso(input.daysAgo);
      const student = db.insertStudent({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: input.campusId,
        admissionNumber: input.admissionNumber,
        firstName: input.firstName,
        middleName: input.middleName ?? null,
        lastName: input.lastName,
        dateOfBirth: input.dateOfBirth,
        gender: input.gender,
        gradeLevel: input.gradeLevel,
        stream: input.stream,
        admissionDate: '2026-01-05',
        status: input.status ?? 'ACTIVE',
        nationalNemisUpi: input.nemisUpi ?? null,
        medicalNotes: input.medicalNotes ?? null,
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
      });

      const guardian = db.insertGuardian({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        fullName: input.guardian.fullName,
        phone: input.guardian.phone,
        email: input.guardian.email ?? null,
        occupation: input.guardian.occupation ?? null,
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
      });

      db.insertStudentGuardian({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        studentId: student.id,
        guardianId: guardian.id,
        relationship: input.guardian.relationship,
        isPrimary: true,
        isEmergencyContact: true,
        createdAt: ts,
        deletedAt: null,
      });

      if (input.enroll && (input.status ?? 'ACTIVE') === 'ACTIVE') {
        db.insertStudentEnrollment({
          id: generateUuid(),
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: input.campusId,
          studentId: student.id,
          academicYearId: input.enroll.academicYearId,
          classId: input.enroll.classId,
          status: 'ENROLLED',
          enrolledAt: '2026-01-05',
          endedAt: null,
          notes: null,
          createdAt: ts,
          updatedAt: ts,
        });
      }
      return student;
    };

    const araStudents = [
      {
        adm: 'ARA-2026-001',
        first: 'Amani',
        mid: 'Wairimu',
        last: 'Mwangi',
        dob: '2013-04-12',
        gender: 'FEMALE' as const,
        grade: 'Grade 7',
        stream: 'North',
        campusId: araMain.id,
        classIdx: 0,
        nemis: 'KNE774210A',
        guardian: { fullName: 'Mary Mwangi', phone: '+254 722 110 201', email: 'mary.mwangi@example.co.ke', occupation: 'Accountant', relationship: 'MOTHER' as const },
        daysAgo: 55,
      },
      {
        adm: 'ARA-2026-002',
        first: 'Baraka',
        mid: 'Otieno',
        last: 'Odhiambo',
        dob: '2013-07-19',
        gender: 'MALE' as const,
        grade: 'Grade 7',
        stream: 'North',
        campusId: araMain.id,
        classIdx: 0,
        nemis: 'KNE774211B',
        medicalNotes: 'Mild peanut allergy',
        guardian: { fullName: 'George Odhiambo', phone: '+254 720 110 202', email: 'g.odhiambo@example.co.ke', occupation: 'Civil Engineer', relationship: 'FATHER' as const },
        daysAgo: 54,
      },
      {
        adm: 'ARA-2026-003',
        first: 'Neema',
        mid: null,
        last: 'Chebet',
        dob: '2012-02-28',
        gender: 'FEMALE' as const,
        grade: 'Grade 8',
        stream: 'East',
        campusId: araMain.id,
        classIdx: 1,
        nemis: 'KNE774212C',
        guardian: { fullName: 'Ruth Chebet', phone: '+254 721 110 203', email: 'ruth.chebet@example.co.ke', occupation: 'Pharmacist', relationship: 'MOTHER' as const },
        daysAgo: 52,
      },
      {
        adm: 'ARA-2026-004',
        first: 'Liam',
        mid: 'Kariuki',
        last: 'Ndungu',
        dob: '2011-11-05',
        gender: 'MALE' as const,
        grade: 'Grade 9',
        stream: 'West',
        campusId: araMain.id,
        classIdx: 2,
        nemis: 'KNE774213D',
        guardian: { fullName: 'James Ndungu', phone: '+254 723 110 204', email: 'j.ndungu@example.co.ke', occupation: 'Software Architect', relationship: 'FATHER' as const },
        daysAgo: 50,
      },
      {
        adm: 'ARA-2026-005',
        first: 'Zawadi',
        mid: 'Halima',
        last: 'Omar',
        dob: '2013-09-09',
        gender: 'FEMALE' as const,
        grade: 'Grade 7',
        stream: 'North',
        campusId: araKaren.id,
        classIdx: 3,
        nemis: 'KNE774214E',
        guardian: { fullName: 'Fatma Omar', phone: '+254 724 110 205', email: 'fatma.omar@example.co.ke', occupation: 'Architect', relationship: 'MOTHER' as const },
        daysAgo: 48,
      },
      {
        adm: 'ARA-2026-006',
        first: 'Ethan',
        mid: 'Mutiso',
        last: 'Kilonzo',
        dob: '2012-06-21',
        gender: 'MALE' as const,
        grade: 'Grade 8',
        stream: 'East',
        campusId: araKaren.id,
        classIdx: 4,
        nemis: 'KNE774215F',
        guardian: { fullName: 'Paul Kilonzo', phone: '+254 725 110 206', email: 'p.kilonzo@example.co.ke', occupation: 'Advocate', relationship: 'FATHER' as const },
        daysAgo: 46,
      },
      {
        adm: 'ARA-2025-088',
        first: 'Tasha',
        mid: 'Nyokabi',
        last: 'Githinji',
        dob: '2010-03-14',
        gender: 'FEMALE' as const,
        grade: 'Grade 9',
        stream: 'West',
        campusId: araMain.id,
        status: 'GRADUATED' as const,
        nemis: 'KNE771988G',
        guardian: { fullName: 'Susan Githinji', phone: '+254 726 110 207', email: 'susan.g@example.co.ke', occupation: 'Doctor', relationship: 'MOTHER' as const },
        daysAgo: 40,
      },
      {
        adm: 'ARA-2026-007',
        first: 'Kelvin',
        mid: null,
        last: 'Wafula',
        dob: '2012-10-03',
        gender: 'MALE' as const,
        grade: 'Grade 8',
        stream: 'East',
        campusId: araKaren.id,
        status: 'TRANSFERRED' as const,
        nemis: 'KNE774216H',
        guardian: { fullName: 'Martin Wafula', phone: '+254 727 110 208', occupation: 'Agronomist', relationship: 'GUARDIAN' as const },
        daysAgo: 35,
      },
    ];

    for (const s of araStudents) {
      const targetClass = s.classIdx !== undefined ? araAcad.classes[s.classIdx] : undefined;
      seedStudent({
        organizationId: savanna.id,
        schoolId: acacia.id,
        campusId: s.campusId,
        admissionNumber: s.adm,
        firstName: s.first,
        middleName: s.mid,
        lastName: s.last,
        dateOfBirth: s.dob,
        gender: s.gender,
        gradeLevel: s.grade,
        stream: s.stream,
        status: s.status,
        nemisUpi: s.nemis,
        medicalNotes: s.medicalNotes ?? null,
        guardian: s.guardian,
        enroll: targetClass ? { academicYearId: araAcad.year2026.id, classId: targetClass.id } : undefined,
        daysAgo: s.daysAgo,
      });
    }

    const gwpStudents = [
      {
        adm: 'GWP-2026-001',
        first: 'Imani',
        last: 'Kibe',
        dob: '2013-01-24',
        gender: 'FEMALE' as const,
        grade: 'Grade 7',
        stream: 'North',
        classIdx: 0,
        nemis: 'KNE881101A',
        guardian: { fullName: 'Hannah Kibe', phone: '+254 728 220 101', email: 'hannah.kibe@example.co.ke', occupation: 'Lecturer', relationship: 'MOTHER' as const },
        daysAgo: 44,
      },
      {
        adm: 'GWP-2026-002',
        first: 'Noah',
        last: 'Maina',
        dob: '2012-08-17',
        gender: 'MALE' as const,
        grade: 'Grade 8',
        stream: 'East',
        classIdx: 1,
        nemis: 'KNE881102B',
        guardian: { fullName: 'Charles Maina', phone: '+254 729 220 102', email: 'c.maina@example.co.ke', occupation: 'Business Owner', relationship: 'FATHER' as const },
        daysAgo: 42,
      },
      {
        adm: 'GWP-2026-003',
        first: 'Sifa',
        last: 'Wangui',
        dob: '2011-12-02',
        gender: 'FEMALE' as const,
        grade: 'Grade 9',
        stream: 'West',
        classIdx: 2,
        nemis: 'KNE881103C',
        guardian: { fullName: 'Agnes Wangui', phone: '+254 710 220 103', occupation: 'Nurse', relationship: 'MOTHER' as const },
        daysAgo: 38,
      },
      {
        adm: 'GWP-2026-004',
        first: 'Caleb',
        last: 'Macharia',
        dob: '2013-05-30',
        gender: 'MALE' as const,
        grade: 'Grade 7',
        stream: 'North',
        classIdx: 0,
        nemis: 'KNE881104D',
        guardian: { fullName: 'John Macharia', phone: '+254 712 220 104', occupation: 'Banker', relationship: 'FATHER' as const },
        daysAgo: 36,
      },
    ];

    for (const s of gwpStudents) {
      const targetClass = gwpAcad.classes[s.classIdx];
      seedStudent({
        organizationId: savanna.id,
        schoolId: greenwood.id,
        campusId: gwpMain.id,
        admissionNumber: s.adm,
        firstName: s.first,
        lastName: s.last,
        dateOfBirth: s.dob,
        gender: s.gender,
        gradeLevel: s.grade,
        stream: s.stream,
        nemisUpi: s.nemis,
        guardian: s.guardian,
        enroll: targetClass ? { academicYearId: gwpAcad.year2026.id, classId: targetClass.id } : undefined,
        daysAgo: s.daysAgo,
      });
    }

    const fphStudents = [
      {
        adm: 'FPH-2026-001',
        first: 'Kipchoge',
        last: 'Koech',
        dob: '2013-02-11',
        gender: 'MALE' as const,
        grade: 'Grade 7',
        stream: 'North',
        campusId: fphMain.id,
        classIdx: 0,
        nemis: 'KNE991001A',
        guardian: { fullName: 'Richard Koech', phone: '+254 714 330 101', occupation: 'Farmer', relationship: 'FATHER' as const },
        daysAgo: 49,
      },
      {
        adm: 'FPH-2026-002',
        first: 'Shalom',
        last: 'Cherono',
        dob: '2012-09-23',
        gender: 'FEMALE' as const,
        grade: 'Grade 8',
        stream: 'East',
        campusId: fphMain.id,
        classIdx: 1,
        nemis: 'KNE991002B',
        guardian: { fullName: 'Alice Cherono', phone: '+254 715 330 102', email: 'alice.c@example.co.ke', occupation: 'Teacher', relationship: 'MOTHER' as const },
        daysAgo: 45,
      },
      {
        adm: 'FPH-2026-003',
        first: 'Victor',
        last: 'Onyango',
        dob: '2011-05-06',
        gender: 'MALE' as const,
        grade: 'Grade 9',
        stream: 'West',
        campusId: fphMain.id,
        classIdx: 2,
        nemis: 'KNE991003C',
        guardian: { fullName: 'Rose Onyango', phone: '+254 716 330 103', occupation: 'Trader', relationship: 'MOTHER' as const },
        daysAgo: 41,
      },
      {
        adm: 'FPH-2026-004',
        first: 'Rehema',
        last: 'Salim',
        dob: '2013-08-15',
        gender: 'FEMALE' as const,
        grade: 'Grade 7',
        stream: 'North',
        campusId: fphNaivasha.id,
        classIdx: 3,
        nemis: 'KNE991004D',
        guardian: { fullName: 'Hassan Salim', phone: '+254 717 330 104', email: 'h.salim@example.co.ke', occupation: 'Logistics Manager', relationship: 'FATHER' as const },
        daysAgo: 37,
      },
      {
        adm: 'FPH-2026-005',
        first: 'Dennis',
        last: 'Kimani',
        dob: '2012-11-29',
        gender: 'MALE' as const,
        grade: 'Grade 8',
        stream: 'East',
        campusId: fphNaivasha.id,
        classIdx: 4,
        nemis: 'KNE991005E',
        status: 'WITHDRAWN' as const,
        guardian: { fullName: 'Jane Kimani', phone: '+254 718 330 105', occupation: 'Entrepreneur', relationship: 'MOTHER' as const },
        daysAgo: 28,
      },
    ];

    for (const s of fphStudents) {
      const targetClass = s.classIdx !== undefined ? fphAcad.classes[s.classIdx] : undefined;
      seedStudent({
        organizationId: riftValley.id,
        schoolId: flamingo.id,
        campusId: s.campusId,
        admissionNumber: s.adm,
        firstName: s.first,
        lastName: s.last,
        dateOfBirth: s.dob,
        gender: s.gender,
        gradeLevel: s.grade,
        stream: s.stream,
        status: s.status,
        nemisUpi: s.nemis,
        guardian: s.guardian,
        enroll: targetClass ? { academicYearId: fphAcad.year2026.id, classId: targetClass.id } : undefined,
        daysAgo: s.daysAgo,
      });
    }

    logAudit({
      organizationId: savanna.id,
      schoolId: acacia.id,
      campusId: araMain.id,
      actorUserId: david.id,
      actorEmail: david.email,
      action: 'student.batch_enrolled',
      entityType: 'student',
      metadata: { school: acacia.name, count: araStudents.length, academicYear: '2026' },
      daysAgo: 40,
    });
    logAudit({
      organizationId: savanna.id,
      schoolId: greenwood.id,
      campusId: gwpMain.id,
      actorUserId: wanjiku.id,
      actorEmail: wanjiku.email,
      action: 'student.batch_enrolled',
      entityType: 'student',
      metadata: { school: greenwood.name, count: gwpStudents.length, academicYear: '2026' },
      daysAgo: 36,
    });
    logAudit({
      organizationId: riftValley.id,
      schoolId: flamingo.id,
      campusId: fphMain.id,
      actorUserId: amina.id,
      actorEmail: amina.email,
      action: 'student.batch_enrolled',
      entityType: 'student',
      metadata: { school: flamingo.name, count: fphStudents.length, academicYear: '2026' },
      daysAgo: 28,
    });
    logAudit({
      organizationId: savanna.id,
      schoolId: acacia.id,
      campusId: araMain.id,
      actorUserId: wanjiku.id,
      actorEmail: wanjiku.email,
      action: 'membership.role.assigned',
      entityType: 'membership',
      metadata: { userEmail: brian.email, role: 'teacher', campus: araMain.name },
      daysAgo: 22,
    });
  });

  return true;
}

export function seedDemoApplicantsIfEmpty(db: DarasaDatabase): boolean {
  if (db.tables.applicants.length > 0) return false;
  const schools = db.tables.schools.filter((s) => s.deletedAt === null);
  if (schools.length === 0) return false;

  const daysAgoIso = (days: number) =>
    new Date(Date.now() - days * 86_400_000).toISOString();

  const reviewer =
    db.tables.users.find((u) => u.deletedAt === null && u.isPlatformAdmin) ??
    db.tables.users.find((u) => u.deletedAt === null);

  const year = new Date().getFullYear();

  db.transaction(() => {
    for (const school of schools) {
      const campuses = db.tables.campuses.filter(
        (c) => c.schoolId === school.id && c.deletedAt === null && c.status === 'ACTIVE'
      );
      if (campuses.length === 0) continue;
      const defaultCampus = campuses.find((c) => c.isDefault) ?? campuses[0];
      const secondaryCampus =
        school.operatingModel === 'MULTI_CAMPUS'
          ? (campuses.find((c) => c.id !== defaultCampus.id) ?? null)
          : null;
      const currentYear =
        db.tables.academicYears.find(
          (y) => y.schoolId === school.id && y.isCurrent && y.deletedAt === null
        ) ?? null;

      const samples = [
        {
          seq: '0001',
          firstName: 'Amina',
          middleName: 'Wanjiku',
          lastName: 'Kariuki',
          dateOfBirth: '2014-03-12',
          gender: 'FEMALE' as const,
          grade: 'Grade 5',
          stream: 'East',
          campus: defaultCampus,
          altCampus: secondaryCampus,
          previousSchool: 'Sunrise Junior Academy',
          source: 'ONLINE' as const,
          status: 'SUBMITTED' as const,
          guardian: {
            fullName: 'Margaret Kariuki',
            phone: '+254712110201',
            email: 'm.kariuki@example.co.ke',
            occupation: 'Accountant',
            relationship: 'MOTHER' as const,
          },
          daysAgo: 3,
          comment: 'Submitted online slot application with transfer inquiry.',
        },
        {
          seq: '0002',
          firstName: 'Daniel',
          middleName: null,
          lastName: 'Mutua',
          dateOfBirth: '2013-07-24',
          gender: 'MALE' as const,
          grade: 'Grade 6',
          stream: 'North',
          campus: secondaryCampus ?? defaultCampus,
          altCampus: secondaryCampus ? defaultCampus : null,
          previousSchool: 'St. Luke Primary',
          source: 'WALK_IN' as const,
          status: 'UNDER_REVIEW' as const,
          guardian: {
            fullName: 'Peter Mutua',
            phone: '+254712110202',
            email: 'p.mutua@example.co.ke',
            occupation: 'Civil Engineer',
            relationship: 'FATHER' as const,
          },
          daysAgo: 6,
          comment: 'Walk-in application received at the admissions desk. Documents under review.',
        },
        {
          seq: '0003',
          firstName: 'Grace',
          middleName: 'Akoth',
          lastName: 'Odhiambo',
          dateOfBirth: '2012-11-05',
          gender: 'FEMALE' as const,
          grade: 'Grade 7',
          stream: 'West',
          campus: defaultCampus,
          altCampus: secondaryCampus,
          previousSchool: 'Lakeview Preparatory',
          source: 'TRANSFER' as const,
          status: 'INTERVIEW_SCHEDULED' as const,
          interviewDate: new Date(Date.now() + 4 * 86_400_000).toISOString().slice(0, 10),
          interviewLocation: 'Admissions Office, Block A',
          guardian: {
            fullName: 'Beatrice Odhiambo',
            phone: '+254712110203',
            email: 'b.odhiambo@example.co.ke',
            occupation: 'Nurse',
            relationship: 'MOTHER' as const,
          },
          daysAgo: 9,
          comment: 'Assessment interview scheduled with the head of department.',
        },
        {
          seq: '0004',
          firstName: 'Brian',
          middleName: 'Kipchoge',
          lastName: 'Rotich',
          dateOfBirth: '2015-01-19',
          gender: 'MALE' as const,
          grade: 'Grade 4',
          stream: 'South',
          campus: secondaryCampus ?? defaultCampus,
          altCampus: secondaryCampus ? defaultCampus : null,
          previousSchool: 'Highland Montessori',
          source: 'ONLINE' as const,
          status: 'APPROVED' as const,
          guardian: {
            fullName: 'Samuel Rotich',
            phone: '+254712110204',
            email: 's.rotich@example.co.ke',
            occupation: 'Lecturer',
            relationship: 'FATHER' as const,
          },
          daysAgo: 12,
          comment: 'Slot approved. Ready to convert to an enrolled student record.',
        },
        {
          seq: '0005',
          firstName: 'Zainab',
          middleName: null,
          lastName: 'Hassan',
          dateOfBirth: '2014-09-08',
          gender: 'FEMALE' as const,
          grade: 'Grade 5',
          stream: null,
          campus: defaultCampus,
          altCampus: secondaryCampus,
          previousSchool: 'Coastal Hill Academy',
          source: 'ONLINE' as const,
          status: 'WAITLISTED' as const,
          guardian: {
            fullName: 'Fatima Hassan',
            phone: '+254712110205',
            email: 'f.hassan@example.co.ke',
            occupation: 'Pharmacist',
            relationship: 'MOTHER' as const,
          },
          daysAgo: 15,
          comment: 'Grade 5 stream is currently full; placed on priority waitlist.',
        },
      ];

      for (const s of samples) {
        const createdAt = daysAgoIso(s.daysAgo);
        const applicantId = generateUuid();
        const applicationNumber = `APP-${year}-${s.seq}`;
        const row = db.insertApplicant({
          id: applicantId,
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: s.campus.id,
          alternateCampusId: s.altCampus?.id ?? null,
          applicationNumber,
          firstName: s.firstName,
          middleName: s.middleName,
          lastName: s.lastName,
          dateOfBirth: s.dateOfBirth,
          gender: s.gender,
          targetGradeLevel: s.grade,
          preferredStream: s.stream,
          academicYearId: currentYear?.id ?? null,
          previousSchool: s.previousSchool,
          nationalNemisUpi: null,
          medicalNotes: null,
          source: s.source,
          status: s.status,
          interviewDate: s.interviewDate ?? null,
          interviewLocation: s.interviewLocation ?? null,
          recommendedByUserId:
            s.status === 'APPROVED' && reviewer ? reviewer.id : null,
          recommendedByName:
            s.status === 'APPROVED' && reviewer ? reviewer.fullName : null,
          recommendedAt: s.status === 'APPROVED' ? daysAgoIso(s.daysAgo - 2) : null,
          reviewedByUserId:
            (s.status === 'APPROVED' || s.status === 'WAITLISTED') && reviewer
              ? reviewer.id
              : null,
          reviewedByName:
            (s.status === 'APPROVED' || s.status === 'WAITLISTED') && reviewer
              ? reviewer.fullName
              : null,
          decisionReason:
            s.status === 'APPROVED' || s.status === 'WAITLISTED' ? s.comment : null,
          decidedAt:
            s.status === 'APPROVED' || s.status === 'WAITLISTED'
              ? daysAgoIso(Math.max(1, s.daysAgo - 4))
              : null,
          convertedStudentId: null,
          convertedAdmissionNumber: null,
          enrolledAt: null,
          guardians: [
            {
              id: generateUuid(),
              fullName: s.guardian.fullName,
              phone: s.guardian.phone,
              email: s.guardian.email,
              occupation: s.guardian.occupation,
              relationship: s.guardian.relationship,
              isPrimary: true,
              isEmergencyContact: true,
            },
          ],
          createdByUserId: reviewer?.id ?? null,
          createdAt,
          updatedAt: createdAt,
          deletedAt: null,
        });

        db.insertApplicantWorkflowEvent({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: s.campus.id,
          applicantId: row.id,
          action: 'SUBMITTED',
          fromStatus: null,
          toStatus: 'SUBMITTED',
          comment: 'Application submitted.',
          actorUserId: reviewer?.id ?? null,
          actorName: reviewer?.fullName ?? 'Admissions Desk',
          actorEmail: reviewer?.email ?? null,
          createdAt,
        });

        if (s.status !== 'SUBMITTED') {
          db.insertApplicantWorkflowEvent({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: s.campus.id,
            applicantId: row.id,
            action:
              s.status === 'UNDER_REVIEW'
                ? 'STARTED_REVIEW'
                : s.status === 'INTERVIEW_SCHEDULED'
                  ? 'SCHEDULED_INTERVIEW'
                  : s.status === 'WAITLISTED'
                    ? 'WAITLISTED'
                    : 'APPROVED',
            fromStatus: 'SUBMITTED',
            toStatus: s.status,
            comment: s.comment,
            actorUserId: reviewer?.id ?? null,
            actorName: reviewer?.fullName ?? 'Admissions Desk',
            actorEmail: reviewer?.email ?? null,
            createdAt: daysAgoIso(Math.max(1, s.daysAgo - 2)),
          });
        }
      }
    }
  });

  return true;
}

export function seedV2PlacementsAndBillingIfEmpty(db: DarasaDatabase): boolean {
  if (db.tables.feeSchedules.length > 0 && db.tables.placements.length > 0) {
    return false;
  }
  const schools = db.tables.schools.filter((s) => s.deletedAt === null);
  if (schools.length === 0) return false;

  const bursarOrAdmin =
    db.tables.users.find((u) => u.deletedAt === null && u.email.includes('bursar')) ??
    db.tables.users.find((u) => u.deletedAt === null && u.isPlatformAdmin) ??
    db.tables.users.find((u) => u.deletedAt === null);

  const now = new Date().toISOString();

  db.transaction(() => {
    for (const school of schools) {
      const year =
        db.tables.academicYears.find(
          (y) => y.schoolId === school.id && y.isCurrent && y.deletedAt === null
        ) ??
        db.tables.academicYears.find((y) => y.schoolId === school.id && y.deletedAt === null);
      if (!year) continue;

      const terms = db.tables.terms.filter(
        (t) => t.schoolId === school.id && t.academicYearId === year.id && t.deletedAt === null
      );
      const currentTerm = terms.find((t) => t.isCurrent) ?? terms[0] ?? null;

      // Seed default Day & Boarding fee schedules if missing
      const existingSchedules = db.tables.feeSchedules.filter(
        (f) => f.schoolId === school.id && f.academicYearId === year.id && f.deletedAt === null
      );
      if (existingSchedules.length === 0) {
        const dayLines = buildDefaultFeeLineItems('DAY');
        const boardingLines = buildDefaultFeeLineItems('BOARDING');
        db.insertFeeSchedule({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          academicYearId: year.id,
          termId: currentTerm?.id ?? null,
          gradeLevelId: null,
          boardingType: 'DAY',
          name: `${currentTerm?.name ?? year.name} Day Scholar Schedule`,
          lineItems: dayLines,
          isDefault: true,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        });
        db.insertFeeSchedule({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          academicYearId: year.id,
          termId: currentTerm?.id ?? null,
          gradeLevelId: null,
          boardingType: 'BOARDING',
          name: `${currentTerm?.name ?? year.name} Full Boarding Schedule`,
          lineItems: boardingLines,
          isDefault: true,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        });
      }

      if (!currentTerm) continue;

      const classes = db.tables.classes.filter(
        (c) => c.schoolId === school.id && c.deletedAt === null
      );
      const classById = new Map(classes.map((c) => [c.id, c]));
      const grades = db.tables.gradeLevels.filter(
        (g) => g.schoolId === school.id && g.deletedAt === null
      );
      const coreSubjects = db.tables.subjects
        .filter((s) => s.schoolId === school.id && s.deletedAt === null && s.status === 'ACTIVE' && !s.isElective)
        .slice(0, 4);

      const schoolStudents = db.tables.students.filter(
        (s) => s.schoolId === school.id && s.deletedAt === null
      );

      schoolStudents.forEach((student, idx) => {
        const hasPlacement = db.tables.placements.some(
          (p) => p.schoolId === school.id && p.studentId === student.id && p.academicYearId === year.id
        );
        if (hasPlacement) return;
        if (student.status !== 'ACTIVE' && student.status !== 'WITHDRAWN') return;

        const legacyEnr = db.tables.studentEnrollments.find(
          (e) => e.schoolId === school.id && e.studentId === student.id && e.academicYearId === year.id
        );
        const matchedGrade =
          (legacyEnr ? classById.get(legacyEnr.classId)?.gradeLevelId : undefined) ??
          grades.find((g) => g.name.toLowerCase() === student.gradeLevel.toLowerCase())?.id ??
          grades[0]?.id ??
          null;
        const matchedClass =
          legacyEnr?.classId ??
          classes.find((c) => c.campusId === student.campusId && c.gradeLevelId === matchedGrade)?.id ??
          null;

        const boardingType: 'DAY' | 'BOARDING' = idx % 3 === 1 ? 'BOARDING' : 'DAY';
        const placementId = generateUuid();
        const isWithdrawn = student.status === 'WITHDRAWN';

        db.insertPlacement({
          id: placementId,
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: student.campusId,
          studentId: student.id,
          academicYearId: year.id,
          gradeLevelId: matchedGrade,
          classId: matchedClass,
          boardingType,
          status: isWithdrawn ? 'CANCELLED' : 'ASSIGNED',
          effectiveFrom: daysAgoIso(35),
          endedAt: isWithdrawn ? daysAgoIso(10) : null,
          notes: isWithdrawn ? 'Cancelled upon student withdrawal' : 'Initial term placement',
          createdBy: bursarOrAdmin?.id ?? null,
          createdAt: daysAgoIso(35),
          updatedAt: daysAgoIso(isWithdrawn ? 10 : 35),
        });

        db.insertStatusAuditLog({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: student.campusId,
          entityType: 'PLACEMENT',
          entityId: placementId,
          fromStatus: null,
          toStatus: 'ASSIGNED',
          reason: 'Academic year placement established',
          changedBy: bursarOrAdmin?.id ?? null,
          metadata: { studentId: student.id, academicYearId: year.id, boardingType },
          changedAt: daysAgoIso(35),
        });

        const hasTermEnr = db.tables.termEnrollments.some(
          (t) => t.schoolId === school.id && t.studentId === student.id && t.termId === currentTerm.id
        );
        if (hasTermEnr) return;

        // Mix of ENROLLED (fully paid), PENDING_FEES (partial or unpaid), and DROPPED (withdrawn)
        const isPartialPending = !isWithdrawn && idx % 3 === 2;
        const termStatus = isWithdrawn ? 'DROPPED' : isPartialPending ? 'PENDING_FEES' : 'ENROLLED';
        const termEnrollmentId = generateUuid();
        const enrolledAt = isWithdrawn ? daysAgoIso(30) : termStatus === 'ENROLLED' ? daysAgoIso(25) : null;
        const droppedAt = isWithdrawn ? daysAgoIso(20) : null;

        db.insertTermEnrollment({
          id: termEnrollmentId,
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: student.campusId,
          studentId: student.id,
          placementId,
          termId: currentTerm.id,
          status: termStatus,
          enrolledAt,
          droppedAt,
          notes: isWithdrawn ? 'Student transferred out mid-term' : null,
          createdAt: daysAgoIso(30),
          updatedAt: daysAgoIso(isWithdrawn ? 20 : 25),
        });

        db.insertStatusAuditLog({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: student.campusId,
          entityType: 'TERM_ENROLLMENT',
          entityId: termEnrollmentId,
          fromStatus: null,
          toStatus: termStatus,
          reason: isWithdrawn
            ? 'Student withdrawn during grace window'
            : termStatus === 'ENROLLED'
              ? 'Term fee clearance completed'
              : 'Awaiting remaining term fee balance',
          changedBy: bursarOrAdmin?.id ?? null,
          metadata: { studentId: student.id, termId: currentTerm.id },
          changedAt: daysAgoIso(isWithdrawn ? 20 : 25),
        });

        for (const subj of coreSubjects) {
          db.insertCourseEnrollment({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            studentId: student.id,
            termEnrollmentId,
            subjectId: subj.id,
            status: isWithdrawn ? 'DROPPED' : 'ENROLLED',
            grade: null,
            createdAt: daysAgoIso(30),
            updatedAt: daysAgoIso(isWithdrawn ? 20 : 25),
          });
        }

        // Seed corresponding invoice + payments / withdrawal credit note
        const lineItems = buildDefaultFeeLineItems(boardingType);
        const originalAmount = lineItems.reduce((sum, l) => sum + l.amount, 0);
        const invoiceId = generateUuid();
        const invNumber = db.generateNextInvoiceNumber(school.id, 'TERM_STANDARD');

        if (termStatus === 'ENROLLED') {
          const rct = db.generateNextReceiptNumber(school.id);
          db.insertInvoice({
            id: invoiceId,
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: student.campusId,
            studentId: student.id,
            termEnrollmentId,
            termId: currentTerm.id,
            invoiceNumber: invNumber,
            invoiceType: 'TERM_STANDARD',
            status: 'PAID',
            originalAmount,
            creditedAmount: 0,
            paidAmount: originalAmount,
            netPayable: originalAmount,
            outstandingBalance: 0,
            lineItems,
            idempotencyKey: `inv:term_enrollment:${termEnrollmentId}:standard`,
            notes: `${currentTerm.name} standard fee invoice (${boardingType.toLowerCase()})`,
            createdAt: daysAgoIso(30),
            updatedAt: daysAgoIso(25),
          });
          db.insertInvoicePayment({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: student.campusId,
            studentId: student.id,
            invoiceId,
            receiptNumber: rct,
            amount: originalAmount,
            method: idx % 2 === 0 ? 'MPESA' : 'BANK_TRANSFER',
            reference: idx % 2 === 0 ? `UBA8K${100 + idx}XY` : `EQB-${202600 + idx}`,
            paidAt: daysAgoIso(25),
            recordedBy: bursarOrAdmin?.id ?? null,
            notes: 'Full term fee settlement',
            createdAt: daysAgoIso(25),
          });
        } else if (termStatus === 'PENDING_FEES') {
          const deposit = 20000;
          const rct = db.generateNextReceiptNumber(school.id);
          db.insertInvoice({
            id: invoiceId,
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: student.campusId,
            studentId: student.id,
            termEnrollmentId,
            termId: currentTerm.id,
            invoiceNumber: invNumber,
            invoiceType: 'TERM_STANDARD',
            status: 'PARTIALLY_PAID',
            originalAmount,
            creditedAmount: 0,
            paidAmount: deposit,
            netPayable: originalAmount,
            outstandingBalance: originalAmount - deposit,
            lineItems,
            idempotencyKey: `inv:term_enrollment:${termEnrollmentId}:standard`,
            notes: `${currentTerm.name} standard fee invoice (${boardingType.toLowerCase()})`,
            createdAt: daysAgoIso(28),
            updatedAt: daysAgoIso(22),
          });
          db.insertInvoicePayment({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: student.campusId,
            studentId: student.id,
            invoiceId,
            receiptNumber: rct,
            amount: deposit,
            method: 'MPESA',
            reference: `UCD4M${200 + idx}PQ`,
            paidAt: daysAgoIso(22),
            recordedBy: bursarOrAdmin?.id ?? null,
            notes: 'Initial term deposit installment',
            createdAt: daysAgoIso(22),
          });
        } else if (isWithdrawn) {
          // 80% credit on pro-ratable + track_specific lines; parent paid full before withdrawal
          const adjLines = lineItems
            .filter((l) => l.behavior !== 'NON_REFUNDABLE')
            .map((l) => ({
              voteHeadId: l.voteHeadId,
              name: l.name,
              creditAmount: Math.round(l.amount * 0.8),
            }));
          const creditedAmount = adjLines.reduce((s, a) => s + a.creditAmount, 0);
          const netPayable = originalAmount - creditedAmount;
          const cnId = generateUuid();
          const cnNumber = db.generateNextCreditNoteNumber(school.id);
          const rct = db.generateNextReceiptNumber(school.id);

          db.insertInvoice({
            id: invoiceId,
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: student.campusId,
            studentId: student.id,
            termEnrollmentId,
            termId: currentTerm.id,
            invoiceNumber: invNumber,
            invoiceType: 'TERM_STANDARD',
            status: 'PAID',
            originalAmount,
            creditedAmount,
            paidAmount: originalAmount,
            netPayable,
            outstandingBalance: 0,
            lineItems,
            idempotencyKey: `inv:term_enrollment:${termEnrollmentId}:standard`,
            notes: `${currentTerm.name} standard fee invoice (${boardingType.toLowerCase()})`,
            createdAt: daysAgoIso(30),
            updatedAt: daysAgoIso(20),
          });
          db.insertInvoicePayment({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: student.campusId,
            studentId: student.id,
            invoiceId,
            receiptNumber: rct,
            amount: originalAmount,
            method: 'BANK_TRANSFER',
            reference: `KCB-${8801 + idx}`,
            paidAt: daysAgoIso(29),
            recordedBy: bursarOrAdmin?.id ?? null,
            notes: 'Advance term settlement',
            createdAt: daysAgoIso(29),
          });
          db.insertCreditNote({
            id: cnId,
            organizationId: school.organizationId,
            schoolId: school.id,
            studentId: student.id,
            invoiceId,
            creditNoteNumber: cnNumber,
            triggerEvent: 'WITHDRAWAL',
            amount: creditedAmount,
            lineAdjustments: adjLines,
            reason: 'Term withdrawal credit (80% tier at week 2)',
            idempotencyKey: `adj:term_enrollment:${termEnrollmentId}:dropped`,
            approvedBy: bursarOrAdmin?.id ?? null,
            createdAt: daysAgoIso(20),
          });
          db.insertStudentCreditBalance({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            studentId: student.id,
            sourceCreditNoteId: cnId,
            availableBalance: creditedAmount,
            disposition: 'REFUND_PENDING',
            notes: `Surplus from withdrawal credit note ${cnNumber}`,
            createdAt: daysAgoIso(20),
            updatedAt: daysAgoIso(20),
          });
        }
      });
    }
  });

  return true;
}
