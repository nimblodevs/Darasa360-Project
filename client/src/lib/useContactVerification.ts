import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from './api.ts';
import { EMAIL_REGEX, isValidPhoneNumber, normalizePhoneForComparison } from './schoolFormUtils.ts';

export type AvailabilityCheckField =
  | 'orgName'
  | 'orgCode'
  | 'orgSlug'
  | 'orgEmail'
  | 'orgPhone'
  | 'schoolName'
  | 'schoolCode'
  | 'schoolEmail'
  | 'schoolPhone'
  | 'registrationNumber'
  | 'nemisNumber'
  | 'knecCentreNumber'
  | 'email'
  | 'phone';

export interface AvailabilityCheckResponse {
  field: AvailabilityCheckField;
  available: boolean;
  code?: string;
  message?: string;
  verified?: boolean;
  verificationToken?: string;
}

export async function checkFieldAvailability(input: {
  field: AvailabilityCheckField;
  value: string;
  excludeOrganizationId?: string;
  excludeSchoolId?: string;
  parentOrganizationId?: string;
  checkUnique?: boolean;
}): Promise<AvailabilityCheckResponse> {
  return apiFetch<AvailabilityCheckResponse>('/availability/check', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export interface UseFieldAvailabilityOptions {
  field: AvailabilityCheckField;
  value: string;
  enabled?: boolean;
  minLength?: number;
  excludeOrganizationId?: string;
  excludeSchoolId?: string;
  parentOrganizationId?: string;
  checkUnique?: boolean;
  debounceMs?: number;
}

export interface FieldAvailabilityState {
  checking: boolean;
  available: boolean;
  message: string | null;
  verified: boolean;
  verificationToken: string | null;
  checkedValue: string | null;
}

export function useFieldAvailability({
  field,
  value,
  enabled = true,
  minLength = 2,
  excludeOrganizationId,
  excludeSchoolId,
  parentOrganizationId,
  checkUnique = true,
  debounceMs = 350,
}: UseFieldAvailabilityOptions): FieldAvailabilityState {
  const trimmed = value.trim();
  const [state, setState] = useState<FieldAvailabilityState>({
    checking: false,
    available: true,
    message: null,
    verified: false,
    verificationToken: null,
    checkedValue: null,
  });
  const seqRef = useRef(0);

  useEffect(() => {
    const seq = ++seqRef.current;
    if (!enabled || trimmed.length < minLength) {
      setState({
        checking: false,
        available: true,
        message: null,
        verified: false,
        verificationToken: null,
        checkedValue: null,
      });
      return;
    }

    setState((prev) => ({
      ...prev,
      checking: true,
      message: prev.checkedValue === trimmed ? prev.message : null,
    }));

    const timer = window.setTimeout(() => {
      checkFieldAvailability({
        field,
        value: trimmed,
        ...(excludeOrganizationId ? { excludeOrganizationId } : {}),
        ...(excludeSchoolId ? { excludeSchoolId } : {}),
        ...(parentOrganizationId ? { parentOrganizationId } : {}),
        checkUnique,
      })
        .then((res) => {
          if (seqRef.current !== seq) return;
          setState({
            checking: false,
            available: res.available,
            message: res.available ? null : (res.message ?? 'This value is already in use.'),
            verified: Boolean(res.verified),
            verificationToken: res.verificationToken ?? null,
            checkedValue: trimmed,
          });
        })
        .catch(() => {
          if (seqRef.current !== seq) return;
          setState((prev) => ({
            ...prev,
            checking: false,
            checkedValue: trimmed,
          }));
        });
    }, debounceMs);

    return () => window.clearTimeout(timer);
  }, [field, trimmed, enabled, minLength, excludeOrganizationId, excludeSchoolId, parentOrganizationId, checkUnique, debounceMs]);

  return state;
}

export interface ContactVerificationPolicy {
  requireEmail: boolean;
  requirePhone: boolean;
  loaded: boolean;
}

export function useContactVerificationPolicy(): ContactVerificationPolicy {
  const [policy, setPolicy] = useState<ContactVerificationPolicy>({
    requireEmail: true,
    requirePhone: true,
    loaded: false,
  });

  useEffect(() => {
    let cancelled = false;
    apiFetch<{
      requireSchoolEmailVerification?: boolean;
      requireSchoolPhoneVerification?: boolean;
    }>('/settings/effective')
      .then((res) => {
        if (cancelled) return;
        setPolicy({
          requireEmail:
            typeof res.requireSchoolEmailVerification === 'boolean'
              ? res.requireSchoolEmailVerification
              : true,
          requirePhone:
            typeof res.requireSchoolPhoneVerification === 'boolean'
              ? res.requireSchoolPhoneVerification
              : true,
          loaded: true,
        });
      })
      .catch(() => {
        if (cancelled) return;
        setPolicy((prev) => ({ ...prev, loaded: true }));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return policy;
}

interface UseContactOtpOptions {
  kind: 'email' | 'phone';
  value: string;
  contextLabel?: string;
  availabilityField?: AvailabilityCheckField;
  checkUnique?: boolean;
  excludeOrganizationId?: string;
  excludeSchoolId?: string;
  parentOrganizationId?: string;
  enabled?: boolean;
  onNotify?: (type: 'success' | 'error', message: string) => void;
}

export function useContactOtpVerification({
  kind,
  value,
  contextLabel,
  availabilityField,
  checkUnique = false,
  excludeOrganizationId,
  excludeSchoolId,
  parentOrganizationId,
  enabled = true,
  onNotify,
}: UseContactOtpOptions) {
  const [verified, setVerified] = useState(false);
  const [verifiedValue, setVerifiedValue] = useState<string | null>(null);
  const [verificationToken, setVerificationToken] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [available, setAvailable] = useState(true);
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const [checkedValue, setCheckedValue] = useState<string | null>(null);
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpPreview, setOtpPreview] = useState<string | null>(null);
  const [resendAt, setResendAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const checkSeqRef = useRef(0);

  const normalize = useCallback(
    (raw: string) =>
      kind === 'email' ? raw.trim().toLowerCase() : normalizePhoneForComparison(raw),
    [kind]
  );

  const canVerify =
    kind === 'email' ? EMAIL_REGEX.test(value.trim()) : isValidPhoneNumber(value);

  const resolvedField: AvailabilityCheckField =
    availabilityField ?? (kind === 'email' ? 'email' : 'phone');

  const isCurrentlyVerified =
    enabled &&
    verified &&
    Boolean(verificationToken) &&
    verifiedValue !== null &&
    verifiedValue === normalize(value);

  const resolvedToken = isCurrentlyVerified ? verificationToken : null;

  const cooldownRemaining = resendAt ? Math.max(0, Math.ceil((resendAt - now) / 1000)) : 0;

  useEffect(() => {
    if (!resendAt || resendAt <= now) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [resendAt, now]);

  const reset = useCallback(() => {
    checkSeqRef.current += 1;
    setVerified(false);
    setVerifiedValue(null);
    setVerificationToken(null);
    setChecking(false);
    setAvailable(true);
    setAvailabilityError(null);
    setCheckedValue(null);
    setOtpSent(false);
    setOtp('');
    setOtpError(null);
    setOtpPreview(null);
    setResendAt(null);
  }, []);

  const handleValueChange = useCallback(
    (nextVal: string) => {
      const nextNorm = normalize(nextVal);
      if (nextNorm !== normalize(value)) {
        reset();
      } else if (
        (verifiedValue !== null && nextNorm !== verifiedValue) ||
        (checkedValue !== null && nextNorm !== normalize(checkedValue))
      ) {
        reset();
      }
    },
    [checkedValue, normalize, reset, value, verifiedValue]
  );

  const sendOtp = useCallback(async () => {
    if (otpSending || checking) return;
    const trimmed = value.trim();
    if (!canVerify) {
      setOtpError(
        kind === 'email'
          ? 'Enter a valid email address first.'
          : 'Enter a valid phone number first.'
      );
      return;
    }

    // Run availability & prior-verification check on Verify click (skip if already checked for active resend)
    if (!otpSent || checkedValue !== trimmed) {
      const seq = ++checkSeqRef.current;
      setChecking(true);
      setOtpError(null);
      setAvailabilityError(null);
      try {
        const checkRes = await checkFieldAvailability({
          field: resolvedField,
          value: trimmed,
          ...(excludeOrganizationId ? { excludeOrganizationId } : {}),
          ...(excludeSchoolId ? { excludeSchoolId } : {}),
          ...(parentOrganizationId ? { parentOrganizationId } : {}),
          checkUnique,
        });
        if (checkSeqRef.current !== seq) return;
        setChecking(false);
        setCheckedValue(trimmed);
        if (!checkRes.available) {
          setAvailable(false);
          setAvailabilityError(checkRes.message ?? 'This contact is already registered.');
          return;
        }
        setAvailable(true);
        setAvailabilityError(null);
        if (checkRes.verified && checkRes.verificationToken) {
          setVerified(true);
          setVerifiedValue(normalize(trimmed));
          setVerificationToken(checkRes.verificationToken);
          setOtpSent(false);
          setOtp('');
          setResendAt(null);
          setOtpPreview(null);
          onNotify?.(
            'success',
            kind === 'email'
              ? 'This email address is already verified.'
              : 'This phone number is already verified.'
          );
          return;
        }
      } catch (err) {
        if (checkSeqRef.current !== seq) return;
        setChecking(false);
        setOtpError(
          err instanceof Error
            ? err.message
            : 'Unable to check availability. Please try again.'
        );
        return;
      }
    }

    setOtpSending(true);
    setOtpError(null);
    try {
      const label = contextLabel?.trim();
      if (kind === 'email') {
        const res = await apiFetch<{
          sent: boolean;
          email: string;
          resendCooldownSeconds: number;
          emailDeliveryConfigured: boolean;
          previewOtp?: string;
        }>('/schools/email-verification/send', {
          method: 'POST',
          body: JSON.stringify({
            email: trimmed.toLowerCase(),
            ...(label ? { schoolName: label } : {}),
          }),
        });
        setNow(Date.now());
        setOtpSent(true);
        setOtp('');
        setResendAt(Date.now() + (res.resendCooldownSeconds || 30) * 1000);
        setOtpPreview(res.previewOtp ?? null);
        onNotify?.(
          'success',
          res.emailDeliveryConfigured
            ? `Verification code sent to ${res.email}.`
            : 'Verification code generated. Enter it below to verify.'
        );
      } else {
        const res = await apiFetch<{
          sent: boolean;
          phoneNumber: string;
          resendCooldownSeconds: number;
          smsDeliveryConfigured: boolean;
          previewOtp?: string;
        }>('/schools/phone-verification/send', {
          method: 'POST',
          body: JSON.stringify({
            phoneNumber: trimmed,
            ...(label ? { schoolName: label } : {}),
          }),
        });
        setNow(Date.now());
        setOtpSent(true);
        setOtp('');
        setResendAt(Date.now() + (res.resendCooldownSeconds || 30) * 1000);
        setOtpPreview(res.previewOtp ?? null);
        onNotify?.(
          'success',
          res.smsDeliveryConfigured
            ? `Verification code sent to ${res.phoneNumber}.`
            : 'Verification code generated. Enter it below to verify.'
        );
      }
    } catch (err) {
      setOtpError(
        err instanceof Error ? err.message : 'Unable to send verification code.'
      );
    } finally {
      setOtpSending(false);
    }
  }, [
    canVerify,
    checkUnique,
    checkedValue,
    checking,
    contextLabel,
    excludeSchoolId,
    excludeOrganizationId,
    kind,
    normalize,
    onNotify,
    otpSent,
    otpSending,
    parentOrganizationId,
    resolvedField,
    value,
  ]);

  const confirmOtp = useCallback(async () => {
    if (otpVerifying) return;
    const digits = otp.replace(/\D/g, '').slice(0, 6);
    if (digits.length !== 6) {
      setOtpError('Enter the 6-digit verification code.');
      return;
    }
    setOtpVerifying(true);
    setOtpError(null);
    try {
      if (kind === 'email') {
        const res = await apiFetch<{
          verified: boolean;
          email: string;
          verificationToken: string;
        }>('/schools/email-verification/confirm', {
          method: 'POST',
          body: JSON.stringify({
            email: value.trim().toLowerCase(),
            otp: digits,
          }),
        });
        setVerified(true);
        setVerifiedValue(normalize(res.email));
        setVerificationToken(res.verificationToken);
        setOtpSent(false);
        setOtp('');
        setResendAt(null);
        setOtpPreview(null);
        onNotify?.('success', `Email "${res.email}" verified.`);
      } else {
        const res = await apiFetch<{
          verified: boolean;
          phoneNumber: string;
          verificationToken: string;
        }>('/schools/phone-verification/confirm', {
          method: 'POST',
          body: JSON.stringify({
            phoneNumber: value.trim(),
            otp: digits,
          }),
        });
        setVerified(true);
        setVerifiedValue(normalize(res.phoneNumber));
        setVerificationToken(res.verificationToken);
        setOtpSent(false);
        setOtp('');
        setResendAt(null);
        setOtpPreview(null);
        onNotify?.('success', `Phone number "${res.phoneNumber}" verified.`);
      }
    } catch (err) {
      setOtpError(
        err instanceof Error ? err.message : 'Unable to verify code. Please try again.'
      );
    } finally {
      setOtpVerifying(false);
    }
  }, [kind, normalize, onNotify, otp, otpVerifying, value]);

  return {
    canVerify,
    verified: isCurrentlyVerified,
    verificationToken: isCurrentlyVerified ? resolvedToken : null,
    checking,
    available,
    availabilityError: !available ? availabilityError : null,
    otpSent,
    otp,
    otpSending,
    otpVerifying,
    otpError,
    otpPreview,
    cooldownRemaining,
    setOtp: (next: string) => {
      setOtp(next);
      setOtpError(null);
    },
    handleValueChange,
    sendOtp,
    confirmOtp,
    reset,
  };
}
