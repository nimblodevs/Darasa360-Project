import fs from 'node:fs';
import path from 'node:path';
import type { ConfigService } from '../../config/config.service.ts';
import { ApiError } from '../../core/errors.ts';

const PRIVATE_KEY_PATTERN = /^schools\/[a-zA-Z0-9-]+\/signatures\/[a-zA-Z0-9-]+\.png$/;

function assertValidPrivateKey(rawKey: string): string {
  const cleaned = rawKey.trim().replace(/^\/+/, '');
  if (
    !cleaned ||
    cleaned.includes('..') ||
    cleaned.includes('\\') ||
    cleaned.includes('\0') ||
    !PRIVATE_KEY_PATTERN.test(cleaned)
  ) {
    throw new ApiError(400, 'INVALID_SIGNATURE_KEY', 'Invalid private signature storage key.');
  }
  return cleaned;
}

/**
 * Private object-storage adapter for staff signatures.
 * Strictly confined outside public static directories; never generates or stores public URLs.
 */
export class SignatureStorageService {
  private readonly baseDir: string;

  constructor(config: ConfigService, serverRoot: string) {
    const dataDir = config.get().dataDir || 'data';
    this.baseDir = path.resolve(serverRoot, dataDir, 'private-signatures');
    fs.mkdirSync(this.baseDir, { recursive: true });
  }

  public buildPrivateKey(schoolId: string, signatureId: string): string {
    return assertValidPrivateKey(`schools/${schoolId}/signatures/${signatureId}.png`);
  }

  private resolveSafePath(storageKey: string): string {
    const validKey = assertValidPrivateKey(storageKey);
    const resolved = path.resolve(this.baseDir, validKey);
    if (!resolved.startsWith(this.baseDir + path.sep)) {
      throw new ApiError(403, 'FORBIDDEN_STORAGE_PATH', 'Access outside private signature storage is denied.');
    }
    return resolved;
  }

  public writePng(storageKey: string, buffer: Buffer): void {
    const safePath = this.resolveSafePath(storageKey);
    fs.mkdirSync(path.dirname(safePath), { recursive: true });
    fs.writeFileSync(safePath, buffer);
  }

  public readPng(storageKey: string): Buffer | null {
    const safePath = this.resolveSafePath(storageKey);
    if (!fs.existsSync(safePath)) return null;
    return fs.readFileSync(safePath);
  }

  public exists(storageKey: string): boolean {
    try {
      const safePath = this.resolveSafePath(storageKey);
      return fs.existsSync(safePath);
    } catch {
      return false;
    }
  }
}
