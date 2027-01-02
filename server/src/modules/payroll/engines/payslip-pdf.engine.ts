import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import QRCode from 'qrcode';
import type { ConfigService } from '../../../config/config.service.ts';
import type {
  PayrollEntryRecord,
  PayrollRunRecord,
  PayslipTemplateKey,
  SchoolPayrollSettingsRecord,
} from '../payroll.types.ts';
import {
  PAYSLIP_TEMPLATE_CATALOG,
  renderClassicStatementPdf,
  renderCompactSlipPdf,
  renderFormalVoucherPdf,
  renderModernSplitPdf,
} from './payslip-templates.ts';

export { PAYSLIP_TEMPLATE_CATALOG };
export const PAYSLIP_TEMPLATE_VERSION = 5;
export const DEFAULT_P9A_REF_NO = 'CIT/1037/2/2003/3';

export interface PayslipYtdSummary {
  year: number;
  throughMonth: number;
  monthsPaidCount: number;
  grossPayCents: number;
  taxableIncomeCents: number;
  payeCents: number;
  nssfCents: number;
  shifCents: number;
  ahlCents: number;
  netPayCents: number;
}

export interface PayslipSchoolMeta {
  email?: string | null;
  phoneNumber?: string | null;
  county?: string | null;
  poAddress?: string | null;
  logoDataUrl?: string | null;
}

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const KRA_LOGO_PATH = path.resolve(moduleDir, '..', 'data', 'kra-logo.png');
let cachedKraLogoBytes: Buffer | null | undefined;

function loadKraLogoBytes(): Buffer | null {
  if (cachedKraLogoBytes !== undefined) return cachedKraLogoBytes;
  try {
    cachedKraLogoBytes = fs.existsSync(KRA_LOGO_PATH) ? fs.readFileSync(KRA_LOGO_PATH) : null;
  } catch {
    cachedKraLogoBytes = null;
  }
  return cachedKraLogoBytes;
}

