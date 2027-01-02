import crypto from 'node:crypto';
import type { AuthzContext } from '../../../common/types/authz-context.ts';
import type { ConfigService } from '../../../config/config.service.ts';
import { ApiError } from '../../../core/errors.ts';
import {
  assertCampusScope,
  assertParentGuardianLink,
  resolveFinanceActor,
  resolveParentFinanceActor,
  resolveStudentIdForUser,
} from '../finance.policy.ts';
import type { FinanceRepository } from '../finance.repository.ts';
import { fromCents, subtractMoney, toCents } from '../finance.types.ts';

function escapePdfText(raw: string): string {
  // Strip non-ASCII control chars to keep pure Type-1 Helvetica rendering clean and safe
  return raw
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function schoolInitials(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
  return letters || 'D3';
}

/**
 * Generates a compact deterministic matrix stamp (vector rectangles) from the HMAC verification
 * signature so printed receipts carry a tamper-evident visual verification block alongside the hash.
 */
function renderVerificationStampCommands(hash: string, x: number, y: number): string[] {
  const cmds: string[] = [];
  const digest = crypto.createHash('sha256').update(hash).digest();
  const cols = 12;
  const rows = 6;
  const cell = 3.2;
  const pad = 3;
  const w = cols * cell + pad * 2;
  const h = rows * cell + pad * 2;

  // Frame
  cmds.push('0.97 0.98 0.99 rg');
  cmds.push(`${x} ${y} ${w.toFixed(1)} ${h.toFixed(1)} re f`);
  cmds.push('0.13 0.55 0.13 RG 0.6 w');
  cmds.push(`${x} ${y} ${w.toFixed(1)} ${h.toFixed(1)} re S`);

  cmds.push('0.12 0.16 0.21 rg');
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const bitIndex = r * cols + c;
      const byte = digest[Math.floor(bitIndex / 8) % digest.length] ?? 0;
      const on = ((byte >> (bitIndex % 8)) & 1) === 1;
      if (on) {
        const cx = x + pad + c * cell;
        const cy = y + pad + (rows - 1 - r) * cell;
        cmds.push(`${cx.toFixed(1)} ${cy.toFixed(1)} ${(cell - 0.3).toFixed(1)} ${(cell - 0.3).toFixed(1)} re f`);
      }
    }
  }
  return cmds;
}

/**
 * Generates a standards-compliant, multi-page PDF 1.4 buffer using built-in Helvetica fonts.
 * Zero external native dependencies and zero HTML/XSS rendering risk.
 */
function buildMultiPagePdf(
  title: string,
  subtitle: string,
  lines: string[],
  footerLine: string,
  verificationHash?: string
): Buffer {
  const badge = schoolInitials(title);
  const pageChunks: string[][] = [];
  const linesPerPage = 42;

  if (lines.length === 0) {
    pageChunks.push([]);
  } else {
    for (let i = 0; i < lines.length; i += linesPerPage) {
      pageChunks.push(lines.slice(i, i + linesPerPage));
    }
  }

  const totalPages = pageChunks.length;
  const pageStreams: string[] = pageChunks.map((chunk, pageIndex) => {
    const cmds: string[] = [];

    // Header accent bar
    cmds.push('0.13 0.55 0.13 rg');
    cmds.push('36 742 540 50 re f');

    // School initials badge box
    cmds.push('1 1 1 rg');
    cmds.push('46 751 32 32 re f');
    cmds.push('0.11 0.43 0.11 rg');
    cmds.push(`BT /F2 12 Tf 52 763 Td (${escapePdfText(badge)}) Tj ET`);

    // Title & subtitle
    cmds.push('1 1 1 rg');
    cmds.push(`BT /F2 15 Tf 88 770 Td (${escapePdfText(title)}) Tj ET`);
    cmds.push(`BT /F1 9.5 Tf 88 753 Td (${escapePdfText(subtitle)}) Tj ET`);

    // Body content
    cmds.push('0.12 0.16 0.21 rg');
    let y = 716;
    for (const line of chunk) {
      const isHeading = line.startsWith('## ');
      const isDivider = line.startsWith('---');
      if (isDivider) {
        cmds.push('0.82 0.85 0.89 RG 0.7 w');
        cmds.push(`36 ${y + 4} m 576 ${y + 4} l S`);
        y -= 12;
        continue;
      }
      if (isHeading) {
        cmds.push(`BT /F2 10.5 Tf 42 ${y} Td (${escapePdfText(line.slice(3))}) Tj ET`);
        y -= 15.5;
      } else {
        cmds.push(`BT /F1 9 Tf 42 ${y} Td (${escapePdfText(line)}) Tj ET`);
        y -= 13;
      }
      if (y < 86) break;
    }

    // Verification visual stamp on final page when signed
    if (verificationHash && pageIndex === totalPages - 1) {
      cmds.push(...renderVerificationStampCommands(verificationHash, 526, 54));
      cmds.push('0.39 0.45 0.55 rg');
      cmds.push(`BT /F1 7 Tf 42 66 Td (${escapePdfText('Scan/check hash online at /api/v1/verify/receipt/<receiptNo>?sig=' + verificationHash)}) Tj ET`);
    }

    // Footer divider & text
    cmds.push('0.82 0.85 0.89 RG 0.5 w 36 46 m 576 46 l S');
    cmds.push('0.39 0.45 0.55 rg');
    cmds.push(`BT /F1 8 Tf 42 32 Td (${escapePdfText(footerLine)}) Tj ET`);
    cmds.push(`BT /F1 8 Tf 522 32 Td (${escapePdfText(`Page ${pageIndex + 1} of ${totalPages}`)}) Tj ET`);

    return cmds.join('\n');
  });

  // Object layout:
  // 1: Catalog, 2: Pages, 3: Font F1, 4: Font F2, then pairs of (Page, ContentStream)
  const objects: string[] = [];
  const pageObjNums: number[] = [];
  for (let i = 0; i < totalPages; i++) {
    pageObjNums.push(5 + i * 2);
  }

  objects.push('1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj');
  objects.push(
    `2 0 obj << /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${totalPages} >> endobj`
  );
  objects.push('3 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj');
  objects.push('4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj');

  for (let i = 0; i < totalPages; i++) {
    const pageObj = 5 + i * 2;
    const contentObj = pageObj + 1;
    const stream = pageStreams[i];
    objects.push(
      `${pageObj} 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObj} 0 R >> endobj`
    );
    objects.push(
      `${contentObj} 0 obj << /Length ${Buffer.byteLength(stream, 'utf8')} >> stream\n${stream}\nendstream endobj`
    );
  }

  let body = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'utf8'));
    body += obj + '\n';
  }
  const xrefPos = Buffer.byteLength(body, 'utf8');
  body += `xref\n0 ${objects.length + 1}\n`;
  body += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    body += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  }
  body += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(body, 'utf8');
}

