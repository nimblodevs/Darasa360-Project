import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ConfigService } from '../../config/config.service.ts';
import { timingSafeHexEqual } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';

const PAYROLL_KEY_PATTERN =
  /^schools\/[a-zA-Z0-9-]+\/(payslips|tax-cards)\/[a-zA-Z0-9._/-]+\.pdf$/;

function assertValidPayrollKey(rawKey: string): string {
  const cleaned = rawKey.trim().replace(/^\/+/, '');
  if (
    !cleaned ||
    cleaned.includes('..') ||
    cleaned.includes('\\') ||
    cleaned.includes('\0') ||
    !PAYROLL_KEY_PATTERN.test(cleaned)
  ) {
    throw new ApiError(400, 'INVALID_PAYROLL_FILE_KEY', 'Invalid payroll document storage key.');
  }
  return cleaned;
}

/**
 * Dedicated confined storage service for payslip PDFs and KRA Form P9A tax cards.
 * Atomic temp-rename writes, strict path confinement, and HMAC-signed download URLs.
 */
export class PayrollStorageService {
  private readonly baseDir: string;
  private readonly signingSecret: string;

  constructor(config: ConfigService, serverRoot: string) {
    const cfg = config.get();
    this.baseDir = path.resolve(serverRoot, cfg.dataDir || 'data', 'private-payroll');
    this.signingSecret = cfg.jwtAccessSecret;
    fs.mkdirSync(this.baseDir, { recursive: true });
  }

  public buildPayslipKey(schoolId: string, year: number, month: number, staffId: string): string {
    const period = `${year}-${String(month).padStart(2, '0')}`;
    return assertValidPayrollKey(`schools/${schoolId}/payslips/${period}/${staffId}.pdf`);
  }

  public buildTaxCardKey(schoolId: string, taxYear: number, staffId: string): string {
    return assertValidPayrollKey(`schools/${schoolId}/tax-cards/${taxYear}/${staffId}.pdf`);
  }

  private resolveSafePath(storageKey: string): string {
    const valid = assertValidPayrollKey(storageKey);
    const resolved = path.resolve(this.baseDir, valid);
    if (!resolved.startsWith(this.baseDir + path.sep)) {
      throw new ApiError(403, 'FORBIDDEN_STORAGE_PATH', 'Access outside private payroll storage is denied.');
    }
    return resolved;
  }

  public writePdfAtomic(storageKey: string, buffer: Buffer): void {
    const safePath = this.resolveSafePath(storageKey);
    const dir = path.dirname(safePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${safePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, buffer, { mode: 0o600 });
    fs.renameSync(tmpPath, safePath);
  }

  public readPdf(storageKey: string): Buffer | null {
    const safePath = this.resolveSafePath(storageKey);
    if (!fs.existsSync(safePath)) return null;
    return fs.readFileSync(safePath);
  }

  public deletePdf(storageKey: string): void {
    try {
      const safePath = this.resolveSafePath(storageKey);
      if (fs.existsSync(safePath)) {
        fs.unlinkSync(safePath);
      }
    } catch {
      // Ignore missing or already deleted artifacts during revocation cleanup
    }
  }

  public signVerificationHash(runId: string, entryId: string, netPayCents: number, nonce: string): string {
    return crypto
      .createHmac('sha256', this.signingSecret)
      .update(`payslip:${runId}:${entryId}:${netPayCents}:${nonce}`)
      .digest('hex')
      .slice(0, 32);
  }

  public verifySignatureHex(expected: string, provided: string): boolean {
    return timingSafeHexEqual(expected, provided);
  }
}
