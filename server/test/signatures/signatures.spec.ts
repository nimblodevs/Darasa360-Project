import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { ConfigService } from '../../src/config/config.service.ts';
import { generateUuid } from '../../src/core/crypto.ts';
import { DarasaDatabase } from '../../src/core/db.ts';
import { ApiError } from '../../src/core/errors.ts';
import { AuditService } from '../../src/modules/audit/index.ts';
import {
  SignaturesRepository,
  SignaturesService,
  SignatureStorageService,
} from '../../src/modules/signatures/index.ts';
import {
  FinanceChannelsService,
  FinanceInvoicingService,
  FinanceRepository,
  FinanceReconciliationService,
} from '../../src/modules/finance/index.ts';
import {
  BulkReportPdfWorker,
  ExamsRepository,
  ExamsService,
  ReportCardPdfService,
  ReportCardStorageService,
} from '../../src/modules/exams/index.ts';
import type { AuthzContext } from '../../src/common/types/authz-context.ts';

function createSyntheticSignaturePngBase64(darkLineY: number): string {
  const png = new PNG({ width: 240, height: 80 });
  for (let y = 0; y < 80; y++) {
    for (let x = 0; x < 240; x++) {
      const idx = (y * 240 + x) * 4;
      const isInk = x >= 20 && x <= 210 && Math.abs(y - darkLineY) <= 3;
      const val = isInk ? 20 : 250;
      png.data[idx] = val;
      png.data[idx + 1] = val;
      png.data[idx + 2] = val;
      png.data[idx + 3] = 255;
    }
  }
  return `data:image/png;base64,${PNG.sync.write(png).toString('base64')}`;
}

