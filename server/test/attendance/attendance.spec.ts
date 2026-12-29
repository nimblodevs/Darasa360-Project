import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AuthzContext } from '../../src/common/types/authz-context.ts';
import { ConfigService } from '../../src/config/config.service.ts';
import { generateUuid } from '../../src/core/crypto.ts';
import { DarasaDatabase } from '../../src/core/db.ts';
import { ApiError } from '../../src/core/errors.ts';
import { DomainEventBus } from '../../src/events/domain-event-bus.ts';
import {
  AttendanceAlertsWorker,
  AttendanceRepository,
  AttendanceService,
} from '../../src/modules/attendance/index.ts';
import { AuditService } from '../../src/modules/audit/index.ts';
import { FinanceInvoicingService, FinanceRepository } from '../../src/modules/finance/index.ts';
import {
  ParentPdfService,
  ParentRepository,
  ParentService,
  ParentWorkerService,
} from '../../src/modules/parent/index.ts';

const REQ_META = {
  requestId: 'req-attendance-test',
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

function createAttendanceFixture() {
  const db = new DarasaDatabase({ persistPath: null });
  const config = new ConfigService();
  const audit = new AuditService(db);
  const events = new DomainEventBus();
  const financeRepo = new FinanceRepository(db);
  const financeInvoicing = new FinanceInvoicingService(financeRepo);
  const parentRepo = new ParentRepository(db);
  const parentWorker = new ParentWorkerService(parentRepo);
  const parentPdf = new ParentPdfService(config);
  const parentService = new ParentService(
    parentRepo,
    config,
    audit,
    events,
    parentWorker,
    parentPdf,
    financeInvoicing
  );

  const attendanceRepo = new AttendanceRepository(db);
  const attendanceWorker = new AttendanceAlertsWorker(attendanceRepo);
  const attendanceService = new AttendanceService(attendanceRepo, attendanceWorker, audit);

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
      academicYearId: yearId,
      gradeLevelId: grade4Id,
      name: 'Grade 4 East',
      stream: 'East',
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
      academicYearId: yearId,
      gradeLevelId: grade7Id,
      name: 'Grade 7 North',
      stream: 'North',
      streamName: 'North',
      code: `G7N-${suffix}`,
      capacity: 35,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const createUser = (fullName: string, email: string, roleKey = 'teacher') => {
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

    const assignMembership = (
      userId: string,
      roleKey: string,
      scope: 'SCHOOL' | 'CAMPUS',
      campusId?: string
    ) => {
      const role = db.tables.roles.find((r) => r.key === roleKey);
      assert.ok(role, `Missing role ${roleKey}`);
      const membershipId = generateUuid();
      db.insertSchoolMembership({
        id: membershipId,
        organizationId: orgId,
        schoolId,
        userId,
        scope,
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      db.insertMembershipRole({
        id: generateUuid(),
        schoolMembershipId: membershipId,
        roleId: role.id,
        createdAt: now,
      });
      if (campusId) {
        db.insertCampusMembership({
          id: generateUuid(),
          organizationId: orgId,
          schoolId,
          schoolMembershipId: membershipId,
          campusId,
          createdAt: now,
          deletedAt: null,
        });
      }
    };

    const schoolAdminId = createUser(`Admin ${suffix}`, `admin-${suffix}@test.local`, 'school_admin');
    const campusAdminId = createUser(`Campus Admin ${suffix}`, `cadmin-${suffix}@test.local`, 'campus_admin');
    const teacherId = createUser(`Teacher ${suffix}`, `teacher-${suffix}@test.local`, 'teacher');
    const otherTeacherId = createUser(`Other Teacher ${suffix}`, `oteacher-${suffix}@test.local`, 'teacher');
    const gateUserId = createUser(`Gate Officer ${suffix}`, `gate-${suffix}@test.local`, 'gate_security');
    const nurseUserId = createUser(`School Nurse ${suffix}`, `nurse-${suffix}@test.local`, 'nurse');

    assignMembership(schoolAdminId, 'school_admin', 'SCHOOL');
    assignMembership(campusAdminId, 'campus_admin', 'CAMPUS', campus1Id);
    assignMembership(teacherId, 'teacher', 'CAMPUS', campus1Id);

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
      classId: string;
      userId?: string | null;
      guardianPhone?: string;
    }) => {
      const stuId = generateUuid();
      db.insertStudent({
        id: stuId,
        organizationId: orgId,
        schoolId,
        campusId: opts.campusId,
        userId: opts.userId ?? null,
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
          fullName: `Guardian of ${opts.firstName}`,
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
      class1Id,
      class2Id,
      schoolAdminId,
      campusAdminId,
      teacherId,
      otherTeacherId,
      gateUserId,
      nurseUserId,
      createUser,
      createStudent,
    };
  };

  return {
    db,
    parentService,
    attendanceRepo,
    attendanceWorker,
    attendanceService,
    seedSchool,
  };
}

describe('Attendance Module — End-to-End Phases 1 to 4', () => {
  it('Phase 1: Settings RBAC, campus calendar exceptions, approved leave auto-excuse, idempotency, and edit-lock override', () => {
    const { db, parentService, attendanceService, seedSchool } = createAttendanceFixture();
    const s = seedSchool('P1');

    const schoolAdminCtx = makeCtx({
      userId: s.schoolAdminId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['school_admin'],
    });
    const campusAdminCtx = makeCtx({
      userId: s.campusAdminId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['campus_admin'],
      authorizedCampusIds: [s.campus1Id],
      scope: 'CAMPUS',
    });
    const teacherCtx = makeCtx({
      userId: s.teacherId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['teacher'],
      authorizedCampusIds: [s.campus1Id],
      scope: 'CAMPUS',
    });
    const otherTeacherCtx = makeCtx({
      userId: s.otherTeacherId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['teacher'],
      authorizedCampusIds: [s.campus1Id],
      scope: 'CAMPUS',
    });

    // Settings read/write RBAC
    const initialSettings = attendanceService.getSettings(teacherCtx).settings;
    assert.equal(initialSettings.attendanceMode, 'morning_afternoon');
    assert.equal(initialSettings.lockEditsAfterHours, 24);

    assert.throws(
      () => attendanceService.updateSettings(teacherCtx, { lockEditsAfterHours: 48 }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );

    const updated = attendanceService.updateSettings(
      schoolAdminCtx,
      { lockEditsAfterHours: 12, morningCutoffTime: '08:15' },
      REQ_META
    ).settings;
    assert.equal(updated.lockEditsAfterHours, 12);
    assert.equal(updated.morningCutoffTime, '08:15');

    // Campus admin can create exception only for assigned campus
    assert.throws(
      () =>
        attendanceService.createCalendarException(campusAdminCtx, {
          campusId: null,
          exceptionDate: '2026-03-20',
          title: 'School Wide Attempt',
          isInstructionalDay: false,
        }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );
    const ex = attendanceService.createCalendarException(
      campusAdminCtx,
      {
        campusId: s.campus1Id,
        exceptionDate: '2026-03-20',
        title: 'Junior Campus Sports Day',
        isInstructionalDay: false,
      },
      REQ_META
    ).exception;
    assert.equal(ex.campusId, s.campus1Id);

    // Prepare roster auto-fills approved Parent Leave Request as 'excused'
    const stuExcusedId = s.createStudent({
      firstName: 'Wanjiru',
      lastName: 'Njoroge',
      admissionNumber: 'ADM-P1-01',
      campusId: s.campus1Id,
      gradeLevel: 'Grade 4',
      classId: s.class1Id,
    });
    const stuPresentId = s.createStudent({
      firstName: 'Brian',
      lastName: 'Ochieng',
      admissionNumber: 'ADM-P1-02',
      campusId: s.campus1Id,
      gradeLevel: 'Grade 4',
      classId: s.class1Id,
    });

    const parentUserId = s.createUser('Grace Njoroge', 'parent-p1@test.local', 'parent');
    parentService.adminLinkParent(
      schoolAdminCtx,
      {
        phone: '0712345601',
        fullName: 'Grace Njoroge',
        studentId: stuExcusedId,
        relationship: 'mother',
        isPrimaryContact: true,
        canViewAcademics: true,
        canViewFinance: true,
        isAuthorizedPickup: true,
        status: 'active',
      },
      REQ_META
    );
    const linkedParentId =
      db.tables.parentStudentLinks.find((l) => l.studentId === stuExcusedId)?.parentUserId ??
      parentUserId;
    const parentCtx = makeCtx({
      userId: linkedParentId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['parent'],
    });
    const leaveReq = parentService.createLeaveRequest(
      parentCtx,
      stuExcusedId,
      {
        leaveType: 'medical',
        startDate: '2026-03-10',
        endDate: '2026-03-12',
        reason: 'Dental clinic follow-up',
      },
      REQ_META
    ).leaveRequest;
    parentService.acknowledgeLeaveRequest(
      schoolAdminCtx,
      leaveReq.id,
      { status: 'approved', reviewNotes: 'Cleared by matron' },
      REQ_META
    );

    // Unassigned teacher rejected
    assert.throws(
      () =>
        attendanceService.prepareSession(otherTeacherCtx, {
          classSectionId: s.class1Id,
          sessionDate: '2026-03-11',
          sessionType: 'morning',
          periodNumber: 0,
        }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );

    const prepared = attendanceService.prepareSession(teacherCtx, {
      classSectionId: s.class1Id,
      sessionDate: '2026-03-11',
      sessionType: 'morning',
      periodNumber: 0,
    });
    const excusedRow = prepared.roster.find((r) => r.studentId === stuExcusedId);
    const presentRow = prepared.roster.find((r) => r.studentId === stuPresentId);
    assert.equal(excusedRow?.status, 'excused');
    assert.equal(excusedRow?.leaveRequestId, leaveReq.id);
    assert.equal(presentRow?.status, 'present');

    // Idempotent double submit
    const submitInput = {
      records: [
        { studentId: stuExcusedId, status: 'excused' as const, leaveRequestId: leaveReq.id },
        { studentId: stuPresentId, status: 'absent' as const, remarks: 'Not in class' },
      ],
    };
    const firstSubmit = attendanceService.submitSession(
      teacherCtx,
      prepared.session.id,
      submitInput,
      REQ_META
    );
    assert.equal(firstSubmit.session.status, 'submitted');
    assert.equal(firstSubmit.records.length, 2);

    const secondSubmit = attendanceService.submitSession(
      teacherCtx,
      prepared.session.id,
      submitInput,
      REQ_META
    );
    assert.equal(secondSubmit.session.id, firstSubmit.session.id);
    assert.equal(
      db.tables.attendanceRecords.filter((r) => r.sessionId === firstSubmit.session.id).length,
      2
    );

    // Lock window expiry -> 403 for teacher, mandatory reason override for admin
    db.updateAttendanceSession(firstSubmit.session.id, s.schoolId, {
      submittedAt: new Date(Date.now() - 25 * 3_600_000).toISOString(),
    });

    assert.throws(
      () =>
        attendanceService.submitSession(
          teacherCtx,
          firstSubmit.session.id,
          { records: [{ studentId: stuPresentId, status: 'present' }] },
          REQ_META
        ),
      (err: unknown) => err instanceof ApiError && err.code === 'ATTENDANCE_SESSION_LOCKED' && err.statusCode === 403
    );

    assert.throws(
      () =>
        attendanceService.submitSession(
          schoolAdminCtx,
          firstSubmit.session.id,
          { records: [{ studentId: stuPresentId, status: 'present' }] },
          REQ_META
        ),
      (err: unknown) => err instanceof ApiError && err.code === 'OVERRIDE_REASON_REQUIRED' && err.statusCode === 400
    );

    const overrideSubmit = attendanceService.submitSession(
      schoolAdminCtx,
      firstSubmit.session.id,
      {
        records: [{ studentId: stuPresentId, status: 'present' }],
        overrideReason: 'Parent provided physical admission slip retroactively',
      },
      REQ_META
    );
    assert.equal(overrideSubmit.records[0]?.status, 'present');

    const logs = attendanceService.listAuditLogs(schoolAdminCtx, { sessionId: firstSubmit.session.id }).auditLogs;
    assert.ok(logs.some((l) => l.action === 'ADMIN_OVERRIDE' && l.reason?.includes('retroactively')));
  });

  it('Phase 2: Instant safety alerts w/ deduplication, Gate late check-in, Nurse welfare checkout, Parent & Student read-only views', () => {
    const { db, parentService, attendanceService, seedSchool } = createAttendanceFixture();
    const s = seedSchool('P2');

    const schoolAdminCtx = makeCtx({
      userId: s.schoolAdminId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['school_admin'],
    });
    const teacherCtx = makeCtx({
      userId: s.teacherId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['teacher'],
      authorizedCampusIds: [s.campus1Id],
      scope: 'CAMPUS',
    });
    const gateCtx = makeCtx({
      userId: s.gateUserId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['gate_security'],
      authorizedCampusIds: [s.campus1Id],
      scope: 'CAMPUS',
    });
    const nurseCtx = makeCtx({
      userId: s.nurseUserId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['nurse'],
      authorizedCampusIds: [s.campus1Id],
      scope: 'CAMPUS',
    });

    const studentUserId = s.createUser('Amani Student', 'amani.stu@test.local', 'student');
    const stuAbsentId = s.createStudent({
      firstName: 'Amani',
      lastName: 'Otieno',
      admissionNumber: 'ADM-P2-01',
      campusId: s.campus1Id,
      gradeLevel: 'Grade 4',
      classId: s.class1Id,
      userId: studentUserId,
    });
    const stuCampus2Id = s.createStudent({
      firstName: 'Kiprop',
      lastName: 'Mutai',
      admissionNumber: 'ADM-P2-02',
      campusId: s.campus2Id,
      gradeLevel: 'Grade 7',
      classId: s.class2Id,
    });

    const linkRes = parentService.adminLinkParent(
      schoolAdminCtx,
      {
        phone: '0722900111',
        fullName: 'Peter Otieno',
        studentId: stuAbsentId,
        relationship: 'father',
        isPrimaryContact: true,
        canViewAcademics: true,
        canViewFinance: true,
        isAuthorizedPickup: true,
        status: 'active',
        preferredLanguage: 'sw',
      },
      REQ_META
    );
    const parentUserId = linkRes.link.parentUserId;
    const parentCtx = makeCtx({
      userId: parentUserId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['parent'],
    });

    // Configure parent preferred language Swahili to verify localized safety alert
    parentService.updateParentProfile(parentCtx, {
      preferredLanguage: 'sw',
      notificationPreferences: { sms: true, push: true, email: false, quietHours: false },
    });

    const prep = attendanceService.prepareSession(teacherCtx, {
      classSectionId: s.class1Id,
      sessionDate: '2026-03-11',
      sessionType: 'morning',
      periodNumber: 0,
    });
    const sub1 = attendanceService.submitSession(
      teacherCtx,
      prep.session.id,
      {
        records: [{ studentId: stuAbsentId, status: 'absent', remarks: 'Not at desk' }],
      },
      REQ_META
    );

    assert.equal(sub1.alertSummary.dispatchedCount, 2); // SMS + Push
    const initialLogs = db.tables.parentNotificationLogs.filter(
      (n) => n.recipientUserId === parentUserId && n.notificationType === 'attendance_absent'
    );
    assert.equal(initialLogs.length, 2);
    assert.ok(initialLogs[0]?.body.includes('KUTOKUWEPO'));

    // Re-submit edit within lock window -> parentNotifiedAt prevents duplicate alerts
    const sub2 = attendanceService.submitSession(
      teacherCtx,
      prep.session.id,
      {
        records: [{ studentId: stuAbsentId, status: 'absent', remarks: 'Updated remark only' }],
      },
      REQ_META
    );
    assert.equal(sub2.alertSummary.dispatchedCount, 0);
    assert.equal(sub2.alertSummary.skippedAlreadyNotifiedCount, 1);

    // Gate Late Arrival: absent -> late + Safe Arrival SMS
    const gateLate = attendanceService.recordGateLateArrival(
      gateCtx,
      {
        studentId: stuAbsentId,
        sessionDate: '2026-03-11',
        arrivalTime: '08:47',
        remarks: 'Matatu delay on Waiyaki Way',
      },
      REQ_META
    );
    assert.equal(gateLate.previousStatus, 'absent');
    assert.equal(gateLate.record.status, 'late');
    assert.equal(gateLate.record.arrivalTime, '08:47');
    assert.equal(gateLate.safeArrivalAlertsSent, 1);

    // Gate Officer scoped to Campus 1 cannot operate on Campus 2 student
    assert.throws(
      () =>
        attendanceService.recordGateLateArrival(gateCtx, {
          studentId: stuCampus2Id,
          sessionDate: '2026-03-11',
          arrivalTime: '08:50',
        }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );

    // Nurse checks student into Sick Bay on next day
    const sickBayRes = attendanceService.recordGateCheckout(
      nurseCtx,
      {
        studentId: stuAbsentId,
        sessionDate: '2026-03-12',
        status: 'sick_bay',
        remarks: 'Mild fever, resting in infirmary',
      },
      REQ_META
    );
    assert.equal(sickBayRes.record.status, 'sick_bay');
    assert.equal(sickBayRes.alertsSent, 1);

    // Student read-only calendar
    const studentCtx = makeCtx({
      userId: studentUserId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['student'],
    });
    const ownCal = attendanceService.getStudentOwnAttendance(studentCtx, '2026-03');
    assert.equal(ownCal.summary.late, 1);
    assert.equal(ownCal.summary.sickBay, 1);
    assert.equal(ownCal.records.find((r) => r.attendanceDate === '2026-03-11')?.arrivalTime, '08:47');

    // Non-student blocked from student self endpoint
    assert.throws(
      () => attendanceService.getStudentOwnAttendance(teacherCtx, '2026-03'),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );

    // Parent child attendance respects canViewAcademics flag
    const parentCal = parentService.getChildAttendance(parentCtx, stuAbsentId, '2026-03');
    assert.equal(parentCal.summary.late, 1);
    assert.equal(parentCal.summary.sickBay, 1);

    parentService.updateParentLink(
      schoolAdminCtx,
      linkRes.link.id,
      { canViewAcademics: false },
      REQ_META
    );
    assert.throws(
      () => parentService.getChildAttendance(parentCtx, stuAbsentId, '2026-03'),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );
  });

  it('Phase 3: Daily Campus Monitor scoping and Morning Cutoff Escalation Worker skipping weekends & holidays', () => {
    const { db, attendanceWorker, attendanceService, seedSchool } = createAttendanceFixture();
    const s = seedSchool('P3');

    const schoolAdminCtx = makeCtx({
      userId: s.schoolAdminId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['school_admin'],
    });
    const campusAdminCtx = makeCtx({
      userId: s.campusAdminId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['campus_admin'],
      authorizedCampusIds: [s.campus1Id],
      scope: 'CAMPUS',
    });
    const teacherCtx = makeCtx({
      userId: s.teacherId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['teacher'],
      authorizedCampusIds: [s.campus1Id],
      scope: 'CAMPUS',
    });

    const stu1 = s.createStudent({
      firstName: 'Faith',
      lastName: 'Kamau',
      admissionNumber: 'ADM-P3-01',
      campusId: s.campus1Id,
      gradeLevel: 'Grade 4',
      classId: s.class1Id,
    });
    s.createStudent({
      firstName: 'Kevin',
      lastName: 'Mwangi',
      admissionNumber: 'ADM-P3-02',
      campusId: s.campus2Id,
      gradeLevel: 'Grade 7',
      classId: s.class2Id,
    });

    // Submit Class 1 on Wednesday 2026-03-11, leave Class 2 unsubmitted
    const prep = attendanceService.prepareSession(teacherCtx, {
      classSectionId: s.class1Id,
      sessionDate: '2026-03-11',
      sessionType: 'morning',
      periodNumber: 0,
    });
    attendanceService.submitSession(
      teacherCtx,
      prep.session.id,
      { records: [{ studentId: stu1, status: 'present' }] },
      REQ_META
    );

    // School Admin sees both campuses (1/2 submitted = 50%)
    const schoolMonitor = attendanceService.getDailyMonitor(schoolAdminCtx, {
      date: '2026-03-11',
      sessionType: 'morning',
    });
    assert.equal(schoolMonitor.summary.totalClasses, 2);
    assert.equal(schoolMonitor.summary.submittedClasses, 1);
    assert.equal(schoolMonitor.summary.notStartedClasses, 1);
    assert.equal(schoolMonitor.summary.completionPct, 50);

    // Campus 1 Admin sees only Campus 1 (1/1 = 100%) and gets 403 querying Campus 2
    const campusMonitor = attendanceService.getDailyMonitor(campusAdminCtx, {
      date: '2026-03-11',
      sessionType: 'morning',
    });
    assert.equal(campusMonitor.summary.totalClasses, 1);
    assert.equal(campusMonitor.rows[0]?.campusId, s.campus1Id);
    assert.throws(
      () =>
        attendanceService.getDailyMonitor(campusAdminCtx, {
          date: '2026-03-11',
          sessionType: 'morning',
          campusId: s.campus2Id,
        }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );

    // Cutoff Escalation: Weekend (Saturday 2026-03-14) skipped
    const weekendRes = attendanceWorker.dispatchMorningCutoffEscalationForSchool({
      schoolId: s.schoolId,
      date: '2026-03-14',
      forceIgnoreTime: true,
    });
    assert.equal(weekendRes.skippedReason, 'weekend');

    // Non-instructional holiday skipped
    attendanceService.createCalendarException(
      schoolAdminCtx,
      {
        campusId: null,
        exceptionDate: '2026-06-01',
        title: 'Madaraka Day',
        isInstructionalDay: false,
      },
      REQ_META
    );
    const holidayRes = attendanceWorker.dispatchMorningCutoffEscalationForSchool({
      schoolId: s.schoolId,
      date: '2026-06-01',
      forceIgnoreTime: true,
    });
    assert.equal(holidayRes.skippedReason, 'non_instructional_day:Madaraka Day');

    // Before cutoff + 15m EAT (08:40 EAT on 2026-03-12 vs 08:30+15m = 08:45 EAT) skipped
    const beforeRes = attendanceWorker.dispatchMorningCutoffEscalationForSchool({
      schoolId: s.schoolId,
      date: '2026-03-12',
      now: new Date('2026-03-12T08:40:00+03:00'),
      forceIgnoreTime: false,
    });
    assert.equal(beforeRes.skippedReason, 'before_cutoff_window');

    // Past cutoff + 15m EAT (08:50 EAT on 2026-03-12) escalates missing registers to Teacher + Admins
    const escalated = attendanceWorker.dispatchMorningCutoffEscalationForSchool({
      schoolId: s.schoolId,
      date: '2026-03-12',
      now: new Date('2026-03-12T08:50:00+03:00'),
      forceIgnoreTime: false,
    });
    assert.equal(escalated.skippedReason, null);
    assert.equal(escalated.missingClassCount, 2);
    assert.ok(escalated.notificationsSent >= 2);
    assert.ok(
      db.tables.parentNotificationLogs.some(
        (n) =>
          n.notificationType === 'attendance_cutoff_escalation' &&
          n.recipientUserId === s.teacherId
      )
    );
  });

  it('Phase 4: Chronic absenteeism detection (rate & consecutive streak) + holiday-excluding CSV export with formula escaping', () => {
    const { attendanceService, seedSchool } = createAttendanceFixture();
    const s = seedSchool('P4');

    const schoolAdminCtx = makeCtx({
      userId: s.schoolAdminId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['school_admin'],
    });
    const teacherCtx = makeCtx({
      userId: s.teacherId,
      organizationId: s.orgId,
      schoolId: s.schoolId,
      roleKeys: ['teacher'],
      authorizedCampusIds: [s.campus1Id],
      scope: 'CAMPUS',
    });

    const chronicStuId = s.createStudent({
      firstName: '=SUM(1+1)',
      lastName: 'Kipchoge',
      admissionNumber: '+254-CHRONIC-01',
      campusId: s.campus1Id,
      gradeLevel: 'Grade 4',
      classId: s.class1Id,
      guardianPhone: '+254712345678',
    });
    const healthyStuId = s.createStudent({
      firstName: 'Mercy',
      lastName: 'Wambui',
      admissionNumber: 'ADM-P4-02',
      campusId: s.campus1Id,
      gradeLevel: 'Grade 4',
      classId: s.class1Id,
      guardianPhone: '+254798765432',
    });

    // Mark 2026-03-11 as a non-instructional holiday so even if a session exists on that day it is excluded from Days Open
    attendanceService.createCalendarException(
      schoolAdminCtx,
      {
        campusId: null,
        exceptionDate: '2026-03-11',
        title: 'Mid-Term Break',
        isInstructionalDay: false,
      },
      REQ_META
    );

    const days: Array<{ date: string; chronicStatus: 'present' | 'absent'; healthyStatus: 'present' | 'absent' }> = [
      { date: '2026-03-09', chronicStatus: 'present', healthyStatus: 'present' },
      { date: '2026-03-10', chronicStatus: 'absent', healthyStatus: 'present' },
      { date: '2026-03-11', chronicStatus: 'absent', healthyStatus: 'absent' }, // holiday - must be excluded
      { date: '2026-03-12', chronicStatus: 'absent', healthyStatus: 'present' },
      { date: '2026-03-13', chronicStatus: 'absent', healthyStatus: 'present' },
    ];

    for (const day of days) {
      const prep = attendanceService.prepareSession(teacherCtx, {
        classSectionId: s.class1Id,
        sessionDate: day.date,
        sessionType: 'morning',
        periodNumber: 0,
      });
      attendanceService.submitSession(
        teacherCtx,
        prep.session.id,
        {
          records: [
            { studentId: chronicStuId, status: day.chronicStatus },
            { studentId: healthyStuId, status: day.healthyStatus },
          ],
        },
        REQ_META
      );
    }

    const overview = attendanceService.getAnalyticsOverview(schoolAdminCtx, {});
    assert.equal(overview.openSessionDaysCount, 4); // 5 sessions minus 1 Mid-Term Break
    assert.equal(overview.chronicFlaggedCount, 1);

    const chronic = attendanceService.getChronicAbsenteeismList(schoolAdminCtx, {});
    assert.equal(chronic.count, 1);
    const flagged = chronic.students[0];
    assert.equal(flagged?.studentId, chronicStuId);
    assert.equal(flagged?.daysOpen, 4);
    assert.equal(flagged?.absent, 3);
    assert.equal(flagged?.attendanceRate, 25);
    assert.equal(flagged?.maxConsecutiveAbsent, 3);
    assert.equal(flagged?.guardianContacts[0]?.phone, '+254712345678');

    const csv = Array.from(attendanceService.generateTermRegisterCsvChunks(schoolAdminCtx, {})).join('');
    assert.ok(csv.startsWith('\uFEFFAdmission Number,Student Name'));
    assert.ok(csv.includes("'+254-CHRONIC-01")); // Formula injection escaped
    assert.ok(csv.includes("'=SUM(1+1) Kipchoge"));
    assert.ok(csv.includes('"4","1","3","0","0","0","0","25%"')); // Days Open = 4 excluding Mid-Term Break
  });
});