function kes(cents: number): string {
  const val = cents / 100;
  return val.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatShortDate(isoOrDate: string | Date | null | undefined): string {
  if (!isoOrDate) return '—';
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '—';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(d.getUTCDate()).padStart(2, '0')} ${months[d.getUTCMonth()] ?? ''} ${d.getUTCFullYear()}`;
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
  if (cts === 0) {
    return `Kenya Shillings ${numberToWordsInt(shillings)} Only`;
  }
  return `Kenya Shillings ${numberToWordsInt(shillings)} and ${numberToWordsInt(cts)} Cents Only`;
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
  while (trimmed.length > 2 && font.widthOfTextAtSize(`${trimmed}…`, size) > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

function drawRightText(
  page: PDFPage,
  text: string,
  rightX: number,
  y: number,
  font: PDFFont,
  size: number,
  color: ReturnType<typeof rgb>
): void {
  const w = font.widthOfTextAtSize(text, size);
  page.drawText(text, { x: rightX - w, y, size, font, color });
}

function formatP9Timestamp(date: Date): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mon = months[date.getMonth()] ?? 'Jan';
  const day = date.getDate();
  const year = date.getFullYear();
  let hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  return `${mon} ${day}, ${year} ${hours}:${minutes} ${ampm}`;
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = text
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((w) => {
      if (w.includes('-') && font.widthOfTextAtSize(w, size) > maxWidth) {
        const parts = w.split('-');
        return parts.map((p, i) => (i < parts.length - 1 ? `${p}-` : p)).filter(Boolean);
      }
      return [w];
    });
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawCenteredLines(
  page: PDFPage,
  text: string,
  x: number,
  yTop: number,
  w: number,
  h: number,
  font: PDFFont,
  size: number,
  color: ReturnType<typeof rgb>,
  lineGap = 1.4
): void {
  const lines = wrapText(text, font, size, Math.max(8, w - 3));
  const lineHeight = size + lineGap;
  const totalHeight = lines.length * lineHeight - lineGap;
  let lineY = yTop - (h - totalHeight) / 2 - size + 1;
  for (const line of lines) {
    const tw = font.widthOfTextAtSize(line, size);
    const tx = x + Math.max(1, (w - tw) / 2);
    page.drawText(line, { x: tx, y: lineY, size, font, color });
    lineY -= lineHeight;
  }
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
  definedContrib30PctCents: number; // Col E1 (30% of A)
  definedContribActualCents: number; // Col E2 (Actual)
  definedContribFixedCents: number; // Col E3 (Fixed)
  affordableHousingLevyCents: number; // Col F (AHL)
  shifCents: number; // Col G (SHIF)
  prmfCents: number; // Col H (Post Retirement Medical Fund)
  ownerOccupiedInterestCents: number; // Col I (Owner-Occupied Interest)
  totalDeductionsCents: number; // Col J (Lower of E + F + G + H + I)
  chargeablePayCents: number; // Col K (D - J)
  taxChargedCents: number; // Col L (Tax Charged)
  personalReliefCents: number; // Col M (Personal Relief)
  insuranceReliefCents: number; // Col N (Insurance Relief)
  housingReliefCents: number; // Housing Relief (between N and O; 0 from Dec 2024+)
  payeTaxCents: number; // Col O (L - M - N)
}

export class PayslipPdfEngine {
  private readonly appBaseUrl: string;

  constructor(config: ConfigService) {
    const cfg = config.get();
    this.appBaseUrl = (cfg.appUrl || 'http://localhost:3000').replace(/\/+$/, '');
  }

  /**
   * Renders Executive A4 Portrait Official Payslip (Template v5).
   * Flow: masthead, 8-field employee profile, stacked full-width Earnings then Deductions,
   * Net Pay reconciliation bar, Taxable Pay & PAYE Computation, YTD Summary strip, and QR footer.
   */
  public async renderPayslipPdf(input: {
    schoolName: string;
    settings: SchoolPayrollSettingsRecord;
    run: PayrollRunRecord;
    entry: PayrollEntryRecord;
    signaturePng?: Buffer | null;
    bankName?: string | null;
    schoolMeta?: PayslipSchoolMeta | null;
    ytd?: PayslipYtdSummary | null;
    template?: PayslipTemplateKey;
  }): Promise<Buffer> {
    const templateKey: PayslipTemplateKey =
      input.template ?? input.settings.payslipTemplate ?? 'EXECUTIVE_GRID';
    if (templateKey !== 'EXECUTIVE_GRID') {
      const renderInput = {
        ...input,
        appBaseUrl: this.appBaseUrl,
        templateVersion: PAYSLIP_TEMPLATE_VERSION,
      };
      switch (templateKey) {
        case 'CLASSIC_STATEMENT':
          return renderClassicStatementPdf(renderInput);
        case 'COMPACT_SLIP':
          return renderCompactSlipPdf(renderInput);
        case 'MODERN_SPLIT':
          return renderModernSplitPdf(renderInput);
        case 'FORMAL_VOUCHER':
          return renderFormalVoucherPdf(renderInput);
      }
    }
    const { schoolName, settings, run, entry, bankName, schoolMeta, ytd } = input;
    const doc = await PDFDocument.create();
    const page = doc.addPage([595.28, 841.89]); // A4 portrait
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
    const fontOblique = await doc.embedFont(StandardFonts.HelveticaOblique);

    // Palette — refined institutional financial aesthetic matching Darasa360°
    const forest = rgb(0.106, 0.431, 0.106); // #1B6E1B
    const forestSoft = rgb(0.941, 0.992, 0.957); // #F0FDF4
    const forestBorder = rgb(0.733, 0.898, 0.769); // #BBE5C4
    const crimson = rgb(0.725, 0.110, 0.110); // #B91C1C
    const crimsonSoft = rgb(0.996, 0.949, 0.949); // #FEF2F2
    const ink = rgb(0.059, 0.090, 0.165); // #0F172A
    const slate = rgb(0.200, 0.255, 0.333); // #334155
    const muted = rgb(0.392, 0.455, 0.545); // #64748B
    const subtle = rgb(0.973, 0.980, 0.988); // #F8FAFC
    const headerBg = rgb(0.945, 0.961, 0.976); // #F1F5F9
    const line = rgb(0.886, 0.910, 0.941); // #E2E8F0
    const lineStrong = rgb(0.796, 0.835, 0.882); // #CBD5E1
    const white = rgb(1, 1, 1);

    const pageW = 595.28;
    const mx = 36;
    const cw = pageW - mx * 2; // 523.28pt
    const rightX = mx + cw;

    const periodLabel = `${MONTH_NAMES[run.periodMonth - 1] ?? run.periodMonth} ${run.periodYear}`;
    const shortMonth = (MONTH_NAMES[run.periodMonth - 1] ?? '').slice(0, 3);
    const payDateLabel = formatShortDate(run.paidAt ?? run.approvedAt ?? run.createdAt);

    // ------------------------------------------------------------------
    // 0. TOP ACCENT BAR
    // ------------------------------------------------------------------
    page.drawRectangle({ x: 0, y: 837, width: pageW, height: 5, color: forest });

    // ------------------------------------------------------------------
    // 1. EXECUTIVE MASTHEAD (Ink-friendly, crisp hierarchy)
    // ------------------------------------------------------------------
    const mastTop = 820;
    const badgeSize = 38;
    const badgeY = mastTop - badgeSize;

    // School logo if PNG/JPEG dataUrl is available; otherwise clean monogram tile
    let drewLogo = false;
    if (schoolMeta?.logoDataUrl && schoolMeta.logoDataUrl.startsWith('data:image/')) {
      try {
        const [meta, b64] = schoolMeta.logoDataUrl.split(',');
        if (b64) {
          const imgBytes = Buffer.from(b64, 'base64');
          const img = meta.includes('png') ? await doc.embedPng(imgBytes) : await doc.embedJpg(imgBytes);
          const scale = Math.min(badgeSize / img.width, badgeSize / img.height);
          const iw = img.width * scale;
          const ih = img.height * scale;
          page.drawImage(img, {
            x: mx + (badgeSize - iw) / 2,
            y: badgeY + (badgeSize - ih) / 2,
            width: iw,
            height: ih,
          });
          drewLogo = true;
        }
      } catch {
        drewLogo = false;
      }
    }
    if (!drewLogo) {
      page.drawRectangle({ x: mx, y: badgeY, width: badgeSize, height: badgeSize, color: forest });
      const initials = extractInitials(schoolName);
      const iw = fontBold.widthOfTextAtSize(initials, 15);
      page.drawText(initials, {
        x: mx + (badgeSize - iw) / 2,
        y: badgeY + 13.5,
        size: 15,
        font: fontBold,
        color: white,
      });
    }

    const titleX = mx + badgeSize + 12;
    page.drawText(fitText(schoolName.toUpperCase(), fontBold, 14.5, 290), {
      x: titleX,
      y: mastTop - 13,
      size: 14.5,
      font: fontBold,
      color: ink,
    });

    const empRegParts = [
      settings.employerKraPin ? `KRA PIN: ${settings.employerKraPin.toUpperCase()}` : null,
      settings.employerNssfCode ? `NSSF: ${settings.employerNssfCode}` : null,
      settings.employerShaCode ? `SHA: ${settings.employerShaCode}` : null,
    ].filter(Boolean);
    page.drawText(fitText(empRegParts.join('  •  ') || 'Authorized Employer Payroll Statement', font, 7.3, 300), {
      x: titleX,
      y: mastTop - 25.5,
      size: 7.3,
      font,
      color: slate,
    });

    const countyPart =
      schoolMeta?.county &&
      !(schoolMeta?.poAddress ?? '').toLowerCase().includes(schoolMeta.county.toLowerCase())
        ? schoolMeta.county
        : null;
    const contactParts = [
      schoolMeta?.poAddress,
      countyPart,
      schoolMeta?.phoneNumber,
      schoolMeta?.email,
    ].filter(Boolean);
    page.drawText(
      fitText(
        contactParts.length > 0
          ? contactParts.join('  •  ')
          : 'Official Confidential Employee Pay Statement',
        font,
        6.9,
        300
      ),
      { x: titleX, y: mastTop - 36.5, size: 6.9, font, color: muted }
    );

    // Right masthead block
    drawRightText(page, 'PAYSLIP', rightX, mastTop - 15, fontBold, 18, forest);
    drawRightText(page, periodLabel, rightX, mastTop - 28.5, fontBold, 9.5, ink);

    const statusLabel = run.status === 'PAID' ? 'PAID' : run.status;
    const statusText = `${statusLabel}  •  ${run.runNumber}`;
    const badgeW = Math.max(108, fontBold.widthOfTextAtSize(statusText, 6.7) + 14);
    const pillY = mastTop - 44.5;
    page.drawRectangle({
      x: rightX - badgeW,
      y: pillY,
      width: badgeW,
      height: 13,
      color: forestSoft,
      borderColor: forestBorder,
      borderWidth: 0.7,
    });
    const stw = fontBold.widthOfTextAtSize(statusText, 6.7);
    page.drawText(statusText, {
      x: rightX - badgeW + (badgeW - stw) / 2,
      y: pillY + 4,
      size: 6.7,
      font: fontBold,
      color: forest,
    });

    // Divider beneath masthead
    const divY = 762;
    page.drawLine({ start: { x: mx, y: divY }, end: { x: rightX, y: divY }, thickness: 0.9, color: lineStrong });

    // ------------------------------------------------------------------
    // 2. EMPLOYEE & STATUTORY / PAYMENT DETAILS CARD (8 requested fields)
    // ------------------------------------------------------------------
    const profTop = divY - 14; // 748
    const profHdrH = 17;
    const profRowH = 16.0;
    const profRows = 4;
    const profH = profHdrH + profRows * profRowH + 2;
    const profBottom = profTop - profH;

    page.drawRectangle({
      x: mx,
      y: profBottom,
      width: cw,
      height: profH,
      color: white,
      borderColor: lineStrong,
      borderWidth: 0.7,
    });
    page.drawRectangle({
      x: mx,
      y: profTop - profHdrH,
      width: cw,
      height: profHdrH,
      color: headerBg,
    });
    const midX = mx + cw / 2;
    page.drawLine({ start: { x: mx, y: profTop - profHdrH }, end: { x: rightX, y: profTop - profHdrH }, thickness: 0.6, color: lineStrong });
    page.drawLine({ start: { x: midX, y: profTop }, end: { x: midX, y: profBottom }, thickness: 0.6, color: line });

    page.drawText('EMPLOYEE INFORMATION', { x: mx + 10, y: profTop - 11.4, size: 6.6, font: fontBold, color: slate });
    page.drawText('STATUTORY & PAYMENT DETAILS', { x: midX + 10, y: profTop - 11.4, size: 6.6, font: fontBold, color: slate });

    const channelDisplay =
      entry.paymentChannel === 'MPESA'
        ? `M-Pesa (${entry.mpesaPhoneMasked || '****'})`
        : `${bankName || 'Bank'} (${entry.bankAccountMasked || '****'})`;

    const leftProfile: Array<[string, string]> = [
      ['Employee Name', entry.fullName],
      ['Staff Number', entry.staffNumber],
      ['Department', entry.department || '—'],
      ['Designation', entry.designation || '—'],
    ];
    const rightProfile: Array<[string, string]> = [
      ['KRA PIN', (entry.kraPin || '—').toUpperCase()],
      ['NSSF Number', entry.nssfNumber || '—'],
      ['SHA / SHIF No.', entry.shaNumber || '—'],
      ['Payment Method', channelDisplay],
    ];

    for (let i = 0; i < profRows; i += 1) {
      const ry = profTop - profHdrH - (i + 1) * profRowH;
      if (i < profRows - 1) {
        page.drawLine({ start: { x: mx + 8, y: ry }, end: { x: midX - 8, y: ry }, thickness: 0.35, color: line });
        page.drawLine({ start: { x: midX + 8, y: ry }, end: { x: rightX - 8, y: ry }, thickness: 0.35, color: line });
      }
      const [lk, lv] = leftProfile[i];
      const [rk, rv] = rightProfile[i];
      page.drawText(lk, { x: mx + 10, y: ry + 5.1, size: 7.2, font, color: muted });
      page.drawText(fitText(lv, fontBold, 7.5, cw / 2 - 96), { x: mx + 86, y: ry + 5.1, size: 7.5, font: fontBold, color: ink });

      page.drawText(rk, { x: midX + 10, y: ry + 5.1, size: 7.2, font, color: muted });
      page.drawText(fitText(rv, fontBold, 7.5, cw / 2 - 102), { x: midX + 92, y: ry + 5.1, size: 7.5, font: fontBold, color: ink });
    }

    // ------------------------------------------------------------------
    // 3. STACKED FULL-WIDTH EARNINGS, THEN DEDUCTIONS TABLES
    // ------------------------------------------------------------------
    const earnings: Array<[string, number, boolean?]> = (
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
          .map((i): [string, number] => [i.label, i.amountCents]),
      ] as Array<[string, number]>
    ).filter(([, amt]) => amt > 0);

    if (entry.nonCashBenefitsCents > 0) {
      earnings.push(['Non-Cash Benefit (Taxable Info)*', entry.nonCashBenefitsCents, true]);
    }

    const isRbaTier2 =
      (entry.nssfTier2Destination ?? (settings.nssfTier2ContractedOut ? 'RBA_SCHEME' : 'NSSF')) ===
      'RBA_SCHEME';

    const deductions: Array<[string, number]> = (
      [
        ['NSSF Tier I (6%)', entry.nssfTier1EmployeeCents],
        [isRbaTier2 ? 'NSSF Tier II (RBA Scheme)' : 'NSSF Tier II (6%)', entry.nssfTier2EmployeeCents],
        ['SHIF / SHA (2.75%)', entry.shifEmployeeCents],
        ['Affordable Housing Levy (1.5%)', entry.housingLevyEmployeeCents],
        ['PAYE Income Tax', entry.netPayeCents],
        ['Voluntary RBA Pension', entry.voluntaryPensionCents],
        ['Post-Retirement Medical (PRMF)', entry.postRetirementMedicalFundCents],
        ['HELB Loan Recovery', entry.helbDeductionCents],
        ['Sacco / Staff Welfare', entry.saccoDeductionCents],
        ['Salary Advance / Loan Recovery', entry.advanceRecoveryCents],
        ['Other Post-Tax Deductions', entry.otherPostTaxDeductionsCents],
        ...entry.lineItems
          .filter((i) => i.type === 'DEDUCTION')
          .map((i): [string, number] => [i.label, i.amountCents]),
      ] as Array<[string, number]>
    ).filter(([, amt]) => amt > 0);

    // Pre-calculate PAYE card height & footer reserve so stacked tables adapt cleanly to 1 A4 page
    const taxableRows: Array<[string, string, boolean?]> = [
      ['Cash Gross Pay', kes(entry.grossPayCents)],
      ...(entry.nonCashBenefitsCents > 0
        ? ([['Add: Non-Cash Benefits (Info)', kes(entry.nonCashBenefitsCents)]] as Array<[string, string]>)
        : []),
      ['Less: Allowable Pension (NSSF + RBA)', `(${kes(entry.allowablePensionCents)})`],
      ['Less: SHIF / SHA & Housing Levy', `(${kes(entry.shifEmployeeCents + entry.housingLevyEmployeeCents)})`],
      ...(entry.allowableMedicalFundCents + entry.allowableMortgageInterestCents > 0
        ? ([['Less: PRMF / Mortgage Interest', `(${kes(entry.allowableMedicalFundCents + entry.allowableMortgageInterestCents)})`]] as Array<[string, string]>)
        : []),
      ...(entry.disabilityExemptionAppliedCents > 0
        ? ([['Less: Disability Exemption', `(${kes(entry.disabilityExemptionAppliedCents)})`]] as Array<[string, string]>)
        : []),
      ['Taxable (Chargeable) Pay', kes(entry.taxableIncomeCents), true],
    ];

    const taxReliefRows: Array<[string, string, boolean?]> = [
      ['Taxable (Chargeable) Pay', kes(entry.taxableIncomeCents)],
      ['Gross Tax Charged (PAYE Bands)', kes(entry.grossPayeCents)],
      ['Less: Monthly Personal Relief', `(${kes(entry.personalReliefCents)})`],
      ...(entry.insuranceReliefCents > 0
        ? ([['Less: Insurance Relief', `(${kes(entry.insuranceReliefCents)})`]] as Array<[string, string]>)
        : []),
      ['Net PAYE Tax Deducted', kes(entry.netPayeCents), true],
    ];

    const footH = 72;
    const footBottom = 40;
    const footTop = footBottom + footH;
    const ytdReserve = ytd ? 62 : 0; // 46pt strip + min margins
    const netH = 38;
    const aMaxRows = Math.max(taxableRows.length, taxReliefRows.length);
    const aRowH = aMaxRows > 7 ? 11.8 : 13.0;
    const aHdrH = 17;
    const aCardH = aHdrH + aMaxRows * aRowH + 10;

    const tblHdrH = 18;
    const tblTotH = 19;
    const nonCashNoteH = entry.nonCashBenefitsCents > 0 ? 11 : 0;
    const earnTop = profBottom - 12;
    const stackedGap = 10;
    const earnRowCount = Math.max(earnings.length, 1);
    const dedRowCount = Math.max(deductions.length, 1);
    const fixedBelowProf =
      12 + // gap to earnings
      tblHdrH +
      tblTotH +
      stackedGap +
      tblHdrH +
      tblTotH +
      nonCashNoteH +
      10 +
      netH +
      11 +
      aCardH +
      ytdReserve;
    const availForRows = Math.max(120, profBottom - footTop - fixedBelowProf);
    const tblRowH = Math.min(16.2, Math.max(10.5, availForRows / (earnRowCount + dedRowCount)));
    const tblTextSize = tblRowH < 12 ? 6.8 : 7.4;

    const drawStackedTable = (
      topY: number,
      title: string,
      accent: ReturnType<typeof rgb>,
      totalTint: ReturnType<typeof rgb>,
      totalLabel: string,
      totalAmtCents: number,
      rows: Array<[string, number, boolean?]>,
      minRows: number
    ): number => {
      const count = Math.max(rows.length, minRows);
      const bodyH = count * tblRowH;
      const height = tblHdrH + bodyH + tblTotH;
      const bottomY = topY - height;

      page.drawRectangle({
        x: mx,
        y: bottomY,
        width: cw,
        height,
        color: white,
        borderColor: lineStrong,
        borderWidth: 0.7,
      });

      // Header bar
      page.drawRectangle({ x: mx, y: topY - tblHdrH, width: cw, height: tblHdrH, color: headerBg });
      page.drawLine({
        start: { x: mx, y: topY - tblHdrH },
        end: { x: rightX, y: topY - tblHdrH },
        thickness: 1.4,
        color: accent,
      });
      page.drawText(title, { x: mx + 10, y: topY - 12.0, size: 7.0, font: fontBold, color: accent });
      drawRightText(page, 'AMOUNT (KES)', rightX - 10, topY - 12.0, fontBold, 6.2, muted);

      // Rows
      for (let i = 0; i < count; i += 1) {
        const ry = topY - tblHdrH - (i + 1) * tblRowH;
        if (i % 2 === 1) {
          page.drawRectangle({ x: mx + 0.5, y: ry, width: cw - 1, height: tblRowH, color: subtle });
        }
        if (i < count - 1) {
          page.drawLine({ start: { x: mx + 8, y: ry }, end: { x: rightX - 8, y: ry }, thickness: 0.3, color: line });
        }
        const item = rows[i];
        if (!item) continue;
        const [label, amt, isInfo] = item;
        const usedFont = isInfo ? fontOblique : font;
        const textColor = isInfo ? muted : ink;
        const textY = ry + (tblRowH - tblTextSize) / 2 + 1.1;
        page.drawText(fitText(label, usedFont, tblTextSize, cw - 120), {
          x: mx + 10,
          y: textY,
          size: tblTextSize,
          font: usedFont,
          color: textColor,
        });
        drawRightText(page, kes(amt), rightX - 10, textY, usedFont, tblTextSize, textColor);
      }

      // Totals footer row
      page.drawRectangle({ x: mx + 0.5, y: bottomY + 0.5, width: cw - 1, height: tblTotH - 0.5, color: totalTint });
      page.drawLine({
        start: { x: mx, y: bottomY + tblTotH },
        end: { x: rightX, y: bottomY + tblTotH },
        thickness: 0.8,
        color: accent,
      });
      page.drawText(totalLabel, { x: mx + 10, y: bottomY + 6.4, size: 7.4, font: fontBold, color: ink });
      drawRightText(page, kes(totalAmtCents), rightX - 10, bottomY + 6.4, fontBold, 7.9, accent);

      return bottomY;
    };

    const earnBottom = drawStackedTable(
      earnTop,
      'EARNINGS',
      forest,
      forestSoft,
      'TOTAL GROSS PAY',
      entry.grossPayCents,
      earnings,
      1
    );

    const dedBottom = drawStackedTable(
      earnBottom - stackedGap,
      'DEDUCTIONS',
      crimson,
      crimsonSoft,
      'TOTAL DEDUCTIONS',
      entry.totalDeductionsCents,
      deductions,
      1
    );

    let cursorY = dedBottom;
    if (entry.nonCashBenefitsCents > 0) {
      cursorY -= 9;
      page.drawText(
        '* Non-cash benefits are excluded from cash gross pay above and included solely in PAYE taxable pay computation.',
        { x: mx, y: cursorY, size: 6.1, font: fontOblique, color: muted }
      );
    }

    // ------------------------------------------------------------------
    // 4. NET PAY RECONCILIATION BAR + AMOUNT IN WORDS
    // ------------------------------------------------------------------
    const netBottom = cursorY - 10 - netH;
    page.drawRectangle({
      x: mx,
      y: netBottom,
      width: cw,
      height: netH,
      color: forestSoft,
      borderColor: forestBorder,
      borderWidth: 0.85,
    });
    page.drawRectangle({ x: mx, y: netBottom, width: 4, height: netH, color: forest });

    page.drawText('NET PAY', { x: mx + 14, y: netBottom + 24.5, size: 8.2, font: fontBold, color: forest });
    page.drawText(
      `Gross ${kes(entry.grossPayCents)}  -  Deductions ${kes(entry.totalDeductionsCents)}  •  Paid ${payDateLabel} (${entry.payableDays}/${entry.totalPeriodDays} days)`,
      { x: mx + 60, y: netBottom + 24.5, size: 7.0, font, color: slate }
    );
    drawRightText(page, `KES ${kes(entry.netPayCents)}`, rightX - 12, netBottom + 22.0, fontBold, 13.0, forest);

    const wordsLine = fitText(`Amount in words: ${amountInWordsKes(entry.netPayCents)}`, fontOblique, 6.8, cw - 28);
    page.drawText(wordsLine, { x: mx + 14, y: netBottom + 9.0, size: 6.8, font: fontOblique, color: slate });

    // ------------------------------------------------------------------
    // 5. TAXABLE PAY & PAYE COMPUTATION (NO EMPLOYER COSTS)
    // ------------------------------------------------------------------
    const aTop = netBottom - 11;
    const aBottom = aTop - aCardH;
    const aSplitX = mx + cw / 2;

    page.drawRectangle({
      x: mx,
      y: aBottom,
      width: cw,
      height: aCardH,
      color: white,
      borderColor: lineStrong,
      borderWidth: 0.65,
    });
    page.drawRectangle({ x: mx, y: aTop - aHdrH, width: cw, height: aHdrH, color: headerBg });
    page.drawLine({ start: { x: mx, y: aTop - aHdrH }, end: { x: rightX, y: aTop - aHdrH }, thickness: 0.6, color: lineStrong });
    page.drawLine({ start: { x: aSplitX, y: aTop - aHdrH }, end: { x: aSplitX, y: aBottom }, thickness: 0.5, color: line });

    page.drawText(`TAXABLE PAY & PAYE COMPUTATION (${run.periodYear})`, {
      x: mx + 10,
      y: aTop - 11.0,
      size: 6.5,
      font: fontBold,
      color: slate,
    });
    drawRightText(page, 'AMOUNT (KES)', rightX - 10, aTop - 11.0, fontBold, 6.0, muted);

    const drawSubRows = (
      sx: number,
      sw: number,
      rows: Array<[string, string, boolean?]>
    ) => {
      rows.forEach(([lbl, val, isBold], idx) => {
        const ry = aTop - aHdrH - 4 - (idx + 1) * aRowH;
        if (isBold) {
          page.drawLine({
            start: { x: sx + 8, y: ry + aRowH - 0.5 },
            end: { x: sx + sw - 8, y: ry + aRowH - 0.5 },
            thickness: 0.45,
            color: lineStrong,
          });
        }
        const f = isBold ? fontBold : font;
        const c = isBold ? ink : slate;
        page.drawText(fitText(lbl, f, 6.9, sw - 78), { x: sx + 10, y: ry + 3.2, size: 6.9, font: f, color: c });
        drawRightText(page, val, sx + sw - 10, ry + 3.2, f, 6.9, isBold && lbl.includes('Net PAYE') ? forest : c);
      });
    };

    drawSubRows(mx, cw / 2, taxableRows);
    drawSubRows(aSplitX, cw / 2, taxReliefRows);

    // ------------------------------------------------------------------
    // 6. YEAR-TO-DATE (YTD) CUMULATIVE SUMMARY STRIP
    // ------------------------------------------------------------------
    if (ytd && aBottom >= footTop + 50) {
      const ytdH = 46;
      const freeSpace = aBottom - footTop;
      const ytdBottom = footBottom + footH + Math.max(8, Math.min(26, (freeSpace - ytdH) / 2));
      const ytdTop = ytdBottom + ytdH;
      const ytdHdrH = 15.0;

      page.drawRectangle({
        x: mx,
        y: ytdBottom,
        width: cw,
        height: ytdH,
        color: subtle,
        borderColor: lineStrong,
        borderWidth: 0.65,
      });
      page.drawRectangle({ x: mx, y: ytdTop - ytdHdrH, width: cw, height: ytdHdrH, color: headerBg });
      page.drawLine({ start: { x: mx, y: ytdTop - ytdHdrH }, end: { x: rightX, y: ytdTop - ytdHdrH }, thickness: 0.5, color: lineStrong });
      page.drawText(
        `YEAR-TO-DATE SUMMARY  •  ${ytd.year} CUMULATIVE THROUGH ${shortMonth.toUpperCase()} (${ytd.monthsPaidCount} ${ytd.monthsPaidCount === 1 ? 'MONTH' : 'MONTHS'})`,
        { x: mx + 9, y: ytdTop - 10.0, size: 6.2, font: fontBold, color: slate }
      );

      const ytdCols: Array<[string, string, boolean?]> = [
        ['YTD GROSS', kes(ytd.grossPayCents)],
        ['YTD TAXABLE', kes(ytd.taxableIncomeCents)],
        ['YTD PAYE', kes(ytd.payeCents)],
        ['YTD NSSF', kes(ytd.nssfCents)],
        ['YTD SHIF', kes(ytd.shifCents)],
        ['YTD AHL', kes(ytd.ahlCents)],
        ['YTD NET PAY', kes(ytd.netPayCents), true],
      ];
      const yColW = cw / ytdCols.length;
      ytdCols.forEach(([lbl, val, isHighlight], idx) => {
        const ycx = mx + idx * yColW;
        if (idx > 0) {
          page.drawLine({ start: { x: ycx, y: ytdTop - ytdHdrH }, end: { x: ycx, y: ytdBottom }, thickness: 0.4, color: line });
        }
        page.drawText(lbl, { x: ycx + 6, y: ytdBottom + 19.5, size: 5.5, font: fontBold, color: isHighlight ? forest : muted });
        let vs = 7.0;
        while (vs > 5.4 && fontBold.widthOfTextAtSize(val, vs) > yColW - 10) {
          vs -= 0.3;
        }
        page.drawText(val, { x: ycx + 6, y: ytdBottom + 7.5, size: vs, font: fontBold, color: isHighlight ? forest : ink });
      });
    }

    // ------------------------------------------------------------------
    // 8. ANCHORED AUTHORIZED SIGNATORY & QR VERIFICATION FOOTER CARD
    // ------------------------------------------------------------------
    // Footer card dimensions defined above for dynamic YTD positioning

    page.drawRectangle({
      x: mx,
      y: footBottom,
      width: cw,
      height: footH,
      color: white,
      borderColor: lineStrong,
      borderWidth: 0.65,
    });
    const footSplitX = rightX - 208;
    page.drawLine({ start: { x: footSplitX, y: footTop - 8 }, end: { x: footSplitX, y: footBottom + 8 }, thickness: 0.5, color: line });

    // Left: Signature & approval metadata
    if (input.signaturePng) {
      try {
        const sigImg = await doc.embedPng(input.signaturePng);
        const sScale = Math.min(110 / sigImg.width, 30 / sigImg.height);
        page.drawImage(sigImg, {
          x: mx + 12,
          y: footBottom + 32,
          width: sigImg.width * sScale,
          height: sigImg.height * sScale,
        });
      } catch {
        // Gracefully omit malformed signature PNG
      }
    }
    page.drawLine({ start: { x: mx + 12, y: footBottom + 29 }, end: { x: mx + 168, y: footBottom + 29 }, thickness: 0.6, color: muted });
    page.drawText('Authorized Signatory', { x: mx + 12, y: footBottom + 19, size: 7.0, font: fontBold, color: ink });
    page.drawText(
      `Approved: ${formatShortDate(run.approvedAt ?? run.paidAt)}  •  Disbursed: ${payDateLabel}`,
      { x: mx + 12, y: footBottom + 9.5, size: 6.2, font, color: muted }
    );
    if (entry.adjustmentNote) {
      page.drawText(fitText(`Note: ${entry.adjustmentNote}`, fontOblique, 6.2, 130), {
        x: mx + 178,
        y: footBottom + 19,
        size: 6.2,
        font: fontOblique,
        color: muted,
      });
    }

    // Right: Framed QR Code verification panel
    const verifyUrl = `${this.appBaseUrl}/verify-payslip/${encodeURIComponent(entry.verificationHash)}`;
    const qrDataUrl = await QRCode.toDataURL(verifyUrl, { margin: 1, width: 160 });
    const qrBytes = Buffer.from(qrDataUrl.split(',')[1], 'base64');
    const qrImg = await doc.embedPng(qrBytes);
    const qrSize = 54;
    const qrX = rightX - 10 - qrSize;
    const qrY = footBottom + (footH - qrSize) / 2;

    page.drawRectangle({
      x: qrX - 2,
      y: qrY - 2,
      width: qrSize + 4,
      height: qrSize + 4,
      color: white,
      borderColor: line,
      borderWidth: 0.6,
    });
    page.drawImage(qrImg, { x: qrX, y: qrY, width: qrSize, height: qrSize });

    page.drawText('AUTHENTICITY VERIFICATION', { x: footSplitX + 12, y: footTop - 18, size: 6.4, font: fontBold, color: forest });
    page.drawText('Scan the QR code to verify this', { x: footSplitX + 12, y: footTop - 30, size: 6.3, font, color: slate });
    page.drawText('payslip directly online.', { x: footSplitX + 12, y: footTop - 39, size: 6.3, font, color: slate });
    page.drawText(`ID: ${entry.verificationHash.slice(0, 18)}…`, { x: footSplitX + 12, y: footTop - 52, size: 6.0, font: fontBold, color: muted });
    page.drawText(`Run: ${run.runNumber}`, { x: footSplitX + 12, y: footTop - 61, size: 6.0, font, color: muted });

    // ------------------------------------------------------------------
    // 9. CONFIDENTIALITY NOTICE
    // ------------------------------------------------------------------
    page.drawText(
      `CONFIDENTIAL — Issued exclusively to ${entry.fullName}. Bank & M-Pesa accounts are masked for security.`,
      { x: mx, y: 24, size: 6.2, font, color: muted }
    );
    drawRightText(page, `Darasa360° Payroll  •  Template v${PAYSLIP_TEMPLATE_VERSION}`, rightX, 24, font, 6.2, muted);

    const bytes = await doc.save();
    return Buffer.from(bytes);
  }

  /**
   * Renders Landscape A4 KRA Appendix 2A — Form P9A (Tax Deduction Card, 2026 format)
   * with Columns A–O (including E1/E2/E3, AHL, SHIF, PRMF, Owner-Occupied Interest, and Housing Relief).
   */
  public async renderKraP9aPdf(input: {
    schoolName: string;
    employerKraPin: string;
    taxYear: number;
    staffName: string;
    employeeMainName?: string;
    employeeOtherNames?: string;
    staffKraPin: string;
    staffNumber: string;
    p9aRefNo?: string;
    generatedAt?: Date;
    months: P9AMonthRow[];
  }): Promise<Buffer> {
    const doc = await PDFDocument.create();
    const page = doc.addPage([841.89, 595.28]); // A4 landscape
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

    const black = rgb(0.08, 0.08, 0.08);
    const darkText = rgb(0.12, 0.12, 0.12);
    const kraGreen = rgb(0.0, 0.5, 0.0);
    const headerFill = rgb(0.90, 0.90, 0.90);
    const totalsFill = rgb(0.94, 0.94, 0.94);

    const pageW = 841.89;
    const marginX = 20;
    const tableW = 802; // Exact sum of column widths below

    // --- 1. Centered Official KRA Logo + Titles ---
    const logoBytes = loadKraLogoBytes();
    let cursorY = 582;
    if (logoBytes) {
      try {
        const logoImg = await doc.embedPng(logoBytes);
        const logoH = 44;
        const logoW = Math.round((logoImg.width / logoImg.height) * logoH);
        page.drawImage(logoImg, {
          x: (pageW - logoW) / 2,
          y: cursorY - logoH,
          width: logoW,
          height: logoH,
        });
        cursorY -= logoH + 6;
      } catch {
        cursorY -= 8;
        const fallbackTitle = 'KENYA REVENUE AUTHORITY';
        const tw = fontBold.widthOfTextAtSize(fallbackTitle, 14);
        page.drawText(fallbackTitle, { x: (pageW - tw) / 2, y: cursorY - 12, size: 14, font: fontBold, color: black });
        cursorY -= 22;
      }
    } else {
      cursorY -= 8;
      const fallbackTitle = 'KENYA REVENUE AUTHORITY';
      const tw = fontBold.widthOfTextAtSize(fallbackTitle, 14);
      page.drawText(fallbackTitle, { x: (pageW - tw) / 2, y: cursorY - 12, size: 14, font: fontBold, color: black });
      cursorY -= 22;
    }

    const isoText = 'ISO 9001:2015 CERTIFIED';
    page.drawText(isoText, {
      x: (pageW - fontBold.widthOfTextAtSize(isoText, 7.2)) / 2,
      y: cursorY - 7,
      size: 7.2,
      font: fontBold,
      color: black,
    });
    cursorY -= 14;

    const cardTitle = `KENYA REVENUE AUTHORITY DOMESTIC TAXES DEPARTMENT  TAX DEDUCTION CARD YEAR ${input.taxYear}`;
    page.drawText(cardTitle, {
      x: (pageW - fontBold.widthOfTextAtSize(cardTitle, 8.6)) / 2,
      y: cursorY - 8,
      size: 8.6,
      font: fontBold,
      color: black,
    });
    cursorY -= 14;

    // --- 2. Outer Green Box Geometry ---
    const boxTopY = cursorY;
    const metaH = 54;
    const hdrRow1H = 44;
    const hdrRow2H = 22;
    const dataRowH = 15.2;
    const totalRowH = 16.5;

    // Ensure exactly 12 rows (January–December)
    const monthByNum = new Map(input.months.map((m) => [m.month, m]));
    const fullMonths: P9AMonthRow[] = [];
    for (let mo = 1; mo <= 12; mo += 1) {
      fullMonths.push(
        monthByNum.get(mo) ?? {
          month: mo,
          basicSalaryCents: 0,
          benefitsNonCashCents: 0,
          valueOfQuartersCents: 0,
          totalGrossPayCents: 0,
          definedContrib30PctCents: 0,
          definedContribActualCents: 0,
          definedContribFixedCents: 0,
          affordableHousingLevyCents: 0,
          shifCents: 0,
          prmfCents: 0,
          ownerOccupiedInterestCents: 0,
          totalDeductionsCents: 0,
          chargeablePayCents: 0,
          taxChargedCents: 0,
          personalReliefCents: 0,
          insuranceReliefCents: 0,
          housingReliefCents: 0,
          payeTaxCents: 0,
        }
      );
    }

    const tableTopY = boxTopY - metaH;
    const tableBodyTopY = tableTopY - hdrRow1H - hdrRow2H;
    const totalsTopY = tableBodyTopY - 12 * dataRowH;
    const boxBottomY = totalsTopY - totalRowH;

    // --- 3. Metadata Header Section (inside green box) ---
    const refNo = input.p9aRefNo || DEFAULT_P9A_REF_NO;
    const employerName = (input.schoolName || 'DARASA360° SCHOOL').toUpperCase();
    const empMainName = (input.employeeMainName || input.staffName || '').toUpperCase();
    const empOtherNames = (input.employeeOtherNames || '').toUpperCase();

    page.drawText('APPENDIX 2A', { x: marginX + 4, y: boxTopY - 12, size: 7.4, font: fontBold, color: black });
    page.drawText(`(P9A) Ref No. ${refNo}`, { x: marginX + 148, y: boxTopY - 12, size: 7.4, font: fontBold, color: black });

    page.drawText('Employers Name', { x: marginX + 4, y: boxTopY - 24, size: 6.9, font, color: darkText });
    page.drawText(employerName.slice(0, 52), { x: marginX + 148, y: boxTopY - 24, size: 7.0, font, color: black });
    page.drawText("Employer's PIN", { x: marginX + 412, y: boxTopY - 24, size: 6.9, font, color: darkText });
    page.drawText((input.employerKraPin || '—').toUpperCase(), { x: marginX + 610, y: boxTopY - 24, size: 7.0, font, color: black });

    page.drawText("Employee's Main Name", { x: marginX + 4, y: boxTopY - 36, size: 6.9, font, color: darkText });
    page.drawText(empMainName.slice(0, 52), { x: marginX + 148, y: boxTopY - 36, size: 7.0, font, color: black });
    page.drawText("Employee's PIN", { x: marginX + 412, y: boxTopY - 36, size: 6.9, font, color: darkText });
    page.drawText((input.staffKraPin || '—').toUpperCase(), { x: marginX + 610, y: boxTopY - 36, size: 7.0, font, color: black });

    page.drawText("Employee's Other Names", { x: marginX + 4, y: boxTopY - 48, size: 6.9, font, color: darkText });
    if (empOtherNames) {
      page.drawText(empOtherNames.slice(0, 52), { x: marginX + 148, y: boxTopY - 48, size: 7.0, font, color: black });
    }

    // --- 4. Table Columns Definition (19 sub-columns summing to 802pt) ---
    const cols: Array<{ key: string; label1: string; label2: string; w: number; isE?: boolean }> = [
      { key: 'month', label1: 'MONTH', label2: 'MONTH', w: 47 },
      { key: 'a', label1: 'Basic Salary', label2: 'A', w: 45 },
      { key: 'b', label1: 'Benefits- NonCash', label2: 'B', w: 38 },
      { key: 'c', label1: 'Value of Quarters', label2: 'C', w: 37 },
      { key: 'd', label1: 'Total Gross Pay', label2: 'D', w: 45 },
      { key: 'e1', label1: '', label2: 'E1 30% of A', w: 45, isE: true },
      { key: 'e2', label1: '', label2: 'E2 Actual', w: 42, isE: true },
      { key: 'e3', label1: '', label2: 'E3 Fixed', w: 42, isE: true },
      { key: 'f', label1: 'Affordable Housing Levy(AHL)', label2: 'F', w: 41 },
      { key: 'g', label1: 'Social Health Insurance Fund(SHIF)', label2: 'G', w: 41 },
      { key: 'h', label1: 'Post Retirement Medical Fund (PRMF)', label2: 'H', w: 39 },
      { key: 'i', label1: 'Owner-Occupied Interest', label2: 'I', w: 41 },
      { key: 'j', label1: 'Total Deductions (Lower of E +F+G+H+I)', label2: 'J', w: 46 },
      { key: 'k', label1: 'Chargeable Pay (D-J)', label2: 'K', w: 47 },
      { key: 'l', label1: 'Tax Charged', label2: 'L', w: 44 },
      { key: 'm', label1: 'Personal Relief', label2: 'M', w: 42 },
      { key: 'n', label1: 'Insurance Relief', label2: 'N', w: 38 },
      { key: 'hr', label1: 'Housing Relief', label2: '', w: 36 },
      { key: 'o', label1: 'PAYE Tax (L- M-N)', label2: 'O', w: 46 },
    ];

    // Header backgrounds
    page.drawRectangle({
      x: marginX,
      y: tableBodyTopY,
      width: tableW,
      height: hdrRow1H + hdrRow2H,
      color: headerFill,
    });

    // Draw header labels & vertical borders
    let cx = marginX;
    let eStartX = 0;
    let eTotalW = 0;
    for (const col of cols) {
      if (col.key === 'e1') eStartX = cx;
      if (col.isE) eTotalW += col.w;

      if (!col.isE) {
        drawCenteredLines(page, col.label1, cx, tableTopY, col.w, hdrRow1H, font, 5.7, black, 1.35);
        page.drawLine({
          start: { x: cx, y: tableTopY },
          end: { x: cx, y: boxBottomY },
          thickness: 0.55,
          color: kraGreen,
        });
      } else if (col.key !== 'e1') {
        // Internal E sub-column lines start below the merged E header
        page.drawLine({
          start: { x: cx, y: tableTopY - hdrRow1H },
          end: { x: cx, y: boxBottomY },
          thickness: 0.55,
          color: kraGreen,
        });
      } else {
        // Left border of merged E column starts at tableTopY
        page.drawLine({
          start: { x: cx, y: tableTopY },
          end: { x: cx, y: boxBottomY },
          thickness: 0.55,
          color: kraGreen,
        });
      }

      if (col.label2) {
        drawCenteredLines(page, col.label2, cx, tableTopY - hdrRow1H, col.w, hdrRow2H, font, 6.1, black, 1.1);
      }

      cx += col.w;
    }

    // Merged E header label
    drawCenteredLines(
      page,
      'Define Contribution Retirement Scheme',
      eStartX,
      tableTopY,
      eTotalW,
      hdrRow1H,
      font,
      6.4,
      black,
      1.3
    );

    // Horizontal lines separating meta / header rows
    page.drawLine({ start: { x: marginX, y: tableTopY }, end: { x: marginX + tableW, y: tableTopY }, thickness: 0.8, color: kraGreen });
    page.drawLine({ start: { x: marginX, y: tableTopY - hdrRow1H }, end: { x: marginX + tableW, y: tableTopY - hdrRow1H }, thickness: 0.65, color: kraGreen });
    page.drawLine({ start: { x: marginX, y: tableBodyTopY }, end: { x: marginX + tableW, y: tableBodyTopY }, thickness: 0.8, color: kraGreen });

    // --- 5. Monthly Data Rows ---
    const totals = {
      a: 0, b: 0, c: 0, d: 0,
      e1: 0, e2: 0, e3: 0,
      f: 0, g: 0, h: 0, i: 0,
      j: 0, k: 0, l: 0, m: 0, n: 0, hr: 0, o: 0,
    };

    const drawRightNumber = (valStr: string, colX: number, colW: number, rowBottomY: number, rowH: number, usedFont: PDFFont, baseSize = 6.0) => {
      let size = baseSize;
      const maxW = colW - 4.5;
      while (size > 4.4 && usedFont.widthOfTextAtSize(valStr, size) > maxW) {
        size -= 0.25;
      }
      const tw = usedFont.widthOfTextAtSize(valStr, size);
      page.drawText(valStr, {
        x: colX + colW - 2.5 - tw,
        y: rowBottomY + (rowH - size) / 2 + 1.0,
        size,
        font: usedFont,
        color: black,
      });
    };

    for (let idx = 0; idx < fullMonths.length; idx += 1) {
      const m = fullMonths[idx];
      const rowBottomY = tableBodyTopY - (idx + 1) * dataRowH;

      totals.a += m.basicSalaryCents;
      totals.b += m.benefitsNonCashCents;
      totals.c += m.valueOfQuartersCents;
      totals.d += m.totalGrossPayCents;
      totals.e1 += m.definedContrib30PctCents;
      totals.e2 += m.definedContribActualCents;
      totals.e3 += m.definedContribFixedCents;
      totals.f += m.affordableHousingLevyCents;
      totals.g += m.shifCents;
      totals.h += m.prmfCents;
      totals.i += m.ownerOccupiedInterestCents;
      totals.j += m.totalDeductionsCents;
      totals.k += m.chargeablePayCents;
      totals.l += m.taxChargedCents;
      totals.m += m.personalReliefCents;
      totals.n += m.insuranceReliefCents;
      totals.hr += m.housingReliefCents;
      totals.o += m.payeTaxCents;

      const values = [
        MONTH_NAMES[m.month - 1] ?? String(m.month),
        kes(m.basicSalaryCents),
        kes(m.benefitsNonCashCents),
        kes(m.valueOfQuartersCents),
        kes(m.totalGrossPayCents),
        kes(m.definedContrib30PctCents),
        kes(m.definedContribActualCents),
        kes(m.definedContribFixedCents),
        kes(m.affordableHousingLevyCents),
        kes(m.shifCents),
        kes(m.prmfCents),
        kes(m.ownerOccupiedInterestCents),
        kes(m.totalDeductionsCents),
        kes(m.chargeablePayCents),
        kes(m.taxChargedCents),
        kes(m.personalReliefCents),
        kes(m.insuranceReliefCents),
        kes(m.housingReliefCents),
        kes(m.payeTaxCents),
      ];

      let rx = marginX;
      cols.forEach((col, cIdx) => {
        if (cIdx === 0) {
          page.drawText(values[0], {
            x: rx + 2.5,
            y: rowBottomY + (dataRowH - 6.0) / 2 + 1.0,
            size: 6.0,
            font,
            color: black,
          });
        } else {
          drawRightNumber(values[cIdx], rx, col.w, rowBottomY, dataRowH, font, 5.9);
        }
        rx += col.w;
      });

      page.drawLine({
        start: { x: marginX, y: rowBottomY },
        end: { x: marginX + tableW, y: rowBottomY },
        thickness: 0.5,
        color: kraGreen,
      });
    }

    // --- 6. Totals Row ---
    page.drawRectangle({
      x: marginX,
      y: boxBottomY,
      width: tableW,
      height: totalRowH,
      color: totalsFill,
    });

    // Re-draw vertical grid lines cleanly over Totals fill
    let tx = marginX;
    for (const col of cols) {
      page.drawLine({
        start: { x: tx, y: totalsTopY },
        end: { x: tx, y: boxBottomY },
        thickness: 0.55,
        color: kraGreen,
      });
      tx += col.w;
    }

    const totalVals = [
      'Totals',
      kes(totals.a),
      kes(totals.b),
      kes(totals.c),
      kes(totals.d),
      kes(totals.e1),
      kes(totals.e2),
      kes(totals.e3),
      kes(totals.f),
      kes(totals.g),
      kes(totals.h),
      kes(totals.i),
      kes(totals.j),
      kes(totals.k),
      kes(totals.l),
      kes(totals.m),
      kes(totals.n),
      kes(totals.hr),
      kes(totals.o),
    ];

    tx = marginX;
    cols.forEach((col, cIdx) => {
      if (cIdx === 0) {
        page.drawText('Totals', {
          x: tx + 2.5,
          y: boxBottomY + (totalRowH - 6.3) / 2 + 1.0,
          size: 6.3,
          font: fontBold,
          color: black,
        });
      } else {
        drawRightNumber(totalVals[cIdx], tx, col.w, boxBottomY, totalRowH, fontBold, 5.8);
      }
      tx += col.w;
    });

    // Top border of totals row + Outer green rectangle border
    page.drawLine({ start: { x: marginX, y: totalsTopY }, end: { x: marginX + tableW, y: totalsTopY }, thickness: 1.0, color: kraGreen });
    page.drawRectangle({
      x: marginX,
      y: boxBottomY,
      width: tableW,
      height: boxTopY - boxBottomY,
      borderColor: kraGreen,
      borderWidth: 1.4,
    });

    // --- 7. Summary Strip Below Table ---
    const summaryY = boxBottomY - 22;
    page.drawText(`TOTAL CHARGEABLE PAY (COL. K)  Kshs. ${kes(totals.k)}`, {
      x: marginX,
      y: summaryY,
      size: 7.4,
      font: fontBold,
      color: black,
    });
    const totalTaxLabel = `TOTAL TAX (O)  ${kes(totals.o)}`;
    page.drawText(totalTaxLabel, {
      x: marginX + tableW - fontBold.widthOfTextAtSize(totalTaxLabel, 7.4),
      y: summaryY,
      size: 7.4,
      font: fontBold,
      color: black,
    });

    // --- 8. Statutory Notes (2026 Appendix 2A) ---
    let noteY = summaryY - 24;
    const notes: Array<{ text: string; indent?: number }> = [
      { text: '1. Use P9A (a) For all liable employees and where director/employee received' },
      { text: 'Benefits in addition to cash emoluments (i) Photostat copy of interest certificate and statement of' },
      { text: '(b) Where an employee is eligible to deduction on owner occupier interest. account from the Financial Institution' },
      { text: '(c) Where an employee contributes to a post retirement medical fund' },
      { text: '2. (a) Deductible interest in respect of any month prior to December 2024 must not exceed Kshs. 25,000/= and commencing December 2024 must not exceed 30,000/= (ii) The DECLARATION duly' },
      { text: 'signed by the employee.' },
      { text: '(b) Deductible pension contribution in respect of any month prior to December 2024 must not exceed Kshs. 20,000/= and commencing December 2024 must not exceed 30,000/=', indent: 12 },
      { text: '(c) Deductible contribution to a post retirement medical fund in respect of any month is effective from December 2024, must not exceed Kshs.15,000/=', indent: 12 },
      { text: '(d) Deductible Contribution to the Social Health Insurance Fund (SHIF) and deductions made towards Affordable Housing Levy (AHL) are effective December 2024', indent: 12 },
      { text: '(e) Personal Relief is Kshs. 2400 per Month or 28,800 per year', indent: 12 },
      { text: '(f) Insurance Relief is 15% of the Premium up to a Maximum of Kshs. 5,000 per month or Kshs. 60,000 per year', indent: 12 },
    ];
    for (const line of notes) {
      page.drawText(line.text, {
        x: marginX + (line.indent ?? 0),
        y: noteY,
        size: 6.45,
        font,
        color: darkText,
      });
      noteY -= 8.6;
    }

    // --- 9. Employer & Timestamp Footer ---
    page.drawText(employerName, {
      x: marginX,
      y: Math.max(28, noteY - 6),
      size: 8.0,
      font,
      color: black,
    });
    page.drawText(formatP9Timestamp(input.generatedAt ?? new Date()), {
      x: marginX,
      y: Math.max(14, noteY - 24),
      size: 7.4,
      font,
      color: darkText,
    });

    const bytes = await doc.save();
    return Buffer.from(bytes);
  }
}
