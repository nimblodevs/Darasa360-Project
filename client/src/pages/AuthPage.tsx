import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Moon,
  Sun,
} from 'lucide-react';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import { BrandLogo } from '../components/BrandLogo.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { ApiClientError } from '../lib/api.ts';

const HERO_IMAGE_PATH = '/src/assets/images/darasa_campus_hero_1798277403482.jpg';

const INPUT_CLASS =
  'w-full h-11 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-[border-color,box-shadow] duration-150 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22]';

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { login, register, setPendingVerificationEmail, loading, theme, toggleTheme } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [twoFactorRequired, setTwoFactorRequired] = useState(false);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [heroFailed, setHeroFailed] = useState(false);

  const isRegister = mode === 'register';

  const passwordRules = useMemo(
    () => [
      { id: 'len', label: '10+ characters', met: password.length >= 10 },
      { id: 'upper', label: 'Uppercase letter', met: /[A-Z]/.test(password) },
      { id: 'lower', label: 'Lowercase letter', met: /[a-z]/.test(password) },
      { id: 'num', label: 'Number', met: /\d/.test(password) },
    ],
    [password]
  );

  const allPasswordRulesMet = useMemo(
    () => passwordRules.every((rule) => rule.met),
    [passwordRules]
  );

  const switchMode = (next: 'login' | 'register') => {
    setError(null);
    setTwoFactorRequired(false);
    setTwoFactorCode('');
    navigate(next === 'register' ? '/register' : '/login');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      if (isRegister) {
        await register({
          email: email.trim(),
          password,
          fullName: fullName.trim(),
        });
        notify('success', 'Account created. Please confirm your email to continue.');
        navigate('/verify-email', true);
        return;
      } else {
        await login(
          email.trim(),
          password,
          twoFactorRequired ? twoFactorCode.trim() : undefined
        );
        notify('success', 'Signed in successfully.');
      }
      navigate('/app/dashboard', true);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'TWO_FACTOR_REQUIRED') {
        setTwoFactorRequired(true);
        setError(null);
        return;
      }
      if (err instanceof ApiClientError && err.code === 'EMAIL_NOT_VERIFIED') {
        setPendingVerificationEmail(email.trim());
        notify('error', 'Please confirm your email address before signing in.');
        navigate('/verify-email');
        return;
      }
      setError(err instanceof Error ? err.message : 'Authentication failed. Please try again.');
    }
  };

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

      {/* Measured atmospheric scrim for crisp contrast across light & dark themes */}
      <div
        aria-hidden="true"
        className="fixed inset-0 bg-gradient-to-br from-[#07120b]/82 via-[#09180f]/64 to-[#07120b]/84 pointer-events-none"
      />

      {/* Minimal top bar */}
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

      {/* Single seamless centered authentication surface */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 sm:px-6 py-8 sm:py-12">
        <div className="w-full max-w-[440px] rounded-2xl bg-white/95 dark:bg-slate-950/92 backdrop-blur-md shadow-2xl border border-white/30 dark:border-slate-800/90 p-6 sm:p-9">
          {/* Heading */}
          <div>
            <h1 className="font-display text-2xl sm:text-[1.7rem] font-bold tracking-tight text-slate-900 dark:text-slate-100 [text-wrap:balance]">
              {twoFactorRequired
                ? 'Verify your identity'
                : isRegister
                ? 'Create your account'
                : 'Sign in to Darasa360'}
            </h1>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {twoFactorRequired
                ? 'Enter the 6-digit code from your authenticator app or a recovery code.'
                : isRegister
                ? 'One account for all of your authorized schools and campuses.'
                : 'Access your students, academics, staff, and school workspaces.'}
            </p>
          </div>

          {/* Mode Switcher */}
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 mt-6 mb-6"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!isRegister}
              onClick={() => switchMode('login')}
              className={`h-9 text-sm font-medium rounded-lg transition-[background-color,color,box-shadow] duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#228B22] ${
                !isRegister
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isRegister}
              onClick={() => switchMode('register')}
              className={`h-9 text-sm font-medium rounded-lg transition-[background-color,color,box-shadow] duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#228B22] ${
                isRegister
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Create account
            </button>
          </div>

          {/* Error alert */}
          {error && (
            <div
              role="alert"
              className="mb-5 px-3.5 py-3 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-sm text-red-800 dark:text-red-200 flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {twoFactorRequired && !isRegister ? (
              <>
                <div>
                  <label
                    htmlFor="auth-twofa-code"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Verification code
                  </label>
                  <input
                    id="auth-twofa-code"
                    type="text"
                    required
                    autoFocus
                    autoComplete="one-time-code"
                    value={twoFactorCode}
                    onChange={(e) => setTwoFactorCode(e.target.value)}
                    placeholder="123456 or ABCD-EFGH"
                    className={`${INPUT_CLASS} font-mono tabular-nums tracking-[0.14em] text-center`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-11 px-4 mt-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] active:scale-[0.99] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-[background-color,transform] duration-150 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22] whitespace-nowrap"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Verifying…</span>
                    </>
                  ) : (
                    <>
                      <span>Verify and sign in</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTwoFactorRequired(false);
                    setTwoFactorCode('');
                    setError(null);
                  }}
                  className="w-full h-10 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 inline-flex items-center justify-center gap-1.5 transition-colors duration-150 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back to email and password</span>
                </button>
              </>
            ) : (
              <>
                {isRegister && (
                  <div>
                    <label
                      htmlFor="auth-full-name"
                      className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Full name
                    </label>
                    <input
                      id="auth-full-name"
                      type="text"
                      required
                      autoComplete="name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Amina Mohamed"
                      className={INPUT_CLASS}
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Email address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@school.ac.ke"
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete={isRegister ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={isRegister ? 'Create a strong password' : 'Enter your password'}
                      className={`${INPUT_CLASS} pr-11`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 w-8 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#228B22]"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {isRegister && !allPasswordRulesMet && (
                    <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5">
                      {passwordRules.map((rule) => (
                        <span
                          key={rule.id}
                          className={`inline-flex items-center gap-1.5 text-xs transition-colors duration-150 ${
                            rule.met
                              ? 'text-[#1B6E1B] dark:text-[#4ade80] font-medium'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <Check
                            className={`w-3.5 h-3.5 shrink-0 ${
                              rule.met ? 'opacity-100' : 'opacity-30'
                            }`}
                            aria-hidden="true"
                          />
                          <span>{rule.label}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full h-11 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] active:scale-[0.99] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-[background-color,transform] duration-150 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22] whitespace-nowrap"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{isRegister ? 'Creating account…' : 'Signing in…'}</span>
                      </>
                    ) : (
                      <>
                        <span>{isRegister ? 'Create account' : 'Sign in'}</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </div>
              </>
            )}
          </form>

          <p className="mt-6 text-xs text-slate-500 dark:text-slate-400 text-center leading-relaxed">
            Protected with encrypted sessions, rotating tokens, and optional two-factor sign-in.
          </p>
        </div>
      </main>

      {/* Quiet footer */}
      <footer className="relative z-10 px-6 sm:px-10 pb-6 pt-2 text-center text-xs text-white/70">
        <span>Darasa360</span>
        <span aria-hidden="true" className="mx-2">·</span>
        <span>School Management Platform</span>
      </footer>
    </div>
  );
}
