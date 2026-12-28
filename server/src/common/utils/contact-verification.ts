import crypto from 'node:crypto';
import { DEFAULT_CONTACT_VERIFICATION_POLICY } from '../constants/contact-verification.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { normalizePhoneCanonical } from './uniqueness.ts';

export const CONTACT_OTP_TTL_MINUTES = 10;
export const CONTACT_OTP_TTL_MS = CONTACT_OTP_TTL_MINUTES * 60 * 1000;
export const CONTACT_OTP_MAX_ATTEMPTS = 5;
export const CONTACT_RESEND_COOLDOWN_MS = 30_000;
export const CONTACT_PROOF_TTL_SECONDS = 2 * 60 * 60;

export function normalizePhoneForOtp(raw: string): string {
  const canonical = normalizePhoneCanonical(raw);
  if (canonical) return canonical;
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  return hasPlus ? `+${digits}` : digits;
}

export function getContactVerificationPolicy(db: DarasaDatabase): {
  requireEmail: boolean;
  requirePhone: boolean;
} {
  const platform = db.getSettingsStore().platform;
  return {
    requireEmail:
      platform?.requireSchoolEmailVerification ??
      DEFAULT_CONTACT_VERIFICATION_POLICY.requireSchoolEmailVerification,
    requirePhone:
      platform?.requireSchoolPhoneVerification ??
      DEFAULT_CONTACT_VERIFICATION_POLICY.requireSchoolPhoneVerification,
  };
}

export function signEmailVerificationProof(
  userId: string,
  email: string,
  secret: string
): string {
  const payload = {
    sub: userId,
    email: email.trim().toLowerCase(),
    purpose: 'school_email_verified',
    exp: Math.floor(Date.now() / 1000) + CONTACT_PROOF_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`school-email-proof:${encoded}`)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyEmailVerificationProof(
  token: string | undefined,
  userId: string,
  email: string,
  secret: string
): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [encoded, sig] = parts;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`school-email-proof:${encoded}`)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      sub?: string;
      email?: string;
      purpose?: string;
      exp?: number;
    };
    const now = Math.floor(Date.now() / 1000);
    return (
      decoded.purpose === 'school_email_verified' &&
      decoded.sub === userId &&
      decoded.email === email.trim().toLowerCase() &&
      typeof decoded.exp === 'number' &&
      decoded.exp > now
    );
  } catch {
    return false;
  }
}

export function signPhoneVerificationProof(
  userId: string,
  phoneNumber: string,
  secret: string
): string {
  const payload = {
    sub: userId,
    phoneNumber: normalizePhoneForOtp(phoneNumber),
    purpose: 'school_phone_verified',
    exp: Math.floor(Date.now() / 1000) + CONTACT_PROOF_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`school-phone-proof:${encoded}`)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyPhoneVerificationProof(
  token: string | undefined,
  userId: string,
  phoneNumber: string,
  secret: string
): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [encoded, sig] = parts;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`school-phone-proof:${encoded}`)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      sub?: string;
      phoneNumber?: string;
      purpose?: string;
      exp?: number;
    };
    const now = Math.floor(Date.now() / 1000);
    return (
      decoded.purpose === 'school_phone_verified' &&
      decoded.sub === userId &&
      decoded.phoneNumber === normalizePhoneForOtp(phoneNumber) &&
      typeof decoded.exp === 'number' &&
      decoded.exp > now
    );
  } catch {
    return false;
  }
}
