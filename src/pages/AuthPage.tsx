import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Moon, Sun } from 'lucide-react';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import { BrandLogo } from '../components/BrandLogo.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { ApiClientError } from '../lib/api.ts';

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { login, register, loading, theme, toggleTheme } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [orgStructure, setOrgStructure] = useState<'SINGLE' | 'MULTIPLE'>('MULTIPLE');
  const [twoFactorRequired, setTwoFactorRequired] = useState(false);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isRegister = mode === 'register';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      if (isRegister) {
        await register({
          email: email.trim(),
          password,
          fullName: fullName.trim(),
          organizationName: organizationName.trim() || undefined,
          ...(organizationName.trim().length >= 2 ? { organizationSchoolStructure: orgStructure } : {}),
        });
        notify('success', 'Account created. Welcome to Darasa360.');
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
      setError(err instanceof Error ? err.message : 'Authentication failed. Please try again.');
    }
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Left Brand Column */}
      <div className="lg:w-[46%] xl:w-[48%] bg-white dark:bg-slate-900 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 px-6 sm:px-10 lg:px-14 py-8 lg:py-12 flex flex-col justify-between">
        <div className="flex items-center justify-between gap-4">
          <BrandLogo size={34} />
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        <div className="my-10 lg:my-0 max-w-md">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Darasa360 Foundation · Phase 1
          </p>
          <h1 className="mt-3 font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-[1.15]">
            Multi-tenant school architecture, built for trust.
          </h1>
          <p className="mt-4 text-sm sm:text-[15px] text-slate-600 dark:text-slate-400 leading-relaxed">
            One modular monolith connecting organizations, schools, and campuses with scoped role permissions, rotating session tokens, and append-only transactional audit records.
          </p>

          <div className="mt-10 grid grid-cols-2 gap-x-8 gap-y-6 pt-8 border-t border-slate-200 dark:border-slate-800">
            <div>
              <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Hierarchy
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Tenant to school to campus isolation with automatic default campus creation.
              </p>
            </div>
            <div>
              <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Operating Models
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Unified schema supporting standalone and multi-campus schools seamlessly.
              </p>
            </div>
            <div>
              <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Access Control
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Global user identity with granular tenant, school, and campus permissions.
              </p>
            </div>
            <div>
              <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Verification
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Live isolation suite validating scope boundaries, foreign keys, and audit integrity.
              </p>
            </div>
          </div>
        </div>

        <p className="hidden lg:block text-xs text-slate-500 dark:text-slate-400">
          Modular monolith · Public contract boundaries · Zero client token storage
        </p>
      </div>

      {/* Right Form Column */}
      <div className="flex-1 flex items-center justify-center px-6 py-10 sm:px-10">
        <div className="w-full max-w-md">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/70 rounded-lg mb-8">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setTwoFactorRequired(false);
                setTwoFactorCode('');
                navigate('/login');
              }}
              className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                !isRegister
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setTwoFactorRequired(false);
                setTwoFactorCode('');
                navigate('/register');
              }}
              className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                isRegister
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Create account
            </button>
          </div>

          <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
            {twoFactorRequired
              ? 'Two-factor verification'
              : isRegister
              ? 'Create your Darasa360 account'
              : 'Sign in to Darasa360'}
          </h2>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            {twoFactorRequired
              ? 'Enter the 6-digit code from your authenticator app or a recovery code.'
              : isRegister
              ? 'One global account can hold memberships across multiple schools.'
              : 'Enter your email and password to access your authorized workspaces.'}
          </p>

          {error && (
            <div
              role="alert"
              className="mt-5 px-3.5 py-2.5 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-sm text-red-800 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {twoFactorRequired && !isRegister ? (
              <>
                <div>
                  <label
                    htmlFor="auth-twofa-code"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    2FA or recovery code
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
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono tracking-wider text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/40 focus:border-[#228B22]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-10 px-4 mt-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
                >
                  <span>{loading ? 'Verifying…' : 'Verify and sign in'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTwoFactorRequired(false);
                    setTwoFactorCode('');
                    setError(null);
                  }}
                  className="w-full py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 inline-flex items-center justify-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to email and password</span>
                </button>
              </>
            ) : (
              <>
                {isRegister && (
                  <div>
                    <label
                      htmlFor="auth-full-name"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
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
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/40 focus:border-[#228B22]"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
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
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/40 focus:border-[#228B22]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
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
                      placeholder={isRegister ? 'Minimum 10 characters' : 'Enter password'}
                      className="w-full h-10 pl-3 pr-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/40 focus:border-[#228B22]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {isRegister && (
                    <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                      Use at least 10 characters with uppercase, lowercase, and a number.
                    </p>
                  )}
                </div>

                {isRegister && (
                  <div className="space-y-3">
                    <div>
                      <label
                        htmlFor="auth-org"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Organization name <span className="text-slate-400 font-normal">(optional)</span>
                      </label>
                      <input
                        id="auth-org"
                        type="text"
                        value={organizationName}
                        onChange={(e) => setOrganizationName(e.target.value)}
                        placeholder="Rift Valley Schools Group"
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/40 focus:border-[#228B22]"
                      />
                    </div>
                    {organizationName.trim().length >= 2 && (
                      <div className="grid grid-cols-2 gap-2">
                        {([
                          { value: 'SINGLE' as const, label: 'One school', hint: 'Single institution' },
                          { value: 'MULTIPLE' as const, label: 'Multiple schools', hint: 'Group or trust' },
                        ]).map((opt) => {
                          const active = orgStructure === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => setOrgStructure(opt.value)}
                              className={`text-left px-3 py-2 rounded-lg border transition-colors ${
                                active
                                  ? 'border-[#228B22] bg-[#228B22]/6 text-slate-900 dark:text-slate-100'
                                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                              }`}
                            >
                              <p className="text-xs font-semibold">{opt.label}</p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">{opt.hint}</p>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-10 px-4 mt-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
                >
                  <span>{loading ? 'Please wait…' : isRegister ? 'Create account' : 'Sign in'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </>
            )}
          </form>

          <p className="mt-6 text-xs text-slate-500 dark:text-slate-400">
            Session tokens are kept strictly in memory with hashed rotating refresh tokens and reuse detection.
          </p>
        </div>
      </div>
    </div>
  );
}