export class FinancePdfService {
  private readonly signingSecret: string;

  constructor(
    private readonly repo: FinanceRepository,
    config: ConfigService
  ) {
    this.signingSecret =
      process.env.PDF_SIGNING_SECRET?.trim() ||
      config.get().jwtAccessSecret ||
      crypto.randomBytes(32).toString('hex');
  }

  public computeReceiptSignature(input: {
    schoolId: string;
    receiptNumber: string;
    amount: number;
    paidAt: string;
  }): string {
    const payload = `${input.schoolId}|${input.receiptNumber}|${input.amount.toFixed(2)}|${input.paidAt}`;
    return crypto
      .createHmac('sha256', this.signingSecret)
      .update(payload)
      .digest('hex')
      .slice(0, 12)
      .toUpperCase();
  }

  public verifyReceiptSignature(receiptNumber: string, sig: string) {
    const payment = this.repo.findPaymentByReceiptNumber(receiptNumber);
    if (!payment || !payment.receiptNumber) {
      return { valid: false, reason: 'Receipt not found.' };
    }
    const expected = this.computeReceiptSignature({
      schoolId: payment.schoolId,
      receiptNumber: payment.receiptNumber,
      amount: payment.amount,
      paidAt: payment.paidAt,
    });
    const a = Buffer.from(expected);
    const b = Buffer.from(sig.trim().toUpperCase());
    const valid = a.length === b.length && crypto.timingSafeEqual(a, b);
    if (!valid) {
      return { valid: false, reason: 'Signature mismatch.' };
    }
    const school = this.repo.getDb().tables.schools.find((s) => s.id === payment.schoolId);
    return {
      valid: true,
      receiptNumber: payment.receiptNumber,
      schoolName: school?.name ?? 'School',
      amount: payment.amount,
      status: payment.status,
      paidAt: payment.paidAt,
      paymentMethod: payment.paymentMethod,
      verificationHash: expected,
    };
  }

  public generateReceiptPdf(
    ctx: AuthzContext,
    paymentId: string
  ): { buffer: Buffer; filename: string; verificationHash: string } {
    let actor;
    try {
      actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin', 'auditor', 'parent', 'student']);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'FINANCE_FORBIDDEN') {
        actor = resolveParentFinanceActor(ctx, this.repo.getDb());
      } else {
        throw err;
      }
    }
    const payment = this.repo.findPaymentById(actor.schoolId, paymentId);
    if (!payment) throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Payment not found.');

