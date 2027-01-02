import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import type { BankEftTemplate, KenyaBankInfo, PayrollEntryRecord } from '../payroll.types.ts';
import { prorateAmountCents } from './proration.engine.ts';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const banksJsonPath = path.resolve(currentDir, '..', 'data', 'kenya-banks.json');

let cachedBanks: KenyaBankInfo[] | null = null;

export function getKenyaBanks(): KenyaBankInfo[] {
  if (!cachedBanks) {
    const raw = fs.readFileSync(banksJsonPath, 'utf8');
    cachedBanks = JSON.parse(raw) as KenyaBankInfo[];
  }
  return cachedBanks;
}

export function findKenyaBank(bankCode: string | null | undefined): KenyaBankInfo | null {
  if (!bankCode) return null;
  const clean = bankCode.trim().padStart(2, '0');
  return getKenyaBanks().find((b) => b.code === clean || b.eftCode === clean) ?? null;
}

export interface ResolvedBankBranchCodes {
  bankCode: string;
  branchCode: string;
  /** Combined 5-digit BankCode + BranchCode sort format (e.g. "01100", "68001"). */
  bankBranchCode: string;
}

/**
 * Resolves separate and combined (BankCode + BranchCode) codes without double-prefixing.
 * Supports both 3-digit branch codes (e.g. "100") and already-combined 5-digit codes (e.g. "01100").
 */
export function resolveBankBranchCodes(
  bankCode: string | null | undefined,
  bankBranchCode: string | null | undefined,
  paymentChannel: 'BANK' | 'MPESA' = 'BANK'
): ResolvedBankBranchCodes {
  if (paymentChannel === 'MPESA') {
    return { bankCode: 'MPESA', branchCode: '00000', bankBranchCode: '' };
  }

  const bank = findKenyaBank(bankCode);
  const cbkCode = (bankCode ?? bank?.code ?? '01').trim().padStart(2, '0').slice(-2);
  const eftCode = (bank?.eftCode ?? cbkCode).trim().padStart(2, '0').slice(-2);
  const rawDigits = (bankBranchCode ?? '').replace(/\D/g, '');

  let combined: string;
  if (rawDigits.length >= 5) {
    const firstFive = rawDigits.slice(0, 5);
    // Normalize Equity-style CBK prefix (43xxx) to its EFT clearing prefix (68xxx)
    combined =
      cbkCode !== eftCode && firstFive.startsWith(cbkCode)
        ? `${eftCode}${firstFive.slice(2)}`
        : firstFive;
  } else if (rawDigits.length > 0) {
    combined = `${eftCode}${rawDigits.padStart(3, '0').slice(-3)}`;
  } else if (bank?.defaultBranchCode) {
    combined = bank.defaultBranchCode.replace(/\D/g, '').padStart(5, '0').slice(0, 5);
  } else {
    combined = `${eftCode}000`;
  }

  return {
    bankCode: eftCode,
    branchCode: combined.slice(2, 5),
    bankBranchCode: combined,
  };
}

export function formatCombinedBankBranchCode(
  bankCode: string | null | undefined,
  bankBranchCode: string | null | undefined,
  paymentChannel: 'BANK' | 'MPESA' = 'BANK'
): string | null {
  if (paymentChannel === 'MPESA' || !bankCode) return null;
  return resolveBankBranchCodes(bankCode, bankBranchCode, 'BANK').bankBranchCode;
}

export function maskTail(value: string | null | undefined, visibleTail = 4): string | null {
  if (!value) return null;
  const clean = value.trim();
  if (!clean) return null;
  if (clean.length <= visibleTail) return '*'.repeat(clean.length);
  return `${'*'.repeat(Math.max(4, clean.length - visibleTail))}${clean.slice(-visibleTail)}`;
}

