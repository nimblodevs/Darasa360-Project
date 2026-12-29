import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
} from 'lucide-react';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import { PublicHeader } from '../components/PublicHeader.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { FieldError } from '../components/FieldError.tsx';
import { useToast } from '../components/ToastProvider.tsx';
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
  'w-full h-11 pl-3.5 pr-11 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-[border-color,box-shadow] duration-150 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22]';

export function ChangePasswordPage() {
  const { user, changePassword, logout, loading } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [heroFailed, setHeroFailed] = useState(false);

  const passwordRules = useMemo(
    () => [
      { id: 'len', label: '10+ characters', met: newPassword.length >= 10 },
      { id: 'upper', label: 'Uppercase letter', met: /[A-Z]/.test(newPassword) },
      { id: 'lower', label: 'Lowercase letter', met: /[a-z]/.test(newPassword) },
      { id: 'num', label: 'Number', met: /[0-9]/.test(newPassword) },
    ],
    [newPassword]
  );

  const allRulesMet = useMemo(() => passwordRules.every((r) => r.met), [passwordRules]);
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword;
  const differsFromCurrent = currentPassword.length === 0 || newPassword !== currentPassword;
  const canSubmit = !loading;

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    setError(null);

    const nextErrors: FieldErrors = {};
    if (!currentPassword) {
      nextErrors.currentPassword = 'Enter your temporary password.';
    }
    if (!allRulesMet) {
      nextErrors.newPassword = 'New password must meet all password requirements.';
    } else if (newPassword === currentPassword) {
      nextErrors.newPassword = 'New password must be different from your temporary password.';
    }
    if (!confirmPassword) {
      nextErrors.confirmPassword = 'Confirm your new password.';
    } else if (newPassword !== confirmPassword) {
      nextErrors.confirmPassword = 'New password and confirmation do not match.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      focusFirstInvalidField(form);
      return;
    }
    setFieldErrors({});

    try {
      const outcome = await changePassword(currentPassword, newPassword);
      notify('success', 'Password updated. Welcome to Darasa360°.');
      navigate(
        outcome.hasOrganization || outcome.isPlatformAdmin
          ? '/app/dashboard'
          : '/app/organizations/new',
        true
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update password.';
      const apiFields = extractApiFieldErrors(err);
      if (Object.keys(apiFields).length > 0) {
        setFieldErrors(apiFields);
        focusFirstInvalidField(form);
        return;
      }
      const inferred = inferFieldError(msg, [
        { test: /current|temporary|old|incorrect|invalid password/i, field: 'currentPassword' },
        { test: /match|confirm/i, field: 'confirmPassword' },
        { test: /new password|different|weak|character/i, field: 'newPassword' },
      ]);
      if (Object.keys(inferred).length > 0) {
        setFieldErrors(inferred);
        focusFirstInvalidField(form);
      } else {
        setError(msg);
      }
    }
  };

  const handleSignOut = async () => {
    await logout();
    navigate('/login', true);
  };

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
      ) : null}

      <div
        aria-hidden="true"
        className="fixed inset-0 bg-gradient-to-br from-[#07120b]/82 via-[#09180f]/64 to-[#07120b]/84 pointer-events-none"
      />

      <PublicHeader />

      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 sm:px-6 py-8 sm:py-10">
        <div className="w-full max-w-[460px] rounded-2xl bg-white/95 dark:bg-slate-950/92 backdrop-blur-md shadow-2xl border border-white/30 dark:border-slate-800/90 p-6 sm:p-9">
          <div className="mb-4 h-11 w-11 rounded-xl bg-[#228B22]/12 dark:bg-[#228B22]/20 text-[#228B22] dark:text-[#4ade80] inline-flex items-center justify-center">
            <KeyRound className="w-5 h-5" aria-hidden="true" />
          </div>

          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 [text-wrap:balance]">
            Set your new password
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            For security, replace your temporary password
            {user?.email ? (
              <>
                {' '}for <span className="font-medium text-slate-900 dark:text-slate-100">{user.email}</span>
              </>
            ) : null}{' '}
            before continuing.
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

          <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
            <div>
              <FormFieldLabel
                htmlFor="change-pw-current"
                label="Temporary password"
                size="md"
                required
              />
              <div className="relative">
                <input
                  id="change-pw-current"
                  type={showCurrent ? 'text' : 'password'}
                  required
                  aria-required="true"
                  aria-invalid={fieldErrors.currentPassword ? true : undefined}
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => {
                    setCurrentPassword(e.target.value);
                    setFieldErrors((prev) => clearFieldError(prev, 'currentPassword'));
                    if (error) setError(null);
                  }}
                  placeholder="Enter your temporary password"
                  className={fieldClass(INPUT_CLASS, fieldErrors.currentPassword)}
                />
                <button
                  type="button"
                  onClick={() => setShowCurrent((v) => !v)}
                  aria-label={showCurrent ? 'Hide temporary password' : 'Show temporary password'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 w-8 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center"
                >
                  {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <FieldError message={fieldErrors.currentPassword} />
            </div>

            <div>
              <FormFieldLabel htmlFor="change-pw-new" label="New password" size="md" required />
              <div className="relative">
                <input
                  id="change-pw-new"
                  type={showNew ? 'text' : 'password'}
                  required
                  minLength={10}
                  aria-required="true"
                  aria-invalid={fieldErrors.newPassword || (newPassword.length > 0 && !differsFromCurrent) ? true : undefined}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    setFieldErrors((prev) => clearFieldError(prev, 'newPassword'));
                    if (error) setError(null);
                  }}
                  placeholder="Create a strong password"
                  className={fieldClass(
                    INPUT_CLASS,
                    fieldErrors.newPassword || (newPassword.length > 0 && !differsFromCurrent ? 'x' : undefined)
                  )}
                />
                <button
                  type="button"
                  onClick={() => setShowNew((v) => !v)}
                  aria-label={showNew ? 'Hide new password' : 'Show new password'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 w-8 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center"
                >
                  {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <FieldError
                message={
                  fieldErrors.newPassword ??
                  (newPassword.length > 0 && !differsFromCurrent
                    ? 'Choose a password different from your temporary password.'
                    : null)
                }
              />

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
                      className={`w-3.5 h-3.5 shrink-0 ${rule.met ? 'opacity-100' : 'opacity-30'}`}
                      aria-hidden="true"
                    />
                    <span>{rule.label}</span>
                  </span>
                ))}
              </div>
            </div>

            <div>
              <FormFieldLabel
                htmlFor="change-pw-confirm"
                label="Confirm new password"
                size="md"
                required
              />
              <div className="relative">
                <input
                  id="change-pw-confirm"
                  type={showConfirm ? 'text' : 'password'}
                  required
                  minLength={10}
                  aria-required="true"
                  aria-invalid={fieldErrors.confirmPassword || (confirmPassword.length > 0 && !passwordsMatch) ? true : undefined}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setFieldErrors((prev) => clearFieldError(prev, 'confirmPassword'));
                    if (error) setError(null);
                  }}
                  placeholder="Re-enter your new password"
                  className={fieldClass(
                    INPUT_CLASS,
                    fieldErrors.confirmPassword || (confirmPassword.length > 0 && !passwordsMatch ? 'x' : undefined)
                  )}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((v) => !v)}
                  aria-label={showConfirm ? 'Hide confirmed password' : 'Show confirmed password'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 w-8 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center"
                >
                  {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <FieldError
                message={
                  fieldErrors.confirmPassword ??
                  (confirmPassword.length > 0 && !passwordsMatch ? 'Passwords do not match.' : null)
                }
              />
            </div>

            <div className="pt-2 space-y-2.5">
              <button
                type="submit"
                disabled={!canSubmit}
                className="w-full h-11 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] active:scale-[0.99] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-[background-color,transform] duration-150 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22] whitespace-nowrap"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Updating password…</span>
                  </>
                ) : (
                  <>
                    <span>Update password &amp; continue</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={loading}
                className="w-full h-9 px-3 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-900 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sign out</span>
              </button>
            </div>
          </form>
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
