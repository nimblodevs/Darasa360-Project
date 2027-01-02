import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import QRCode from 'qrcode';
import type { ConfigService } from '../../../config/config.service.ts';
import type { PayrollEntryRecord, PayrollRunRecord, SchoolPayrollSettingsRecord } from '../payroll.types.ts';

export const PAYSLIP_TEMPLATE_VERSION = 1;

function kes(cents: number): string {
  const val = cents / 100;
  return val.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export interface P9AMonthRow {
  month: number;
  basicSalaryCents: number; // Col A
  benefitsNonCashCents: number; // Col B
  valueOfQuartersCents: number; // Col C
  totalGrossPayCents: number; // Col D
  definedContrib30PctCents: number; // Col E1
  definedContribActualCents: number; // Col E2
  definedContribFixedCents: number; // Col E3
  ownerOccupiedInterestCents: number; // Col F
  retirementAndOwnerTotalCents: number; // Col G
  chargeablePayCents: number; // Col H
  taxChargedCents: number; // Col J
  personalReliefCents: number; // Col K1
  insuranceReliefCents: number; // Col K2
  payeTaxCents: number; // Col L
}

export class PayslipPdfEngine {
  private readonly appBaseUrl: string;

  constructor(config: ConfigService) {
    const cfg = config.get();
    this.appBaseUrl = (cfg.appUrl || 'http://localhost:3000').replace(/\/+$/, '');
  }

  public async renderPayslipPdf(input: {
    schoolName: string;
    settings: SchoolPayrollSettingsRecord;
    run: PayrollRunRecord;
    entry: PayrollEntryRecord;
    signaturePng?: Buffer | null;
  }): Promise<Buffer> {
    const { schoolName, settings, run, entry } = input;
    const doc = await PDFDocument.create();
    const page = doc.addPage([595.28, 841.89]); // A4 portrait
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
    const mono = await doc.embedFont(StandardFonts.Courier);

    const forest = rgb(0.133, 0.545, 0.133); // #228B22
    const dark = rgb(0.06, 0.09, 0.16);
    const muted = rgb(0.39, 0.45, 0.55);
    const border = rgb(0.85, 0.88, 0.91);
    const lightBg = rgb(0.97, 0.98, 0.99);

    const periodLabel = `${MONTH_NAMES[run.periodMonth - 1] ?? run.periodMonth} ${run.periodYear}`;

    // Header band
    page.drawRectangle({ x: 0, y: 765, width: 595.28, height: 76.89, color: forest });
    page.drawText(schoolName.toUpperCase(), {
      x: 40,
      y: 806,
      size: 16,
      font: fontBold,
      color: rgb(1, 1, 1),
    });
    page.drawText(`OFFICIAL PAYSLIP  •  ${periodLabel.toUpperCase()}`, {
      x: 40,
      y: 784,
      size: 10,
      font,
      color: rgb(0.9, 0.98, 0.9),
    });
    page.drawText(`RUN: ${run.runNumber}`, {
      x: 430,
      y: 806,
      size: 9,
      font: mono,
      color: rgb(1, 1, 1),
    });
    if (settings.employerKraPin) {
      page.drawText(`PIN: ${settings.employerKraPin}`, {
        x: 430,
        y: 786,
        size: 9,
        font: mono,
        color: rgb(0.9, 0.98, 0.9),
      });
    }

    // Employee metadata block
    let y = 738;
    page.drawRectangle({ x: 40, y: y - 78, width: 515.28, height: 84, color: lightBg, borderColor: border, borderWidth: 1 });
    const leftMeta = [
      ['Employee Name', entry.fullName],
      ['Staff Number', entry.staffNumber],
      ['Department', entry.department || '—'],
      ['Designation', entry.designation || '—'],
    ];
    const rightMeta = [
      ['KRA PIN', entry.kraPin || '—'],
      ['NSSF No.', entry.nssfNumber || '—'],
      ['SHA / SHIF No.', entry.shaNumber || '—'],
      ['Pay Channel', entry.paymentChannel === 'MPESA' ? `M-Pesa (${entry.mpesaPhoneMasked || '****'})` : `Bank (${entry.bankAccountMasked || '****'})`],
    ];
    leftMeta.forEach(([k, v], idx) => {
      const ry = y - 14 - idx * 18;
      page.drawText(k, { x: 52, y: ry, size: 8.5, font: fontBold, color: muted });
      page.drawText(String(v).slice(0, 34), { x: 145, y: ry, size: 9, font, color: dark });
    });
    rightMeta.forEach(([k, v], idx) => {
      const ry = y - 14 - idx * 18;
      page.drawText(k, { x: 315, y: ry, size: 8.5, font: fontBold, color: muted });
      page.drawText(String(v).slice(0, 30), { x: 405, y: ry, size: 9, font: mono, color: dark });
    });

    y = 635;

    // Two-column Earnings & Deductions table
    const colW = 248;
    page.drawText('EARNINGS', { x: 40, y, size: 9.5, font: fontBold, color: forest });
    page.drawText('DEDUCTIONS', { x: 307, y, size: 9.5, font: fontBold, color: rgb(0.75, 0.15, 0.15) });
    y -= 6;
    page.drawLine({ start: { x: 40, y }, end: { x: 40 + colW, y }, thickness: 1, color: forest });
    page.drawLine({ start: { x: 307, y }, end: { x: 307 + colW, y }, thickness: 1, color: rgb(0.75, 0.15, 0.15) });

    const earnings: Array<[string, number]> = (
      [
        ['Basic Salary', entry.proratedBasicSalaryCents],
        ['Housing Allowance', entry.proratedHousingAllowanceCents],
        ['Transport Allowance', entry.proratedTransportAllowanceCents],
        ['Other Fixed Allowances', entry.proratedOtherAllowancesCents],
        ['Overtime', entry.overtimeCents],
        ['Bonus / Commission', entry.bonusCents],
        ['Leave Pay', entry.leavePayCents],
        ...entry.lineItems
          .filter((i) => i.type === 'ALLOWANCE')
          .map((i): [string, number] => [i.label, i.amountCents]),
      ] as Array<[string, number]>
    ).filter(([, amt]) => amt > 0);

    const isRbaTier2 =
      (entry.nssfTier2Destination ?? (settings.nssfTier2ContractedOut ? 'RBA_SCHEME' : 'NSSF')) ===
      'RBA_SCHEME';

    const deductions: Array<[string, number]> = (
      [
        ['NSSF Tier I (Employee)', entry.nssfTier1EmployeeCents],
        [isRbaTier2 ? 'NSSF Tier II (RBA Scheme)' : 'NSSF Tier II (NSSF)', entry.nssfTier2EmployeeCents],
        ['SHIF / SHA (2.75%)', entry.shifEmployeeCents],
        ['Affordable Housing Levy (1.5%)', entry.housingLevyEmployeeCents],
        ['PAYE Income Tax', entry.netPayeCents],
        ['Voluntary RBA Pension', entry.voluntaryPensionCents],
        ['Post-Ret. Medical Fund', entry.postRetirementMedicalFundCents],
        ['HELB Loan Recovery', entry.helbDeductionCents],
        ['Sacco / Welfare', entry.saccoDeductionCents],
        ['Salary Advance / Loan', entry.advanceRecoveryCents],
        ...entry.lineItems
          .filter((i) => i.type === 'DEDUCTION')
          .map((i): [string, number] => [i.label, i.amountCents]),
      ] as Array<[string, number]>
    ).filter(([, amt]) => amt > 0);

    let ey = y - 18;
    for (const [label, amt] of earnings) {
      page.drawText(label.slice(0, 28), { x: 40, y: ey, size: 8.5, font, color: dark });
      const val = kes(amt);
      const w = mono.widthOfTextAtSize(val, 8.5);
      page.drawText(val, { x: 40 + colW - w, y: ey, size: 8.5, font: mono, color: dark });
      ey -= 16;
    }

    let dy = y - 18;
    for (const [label, amt] of deductions) {
      page.drawText(label.slice(0, 28), { x: 307, y: dy, size: 8.5, font, color: dark });
      const val = kes(amt);
      const w = mono.widthOfTextAtSize(val, 8.5);
      page.drawText(val, { x: 307 + colW - w, y: dy, size: 8.5, font: mono, color: dark });
      dy -= 16;
    }

    const rowBottom = Math.min(ey, dy) - 10;
    page.drawLine({ start: { x: 40, y: rowBottom }, end: { x: 555.28, y: rowBottom }, thickness: 0.8, color: border });

    // Totals row
    const ty = rowBottom - 16;
    page.drawText('GROSS PAY (KES)', { x: 40, y: ty, size: 9, font: fontBold, color: dark });
    const grossText = kes(entry.grossPayCents);
    page.drawText(grossText, { x: 40 + colW - mono.widthOfTextAtSize(grossText, 9), y: ty, size: 9, font: mono, color: dark });

    page.drawText('TOTAL DEDUCTIONS', { x: 307, y: ty, size: 9, font: fontBold, color: dark });
    const dedText = kes(entry.totalDeductionsCents);
    page.drawText(dedText, { x: 307 + colW - mono.widthOfTextAtSize(dedText, 9), y: ty, size: 9, font: mono, color: dark });

    // Net Pay highlight box
    const netY = ty - 52;
    page.drawRectangle({ x: 40, y: netY, width: 515.28, height: 38, color: rgb(0.93, 0.98, 0.93), borderColor: forest, borderWidth: 1.2 });
    page.drawText('NET PAY DISBURSED (KES)', { x: 54, y: netY + 14, size: 11, font: fontBold, color: forest });
    const netStr = `KES ${kes(entry.netPayCents)}`;
    page.drawText(netStr, {
      x: 541 - mono.widthOfTextAtSize(netStr, 14),
      y: netY + 12,
      size: 14,
      font: mono,
      color: forest,
    });

    // Tax computation & employer contribution summary
    const taxY = netY - 24;
    page.drawText('TAX COMPUTATION & EMPLOYER CONTRIBUTIONS (INFORMATIONAL)', { x: 40, y: taxY, size: 8, font: fontBold, color: muted });
    const summaryPairs = [
      ['Taxable Pay', kes(entry.taxableIncomeCents)],
      ['Gross PAYE', kes(entry.grossPayeCents)],
      ['Personal Relief', kes(entry.personalReliefCents)],
      ['Insurance Relief', kes(entry.insuranceReliefCents)],
      ['NSSF (Employer)', kes(entry.nssfTotalEmployerCents)],
      ['AHL (Employer 1.5%)', kes(entry.housingLevyEmployerCents)],
      ['NITA Levy (Employer)', kes(entry.nitaEmployerLevyCents)],
      ['Total Cost-to-Company', kes(entry.totalCostToCompanyCents)],
    ];
    summaryPairs.forEach(([k, v], i) => {
      const col = i < 4 ? 0 : 1;
      const row = i % 4;
      const sx = col === 0 ? 40 : 307;
      const sy = taxY - 16 - row * 14;
      page.drawText(k, { x: sx, y: sy, size: 8, font, color: muted });
      page.drawText(v, { x: sx + colW - mono.widthOfTextAtSize(v, 8), y: sy, size: 8, font: mono, color: dark });
    });

    // Optional authorized signature
    if (input.signaturePng) {
      try {
        const sigImg = await doc.embedPng(input.signaturePng);
        page.drawImage(sigImg, { x: 40, y: 120, width: 120, height: 38 });
        page.drawLine({ start: { x: 40, y: 118 }, end: { x: 185, y: 118 }, thickness: 0.6, color: muted });
        page.drawText('Authorized Signatory', { x: 40, y: 106, size: 7.5, font, color: muted });
      } catch {
        // Gracefully omit malformed signature PNG
      }
    }

    // QR Code verification panel
    const verifyUrl = `${this.appBaseUrl}/verify-payslip/${encodeURIComponent(entry.verificationHash)}`;
    const qrDataUrl = await QRCode.toDataURL(verifyUrl, { margin: 1, width: 160 });
    const qrBytes = Buffer.from(qrDataUrl.split(',')[1], 'base64');
    const qrImg = await doc.embedPng(qrBytes);
    page.drawImage(qrImg, { x: 475, y: 74, width: 80, height: 80 });
    page.drawText('Scan to verify authenticity', { x: 452, y: 62, size: 7, font, color: muted });
    page.drawText(`Code: ${entry.verificationHash.slice(0, 16)}…`, { x: 452, y: 50, size: 6.5, font: mono, color: muted });

    // Footer
    page.drawLine({ start: { x: 40, y: 40 }, end: { x: 555.28, y: 40 }, thickness: 0.5, color: border });
    page.drawText(
      `Generated by Darasa360° Payroll Engine (Template v${PAYSLIP_TEMPLATE_VERSION}) • Bank accounts masked for security • Paid ref: ${run.disbursementReference || '—'}`,
      { x: 40, y: 26, size: 7, font, color: muted }
    );

    const bytes = await doc.save();
    return Buffer.from(bytes);
  }

  /**
   * Renders Landscape A4 KRA Form P9A (Columns A–L) Tax Deduction Card.
   */
  public async renderKraP9aPdf(input: {
    schoolName: string;
    employerKraPin: string;
    taxYear: number;
    staffName: string;
    staffKraPin: string;
    staffNumber: string;
    months: P9AMonthRow[];
  }): Promise<Buffer> {
    const doc = await PDFDocument.create();
    const page = doc.addPage([841.89, 595.28]); // A4 landscape
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
    const mono = await doc.embedFont(StandardFonts.Courier);

    const dark = rgb(0.06, 0.09, 0.16);
    const muted = rgb(0.39, 0.45, 0.55);
    const forest = rgb(0.133, 0.545, 0.133);
    const border = rgb(0.8, 0.84, 0.88);

    page.drawText('KENYA REVENUE AUTHORITY — FORM P9A (TAX DEDUCTION CARD)', {
      x: 32,
      y: 556,
      size: 13,
      font: fontBold,
      color: forest,
    });
    page.drawText(`YEAR: ${input.taxYear}`, { x: 740, y: 556, size: 11, font: fontBold, color: dark });

    page.drawText(`Employer: ${input.schoolName}`, { x: 32, y: 534, size: 9, font: fontBold, color: dark });
    page.drawText(`Employer PIN: ${input.employerKraPin || '—'}`, { x: 32, y: 520, size: 8.5, font: mono, color: muted });
    page.drawText(`Employee: ${input.staffName} (${input.staffNumber})`, { x: 430, y: 534, size: 9, font: fontBold, color: dark });
    page.drawText(`Employee PIN: ${input.staffKraPin || '—'}`, { x: 430, y: 520, size: 8.5, font: mono, color: muted });

    const headers = [
      { label: 'MONTH', w: 58 },
      { label: 'A Basic', w: 62 },
      { label: 'B NonCash', w: 56 },
      { label: 'C Qtrs', w: 46 },
      { label: 'D Gross', w: 66 },
      { label: 'E1 30%', w: 58 },
      { label: 'E2 Actual', w: 58 },
      { label: 'E3 Fixed', w: 56 },
      { label: 'F Mort/Med', w: 60 },
      { label: 'G Deduct', w: 60 },
      { label: 'H Taxable', w: 66 },
      { label: 'J Tax', w: 56 },
      { label: 'K1+K2 Rel', w: 56 },
      { label: 'L PAYE', w: 64 },
    ];

    let y = 492;
    let x = 24;
    page.drawRectangle({ x: 24, y: y - 4, width: 794, height: 22, color: rgb(0.93, 0.96, 0.93), borderColor: border, borderWidth: 0.7 });
    for (const h of headers) {
      page.drawText(h.label, { x: x + 3, y: y + 4, size: 6.5, font: fontBold, color: dark });
      x += h.w;
    }

    const totals = {
      a: 0, b: 0, c: 0, d: 0, e1: 0, e2: 0, e3: 0, f: 0, g: 0, h: 0, j: 0, k: 0, l: 0,
    };

    for (let i = 0; i < input.months.length; i += 1) {
      const m = input.months[i];
      y -= 24;
      x = 24;
      if (i % 2 === 1) {
        page.drawRectangle({ x: 24, y: y - 4, width: 794, height: 22, color: rgb(0.975, 0.98, 0.99) });
      }
      page.drawLine({ start: { x: 24, y: y - 4 }, end: { x: 818, y: y - 4 }, thickness: 0.4, color: border });

      const kSum = m.personalReliefCents + m.insuranceReliefCents;
      totals.a += m.basicSalaryCents;
      totals.b += m.benefitsNonCashCents;
      totals.c += m.valueOfQuartersCents;
      totals.d += m.totalGrossPayCents;
      totals.e1 += m.definedContrib30PctCents;
      totals.e2 += m.definedContribActualCents;
      totals.e3 += m.definedContribFixedCents;
      totals.f += m.ownerOccupiedInterestCents;
      totals.g += m.retirementAndOwnerTotalCents;
      totals.h += m.chargeablePayCents;
      totals.j += m.taxChargedCents;
      totals.k += kSum;
      totals.l += m.payeTaxCents;

      const vals = [
        MONTH_NAMES[m.month - 1]?.slice(0, 3).toUpperCase() ?? String(m.month),
        kes(m.basicSalaryCents),
        kes(m.benefitsNonCashCents),
        kes(m.valueOfQuartersCents),
        kes(m.totalGrossPayCents),
        kes(m.definedContrib30PctCents),
        kes(m.definedContribActualCents),
        kes(m.definedContribFixedCents),
        kes(m.ownerOccupiedInterestCents),
        kes(m.retirementAndOwnerTotalCents),
        kes(m.chargeablePayCents),
        kes(m.taxChargedCents),
        kes(kSum),
        kes(m.payeTaxCents),
      ];
      headers.forEach((h, idx) => {
        page.drawText(vals[idx], { x: x + 3, y: y + 4, size: 6.3, font: idx === 0 ? fontBold : mono, color: dark });
        x += h.w;
      });
    }

    // Annual totals row
    y -= 26;
    x = 24;
    page.drawRectangle({ x: 24, y: y - 4, width: 794, height: 24, color: rgb(0.92, 0.96, 0.92), borderColor: forest, borderWidth: 1 });
    const tvals = [
      'TOTAL',
      kes(totals.a), kes(totals.b), kes(totals.c), kes(totals.d),
      kes(totals.e1), kes(totals.e2), kes(totals.e3), kes(totals.f),
      kes(totals.g), kes(totals.h), kes(totals.j), kes(totals.k), kes(totals.l),
    ];
    headers.forEach((h, idx) => {
      page.drawText(tvals[idx], { x: x + 3, y: y + 5, size: 6.3, font: idx === 0 ? fontBold : mono, color: forest });
      x += h.w;
    });

    page.drawText(
      `Total Chargeable Pay (Col H): KES ${kes(totals.h)}    |    Total PAYE Tax Deducted (Col L): KES ${kes(totals.l)}    |    Generated by Darasa360°`,
      { x: 24, y: 42, size: 8, font: fontBold, color: muted }
    );

    const bytes = await doc.save();
    return Buffer.from(bytes);
  }
}