test('Signatures: private storage, thresholding, SIGNATURE_UPLOADED/REVOKED audits, and immutable receipt/report binding', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'darasa-sig-test-'));
  try {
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
    const sigRepo = new SignaturesRepository(db);
    const sigStorage = new SignatureStorageService(config, '/');
    const signatures = new SignaturesService(sigRepo, sigStorage, audit);

    const financeRepo = new FinanceRepository(db);
    const financeChannels = new FinanceChannelsService(financeRepo, config);
    const financeInvoicing = new FinanceInvoicingService(financeRepo);
    const financeReconciliation = new FinanceReconciliationService(
      financeRepo,
      financeChannels,
      (schoolId, userId) => signatures.findActiveSignatureForUser(schoolId, userId)
    );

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
      audit,
      {
        findActiveForUser: (schoolId, userId) => signatures.findActiveSignatureForUser(schoolId, userId),
        resolveImmutablePng: (schoolId, signatureId) => signatures.resolveImmutableSignaturePng(schoolId, signatureId),
      }
    );

    const now = new Date().toISOString();
    const orgId = generateUuid();
    const schoolId = generateUuid();
    const otherSchoolId = generateUuid();
    const campusId = generateUuid();
    const adminUserId = generateUuid();
    const otherUserId = generateUuid();
    const yearId = generateUuid();
    const termId = generateUuid();
    const studentId = generateUuid();

    db.insertOrganization({ id: orgId, name: 'Org', slug: 'org', code: 'ORG', status: 'ACTIVE', createdAt: now, updatedAt: now, deletedAt: null });
    db.insertSchool({ id: schoolId, organizationId: orgId, name: 'School A', code: 'SA', status: 'ACTIVE', isDefault: true, createdAt: now, updatedAt: now, deletedAt: null } as never);
    db.insertSchool({ id: otherSchoolId, organizationId: orgId, name: 'School B', code: 'SB', status: 'ACTIVE', isDefault: false, createdAt: now, updatedAt: now, deletedAt: null } as never);
    db.insertCampus({ id: campusId, organizationId: orgId, schoolId, name: 'Main Campus', code: 'MC', status: 'ACTIVE', isDefault: true, createdAt: now, updatedAt: now, deletedAt: null } as never);
    db.tables.users.push({ id: adminUserId, email: 'principal@test.local', fullName: 'Principal', status: 'ACTIVE', deletedAt: null } as never);
    db.tables.users.push({ id: otherUserId, email: 'other@test.local', fullName: 'Other', status: 'ACTIVE', deletedAt: null } as never);
    db.tables.academicYears.push({ id: yearId, organizationId: orgId, schoolId, name: '2026', code: 'AY26', startDate: '2026-01-01', endDate: '2026-12-01', isCurrent: true, status: 'ACTIVE', createdAt: now, updatedAt: now, deletedAt: null } as never);
    db.tables.terms.push({ id: termId, organizationId: orgId, schoolId, academicYearId: yearId, name: 'Term 1', code: 'T1', sequenceOrder: 1, startDate: '2026-01-01', endDate: '2026-04-01', isCurrent: true, status: 'ACTIVE', createdAt: now, updatedAt: now, deletedAt: null } as never);
    db.insertStudent({ id: studentId, organizationId: orgId, schoolId, campusId, userId: null, admissionNumber: 'SA-001', firstName: 'Amina', middleName: null, lastName: 'K', gradeLevel: 'Grade 7', stream: 'East', status: 'ACTIVE', createdAt: now, updatedAt: now, deletedAt: null } as never);

    const rc = db.upsertReportCard({
      id: generateUuid(),
      organizationId: orgId,
      schoolId,
      campusId,
      studentId,
      academicYearId: yearId,
      academicTermId: termId,
      termLabel: 'Term 1 (2026)',
      curriculumCode: 'CBC',
      overallGrade: 'EE1',
      overallScore: 89,
      cbcCompetencySummary: 'Strong learner.',
      classTeacherComment: 'Great.',
      principalComment: 'Keep it up.',
      subjectResults: [{ subjectId: generateUuid(), subjectCode: 'MAT', subjectName: 'Mathematics', score: 89, grade: 'EE', teacherComment: 'Well done.' }],
      publishedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    const ctx: AuthzContext = {
      userId: adminUserId,
      sessionId: generateUuid(),
      email: 'principal@test.local',
      fullName: 'Principal',
      isPlatformAdmin: false,
      organizationId: orgId,
      schoolId,
      campusId,
      authorizedCampusIds: [campusId],
      scope: 'SCHOOL',
      roleKeys: ['school_admin'],
      permissions: ['finance.payment.manage', 'academic.read'],
      requestId: 'req-1',
      ip: '192.0.2.15',
      userAgent: 'node-test',
    };

    const otherSchoolCtx: AuthzContext = {
      ...ctx,
      schoolId: otherSchoolId,
      userId: otherUserId,
      roleKeys: ['teacher'],
    };

    // 1. Preview returns normalized PNG with transparent background
    const preview = signatures.preview(ctx, {
      imageBase64: createSyntheticSignaturePngBase64(36),
      threshold: 195,
    });
    assert.ok(preview.buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])));
    assert.equal(preview.sha256Hex.length, 64);

    // 2. Reject spoofed non-PNG payloads
    assert.throws(
      () => signatures.preview(ctx, { imageBase64: Buffer.from('not-a-png-file-at-all-1234567890').toString('base64'), threshold: 195 }),
      ApiError
    );

    // 3. Upload v1 signature -> no public URL, emits SIGNATURE_UPLOADED with required audit fields
    const v1 = signatures.upload(
      ctx,
      { imageBase64: createSyntheticSignaturePngBase64(36), threshold: 195, source: 'upload' },
      { requestId: 'req-up-1', ip: '192.0.2.15', userAgent: 'node-test' }
    );
    assert.equal('publicUrl' in v1.signature, false);
    assert.equal('storageKey' in v1.signature, false);
    assert.equal(v1.signature.previewEndpoint, `/api/v1/signatures/${v1.signature.id}/image`);

    const uploadAudit = db.tables.auditLogs.find((a) => a.action === 'SIGNATURE_UPLOADED');
    assert.ok(uploadAudit);
    assert.equal(uploadAudit.metadata.userId, adminUserId);
    assert.equal(uploadAudit.metadata.tenantId, schoolId);
    assert.equal(uploadAudit.metadata.campusId, campusId);
    assert.equal(uploadAudit.metadata.ipAddress, '192.0.2.15');
    assert.equal(uploadAudit.metadata.sha256Hex, v1.signature.sha256Hex);

    // 4. Cross-tenant access blocked
    assert.throws(
      () => signatures.getSignatureImageForStreaming(otherSchoolCtx, v1.signature.id),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404
    );

    // 5. Issue receipt & sign report card -> pins v1 signatureId immutably
    const { payment } = financeReconciliation.recordManualPayment(ctx, {
      studentId,
      paymentMethod: 'cash',
      amount: 5000,
    });
    assert.equal(payment.signatureId, v1.signature.id);
    assert.equal(payment.signatureSha256Hex, v1.signature.sha256Hex);

    const signedRc = exams.pinReportCardSignature(ctx, rc.id, {
      requestId: 'req-sign',
      ip: '192.0.2.15',
      userAgent: 'node-test',
    });
    assert.equal(signedRc.reportCard.signatureId, v1.signature.id);

    // 6. Rotate to v2 signature -> v1 rotated (not deleted), receipt & report card keep v1!
    const v2 = signatures.upload(
      ctx,
      { imageBase64: createSyntheticSignaturePngBase64(52), threshold: 210, source: 'draw' },
      { requestId: 'req-up-2', ip: '192.0.2.16', userAgent: 'node-test' }
    );
    assert.equal(v2.rotatedSignatureId, v1.signature.id);
    assert.notEqual(v2.signature.id, v1.signature.id);

    // Report card & receipt immutability check
    const storedPayment = financeRepo.findPaymentById(schoolId, payment.id);
    assert.equal(storedPayment?.signatureId, v1.signature.id);
    const reSigned = exams.pinReportCardSignature(ctx, rc.id, {
      requestId: 'req-sign-2',
      ip: '192.0.2.16',
      userAgent: 'node-test',
    });
    assert.equal(reSigned.alreadyPinned, true);
    assert.equal(reSigned.reportCard.signatureId, v1.signature.id);

    // Historical v1 PNG bytes still resolve for PDF rendering
    const pdfRes = await exams.getOrRenderReportCardPdf(ctx, { reportCardId: rc.id });
    assert.equal(pdfRes.buffer.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.ok(signatures.resolveImmutableSignaturePng(schoolId, v1.signature.id));

    // 7. Revoke v2 -> emits SIGNATURE_REVOKED with userId, tenantId, campusId, ipAddress, sha256Hex
    const revoked = signatures.revoke(
      ctx,
      v2.signature.id,
      { reason: 'Rotating after term end' },
      { requestId: 'req-rev-1', ip: '192.0.2.17', userAgent: 'node-test' }
    );
    assert.equal(revoked.signature.status, 'revoked');

    const revokeAudit = db.tables.auditLogs.find((a) => a.action === 'SIGNATURE_REVOKED');
    assert.ok(revokeAudit);
    assert.equal(revokeAudit.metadata.userId, adminUserId);
    assert.equal(revokeAudit.metadata.tenantId, schoolId);
    assert.equal(revokeAudit.metadata.campusId, campusId);
    assert.equal(revokeAudit.metadata.ipAddress, '192.0.2.17');
    assert.equal(revokeAudit.metadata.sha256Hex, v2.signature.sha256Hex);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
