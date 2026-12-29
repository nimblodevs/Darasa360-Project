import crypto from 'node:crypto';
import type { AuthzContext } from '../../../common/types/authz-context.ts';
import type { ConfigService } from '../../../config/config.service.ts';
import { ApiError } from '../../../core/errors.ts';
import {
  assertCampusScope,
  assertParentGuardianLink,
  resolveFinanceActor,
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

/**
 * Generates a standards-compliant, single-page PDF 1.4 buffer using built-in Helvetica fonts.
 * Zero external native dependencies and zero HTML/XSS rendering risk.
 */
function buildSimplePdf(title: string, subtitle: string, lines: string[], footerLine: string): Buffer {
  const cmds: string[] = [];
  // Header accent bar
  cmds.push('0.13 0.55 0.13 rg');
  cmds.push('36 742 540 50 re f');
  cmds.push('1 1 1 rg');
  cmds.push('BT /F2 16 Tf 50 770 Td (' + escapePdfText(title) + ') Tj ET');
  cmds.push('BT /F1 10 Tf 50 753 Td (' + escapePdfText(subtitle) + ') Tj ET');

  // Body text lines
  cmds.push('0.12 0.16 0.21 rg');
  let y = 716;
  const maxLines = 44;
  for (const line of lines.slice(0, maxLines)) {
    const isHeading = line.startsWith('## ');
    const isDivider = line.startsWith('---');
    if (isDivider) {
      cmds.push('0.82 0.85 0.89 RG 0.7 w');
      cmds.push(`36 ${y + 4} m 576 ${y + 4} l S`);
      y -= 12;
      continue;
    }
    if (isHeading) {
      cmds.push('BT /F2 11 Tf 42 ' + y + ' Td (' + escapePdfText(line.slice(3)) + ') Tj ET');
      y -= 16;
    } else {
      cmds.push('BT /F1 9.5 Tf 42 ' + y + ' Td (' + escapePdfText(line) + ') Tj ET');
      y -= 13.5;
    }
    if (y < 62) break;
  }

  // Footer
  cmds.push('0.82 0.85 0.89 RG 0.5 w 36 48 m 576 48 l S');
  cmds.push('0.39 0.45 0.55 rg');
  cmds.push('BT /F1 8 Tf 42 34 Td (' + escapePdfText(footerLine) + ') Tj ET');

  const streamContent = cmds.join('\n');
  const objects: string[] = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >> endobj',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj',
    `6 0 obj << /Length ${Buffer.byteLength(streamContent, 'utf8')} >> stream\n${streamContent}\nendstream endobj`,
  ];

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

  public generateReceiptPdf(ctx: AuthzContext, paymentId: string): { buffer: Buffer; filename: string; verificationHash: string } {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin', 'parent']);
    const payment = this.repo.findPaymentById(actor.schoolId, paymentId);
    if (!payment) throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Payment not found.');

    if (actor.roleCategory === 'parent') {
      if (!payment.studentId) {
        throw new ApiError(403, 'CHILD_ACCESS_FORBIDDEN', 'Receipt is not linked to your child.');
      }
      assertParentGuardianLink(this.repo.getDb(), actor, payment.studentId);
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
    lines.push(`Verification Hash: ${verificationHash}`);
    lines.push(`Verify URL: /api/v1/verify/receipt/${receiptNo}?sig=${verificationHash}`);

    const buffer = buildSimplePdf(
      school?.name ?? 'Darasa360 School',
      `${campus?.name ?? 'Finance Office'} | Official Fee Receipt`,
      lines,
      `Issued by Darasa360 Finance | Tamper-Evident HMAC-SHA256: ${verificationHash}`
    );

    return { buffer, filename: `receipt-${receiptNo}.pdf`, verificationHash };
  }

  public generateStatementPdf(ctx: AuthzContext, studentId: string): { buffer: Buffer; filename: string } {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin', 'parent']);
    const db = this.repo.getDb();
    const student = db.tables.students.find(
      (s) => s.id === studentId && s.schoolId === actor.schoolId && s.deletedAt === null
    );
    if (!student) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');

    if (actor.roleCategory === 'parent') {
      assertParentGuardianLink(db, actor, studentId);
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
      lines.push('## Approved Bursaries, Waivers & Credit Notes');
      for (const a of adjustments) {
        lines.push(
          `${a.createdAt.slice(0, 10)} | ${a.type.toUpperCase()} | ${a.referenceNo ?? '-'} | ${currency} ${a.amount.toFixed(2)}`
        );
      }
    }

    const buffer = buildSimplePdf(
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
