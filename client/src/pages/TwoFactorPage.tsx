import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  KeyRound,
  Loader2,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import { PublicHeader } from '../components/PublicHeader.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { FieldError } from '../components/FieldError.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { ApiClientError } from '../lib/api.ts';
import { clearFieldError, fieldClass, type FieldErrors } from '../lib/formErrors.ts';

const HERO_IMAGE_PATH = '/src/assets/images/darasa_campus_hero_1798277403482.jpg';

const DIGIT_CLASS =
  'w-full h-12 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-center font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100 transition-[border-color,box-shadow] duration-150 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]';

const RECOVERY_INPUT_CLASS =
  'w-full h-11 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm tracking-[0.12em] text-center uppercase text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 placeholder:tracking-normal placeholder:normal-case transition-[border-color,box-shadow] duration-150 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22]';

export function TwoFactorPage() {
  const {
    pendingTwoFactor,
    verifyTwoFactorLogin,
    resendTwoFactorLoginOtp,
    clearPendingTwoFactor,
    loading,
  } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [useRecovery, setUseRecovery] = useState(false);
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [resending, setResending] = useState(false);
  const [heroFailed, setHeroFailed] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number>(() =>
    pendingTwoFactor ? Math.max(0, Math.ceil((pendingTwoFactor.expiresAt - Date.now()) / 1000)) : 0
  );

  const isEmailOtp = pendingTwoFactor?.method === 'EMAIL_OTP';
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  // Redirect to login if user reached /2fa directly without completing password step
  useEffect(() => {
    if (!pendingTwoFactor) {
      navigate('/login', true);
    }
  }, [pendingTwoFactor, navigate]);

  // Countdown challenge expiry
  useEffect(() => {
    if (!pendingTwoFactor) return;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((pendingTwoFactor.expiresAt - Date.now()) / 1000));
      setSecondsLeft(remaining);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [pendingTwoFactor]);

  const formattedCountdown = useMemo(() => {
    const mins = Math.floor(secondsLeft / 60);
    const secs = secondsLeft % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
  }, [secondsLeft]);

  const combinedCode = useRecovery ? recoveryCode.trim() : digits.join('');
  const isExpired = secondsLeft <= 0 && Boolean(pendingTwoFactor);
  const canSubmit = !loading && !isExpired && (useRecovery ? combinedCode.length >= 6 : combinedCode.length === 6);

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

    // Handle multi-digit paste or autofill gracefully
    if (cleaned.length > 1) {
      const chars = cleaned.slice(0, 6).split('');
      setDigits((prev) => {
        const next = [...prev];
        for (let i = 0; i < 6; i++) {
          next[i] = chars[i] ?? '';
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
    if (isExpired) return;
    if (useRecovery && combinedCode.length < 6) {
      setFieldErrors({ recoveryCode: 'Enter your full recovery code.' });
      return;
    }
    if (!useRecovery && combinedCode.length !== 6) {
      setFieldErrors({ code: 'Enter all 6 digits of your verification code.' });
      return;
    }
    setError(null);
    setFieldErrors({});
    try {
      const { hasOrganization, mustChangePassword } = await verifyTwoFactorLogin(combinedCode);
      if (mustChangePassword) {
        notify('success', 'Signed in. Please set a new password to continue.');
        navigate('/change-password', true);
        return;
      }
      notify(
        'success',
        hasOrganization
          ? 'Signed in successfully.'
          : 'Signed in. Create your first organization to get started.'
      );
      navigate(hasOrganization ? '/app/dashboard' : '/app/organizations/new', true);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'INVALID_TWO_FACTOR_CHALLENGE') {
        clearPendingTwoFactor();
        notify('error', err.message);
        navigate('/login', true);
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Invalid verification code. Please try again.';
      setFieldErrors(useRecovery ? { recoveryCode: message } : { code: message });
      setError(null);
      if (!useRecovery) {
        setDigits(['', '', '', '', '', '']);
        inputRefs.current[0]?.focus();
      }
    }
  };

  const handleResendEmailOtp = async () => {
    if (!pendingTwoFactor || resending) return;
    setResending(true);
    setError(null);
    try {
      await resendTwoFactorLoginOtp();
      notify('success', `A new 6-digit code was sent to ${pendingTwoFactor.email}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resend code.');
    } finally {
      setResending(false);
    }
  };

  const handleBackToLogin = () => {
    clearPendingTwoFactor();
    navigate('/login', true);
  };

  if (!pendingTwoFactor) {
    return null;
  }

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
          <div className="mb-5 h-12 w-12 rounded-xl bg-[#228B22]/12 dark:bg-[#228B22]/20 text-[#228B22] dark:text-[#4ade80] inline-flex items-center justify-center">
            {useRecovery ? (
              <KeyRound className="w-6 h-6" />
            ) : isEmailOtp ? (
              <Mail className="w-6 h-6" />
            ) : (
              <ShieldCheck className="w-6 h-6" />
            )}
          </div>

          <h1 className="font-display text-2xl sm:text-[1.7rem] font-bold tracking-tight text-slate-900 dark:text-slate-100 [text-wrap:balance]">
            Two-factor verification
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            {useRecovery ? (
              <>
                Enter a saved recovery code for{' '}
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {pendingTwoFactor.email}
                </span>
                .
              </>
            ) : isEmailOtp ? (
              <>
                Enter the 6-digit code sent to{' '}
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {pendingTwoFactor.email}
                </span>
                .
              </>
            ) : (
              <>
                Enter the 6-digit code from your authenticator app for{' '}
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {pendingTwoFactor.email}
                </span>
                .
              </>
            )}
          </p>
          {!useRecovery && isEmailOtp && pendingTwoFactor.previewOtp && (
            <p className="mt-3 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
              Email delivery is not configured in this preview. Use code{' '}
              <span className="font-mono font-semibold tracking-widest">
                {pendingTwoFactor.previewOtp}
              </span>
              .
            </p>
          )}

          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {isExpired ? (
              <span className="text-red-600 dark:text-red-400 font-medium">
                Verification window expired. Return to sign in to start again.
              </span>
            ) : (
              <>
                Code window expires in{' '}
                <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                  {formattedCountdown}
                </span>
              </>
            )}
          </p>

          {/* Segmented mode switch */}
          <div
            role="tablist"
            aria-label="Verification method"
            className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 mt-5 mb-6"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!useRecovery}
              onClick={() => {
                setUseRecovery(false);
                setError(null);
                setFieldErrors({});
              }}
              className={`h-9 text-xs font-medium rounded-lg transition-[background-color,color,box-shadow] duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#228B22] ${
                !useRecovery
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {isEmailOtp ? 'Email code' : 'Authenticator app'}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={useRecovery}
              onClick={() => {
                setUseRecovery(true);
                setError(null);
                setFieldErrors({});
              }}
              className={`h-9 text-xs font-medium rounded-lg transition-[background-color,color,box-shadow] duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#228B22] ${
                useRecovery
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Recovery code
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 px-3.5 py-3 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-sm text-red-800 dark:text-red-200 flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-5">
            {useRecovery ? (
              <div>
                <FormFieldLabel
                  htmlFor="twofa-recovery-input"
                  label="Recovery code"
                  size="md"
                  required
                />
                <input
                  id="twofa-recovery-input"
                  type="text"
                  required
                  aria-required="true"
                  aria-invalid={fieldErrors.recoveryCode ? true : undefined}
                  autoFocus
                  autoComplete="one-time-code"
                  value={recoveryCode}
                  onChange={(e) => {
                    setRecoveryCode(e.target.value);
                    setFieldErrors((prev) => clearFieldError(prev, 'recoveryCode'));
                  }}
                  placeholder="ABCD-EFGH"
                  className={fieldClass(RECOVERY_INPUT_CLASS, fieldErrors.recoveryCode)}
                />
                <FieldError message={fieldErrors.recoveryCode} />
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  Each recovery code can only be used once.
                </p>
              </div>
            ) : (
              <div>
                <FormFieldLabel
                  htmlFor="twofa-digit-0"
                  label={isEmailOtp ? '6-digit email code' : '6-digit authentication code'}
                  size="md"
                  required
                  className="mb-2"
                />
                <div className="grid grid-cols-6 gap-2 sm:gap-2.5">
                  {digits.map((digit, index) => (
                    <input
                      key={index}
                      id={`twofa-digit-${index}`}
                      ref={(el) => {
                        inputRefs.current[index] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      required
                      aria-required="true"
                      aria-invalid={fieldErrors.code ? true : undefined}
                      autoComplete={index === 0 ? 'one-time-code' : 'off'}
                      autoFocus={index === 0}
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
                {isEmailOtp && (
                  <div className="mt-3 flex justify-end">
                    <button
                      type="button"
                      disabled={resending || isExpired}
                      onClick={() => void handleResendEmailOtp()}
                      className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline disabled:opacity-50"
                    >
                      {resending ? 'Sending…' : 'Resend email code'}
                    </button>
                  </div>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={!canSubmit}
              className="w-full h-11 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] active:scale-[0.99] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-[background-color,transform] duration-150 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22] whitespace-nowrap"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Verifying…</span>
                </>
              ) : (
                <>
                  <span>Verify and continue</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="mt-5">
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
      </main>

      <footer className="relative z-10 px-6 sm:px-10 pb-6 pt-2 text-center text-xs text-white/70">
        <span>Darasa360°</span>
        <span aria-hidden="true" className="mx-2">·</span>
        <span>School Management Platform</span>
      </footer>
    </div>
  );
}