    if (actor.roleCategory === 'parent') {
      if (!payment.studentId) {
        throw new ApiError(403, 'CHILD_ACCESS_FORBIDDEN', 'Receipt is not linked to your child.');
      }
      assertParentGuardianLink(this.repo.getDb(), actor, payment.studentId);
    } else if (actor.roleCategory === 'student') {
      const settings = this.repo.getSettings(actor.schoolId, actor.organizationId);
      if (!settings.allowStudentView) {
        throw new ApiError(
          403,
          'STUDENT_FINANCE_VIEW_DISABLED',
          'Student fee receipt viewing is currently disabled by school settings.'
        );
      }
      const ownStudentId = resolveStudentIdForUser(this.repo.getDb(), actor);
      if (!payment.studentId || payment.studentId !== ownStudentId) {
        throw new ApiError(403, 'CHILD_ACCESS_FORBIDDEN', 'You can only download your own fee receipts.');
      }
    } else if (actor.roleCategory === 'campus_admin') {
      assertCampusScope(actor, payment.campusId);
    }

    const db = this.repo.getDb();
    const school = db.tables.schools.find((s) => s.id === actor.schoolId);
    const campus = payment.campusId
      ? db.tables.campuses.find((c) => c.id === payment.campusId)
      : null;
    const student = payment.studentId
      ? db.tables.students.find((s) => s.id === payment.studentId)
      : null;
    const currency = this.repo.getSchoolCurrency(actor.schoolId, actor.organizationId);
    const receiptNo = payment.receiptNumber ?? payment.id.slice(0, 8).toUpperCase();
    const verificationHash = this.computeReceiptSignature({
      schoolId: payment.schoolId,
      receiptNumber: receiptNo,
      amount: payment.amount,
      paidAt: payment.paidAt,
    });

    const allocations = this.repo.listAllocationsByPayment(actor.schoolId, payment.id);
    const lines: string[] = [
      '## Official Payment Receipt',
      `Receipt Number: ${receiptNo}`,
      `Date Paid: ${payment.paidAt.slice(0, 19).replace('T', ' ')} UTC`,
      `Status: ${payment.status.toUpperCase()}`,
      `Method: ${payment.paymentMethod.toUpperCase()}    Reference: ${payment.providerTxRef ?? 'N/A'}`,
      '---',
      '## Student & Campus Details',
      `Student: ${student ? [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' ') : 'Unallocated Suspense'}`,
      `Admission No: ${student?.admissionNumber ?? payment.accountRefEntered ?? 'N/A'}`,
      `Campus: ${campus?.name ?? 'Main Campus'}`,
      `Payer: ${payment.payerName ?? 'N/A'}    Phone: ${payment.payerPhone ?? 'N/A'}`,
      '---',
      '## Amount Received',
      `Total Paid: ${currency} ${payment.amount.toFixed(2)}`,
      '---',
      '## Votehead Allocation Breakdown',
    ];

    if (allocations.length === 0) {
      lines.push('No invoice allocations recorded (credited to balance or pending match).');
    } else {
      for (const alloc of allocations) {
        const inv = this.repo.findInvoiceById(actor.schoolId, alloc.invoiceId);
        const item = this.repo.store.studentInvoiceItems.find((i) => i.id === alloc.invoiceItemId);
        lines.push(
          `${inv?.invoiceNumber ?? 'INV'} | ${item?.description ?? 'Fee Item'} | ${currency} ${alloc.amountAllocated.toFixed(2)}`
        );
      }
    }

    lines.push('---');
    if (payment.signatureId) {
      lines.push(`Authorized Signature ID (Immutable): ${payment.signatureId}`);
      if (payment.signatureSha256Hex) {
        lines.push(`Signature SHA-256: ${payment.signatureSha256Hex.slice(0, 32)}...`);
      }
    }
    lines.push(`Verification Hash: ${verificationHash}`);
    lines.push(`Verify URL: /api/v1/verify/receipt/${receiptNo}?sig=${verificationHash}`);

    const buffer = buildMultiPagePdf(
      school?.name ?? 'Darasa360 School',
      `${campus?.name ?? 'Finance Office'} | Official Fee Receipt`,
      lines,
      `Issued by Darasa360 Finance | Tamper-Evident HMAC-SHA256: ${verificationHash}`,
      verificationHash
    );

