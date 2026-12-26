import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Loader2,
  MailCheck,
  Moon,
  Sun,
} from 'lucide-react';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import { BrandLogo } from '../components/BrandLogo.tsx';
import { useToast } from '../components/ToastProvider.tsx';

const HERO_IMAGE_PATH = '/src/assets/images/darasa_campus_hero_1798277403482.jpg';

const INPUT_CLASS =
  'w-full h-11 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-[border-color,box-shadow] duration-150 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22]';

export function ConfirmEmailPage() {
  const {
    pendingVerification,
    clearPendingVerification,
    verifyEmail,
    resendVerification,
    loading,
    theme,
    toggleTheme,
  } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [code, setCode] = useState('');
  const [email, setEmail] = useState(() => pendingVerification?.email ?? '');
  const [status, setStatus] = useState<'pending' | 'verifying' | 'verified' | 'error'>('pending');
  const [confirmedEmail, setConfirmedEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [heroFailed, setHeroFailed] = useState(false);
  const autoCheckedRef = useRef(false);

  useEffect(() => {
    if (pendingVerification?.email) {
      setEmail(pendingVerification.email);
    }
  }, [pendingVerification?.email]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const performVerification = useCallback(
    async (rawToken: string) => {
      const cleaned = rawToken.trim();
      if (!cleaned) return;
      setError(null);
      setStatus('verifying');
      try {
        const res = await verifyEmail(cleaned);
        setConfirmedEmail(res.email);
        setStatus('verified');
        notify('success', 'Email confirmed. You can now sign in.');
      } catch (err) {
        setStatus('error');
        setError(
          err instanceof Error
            ? err.message
            : 'This confirmation code is invalid or has expired.'
        );
      }
    },
    [notify, verifyEmail]
  );

  // Auto-confirm when opened from an email confirmation link (?token=...)
  useEffect(() => {
    if (autoCheckedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get('token');
    if (urlToken) {
      autoCheckedRef.current = true;
      void performVerification(urlToken);
    }
  }, [performVerification]);

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await performVerification(code);
  };

  const handleResend = async () => {
    const targetEmail = email.trim();
    if (!targetEmail) {
      setError('Enter your email address to request a new confirmation email.');
      return;
    }
    setError(null);
    setResending(true);
    try {
      await resendVerification(targetEmail);
      setCooldown(30);
      notify('success', 'If that account needs confirmation, a fresh code has been generated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resend confirmation email.');
    } finally {
      setResending(false);
    }
  };

  const handleBackToLogin = () => {
    clearPendingVerification();
    navigate('/login', true);
  };

  const displayEmail = email.trim();
  const hasPreviewToken = Boolean(pendingVerification?.previewToken);

  return (
    <div className="relative min-h-screen flex flex-col overflow-hidden bg-gradient-to-br from-[#0f2918] via-[#0d2015] to-[#0a191a] text-slate-900 dark:text-slate-100">
      {/* Unified full-bleed background */}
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

      <header className="relative z-10 flex items-center justify-between gap-8 px-6 sm:px-10 pt-6 pb-2">
        <BrandLogo size={26} tone="light" />
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          className="h-10 w-10 rounded-lg border border-white/25 bg-black/25 backdrop-blur-sm text-white hover:bg-black/40 inline-flex items-center justify-center transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white shrink-0"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </header>

      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 sm:px-6 py-8 sm:py-12">
        <div className="w-full max-w-[440px] rounded-2xl bg-white/95 dark:bg-slate-950/92 backdrop-blur-md shadow-2xl border border-white/30 dark:border-slate-800/90 p-6 sm:p-9">
          {status === 'verified' ? (
            <div className="text-center">
              <div className="mx-auto mb-5 h-12 w-12 rounded-xl bg-[#228B22]/12 dark:bg-[#228B22]/20 text-[#228B22] dark:text-[#4ade80] inline-flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 [text-wrap:balance]">
                Email confirmed
              </h1>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {confirmedEmail ? (
                  <>
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {confirmedEmail}
                    </span>{' '}
                    is now verified. Sign in to access your Darasa360 workspace.
                  </>
                ) : (
                  'Your email address is now verified. Sign in to access your Darasa360 workspace.'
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
                {status === 'verifying' ? 'Confirming your email…' : 'Confirm your email'}
              </h1>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {displayEmail ? (
                  <>
                    Please confirm{' '}
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {displayEmail}
                    </span>{' '}
                    to activate your account before signing in.
                  </>
                ) : (
                  'Enter the confirmation code sent to your email address to activate your account.'
                )}
              </p>

              {error && (
                <div
                  role="alert"
                  className="mt-5 px-3.5 py-3 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-sm text-red-800 dark:text-red-200 flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                  <span>{error}</span>
                </div>
              )}

              {hasPreviewToken && (
                <div className="mt-5 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/90 dark:bg-amber-950/35 p-4">
                  <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                    Outbound email delivery isn&apos;t connected in this preview environment yet. Use the button below to confirm this account now.
                  </p>
                  <button
                    type="button"
                    disabled={loading || status === 'verifying'}
                    onClick={() =>
                      pendingVerification?.previewToken &&
                      void performVerification(pendingVerification.previewToken)
                    }
                    className="w-full h-10 px-4 mt-3 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors duration-150 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22] whitespace-nowrap"
                  >
                    {loading || status === 'verifying' ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Confirming…</span>
                      </>
                    ) : (
                      <>
                        <span>Confirm email now</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </div>
              )}

              <form onSubmit={handleManualSubmit} className="mt-6 space-y-4">
                {!pendingVerification?.email && (
                  <div>
                    <label
                      htmlFor="confirm-email-address"
                      className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Email address
                    </label>
                    <input
                      id="confirm-email-address"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@school.ac.ke"
                      className={INPUT_CLASS}
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="confirm-token"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Confirmation code
                  </label>
                  <input
                    id="confirm-token"
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="Paste your confirmation code"
                    className={`${INPUT_CLASS} font-mono text-xs`}
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading || status === 'verifying' || !code.trim()}
                  className={`w-full h-11 px-4 rounded-lg text-sm font-semibold inline-flex items-center justify-center gap-2 transition-[background-color,transform] duration-150 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22] whitespace-nowrap ${
                    hasPreviewToken
                      ? 'bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white'
                      : 'bg-[#228B22] hover:bg-[#1B6E1B] text-white'
                  }`}
                >
                  <span>Confirm email</span>
                  <ArrowRight className="w-4 h-4" />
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
                    ? `Resend available in ${cooldown}s`
                    : 'Resend confirmation email'}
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
        <span>Darasa360</span>
        <span aria-hidden="true" className="mx-2">·</span>
        <span>School Management Platform</span>
      </footer>
    </div>
  );
}
