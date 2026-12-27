import { ApiError } from '../../core/errors.ts';

/**
 * Valid Kenyan mobile numbers in M-Pesa (Safaricom Daraja API) MSISDN format:
 * - 12 digits total, no leading '+'
 * - Starts with country code 254
 * - Mobile prefixes: 7XX (all Kenyan mobile operators) or 10X/11X (Airtel/Safaricom 01XX series)
 *
 * Examples:
 * - 254712345678
 * - 254110123456
 */
export const MPESA_PHONE_REGEX = /^254(7\d{8}|1[01]\d{7})$/;

/**
 * Permits only digits, standard phone punctuation (spaces, hyphens, dots, parentheses),
 * and an optional single leading '+'. Rejects letters and unexpected symbols before stripping.
 */
const ALLOWED_PHONE_CHARS_REGEX = /^\+?[\d\s().-]+$/;

export const MPESA_PHONE_ERROR_MESSAGE =
  'Enter a valid Kenyan mobile phone number (e.g. 0712345678, 0110123456, or 254712345678).';

export type MpesaPhoneFormat = 'mpesa' | 'e164' | 'local' | 'display';

export interface ParsedMpesaPhone {
  /** M-Pesa Daraja MSISDN format (12 digits, no '+'): 254712345678 */
  mpesa: string;
  /** E.164 international format: +254712345678 */
  e164: string;
  /** Local Kenyan format: 0712345678 */
  local: string;
  /** Human-readable display format: +254 712 345 678 */
  display: string;
}

/**
 * Normalizes a Kenyan mobile phone number into M-Pesa MSISDN format (`2547XXXXXXXX` or `2541XXXXXXXX`).
 *
 * Accepted inputs (whitespace, hyphens, parentheses, and dots are ignored):
 * - `0712345678`      -> `254712345678`
 * - `0110123456`      -> `254110123456`
 * - `712345678`       -> `254712345678`
 * - `110123456`       -> `254110123456`
 * - `254712345678`    -> `254712345678`
 * - `+254712345678`   -> `254712345678`
 * - `00254712345678`  -> `254712345678`
 *
 * Returns `null` if the input is missing, contains invalid characters, or is not a valid Kenyan mobile number.
 */
export function toMpesaPhone(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || !ALLOWED_PHONE_CHARS_REGEX.test(trimmed)) return null;

  let digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;

  // Handle international exit prefix "00254..."
  if (digits.startsWith('00254')) {
    digits = digits.slice(2);
  }

  let candidate: string;
  if (digits.length === 10 && digits.startsWith('0')) {
    // 07XXXXXXXX or 01XXXXXXXX -> 2547XXXXXXXX / 2541XXXXXXXX
    candidate = `254${digits.slice(1)}`;
  } else if (digits.length === 9 && (digits.startsWith('7') || digits.startsWith('1'))) {
    // 7XXXXXXXX or 1XXXXXXXX -> 2547XXXXXXXX / 2541XXXXXXXX
    candidate = `254${digits}`;
  } else if (digits.length === 12 && digits.startsWith('254')) {
    // 2547XXXXXXXX or 2541XXXXXXXX
    candidate = digits;
  } else {
    return null;
  }

  return MPESA_PHONE_REGEX.test(candidate) ? candidate : null;
}

/**
 * Parses a Kenyan mobile phone number using M-Pesa MSISDN rules and returns all standard formats.
 */
export function parseMpesaPhone(raw: string | null | undefined): ParsedMpesaPhone | null {
  const mpesa = toMpesaPhone(raw);
  if (!mpesa) return null;

  const national = mpesa.slice(3); // 9 digits: 7XXXXXXXX or 1XXXXXXXX
  return {
    mpesa,
    e164: `+${mpesa}`,
    local: `0${national}`,
    display: `+254 ${national.slice(0, 3)} ${national.slice(3, 6)} ${national.slice(6)}`,
  };
}

/**
 * Returns `true` if the value is a valid Kenyan mobile phone number in any M-Pesa-compatible format.
 */
export function isValidMpesaPhone(raw: string | null | undefined): boolean {
  return toMpesaPhone(raw) !== null;
}

/**
 * Formats a valid Kenyan mobile phone number into the requested format (`mpesa` by default).
 */
export function formatMpesaPhone(
  raw: string | null | undefined,
  format: MpesaPhoneFormat = 'mpesa'
): string | null {
  const parsed = parseMpesaPhone(raw);
  return parsed ? parsed[format] : null;
}

/**
 * Validates that a phone number conforms to Kenyan M-Pesa MSISDN format.
 * Throws `ApiError(400, 'INVALID_PHONE_NUMBER', ...)` when invalid.
 */
export function assertValidMpesaPhone(
  raw: string | null | undefined,
  fieldLabel = 'Phone number'
): ParsedMpesaPhone {
  const parsed = parseMpesaPhone(raw);
  if (!parsed) {
    throw new ApiError(
      400,
      'INVALID_PHONE_NUMBER',
      `${fieldLabel} is invalid. ${MPESA_PHONE_ERROR_MESSAGE}`
    );
  }
  return parsed;
}
