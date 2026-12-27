export const VERIFIED_CONTACT_TTL_MS = 24 * 60 * 60 * 1000;

export function normalizeNameKey(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function normalizeCodeKey(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw.trim().toUpperCase();
}

export function normalizeSlugKey(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw.trim().toLowerCase();
}

export function normalizeEmailKey(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw.trim().toLowerCase();
}

export function normalizeRegCodeKey(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw.trim().replace(/\s+/g, ' ').toUpperCase();
}

/**
 * Produces a canonical phone key so equivalent representations match:
 * - "0712 345 678"   -> "+254712345678"
 * - "0110 123 456"   -> "+254110123456"
 * - "712345678"      -> "+254712345678"
 * - "254712345678"   -> "+254712345678"
 * - "+254712345678"  -> "+254712345678"
 * International numbers keep their digits with optional leading "+".
 */
export function normalizePhoneCanonical(raw: string | null | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7) return '';

  // Kenyan mobile/landline canonicalization
  if (digits.length === 10 && (digits.startsWith('07') || digits.startsWith('01'))) {
    return `+254${digits.slice(1)}`;
  }
  if (digits.length === 9 && (digits.startsWith('7') || digits.startsWith('1'))) {
    return `+254${digits}`;
  }
  if (digits.length === 12 && digits.startsWith('254')) {
    return `+${digits}`;
  }

  return hasPlus ? `+${digits}` : digits;
}

interface VerifiedEntry {
  verifiedAtMs: number;
  expiresAtMs: number;
}

/**
 * Per-user in-memory ledger of OTP-verified emails and phone numbers.
 * Strictly keyed by userId so one user's verification never unlocks another user's form.
 */
export class VerifiedContactLedger {
  private readonly verifiedEmails = new Map<string, VerifiedEntry>();
  private readonly verifiedPhones = new Map<string, VerifiedEntry>();
  private readonly ttlMs: number;

  constructor(ttlMs = VERIFIED_CONTACT_TTL_MS) {
    this.ttlMs = ttlMs;
  }

  private prune(map: Map<string, VerifiedEntry>, nowMs: number): void {
    if (map.size < 500) return;
    for (const [key, entry] of map.entries()) {
      if (entry.expiresAtMs <= nowMs) {
        map.delete(key);
      }
    }
  }

  public recordEmail(userId: string, email: string, nowMs = Date.now()): void {
    const key = normalizeEmailKey(email);
    if (!userId || !key) return;
    this.prune(this.verifiedEmails, nowMs);
    this.verifiedEmails.set(`${userId}:${key}`, {
      verifiedAtMs: nowMs,
      expiresAtMs: nowMs + this.ttlMs,
    });
  }

  public isEmailVerified(userId: string, email: string, nowMs = Date.now()): boolean {
    const key = normalizeEmailKey(email);
    if (!userId || !key) return false;
    const mapKey = `${userId}:${key}`;
    const entry = this.verifiedEmails.get(mapKey);
    if (!entry) return false;
    if (entry.expiresAtMs <= nowMs) {
      this.verifiedEmails.delete(mapKey);
      return false;
    }
    return true;
  }

  public recordPhone(userId: string, phoneNumber: string, nowMs = Date.now()): void {
    const key = normalizePhoneCanonical(phoneNumber);
    if (!userId || !key) return;
    this.prune(this.verifiedPhones, nowMs);
    this.verifiedPhones.set(`${userId}:${key}`, {
      verifiedAtMs: nowMs,
      expiresAtMs: nowMs + this.ttlMs,
    });
  }

  public isPhoneVerified(userId: string, phoneNumber: string, nowMs = Date.now()): boolean {
    const key = normalizePhoneCanonical(phoneNumber);
    if (!userId || !key) return false;
    const mapKey = `${userId}:${key}`;
    const entry = this.verifiedPhones.get(mapKey);
    if (!entry) return false;
    if (entry.expiresAtMs <= nowMs) {
      this.verifiedPhones.delete(mapKey);
      return false;
    }
    return true;
  }
}
