import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { ConfigService } from '../../src/config/config.service.ts';
import { DarasaDatabase } from '../../src/core/db.ts';
import { generateUuid } from '../../src/core/crypto.ts';
import { AuditService } from '../../src/modules/audit/index.ts';
import { FinanceInvoicingService, FinanceRepository } from '../../src/modules/finance/index.ts';
import {
  BulkReportPdfWorker,
  ExamsRepository,
  ExamsService,
  ReportCardPdfService,
  ReportCardStorageService,
} from '../../src/modules/exams/index.ts';
import type { AuthzContext } from '../../src/common/types/authz-context.ts';
import { ApiError } from '../../src/core/errors.ts';

function makeFixture() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'darasa-exams-test-'));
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
  const campusId = generateUuid();
  const yearId = generateUuid();
  const termId = generateUuid();
  const parentUserId = generateUuid();
  const studentUserId = generateUuid();
  const adminUserId = generateUuid();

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
    name: 'Acacia Ridge Academy',
    code: 'ARA',
    status: 'ACTIVE',
    isDefault: true,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  } as never);
  db.insertCampus({
    id: campusId,
    organizationId: orgId,
    schoolId,
    name: 'Westlands Campus',
    code: 'WST',
    status: 'ACTIVE',
    isDefault: true,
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

  const makeCtx = (roleKey: string, userId: string): AuthzContext => ({
    userId,
    sessionId: generateUuid(),
    email: `${roleKey}@test.local`,
    fullName: roleKey,
    isPlatformAdmin: false,
    organizationId: orgId,
    schoolId,
    campusId,
    authorizedCampusIds: [campusId],
    scope: roleKey === 'campus_admin' ? 'CAMPUS' : 'SCHOOL',
    roleKeys: [roleKey],
    permissions:
      roleKey === 'parent'
        ? ['parent.self.portal']
        : roleKey === 'student'
          ? ['student.self.read']
          : ['academic.read', 'parent.link.manage'],
    requestId: generateUuid(),
    ip: '127.0.0.1',
    userAgent: 'node-test',
  });

  const insertStudentAndReport = (idx: number, withUser = false) => {
    const stuId = generateUuid();
    db.insertStudent({
      id: stuId,
      organizationId: orgId,
      schoolId,
      campusId,
      userId: withUser ? studentUserId : null,
      admissionNumber: `ARA-${String(idx).padStart(4, '0')}`,
      firstName: `Learner${String(idx).padStart(2, '0')}`,
      middleName: null,
      lastName: 'Mwangi',
      gradeLevel: 'Grade 7',
      stream: 'East',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    } as never);

    const rc = db.upsertReportCard({
      id: generateUuid(),
      organizationId: orgId,
      schoolId,
      campusId,
      studentId: stuId,
      academicYearId: yearId,
      academicTermId: termId,
      termLabel: 'Term 1 (2026)',
      curriculumCode: 'CBC',
      overallGrade: 'EE1',
      overallScore: 86,
      cbcCompetencySummary: 'Strong collaboration and critical thinking.',
      classTeacherComment: 'Consistent performance across all subjects.',
      principalComment: 'Well done.',
      subjectResults: [
        { subjectId: generateUuid(), subjectCode: 'MAT', subjectName: 'Mathematics', score: 88, grade: 'EE', cbcLevel: 'Exceeding', teacherComment: 'Excellent problem solver.' },
        { subjectId: generateUuid(), subjectCode: 'ENG', subjectName: 'English', score: 84, grade: 'EE', cbcLevel: 'Exceeding', teacherComment: 'Clear composition skills.' },
        { subjectId: generateUuid(), subjectCode: 'SCI', subjectName: 'Integrated Science', score: 86, grade: 'EE', cbcLevel: 'Exceeding', teacherComment: 'Strong lab accuracy.' },
      ],
      publishedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    return { stuId, rc };
  };

  const first = insertStudentAndReport(1, true);
  db.insertParentStudentLink({
    id: generateUuid(),
    organizationId: orgId,
    schoolId,
    parentUserId,
    studentId: first.stuId,
    relationship: 'mother',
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

  return {
    tmpDir,
    db,
    financeRepo,
    exams,
    examsRepo,
    examsStorage,
    examsWorker,
    orgId,
    schoolId,
    campusId,
    termId,
    parentUserId,
    studentUserId,
    adminUserId,
    firstStudentId: first.stuId,
    firstReportCardId: first.rc.id,
    makeCtx,
    insertStudentAndReport,
    cleanup: () => fs.rmSync(tmpDir, { recursive: true, force: true }),
  };
}

test('Phase 3: PDF caching (<100ms HIT), template invalidation, QR verification, and fee clearance gate', async () => {
  const fx = makeFixture();
  try {
    const parentCtx = fx.makeCtx('parent', fx.parentUserId);
    const studentCtx = fx.makeCtx('student', fx.studentUserId);
    const adminCtx = fx.makeCtx('school_admin', fx.adminUserId);
    const campusAdminCtx = fx.makeCtx('campus_admin', fx.adminUserId);

    // 1. First download renders PDF + QR code (cache MISS)
    const first = await fx.exams.getOrRenderReportCardPdf(parentCtx, {
      studentId: fx.firstStudentId,
      reportCardId: fx.firstReportCardId,
    });
    assert.equal(first.cacheStatus, 'MISS');
    assert.equal(first.buffer.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.ok(first.verificationHash.length === 16);

    // 2. Second download serves from cache in < 100ms (cache HIT)
    const t0 = performance.now();
    const second = await fx.exams.getOrRenderReportCardPdf(parentCtx, {
      studentId: fx.firstStudentId,
      reportCardId: fx.firstReportCardId,
    });
    const elapsedMs = performance.now() - t0;
    assert.equal(second.cacheStatus, 'HIT');
    assert.ok(elapsedMs < 100, `Expected cached download <100ms, got ${elapsedMs.toFixed(2)}ms`);

    // 3. Template version bump invalidates cache
    fx.exams.updateTemplate(adminCtx, { bumpVersion: true, headerColorHex: '#1B6E1B' });
    const third = await fx.exams.getOrRenderReportCardPdf(parentCtx, {
      studentId: fx.firstStudentId,
      reportCardId: fx.firstReportCardId,
    });
    assert.equal(third.cacheStatus, 'MISS');
    assert.equal(third.templateVersion, 2);

    // 4. Public verification returns minimal authenticity confirmation and rejects invalid codes
    const verified = fx.exams.verifyPublicReport(first.verificationHash);
    assert.equal(verified.verified, true);
    assert.equal(verified.schoolName, 'Acacia Ridge Academy');
    assert.equal(verified.admissionNumber, 'ARA-0001');
    assert.equal('phone' in verified, false);
    assert.throws(() => fx.exams.verifyPublicReport('0000000000000000'), ApiError);

    // 5. Fee clearance gate blocks parent & student when balance > threshold, allows admins unconditionally
    fx.financeRepo.upsertSettings({
      ...fx.financeRepo.getSettings(fx.schoolId, fx.orgId),
      requireFeeClearanceForReportCard: true,
      feeClearanceThreshold: 1000,
    });
    fx.financeRepo.store.studentInvoices.push({
      id: generateUuid(),
      organizationId: fx.orgId,
      schoolId: fx.schoolId,
      campusId: fx.campusId,
      academicTermId: fx.termId,
      studentId: fx.firstStudentId,
      feeStructureId: null,
      invoiceNumber: 'INV-0001',
      subtotalAmount: 15000,
      discountAmount: 0,
      totalAmount: 15000,
      amountPaid: 5000,
      status: 'partial',
      dueDate: '2026-02-01',
      issuedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    await assert.rejects(
      () => fx.exams.getOrRenderReportCardPdf(parentCtx, { reportCardId: fx.firstReportCardId }),
      (err: unknown) =>
        err instanceof ApiError &&
        err.statusCode === 403 &&
        err.code === 'FEE_CLEARANCE_REQUIRED' &&
        (err.details as { outstandingBalance?: number })?.outstandingBalance === 10000
    );
    await assert.rejects(
      () => fx.exams.getOrRenderReportCardPdf(studentCtx, { reportCardId: fx.firstReportCardId }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'FEE_CLEARANCE_REQUIRED'
    );

    const adminDownload = await fx.exams.getOrRenderReportCardPdf(adminCtx, {
      reportCardId: fx.firstReportCardId,
    });
    assert.equal(adminDownload.buffer.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.equal(adminDownload.feeClearance.bypassed, true);
    assert.equal(adminDownload.feeClearance.bypassSource, 'admin_role');
    assert.equal(adminDownload.feeClearance.outstandingBalance, 10000);

    const campusAdminDownload = await fx.exams.getOrRenderReportCardPdf(campusAdminCtx, {
      reportCardId: fx.firstReportCardId,
    });
    assert.equal(campusAdminDownload.buffer.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.equal(campusAdminDownload.feeClearance.bypassed, true);
    assert.equal(campusAdminDownload.feeClearance.bypassSource, 'admin_role');

    // Only school_admin can grant/revoke persistent fee clearance bypasses
    assert.throws(
      () =>
        fx.exams.grantFeeClearanceBypass(
          campusAdminCtx,
          { studentId: fx.firstStudentId, reportCardId: fx.firstReportCardId, reason: 'Unauthorized attempt' },
          { requestId: 'req-c1', ip: '127.0.0.1', userAgent: 'node-test' }
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'FORBIDDEN_SCHOOL_ADMIN_ONLY'
    );
    assert.throws(
      () =>
        fx.exams.grantFeeClearanceBypass(
          parentCtx,
          { studentId: fx.firstStudentId, reportCardId: fx.firstReportCardId, reason: 'Self bypass' },
          { requestId: 'req-p1', ip: '127.0.0.1', userAgent: 'node-test' }
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'FORBIDDEN_SCHOOL_ADMIN_ONLY'
    );

    // Overview lists blocked learner with live outstandingBalance
    const beforeList = fx.exams.listFeeClearanceStudents(adminCtx);
    assert.equal(beforeList.gateEnabled, true);
    assert.equal(beforeList.students[0].outstandingBalance, 10000);
    assert.equal(beforeList.students[0].isBlockedForFamily, true);
    assert.equal(beforeList.students[0].activeBypass, null);

    // School admin grants a fee clearance bypass waiver despite outstandingBalance
    const { bypass } = fx.exams.grantFeeClearanceBypass(
      adminCtx,
      {
        studentId: fx.firstStudentId,
        reportCardId: fx.firstReportCardId,
        reason: 'Approved installment plan with bursar',
      },
      { requestId: 'req-g1', ip: '127.0.0.1', userAgent: 'node-test' }
    );
    assert.equal(bypass.outstandingBalanceAtGrant, 10000);

    // Parent & student can now download with bypassSource = 'waiver'
    const parentBypassed = await fx.exams.getOrRenderReportCardPdf(parentCtx, {
      reportCardId: fx.firstReportCardId,
    });
    assert.equal(parentBypassed.buffer.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.equal(parentBypassed.feeClearance.bypassed, true);
    assert.equal(parentBypassed.feeClearance.bypassSource, 'waiver');
    assert.equal(parentBypassed.feeClearance.bypassId, bypass.id);

    const studentBypassed = await fx.exams.getOrRenderReportCardPdf(studentCtx, {
      reportCardId: fx.firstReportCardId,
    });
    assert.equal(studentBypassed.feeClearance.bypassed, true);
    assert.equal(studentBypassed.feeClearance.bypassSource, 'waiver');

    const activeList = fx.exams.listFeeClearanceStudents(adminCtx);
    assert.equal(activeList.students[0].isBlockedForFamily, false);
    assert.equal(activeList.students[0].activeBypass?.id, bypass.id);

    // Audit log records bypass grant and usages
    const bypassAudits = fx.db.tables.auditLogs.filter(
      (a) =>
        a.action === 'report_cards.fee_clearance_bypassed' ||
        a.action === 'report_cards.fee_clearance_bypass_granted'
    );
    assert.ok(bypassAudits.length >= 4);

    // Revoking immediately re-enforces FEE_CLEARANCE_REQUIRED
    fx.exams.revokeFeeClearanceBypass(adminCtx, bypass.id, {
      requestId: 'req-r1',
      ip: '127.0.0.1',
      userAgent: 'node-test',
    });
    await assert.rejects(
      () => fx.exams.getOrRenderReportCardPdf(parentCtx, { reportCardId: fx.firstReportCardId }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'FEE_CLEARANCE_REQUIRED'
    );

    // Expired bypass does not allow download
    const expiredBypass = {
      ...bypass,
      id: generateUuid(),
      revokedAt: null,
      revokedByUserId: null,
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    };
    fx.examsRepo.insertFeeClearanceBypass(expiredBypass);
    await assert.rejects(
      () => fx.exams.getOrRenderReportCardPdf(parentCtx, { reportCardId: fx.firstReportCardId }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'FEE_CLEARANCE_REQUIRED'
    );
  } finally {
    fx.cleanup();
  }
});

test('Phase 4: Bulk 50-student stream bundle merges with duplex-safe page breaks and valid archival ZIP', async () => {
  const fx = makeFixture();
  try {
    // Seed up to 50 learners in the same Grade 7 East stream
    for (let i = 2; i <= 50; i++) {
      fx.insertStudentAndReport(i);
    }

    const adminCtx = fx.makeCtx('school_admin', fx.adminUserId);
    const { cycles } = fx.exams.listExamCycles(adminCtx);
    assert.equal(cycles.length, 1);
    const section = cycles[0].classSections[0];
    assert.equal(section.publishedReportCount, 50);

    const enqueued = fx.exams.enqueueBulkReportBundle(
      adminCtx,
      cycles[0].id,
      {
        classSectionId: section.id,
        duplexSafe: true,
        includeZipArchive: true,
      },
      { requestId: 'req-1', ip: '127.0.0.1', userAgent: 'node-test' }
    );
    assert.equal(enqueued.queue, 'exams.bulk_merge_report_cards');
    assert.equal(enqueued.totalStudents, 50);

    await fx.examsWorker.waitForJob(enqueued.jobId);
    const { job } = fx.exams.getBulkJob(adminCtx, enqueued.jobId);
    assert.equal(job.status, 'completed');
    assert.equal(job.renderedCount, 50);
    assert.equal(job.blankPagesInserted, 49); // 1-page cards padded for duplex printing (except last learner)
    assert.equal(job.mergedPageCount, 99);
    assert.ok(job.bundleDownloadUrl);
    assert.ok(job.zipDownloadUrl);

    const bundleBuf = fx.examsStorage.readBuffer(job.bundleFileKey!);
    assert.ok(bundleBuf);
    const parsedPdf = await PDFDocument.load(bundleBuf);
    assert.equal(parsedPdf.getPageCount(), 99);

    const zipBuf = fx.examsStorage.readBuffer(job.zipFileKey!);
    assert.ok(zipBuf);
    // ZIP local file header magic bytes PK\x03\x04
    assert.equal(zipBuf.readUInt32LE(0), 0x04034b50);

    // Reject path traversal & tampered signed URLs
    assert.throws(
      () =>
        fx.exams.serveSignedDownload({
          fileKey: 'schools/../../etc/passwd',
          expires: String(Math.floor(Date.now() / 1000) + 60),
          signature: 'deadbeef',
        }),
      ApiError
    );
    assert.throws(
      () =>
        fx.exams.serveSignedDownload({
          fileKey: job.bundleFileKey!,
          expires: String(Math.floor(Date.now() / 1000) + 60),
          signature: '0000000000000000000000000000000000000000000000000000000000000000',
        }),
      ApiError
    );
  } finally {
    fx.cleanup();
  }
});