    return { buffer, filename: `receipt-${receiptNo}.pdf`, verificationHash };
  }

  public generateStatementPdf(
    ctx: AuthzContext,
    studentId: string
  ): { buffer: Buffer; filename: string } {
    const db = this.repo.getDb();
    let actor;
    try {
      actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin', 'auditor', 'parent', 'student']);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'FINANCE_FORBIDDEN') {
        actor = resolveParentFinanceActor(ctx, db);
      } else {
        throw err;
      }
    }
    const student = db.tables.students.find(
      (s) => s.id === studentId && s.schoolId === actor.schoolId && s.deletedAt === null
    );
    if (!student) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');

    if (actor.roleCategory === 'parent') {
      assertParentGuardianLink(db, actor, studentId);
    } else if (actor.roleCategory === 'student') {
      const settings = this.repo.getSettings(actor.schoolId, actor.organizationId);
      if (!settings.allowStudentView) {
        throw new ApiError(
          403,
          'STUDENT_FINANCE_VIEW_DISABLED',
          'Student fee statement viewing is currently disabled by school settings.'
        );
      }
      const ownStudentId = resolveStudentIdForUser(db, actor);
      if (ownStudentId !== studentId) {
        throw new ApiError(403, 'CHILD_ACCESS_FORBIDDEN', 'You can only download your own fee statement.');
      }
    } else if (actor.roleCategory === 'campus_admin') {
      assertCampusScope(actor, student.campusId);
    }

    const school = db.tables.schools.find((s) => s.id === actor.schoolId);
    const campus = db.tables.campuses.find((c) => c.id === student.campusId);
    const currency = this.repo.getSchoolCurrency(actor.schoolId, actor.organizationId);

    const invoices = this.repo.store.studentInvoices
      .filter((i) => i.schoolId === actor.schoolId && i.studentId === studentId && i.status !== 'voided')
      .sort((a, b) => a.issuedAt.localeCompare(b.issuedAt));
    const payments = this.repo.store.feePayments
      .filter((p) => p.schoolId === actor.schoolId && p.studentId === studentId)
      .sort((a, b) => a.paidAt.localeCompare(b.paidAt));
    const adjustments = this.repo.store.feeAdjustments
      .filter((a) => a.schoolId === actor.schoolId && a.studentId === studentId && a.status === 'approved')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    const totalInvoiced = fromCents(invoices.reduce((acc, i) => acc + toCents(i.totalAmount), 0));
    const totalPaidOnInv = fromCents(invoices.reduce((acc, i) => acc + toCents(i.amountPaid), 0));
    const balanceDue = fromCents(Math.max(0, toCents(subtractMoney(totalInvoiced, totalPaidOnInv))));
    const creditAvail = this.repo.getAvailableCreditBalance(actor.schoolId, studentId);
    const fullName = [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' ');

    const lines: string[] = [
      '## Student Fee Account Statement',
      `Student: ${fullName} (${student.admissionNumber})`,
      `Grade: ${student.gradeLevel}${student.stream ? ' ' + student.stream : ''} | Campus: ${campus?.name ?? 'Main'}`,
      `Generated: ${new Date().toISOString().slice(0, 19).replace('T', ' ')} UTC`,
      '---',
      '## Account Summary',
      `Total Invoiced: ${currency} ${totalInvoiced.toFixed(2)}`,
      `Total Settled / Credited: ${currency} ${totalPaidOnInv.toFixed(2)}`,
      `Outstanding Balance: ${currency} ${balanceDue.toFixed(2)}`,
      `Available Overpayment Credit: ${currency} ${creditAvail.toFixed(2)}`,
      '---',
      '## Issued Invoices',
    ];

    if (invoices.length === 0) {
      lines.push('No invoices issued yet.');
    } else {
      for (const inv of invoices) {
        const due = fromCents(Math.max(0, toCents(inv.totalAmount) - toCents(inv.amountPaid)));
        lines.push(
          `${inv.invoiceNumber} | Due ${inv.dueDate} | Total ${currency} ${inv.totalAmount.toFixed(2)} | Bal ${currency} ${due.toFixed(2)} [${inv.status.toUpperCase()}]`
        );
      }
    }

    lines.push('---');
    lines.push('## Payments Received');
    if (payments.length === 0) {
      lines.push('No payments recorded yet.');
    } else {
      for (const p of payments) {
        lines.push(
          `${p.paidAt.slice(0, 10)} | ${p.receiptNumber ?? 'PENDING'} | ${p.paymentMethod.toUpperCase()} | ${currency} ${p.amount.toFixed(2)} [${p.status.toUpperCase()}]`
        );
      }
    }

    if (adjustments.length > 0) {
      lines.push('---');
      lines.push('## Approved Bursaries, Waivers & Reversals');
      for (const a of adjustments) {
        lines.push(
          `${a.createdAt.slice(0, 10)} | ${a.type.toUpperCase()} | ${a.referenceNo ?? '-'} | ${currency} ${a.amount.toFixed(2)}`
        );
      }
    }

    const buffer = buildMultiPagePdf(
      school?.name ?? 'Darasa360 School',
      `Official Fee Statement - ${student.admissionNumber}`,
      lines,
      `Generated by Darasa360 Finance | ${student.admissionNumber} | Balance: ${currency} ${balanceDue.toFixed(2)}`
    );

    return {
      buffer,
      filename: `statement-${student.admissionNumber.replace(/[^a-zA-Z0-9_-]/g, '')}.pdf`,
    };
  }
}
