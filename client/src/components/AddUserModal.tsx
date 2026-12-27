import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Eye, EyeOff, KeyRound, ShieldCheck, UserPlus, X } from 'lucide-react';
import type {
  PlatformRoleItem,
  PlatformUserSummary,
  RecordStatus,
} from '../../../shared/types.ts';
import { FormFieldLabel } from './FormFieldLabel.tsx';
import { VerifiedContactField } from './VerifiedContactField.tsx';
import { useToast } from './ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import {
  useContactOtpVerification,
  useContactVerificationPolicy,
} from '../lib/useContactVerification.ts';

export interface UserTenantRef {
  id: string;
  name: string;
  slug: string;
}

export interface UserSchoolRef {
  id: string;
  tenantId: string;
  name: string;
  code: string;
}

export interface UserCampusRef {
  id: string;
  tenantId: string;
  schoolId: string;
  name: string;
  code: string;
  isDefault: boolean;
}

interface AddUserModalProps {
  open: boolean;
  tenants: UserTenantRef[];
  schools: UserSchoolRef[];
  campuses: UserCampusRef[];
  roles: PlatformRoleItem[];
  onClose: () => void;
  onCreated: (user: PlatformUserSummary) => Promise<void> | void;
}

type AccessMode = 'NONE' | 'ORG_ADMIN' | 'SCHOOL_MEMBER';

function generateSecurePassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;
  const pick = (pool: string) => {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return pool[arr[0] % pool.length];
  };
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < length) {
    chars.push(pick(all));
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const j = arr[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export function AddUserModal({
  open,
  tenants,
  schools,
  campuses,
  roles,
  onClose,
  onCreated,
}: AddUserModalProps) {
  const { notify } = useToast();
  const verificationPolicy = useContactVerificationPolicy();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [copiedPassword, setCopiedPassword] = useState(false);
  const [status, setStatus] = useState<RecordStatus>('ACTIVE');
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);

  const [accessMode, setAccessMode] = useState<AccessMode>('NONE');
  const [tenantId, setTenantId] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [scope, setScope] = useState<'SCHOOL' | 'CAMPUS'>('SCHOOL');
  const [campusId, setCampusId] = useState('');
  const [roleKey, setRoleKey] = useState('teacher');

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const emailOtp = useContactOtpVerification({
    kind: 'email',
    value: email,
    contextLabel: fullName.trim() || undefined,
    enabled: open,
    onNotify: notify,
  });

  useEffect(() => {
    if (!open) return;
    setFullName('');
    setEmail('');
    setPassword('');
    setShowPassword(false);
    setCopiedPassword(false);
    setStatus('ACTIVE');
    setIsPlatformAdmin(false);
    setAccessMode('NONE');
    setTenantId(tenants[0]?.id ?? '');
    const defaultSchoolId = schools[0]?.id ?? '';
    setSchoolId(defaultSchoolId);
    setScope('SCHOOL');
    setCampusId(campuses.find((c) => c.schoolId === defaultSchoolId)?.id ?? '');
    setRoleKey(roles.find((r) => r.key === 'teacher')?.key ?? roles[0]?.key ?? 'teacher');
    setFormError(null);
    emailOtp.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const schoolCampuses = useMemo(
    () => campuses.filter((c) => c.schoolId === schoolId),
    [campuses, schoolId]
  );

  const selectedSchool = useMemo(
    () => schools.find((s) => s.id === schoolId) ?? null,
    [schools, schoolId]
  );

  const availableRoles = useMemo(
    () => roles.filter((r) => !r.tenantId || (selectedSchool && r.tenantId === selectedSchool.tenantId)),
    [roles, selectedSchool]
  );

  useEffect(() => {
    if (!availableRoles.length) return;
    setRoleKey((prev) =>
      availableRoles.some((r) => r.key === prev)
        ? prev
        : availableRoles.find((r) => r.key === 'teacher')?.key ?? availableRoles[0].key
    );
  }, [availableRoles]);

  if (!open) return null;

  const handleGeneratePassword = () => {
    const next = generateSecurePassword();
    setPassword(next);
    setShowPassword(true);
    setCopiedPassword(false);
    setFormError(null);
  };

  const handleCopyPassword = async () => {
    if (!password) return;
    try {
      await navigator.clipboard.writeText(password);
      setCopiedPassword(true);
      window.setTimeout(() => setCopiedPassword(false), 1800);
    } catch {
      notify('error', 'Unable to copy password.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (trimmedName.length < 2) {
      setFormError('Full name must be at least 2 characters.');
      return;
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFormError('Enter a valid email address.');
      return;
    }
    if (verificationPolicy.requireEmail && !emailOtp.verified) {
      setFormError('Please verify the email address before creating this user.');
      return;
    }
    if (password.length < 8) {
      setFormError('Password must be at least 8 characters.');
      return;
    }
    if (accessMode === 'ORG_ADMIN' && !tenantId) {
      setFormError('Select an organization to assign.');
      return;
    }
    if (accessMode === 'SCHOOL_MEMBER') {
      if (!schoolId) {
        setFormError('Select a school to assign.');
        return;
      }
      if (scope === 'CAMPUS' && !campusId) {
        setFormError('Select a branch for branch-scoped access.');
        return;
      }
      if (!roleKey) {
        setFormError('Select a role for this user.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ user: PlatformUserSummary }>('/platform/users', {
        method: 'POST',
        body: JSON.stringify({
          fullName: trimmedName,
          email: trimmedEmail,
          password,
          status,
          isPlatformAdmin,
          ...(emailOtp.verificationToken
            ? { emailVerificationToken: emailOtp.verificationToken }
            : {}),
          ...(accessMode === 'ORG_ADMIN' && tenantId ? { tenantId } : {}),
          ...(accessMode === 'SCHOOL_MEMBER' && schoolId && roleKey
            ? {
                schoolId,
                scope,
                roleKey,
                ...(scope === 'CAMPUS' && campusId ? { campusIds: [campusId] } : {}),
              }
            : {}),
        }),
      });
      notify('success', `User ${res.user.fullName} created.`);
      await onCreated(res.user);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create user account.';
      setFormError(msg);
      notify('error', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-user-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <div className="px-6 py-4 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
              <UserPlus className="w-4.5 h-4.5 text-white" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="add-user-modal-title"
                className="font-display text-base font-semibold text-white truncate"
              >
                Add user
              </h2>
              <p className="text-xs text-emerald-100/90">
                Create a new account and optionally assign initial access.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 -mr-1 inline-flex items-center justify-center rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          {formError && (
            <div
              role="alert"
              className="px-3.5 py-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300"
            >
              {formError}
            </div>
          )}

          {/* Account Identity */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <FormFieldLabel htmlFor="add-user-name" label="Full name" required />
              <input
                id="add-user-name"
                type="text"
                required
                aria-required="true"
                placeholder="Jane Wanjiku"
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  if (formError) setFormError(null);
                }}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
              />
            </div>

            <div className="sm:col-span-2">
              <VerifiedContactField
                id="add-user-email"
                label="Email address"
                type="email"
                value={email}
                placeholder="jane@school.ac.ke"
                maxLength={255}
                required
                showVerify={verificationPolicy.requireEmail}
                canVerify={emailOtp.canVerify}
                verified={emailOtp.verified}
                checking={emailOtp.checking}
                otpSent={emailOtp.otpSent}
                otp={emailOtp.otp}
                otpSending={emailOtp.otpSending}
                otpVerifying={emailOtp.otpVerifying}
                otpError={emailOtp.otpError}
                otpPreview={emailOtp.otpPreview}
                previewHint="Enter the 6-digit code sent to this email."
                cooldownRemaining={emailOtp.cooldownRemaining}
                otpAriaLabel="New user email verification code"
                verifiedLabel="Verified email address"
                onChange={(val) => {
                  emailOtp.handleValueChange(val);
                  setEmail(val);
                  if (formError) setFormError(null);
                }}
                onSendOtp={emailOtp.sendOtp}
                onOtpChange={emailOtp.setOtp}
                onConfirmOtp={emailOtp.confirmOtp}
              />
            </div>

            <div className="sm:col-span-2">
              <div className="flex items-center justify-between gap-2 mb-1">
                <FormFieldLabel
                  htmlFor="add-user-password"
                  label="Temporary password"
                  required
                  className="mb-0"
                />
                <button
                  type="button"
                  onClick={handleGeneratePassword}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap"
                >
                  <KeyRound className="w-3 h-3" aria-hidden="true" />
                  <span>Generate password</span>
                </button>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <input
                    id="add-user-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    aria-required="true"
                    placeholder="Minimum 8 characters"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    className="w-full h-10 pl-3 pr-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 placeholder:font-sans focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {password && (
                  <button
                    type="button"
                    onClick={() => void handleCopyPassword()}
                    aria-label="Copy password"
                    title="Copy password"
                    className="h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    {copiedPassword ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            <div>
              <FormFieldLabel htmlFor="add-user-status" label="Account status" required />
              <select
                id="add-user-status"
                required
                aria-required="true"
                value={status}
                onChange={(e) => setStatus(e.target.value as RecordStatus)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
              >
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
                <option value="SUSPENDED">Suspended</option>
              </select>
            </div>

            <div className="flex items-end pb-1.5">
              <label className="inline-flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isPlatformAdmin}
                  onChange={(e) => setIsPlatformAdmin(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 accent-[#228B22]"
                />
                <span className="text-xs leading-snug">
                  <span className="font-medium text-slate-900 dark:text-slate-100 inline-flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#1B6E1B] dark:text-[#4ade80]" />
                    Platform Administrator
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    Grants full access across all organizations.
                  </span>
                </span>
              </label>
            </div>
          </div>

          {/* Optional Initial Access Assignment */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Initial Access (Optional)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Assign this user to an organization or school immediately after creation.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'NONE', label: 'No assignment yet' },
                  { id: 'ORG_ADMIN', label: 'Organization admin' },
                  { id: 'SCHOOL_MEMBER', label: 'School member' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={
                    (opt.id === 'ORG_ADMIN' && tenants.length === 0) ||
                    (opt.id === 'SCHOOL_MEMBER' && schools.length === 0)
                  }
                  onClick={() => setAccessMode(opt.id)}
                  className={`h-8 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed ${
                    accessMode === opt.id
                      ? 'border-[#1B6E1B] bg-[#1B6E1B] text-white'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {accessMode === 'ORG_ADMIN' && tenants.length > 0 && (
              <div>
                <FormFieldLabel htmlFor="add-user-org" label="Organization" required />
                <select
                  id="add-user-org"
                  required
                  aria-required="true"
                  value={tenantId}
                  onChange={(e) => setTenantId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                >
                  {tenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {accessMode === 'SCHOOL_MEMBER' && schools.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <FormFieldLabel htmlFor="add-user-school" label="School" required />
                  <select
                    id="add-user-school"
                    required
                    aria-required="true"
                    value={schoolId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSchoolId(nextId);
                      setCampusId(campuses.find((c) => c.schoolId === nextId)?.id ?? '');
                    }}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                  >
                    {schools.map((s) => {
                      const t = tenants.find((item) => item.id === s.tenantId);
                      return (
                        <option key={s.id} value={s.id}>
                          {s.name} ({t?.name ?? 'Org'})
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <FormFieldLabel htmlFor="add-user-scope" label="Scope" required />
                  <select
                    id="add-user-scope"
                    required
                    aria-required="true"
                    value={scope}
                    onChange={(e) => setScope(e.target.value as 'SCHOOL' | 'CAMPUS')}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                  >
                    <option value="SCHOOL">School-wide</option>
                    <option value="CAMPUS">Branch-scoped</option>
                  </select>
                </div>

                {scope === 'CAMPUS' ? (
                  <div>
                    <FormFieldLabel htmlFor="add-user-branch" label="Branch" required />
                    <select
                      id="add-user-branch"
                      required
                      aria-required="true"
                      value={campusId}
                      onChange={(e) => setCampusId(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                    >
                      {schoolCampuses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <FormFieldLabel htmlFor="add-user-role" label="Role" required />
                    <select
                      id="add-user-role"
                      required
                      aria-required="true"
                      value={roleKey}
                      onChange={(e) => setRoleKey(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                    >
                      {availableRoles.map((r) => (
                        <option key={r.id} value={r.key}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {scope === 'CAMPUS' && (
                  <div className="sm:col-span-2">
                    <FormFieldLabel htmlFor="add-user-role-campus" label="Role" required />
                    <select
                      id="add-user-role-campus"
                      required
                      aria-required="true"
                      value={roleKey}
                      onChange={(e) => setRoleKey(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                    >
                      {availableRoles.map((r) => (
                        <option key={r.id} value={r.key}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || (verificationPolicy.requireEmail && !emailOtp.verified)}
              className="h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-60 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1.5"
            >
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{submitting ? 'Creating…' : 'Create user'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
