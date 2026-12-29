import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ConfigService } from '../../src/config/config.service.ts';
import { DarasaDatabase } from '../../src/core/db.ts';
import { generateUuid } from '../../src/core/crypto.ts';
import { ApiError } from '../../src/core/errors.ts';
import type { AuthzContext } from '../../src/common/types/authz-context.ts';
import { AuditService } from '../../src/modules/audit/index.ts';
import { FinanceInvoicingService, FinanceRepository } from '../../src/modules/finance/index.ts';
import {
  BulkReportPdfWorker,
  ExamsRepository,
  ExamsService,
  ReportCardPdfService,
  ReportCardStorageService,
} from '../../src/modules/exams/index.ts';

function makeMarksFixture() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'darasa-exam-marks-test-'));
  const config = new ConfigService({
    NODE_ENV: 'test',
    DATA_DIR: tmpDir,
    API_URL: 'https://test.darasa360.local',
    JWT_ACCESS_SECRET: 'test-jwt-secret-key-at-least-32-chars-long',
    REFRESH_TOKEN_PEPPER: 'test-refresh-pepper-at-least-32-chars-long',
    TWO_FACTOR_ENCRYPTION_KEY: 'test-2fa-encryption-key-at-least-32-chars',
  });

  const db = new DarasaDatabase();
  const audit = new AuditService(db);
  const financeRepo = new FinanceRepository(db);
  const financeInvoicing = new FinanceInvoicingService(financeRepo);
  const examsRepo = new ExamsRepository(db);
  const examsPdf = new ReportCardPdfService(config);
  const examsStorage = new ReportCardStorageService(config, '/');
  const examsWorker = new BulkReportPdfWorker(examsRepo, examsPdf, examsStorage);
  const exams = new ExamsService(
    examsRepo,
    examsPdf,
    examsStorage,
    examsWorker,
    financeRepo,
    financeInvoicing,
    audit
  );

  const now = new Date().toISOString();
  const orgId = generateUuid();
  const schoolId = generateUuid();
  const campusAId = generateUuid();
  const campusBId = generateUuid();
  const yearId = generateUuid();
  const termId = generateUuid();
  const grade7Id = generateUuid();
  const classAId = generateUuid();
  const classA2Id = generateUuid();
  const classBId = generateUuid();
  const mathId = generateUuid();
  const engId = generateUuid();

  const adminUserId = generateUuid();
  const academicHeadUserId = generateUuid();
  const campusAdminAUserId = generateUuid();
  const subjectTeacherUserId = generateUuid();
  const classTeacherUserId = generateUuid();
  const parentUserId = generateUuid();

  const subjectTeacherStaffId = generateUuid();
  const classTeacherStaffId = generateUuid();

  db.insertOrganization({
    id: orgId,
    name: 'Test Org',
    slug: 'test-org',
    code: 'TST',
    status: 'ACTIVE',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  });

  db.insertSchool({
    id: schoolId,
    organizationId: orgId,
    name: 'Kilimani Junior School',
    code: 'KJS',
    status: 'ACTIVE',
    isDefault: true,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  } as never);

  db.insertCampus({
    id: campusAId,
    organizationId: orgId,
    schoolId,
    name: 'North Campus',
    code: 'NTH',
    status: 'ACTIVE',
    isDefault: true,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  } as never);

  db.insertCampus({
    id: campusBId,
    organizationId: orgId,
    schoolId,
    name: 'South Campus',
    code: 'STH',
    status: 'ACTIVE',
    isDefault: false,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  } as never);

  db.tables.academicYears.push({
    id: yearId,
    organizationId: orgId,
    schoolId,
    name: '2026',
    code: 'AY-2026',
    startDate: '2026-01-05',
    endDate: '2026-11-30',
    isCurrent: true,
    status: 'ACTIVE',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  } as never);

  db.tables.terms.push({
    id: termId,
    organizationId: orgId,
    schoolId,
    academicYearId: yearId,
    name: 'Term 1',
    code: 'AY-2026-T1',
    sequenceOrder: 1,
    startDate: '2026-01-05',
    endDate: '2026-04-04',
    isCurrent: true,
    status: 'ACTIVE',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  } as never);

  db.tables.gradeLevels.push({
    id: grade7Id,
    organizationId: orgId,
    schoolId,
    name: 'Grade 7',
    code: 'G7',
    curriculumCode: 'CBE',
    sequenceOrder: 7,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  } as never);

  db.tables.classes.push(
    {
      id: classAId,
      organizationId: orgId,
      schoolId,
      campusId: campusAId,
      gradeLevelId: grade7Id,
      name: 'Grade 7',
      streamName: 'East',
      code: 'G7E',
      curriculumCode: 'CBE',
      capacity: 40,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    } as never,
    {
      id: classA2Id,
      organizationId: orgId,
      schoolId,
      campusId: campusAId,
      gradeLevelId: grade7Id,
      name: 'Grade 7',
      streamName: 'North',
      code: 'G7N',
      curriculumCode: 'CBE',
      capacity: 40,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    } as never,
    {
      id: classBId,
      organizationId: orgId,
      schoolId,
      campusId: campusBId,
      gradeLevelId: grade7Id,
      name: 'Grade 7',
      streamName: 'West',
      code: 'G7W',
      curriculumCode: 'CBE',
      capacity: 40,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    } as never
  );

  db.tables.subjects.push(
    {
      id: mathId,
      organizationId: orgId,
      schoolId,
      name: 'Mathematics',
      code: 'MAT',
      curriculumCode: 'CBE',
      isElective: false,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    } as never,
    {
      id: engId,
      organizationId: orgId,
      schoolId,
      name: 'English',
      code: 'ENG',
      curriculumCode: 'CBE',
      isElective: false,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    } as never
  );

  db.tables.gradingScaleBands.push(
    {
      id: generateUuid(),
      organizationId: orgId,
      schoolId,
      curriculumCode: 'CBE',
      grade: 'EE1',
      label: 'Exceeding Expectations',
      minPercentage: 80,
      maxPercentage: 100,
      points: 12,
      remark: 'Exceptional mastery.',
      sequenceOrder: 1,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    } as never,
    {
      id: generateUuid(),
      organizationId: orgId,
      schoolId,
      curriculumCode: 'CBE',
      grade: 'ME1',
      label: 'Meeting Expectations',
      minPercentage: 60,
      maxPercentage: 79.9,
      points: 9,
      remark: 'Solid understanding.',
      sequenceOrder: 2,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    } as never,
    {
      id: generateUuid(),
      organizationId: orgId,
      schoolId,
      curriculumCode: 'CBE',
      grade: 'BE1',
      label: 'Below Expectations',
      minPercentage: 0,
      maxPercentage: 59.9,
      points: 3,
      remark: 'Requires remedial coaching.',
      sequenceOrder: 3,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    } as never
  );

  db.tables.staffProfiles.push(
    {
      id: subjectTeacherStaffId,
      organizationId: orgId,
      schoolId,
      campusId: campusAId,
      userId: subjectTeacherUserId,
      staffNumber: 'STF-101',
      fullName: 'Grace Njeri',
      email: 'grace@kjs.local',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    } as never,
    {
      id: classTeacherStaffId,
      organizationId: orgId,
      schoolId,
      campusId: campusAId,
      userId: classTeacherUserId,
      staffNumber: 'STF-102',
      fullName: 'David Kamau',
      email: 'david@kjs.local',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    } as never
  );

  db.tables.teacherAssignments.push(
    {
      id: generateUuid(),
      organizationId: orgId,
      schoolId,
      campusId: campusAId,
      academicYearId: yearId,
      classId: classAId,
      subjectId: mathId,
      staffId: subjectTeacherStaffId,
      roleType: 'SUBJECT_TEACHER',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    } as never,
    {
      id: generateUuid(),
      organizationId: orgId,
      schoolId,
      campusId: campusAId,
      academicYearId: yearId,
      classId: classAId,
      subjectId: null,
      staffId: classTeacherStaffId,
      roleType: 'CLASS_TEACHER',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    } as never
  );

  const student1Id = generateUuid();
  const student2Id = generateUuid();
  const studentBId = generateUuid();

  db.insertStudent({
    id: student1Id,
    organizationId: orgId,
    schoolId,
    campusId: campusAId,
    userId: null,
    admissionNumber: 'KJS-001',
    firstName: 'Amani',
    middleName: null,
    lastName: 'Otieno',
    gradeLevel: 'Grade 7',
    stream: 'East',
    status: 'ACTIVE',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  } as never);

  db.insertStudent({
    id: student2Id,
    organizationId: orgId,
    schoolId,
    campusId: campusAId,
    userId: null,
    admissionNumber: 'KJS-002',
    firstName: 'Baraka',
    middleName: null,
    lastName: 'Wanjiku',
    gradeLevel: 'Grade 7',
    stream: 'East',
    status: 'ACTIVE',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  } as never);

  db.insertStudent({
    id: studentBId,
    organizationId: orgId,
    schoolId,
    campusId: campusBId,
    userId: null,
    admissionNumber: 'KJS-003',
    firstName: 'Chidi',
    middleName: null,
    lastName: 'Mutua',
    gradeLevel: 'Grade 7',
    stream: 'West',
    status: 'ACTIVE',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  } as never);

  db.insertParentStudentLink({
    id: generateUuid(),
    organizationId: orgId,
    schoolId,
    parentUserId,
    studentId: student1Id,
    relationship: 'father',
    isPrimaryContact: true,
    canViewAcademics: true,
    canViewFinance: true,
    isAuthorizedPickup: true,
    status: 'active',
    linkedBy: adminUserId,
    verifiedAt: now,
    createdAt: now,
    updatedAt: now,
  });

  const makeCtx = (
    roleKey: string,
    userId: string,
    opts?: { campusId?: string; authorizedCampusIds?: string[] }
  ): AuthzContext => ({
    userId,
    sessionId: generateUuid(),
    email: `${roleKey}@kjs.local`,
    fullName: roleKey.replace(/_/g, ' '),
    isPlatformAdmin: false,
    organizationId: orgId,
    schoolId,
    campusId: opts?.campusId ?? campusAId,
    authorizedCampusIds: opts?.authorizedCampusIds ?? [campusAId],
    scope: roleKey === 'campus_admin' ? 'CAMPUS' : 'SCHOOL',
    roleKeys: [roleKey],
    permissions:
      roleKey === 'teacher'
        ? ['exams.read', 'academic.read']
        : roleKey === 'parent'
          ? ['parent.self.portal']
          : ['exams.manage', 'exams.read', 'academic.read'],
    requestId: generateUuid(),
    ip: '127.0.0.1',
    userAgent: 'node-test',
  });

  return {
    db,
    exams,
    yearId,
    termId,
    classAId,
    classA2Id,
    classBId,
    mathId,
    engId,
    student1Id,
    student2Id,
    studentBId,
    adminUserId,
    academicHeadUserId,
    campusAdminAUserId,
    subjectTeacherUserId,
    classTeacherUserId,
    parentUserId,
    makeCtx,
    cleanup: () => fs.rmSync(tmpDir, { recursive: true, force: true }),
  };
}