export function formatCentsDecimal(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function formatPeriodLabel(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function sanitizeCsvText(raw: string, maxLen = 120): string {
  let clean = raw.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (maxLen > 0) clean = clean.slice(0, maxLen);
  if (/^[=+\-@\t\r]/.test(clean)) {
    clean = `'${clean}`;
  }
  return clean;
}

export function sanitizeUpperAscii(raw: string, maxLen = 80): string {
  return sanitizeCsvText(raw.toUpperCase().replace(/[^A-Z0-9 .\-/]/g, ''), maxLen);
}

export function toCsvLine(cells: Array<string | number | null | undefined>): string {
  return cells
    .map((cell) => {
      if (cell === null || cell === undefined) return '';
      const raw = String(cell);
      const safe = /^[=+\-@\t\r]/.test(raw) && !/^-?\d+(?:\.\d+)?$/.test(raw) ? `'${raw}` : raw;
      if (/[",\r\n]/.test(safe)) {
        return `"${safe.replace(/"/g, '""')}"`;
      }
      return safe;
    })
    .join(',');
}

export interface EftExportRow {
  entry: PayrollEntryRecord;
  decryptedAccountOrPhone: string;
}

export interface EftExportResult {
  filename: string;
  mimeType: 'text/csv';
  content: string;
  recordCount: number;
  rtgsCount: number;
  totalNetCents: number;
}

/**
 * Generates CRLF-terminated, formula-injection-neutralized Kenyan bank EFT/RTGS CSVs.
 */
export function generateBankEftCsv(input: {
  template: BankEftTemplate;
  sourceBankCode: string;
  periodYear: number;
  periodMonth: number;
  runNumber: string;
  rtgsThresholdCents: number;
  rows: readonly EftExportRow[];
}): EftExportResult {
  const period = formatPeriodLabel(input.periodYear, input.periodMonth);
  const srcBank = input.sourceBankCode.trim().padStart(2, '0');
  const lines: string[] = [];
  let rtgsCount = 0;
  let totalNetCents = 0;

  if (input.template === 'KCB_IBANK') {
    lines.push(toCsvLine(['BENEFICIARY_NAME', 'BANK_CODE', 'BRANCH_CODE', 'BANK_BRANCH_CODE', 'ACCOUNT_NUMBER', 'AMOUNT_KES', 'PAYMENT_TYPE', 'REFERENCE', 'NARRATION']));
  } else if (input.template === 'EQUITY_EAZZYBIZ') {
    lines.push(toCsvLine(['Beneficiary Name', 'Account / Mobile', 'Bank Code', 'Branch Code', 'Bank + Branch Code', 'Amount', 'Transfer Channel', 'Narrative', 'Staff No']));
  } else if (input.template === 'COOP_NET') {
    lines.push(toCsvLine(['STAFF_NO', 'PAYEE_NAME', 'EFT_BANK_CODE', 'BRANCH', 'BANK_BRANCH_CODE', 'ACCOUNT_NO', 'AMOUNT', 'RAIL', 'REMARKS']));
  } else {
    lines.push(toCsvLine(['STAFF_NUMBER', 'FULL_NAME', 'BANK_NAME', 'BANK_CODE', 'BRANCH_CODE', 'BANK_BRANCH_CODE', 'ACCOUNT_OR_PHONE', 'AMOUNT_KES', 'CHANNEL', 'REFERENCE']));
  }

  for (const { entry, decryptedAccountOrPhone } of input.rows) {
    if (entry.netPayCents <= 0) continue;
    totalNetCents += entry.netPayCents;
    const isRtgs = entry.netPayCents >= input.rtgsThresholdCents;
    if (isRtgs) rtgsCount += 1;

    const bank = findKenyaBank(entry.bankCode);
    const codes = resolveBankBranchCodes(entry.bankCode, entry.bankBranchCode, entry.paymentChannel);
    const destCode = codes.bankCode;
    const isIntraBank =
      entry.paymentChannel === 'BANK' &&
      (destCode === srcBank || (entry.bankCode ?? '').padStart(2, '0') === srcBank);
    const rail =
      entry.paymentChannel === 'MPESA'
        ? 'MPESA'
        : isRtgs
          ? 'RTGS'
          : isIntraBank
            ? 'IFT'
            : 'EFT';

    const cleanName = sanitizeUpperAscii(entry.fullName, 70);
    const amount = formatCentsDecimal(entry.netPayCents);
    const ref = sanitizeUpperAscii(`${input.runNumber}-${entry.staffNumber}`, 32);
    const narration = sanitizeUpperAscii(`SALARY ${period} ${entry.staffNumber}`, 50);

    if (input.template === 'KCB_IBANK') {
      lines.push(toCsvLine([cleanName, destCode, codes.branchCode, codes.bankBranchCode, decryptedAccountOrPhone, amount, rail === 'IFT' ? 'OWN' : rail, ref, narration]));
    } else if (input.template === 'EQUITY_EAZZYBIZ') {
      lines.push(toCsvLine([cleanName, decryptedAccountOrPhone, destCode, codes.branchCode, codes.bankBranchCode, amount, rail, narration, entry.staffNumber]));
    } else if (input.template === 'COOP_NET') {
      lines.push(toCsvLine([entry.staffNumber, cleanName, destCode, codes.branchCode, codes.bankBranchCode, decryptedAccountOrPhone, amount, rail, narration]));
    } else {
      lines.push(toCsvLine([entry.staffNumber, cleanName, bank?.name ?? (entry.paymentChannel === 'MPESA' ? 'M-PESA' : 'OTHER'), destCode, codes.branchCode, codes.bankBranchCode, decryptedAccountOrPhone, amount, rail, ref]));
    }
  }

  return {
    filename: `PAYROLL_${input.template}_${period}_${sanitizeUpperAscii(input.runNumber, 24)}.csv`,
    mimeType: 'text/csv',
    content: lines.join('\r\n') + '\r\n',
    recordCount: input.rows.filter((r) => r.entry.netPayCents > 0).length,
    rtgsCount,
    totalNetCents,
  };
}

export interface ItaxP10Bundle {
  sheetBFilename: string;
  sheetBCsvContent: string;
  sheetMFilename: string;
  sheetMCsvContent: string;
  recordCount: number;
  controlTotals: {
    totalGrossCashPayCents: number;
    totalPayeDeductedCents: number;
    totalAhlEmployeeCents: number;
    totalAhlEmployerCents: number;
    totalAhlCombinedCents: number;
  };
}

/**
 * Generates headerless CSVs matching KRA's iTax P10_Return.xlsm macro import:
 * - Sheet B: 19 positional columns (no header)
 * - Sheet M (AHL): 6 positional columns (no header)
 */
export function generateItaxP10MacroCsvs(
  employerKraPin: string,
  periodYear: number,
  periodMonth: number,
  entries: readonly PayrollEntryRecord[]
): ItaxP10Bundle {
  const period = formatPeriodLabel(periodYear, periodMonth);
  const cleanEmployerPin = (employerKraPin || 'P000000000Z').trim().toUpperCase();
  const sheetBLines: string[] = [];
  const sheetMLines: string[] = [];

  let totalGrossCashPayCents = 0;
  let totalPayeDeductedCents = 0;
  let totalAhlEmployeeCents = 0;
  let totalAhlEmployerCents = 0;

  for (const e of entries) {
    const customAllowances = e.lineItems
      .filter((i) => i.type === 'ALLOWANCE' && i.isTaxable)
      .reduce(
        (acc, i) =>
          acc +
          (i.isProratable && e.totalPeriodDays > 0
            ? prorateAmountCents(i.amountCents, {
                totalPeriodDays: e.totalPeriodDays,
                employedDays: e.employedDays,
                unpaidLeaveDays: e.unpaidLeaveDays,
                payableDays: e.payableDays,
                isProrated: e.isProrated,
              })
            : i.amountCents),
        0
      );
    const otherAllowances = e.proratedOtherAllowancesCents + e.bonusCents + customAllowances;
    const totalCashPay =
      e.proratedBasicSalaryCents +
      e.proratedHousingAllowanceCents +
      e.proratedTransportAllowanceCents +
      e.leavePayCents +
      e.overtimeCents +
      otherAllowances;
    const cleanPin = (e.kraPin || '').trim().toUpperCase();
    const cleanName = sanitizeUpperAscii(e.fullName, 80);

    totalGrossCashPayCents += totalCashPay;
    totalPayeDeductedCents += e.netPayeCents;
    totalAhlEmployeeCents += e.housingLevyEmployeeCents;
    totalAhlEmployerCents += e.housingLevyEmployerCents;

    sheetBLines.push(
      toCsvLine([
        cleanPin,
        cleanName,
        e.isResident ? 'Resident' : 'Non-Resident',
        e.isPrimaryEmployee ? 'Primary Employee' : 'Secondary Employee',
        formatCentsDecimal(e.proratedBasicSalaryCents),
        formatCentsDecimal(e.proratedHousingAllowanceCents),
        formatCentsDecimal(e.proratedTransportAllowanceCents),
        formatCentsDecimal(e.leavePayCents),
        formatCentsDecimal(e.overtimeCents),
        '0.00',
        '0.00',
        formatCentsDecimal(otherAllowances),
        formatCentsDecimal(totalCashPay),
        '0.00',
        formatCentsDecimal(e.nonCashBenefitsCents),
        formatCentsDecimal(e.nonCashBenefitsCents),
        '0.00',
        'Benefit not given',
        '0.00',
      ])
    );

    sheetMLines.push(
      toCsvLine([
        cleanPin,
        cleanName,
        (e.nationalIdNumber || '').trim(),
        formatCentsDecimal(totalCashPay),
        formatCentsDecimal(e.housingLevyEmployeeCents),
        formatCentsDecimal(e.housingLevyEmployerCents),
      ])
    );
  }

  return {
    sheetBFilename: `P10_SheetB_PAYE_${cleanEmployerPin}_${period}.csv`,
    sheetBCsvContent: sheetBLines.join('\r\n') + '\r\n',
    sheetMFilename: `AHL_ITAX_SHEET_M_${cleanEmployerPin}_${period}.csv`,
    sheetMCsvContent: sheetMLines.join('\r\n') + '\r\n',
    recordCount: entries.length,
    controlTotals: {
      totalGrossCashPayCents,
      totalPayeDeductedCents,
      totalAhlEmployeeCents,
      totalAhlEmployerCents,
      totalAhlCombinedCents: totalAhlEmployeeCents + totalAhlEmployerCents,
    },
  };
}

/**
 * Generates NSSF e-Portal SF24 headerless 9-column by-product CSV.
 */
export function generateNssfSf24Csv(
  employerNssfCode: string,
  periodYear: number,
  periodMonth: number,
  entries: readonly PayrollEntryRecord[],
  contractedOut = false,
  tier1LimitCents = 900_000
): { filename: string; content: string; totalEmployeeCents: number; totalEmployerCents: number } {
  const period = formatPeriodLabel(periodYear, periodMonth);
  const code = (employerNssfCode || 'NSSF').trim();
  const lines: string[] = [];
  let totalEmployeeCents = 0;
  let totalEmployerCents = 0;

  for (const e of entries) {
    const entryContractedOut =
      e.nssfTier2Destination ? e.nssfTier2Destination === 'RBA_SCHEME' : contractedOut;
    const empTotal = entryContractedOut ? e.nssfTier1EmployeeCents : e.nssfTotalEmployeeCents;
    const emprTotal = entryContractedOut ? e.nssfTier1EmployerCents : e.nssfTotalEmployerCents;
    totalEmployeeCents += empTotal;
    totalEmployerCents += emprTotal;
    const reportable = entryContractedOut
      ? Math.min(e.pensionablePayCents, tier1LimitCents)
      : e.pensionablePayCents;
    lines.push(
      toCsvLine([
        e.staffNumber,
        sanitizeUpperAscii(e.lastName, 40),
        sanitizeUpperAscii(e.firstName, 60),
        e.nationalIdNumber,
        e.kraPin.toUpperCase(),
        e.nssfNumber,
        formatCentsDecimal(reportable),
        formatCentsDecimal(0),
        entryContractedOut ? 'TIER_1_ONLY' : '',
      ])
    );
  }

  return {
    filename: `NSSF_SF24_PORTAL_${sanitizeUpperAscii(code, 20)}_${period}.csv`,
    content: lines.join('\r\n') + '\r\n',
    totalEmployeeCents,
    totalEmployerCents,
  };
}

/**
 * Generates SHA / SHIF Employer Portal CSV (7 columns with exact required headers).
 */
export function generateShaShifCsv(
  employerShaCode: string,
  periodYear: number,
  periodMonth: number,
  entries: readonly PayrollEntryRecord[]
): { filename: string; content: string; totalCents: number } {
  const period = formatPeriodLabel(periodYear, periodMonth);
  const code = (employerShaCode || 'SHA').trim();
  const lines: string[] = [
    toCsvLine([
      'PAYROLL_NUMBER',
      'FIRST_NAME',
      'LAST_NAME',
      'ID_NUMBER',
      'KRA_PIN',
      'SHA_NUMBER',
      'CONTRIBUTION_AMOUNT',
    ]),
  ];
  let totalCents = 0;

  for (const e of entries) {
    totalCents += e.shifEmployeeCents;
    lines.push(
      toCsvLine([
        e.staffNumber,
        sanitizeUpperAscii(e.firstName, 50),
        sanitizeUpperAscii(e.lastName, 50),
        e.nationalIdNumber,
        e.kraPin.toUpperCase(),
        e.shaNumber,
        formatCentsDecimal(e.shifEmployeeCents),
      ])
    );
  }

  return {
    filename: `SHA_SHIF_PORTAL_${sanitizeUpperAscii(code, 20)}_${period}.csv`,
    content: lines.join('\r\n') + '\r\n',
    totalCents,
  };
}

export function generateRbaTier2Csv(
  rbaSchemeName: string,
  periodYear: number,
  periodMonth: number,
  entries: readonly PayrollEntryRecord[],
  defaultContractedOut = false,
  rbaSchemeRegNumber = ''
): { filename: string; content: string; totalCents: number } {
  const period = formatPeriodLabel(periodYear, periodMonth);
  const lines: string[] = [
    toCsvLine([
      'STAFF_NO',
      'FULL_NAME',
      'ID_NUMBER',
      'KRA_PIN',
      'RBA_SCHEME_REG',
      'NSSF_TIER2_EMP',
      'NSSF_TIER2_EMPR',
      'VOLUNTARY_EMP',
      'EMPLOYER_MATCH',
      'TOTAL_RBA',
    ]),
  ];
  let totalCents = 0;
  for (const e of entries) {
    const isRbaTier2 = e.nssfTier2Destination
      ? e.nssfTier2Destination === 'RBA_SCHEME'
      : defaultContractedOut;
    const t2Emp = isRbaTier2 ? e.nssfTier2EmployeeCents : 0;
    const t2Empr = isRbaTier2 ? e.nssfTier2EmployerCents : 0;
    const rowTotal = t2Emp + t2Empr + e.voluntaryPensionCents + e.employerRbaMatchCents;
    if (rowTotal <= 0) continue;
    totalCents += rowTotal;
    lines.push(
      toCsvLine([
        e.staffNumber,
        sanitizeUpperAscii(e.fullName, 70),
        e.nationalIdNumber,
        e.kraPin.toUpperCase(),
        sanitizeUpperAscii(rbaSchemeRegNumber || '', 40),
        formatCentsDecimal(t2Emp),
        formatCentsDecimal(t2Empr),
        formatCentsDecimal(e.voluntaryPensionCents),
        formatCentsDecimal(e.employerRbaMatchCents),
        formatCentsDecimal(rowTotal),
      ])
    );
  }
  return {
    filename: `RBA_PENSION_TIER2_${sanitizeUpperAscii(rbaSchemeName || 'SCHEME', 24).replace(/\s+/g, '_')}_${period}.csv`,
    content: lines.join('\r\n') + '\r\n',
    totalCents,
  };
}

/**
 * Standards-compliant STORE-mode ZIP archive using Node 22 built-in zlib.crc32.
 * Preserves original file extension (.csv, .txt, .pdf) and prevents zip-slip.
 */
export function buildSafeZipBuffer(entries: Array<{ filename: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    (Math.floor(now.getSeconds() / 2) & 0x1f);
  const dosDate =
    (((now.getFullYear() - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  const usedNames = new Set<string>();

  for (const entry of entries) {
    let safeName = entry.filename
      .replace(/[\\/]+/g, '_')
      .replace(/\.\.+/g, '.')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 120);
    if (!safeName) safeName = 'file.bin';
    if (usedNames.has(safeName)) {
      const dot = safeName.lastIndexOf('.');
      const base = dot > 0 ? safeName.slice(0, dot) : safeName;
      const ext = dot > 0 ? safeName.slice(dot) : '';
      let n = 2;
      while (usedNames.has(`${base}_${n}${ext}`)) n += 1;
      safeName = `${base}_${n}${ext}`;
    }
    usedNames.add(safeName);

    const nameBuf = Buffer.from(safeName, 'utf8');
    const data = entry.data;
    const crc = zlib.crc32(data) >>> 0;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(data.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    localParts.push(localHeader, nameBuf, data);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(data.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + data.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

export interface MonthlyP9VsP10Comparison {
  month: number;
  itaxAckNumber: string | null;
  p9aGrossPayCents: number;
  filedGrossPayCents: number;
  grossVarianceCents: number;
  p9aChargeablePayCents: number;
  filedChargeablePayCents: number;
  chargeableVarianceCents: number;
  p9aPayeDeductedCents: number;
  filedPayePaidCents: number;
  payeVarianceCents: number;
  status: 'MATCHED' | 'VARIANCE_DETECTED' | 'MISSING_P10_FILING';
}

export interface AnnualP9VsP10AuditReport {
  taxYear: number;
  isFullyReconciled: boolean;
  totalP9aPayeCents: number;
  totalFiledP10PayeCents: number;
  annualPayeVarianceCents: number;
  months: MonthlyP9VsP10Comparison[];
}

export function buildAnnualP9VsP10AuditReport(
  taxYear: number,
  p9aMonthlyTotals: ReadonlyArray<{
    month: number;
    grossPayCents: number;
    chargeablePayCents: number;
    payeDeductedCents: number;
  }>,
  uploadedP10Rows: ReadonlyArray<{
    month: number;
    itaxAckNumber?: string | null;
    filedGrossPayCents: number;
    filedChargeablePayCents: number;
    filedPayePaidCents: number;
  }>
): AnnualP9VsP10AuditReport {
  const p9Map = new Map(p9aMonthlyTotals.map((m) => [m.month, m]));
  const p10Map = new Map(uploadedP10Rows.map((m) => [m.month, m]));

  let totalP9aPayeCents = 0;
  let totalFiledP10PayeCents = 0;
  let hasAnyVariance = false;
  const months: MonthlyP9VsP10Comparison[] = [];

  for (let month = 1; month <= 12; month += 1) {
    const p9 = p9Map.get(month) ?? {
      month,
      grossPayCents: 0,
      chargeablePayCents: 0,
      payeDeductedCents: 0,
    };
    const p10 = p10Map.get(month);

    totalP9aPayeCents += p9.payeDeductedCents;
    totalFiledP10PayeCents += p10?.filedPayePaidCents ?? 0;

    if (!p10) {
      const status = p9.payeDeductedCents > 0 ? 'MISSING_P10_FILING' : 'MATCHED';
      if (status !== 'MATCHED') hasAnyVariance = true;
      months.push({
        month,
        itaxAckNumber: null,
        p9aGrossPayCents: p9.grossPayCents,
        filedGrossPayCents: 0,
        grossVarianceCents: p9.grossPayCents,
        p9aChargeablePayCents: p9.chargeablePayCents,
        filedChargeablePayCents: 0,
        chargeableVarianceCents: p9.chargeablePayCents,
        p9aPayeDeductedCents: p9.payeDeductedCents,
        filedPayePaidCents: 0,
        payeVarianceCents: p9.payeDeductedCents,
        status,
      });
      continue;
    }

    const grossVarianceCents = p9.grossPayCents - p10.filedGrossPayCents;
    const chargeableVarianceCents = p9.chargeablePayCents - p10.filedChargeablePayCents;
    const payeVarianceCents = p9.payeDeductedCents - p10.filedPayePaidCents;
    const matched = grossVarianceCents === 0 && chargeableVarianceCents === 0 && payeVarianceCents === 0;
    if (!matched) hasAnyVariance = true;

    months.push({
      month,
      itaxAckNumber: p10.itaxAckNumber ?? null,
      p9aGrossPayCents: p9.grossPayCents,
      filedGrossPayCents: p10.filedGrossPayCents,
      grossVarianceCents,
      p9aChargeablePayCents: p9.chargeablePayCents,
      filedChargeablePayCents: p10.filedChargeablePayCents,
      chargeableVarianceCents,
      p9aPayeDeductedCents: p9.payeDeductedCents,
      filedPayePaidCents: p10.filedPayePaidCents,
      payeVarianceCents,
      status: matched ? 'MATCHED' : 'VARIANCE_DETECTED',
    });
  }

  return {
    taxYear,
    isFullyReconciled: !hasAnyVariance,
    totalP9aPayeCents,
    totalFiledP10PayeCents,
    annualPayeVarianceCents: totalP9aPayeCents - totalFiledP10PayeCents,
    months,
  };
}
