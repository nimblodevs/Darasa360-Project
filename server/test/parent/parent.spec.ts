import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AuthzContext } from '../../src/common/types/authz-context.ts';
import { ConfigService } from '../../src/config/config.service.ts';
import { generateUuid } from '../../src/core/crypto.ts';
import { DarasaDatabase } from '../../src/core/db.ts';
import { ApiError } from '../../src/core/errors.ts';
import { DomainEventBus } from '../../src/events/domain-event-bus.ts';
import { AssignmentsService } from '../../src/modules/assignments/index.ts';
import { AuditService } from '../../src/modules/audit/index.ts';
import { FinanceInvoicingService, FinanceRepository } from '../../src/modules/finance/index.ts';
import {
  ParentPdfService,
  ParentRepository,
  ParentService,
  ParentWorkerService,
  isNairobiQuietHours,
} from '../../src/modules/parent/index.ts';

const REQ_META = {
  requestId: 'req-parent-test',
  ip: '127.0.0.1',
  userAgent: 'node:test',
};

function makeCtx(input: {
  userId: string;
  organizationId: string;
  schoolId: string;
  roleKeys: string[];
  authorizedCampusIds?: string[];
  scope?: 'ORGANIZATION' | 'SCHOOL' | 'CAMPUS';
  email?: string;
  fullName?: string;
}): AuthzContext {
  const campuses = input.authorizedCampusIds ?? [];
  return {
    userId: input.userId,
    sessionId: `sess-${generateUuid().slice(0, 8)}`,
    email: input.email ?? `${input.roleKeys[0]}@test.local`,
    fullName: input.fullName ?? `Test ${input.roleKeys[0]}`,
    twoFactorEnabled: false,
    isPlatformAdmin: false,
    organizationId: input.organizationId,
    schoolId: input.schoolId,
    campusId: campuses[0] ?? null,
    scope: input.scope ?? (campuses.length > 0 ? 'CAMPUS' : 'SCHOOL'),
    roleKeys: input.roleKeys,
    permissions: [],
    authorizedCampusIds: campuses,
    authorizedSchoolIds: [input.schoolId],
    requestId: `req-${generateUuid().slice(0, 8)}`,
    ip: '127.0.0.1',
    userAgent: 'node:test',
  };
}

