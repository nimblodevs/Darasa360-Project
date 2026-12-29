import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Loader2,
  MailCheck,
} from 'lucide-react';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import { PublicHeader } from '../components/PublicHeader.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { FieldError } from '../components/FieldError.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import {
  clearFieldError,
  fieldClass,
  inferFieldError,
  type FieldErrors,
} from '../lib/formErrors.ts';

const HERO_IMAGE_PATH = '/src/assets/images/darasa_campus_hero_1798277403482.jpg';

const INPUT_CLASS =
  'w-full h-11 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-[border-color,box-shadow] duration-150 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22]';

const DIGIT_CLASS =
  'w-full h-12 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-center font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100 transition-[border-color,box-shadow] duration-150 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]';

export function ConfirmEmailPage() {
  const {
    pendingVerification,
    clearPendingVerification,
    verifyEmail,
    resendVerification,
    loading,
  } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [email, setEmail] = useState(() => pendingVerification?.email ?? '');
  const [status, setStatus] = useState<'pending' | 'verifying' | 'verified' | 'error'>('pending');
  const [confirmedEmail, setConfirmedEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [redirectSeconds, setRedirectSeconds] = useState<number | null>(null);
  const [heroFailed, setHeroFailed] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(() =>
    pendingVerification?.expiresAt
      ? Math.max(0, Math.ceil((pendingVerification.expiresAt - Date.now()) / 1000))
      : null
  );

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const lastAutoSubmittedRef = useRef<string>('');

  useEffect(() => {
    if (pendingVerification?.email) {
      setEmail(pendingVerification.email);
    }
  }, [pendingVerification?.email]);

  useEffect(() => {
    if (!pendingVerification?.expiresAt) {
      setSecondsLeft(null);
      return;
    }
    const tick = () => {
      setSecondsLeft(Math.max(0, Math.ceil((pendingVerification.expiresAt! - Date.now()) / 1000)));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [pendingVerification?.expiresAt]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  useEffect(() => {
    if (status !== 'verified' || redirectSeconds === null) return;
    if (redirectSeconds <= 0) {
      clearPendingVerification();
      navigate('/login', true);
      return;
    }
    const timer = window.setTimeout(
      () => setRedirectSeconds((s) => (s === null ? null : Math.max(0, s - 1))),
      1000
    );
    return () => window.clearTimeout(timer);
  }, [status, redirectSeconds, clearPendingVerification, navigate]);

  const formattedCountdown = useMemo(() => {
    if (secondsLeft === null) return null;
    const mins = Math.floor(secondsLeft / 60);
    const secs = secondsLeft % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
  }, [secondsLeft]);

  const isExpired = secondsLeft !== null && secondsLeft <= 0;
  const combinedCode = digits.join('');

  const performVerification = useCallback(
    async (targetEmail: string, rawOtp: string) => {
      const cleanedEmail = targetEmail.trim().toLowerCase();
      const cleanedOtp = rawOtp.replace(/\D/g, '');
      const nextErrors: FieldErrors = {};
      if (!cleanedEmail) {
        nextErrors.email = 'Enter your email address to verify your code.';
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanedEmail)) {
        nextErrors.email = 'Enter a valid email address.';
      }
      if (cleanedOtp.length !== 6) {
        nextErrors.code = 'Enter all 6 digits of your verification code.';
      }
      if (Object.keys(nextErrors).length > 0) {
        setFieldErrors(nextErrors);
        setError(null);
        return;
      }
      setError(null);
      setFieldErrors({});
      setStatus('verifying');
      try {
        const res = await verifyEmail(cleanedEmail, cleanedOtp);
        setConfirmedEmail(res.email);
        setStatus('verified');
        setRedirectSeconds(3);
        notify('success', 'Email verified. Redirecting to sign in…');
      } catch (err) {
        setStatus('error');
        const msg =
          err instanceof Error
            ? err.message
            : 'This verification code is invalid or has expired.';
        const inferred = inferFieldError(
          msg,
          [
            { test: /email/i, field: 'email' },
            { test: /code|otp|token|expired|invalid/i, field: 'code' },
          ],
          'code'
        );
        setFieldErrors(inferred);
        setError(null);
        setDigits(['', '', '', '', '', '']);
        lastAutoSubmittedRef.current = '';
        inputRefs.current[0]?.focus();
      }
    },
    [notify, verifyEmail]
  );

  // Auto-submit once all 6 digits are filled and an email is present
  useEffect(() => {
    if (
      combinedCode.length === 6 &&
      email.trim().length > 0 &&
      status !== 'verifying' &&
      status !== 'verified' &&
      !isExpired &&
      lastAutoSubmittedRef.current !== combinedCode
    ) {
      lastAutoSubmittedRef.current = combinedCode;
      void performVerification(email, combinedCode);
    }
  }, [combinedCode, email, status, isExpired, performVerification]);

  const handleDigitChange = (index: number, raw: string) => {
    setFieldErrors((prev) => clearFieldError(prev, 'code'));
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) {
      setDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }

    if (cleaned.length > 1) {
      const chars = cleaned.slice(0, 6).split('');
      setDigits(() => {
        const next = ['', '', '', '', '', ''];
        for (let i = 0; i < chars.length; i++) {
          next[i] = chars[i];
        }
        return next;
      });
      const focusIdx = Math.min(5, chars.length);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    setDigits((prev) => {
      const next = [...prev];
      next[index] = cleaned;
      return next;
    });
    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i++) {
      next[i] = pasted[i];
    }
    setDigits(next);
    const focusIdx = Math.min(5, pasted.length);
    inputRefs.current[focusIdx]?.focus();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await performVerification(email, combinedCode);
  };

  const handleResend = async () => {
    const targetEmail = email.trim();
    if (!targetEmail) {
      setFieldErrors((prev) => ({
        ...prev,
        email: 'Enter your email address to request a new verification code.',
      }));
      setError(null);
      return;
    }
    setError(null);
    setFieldErrors({});
    setResending(true);
    try {
      const res = await resendVerification(targetEmail);
      setDigits(['', '', '', '', '', '']);
      lastAutoSubmittedRef.current = '';
      setStatus('pending');
      setCooldown(30);
      inputRefs.current[0]?.focus();
      notify(
        'success',
        res.emailDeliveryConfigured
          ? 'If that account needs verification, a new 6-digit code has been sent.'
          : 'If that account needs verification, a new 6-digit code has been generated.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to resend verification code.';
      setFieldErrors({ email: msg });
      setError(null);
    } finally {
      setResending(false);
    }
  };

  const handleFillPreviewOtp = () => {
    const preview = pendingVerification?.previewToken?.replace(/\D/g, '').slice(0, 6);
    if (!preview || preview.length !== 6) return;
    setDigits(preview.split(''));
    lastAutoSubmittedRef.current = preview;
    void performVerification(email, preview);
  };

  const handleBackToLogin = () => {
    clearPendingVerification();
    navigate('/login', true);
  };

  const displayEmail = email.trim();
  const hasPreviewOtp = Boolean(
    pendingVerification?.previewToken && /^\d{6}$/.test(pendingVerification.previewToken)
  );
  const emailSentViaSmtp = Boolean(pendingVerification?.emailDeliveryConfigured);
  const canSubmit =
    !loading &&
    status !== 'verifying' &&
    !isExpired &&
    displayEmail.length > 0 &&
    combinedCode.length === 6;

  return (
    <div className="relative min-h-screen flex flex-col overflow-hidden bg-gradient-to-br from-[#0f2918] via-[#0d2015] to-[#0a191a] text-slate-900 dark:text-slate-100">
      {!heroFailed ? (
        <img
          src={HERO_IMAGE_PATH}
          alt="Modern brick-and-glass secondary school library courtyard surrounded by greenery at golden hour"
          referrerPolicy="no-referrer"
          onError={() => setHeroFailed(true)}
          className="fixed inset-0 w-full h-full object-cover object-center pointer-events-none"
        />
      ) : (
        <svg
          aria-hidden="true"
          viewBox="0 0 1200 800"
          className="fixed inset-0 w-full h-full opacity-20 pointer-events-none"
          preserveAspectRatio="xMidYMid slice"
        >
          <path d="M120 80h220a100 100 0 0 1 100 100v220H220A100 100 0 0 1 120 300V80Z" fill="#FF6347" />
          <path d="M760 80h240v220a100 100 0 0 1-100 100H660V180a100 100 0 0 1 100-100Z" fill="#FF8C00" />
          <path d="M120 440h220a100 100 0 0 1 100 100v220H220A100 100 0 0 1 120 660V440Z" fill="#228B22" />
          <path d="M660 440h240a100 100 0 0 1 100 100v220H760a100 100 0 0 1-100-100V440Z" fill="#00A8A8" />
        </svg>
      )}

      <div
        aria-hidden="true"
        className="fixed inset-0 bg-gradient-to-br from-[#07120b]/82 via-[#09180f]/64 to-[#07120b]/84 pointer-events-none"
      />

      <PublicHeader />

      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 sm:px-6 py-8 sm:py-12">
        <div className="w-full max-w-[440px] rounded-2xl bg-white/95 dark:bg-slate-950/92 backdrop-blur-md shadow-2xl border border-white/30 dark:border-slate-800/90 p-6 sm:p-9">
          {status === 'verified' ? (
            <div className="text-center">
              <div className="mx-auto mb-5 h-12 w-12 rounded-xl bg-[#228B22]/12 dark:bg-[#228B22]/20 text-[#228B22] dark:text-[#4ade80] inline-flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 [text-wrap:balance]">
                Email verified
              </h1>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {confirmedEmail ? (
                  <>
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {confirmedEmail}
                    </span>{' '}
                    is now verified. Redirecting to sign in
                    {redirectSeconds !== null && redirectSeconds > 0
                      ? ` in ${redirectSeconds}s…`
                      : '…'}
                  </>
                ) : (
                  'Your email address is now verified. Sign in to access your Darasa360° workspace.'
                )}
              </p>
              <button
                type="button"
                onClick={handleBackToLogin}
                className="w-full h-11 px-4 mt-7 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] active:scale-[0.99] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-[background-color,transform] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22] whitespace-nowrap"
              >
                <span>Continue to sign in</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div>
              <div className="mb-5 h-12 w-12 rounded-xl bg-[#228B22]/12 dark:bg-[#228B22]/20 text-[#228B22] dark:text-[#4ade80] inline-flex items-center justify-center">
                {status === 'verifying' ? (
                  <Loader2 className="w-6 h-6 animate-spin" />
                ) : (
                  <MailCheck className="w-6 h-6" />
                )}
              </div>

              <h1 className="font-display text-2xl sm:text-[1.7rem] font-bold tracking-tight text-slate-900 dark:text-slate-100 [text-wrap:balance]">
                {status === 'verifying' ? 'Verifying code…' : 'Enter verification code'}
              </h1>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {displayEmail ? (
                  <>
                    {emailSentViaSmtp
                      ? 'We sent a 6-digit code to '
                      : 'Enter the 6-digit verification code for '}
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {displayEmail}
                    </span>
                    .
                  </>
                ) : (
                  'Enter your email address and the 6-digit verification code sent to your inbox.'
                )}
              </p>

              {formattedCountdown !== null && (
                <p className="mt-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {isExpired ? (
                    <span className="text-red-600 dark:text-red-400 font-medium">
                      This code has expired. Request a new code below.
                    </span>
                  ) : (
                    <>
                      Code expires in{' '}
                      <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                        {formattedCountdown}
                      </span>
                    </>
                  )}
                </p>
              )}

              {error && (
                <div
                  role="alert"
                  className="mt-5 px-3.5 py-3 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-sm text-red-800 dark:text-red-200 flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                  <span>{error}</span>
                </div>
              )}

              {hasPreviewOtp && !emailSentViaSmtp && (
                <div className="mt-5 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/90 dark:bg-amber-950/35 px-4 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                      Preview code (SMTP not configured)
                    </p>
                    <p className="mt-0.5 font-mono text-base font-bold tracking-[0.2em] tabular-nums text-amber-950 dark:text-amber-100">
                      {pendingVerification?.previewToken}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={loading || status === 'verifying' || isExpired}
                    onClick={handleFillPreviewOtp}
                    className="h-9 px-3.5 rounded-lg bg-amber-900 hover:bg-amber-800 dark:bg-amber-200 dark:hover:bg-amber-100 text-white dark:text-amber-950 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors disabled:opacity-60"
                  >
                    Fill &amp; verify
                  </button>
                </div>
              )}

              <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
                {!pendingVerification?.email && (
                  <div>
                    <FormFieldLabel
                      htmlFor="confirm-email-address"
                      label="Email address"
                      size="md"
                      required
                    />
                    <input
                      id="confirm-email-address"
                      type="email"
                      required
                      aria-required="true"
                      aria-invalid={fieldErrors.email ? true : undefined}
                      autoComplete="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setFieldErrors((prev) => clearFieldError(prev, 'email'));
                      }}
                      placeholder="name@school.ac.ke"
                      className={fieldClass(INPUT_CLASS, fieldErrors.email)}
                    />
                    <FieldError message={fieldErrors.email} />
                  </div>
                )}

                <div>
                  <FormFieldLabel
                    htmlFor="email-otp-digit-0"
                    label="6-digit code"
                    size="md"
                    required
                    className="mb-2"
                  />
                  <div className="grid grid-cols-6 gap-2 sm:gap-2.5">
                    {digits.map((digit, index) => (
                      <input
                        key={index}
                        id={`email-otp-digit-${index}`}
                        ref={(el) => {
                          inputRefs.current[index] = el;
                        }}
                        type="text"
                        inputMode="numeric"
                        required
                        aria-required="true"
                        aria-invalid={fieldErrors.code ? true : undefined}
                        autoComplete={index === 0 ? 'one-time-code' : 'off'}
                        autoFocus={index === 0 && Boolean(pendingVerification?.email)}
                        maxLength={6}
                        value={digit}
                        aria-label={`Digit ${index + 1}`}
                        onChange={(e) => handleDigitChange(index, e.target.value)}
                        onKeyDown={(e) => handleDigitKeyDown(index, e)}
                        onPaste={handleDigitPaste}
                        className={fieldClass(DIGIT_CLASS, fieldErrors.code)}
                      />
                    ))}
                  </div>
                  <FieldError message={fieldErrors.code} />
                </div>

                <button
                  type="submit"
                  disabled={!canSubmit}
                  className="w-full h-11 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] active:scale-[0.99] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-[background-color,transform] duration-150 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22] whitespace-nowrap"
                >
                  {loading || status === 'verifying' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Verifying…</span>
                    </>
                  ) : (
                    <>
                      <span>Verify email</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>

              <div className="mt-5 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => void handleResend()}
                  disabled={resending || cooldown > 0}
                  className="w-full h-10 text-sm font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline disabled:opacity-60 disabled:no-underline disabled:cursor-not-allowed transition-opacity"
                >
                  {resending
                    ? 'Sending…'
                    : cooldown > 0
                    ? `Resend code in ${cooldown}s`
                    : 'Resend 6-digit code'}
                </button>
                <button
                  type="button"
                  onClick={handleBackToLogin}
                  className="w-full h-10 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 inline-flex items-center justify-center gap-1.5 transition-colors duration-150 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back to sign in</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </main>

      <footer className="relative z-10 px-6 sm:px-10 pb-6 pt-2 text-center text-xs text-white/70">
        <span>Darasa360°</span>
        <span aria-hidden="true" className="mx-2">·</span>
        <span>School Management Platform</span>
      </footer>
    </div>
  );
}