const REQ_META = { requestId: 'test-req', ip: '127.0.0.1', userAgent: 'node-test' };

test('Exam marks-entry RBAC, grade computation, campus scoping, lock states, and report card publishing', async () => {
  const fx = makeMarksFixture();
  try {
    const adminCtx = fx.makeCtx('school_admin', fx.adminUserId);
    const academicHeadCtx = fx.makeCtx('academic_head', fx.academicHeadUserId);
    const campusAdminACtx = fx.makeCtx('campus_admin', fx.campusAdminAUserId, {
      campusId: fx.db.tables.campuses[0].id,
      authorizedCampusIds: [fx.db.tables.campuses[0].id],
    });
    const subjectTeacherCtx = fx.makeCtx('teacher', fx.subjectTeacherUserId);
    const classTeacherCtx = fx.makeCtx('teacher', fx.classTeacherUserId);
    const parentCtx = fx.makeCtx('parent', fx.parentUserId);

    // 1. Teachers and parents cannot create exam cycles
    assert.throws(
      () =>
        fx.exams.createExamCycle(
          subjectTeacherCtx,
          {
            academicYearId: fx.yearId,
            academicTermId: fx.termId,
            name: 'Unauthorized Cycle',
            examType: 'midterm',
            curriculumCode: 'CBE',
            maxScore: 50,
            status: 'draft',
          },
          REQ_META
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'FORBIDDEN_EXAMS_MANAGE'
    );

    assert.throws(
      () => fx.exams.getMarksWorkspaceMeta(parentCtx),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'FORBIDDEN_EXAMS_ACCESS'
    );

    // 2. Academic head creates a draft cycle out of 50
    const { cycle } = fx.exams.createExamCycle(
      academicHeadCtx,
      {
        academicYearId: fx.yearId,
        academicTermId: fx.termId,
        name: 'Term 1 Midterm',
        code: 'T1-MID-2026',
        examType: 'midterm',
        curriculumCode: 'CBE',
        maxScore: 50,
        status: 'draft',
      },
      REQ_META
    );
    assert.equal(cycle.status, 'draft');
    assert.equal(cycle.maxScore, 50);

    // Draft cycles are hidden from published bundles listing unless includeDrafts=true
    assert.equal(fx.exams.listExamCycles(adminCtx).cycles.length, 0);
    assert.equal(fx.exams.listExamCycles(adminCtx, { includeDrafts: true }).cycles.length, 1);

    // 3. Teachers cannot save marks while cycle is draft
    assert.throws(
      () =>
        fx.exams.saveMarksSheet(
          subjectTeacherCtx,
          cycle.id,
          {
            classId: fx.classAId,
            subjectId: fx.mathId,
            entries: [{ studentId: fx.student1Id, rawScore: 42, isAbsent: false }],
          },
          REQ_META
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'EXAM_CYCLE_NOT_OPEN'
    );

    // 4. Open cycle for marks -> subject teacher can save assigned MAT marks, not unassigned ENG or class B
    fx.exams.updateExamCycle(adminCtx, cycle.id, { status: 'open_for_marks' }, REQ_META);

    // Reject unassigned subject
    assert.throws(
      () =>
        fx.exams.saveMarksSheet(
          subjectTeacherCtx,
          cycle.id,
          {
            classId: fx.classAId,
            subjectId: fx.engId,
            entries: [{ studentId: fx.student1Id, rawScore: 40, isAbsent: false }],
          },
          REQ_META
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'FORBIDDEN_TEACHER_ASSIGNMENT'
    );

    // Reject unassigned class in same campus
    assert.throws(
      () =>
        fx.exams.getMarksSheet(subjectTeacherCtx, cycle.id, {
          classId: fx.classA2Id,
          subjectId: fx.mathId,
        }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'FORBIDDEN_TEACHER_ASSIGNMENT'
    );

    // Reject campus_admin accessing South Campus (Campus B)
    assert.throws(
      () =>
        fx.exams.getMarksSheet(campusAdminACtx, cycle.id, {
          classId: fx.classBId,
          subjectId: fx.mathId,
        }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'FORBIDDEN_CAMPUS_SCOPE'
    );

    // Reject score exceeding cycle maxScore (50)
    assert.throws(
      () =>
        fx.exams.saveMarksSheet(
          subjectTeacherCtx,
          cycle.id,
          {
            classId: fx.classAId,
            subjectId: fx.mathId,
            entries: [{ studentId: fx.student1Id, rawScore: 55, isAbsent: false }],
          },
          REQ_META
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400 && err.code === 'INVALID_SCORE'
    );

    // Subject teacher cannot write classTeacherComment or principalComment
    assert.throws(
      () =>
        fx.exams.saveMarksSheet(
          subjectTeacherCtx,
          cycle.id,
          {
            classId: fx.classAId,
            subjectId: fx.mathId,
            entries: [{ studentId: fx.student1Id, rawScore: 45, isAbsent: false }],
            remarks: [{ studentId: fx.student1Id, classTeacherComment: 'Not allowed' }],
          },
          REQ_META
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'FORBIDDEN_CLASS_TEACHER_REMARK'
    );

    // 5. Subject teacher saves valid Math marks (45/50 -> 90% -> EE1; student2 marked absent -> ABS)
    const mathSaved = fx.exams.saveMarksSheet(
      subjectTeacherCtx,
      cycle.id,
      {
        classId: fx.classAId,
        subjectId: fx.mathId,
        entries: [
          {
            studentId: fx.student1Id,
            rawScore: 45,
            isAbsent: false,
            teacherComment: 'Strong geometry and algebra reasoning.',
          },
          {
            studentId: fx.student2Id,
            rawScore: null,
            isAbsent: true,
            teacherComment: 'Medical leave.',
          },
        ],
      },
      REQ_META
    );
    assert.equal(mathSaved.savedCount, 2);

    // Class teacher enters English marks and class teacher comment (cannot enter principalComment)
    assert.throws(
      () =>
        fx.exams.saveMarksSheet(
          classTeacherCtx,
          cycle.id,
          {
            classId: fx.classAId,
            subjectId: fx.engId,
            entries: [{ studentId: fx.student1Id, rawScore: 35, isAbsent: false }],
            remarks: [{ studentId: fx.student1Id, principalComment: 'Not allowed' }],
          },
          REQ_META
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'FORBIDDEN_PRINCIPAL_REMARK'
    );

    const engSaved = fx.exams.saveMarksSheet(
      classTeacherCtx,
      cycle.id,
      {
        classId: fx.classAId,
        subjectId: fx.engId,
        entries: [{ studentId: fx.student1Id, rawScore: 35, isAbsent: false }],
        remarks: [{ studentId: fx.student1Id, classTeacherComment: 'Diligent and attentive.' }],
      },
      REQ_META
    );
    assert.equal(engSaved.savedCount, 1);
    assert.equal(engSaved.remarksUpdatedCount, 1);

    // Verify marks sheet & broadsheet averages (Math 90% + Eng 70% -> 80% -> EE1)
    const sheet = fx.exams.getMarksSheet(adminCtx, cycle.id, {
      classId: fx.classAId,
      subjectId: fx.mathId,
    });
    assert.equal(sheet.summary.totalStudents, 2);
    assert.equal(sheet.summary.enteredCount, 1);
    assert.equal(sheet.summary.absentCount, 1);
    assert.equal(sheet.rows[0].percentage, 90);
    assert.equal(sheet.rows[0].grade, 'EE1');
    assert.equal(sheet.rows[1].isAbsent, true);
    assert.equal(sheet.rows[1].grade, 'ABS');

    const broadsheetStudent1 = sheet.broadsheet.find((b) => b.studentId === fx.student1Id);
    assert.ok(broadsheetStudent1);
    assert.equal(broadsheetStudent1.subjectsGradedCount, 2);
    assert.equal(broadsheetStudent1.averagePercentage, 80);
    assert.equal(broadsheetStudent1.overallGrade, 'EE1');
    assert.equal(broadsheetStudent1.classTeacherComment, 'Diligent and attentive.');

    // 6. Locking blocks mark edits even for school_admin
    fx.exams.updateExamCycle(adminCtx, cycle.id, { status: 'locked' }, REQ_META);
    assert.throws(
      () =>
        fx.exams.saveMarksSheet(
          adminCtx,
          cycle.id,
          {
            classId: fx.classAId,
            subjectId: fx.mathId,
            entries: [{ studentId: fx.student1Id, rawScore: 48, isAbsent: false }],
          },
          REQ_META
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && err.code === 'EXAM_CYCLE_LOCKED'
    );

    // 7. Single-class publish keeps cycle from permanently locking other classes, while generating report cards
    const classPublish = fx.exams.publishExamCycle(
      campusAdminACtx,
      cycle.id,
      { classId: fx.classAId, republish: true },
      REQ_META
    );
    assert.equal(classPublish.publishedCount, 2);
    assert.notEqual(classPublish.cycle.status, 'published');

    // School-wide publish transitions cycle to 'published'
    const fullPublish = fx.exams.publishExamCycle(
      adminCtx,
      cycle.id,
      { republish: true },
      REQ_META
    );
    assert.equal(fullPublish.publishedCount, 2);
    assert.equal(fullPublish.cycle.status, 'published');

    // Parent can now download the freshly published report card PDF and verify its QR hash
    const pdfRes = await fx.exams.getOrRenderReportCardPdf(parentCtx, {
      cycleId: cycle.id,
      studentId: fx.student1Id,
    });
    assert.equal(pdfRes.buffer.subarray(0, 5).toString('ascii'), '%PDF-');
    const verified = fx.exams.verifyPublicReport(pdfRes.verificationHash);
    assert.equal(verified.verified, true);
    assert.equal(verified.examCycle, 'Term 1 Midterm');
    assert.equal(verified.overallGrade, 'EE1');
  } finally {
    fx.cleanup();
  }
});