function createParentFixture() {
  const db = new DarasaDatabase({ persistPath: null });
  const config = new ConfigService();
  const audit = new AuditService(db);
  const events = new DomainEventBus();
  const financeRepo = new FinanceRepository(db);
  const financeInvoicing = new FinanceInvoicingService(financeRepo);
  const assignments = new AssignmentsService(db, audit);
  const parentRepo = new ParentRepository(db);
  const worker = new ParentWorkerService(parentRepo);
  const pdf = new ParentPdfService(config);
  const parentService = new ParentService(
    parentRepo,
    config,
    audit,
    events,
    worker,
    pdf,
    financeInvoicing
  );

  const now = new Date().toISOString();

  const seedSchool = (suffix: string) => {
    const orgId = generateUuid();
    db.insertOrganization({
      id: orgId,
      name: `Org ${suffix}`,
      slug: `org-${suffix.toLowerCase()}-${generateUuid().slice(0, 6)}`,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const schoolId = generateUuid();
    db.insertSchool({
      id: schoolId,
      organizationId: orgId,
      name: `School ${suffix}`,
      code: `SCH-${suffix}`,
      operatingModel: 'MULTI_CAMPUS',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const campus1Id = generateUuid();
    const campus2Id = generateUuid();
    db.insertCampus({
      id: campus1Id,
      organizationId: orgId,
      schoolId,
      name: `Junior Campus ${suffix}`,
      code: `JC-${suffix}`,
      isDefault: true,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    db.insertCampus({
      id: campus2Id,
      organizationId: orgId,
      schoolId,
      name: `Senior Campus ${suffix}`,
      code: `SC-${suffix}`,
      isDefault: false,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const yearId = generateUuid();
    db.insertAcademicYear({
      id: yearId,
      organizationId: orgId,
      schoolId,
      code: `AY26-${suffix}`,
      name: '2026',
      startDate: '2026-01-05',
      endDate: '2026-11-30',
      status: 'ACTIVE',
      isCurrent: true,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const termId = generateUuid();
    db.insertTerm({
      id: termId,
      organizationId: orgId,
      schoolId,
      academicYearId: yearId,
      code: `T1-${suffix}`,
      name: 'Term 1 2026',
      sequenceOrder: 1,
      startDate: '2026-01-05',
      endDate: '2026-04-10',
      status: 'ACTIVE',
      isCurrent: true,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const grade4Id = generateUuid();
    const grade7Id = generateUuid();
    db.insertGradeLevel({
      id: grade4Id,
      organizationId: orgId,
      schoolId,
      code: `G4-${suffix}`,
      name: 'Grade 4',
      curriculumCode: 'CBE',
      sequenceOrder: 4,
      createdAt: now,
      deletedAt: null,
    });
    db.insertGradeLevel({
      id: grade7Id,
      organizationId: orgId,
      schoolId,
      code: `G7-${suffix}`,
      name: 'Grade 7',
      curriculumCode: 'CBE',
      sequenceOrder: 7,
      createdAt: now,
      deletedAt: null,
    });

    const class1Id = generateUuid();
    db.insertClass({
      id: class1Id,
      organizationId: orgId,
      schoolId,
      campusId: campus1Id,
      gradeLevelId: grade4Id,
      name: 'Grade 4 East',
      streamName: 'East',
      code: `G4E-${suffix}`,
      capacity: 35,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const class2Id = generateUuid();
    db.insertClass({
      id: class2Id,
      organizationId: orgId,
      schoolId,
      campusId: campus2Id,
      gradeLevelId: grade7Id,
      name: 'Grade 7 North',
      streamName: 'North',
      code: `G7N-${suffix}`,
      capacity: 35,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const createUser = (fullName: string, email: string, roleKey = 'parent') => {
      const userId = generateUuid();
      db.insertUser({
        id: userId,
        email,
        fullName,
        passwordHash: 'salt:hash',
        status: 'ACTIVE',
        isPlatformAdmin: false,
        roleKey,
        emailVerified: true,
        emailVerifiedAt: now,
        emailVerificationTokenHash: null,
        emailVerificationExpiresAt: null,
        mustChangePassword: false,
        twoFactorEnabled: false,
        twoFactorSecretEncrypted: null,
        twoFactorRecoveryCodesHash: [],
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      return userId;
    };

    const schoolAdminId = createUser(`Admin ${suffix}`, `admin-${suffix}@test.local`, 'school_admin');
    const campusAdminId = createUser(`Campus Admin ${suffix}`, `cadmin-${suffix}@test.local`, 'campus_admin');
    const teacherId = createUser(`Teacher ${suffix}`, `teacher-${suffix}@test.local`, 'teacher');
    const otherTeacherId = createUser(`Other Teacher ${suffix}`, `oteacher-${suffix}@test.local`, 'teacher');
    const gateUserId = createUser(`Gate Officer ${suffix}`, `gate-${suffix}@test.local`, 'gate_security');

    // Staff profile + class teacher assignment for teacherId -> class1Id
    const teacherStaffId = generateUuid();
    db.insertStaffProfile({
      id: teacherStaffId,
      organizationId: orgId,
      schoolId,
      campusId: campus1Id,
      userId: teacherId,
      staffNumber: `STF-${suffix}-1`,
      fullName: `Teacher ${suffix}`,
      email: `teacher-${suffix}@test.local`,
      phone: '+254700111222',
      department: 'Academics',
      designation: 'Class Teacher',
      employmentType: 'PERMANENT',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    db.insertTeacherAssignment({
      id: generateUuid(),
      organizationId: orgId,
      schoolId,
      campusId: campus1Id,
      staffId: teacherStaffId,
      academicYearId: yearId,
      classId: class1Id,
      subjectId: null,
      roleType: 'CLASS_TEACHER',
      createdAt: now,
      deletedAt: null,
    });

    const createStudent = (opts: {
      firstName: string;
      lastName: string;
      admissionNumber: string;
      campusId: string;
      gradeLevel: string;
      gradeLevelId: string;
      classId: string;
      guardianPhone?: string;
    }) => {
      const stuId = generateUuid();
      db.insertStudent({
        id: stuId,
        organizationId: orgId,
        schoolId,
        campusId: opts.campusId,
        userId: null,
        admissionNumber: opts.admissionNumber,
        firstName: opts.firstName,
        middleName: null,
        lastName: opts.lastName,
        gender: 'FEMALE',
        dateOfBirth: '2014-03-10',
        gradeLevel: opts.gradeLevel,
        stream: 'East',
        boardingPreference: 'DAY',
        status: 'ACTIVE',
        admissionDate: '2026-01-06',
        nationalNemisUpi: null,
        medicalNotes: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      db.insertStudentEnrollment({
        id: generateUuid(),
        organizationId: orgId,
        schoolId,
        campusId: opts.campusId,
        studentId: stuId,
        academicYearId: yearId,
        classId: opts.classId,
        status: 'ENROLLED',
        enrolledAt: now,
        endedAt: null,
        notes: null,
        createdAt: now,
        updatedAt: now,
      });
      if (opts.guardianPhone) {
        const gId = generateUuid();
        db.insertGuardian({
          id: gId,
          organizationId: orgId,
          schoolId,
          userId: null,
          fullName: 'Registered Record Guardian',
          phone: opts.guardianPhone,
          email: null,
          occupation: null,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        });
        db.insertStudentGuardian({
          id: generateUuid(),
          organizationId: orgId,
          schoolId,
          studentId: stuId,
          guardianId: gId,
          relationship: 'MOTHER',
          isPrimary: true,
          isEmergencyContact: true,
          createdAt: now,
          deletedAt: null,
        });
      }
      return stuId;
    };

    return {
      orgId,
      schoolId,
      campus1Id,
      campus2Id,
      yearId,
      termId,
      grade4Id,
      grade7Id,
      class1Id,
      class2Id,
      schoolAdminId,
      campusAdminId,
      teacherId,
      otherTeacherId,
      gateUserId,
      createUser,
      createStudent,
    };
  };

  return { db, parentService, financeRepo, financeInvoicing, assignments, worker, seedSchool };
}

describe('Parent Module — 4-Phase Implementation', () => {
  it('Phase 1: Normalizes Kenyan phones & reuses single parent login across multi-campus siblings', () => {
    const f = createParentFixture();
    const s = f.seedSchool('A');
    const sibling1 = s.createStudent({
      firstName: 'Amani',
      lastName: 'Mwangi',
      admissionNumber: 'ADM-001',
      campusId: s.campus1Id,
      gradeLevel: 'Grade 4',
      gradeLevelId: s.grade4Id,
      classId: s.class1Id,
    });
    const sibling2 = s.createStudent({
      firstName: 'Baraka',
      lastName: 'Mwangi',
      admissionNumber: 'ADM-002',
      campusId: s.campus2Id,
      gradeLevel: 'Grade 7',
      gradeLevelId: s.grade7Id,
      classId: s.class2Id,
    });

    const adminCtx = makeCtx({
      userId: s.schoolAdminId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['school_admin'],
    });

    const first = f.parentService.adminLinkParent(
      adminCtx,
      {
        studentId: sibling1,
        phone: '0722334455',
        fullName: 'Grace Mwangi',
        relationship: 'mother',
        isPrimaryContact: true,
        canViewAcademics: true,
        canViewFinance: true,
        isAuthorizedPickup: true,
        status: 'active',
        preferredLanguage: 'sw',
      },
      REQ_META
    );
    assert.equal(first.reusedExistingAccount, false);
    assert.equal(first.parentUser?.phone, '+254722334455');

    // Second sibling in Campus 2 using +254 format must reuse exact same parentUserId
    const second = f.parentService.adminLinkParent(
      adminCtx,
      {
        studentId: sibling2,
        phone: '+254722334455',
        fullName: 'Grace Mwangi',
        relationship: 'mother',
        isPrimaryContact: false,
        canViewAcademics: true,
        canViewFinance: false,
        isAuthorizedPickup: true,
        status: 'active',
      },
      REQ_META
    );
    assert.equal(second.reusedExistingAccount, true);
    assert.equal(second.link.parentUserId, first.link.parentUserId);

    const parentCtx = makeCtx({
      userId: first.link.parentUserId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['parent'],
    });
    const list = f.parentService.listParentChildren(parentCtx);
    assert.equal(list.children.length, 2);
    assert.equal(list.children.some((c) => c.campusId === s.campus1Id), true);
    assert.equal(list.children.some((c) => c.campusId === s.campus2Id), true);
  });

  it('Phase 1: Claim-child auto-verifies matching phone & queues non-matching phone for Campus Admin', () => {
    const f = createParentFixture();
    const s = f.seedSchool('B');
    const stuAuto = s.createStudent({
      firstName: 'Zuri',
      lastName: 'Ochieng',
      admissionNumber: 'ADM-AUTO',
      campusId: s.campus1Id,
      gradeLevel: 'Grade 4',
      gradeLevelId: s.grade4Id,
      classId: s.class1Id,
      guardianPhone: '+254711223344',
    });
    const stuManual = s.createStudent({
      firstName: 'Neema',
      lastName: 'Ochieng',
      admissionNumber: 'ADM-MAN',
      campusId: s.campus1Id,
      gradeLevel: 'Grade 4',
      gradeLevelId: s.grade4Id,
      classId: s.class1Id,
      guardianPhone: '+254799887766',
    });

    const parentUserId = s.createUser('Beatrice Ochieng', 'beatrice@test.local');
    const parentCtx = makeCtx({
      userId: parentUserId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['parent'],
    });

    const autoRes = f.parentService.claimChild(
      parentCtx,
      { admissionNumber: 'ADM-AUTO', phone: '0711223344', relationship: 'mother' },
      REQ_META
    );
    assert.equal(autoRes.autoVerified, true);
    assert.equal(autoRes.link.status, 'active');

    const pendingRes = f.parentService.claimChild(
      parentCtx,
      { admissionNumber: 'ADM-MAN', phone: '0711223344', relationship: 'guardian' },
      REQ_META
    );
    assert.equal(pendingRes.autoVerified, false);
    assert.equal(pendingRes.link.status, 'pending_verification');

    // Campus Admin approves pending claim
    const campusAdminCtx = makeCtx({
      userId: s.campusAdminId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['campus_admin'],
      authorizedCampusIds: [s.campus1Id],
      scope: 'CAMPUS',
    });
    const approved = f.parentService.updateParentLink(
      campusAdminCtx,
      pendingRes.link.id,
      { status: 'active' },
      REQ_META
    );
    assert.equal(approved.link.status, 'active');

    const children = f.parentService.listParentChildren(parentCtx);
    assert.equal(children.children.length, 2);
    assert.equal(children.children.some((c) => c.id === stuAuto), true);
    assert.equal(children.children.some((c) => c.id === stuManual), true);
  });

  it('Phase 1 & 2: Enforces granular permission flags across Dashboard, Finance, Assignments & Cross-School Isolation', async () => {
    const f = createParentFixture();
    const schoolA = f.seedSchool('ISOLA');
    const schoolB = f.seedSchool('ISOLB');

    const stuA = schoolA.createStudent({
      firstName: 'Kipchoge',
      lastName: 'Mutai',
      admissionNumber: 'ADM-ISO-1',
      campusId: schoolA.campus1Id,
      gradeLevel: 'Grade 4',
      gradeLevelId: schoolA.grade4Id,
      classId: schoolA.class1Id,
    });

    const now = new Date().toISOString();
    f.db.upsertReportCard({
      id: generateUuid(),
      organizationId: schoolA.orgId,
      schoolId: schoolA.schoolId,
      campusId: schoolA.campus1Id,
      studentId: stuA,
      academicYearId: schoolA.yearId,
      academicTermId: schoolA.termId,
      termLabel: 'Term 1 2026',
      curriculumCode: 'CBC',
      overallScore: 84,
      overallGrade: 'EE',
      cbcCompetencySummary: 'Strong CBC inquiry across numeracy and literacy.',
      classTeacherComment: 'Strong CBC inquiry.',
      principalComment: 'Keep it up.',
      subjectResults: [
        {
          subjectId: generateUuid(),
          subjectCode: 'MAT',
          subjectName: 'Mathematics',
          score: 84,
          grade: 'EE',
          cbcLevel: 'Exceeding',
          teacherComment: 'Great',
        },
      ],
      publishedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    const adminA = makeCtx({
      userId: schoolA.schoolAdminId,
      organizationId: schoolA.orgId,
      schoolId: schoolA.schoolId,
      roleKeys: ['school_admin'],
    });

    // Sponsor link: Finance = FALSE, Academics = TRUE, Pickup = FALSE
    const sponsorLink = f.parentService.adminLinkParent(
      adminA,
      {
        studentId: stuA,
        phone: '0733112233',
        fullName: 'Sponsor One',
        relationship: 'sponsor',
        isPrimaryContact: false,
        canViewAcademics: true,
        canViewFinance: false,
        isAuthorizedPickup: false,
        status: 'active',
      },
      REQ_META
    );

    const sponsorCtx = makeCtx({
      userId: sponsorLink.link.parentUserId,
      organizationId: schoolA.orgId,
      schoolId: schoolA.schoolId,
      roleKeys: ['parent'],
    });

    // Dashboard redacts finance when canViewFinance = false
    const dash = await f.parentService.getParentDashboard(sponsorCtx);
    assert.equal(dash.children[0].finance.restricted, true);
    assert.equal(dash.children[0].finance.outstandingBalance, null);
    assert.equal(dash.children[0].academics.restricted, false);

    // Finance endpoint rejects with 403
    assert.throws(
      () => f.financeInvoicing.getParentChildFinanceSummary(sponsorCtx, stuA),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );

    // Pickup endpoint rejects with 403
    assert.throws(
      () => f.parentService.listChildAuthorizedPickups(sponsorCtx, stuA),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );

    // Flip to Finance = TRUE, Academics = FALSE
    f.parentService.updateParentLink(
      adminA,
      sponsorLink.link.id,
      { canViewFinance: true, canViewAcademics: false },
      REQ_META
    );

    const dash2 = await f.parentService.getParentDashboard(sponsorCtx);
    assert.equal(dash2.children[0].academics.restricted, true);
    assert.equal(dash2.children[0].finance.restricted, false);

    // Report cards & Assignments both reject when canViewAcademics = false
    assert.throws(
      () => f.parentService.listChildReportCards(sponsorCtx, stuA),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );
    assert.throws(
      () => f.assignments.listParentChildAssignments(sponsorCtx, stuA, { limit: 50, offset: 0 }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );

    // Restore academics and verify signed PDF generation
    f.parentService.updateParentLink(adminA, sponsorLink.link.id, { canViewAcademics: true }, REQ_META);
    const rcs = f.parentService.listChildReportCards(sponsorCtx, stuA);
    assert.equal(rcs.reportCards.length, 1);
    const pdfRes = f.parentService.downloadChildReportCardPdf(sponsorCtx, stuA, rcs.reportCards[0].id);
    assert.equal(pdfRes.buffer.subarray(0, 5).toString('utf8'), '%PDF-');

    // Cross-tenant admin in School B cannot view School A student at gate or links
    const adminB = makeCtx({
      userId: schoolB.schoolAdminId,
      organizationId: schoolB.orgId,
      schoolId: schoolB.schoolId,
      roleKeys: ['school_admin'],
    });
    assert.throws(
      () => f.parentService.getCampusGateAuthorizedPickups(adminB, stuA),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404
    );
  });

  it('Phase 3: Leave submission alerts teachers & excused attendance update + Gate Pickup deactivation hides person', () => {
    const f = createParentFixture();
    const s = f.seedSchool('P3');
    const stu = s.createStudent({
      firstName: 'Zawadi',
      lastName: 'Njoroge',
      admissionNumber: 'ADM-P3',
      campusId: s.campus1Id,
      gradeLevel: 'Grade 4',
      gradeLevelId: s.grade4Id,
      classId: s.class1Id,
    });

    const adminCtx = makeCtx({
      userId: s.schoolAdminId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['school_admin'],
    });
    const linkRes = f.parentService.adminLinkParent(
      adminCtx,
      {
        studentId: stu,
        phone: '0720555111',
        fullName: 'Daniel Njoroge',
        relationship: 'father',
        isPrimaryContact: true,
        canViewAcademics: true,
        canViewFinance: true,
        isAuthorizedPickup: true,
        status: 'active',
      },
      REQ_META
    );

    const parentCtx = makeCtx({
      userId: linkRes.link.parentUserId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['parent'],
    });

    // Submit 2-day sick leave
    const leaveRes = f.parentService.createLeaveRequest(
      parentCtx,
      stu,
      {
        leaveType: 'sick_leave',
        startDate: '2026-03-10',
        endDate: '2026-03-11',
        reason: 'Recovering from flu with doctor note.',
      },
      REQ_META
    );
    assert.ok(leaveRes.alertsDispatched >= 1);

    // Unassigned teacher gets 403
    const otherTeacherCtx = makeCtx({
      userId: s.otherTeacherId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['teacher'],
      authorizedCampusIds: [s.campus1Id],
      scope: 'CAMPUS',
    });
    assert.throws(
      () =>
        f.parentService.acknowledgeLeaveRequest(
          otherTeacherCtx,
          leaveRes.leaveRequest.id,
          { status: 'approved', markAttendanceExcused: true },
          REQ_META
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );

    // Assigned class teacher approves & marks attendance excused
    const classTeacherCtx = makeCtx({
      userId: s.teacherId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['teacher'],
      authorizedCampusIds: [s.campus1Id],
      scope: 'CAMPUS',
    });
    const ackRes = f.parentService.acknowledgeLeaveRequest(
      classTeacherCtx,
      leaveRes.leaveRequest.id,
      { status: 'approved', reviewNotes: 'Noted.', markAttendanceExcused: true },
      REQ_META
    );
    assert.equal(ackRes.excusedDaysCount, 2);

    const att = f.parentService.getChildAttendance(parentCtx, stu, '2026-03');
    assert.equal(att.summary.excused, 2);

    // Authorized pickups & Gate security verification
    const pickup = f.parentService.createChildAuthorizedPickup(
      parentCtx,
      stu,
      {
        fullName: 'Uncle Peter Kamau',
        relationship: 'Uncle',
        phone: '0711999888',
        nationalId: '28394012',
      },
      REQ_META
    );
    assert.equal(pickup.pickup.nationalIdLast4, '4012');

    const gateCtx = makeCtx({
      userId: s.gateUserId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['gate_security'],
      authorizedCampusIds: [s.campus1Id],
      scope: 'CAMPUS',
    });

    // Gate security sees Uncle Peter
    const gateView1 = f.parentService.getCampusGateAuthorizedPickups(gateCtx, stu);
    assert.equal(gateView1.delegatedPickups.some((p) => p.id === pickup.pickup.id), true);

    // Teacher is forbidden from gate lookup endpoint
    assert.throws(
      () => f.parentService.getCampusGateAuthorizedPickups(classTeacherCtx, stu),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );

    // Parent deactivates Uncle Peter -> immediately excluded from gate view
    f.parentService.updateChildAuthorizedPickup(parentCtx, stu, pickup.pickup.id, { isActive: false });
    const gateView2 = f.parentService.getCampusGateAuthorizedPickups(gateCtx, stu);
    assert.equal(gateView2.delegatedPickups.some((p) => p.id === pickup.pickup.id), false);
  });

  it('Phase 4: Campus/Grade circulars, idempotent digital consent & bilingual EAT quiet-hours digest', () => {
    const f = createParentFixture();
    const s = f.seedSchool('P4');
    const stuGrade4 = s.createStudent({
      firstName: 'Lilian',
      lastName: 'Wambui',
      admissionNumber: 'ADM-G4',
      campusId: s.campus1Id,
      gradeLevel: 'Grade 4',
      gradeLevelId: s.grade4Id,
      classId: s.class1Id,
    });
    const stuGrade7 = s.createStudent({
      firstName: 'Brian',
      lastName: 'Wambui',
      admissionNumber: 'ADM-G7',
      campusId: s.campus2Id,
      gradeLevel: 'Grade 7',
      gradeLevelId: s.grade7Id,
      classId: s.class2Id,
    });

    const adminCtx = makeCtx({
      userId: s.schoolAdminId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['school_admin'],
    });
    const link1 = f.parentService.adminLinkParent(
      adminCtx,
      {
        studentId: stuGrade4,
        phone: '0722888999',
        fullName: 'Eunice Wambui',
        relationship: 'mother',
        isPrimaryContact: true,
        canViewAcademics: true,
        canViewFinance: true,
        isAuthorizedPickup: true,
        status: 'active',
        preferredLanguage: 'sw',
      },
      REQ_META
    );
    f.parentService.adminLinkParent(
      adminCtx,
      {
        studentId: stuGrade7,
        phone: '0722888999',
        fullName: 'Eunice Wambui',
        relationship: 'mother',
        isPrimaryContact: true,
        canViewAcademics: true,
        canViewFinance: true,
        isAuthorizedPickup: true,
        status: 'active',
      },
      REQ_META
    );

    const parentCtx = makeCtx({
      userId: link1.link.parentUserId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['parent'],
    });

    // Target Grade 4 on Campus 1 only
    const createdAnn = f.parentService.createAdminAnnouncement(
      adminCtx,
      {
        campusId: s.campus1Id,
        targetGradeId: s.grade4Id,
        title: 'Grade 4 Museum Trip Consent',
        body: 'Please sign digital consent for Friday museum visit.',
        category: 'trip_consent',
        requiresAcknowledgment: true,
      },
      REQ_META
    );

    const parentAnns = f.parentService.listParentAnnouncements(parentCtx);
    assert.equal(parentAnns.announcements.length, 1);
    assert.equal(parentAnns.announcements[0].childrenStatus.length, 1);
    assert.equal(parentAnns.announcements[0].childrenStatus[0].studentId, stuGrade4);

    // Signing for Grade 7 child (wrong grade) must throw 403
    assert.throws(
      () =>
        f.parentService.acknowledgeAnnouncement(
          parentCtx,
          createdAnn.announcement.id,
          { studentId: stuGrade7, consentGranted: true, signedByName: 'Eunice Wambui' },
          REQ_META
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );

    // Idempotent acknowledgment for Grade 4 child
    f.parentService.acknowledgeAnnouncement(
      parentCtx,
      createdAnn.announcement.id,
      { studentId: stuGrade4, consentGranted: true, signedByName: 'Eunice Wambui' },
      REQ_META
    );
    f.parentService.acknowledgeAnnouncement(
      parentCtx,
      createdAnn.announcement.id,
      { studentId: stuGrade4, consentGranted: false, signedByName: 'Eunice Wambui' },
      REQ_META
    );

    const tracker = f.parentService.getAnnouncementAcknowledgments(adminCtx, createdAnn.announcement.id);
    assert.equal(tracker.acknowledgments.length, 1);
    assert.equal(tracker.acknowledgments[0].consentGranted, false);

    // EAT Quiet hours rule verification (21:00 UTC = 00:00 EAT -> quiet hours)
    assert.equal(isNairobiQuietHours(new Date('2026-03-13T21:00:00.000Z')), true);
    // 14:00 UTC = 17:00 EAT -> daytime
    assert.equal(isNairobiQuietHours(new Date('2026-03-13T14:00:00.000Z')), false);

    // Run digest at 17:00 EAT (daytime) -> sends Kiswahili summary immediately
    const digestDay = f.worker.runWeeklyFamilyDigestForSchool(s.schoolId, {
      now: new Date('2026-03-13T14:00:00.000Z'),
    });
    assert.ok(digestDay.sentCount >= 1);
    assert.equal(digestDay.deferredQuietHoursCount, 0);

    // Run digest during EAT quiet hours on the next day (22:30 EAT = 19:30 UTC) -> deferred
    const digestNight = f.worker.runWeeklyFamilyDigestForSchool(s.schoolId, {
      now: new Date('2026-03-14T19:30:00.000Z'),
    });
    assert.ok(digestNight.deferredQuietHoursCount >= 1);

    const logs = f.parentService.listParentNotifications(parentCtx);
    assert.equal(logs.notifications.some((n) => n.language === 'sw' && n.body.includes('Hujambo')), true);
    assert.equal(logs.notifications.some((n) => n.status === 'deferred_quiet_hours'), true);
  });
});
