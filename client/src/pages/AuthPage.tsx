import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
} from 'lucide-react';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import { PublicHeader } from '../components/PublicHeader.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { FieldError } from '../components/FieldError.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { ApiClientError } from '../lib/api.ts';
import {
  clearFieldError,
  extractApiFieldErrors,
  fieldClass,
  focusFirstInvalidField,
  inferFieldError,
  type FieldErrors,
} from '../lib/formErrors.ts';

const HERO_IMAGE_PATH = '/src/assets/images/darasa_campus_hero_1798277403482.jpg';

const INPUT_CLASS =
  'w-full h-11 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-[border-color,box-shadow] duration-150 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22]';

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const {
    login,
    register,
    setPendingVerificationEmail,
    lastConfirmedEmail,
    clearLastConfirmedEmail,
    loading,
  } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [email, setEmail] = useState(() => lastConfirmedEmail ?? '');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [heroFailed, setHeroFailed] = useState(false);

  const isRegister = mode === 'register';

  useEffect(() => {
    if (!isRegister && lastConfirmedEmail && !email) {
      setEmail(lastConfirmedEmail);
    }
  }, [isRegister, lastConfirmedEmail, email]);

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
    setFieldErrors({});
    if (next === 'register') {
      clearLastConfirmedEmail();
    }
    navigate(next === 'register' ? '/register' : '/login');
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    setError(null);

    const nextErrors: FieldErrors = {};
    const trimmedEmail = email.trim();
    if (isRegister && fullName.trim().length < 2) {
      nextErrors.fullName = 'Enter your full name.';
    }
    if (!trimmedEmail) {
      nextErrors.email = isRegister ? 'Enter your email address.' : 'Enter your email or username.';
    } else if (isRegister && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      nextErrors.email = 'Enter a valid email address.';
    }
    if (!password) {
      nextErrors.password = 'Enter your password.';
    } else if (isRegister && !allPasswordRulesMet) {
      nextErrors.password = 'Password must meet all requirements below.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      focusFirstInvalidField(form);
      return;
    }
    setFieldErrors({});

    try {
      if (isRegister) {
        const pending = await register({
          email: trimmedEmail,
          password,
          fullName: fullName.trim(),
        });
        notify(
          'success',
          pending.emailDeliveryConfigured
            ? 'Account created. Check your inbox to confirm your email.'
            : 'Account created. Please confirm your email to continue.'
        );
        navigate('/verify-email', true);
        return;
      }

      const outcome = await login(trimmedEmail, password);
      if (outcome.status === 'two_factor_required') {
        navigate('/2fa', true);
        return;
      }

      if (outcome.mustChangePassword) {
        notify('success', 'Signed in. Please set a new password to continue.');
        navigate('/change-password', true);
        return;
      }

      notify(
        'success',
        outcome.isPlatformAdmin
          ? 'Signed in as Platform Administrator.'
          : outcome.hasOrganization
            ? 'Signed in successfully.'
            : 'Signed in. Submit an application or create an organization to get started.'
      );
      navigate(
        outcome.hasOrganization || outcome.isPlatformAdmin
          ? '/app/dashboard'
          : '/app/apply',
        true
      );
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'EMAIL_NOT_VERIFIED') {
        setPendingVerificationEmail(trimmedEmail);
        notify('error', 'Please confirm your email address before signing in.');
        navigate('/verify-email');
        return;
      }
      const message = err instanceof Error ? err.message : 'Authentication failed. Please try again.';
      const apiFields = extractApiFieldErrors(err);
      if (Object.keys(apiFields).length > 0) {
        setFieldErrors(apiFields);
        focusFirstInvalidField(form);
        return;
      }
      const inferred = inferFieldError(message, [
        { test: /full\s*name|name/i, field: 'fullName' },
        { test: /email|account.*exist|already registered|not found|user/i, field: 'email' },
        { test: /password|credential/i, field: 'password' },
      ]);
      if (Object.keys(inferred).length > 0) {
        setFieldErrors(inferred);
        focusFirstInvalidField(form);
      } else {
        setError(message);
      }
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
      <PublicHeader />

      {/* Single seamless centered authentication surface */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 sm:px-6 py-8 sm:py-12">
        <div className="w-full max-w-[440px] rounded-2xl bg-white/95 dark:bg-slate-950/92 backdrop-blur-md shadow-2xl border border-white/30 dark:border-slate-800/90 p-6 sm:p-9">
          <div>
            <h1 className="font-display text-2xl sm:text-[1.7rem] font-bold tracking-tight text-slate-900 dark:text-slate-100 [text-wrap:balance]">
              {isRegister ? 'Create your account' : 'Sign in to Darasa360°'}
            </h1>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {isRegister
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

          {!isRegister && lastConfirmedEmail && (
            <div
              role="status"
              className="mb-5 px-3.5 py-3 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/35 text-sm text-emerald-900 dark:text-emerald-200 flex items-start gap-2.5"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#228B22] dark:text-[#4ade80]" />
              <span>Email confirmed. Enter your password below to sign in.</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-5 px-3.5 py-3 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-sm text-red-800 dark:text-red-200 flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {isRegister && (
              <div>
                <FormFieldLabel
                  htmlFor="auth-full-name"
                  label="Full name"
                  size="md"
                  required
                />
                <input
                  id="auth-full-name"
                  type="text"
                  required
                  aria-required="true"
                  aria-invalid={fieldErrors.fullName ? true : undefined}
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    setFieldErrors((prev) => clearFieldError(prev, 'fullName'));
                  }}
                  placeholder="Amina Mohamed"
                  className={fieldClass(INPUT_CLASS, fieldErrors.fullName)}
                />
                <FieldError message={fieldErrors.fullName} />
              </div>
            )}

            <div>
              <FormFieldLabel
                htmlFor="auth-email"
                label={isRegister ? 'Email address' : 'Email'}
                size="md"
                required
              />
              <input
                id="auth-email"
                type={isRegister ? 'email' : 'text'}
                required
                aria-required="true"
                aria-invalid={fieldErrors.email ? true : undefined}
                autoComplete={isRegister ? 'email' : 'username'}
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

            <div>
              <FormFieldLabel
                htmlFor="auth-password"
                label="Password"
                size="md"
                required
              />
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  aria-required="true"
                  aria-invalid={fieldErrors.password ? true : undefined}
                  autoComplete={isRegister ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setFieldErrors((prev) => clearFieldError(prev, 'password'));
                  }}
                  placeholder={isRegister ? 'Create a strong password' : 'Enter your password'}
                  className={fieldClass(`${INPUT_CLASS} pr-11`, fieldErrors.password)}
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
              <FieldError message={fieldErrors.password} />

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
          </form>
        </div>
      </main>

      {/* Quiet footer */}
      <footer className="relative z-10 px-6 sm:px-10 pb-6 pt-2 text-center text-xs text-white/70">
        <span>Darasa360°</span>
        <span aria-hidden="true" className="mx-2">·</span>
        <span>School Management Platform</span>
      </footer>
    </div>
  );
}
