import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ConfigService } from '../../config/config.service.ts';
import { ApiError } from '../../core/errors.ts';

export const REPORT_DOWNLOAD_TTL_SECONDS = 900; // 15 minutes

function normalizeStorageKey(fileKey: string): string {
  const cleaned = fileKey.trim().replace(/^\/+/, '');
  if (
    !cleaned ||
    cleaned.includes('\0') ||
    cleaned.includes('\\') ||
    cleaned.split('/').some((seg) => !seg || seg === '.' || seg === '..')
  ) {
    throw new ApiError(400, 'INVALID_FILE_KEY', 'Invalid report storage key.');
  }
  if (!/^schools\/[a-zA-Z0-9-]+\/(report-cards|report-bundles)\/[a-zA-Z0-9._/-]+$/.test(cleaned)) {
    throw new ApiError(400, 'INVALID_FILE_KEY', 'Report storage key is outside the allowed prefix.');
  }
  return cleaned;
}

export class ReportCardStorageService {
  private readonly baseDir: string;
  private readonly signingSecret: string;

  constructor(config: ConfigService, serverRootDir: string) {
    this.baseDir = path.resolve(serverRootDir, config.get().dataDir, 'report-storage');
    this.signingSecret =
      process.env.ASSIGNMENTS_STORAGE_SIGNING_SECRET?.trim() ||
      process.env.PDF_SIGNING_SECRET?.trim() ||
      config.get().jwtAccessSecret ||
      crypto.randomBytes(32).toString('hex');
  }

  public buildIndividualPdfKey(schoolId: string, cycleId: string, studentId: string): string {
    return normalizeStorageKey(`schools/${schoolId}/report-cards/${cycleId}/${studentId}.pdf`);
  }

  public buildBundlePdfKey(schoolId: string, cycleId: string, classSectionId: string): string {
    return normalizeStorageKey(`schools/${schoolId}/report-bundles/${cycleId}-${classSectionId}.pdf`);
  }

  public buildBundleZipKey(schoolId: string, cycleId: string, classSectionId: string): string {
    return normalizeStorageKey(`schools/${schoolId}/report-bundles/${cycleId}-${classSectionId}.zip`);
  }

  private resolveSafePath(fileKey: string): string {
    const normalized = normalizeStorageKey(fileKey);
    const resolved = path.resolve(this.baseDir, normalized);
    const rootWithSep = this.baseDir.endsWith(path.sep) ? this.baseDir : `${this.baseDir}${path.sep}`;
    if (!resolved.startsWith(rootWithSep)) {
      throw new ApiError(403, 'FORBIDDEN_STORAGE_PATH', 'Resolved storage path is outside storage root.');
    }
    return resolved;
  }

  public exists(fileKey: string | null | undefined): boolean {
    if (!fileKey) return false;
    try {
      const fullPath = this.resolveSafePath(fileKey);
      return fs.existsSync(fullPath) && fs.statSync(fullPath).isFile();
    } catch {
      return false;
    }
  }

  public readBuffer(fileKey: string): Buffer | null {
    try {
      const fullPath = this.resolveSafePath(fileKey);
      if (!fs.existsSync(fullPath)) return null;
      return fs.readFileSync(fullPath);
    } catch {
      return null;
    }
  }

  public writeBuffer(fileKey: string, data: Buffer): number {
    const fullPath = this.resolveSafePath(fileKey);
    const dir = path.dirname(fullPath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${fullPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, data, { mode: 0o600 });
    fs.renameSync(tmp, fullPath);
    return data.byteLength;
  }

  public createSignedDownloadUrl(
    fileKey: string,
    ttlSeconds = REPORT_DOWNLOAD_TTL_SECONDS
  ): { downloadUrl: string; expiresAt: string; expiresIn: number } {
    const normalized = normalizeStorageKey(fileKey);
    const expiresAtUnix = Math.floor(Date.now() / 1000) + ttlSeconds;
    const payload = `GET\n${normalized}\n${expiresAtUnix}`;
    const signature = crypto
      .createHmac('sha256', this.signingSecret)
      .update(payload)
      .digest('hex');

    const params = new URLSearchParams({
      key: normalized,
      expires: String(expiresAtUnix),
      sig: signature,
    });
    return {
      downloadUrl: `/api/v1/exams/report-bundles/download?${params.toString()}`,
      expiresAt: new Date(expiresAtUnix * 1000).toISOString(),
      expiresIn: ttlSeconds,
    };
  }

  public verifySignedDownload(input: {
    fileKey: string;
    expires: string;
    signature: string;
  }): string {
    const normalized = normalizeStorageKey(input.fileKey);
    const expiresAtUnix = Number(input.expires);
    if (!Number.isInteger(expiresAtUnix) || expiresAtUnix < Math.floor(Date.now() / 1000)) {
      throw new ApiError(403, 'DOWNLOAD_LINK_EXPIRED', 'This signed download link has expired.');
    }
    const payload = `GET\n${normalized}\n${expiresAtUnix}`;
    const expected = crypto
      .createHmac('sha256', this.signingSecret)
      .update(payload)
      .digest('hex');
    const providedBuf = Buffer.from(input.signature.trim().toLowerCase(), 'utf8');
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
      throw new ApiError(403, 'INVALID_DOWNLOAD_SIGNATURE', 'Invalid download signature.');
    }
    return normalized;
  }
}
