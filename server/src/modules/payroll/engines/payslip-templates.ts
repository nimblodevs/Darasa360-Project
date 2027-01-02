import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import QRCode from 'qrcode';
import type {
  PayrollEntryRecord,
  PayrollRunRecord,
  PayslipTemplateKey,
  SchoolPayrollSettingsRecord,
} from '../payroll.types.ts';
import type { PayslipSchoolMeta, PayslipYtdSummary } from './payslip-pdf.engine.ts';
import { prorateAmountCents } from './proration.engine.ts';

export interface PayslipTemplateMeta {
  key: PayslipTemplateKey;
  name: string;
  tagline: string;
  description: string;
  bestFor: string;
}

export const PAYSLIP_TEMPLATE_CATALOG: PayslipTemplateMeta[] = [
  {
    key: 'EXECUTIVE_GRID',
    name: 'Executive Grid',
    tagline: 'Stacked Earnings & Deductions with inline PAYE',
    description: 'Branded masthead, 8-field employee info, full-width Earnings (including Taxable Pay computation) followed by Deductions (including PAYE computation), Net Pay, and QR verification.',
    bestFor: 'Digital distribution & board-ready statements',
  },
  {
    key: 'CLASSIC_STATEMENT',
    name: 'Classic Statement',
    tagline: 'Centered institutional single-column slip',
    description: 'Traditional centered header with horizontal rules, sequential Taxable Earnings, Net Taxable Pay, Tax Charged, Deductions, and Bank details.',
    bestFor: 'Black-and-white office printing & formal filing',
  },
  {
    key: 'COMPACT_SLIP',
    name: 'Compact Slip',
    tagline: 'Streamlined narrow continuous-style column',
    description: 'Left-aligned narrow slip layout with logo, crisp equals-sign rules, tightly stacked Earnings, Tax Reliefs, Deductions, and Net Pay.',
    bestFor: 'Quick viewing, half-page cuts, or low-ink printing',
  },
  {
    key: 'MODERN_SPLIT',
    name: 'Modern Split',
    tagline: 'Minimalist hairline ledger with Net Pay hero',
    description: 'Airy two-column masthead with prominent Net Pay summary, borderless hairline tables, horizontal PAYE waterfall, and clean verification footer.',
    bestFor: 'Minimalist ink-light digital payslips',
  },
  {
    key: 'FORMAL_VOUCHER',
    name: 'Formal Voucher',
    tagline: 'Framed school bursar payment voucher',
    description: 'Double-bordered voucher frame, 4-column Particulars/Earnings/Deductions ledger, Amount in Words band, and dual Bursar & Employee signature blocks.',
    bestFor: 'Signed paper copies & audit binder archives',
  },
];

export interface PayslipRenderInput {
  schoolName: string;
  settings: SchoolPayrollSettingsRecord;
  run: PayrollRunRecord;
  entry: PayrollEntryRecord;
  signaturePng?: Buffer | null;
  bankName?: string | null;
  schoolMeta?: PayslipSchoolMeta | null;
  ytd?: PayslipYtdSummary | null;
  appBaseUrl: string;
  templateVersion: number;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function kes(cents: number): string {
  return (cents / 100).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatShortDate(isoOrDate: string | Date | null | undefined): string {
  if (!isoOrDate) return '—';
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '—';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(d.getUTCDate()).padStart(2, '0')} ${months[d.getUTCMonth()] ?? ''} ${d.getUTCFullYear()}`;
}

function formatMonthBounds(year: number, month: number): string {
  const shortMon = (MONTH_NAMES[month - 1] ?? 'Jan').slice(0, 3);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${shortMon} 1, ${year} To ${shortMon} ${lastDay}, ${year}`;
}

function formatPrintTimestamp(date: Date): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mon = months[date.getMonth()] ?? 'Jan';
  let hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  return `${mon} ${date.getDate()}, ${date.getFullYear()} ${hours}:${minutes} ${ampm}`;
}

function numberToWordsInt(n: number): string {
  if (n === 0) return 'Zero';
  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const belowThousand = (num: number): string => {
    if (num === 0) return '';
    if (num < 20) return ones[num];
    if (num < 100) {
      const rem = num % 10;
      return `${tens[Math.floor(num / 10)]}${rem ? `-${ones[rem]}` : ''}`;
    }
    const rem = num % 100;
    return `${ones[Math.floor(num / 100)]} Hundred${rem ? ` ${belowThousand(rem)}` : ''}`;
  };
  const scales: Array<[number, string]> = [
    [1_000_000_000, 'Billion'],
    [1_000_000, 'Million'],
    [1_000, 'Thousand'],
    [1, ''],
  ];
  let remaining = Math.floor(Math.abs(n));
  const parts: string[] = [];
  for (const [div, label] of scales) {
    if (remaining >= div) {
      const chunk = Math.floor(remaining / div);
      remaining %= div;
      parts.push(`${belowThousand(chunk)}${label ? ` ${label}` : ''}`);
    }
  }
  return parts.join(' ');
}

function amountInWordsKes(cents: number): string {
  const safe = Math.max(0, Math.round(cents));
  const shillings = Math.floor(safe / 100);
  const cts = safe % 100;
  return cts === 0
    ? `Kenya Shillings ${numberToWordsInt(shillings)} Only`
    : `Kenya Shillings ${numberToWordsInt(shillings)} and ${numberToWordsInt(cts)} Cents Only`;
}

function extractInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((p) => /[a-zA-Z0-9]/.test(p));
  if (parts.length === 0) return 'D3';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function fitText(text: string, font: PDFFont, size: number, maxWidth: number): string {
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 2 && font.widthOfTextAtSize(`${trimmed}...`, size) > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}...`;
}

function drawRight(
  page: PDFPage,
  text: string,
  rightX: number,
  y: number,
  font: PDFFont,
  size: number,
  color: ReturnType<typeof rgb>
): void {
  page.drawText(text, {
    x: rightX - font.widthOfTextAtSize(text, size),
    y,
    size,
    font,
    color,
  });
}

function drawCentered(
  page: PDFPage,
  text: string,
  centerX: number,
  y: number,
  font: PDFFont,
  size: number,
  color: ReturnType<typeof rgb>,
  maxWidth = 500
): void {
  const safe = fitText(text, font, size, maxWidth);
  page.drawText(safe, {
    x: centerX - font.widthOfTextAtSize(safe, size) / 2,
    y,
    size,
    font,
    color,
  });
}

function collectLineItems(entry: PayrollEntryRecord, settings: SchoolPayrollSettingsRecord) {
  const isRbaTier2 =
    (entry.nssfTier2Destination ?? (settings.nssfTier2ContractedOut ? 'RBA_SCHEME' : 'NSSF')) ===
    'RBA_SCHEME';
  const tier2Label = isRbaTier2
    ? settings.rbaSchemeName
      ? `NSSF Tier II (${settings.rbaSchemeName})`
      : 'NSSF Tier II (RBA Scheme)'
    : 'NSSF Tier II (6%)';

  const resolveLineItemCents = (item: PayrollEntryRecord['lineItems'][number]): number =>
    item.isProratable && entry.totalPeriodDays > 0
      ? prorateAmountCents(item.amountCents, {
          totalPeriodDays: entry.totalPeriodDays,
          employedDays: entry.employedDays,
          unpaidLeaveDays: entry.unpaidLeaveDays,
          payableDays: entry.payableDays,
          isProrated: entry.isProrated,
        })
      : item.amountCents;

  const earnings: Array<[string, number]> = (
    [
      ['Basic Salary', entry.proratedBasicSalaryCents],
      ['Housing Allowance', entry.proratedHousingAllowanceCents],
      ['Transport Allowance', entry.proratedTransportAllowanceCents],
      ['Other Fixed Allowances', entry.proratedOtherAllowancesCents],
      ['Overtime Pay', entry.overtimeCents],
      ['Bonus / Commission', entry.bonusCents],
      ['Leave Pay / Allowance', entry.leavePayCents],
      ...entry.lineItems
        .filter((i) => i.type === 'ALLOWANCE')
        .map((i): [string, number] => [i.label, resolveLineItemCents(i)]),
    ] as Array<[string, number]>
  ).filter(([, amt]) => amt > 0);

  const customDeductionItems = entry.lineItems.filter((i) => i.type === 'DEDUCTION');
  const postTaxCustomSum = customDeductionItems
    .filter((i) => !i.isPreTax)
    .reduce((acc, i) => acc + resolveLineItemCents(i), 0);
  const residualOtherPostTax = Math.max(0, entry.otherPostTaxDeductionsCents - postTaxCustomSum);

  const deductions: Array<[string, number]> = (
    [
      ['NSSF Tier I (6%)', entry.nssfTier1EmployeeCents],
      [tier2Label, entry.nssfTier2EmployeeCents],
      ['SHIF / SHA (2.75%)', entry.shifEmployeeCents],
      ['Affordable Housing Levy (1.5%)', entry.housingLevyEmployeeCents],
      ['P.A.Y.E. Income Tax', entry.netPayeCents],
      ['Voluntary RBA Pension', entry.voluntaryPensionCents],
      ['Post-Retirement Medical (PRMF)', entry.postRetirementMedicalFundCents],
      ['HELB Loan Recovery', entry.helbDeductionCents],
      ['Sacco / Staff Welfare', entry.saccoDeductionCents],
      ['Salary Advance / Loan Recovery', entry.advanceRecoveryCents],
      ['Other Post-Tax Deductions', residualOtherPostTax],
      ...customDeductionItems.map((i): [string, number] => [i.label, resolveLineItemCents(i)]),
    ] as Array<[string, number]>
  ).filter(([, amt]) => amt > 0);

  return { earnings, deductions, isRbaTier2 };
}

function formatPayslipLeaveSummary(entry: PayrollEntryRecord): string | null {
  const parts: string[] = [];
  if ((entry.unpaidLeaveDays ?? 0) > 0) {
    parts.push(`Unpaid Leave Deducted: ${entry.unpaidLeaveDays}d`);
  }
  if ((entry.halfPaySickDays ?? 0) > 0) {
    parts.push(`Half-Pay Sick: ${entry.halfPaySickDays}d`);
  }
  if (entry.annualLeaveBalanceDays !== undefined && entry.annualLeaveBalanceDays !== null) {
    parts.push(`Annual Leave Bal: ${entry.annualLeaveBalanceDays}d`);
  }
  if ((entry.leaveEncashmentDays ?? 0) > 0) {
    parts.push(`Leave Encashed: ${entry.leaveEncashmentDays}d`);
  }
  return parts.length > 0 ? parts.join('  ·  ') : null;
}

function formatAddressLine(meta?: PayslipSchoolMeta | null): string {
  const countyPart =
    meta?.county && !(meta?.poAddress ?? '').toLowerCase().includes(meta.county.toLowerCase())
      ? meta.county
      : null;
  return [meta?.poAddress, countyPart].filter(Boolean).join(', ') || 'Kenya';
}

async function embedQr(doc: PDFDocument, appBaseUrl: string, verificationHash: string) {
  const verifyUrl = `${appBaseUrl}/verify-payslip/${encodeURIComponent(verificationHash)}`;
  const qrDataUrl = await QRCode.toDataURL(verifyUrl, { margin: 1, width: 160 });
  const qrBytes = Buffer.from(qrDataUrl.split(',')[1], 'base64');
  return doc.embedPng(qrBytes);
}

async function drawSchoolMark(
  doc: PDFDocument,
  page: PDFPage,
  schoolName: string,
  meta: PayslipSchoolMeta | null | undefined,
  x: number,
  y: number,
  size: number,
  bgColor: ReturnType<typeof rgb>,
  fontBold: PDFFont
): Promise<void> {
  if (meta?.logoDataUrl && meta.logoDataUrl.startsWith('data:image/')) {
    try {
      const [header, b64] = meta.logoDataUrl.split(',');
      if (b64) {
        const bytes = Buffer.from(b64, 'base64');
        const img = header.includes('png') ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
        const scale = Math.min(size / img.width, size / img.height);
        const iw = img.width * scale;
        const ih = img.height * scale;
        page.drawImage(img, {
          x: x + (size - iw) / 2,
          y: y + (size - ih) / 2,
          width: iw,
          height: ih,
        });
        return;
      }
    } catch {
      // Fallback to monogram badge
    }
  }
  page.drawRectangle({ x, y, width: size, height: size, color: bgColor });
  const initials = extractInitials(schoolName);
  const fSize = Math.round(size * 0.39);
  page.drawText(initials, {
    x: x + (size - fontBold.widthOfTextAtSize(initials, fSize)) / 2,
    y: y + (size - fSize) / 2 + 1,
    size: fSize,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
}

// =====================================================================
// TEMPLATE 2: CLASSIC STATEMENT (Centered institutional single-column)
// Inspired by sample 1 — crisp serif/bold B&W formal statement
// =====================================================================
export async function renderClassicStatementPdf(input: PayslipRenderInput): Promise<Buffer> {
  const { schoolName, settings, run, entry, bankName, schoolMeta, appBaseUrl } = input;
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  const serifBold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const serifItalic = await doc.embedFont(StandardFonts.TimesRomanItalic);

  const black = rgb(0.05, 0.05, 0.05);
  const charcoal = rgb(0.22, 0.22, 0.22);
  const muted = rgb(0.42, 0.42, 0.42);
  const rule = rgb(0.35, 0.35, 0.35);
  const lightRule = rgb(0.72, 0.72, 0.72);

  const pageW = 595.28;
  const cx = pageW / 2;
  const mx = 42;
  const rightX = pageW - mx;
  const amtRightX = 438;
  const amtLineLeft = 328;
  const daysRightX = rightX - 4;

  // Centered Institutional Masthead
  let y = 796;
  drawCentered(page, schoolName.toUpperCase(), cx, y, serifBold, 12.5, black, 480);
  y -= 13;
  drawCentered(page, `Address: ${formatAddressLine(schoolMeta)}`, cx, y, serifBold, 8.8, black, 480);
  y -= 11;
  drawCentered(
    page,
    `Tel: ${schoolMeta?.phoneNumber || '—'}${settings.employerKraPin ? `   |   KRA PIN: ${settings.employerKraPin.toUpperCase()}` : ''}`,
    cx,
    y,
    serifBold,
    8.5,
    black,
    480
  );
  y -= 11;
  drawCentered(
    page,
    `Email: ${schoolMeta?.email || '—'}${settings.employerNssfCode ? `   |   NSSF: ${settings.employerNssfCode}` : ''}${settings.employerShaCode ? `   |   SHA: ${settings.employerShaCode}` : ''}`,
    cx,
    y,
    serifBold,
    8.2,
    charcoal,
    480
  );

  // Stacked Horizontal Header Rules
  y -= 7;
  page.drawLine({ start: { x: mx, y }, end: { x: rightX, y }, thickness: 0.7, color: rule });
  y -= 12.5;
  drawCentered(page, 'PAY SLIP', cx, y, serifBold, 10.5, black);
  y -= 4;
  page.drawLine({ start: { x: mx, y }, end: { x: rightX, y }, thickness: 0.7, color: rule });
  y -= 12.5;
  drawCentered(
    page,
    `Pay Period :  ${formatMonthBounds(run.periodYear, run.periodMonth)}`,
    cx,
    y,
    serifBold,
    9.8,
    black
  );
  y -= 4;
  page.drawLine({ start: { x: mx, y }, end: { x: rightX, y }, thickness: 0.7, color: rule });
  y -= 12.5;
  drawCentered(page, run.status === 'PAID' ? 'APPROVED & PAID' : run.status, cx, y, serifBold, 9.2, black);

  // Colon-aligned Employee Block
  y -= 15;
  const profileRows: Array<[string, string]> = [
    ['Name', entry.fullName.toUpperCase()],
    ['Department', (entry.department || '—').toUpperCase()],
    ['EMP No.', `${entry.staffNumber}${entry.kraPin ? `   (PIN: ${entry.kraPin.toUpperCase()})` : ''}`],
    ['Designation', entry.designation || '—'],
  ];
  for (const [k, v] of profileRows) {
    page.drawText(k, { x: mx, y, size: 9.3, font: serifBold, color: black });
    page.drawText(':', { x: mx + 68, y, size: 9.3, font: serifBold, color: black });
    page.drawText(fitText(v, serifBold, 9.3, rightX - (mx + 78)), {
      x: mx + 78,
      y,
      size: 9.3,
      font: serifBold,
      color: black,
    });
    y -= 13.5;
  }

  // Column Headings
  y -= 3;
  page.drawText('Description', { x: mx, y, size: 9.3, font: serifBold, color: black });
  drawRight(page, 'Amount (KES)', amtRightX, y, serifBold, 9.3, black);
  drawRight(page, 'Days/Hrs', daysRightX, y, serifBold, 9.3, black);
  y -= 4;
  page.drawLine({ start: { x: mx, y }, end: { x: rightX, y }, thickness: 0.6, color: lightRule });

  const { earnings, deductions } = collectLineItems(entry, settings);
  const rowStep = Math.max(earnings.length, deductions.length) > 9 ? 11.6 : 13.0;

  const drawRow = (label: string, amtCents: number | null, opts?: { bold?: boolean; underline?: boolean; topRule?: boolean; rightNote?: string; indent?: number }) => {
    const f = opts?.bold ? serifBold : serif;
    const sz = opts?.bold ? 8.8 : 8.6;
    if (opts?.topRule) {
      page.drawLine({ start: { x: amtLineLeft, y: y + rowStep - 3.5 }, end: { x: amtRightX, y: y + rowStep - 3.5 }, thickness: 0.55, color: rule });
    }
    page.drawText(fitText(label, f, sz, amtLineLeft - mx - 12), {
      x: mx + (opts?.indent ?? 0),
      y,
      size: sz,
      font: f,
      color: black,
    });
    if (amtCents !== null) {
      drawRight(page, kes(amtCents), amtRightX, y, f, sz, black);
    }
    if (opts?.rightNote) {
      drawRight(page, opts.rightNote, daysRightX, y, serif, 8.2, charcoal);
    }
    if (opts?.underline) {
      page.drawLine({ start: { x: amtLineLeft, y: y - 2.6 }, end: { x: amtRightX, y: y - 2.6 }, thickness: 0.55, color: rule });
    }
    y -= rowStep;
  };

  // Taxable Earnings
  y -= rowStep - 1;
  page.drawText('Taxable Earnings', { x: mx, y, size: 9.0, font: serifBold, color: black });
  y -= rowStep;
  earnings.forEach(([lbl, amt], i) => {
    drawRow(lbl, amt, {
      indent: 4,
      rightNote: i === 0 ? `${entry.payableDays}/${entry.totalPeriodDays} days` : undefined,
    });
  });
  drawRow('Gross Taxable Earnings', entry.grossPayCents, { bold: true, topRule: true, underline: true });
  if (entry.nonCashBenefitsCents > 0) {
    drawRow('Non Cash Benefits', entry.nonCashBenefitsCents, { indent: 4 });
  }
  drawRow('Total Taxable Amount', entry.grossPayCents + entry.nonCashBenefitsCents, {
    bold: true,
    topRule: true,
    underline: true,
  });

  // Less Non Taxable (Pre-Tax Allowable Deductions)
  y -= 2;
  page.drawText('Less Non Taxable Deductions', { x: mx, y, size: 9.0, font: serifBold, color: black });
  y -= rowStep;
  if (entry.nssfTier1EmployeeCents > 0) drawRow('N.S.S.F Tier 1', entry.nssfTier1EmployeeCents, { indent: 4 });
  if (entry.nssfTier2EmployeeCents > 0) drawRow('N.S.S.F Tier 2', entry.nssfTier2EmployeeCents, { indent: 4 });
  if (entry.voluntaryPensionCents > 0) drawRow('Voluntary RBA Pension', entry.voluntaryPensionCents, { indent: 4 });
  if (entry.shifEmployeeCents > 0) drawRow('S.H.I.F / S.H.A (2.75%)', entry.shifEmployeeCents, { indent: 4 });
  if (entry.housingLevyEmployeeCents > 0) drawRow('Affordable Housing Levy (1.5%)', entry.housingLevyEmployeeCents, { indent: 4 });
  if (entry.allowableMedicalFundCents > 0) drawRow('Post-Retirement Medical (PRMF)', entry.allowableMedicalFundCents, { indent: 4 });
  if (entry.allowableMortgageInterestCents > 0) drawRow('Owner-Occupier Mortgage Interest', entry.allowableMortgageInterestCents, { indent: 4 });
  if (entry.disabilityExemptionAppliedCents > 0) drawRow('NCPWD Disability Exemption', entry.disabilityExemptionAppliedCents, { indent: 4 });
  const preTaxTotal = entry.grossPayCents + entry.nonCashBenefitsCents - entry.taxableIncomeCents;
  drawRow('Non Taxable Amount', preTaxTotal, { bold: true, topRule: true, underline: true });
  drawRow('Net Taxable Amount', entry.taxableIncomeCents, { bold: true, underline: true });

  // Tax Computation Lines
  drawRow('Tax Charged', entry.grossPayeCents, { indent: 4 });
  if (entry.insuranceReliefCents > 0) {
    drawRow('Insurance Relief', entry.insuranceReliefCents, { indent: 4 });
  }
  drawRow('Monthly Personal Relief', entry.personalReliefCents, { indent: 4 });
  drawRow('P.A.Y.E', entry.netPayeCents, { bold: true, indent: 4 });

  // Deductions Section
  y -= 2;
  page.drawText('DEDUCTIONS', { x: mx, y, size: 9.0, font: serifBold, color: black });
  y -= rowStep;
  for (const [lbl, amt] of deductions) {
    drawRow(lbl, amt, { indent: 4 });
  }
  drawRow('TOTAL DEDUCTIONS', entry.totalDeductionsCents, { bold: true, topRule: true, underline: true });

  // Net Pay
  y -= 1;
  drawRow('NET PAY  :', entry.netPayCents, { bold: true, underline: true });
  page.drawLine({ start: { x: amtLineLeft, y: y + rowStep - 4.4 }, end: { x: amtRightX, y: y + rowStep - 4.4 }, thickness: 0.7, color: black });

  // Payment Details
  y -= 5;
  const payRows: Array<[string, string]> = [
    ['Payment By', entry.paymentChannel === 'MPESA' ? 'M-Pesa Mobile Money' : 'Bank Transfer'],
    ['Bank / Channel', entry.paymentChannel === 'MPESA' ? 'M-Pesa' : (bankName || 'Commercial Bank').toUpperCase()],
    ['Account No', entry.paymentChannel === 'MPESA' ? entry.mpesaPhoneMasked || '****' : entry.bankAccountMasked || '****'],
    ['Reference', run.disbursementReference || run.runNumber],
  ];
  for (const [k, v] of payRows) {
    page.drawText(k, { x: mx, y, size: 8.8, font: serifBold, color: black });
    page.drawText(':', { x: mx + 68, y, size: 8.8, font: serifBold, color: black });
    page.drawText(v, { x: mx + 78, y, size: 8.8, font: serifBold, color: black });
    y -= 12.2;
  }

  const leaveSummaryLine = formatPayslipLeaveSummary(entry);
  if (leaveSummaryLine) {
    y -= 2;
    page.drawText(fitText(`Leave Summary: ${leaveSummaryLine}`, serif, 8.2, 420), {
      x: mx,
      y,
      size: 8.2,
      font: serif,
      color: charcoal,
    });
    y -= 11;
  }

  if (entry.adjustmentNote) {
    y -= 4;
    page.drawText(fitText(`NOTE: ${entry.adjustmentNote}`, serifItalic, 8.2, 420), {
      x: mx,
      y,
      size: 8.2,
      font: serifItalic,
      color: charcoal,
    });
  }

  // Bottom verification & page number (respects sample 1 bottom rule)
  const qrImg = await embedQr(doc, appBaseUrl, entry.verificationHash);
  const qrSize = 44;
  page.drawImage(qrImg, { x: rightX - qrSize, y: 66, width: qrSize, height: qrSize });
  drawRight(page, 'Scan to verify', rightX, 56, serif, 6.5, muted);

  if (input.signaturePng) {
    try {
      const sigImg = await doc.embedPng(input.signaturePng);
      const sScale = Math.min(95 / sigImg.width, 26 / sigImg.height);
      page.drawImage(sigImg, { x: mx, y: 74, width: sigImg.width * sScale, height: sigImg.height * sScale });
    } catch {
      // Omit invalid PNG
    }
  }
  page.drawLine({ start: { x: mx, y: 71 }, end: { x: mx + 145, y: 71 }, thickness: 0.5, color: muted });
  page.drawText(`Authorized Signatory  ·  Approved ${formatShortDate(run.approvedAt ?? run.paidAt)}`, {
    x: mx,
    y: 60,
    size: 7.4,
    font: serif,
    color: charcoal,
  });

  page.drawLine({ start: { x: mx, y: 46 }, end: { x: rightX, y: 46 }, thickness: 0.7, color: black });
  page.drawText('Payslip - Page: 1', { x: mx, y: 31, size: 8.8, font: serif, color: black });
  drawRight(
    page,
    `Run: ${run.runNumber}  ·  Ref: ${entry.verificationHash.slice(0, 14)}...`,
    rightX,
    31,
    serif,
    7.2,
    muted
  );

  return Buffer.from(await doc.save());
}

// =====================================================================
// TEMPLATE 3: COMPACT SLIP (Narrow continuous-style column)
// Inspired by sample 2 — clean vertical slip with dashed ==== dividers
// =====================================================================
export async function renderCompactSlipPdf(input: PayslipRenderInput): Promise<Buffer> {
  const { schoolName, settings, run, entry, bankName, schoolMeta, appBaseUrl } = input;
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const mono = await doc.embedFont(StandardFonts.Courier);

  const black = rgb(0.06, 0.06, 0.06);
  const slate = rgb(0.24, 0.24, 0.24);
  const muted = rgb(0.45, 0.45, 0.45);
  const forest = rgb(0.106, 0.431, 0.106);

  const mx = 34;
  const colW = 285;
  const rightX = mx + colW;
  const valX = mx + 128;

  const eqCharW = mono.widthOfTextAtSize('=', 8.0);
  const eqLine = '='.repeat(Math.max(10, Math.floor(colW / eqCharW)));
  const drawEqualsRule = (ry: number) => {
    page.drawText(eqLine, { x: mx, y: ry, size: 8.0, font: mono, color: slate });
  };

  // Top Logo + School Name + Pay Month
  let y = 782;
  await drawSchoolMark(doc, page, schoolName, schoolMeta, mx + 76, y - 6, 40, forest, fontBold);
  y -= 26;
  page.drawText(fitText(schoolName.toUpperCase(), fontBold, 11.5, colW), {
    x: mx,
    y,
    size: 11.5,
    font: fontBold,
    color: black,
  });
  y -= 14;
  const shortMon = (MONTH_NAMES[run.periodMonth - 1] ?? 'JAN').slice(0, 3).toUpperCase();
  page.drawText(`PAY MONTH ${shortMon}-${run.periodYear}`, {
    x: mx,
    y,
    size: 10.5,
    font: fontBold,
    color: black,
  });

  // Compact Profile Key-Value Rows
  y -= 17;
  const bankDesc =
    entry.paymentChannel === 'MPESA'
      ? `M-PESA - ${entry.mpesaPhoneMasked || '****'}`
      : `${(bankName || 'BANK').toUpperCase()} - ${entry.bankAccountMasked || '****'}`;
  const kvRows: Array<[string, string]> = [
    ['STAFF ID', entry.staffNumber],
    ['NAME', entry.fullName.toUpperCase()],
    ['UNIT', entry.department || '—'],
    ['POSITION', entry.designation || '—'],
    ['IDNO', entry.nationalIdNumber || '—'],
    ['P.I.N', (entry.kraPin || '—').toUpperCase()],
    ['NSSF', entry.nssfNumber || '—'],
    ['SHA/SHIF', entry.shaNumber || '—'],
    ['BANK', bankDesc],
  ];
  for (const [k, v] of kvRows) {
    page.drawText(k, { x: mx, y, size: 7.4, font, color: slate });
    page.drawText(fitText(v, font, 7.6, rightX - valX), {
      x: valX,
      y,
      size: 7.6,
      font,
      color: black,
    });
    y -= 12.2;
  }

  const { earnings, deductions } = collectLineItems(entry, settings);
  const step = earnings.length + deductions.length > 14 ? 10.5 : 12.0;

  // EARNINGS
  drawEqualsRule(y);
  y -= 13;
  page.drawText('EARNINGS', { x: mx, y, size: 7.8, font: fontBold, color: black });
  y -= step + 1;
  for (const [lbl, amt] of earnings) {
    page.drawText(fitText(lbl, font, 7.6, colW - 76), { x: mx, y, size: 7.6, font, color: black });
    drawRight(page, kes(amt), rightX, y, font, 7.6, black);
    y -= step;
  }
  page.drawText('Gross Pay', { x: mx, y, size: 7.8, font: fontBold, color: black });
  drawRight(page, kes(entry.grossPayCents), rightX, y, fontBold, 7.8, black);
  y -= 14;

  // BENEFITS / LESS
  page.drawText('BENEFITS & RELIEF', { x: mx, y, size: 7.6, font: fontBold, color: black });
  y -= step;
  if (entry.nonCashBenefitsCents > 0) {
    page.drawText('NON-CASH BENEFIT (INFO)', { x: mx, y, size: 7.4, font, color: slate });
    drawRight(page, kes(entry.nonCashBenefitsCents), rightX, y, font, 7.4, slate);
    y -= step;
  }
  page.drawText('LESS: PENSION & STATUTORY', { x: mx, y, size: 7.4, font, color: slate });
  const totalPreTax = entry.allowablePensionCents + entry.shifEmployeeCents + entry.housingLevyEmployeeCents + entry.allowableMedicalFundCents + entry.allowableMortgageInterestCents;
  drawRight(page, kes(totalPreTax), rightX, y, font, 7.4, slate);
  y -= step;
  page.drawText('Taxable Amount', { x: mx, y, size: 7.8, font: fontBold, color: black });
  drawRight(page, kes(entry.taxableIncomeCents), rightX, y, fontBold, 7.8, black);
  y -= 10;

  // DEDUCTIONS
  drawEqualsRule(y);
  y -= 13;
  page.drawText('DEDUCTIONS', { x: mx, y, size: 7.8, font: fontBold, color: black });
  y -= step + 1;
  for (const [lbl, amt] of deductions) {
    page.drawText(fitText(lbl, font, 7.6, colW - 76), { x: mx, y, size: 7.6, font, color: black });
    drawRight(page, kes(amt), rightX, y, font, 7.6, black);
    y -= step;
  }
  page.drawText('Total Deductions', { x: mx, y, size: 7.8, font: fontBold, color: black });
  drawRight(page, kes(entry.totalDeductionsCents), rightX, y, fontBold, 7.8, black);
  y -= 10;

  // NET PAY
  drawEqualsRule(y);
  y -= 14;
  page.drawText('Net Pay', { x: mx, y, size: 8.6, font: fontBold, color: black });
  drawRight(page, kes(entry.netPayCents), rightX, y, fontBold, 8.8, black);
  y -= 16;

  // RELIEFS & PAYE
  drawEqualsRule(y);
  y -= 13;
  page.drawText('Personal Relief', { x: mx, y, size: 7.6, font, color: black });
  drawRight(page, kes(entry.personalReliefCents), rightX, y, font, 7.6, black);
  y -= step;
  if (entry.insuranceReliefCents > 0) {
    page.drawText('Insurance Relief', { x: mx, y, size: 7.6, font, color: black });
    drawRight(page, kes(entry.insuranceReliefCents), rightX, y, font, 7.6, black);
    y -= step;
  }
  page.drawText('P.A.Y.E.', { x: mx, y, size: 7.6, font: fontBold, color: black });
  drawRight(page, kes(entry.netPayeCents), rightX, y, fontBold, 7.6, black);
  y -= 10;
  drawEqualsRule(y);

  // Subtle Right-Side Verification Column (makes use of A4 landscape balance without cluttering the slip)
  const sideX = 368;
  page.drawLine({ start: { x: 344, y: 780 }, end: { x: 344, y: 58 }, thickness: 0.5, color: rgb(0.88, 0.88, 0.88), dashArray: [3, 3] });
  const qrImg = await embedQr(doc, appBaseUrl, entry.verificationHash);
  page.drawImage(qrImg, { x: sideX, y: 690, width: 68, height: 68 });
  page.drawText('DIGITAL VERIFICATION', { x: sideX, y: 676, size: 7.2, font: fontBold, color: forest });
  page.drawText('Scan to confirm this slip is genuine', { x: sideX, y: 664, size: 6.8, font, color: slate });
  page.drawText(`and matches ${run.runNumber}.`, { x: sideX, y: 654, size: 6.8, font, color: slate });
  page.drawText(`Pay Date: ${formatShortDate(run.paidAt ?? run.approvedAt)}`, { x: sideX, y: 636, size: 6.8, font, color: muted });
  page.drawText(`Days: ${entry.payableDays} / ${entry.totalPeriodDays}`, { x: sideX, y: 625, size: 6.8, font, color: muted });
  page.drawText(`Ref: ${run.disbursementReference || run.runNumber}`, { x: sideX, y: 614, size: 6.8, font, color: muted });
  const compactLeaveSummary = formatPayslipLeaveSummary(entry);
  if (compactLeaveSummary) {
    page.drawText(fitText(compactLeaveSummary, font, 6.6, 190), { x: sideX, y: 602, size: 6.6, font, color: slate });
  }
  if (entry.adjustmentNote) {
    page.drawText(fitText(`Note: ${entry.adjustmentNote}`, font, 6.8, 190), { x: sideX, y: 588, size: 6.8, font, color: slate });
  }
  if (input.signaturePng) {
    try {
      const sigImg = await doc.embedPng(input.signaturePng);
      const sScale = Math.min(100 / sigImg.width, 28 / sigImg.height);
      page.drawImage(sigImg, { x: sideX, y: 542, width: sigImg.width * sScale, height: sigImg.height * sScale });
    } catch {
      // Omit invalid PNG
    }
  }
  page.drawLine({ start: { x: sideX, y: 538 }, end: { x: sideX + 130, y: 538 }, thickness: 0.5, color: muted });
  page.drawText('Authorized Signatory', { x: sideX, y: 527, size: 6.8, font: fontBold, color: black });

  // Tear/print timestamp at bottom left
  page.drawText(formatPrintTimestamp(new Date()), { x: mx, y: 38, size: 8.2, font, color: black });
  drawRight(page, `Template: Compact Slip  ·  ${entry.verificationHash.slice(0, 12)}...`, 560, 38, font, 6.5, muted);

  return Buffer.from(await doc.save());
}

// =====================================================================
// TEMPLATE 4: MODERN SPLIT (Airy minimalist hairline ledger)
// =====================================================================
export async function renderModernSplitPdf(input: PayslipRenderInput): Promise<Buffer> {
  const { schoolName, settings, run, entry, bankName, schoolMeta, ytd, appBaseUrl } = input;
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontOblique = await doc.embedFont(StandardFonts.HelveticaOblique);

  const forest = rgb(0.106, 0.431, 0.106);
  const ink = rgb(0.07, 0.09, 0.13);
  const slate = rgb(0.30, 0.35, 0.42);
  const muted = rgb(0.50, 0.55, 0.62);
  const hair = rgb(0.87, 0.89, 0.92);
  const tint = rgb(0.96, 0.97, 0.98);

  const mx = 42;
  const cw = 595.28 - mx * 2;
  const rightX = mx + cw;
  const periodLabel = `${MONTH_NAMES[run.periodMonth - 1]} ${run.periodYear}`;

  // Minimalist 2-Column Hero Split
  await drawSchoolMark(doc, page, schoolName, schoolMeta, mx, 766, 30, ink, fontBold);
  page.drawText(fitText(schoolName, fontBold, 14.5, 290), { x: mx + 40, y: 781, size: 14.5, font: fontBold, color: ink });
  page.drawText(
    fitText(`${formatAddressLine(schoolMeta)}  ·  PIN ${settings.employerKraPin || '—'}`, font, 7.6, 290),
    { x: mx + 40, y: 769, size: 7.6, font, color: muted }
  );
  page.drawText(`Payslip for ${periodLabel}  ·  ${run.runNumber}`, { x: mx, y: 742, size: 9.0, font, color: slate });

  // Right Hero Net Pay Callout (flat airy tint, no heavy dark box)
  drawRight(page, 'NET PAY', rightX, 788, fontBold, 7.2, muted);
  drawRight(page, `KES ${kes(entry.netPayCents)}`, rightX, 765, fontBold, 22.0, forest);
  drawRight(page, `Paid ${formatShortDate(run.paidAt ?? run.approvedAt)}  ·  ${entry.paymentChannel === 'MPESA' ? 'M-Pesa' : bankName || 'Bank EFT'}`, rightX, 748, font, 7.4, slate);

  // Horizontal Hairline Employee Strip
  page.drawLine({ start: { x: mx, y: 726 }, end: { x: rightX, y: 726 }, thickness: 1.1, color: ink });
  const empCols: Array<[string, string, number]> = [
    ['EMPLOYEE', entry.fullName, 0],
    ['STAFF NO.', entry.staffNumber, 150],
    ['DEPARTMENT', entry.department || '—', 235],
    ['KRA PIN', (entry.kraPin || '—').toUpperCase(), 350],
    ['ACCOUNT', entry.paymentChannel === 'MPESA' ? entry.mpesaPhoneMasked || '****' : entry.bankAccountMasked || '****', 432],
  ];
  for (const [lbl, val, off] of empCols) {
    page.drawText(lbl, { x: mx + off, y: 708, size: 6.2, font: fontBold, color: muted });
    page.drawText(fitText(val, fontBold, 8.2, 138), { x: mx + off, y: 695, size: 8.2, font: fontBold, color: ink });
  }
  page.drawLine({ start: { x: mx, y: 682 }, end: { x: rightX, y: 682 }, thickness: 0.6, color: hair });

  // Borderless Airy Side-by-Side Ledger
  const { earnings, deductions } = collectLineItems(entry, settings);
  const gap = 30;
  const colW = (cw - gap) / 2;
  const topY = 656;

  const drawCleanCol = (x: number, title: string, rows: Array<[string, number]>, totLabel: string, totCents: number) => {
    page.drawText(title, { x, y: topY, size: 7.4, font: fontBold, color: ink });
    drawRight(page, 'KES', x + colW, topY, fontBold, 6.8, muted);
    page.drawLine({ start: { x, y: topY - 7 }, end: { x: x + colW, y: topY - 7 }, thickness: 0.8, color: ink });
    let ry = topY - 24;
    for (const [lbl, amt] of rows) {
      page.drawText(fitText(lbl, font, 8.2, colW - 72), { x, y: ry, size: 8.2, font, color: slate });
      drawRight(page, kes(amt), x + colW, ry, font, 8.2, ink);
      page.drawLine({ start: { x, y: ry - 6 }, end: { x: x + colW, y: ry - 6 }, thickness: 0.35, color: hair });
      ry -= 20;
    }
    const totY = topY - 24 - Math.max(earnings.length, deductions.length, 4) * 20 - 8;
    page.drawLine({ start: { x, y: totY + 13 }, end: { x: x + colW, y: totY + 13 }, thickness: 0.8, color: ink });
    page.drawText(totLabel, { x, y: totY, size: 8.4, font: fontBold, color: ink });
    drawRight(page, kes(totCents), x + colW, totY, fontBold, 9.0, ink);
    return totY;
  };

  const bottomLedgerY = drawCleanCol(mx, 'EARNINGS', earnings, 'Total Gross Pay', entry.grossPayCents);
  drawCleanCol(mx + colW + gap, 'DEDUCTIONS', deductions, 'Total Deductions', entry.totalDeductionsCents);

  // Horizontal PAYE Tax Waterfall Strip
  const wfY = bottomLedgerY - 68;
  page.drawRectangle({ x: mx, y: wfY, width: cw, height: 48, color: tint });
  const wfCols: Array<[string, string]> = [
    ['GROSS PAY', kes(entry.grossPayCents)],
    ['NON-CASH', kes(entry.nonCashBenefitsCents)],
    ['ALLOWABLE DED.', kes(entry.allowablePensionCents + entry.shifEmployeeCents + entry.housingLevyEmployeeCents + entry.allowableMedicalFundCents)],
    ['TAXABLE PAY', kes(entry.taxableIncomeCents)],
    ['GROSS TAX', kes(entry.grossPayeCents)],
    ['RELIEFS', kes(entry.personalReliefCents + entry.insuranceReliefCents)],
    ['NET PAYE', kes(entry.netPayeCents)],
  ];
  const wfW = cw / wfCols.length;
  wfCols.forEach(([k, v], i) => {
    page.drawText(k, { x: mx + 10 + i * wfW, y: wfY + 30, size: 5.7, font: fontBold, color: muted });
    page.drawText(v, { x: mx + 10 + i * wfW, y: wfY + 15, size: 7.4, font: i === 6 ? fontBold : font, color: i === 6 ? forest : ink });
  });

  // Amount in words
  const wordsY = wfY - 26;
  page.drawText(fitText(amountInWordsKes(entry.netPayCents), fontOblique, 8.0, cw), {
    x: mx,
    y: wordsY,
    size: 8.0,
    font: fontOblique,
    color: slate,
  });

  if (ytd && wordsY - 58 > 125) {
    const ytdY = wordsY - 44;
    page.drawLine({ start: { x: mx, y: ytdY + 18 }, end: { x: rightX, y: ytdY + 18 }, thickness: 0.5, color: hair });
    page.drawText(`YEAR TO DATE (${ytd.year} · ${ytd.monthsPaidCount} ${ytd.monthsPaidCount === 1 ? 'MONTH' : 'MONTHS'})`, { x: mx, y: ytdY + 4, size: 6.2, font: fontBold, color: muted });
    page.drawText(
      `Gross KES ${kes(ytd.grossPayCents)}   ·   PAYE KES ${kes(ytd.payeCents)}   ·   NSSF KES ${kes(ytd.nssfCents)}   ·   SHIF KES ${kes(ytd.shifCents)}   ·   AHL KES ${kes(ytd.ahlCents)}   ·   Net KES ${kes(ytd.netPayCents)}`,
      { x: mx, y: ytdY - 10, size: 7.2, font, color: ink }
    );
  }

  // Minimal Footer
  page.drawLine({ start: { x: mx, y: 112 }, end: { x: rightX, y: 112 }, thickness: 0.6, color: hair });
  if (input.signaturePng) {
    try {
      const sigImg = await doc.embedPng(input.signaturePng);
      const sScale = Math.min(100 / sigImg.width, 28 / sigImg.height);
      page.drawImage(sigImg, { x: mx, y: 68, width: sigImg.width * sScale, height: sigImg.height * sScale });
    } catch {
      // Omit invalid PNG
    }
  }
  page.drawLine({ start: { x: mx, y: 65 }, end: { x: mx + 150, y: 65 }, thickness: 0.6, color: muted });
  page.drawText('Authorized Signatory', { x: mx, y: 54, size: 7.2, font: fontBold, color: ink });
  if (entry.adjustmentNote) {
    page.drawText(fitText(`Note: ${entry.adjustmentNote}`, fontOblique, 7.0, 220), { x: mx + 170, y: 54, size: 7.0, font: fontOblique, color: slate });
  }

  const qrImg = await embedQr(doc, appBaseUrl, entry.verificationHash);
  page.drawImage(qrImg, { x: rightX - 50, y: 52, width: 50, height: 50 });
  drawRight(page, `Verify online · ${entry.verificationHash.slice(0, 14)}...`, rightX - 58, 84, font, 6.8, muted);
  drawRight(page, `NSSF ${entry.nssfNumber || '—'} · SHA ${entry.shaNumber || '—'}`, rightX - 58, 72, font, 6.6, muted);
  const modernLeaveSummary = formatPayslipLeaveSummary(entry);
  if (modernLeaveSummary) {
    drawRight(page, fitText(modernLeaveSummary, font, 6.4, 240), rightX - 58, 60, font, 6.4, slate);
  }

  page.drawText(`Confidential payroll statement issued to ${entry.fullName}.`, { x: mx, y: 26, size: 6.6, font, color: muted });
  drawRight(page, 'Darasa360° Payroll', rightX, 26, font, 6.6, muted);

  return Buffer.from(await doc.save());
}

// =====================================================================
// TEMPLATE 5: FORMAL VOUCHER (Double-bordered bursar voucher)
// =====================================================================
export async function renderFormalVoucherPdf(input: PayslipRenderInput): Promise<Buffer> {
  const { schoolName, settings, run, entry, bankName, schoolMeta, appBaseUrl } = input;
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontOblique = await doc.embedFont(StandardFonts.HelveticaOblique);

  const black = rgb(0.08, 0.10, 0.14);
  const forest = rgb(0.106, 0.431, 0.106);
  const slate = rgb(0.28, 0.33, 0.40);
  const muted = rgb(0.46, 0.50, 0.56);
  const border = rgb(0.20, 0.24, 0.30);
  const hair = rgb(0.80, 0.84, 0.88);
  const headerFill = rgb(0.94, 0.96, 0.94);

  // Outer Double-Line Voucher Frame
  const mx = 30;
  const cw = 595.28 - mx * 2;
  const rightX = mx + cw;
  page.drawRectangle({ x: mx, y: 30, width: cw, height: 782, borderColor: border, borderWidth: 1.2 });
  page.drawRectangle({ x: mx + 3, y: 33, width: cw - 6, height: 776, borderColor: hair, borderWidth: 0.6 });

  const ix = mx + 14;
  const icw = cw - 28;
  const irx = ix + icw;
  const periodLabel = `${MONTH_NAMES[run.periodMonth - 1]} ${run.periodYear}`;

  // Header Band
  await drawSchoolMark(doc, page, schoolName, schoolMeta, ix, 756, 36, forest, fontBold);
  page.drawText(fitText(schoolName.toUpperCase(), fontBold, 13.5, 290), { x: ix + 46, y: 779, size: 13.5, font: fontBold, color: black });
  page.drawText(fitText(formatAddressLine(schoolMeta), font, 7.5, 290), { x: ix + 46, y: 767, size: 7.5, font, color: slate });
  page.drawText(`PIN: ${settings.employerKraPin || '—'}  ·  NSSF: ${settings.employerNssfCode || '—'}  ·  SHA: ${settings.employerShaCode || '—'}`, { x: ix + 46, y: 757, size: 7.0, font, color: muted });

  // Right Voucher Box
  const vbW = 162;
  page.drawRectangle({ x: irx - vbW, y: 752, width: vbW, height: 42, color: headerFill, borderColor: border, borderWidth: 0.7 });
  drawCentered(page, 'SALARY PAYMENT VOUCHER', irx - vbW / 2, 781, fontBold, 7.4, forest, vbW - 8);
  page.drawText(`Voucher No: ${run.runNumber}`, { x: irx - vbW + 8, y: 768, size: 6.9, font: fontBold, color: black });
  page.drawText(`Period: ${periodLabel}   ·   ${run.status}`, { x: irx - vbW + 8, y: 757, size: 6.7, font, color: slate });

  // Employee & Statutory Box
  const empTop = 738;
  const empH = 66;
  page.drawRectangle({ x: ix, y: empTop - empH, width: icw, height: empH, borderColor: border, borderWidth: 0.65 });
  page.drawLine({ start: { x: ix + icw / 2, y: empTop }, end: { x: ix + icw / 2, y: empTop - empH }, thickness: 0.5, color: hair });
  const eLeft: Array<[string, string]> = [
    ['Payee Name', entry.fullName],
    ['Staff Number', entry.staffNumber],
    ['Department / Role', `${entry.department || '—'} / ${entry.designation || '—'}`],
    ['National ID', entry.nationalIdNumber || '—'],
  ];
  const eRight: Array<[string, string]> = [
    ['KRA PIN', (entry.kraPin || '—').toUpperCase()],
    ['NSSF / SHA No.', `${entry.nssfNumber || '—'} / ${entry.shaNumber || '—'}`],
    ['Disbursement', `${entry.paymentChannel === 'MPESA' ? 'M-Pesa' : bankName || 'Bank'} (${entry.paymentChannel === 'MPESA' ? entry.mpesaPhoneMasked || '****' : entry.bankAccountMasked || '****'})`],
    ['Pay Date / Days', `${formatShortDate(run.paidAt ?? run.approvedAt)} (${entry.payableDays}/${entry.totalPeriodDays} days)`],
  ];
  eLeft.forEach(([k, v], i) => {
    const ry = empTop - 14 - i * 15;
    page.drawText(`${k}:`, { x: ix + 8, y: ry, size: 7.0, font, color: muted });
    page.drawText(fitText(v, fontBold, 7.2, icw / 2 - 86), { x: ix + 78, y: ry, size: 7.2, font: fontBold, color: black });
    const [rk, rv] = eRight[i];
    page.drawText(`${rk}:`, { x: ix + icw / 2 + 8, y: ry, size: 7.0, font, color: muted });
    page.drawText(fitText(rv, fontBold, 7.2, icw / 2 - 84), { x: ix + icw / 2 + 76, y: ry, size: 7.2, font: fontBold, color: black });
  });

  // Unified 4-Column Ledger Table
  const { earnings, deductions } = collectLineItems(entry, settings);
  const ledgerRows: Array<{ desc: string; note: string; earn: number | null; ded: number | null }> = [
    ...earnings.map(([desc, amt], i) => ({
      desc,
      note: i === 0 && entry.isProrated ? `Prorated ${entry.payableDays}/${entry.totalPeriodDays}d` : 'Taxable',
      earn: amt,
      ded: null,
    })),
    ...(entry.nonCashBenefitsCents > 0
      ? [{ desc: 'Non-Cash Benefit (Taxable Info)*', note: 'Info only', earn: null, ded: null }]
      : []),
    ...deductions.map(([desc, amt]) => ({
      desc,
      note: desc.includes('P.A.Y.E') || desc.includes('NSSF') || desc.includes('SHIF') || desc.includes('Housing') ? 'Statutory' : 'Other',
      earn: null,
      ded: amt,
    })),
  ];

  const tTop = empTop - empH - 14;
  const hdrH = 20;
  const c1 = ix;
  const c2 = ix + 240;
  const c3 = ix + 318;
  const c4 = ix + 413;
  const rowH = ledgerRows.length > 16 ? 13.8 : ledgerRows.length > 13 ? 15.2 : 16.8;
  const tBodyH = ledgerRows.length * rowH;
  const totH = 22;
  const tBottom = tTop - hdrH - tBodyH - totH;

  page.drawRectangle({ x: ix, y: tBottom, width: icw, height: hdrH + tBodyH + totH, borderColor: border, borderWidth: 0.7 });
  page.drawRectangle({ x: ix, y: tTop - hdrH, width: icw, height: hdrH, color: headerFill });
  page.drawLine({ start: { x: ix, y: tTop - hdrH }, end: { x: irx, y: tTop - hdrH }, thickness: 0.7, color: border });
  for (const vx of [c2, c3, c4]) {
    page.drawLine({ start: { x: vx, y: tTop }, end: { x: vx, y: tBottom }, thickness: 0.45, color: hair });
  }
  page.drawText('PARTICULARS', { x: c1 + 8, y: tTop - 13, size: 7.0, font: fontBold, color: black });
  page.drawText('CATEGORY', { x: c2 + 8, y: tTop - 13, size: 7.0, font: fontBold, color: black });
  drawRight(page, 'EARNINGS (KES)', c4 - 8, tTop - 13, fontBold, 7.0, black);
  drawRight(page, 'DEDUCTIONS (KES)', irx - 8, tTop - 13, fontBold, 7.0, black);

  ledgerRows.forEach((row, i) => {
    const ry = tTop - hdrH - (i + 1) * rowH;
    if (i < ledgerRows.length - 1) {
      page.drawLine({ start: { x: ix, y: ry }, end: { x: irx, y: ry }, thickness: 0.3, color: hair });
    }
    page.drawText(fitText(row.desc, font, 7.4, 224), { x: c1 + 8, y: ry + (rowH - 7.2) / 2 + 1, size: 7.4, font, color: black });
    page.drawText(row.note, { x: c2 + 8, y: ry + (rowH - 6.8) / 2 + 1, size: 6.8, font, color: muted });
    if (row.earn !== null) drawRight(page, kes(row.earn), c4 - 8, ry + (rowH - 7.4) / 2 + 1, font, 7.4, black);
    if (row.ded !== null) drawRight(page, kes(row.ded), irx - 8, ry + (rowH - 7.4) / 2 + 1, font, 7.4, black);
  });

  // Totals row
  page.drawRectangle({ x: ix + 0.5, y: tBottom + 0.5, width: icw - 1, height: totH - 0.5, color: headerFill });
  page.drawLine({ start: { x: ix, y: tBottom + totH }, end: { x: irx, y: tBottom + totH }, thickness: 0.7, color: border });
  page.drawText('TOTALS', { x: c1 + 8, y: tBottom + 7.5, size: 7.8, font: fontBold, color: black });
  drawRight(page, kes(entry.grossPayCents), c4 - 8, tBottom + 7.5, fontBold, 7.8, black);
  drawRight(page, kes(entry.totalDeductionsCents), irx - 8, tBottom + 7.5, fontBold, 7.8, black);

  // Shaded Net Pay & Words Box
  const netTop = tBottom - 10;
  const netH = 40;
  page.drawRectangle({ x: ix, y: netTop - netH, width: icw, height: netH, color: headerFill, borderColor: forest, borderWidth: 0.85 });
  page.drawText('NET AMOUNT PAYABLE', { x: ix + 10, y: netTop - 16, size: 7.6, font: fontBold, color: forest });
  drawRight(page, `KES ${kes(entry.netPayCents)}`, irx - 10, netTop - 18, fontBold, 13.0, forest);
  page.drawText(fitText(`In words: ${amountInWordsKes(entry.netPayCents)}`, fontOblique, 7.1, icw - 20), {
    x: ix + 10,
    y: netTop - 32,
    size: 7.1,
    font: fontOblique,
    color: slate,
  });

  // Compact Employee Tax Summary Strip (No employer costs)
  const taxY = netTop - netH - 20;
  page.drawText(
    `Tax Summary:  Taxable KES ${kes(entry.taxableIncomeCents)}  ·  Gross Tax KES ${kes(entry.grossPayeCents)}  ·  Reliefs KES ${kes(entry.personalReliefCents + entry.insuranceReliefCents)}  ·  Net PAYE KES ${kes(entry.netPayeCents)}`,
    { x: ix, y: taxY, size: 6.9, font, color: slate }
  );
  const voucherLeaveSummary = formatPayslipLeaveSummary(entry);
  if (voucherLeaveSummary) {
    page.drawText(fitText(`Leave & Attendance:  ${voucherLeaveSummary}`, font, 6.7, icw), { x: ix, y: taxY - 12, size: 6.7, font, color: slate });
  }
  if (entry.adjustmentNote) {
    page.drawText(fitText(`Voucher Note: ${entry.adjustmentNote}`, fontOblique, 7.0, icw), { x: ix, y: taxY - (voucherLeaveSummary ? 24 : 13), size: 7.0, font: fontOblique, color: slate });
  }

  // Dual Signature Blocks + QR Panel anchored above frame bottom
  const sigBase = 74;
  page.drawLine({ start: { x: ix, y: sigBase + 56 }, end: { x: irx, y: sigBase + 56 }, thickness: 0.6, color: hair });
  if (input.signaturePng) {
    try {
      const sigImg = await doc.embedPng(input.signaturePng);
      const sScale = Math.min(100 / sigImg.width, 28 / sigImg.height);
      page.drawImage(sigImg, { x: ix + 8, y: sigBase + 16, width: sigImg.width * sScale, height: sigImg.height * sScale });
    } catch {
      // Omit invalid PNG
    }
  }
  page.drawLine({ start: { x: ix + 8, y: sigBase + 12 }, end: { x: ix + 158, y: sigBase + 12 }, thickness: 0.6, color: border });
  page.drawText('Prepared / Approved By (Bursar)', { x: ix + 8, y: sigBase + 2, size: 6.9, font: fontBold, color: black });
  page.drawText(`Date: ${formatShortDate(run.approvedAt ?? run.paidAt)}`, { x: ix + 8, y: sigBase - 8, size: 6.5, font, color: muted });

  page.drawLine({ start: { x: ix + 188, y: sigBase + 12 }, end: { x: ix + 344, y: sigBase + 12 }, thickness: 0.6, color: border });
  page.drawText('Employee Acknowledgement', { x: ix + 188, y: sigBase + 2, size: 6.9, font: fontBold, color: black });
  page.drawText(`Received KES ${kes(entry.netPayCents)}`, { x: ix + 188, y: sigBase - 8, size: 6.5, font, color: muted });

  const qrImg = await embedQr(doc, appBaseUrl, entry.verificationHash);
  page.drawImage(qrImg, { x: irx - 52, y: sigBase - 6, width: 50, height: 50 });
  drawRight(page, 'Scan to verify', irx - 58, sigBase + 20, fontBold, 6.4, forest);
  drawRight(page, `ID: ${entry.verificationHash.slice(0, 14)}...`, irx - 58, sigBase + 9, font, 6.0, muted);
  drawRight(page, `Ref: ${run.disbursementReference || run.runNumber}`, irx - 58, sigBase - 1, font, 6.0, muted);

  page.drawText(`Darasa360° Payroll Voucher  ·  Issued exclusively to ${entry.fullName}`, { x: ix, y: 42, size: 6.2, font, color: muted });
  drawRight(page, `Template: Formal Voucher  ·  v${input.templateVersion}`, irx, 42, font, 6.2, muted);

  return Buffer.from(await doc.save());
}
