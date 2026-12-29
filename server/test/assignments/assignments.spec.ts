import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import { DarasaDatabase } from '../../src/core/db.ts';
import { generateUuid } from '../../src/core/crypto.ts';
import { AuditService } from '../../src/modules/audit/index.ts';
import { AssignmentsService } from '../../src/modules/assignments/index.ts';
import {
  assertDueAtInFuture,
  createAssignmentSchema,
  updateAssignmentSchema,
} from '../../src/modules/assignments/assignments.validation.ts';
import type { RequestAuthContext } from '../../src/common/types/authz-context.ts';
import { ApiError } from '../../src/core/errors.ts';

function futureIso(hoursAhead = 48): string {
  return new Date(Date.now() + hoursAhead * 3_600_000).toISOString();
}

function pastIso(hoursAgo = 48): string {
  return new Date(Date.now() - hoursAgo * 3_600_000).toISOString();
}

function makeFixture() {
  const db = new DarasaDatabase({ persistPath: null });
  const audit = new AuditService(db);
  const service = new AssignmentsService(db, audit);
  const now = new Date().toISOString();

  // Helper to seed an org + school + campuses + year + term + grade + classes + subjects + users
  const seedSchool = (codeSuffix: string) => {
    const orgId = generateUuid();
    db.insertOrganization({
      id: orgId,
      name: `Org ${codeSuffix}`,
      slug: `org-${codeSuffix.toLowerCase()}-${generateUuid().slice(0, 6)}`,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const schoolId = generateUuid();
    db.insertSchool({
      id: schoolId,
      organizationId: orgId,
      name: `School ${codeSuffix}`,
      code: `SCH-${codeSuffix}`,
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
      name: `Campus 1 ${codeSuffix}`,
      code: `C1-${codeSuffix}`,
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
      name: `Campus 2 ${codeSuffix}`,
      code: `C2-${codeSuffix}`,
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
      code: `AY2026-${codeSuffix}`,
      name: `2026 Academic Year`,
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
      code: `T1-${codeSuffix}`,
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

    const gradeId = generateUuid();
    db.insertGradeLevel({
      id: gradeId,
      organizationId: orgId,
      schoolId,
      name: 'Grade 7',
      code: `G7-${codeSuffix}`,
      curriculumCode: 'CBE',
      sequenceOrder: 7,
      createdAt: now,
      deletedAt: null,
    });

    const class1Id = generateUuid();
    const class2Id = generateUuid();
    db.insertClass({
      id: class1Id,
      organizationId: orgId,
      schoolId,
      campusId: campus1Id,
      gradeLevelId: gradeId,
      name: 'Grade 7 East',
      streamName: 'East',
      code: `G7E-${codeSuffix}`,
      capacity: 45,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    db.insertClass({
      id: class2Id,
      organizationId: orgId,
      schoolId,
      campusId: campus2Id,
      gradeLevelId: gradeId,
      name: 'Grade 7 West',
      streamName: 'West',
      code: `G7W-${codeSuffix}`,
      capacity: 45,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const mathId = generateUuid();
    const sciId = generateUuid();
    db.insertSubject({
      id: mathId,
      organizationId: orgId,
      schoolId,
      name: 'Mathematics',
      code: `MAT-${codeSuffix}`,
      curriculumCode: 'CBE',
      syllabusRef: null,
      isElective: false,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    db.insertSubject({
      id: sciId,
      organizationId: orgId,
      schoolId,
      name: 'Integrated Science',
      code: `SCI-${codeSuffix}`,
      curriculumCode: 'CBE',
      syllabusRef: null,
      isElective: false,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const createUser = (label: string, roleKey: string) => {
      const userId = generateUuid();
      db.insertUser({
        id: userId,
        email: `${label.toLowerCase()}-${codeSuffix.toLowerCase()}-${userId.slice(0, 6)}@test.darasa360.local`,
        passwordHash: 'hashed',
        fullName: `${label} ${codeSuffix}`,
        status: 'ACTIVE',
        roleKey,
        emailVerified: true,
        emailVerifiedAt: now,
        emailVerificationTokenHash: null,
        emailVerificationExpiresAt: null,
        twoFactorEnabled: false,
        twoFactorSecretEncrypted: null,
        twoFactorRecoveryCodesHash: [],
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      return userId;
    };

    const schoolAdminUserId = createUser('SchoolAdmin', 'school_admin');
    const campus1AdminUserId = createUser('Campus1Admin', 'campus_admin');
    const campus2AdminUserId = createUser('Campus2Admin', 'campus_admin');
    const teacherUserId = createUser('Teacher', 'teacher');
    const student1UserId = createUser('Student1', 'student');
    const student2UserId = createUser('Student2', 'student');
    const parent1UserId = createUser('Parent1', 'parent');
    const parent2UserId = createUser('Parent2', 'parent');

    // Teacher staff profile assigned ONLY to (class1, math)
    const staffId = generateUuid();
    db.insertStaffProfile({
      id: staffId,
      organizationId: orgId,
      schoolId,
      campusId: campus1Id,
      userId: teacherUserId,
      staffNumber: `STF-${codeSuffix}-001`,
      fullName: `Teacher ${codeSuffix}`,
      email: `teacher-${codeSuffix.toLowerCase()}@test.darasa360.local`,
      phone: null,
      department: 'Mathematics',
      designation: 'Subject Teacher',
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
      staffId,
      academicYearId: yearId,
      classId: class1Id,
      subjectId: mathId,
      roleType: 'SUBJECT_TEACHER',
      createdAt: now,
      deletedAt: null,
    });

    // Two students in class1, one student in class2
    const student1Id = generateUuid();
    const student2Id = generateUuid();
    const student3Id = generateUuid();
    const seedStudent = (
      id: string,
      campusId: string,
      classId: string,
      adm: string,
      userId: string | null,
      status: 'ACTIVE' | 'WITHDRAWN' = 'ACTIVE'
    ) => {
      db.insertStudent({
        id,
        organizationId: orgId,
        schoolId,
        campusId,
        userId,
        admissionNumber: adm,
        firstName: 'Learner',
        middleName: null,
        lastName: adm,
        dateOfBirth: '2013-04-12',
        gender: 'FEMALE',
        gradeLevel: 'Grade 7',
        stream: classId === class1Id ? 'East' : 'West',
        admissionDate: '2026-01-05',
        status,
        nationalNemisUpi: null,
        medicalNotes: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      if (status === 'ACTIVE') {
        db.insertStudentEnrollment({
          id: generateUuid(),
          organizationId: orgId,
          schoolId,
          campusId,
          studentId: id,
          academicYearId: yearId,
          classId,
          status: 'ENROLLED',
          enrolledAt: now,
          endedAt: null,
          notes: null,
          createdAt: now,
          updatedAt: now,
        });
      }
    };

    seedStudent(student1Id, campus1Id, class1Id, `ADM-${codeSuffix}-001`, student1UserId, 'ACTIVE');
    seedStudent(student2Id, campus1Id, class1Id, `ADM-${codeSuffix}-002`, student2UserId, 'ACTIVE');
    seedStudent(student3Id, campus2Id, class2Id, `ADM-${codeSuffix}-003`, null, 'ACTIVE');

    // Link Parent1 -> Student1 ONLY; Parent2 -> unlinked
    const guardian1Id = generateUuid();
    db.insertGuardian({
      id: guardian1Id,
      organizationId: orgId,
      schoolId,
      userId: parent1UserId,
      fullName: `Parent1 ${codeSuffix}`,
      phone: '+254700000001',
      email: `parent1-${codeSuffix.toLowerCase()}@test.darasa360.local`,
      occupation: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    db.insertStudentGuardian({
      id: generateUuid(),
      organizationId: orgId,
      schoolId,
      studentId: student1Id,
      guardianId: guardian1Id,
      relationship: 'MOTHER',
      isPrimary: true,
      isEmergencyContact: true,
      createdAt: now,
      deletedAt: null,
    });

    const makeCtx = (
      userId: string,
      roleKey: string,
      opts?: { campusId?: string | null; authorizedCampusIds?: string[] }
    ): RequestAuthContext => ({
      userId,
      sessionId: generateUuid(),
      email: `${roleKey}@test.local`,
      fullName: roleKey,
      twoFactorEnabled: false,
      organizationId: orgId,
      schoolId,
      campusId: opts?.campusId ?? null,
      scope: opts?.campusId ? 'CAMPUS' : 'SCHOOL',
      roleKeys: [roleKey],
      permissions: [],
      authorizedCampusIds: opts?.authorizedCampusIds ?? (opts?.campusId ? [opts.campusId] : [campus1Id, campus2Id]),
      authorizedSchoolIds: [schoolId],
      requestId: generateUuid(),
      ip: '127.0.0.1',
      userAgent: 'node-test',
    });

    return {
      orgId,
      schoolId,
      campus1Id,
      campus2Id,
      yearId,
      termId,
      class1Id,
      class2Id,
      mathId,
      sciId,
      student1Id,
      student2Id,
      student3Id,
      schoolAdminCtx: makeCtx(schoolAdminUserId, 'school_admin'),
      campus1AdminCtx: makeCtx(campus1AdminUserId, 'campus_admin', { campusId: campus1Id }),
      campus2AdminCtx: makeCtx(campus2AdminUserId, 'campus_admin', { campusId: campus2Id }),
      teacherCtx: makeCtx(teacherUserId, 'teacher', { campusId: campus1Id }),
      student1Ctx: makeCtx(student1UserId, 'student', { campusId: campus1Id }),
      student2Ctx: makeCtx(student2UserId, 'student', { campusId: campus1Id }),
      parent1Ctx: makeCtx(parent1UserId, 'parent'),
      parent2Ctx: makeCtx(parent2UserId, 'parent'),
    };
  };

  const schoolA = seedSchool('A');
  const schoolB = seedSchool('B');
  const meta = (userId: string) => ({
    actorUserId: userId,
    requestId: generateUuid(),
    ip: '127.0.0.1',
    userAgent: 'node-test',
  });

  return { db, service, schoolA, schoolB, meta };
}

describe('Phase 1 Assignments — Zod Validation Rules', () => {
  const baseIds = {
    academicTermId: generateUuid(),
    subjectId: generateUuid(),
    classSectionId: generateUuid(),
    title: 'Fractions Practice Set 1',
    dueAt: futureIso(48),
  };

  test('rejects scored assignment without positive maxScore', () => {
    const missing = createAssignmentSchema.safeParse({
      ...baseIds,
      evaluationMode: 'scored',
    });
    assert.equal(missing.success, false);

    const zero = createAssignmentSchema.safeParse({
      ...baseIds,
      evaluationMode: 'scored',
      maxScore: 0,
    });
    assert.equal(zero.success, false);

    const negative = createAssignmentSchema.safeParse({
      ...baseIds,
      evaluationMode: 'scored',
      maxScore: -5,
    });
    assert.equal(negative.success, false);
  });

  test('rejects scored assignment when rubricJson is provided', () => {
    const parsed = createAssignmentSchema.safeParse({
      ...baseIds,
      evaluationMode: 'scored',
      maxScore: 20,
      rubricJson: [{ code: 'EE', label: 'Exceeding Expectations' }],
    });
    assert.equal(parsed.success, false);
  });

  test('rejects rubric assignment when rubricJson is empty or maxScore is provided', () => {
    const empty = createAssignmentSchema.safeParse({
      ...baseIds,
      evaluationMode: 'rubric',
      rubricJson: [],
    });
    assert.equal(empty.success, false);

    const withScore = createAssignmentSchema.safeParse({
      ...baseIds,
      evaluationMode: 'rubric',
      maxScore: 10,
      rubricJson: [{ code: 'EE', label: 'Exceeding Expectations' }],
    });
    assert.equal(withScore.success, false);

    const duplicateCodes = createAssignmentSchema.safeParse({
      ...baseIds,
      evaluationMode: 'rubric',
      rubricJson: [
        { code: 'EE', label: 'Exceeding' },
        { code: 'ee', label: 'Duplicate' },
      ],
    });
    assert.equal(duplicateCodes.success, false);
  });

  test('rejects none and feedback_only when maxScore or rubricJson is provided', () => {
    for (const mode of ['none', 'feedback_only'] as const) {
      assert.equal(
        createAssignmentSchema.safeParse({ ...baseIds, evaluationMode: mode, maxScore: 15 }).success,
        false
      );
      assert.equal(
        createAssignmentSchema.safeParse({
          ...baseIds,
          evaluationMode: mode,
          rubricJson: [{ code: 'ME', label: 'Meeting Expectations' }],
        }).success,
        false
      );
    }
  });

  test('defaults evaluationMode to none when submissionMode is no_submission', () => {
    const parsed = createAssignmentSchema.parse({
      ...baseIds,
      submissionMode: 'no_submission',
    });
    assert.equal(parsed.evaluationMode, 'none');
    assert.equal(parsed.maxScore, null);
    assert.equal(parsed.rubricJson, null);
  });

  test('accepts valid CBC rubric and scored assignments', () => {
    const rubric = createAssignmentSchema.safeParse({
      ...baseIds,
      category: 'cbc_activity',
      submissionMode: 'physical',
      evaluationMode: 'rubric',
      rubricJson: [
        { code: 'EE', label: 'Exceeding Expectations', order: 1 },
        { code: 'ME', label: 'Meeting Expectations', order: 2 },
        { code: 'AE', label: 'Approaching Expectations', order: 3 },
        { code: 'BE', label: 'Below Expectations', order: 4 },
      ],
    });
    assert.equal(rubric.success, true);

    const scored = createAssignmentSchema.safeParse({
      ...baseIds,
      evaluationMode: 'scored',
      maxScore: 25,
    });
    assert.equal(scored.success, true);
  });

  test('empty update payload is rejected and assertDueAtInFuture validates timestamp', () => {
    assert.equal(updateAssignmentSchema.safeParse({}).success, false);
    assert.equal(assertDueAtInFuture(futureIso(2)), true);
    assert.equal(assertDueAtInFuture(pastIso(2)), false);
  });
});

describe('Phase 1 Assignments — RBAC, Multi-Tenant Isolation & Atomic Publish', () => {
  test('cross-tenant isolation: School A cannot read, update, publish, or close School B assignments', () => {
    const { service, schoolA, schoolB, meta } = makeFixture();
    const input = createAssignmentSchema.parse({
      academicTermId: schoolB.termId,
      subjectId: schoolB.mathId,
      classSectionId: schoolB.class1Id,
      title: 'School B Confidential Task',
      category: 'homework',
      submissionMode: 'digital',
      evaluationMode: 'feedback_only',
      dueAt: futureIso(72),
    });

    const createdInB = service.createAssignment(
      schoolB.schoolAdminCtx,
      input,
      meta(schoolB.schoolAdminCtx.userId)
    );

    assert.throws(
      () => service.getAssignmentById(schoolA.schoolAdminCtx, createdInB.id),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404
    );
    assert.throws(
      () =>
        service.updateAssignment(
          schoolA.schoolAdminCtx,
          createdInB.id,
          { title: 'Tampered' },
          meta(schoolA.schoolAdminCtx.userId)
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404
    );
    assert.throws(
      () =>
        service.publishAssignment(
          schoolA.schoolAdminCtx,
          createdInB.id,
          meta(schoolA.schoolAdminCtx.userId)
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404
    );
    assert.throws(
      () =>
        service.closeAssignment(
          schoolA.schoolAdminCtx,
          createdInB.id,
          meta(schoolA.schoolAdminCtx.userId)
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404
    );

    // School A list never contains School B records
    const listA = service.listAssignments(schoolA.schoolAdminCtx, { limit: 50, offset: 0 });
    assert.equal(listA.total, 0);
  });

  test('campus isolation: campus_admin cannot create, read, or publish assignments in another campus', () => {
    const { service, schoolA, meta } = makeFixture();

    const campus1Assignment = service.createAssignment(
      schoolA.campus1AdminCtx,
      createAssignmentSchema.parse({
        academicTermId: schoolA.termId,
        subjectId: schoolA.mathId,
        classSectionId: schoolA.class1Id,
        title: 'Campus 1 Math Homework',
        dueAt: futureIso(48),
      }),
      meta(schoolA.campus1AdminCtx.userId)
    );

    // Campus 2 admin cannot read Campus 1 assignment
    assert.throws(
      () => service.getAssignmentById(schoolA.campus2AdminCtx, campus1Assignment.id),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );

    // Campus 2 admin cannot create assignment in Campus 1 class
    assert.throws(
      () =>
        service.createAssignment(
          schoolA.campus2AdminCtx,
          createAssignmentSchema.parse({
            academicTermId: schoolA.termId,
            subjectId: schoolA.mathId,
            classSectionId: schoolA.class1Id,
            title: 'Unauthorized Cross-Campus Homework',
            dueAt: futureIso(48),
          }),
          meta(schoolA.campus2AdminCtx.userId)
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );

    // Campus 2 admin list excludes Campus 1 assignments
    const listC2 = service.listAssignments(schoolA.campus2AdminCtx, { limit: 50, offset: 0 });
    assert.equal(listC2.total, 0);

    // Campus 2 admin cannot publish Campus 1 assignment
    assert.throws(
      () =>
        service.publishAssignment(
          schoolA.campus2AdminCtx,
          campus1Assignment.id,
          meta(schoolA.campus2AdminCtx.userId)
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );
  });

  test('teacher guardrail: teacher can create only for assigned (class, subject) pairs', () => {
    const { service, schoolA, meta } = makeFixture();

    // Assigned pair (class1, math) succeeds
    const created = service.createAssignment(
      schoolA.teacherCtx,
      createAssignmentSchema.parse({
        academicTermId: schoolA.termId,
        subjectId: schoolA.mathId,
        classSectionId: schoolA.class1Id,
        title: 'Algebra Exercise 2B',
        category: 'homework',
        submissionMode: 'physical',
        evaluationMode: 'none',
        dueAt: futureIso(48),
      }),
      meta(schoolA.teacherCtx.userId)
    );
    assert.equal(created.status, 'draft');

    // Unassigned subject (class1, science) fails with 403
    assert.throws(
      () =>
        service.createAssignment(
          schoolA.teacherCtx,
          createAssignmentSchema.parse({
            academicTermId: schoolA.termId,
            subjectId: schoolA.sciId,
            classSectionId: schoolA.class1Id,
            title: 'Unassigned Science Task',
            dueAt: futureIso(48),
          }),
          meta(schoolA.teacherCtx.userId)
        ),
      (err: unknown) =>
        err instanceof ApiError &&
        err.statusCode === 403 &&
        err.code === 'FORBIDDEN_TEACHER_ASSIGNMENT'
    );

    // Unassigned class (class2, math) fails with 403
    assert.throws(
      () =>
        service.createAssignment(
          schoolA.teacherCtx,
          createAssignmentSchema.parse({
            academicTermId: schoolA.termId,
            subjectId: schoolA.mathId,
            classSectionId: schoolA.class2Id,
            title: 'Unassigned Stream Task',
            dueAt: futureIso(48),
          }),
          meta(schoolA.teacherCtx.userId)
        ),
      (err: unknown) =>
        err instanceof ApiError &&
        err.statusCode === 403 &&
        err.code === 'FORBIDDEN_TEACHER_ASSIGNMENT'
    );
  });

  test('atomic publish creates pending submissions for active students in class and serves student/parent views', () => {
    const { db, service, schoolA, meta } = makeFixture();

    const draft = service.createAssignment(
      schoolA.teacherCtx,
      createAssignmentSchema.parse({
        academicTermId: schoolA.termId,
        subjectId: schoolA.mathId,
        classSectionId: schoolA.class1Id,
        title: 'Geometry Portfolio Task',
        category: 'cbc_activity',
        submissionMode: 'digital',
        evaluationMode: 'rubric',
        rubricJson: [
          { code: 'EE', label: 'Exceeding Expectations' },
          { code: 'ME', label: 'Meeting Expectations' },
        ],
        dueAt: futureIso(96),
      }),
      meta(schoolA.teacherCtx.userId)
    );

    // Before publishing, student sees 0 assignments
    const beforePublish = service.listStudentAssignments(schoolA.student1Ctx, {
      limit: 50,
      offset: 0,
    });
    assert.equal(beforePublish.total, 0);

    // Publish atomically creates pending submissions for BOTH active students in class1 (not class2)
    const published = service.publishAssignment(
      schoolA.teacherCtx,
      draft.id,
      meta(schoolA.teacherCtx.userId)
    );
    assert.equal(published.assignment.status, 'published');
    assert.ok(published.assignment.publishedAt);
    assert.equal(published.totalEligibleStudents, 2);
    assert.equal(published.submissionsCreated, 2);

    const rows = db.tables.assignmentSubmissions.filter(
      (s) => s.schoolId === schoolA.schoolId && s.assignmentId === draft.id
    );
    assert.equal(rows.length, 2);
    assert.deepEqual(
      rows.map((r) => r.studentId).sort(),
      [schoolA.student1Id, schoolA.student2Id].sort()
    );
    assert.ok(rows.every((r) => r.status === 'pending'));

    // Publishing a second time is rejected as invalid transition
    assert.throws(
      () =>
        service.publishAssignment(
          schoolA.teacherCtx,
          draft.id,
          meta(schoolA.teacherCtx.userId)
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409
    );

    // Student 1 sees published assignment joined with their pending submission
    const studentView = service.listStudentAssignments(schoolA.student1Ctx, {
      limit: 50,
      offset: 0,
    });
    assert.equal(studentView.total, 1);
    assert.equal(studentView.items[0].assignment.id, draft.id);
    assert.equal(studentView.items[0].submission?.status, 'pending');
    assert.equal(studentView.items[0].submission?.studentId, schoolA.student1Id);

    // Linked Parent 1 sees Student 1's assignment (read-only)
    const parent1View = service.listParentChildAssignments(
      schoolA.parent1Ctx,
      schoolA.student1Id,
      { limit: 50, offset: 0 }
    );
    assert.equal(parent1View.total, 1);
    assert.equal(parent1View.items[0].assignment.id, draft.id);
    assert.equal(parent1View.items[0].submission?.status, 'pending');

    // Unlinked Parent 2 gets 403
    assert.throws(
      () =>
        service.listParentChildAssignments(schoolA.parent2Ctx, schoolA.student1Id, {
          limit: 50,
          offset: 0,
        }),
      (err: unknown) =>
        err instanceof ApiError &&
        err.statusCode === 403 &&
        err.code === 'FORBIDDEN_GUARDIAN_LINK'
    );

    // Parent 1 requesting unlinked Student 2 gets 403
    assert.throws(
      () =>
        service.listParentChildAssignments(schoolA.parent1Ctx, schoolA.student2Id, {
          limit: 50,
          offset: 0,
        }),
      (err: unknown) =>
        err instanceof ApiError &&
        err.statusCode === 403 &&
        err.code === 'FORBIDDEN_GUARDIAN_LINK'
    );

    // Student & parent cannot create assignments
    assert.throws(
      () =>
        service.createAssignment(
          schoolA.student1Ctx,
          createAssignmentSchema.parse({
            academicTermId: schoolA.termId,
            subjectId: schoolA.mathId,
            classSectionId: schoolA.class1Id,
            title: 'Student Attempt',
            dueAt: futureIso(48),
          }),
          meta(schoolA.student1Ctx.userId)
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );

    // Closing assignment removes it from published student list
    const closed = service.closeAssignment(
      schoolA.teacherCtx,
      draft.id,
      meta(schoolA.teacherCtx.userId)
    );
    assert.equal(closed.status, 'closed');
    const afterClose = service.listStudentAssignments(schoolA.student1Ctx, {
      limit: 50,
      offset: 0,
    });
    assert.equal(afterClose.total, 0);
  });

  test('publish rejects past dueAt and keeps assignment in draft with zero submissions', () => {
    const { db, service, schoolA, meta } = makeFixture();
    const draft = service.createAssignment(
      schoolA.teacherCtx,
      createAssignmentSchema.parse({
        academicTermId: schoolA.termId,
        subjectId: schoolA.mathId,
        classSectionId: schoolA.class1Id,
        title: 'Past Due Draft',
        dueAt: pastIso(24),
      }),
      meta(schoolA.teacherCtx.userId)
    );

    assert.throws(
      () =>
        service.publishAssignment(
          schoolA.teacherCtx,
          draft.id,
          meta(schoolA.teacherCtx.userId)
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400
    );

    const stored = service.getAssignmentById(schoolA.teacherCtx, draft.id);
    assert.equal(stored.status, 'draft');
    assert.equal(
      db.tables.assignmentSubmissions.filter((s) => s.assignmentId === draft.id).length,
      0
    );
  });
});
