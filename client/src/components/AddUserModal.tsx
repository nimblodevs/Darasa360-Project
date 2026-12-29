import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  GitBranch,
  GraduationCap,
  KeyRound,
  Loader2,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  PlatformRoleItem,
  PlatformUserSummary,
  RecordStatus,
  UserLookupCandidate,
  UserLookupEntityType,
} from '@shared/types.ts';
import { FormFieldLabel } from './FormFieldLabel.tsx';
import { VerifiedContactField } from './VerifiedContactField.tsx';
import { useToast } from './ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import {
  useContactOtpVerification,
  useContactVerificationPolicy,
} from '../lib/useContactVerification.ts';

export type AdminRoleScope = 'PLATFORM' | 'ORGANIZATION' | 'SCHOOL' | 'CAMPUS';

export interface UserOrganizationRef {
  id: string;
  name: string;
  slug: string;
}

export interface UserSchoolRef {
  id: string;
  organizationId: string;
  name: string;
  code: string;
}

export interface UserCampusRef {
  id: string;
  organizationId: string;
  schoolId: string;
  name: string;
  code: string;
  isDefault: boolean;
}

interface AddUserModalProps {
  open: boolean;
  callerScope: AdminRoleScope;
  activeOrganizationId?: string | null;
  activeSchoolId?: string | null;
  activeCampusId?: string | null;
  organizations: UserOrganizationRef[];
  schools: UserSchoolRef[];
  campuses: UserCampusRef[];
  roles: PlatformRoleItem[];
  initialCandidate?: UserLookupCandidate | null;
  onClose: () => void;
  onCreated: (user?: PlatformUserSummary | null) => Promise<void> | void;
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
  const targetLen = Math.max(10, length);
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < targetLen) {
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
  callerScope,
  activeOrganizationId,
  activeSchoolId,
  activeCampusId,
  organizations,
  schools,
  campuses,
  roles,
  initialCandidate = null,
  onClose,
  onCreated,
}: AddUserModalProps) {
  const { notify } = useToast();
  const verificationPolicy = useContactVerificationPolicy();

  const isPlatform = callerScope === 'PLATFORM';
  const isOrganization = callerScope === 'ORGANIZATION';
  const isSchool = callerScope === 'SCHOOL';
  const isCampus = callerScope === 'CAMPUS';

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [copiedPassword, setCopiedPassword] = useState(false);
  const [status, setStatus] = useState<RecordStatus>('ACTIVE');

  const [accessMode, setAccessMode] = useState<AccessMode>('SCHOOL_MEMBER');
  const [organizationId, setOrganizationId] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [scope, setScope] = useState<'SCHOOL' | 'CAMPUS'>('SCHOOL');
  const [campusId, setCampusId] = useState('');
  const [roleKey, setRoleKey] = useState('teacher');

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Directory candidate search (Staff, Student, Parent/Guardian)
  const [lookupType, setLookupType] = useState<'ALL' | UserLookupEntityType>('ALL');
  const [lookupQuery, setLookupQuery] = useState('');
  const [lookupResults, setLookupResults] = useState<UserLookupCandidate[]>([]);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupOpen, setLookupOpen] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [selectedCandidate, setSelectedCandidate] = useState<UserLookupCandidate | null>(null);
  const lookupRef = useRef<HTMLDivElement | null>(null);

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

    const defaultOrganizationId =
      (activeOrganizationId && organizations.some((t) => t.id === activeOrganizationId) ? activeOrganizationId : null) ??
      organizations[0]?.id ??
      '';
    const defaultSchoolId =
      (activeSchoolId && schools.some((s) => s.id === activeSchoolId) ? activeSchoolId : null) ??
      schools[0]?.id ??
      '';
    const schoolCampusList = campuses.filter((c) => c.schoolId === defaultSchoolId);
    const defaultCampusId =
      (activeCampusId && schoolCampusList.some((c) => c.id === activeCampusId)
        ? activeCampusId
        : null) ??
      schoolCampusList[0]?.id ??
      '';

    setOrganizationId(defaultOrganizationId);
    setSchoolId(defaultSchoolId);
    setCampusId(defaultCampusId);

    if (isCampus) {
      setAccessMode('SCHOOL_MEMBER');
      setScope('CAMPUS');
    } else if (isSchool) {
      setAccessMode('SCHOOL_MEMBER');
      setScope('SCHOOL');
    } else if (isOrganization) {
      setAccessMode(defaultSchoolId ? 'SCHOOL_MEMBER' : 'ORG_ADMIN');
      setScope('SCHOOL');
    } else {
      setAccessMode('NONE');
      setScope('SCHOOL');
    }

    setFormError(null);
    emailOtp.reset();
    setLookupQuery('');
    setLookupType('ALL');
    setLookupResults([]);
    setLookupError(null);
    setLookupOpen(false);
    setSelectedCandidate(null);

    if (initialCandidate) {
      setSelectedCandidate(initialCandidate);
      setFullName(initialCandidate.fullName);
      setEmail(initialCandidate.email ?? '');
      if (schools.some((s) => s.id === initialCandidate.schoolId)) {
        setSchoolId(initialCandidate.schoolId);
        const matchCampuses = campuses.filter((c) => c.schoolId === initialCandidate.schoolId);
        if (initialCandidate.campusId && matchCampuses.some((c) => c.id === initialCandidate.campusId)) {
          setCampusId(initialCandidate.campusId);
        } else {
          setCampusId(matchCampuses[0]?.id ?? '');
        }
      }
      setAccessMode('SCHOOL_MEMBER');
      setScope(isCampus ? 'CAMPUS' : initialCandidate.suggestedScope);
      setRoleKey(initialCandidate.suggestedRoleKey);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, callerScope, activeOrganizationId, activeSchoolId, activeCampusId, initialCandidate]);

  useEffect(() => {
    if (!open || !lookupOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (lookupRef.current && !lookupRef.current.contains(e.target as Node)) {
        setLookupOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [open, lookupOpen]);

  useEffect(() => {
    if (!open || !lookupOpen) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLookupLoading(true);
      setLookupError(null);
      try {
        const params = new URLSearchParams();
        if (lookupQuery.trim()) params.set('search', lookupQuery.trim());
        params.set('type', lookupType);
        params.set('limit', '12');
        const res = await apiFetch<{ items: UserLookupCandidate[] }>(
          `/directory/candidates?${params.toString()}`
        );
        if (!cancelled) setLookupResults(res.items ?? []);
      } catch (err) {
        if (!cancelled) {
          setLookupResults([]);
          setLookupError(err instanceof Error ? err.message : 'Unable to search directory.');
        }
      } finally {
        if (!cancelled) setLookupLoading(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, lookupOpen, lookupQuery, lookupType]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  const schoolCampuses = useMemo(
    () => campuses.filter((c) => c.schoolId === schoolId),
    [campuses, schoolId]
  );

  const selectedSchool = useMemo(
    () => schools.find((s) => s.id === schoolId) ?? null,
    [schools, schoolId]
  );

  const selectedCampus = useMemo(
    () => campuses.find((c) => c.id === campusId) ?? null,
    [campuses, campusId]
  );

  const availableRoles = useMemo(
    () =>
      roles.filter((r) => {
        if (r.key === 'platform_admin') return false;
        if (!isPlatform && !isOrganization && r.key === 'organization_admin') return false;
        if (isCampus && r.scopeDefault !== 'CAMPUS') return false;
        if (r.organizationId && selectedSchool && r.organizationId !== selectedSchool.organizationId) return false;
        return r.scopeDefault === scope;
      }),
    [roles, selectedSchool, scope, isPlatform, isOrganization, isCampus]
  );

  const selectedRole = useMemo(
    () => availableRoles.find((r) => r.key === roleKey) ?? null,
    [availableRoles, roleKey]
  );

  useEffect(() => {
    if (!availableRoles.length) {
      setRoleKey('');
      return;
    }
    const preferredKey =
      selectedCandidate?.suggestedRoleKey ??
      (scope === 'SCHOOL' ? 'school_admin' : 'teacher');
    setRoleKey((prev) =>
      availableRoles.some((r) => r.key === prev)
        ? prev
        : availableRoles.find((r) => r.key === preferredKey)?.key ??
          (selectedCandidate?.entityType === 'GUARDIAN'
            ? availableRoles.find((r) => /parent|guardian/i.test(r.key))?.key ??
              availableRoles.find((r) => r.key === 'user')?.key
            : undefined) ??
          availableRoles[0].key
    );
  }, [availableRoles, scope, selectedCandidate]);

  const passwordRules = useMemo(
    () => [
      { id: 'len', label: '10+ characters', met: password.length >= 10 },
      { id: 'upper', label: 'Uppercase letter', met: /[A-Z]/.test(password) },
      { id: 'lower', label: 'Lowercase letter', met: /[a-z]/.test(password) },
      { id: 'num', label: 'Number', met: /[0-9]/.test(password) },
    ],
    [password]
  );

  const allPasswordRulesMet = useMemo(
    () => passwordRules.every((rule) => rule.met),
    [passwordRules]
  );

  const canAssignOrgAdmin = isPlatform || isOrganization;
  const canLeaveUnassigned = isPlatform;
  const canPickSchool = (isPlatform || isOrganization) && schools.length > 1;
  const canPickScope = !isCampus;
  const canPickBranch = !isCampus || schoolCampuses.length > 1;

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

  const handleSelectCandidate = (candidate: UserLookupCandidate) => {
    setSelectedCandidate(candidate);
    setFullName(candidate.fullName);
    setEmail(candidate.email ?? '');
    emailOtp.reset();
    setFormError(null);
    setLookupOpen(false);
    setLookupQuery('');

    if (schools.some((s) => s.id === candidate.schoolId)) {
      setSchoolId(candidate.schoolId);
      const matchCampuses = campuses.filter((c) => c.schoolId === candidate.schoolId);
      if (candidate.campusId && matchCampuses.some((c) => c.id === candidate.campusId)) {
        setCampusId(candidate.campusId);
      } else {
        setCampusId(matchCampuses[0]?.id ?? '');
      }
      setAccessMode('SCHOOL_MEMBER');
    }

    const targetScope: 'SCHOOL' | 'CAMPUS' = isCampus ? 'CAMPUS' : candidate.suggestedScope;
    setScope(targetScope);
    if (candidate.entityType === 'GUARDIAN') {
      const parentRole = roles.find(
        (r) => /parent|guardian/i.test(r.key) && r.scopeDefault === targetScope
      );
      setRoleKey(parentRole?.key ?? 'user');
    } else if (candidate.entityType === 'STUDENT') {
      setRoleKey('student');
    } else {
      setRoleKey(candidate.suggestedRoleKey);
    }
  };

  const handleClearCandidate = () => {
    setSelectedCandidate(null);
    setLookupQuery('');
    setFormError(null);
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
      setFormError('Please verify the email address before continuing.');
      return;
    }
    if (password.length < 10) {
      setFormError('Temporary password must be at least 10 characters.');
      return;
    }
    if (!/[A-Z]/.test(password)) {
      setFormError('Temporary password must include an uppercase letter.');
      return;
    }
    if (!/[a-z]/.test(password)) {
      setFormError('Temporary password must include a lowercase letter.');
      return;
    }
    if (!/[0-9]/.test(password)) {
      setFormError('Temporary password must include a number.');
      return;
    }

    if (accessMode === 'ORG_ADMIN' && !organizationId) {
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
      const res = await apiFetch<{
        user: PlatformUserSummary;
        emailDelivery?: { sent: boolean; reason?: 'not_configured' | 'send_failed' };
      }>('/users', {
        method: 'POST',
        body: JSON.stringify({
          fullName: trimmedName,
          email: trimmedEmail,
          password,
          status,
          ...(emailOtp.verificationToken
            ? { emailVerificationToken: emailOtp.verificationToken }
            : {}),
          ...(accessMode === 'ORG_ADMIN' && organizationId ? { organizationId } : {}),
          ...(accessMode === 'SCHOOL_MEMBER' && schoolId && roleKey
            ? {
                schoolId,
                scope,
                roleKey,
                ...(scope === 'CAMPUS' && campusId ? { campusIds: [campusId] } : {}),
              }
            : {}),
          ...(selectedCandidate && !selectedCandidate.alreadyHasAccount
            ? {
                sourceEntityType: selectedCandidate.entityType,
                sourceEntityId: selectedCandidate.id,
              }
            : {}),
        }),
      });
      const userLabel = res.user.userCode
        ? `${res.user.fullName} (${res.user.userCode})`
        : res.user.fullName;
      if (res.emailDelivery?.sent) {
        notify('success', `User ${userLabel} created and credentials emailed.`);
      } else if (res.emailDelivery?.reason === 'not_configured') {
        notify(
          'success',
          `User ${userLabel} created. Email service is not configured — share the temporary password securely.`
        );
      } else {
        notify(
          'success',
          `User ${userLabel} created, but the welcome email could not be sent. Share the temporary password securely.`
        );
      }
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

  const subtitle = isCampus
    ? `Add a branch-scoped user to ${selectedCampus?.name ?? 'your branch'}.`
    : isSchool
      ? `Add a user and assign roles within ${selectedSchool?.name ?? 'your school'}.`
      : isOrganization
        ? 'Create an account and assign access inside your organization.'
        : 'Create an account and optionally assign initial access.';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-950/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-user-modal-title"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 sm:px-7 py-4 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229] flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
              <UserPlus className="w-4.5 h-4.5 text-white" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="add-user-modal-title"
                className="font-display text-base sm:text-lg font-semibold text-white truncate"
              >
                Add user
              </h2>
              <p className="text-xs text-emerald-100/90 truncate">{subtitle}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              aria-label="Close modal"
              className="w-9 h-9 -mr-1 inline-flex items-center justify-center rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors focus-visible:outline-2 focus-visible:outline-white shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 overflow-y-auto px-6 sm:px-7 py-5 space-y-4">
            {formError && (
              <div
                role="alert"
                className="px-3.5 py-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300"
              >
                {formError}
              </div>
            )}

            {/* Quick-Find Existing Staff / Student / Parent-Guardian */}
            <div
              ref={lookupRef}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3.5 sm:p-4 space-y-2.5 relative"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Find existing person
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Search staff, students, or parents/guardians to pre-fill and link their account.
                  </p>
                </div>
                <div
                  role="tablist"
                  aria-label="Filter person type"
                  className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800/80"
                >
                  {(
                    [
                      { key: 'ALL', label: 'All' },
                      { key: 'STAFF', label: 'Staff' },
                      { key: 'STUDENT', label: 'Student' },
                      { key: 'GUARDIAN', label: 'Guardian' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={lookupType === tab.key}
                      onClick={() => {
                        setLookupType(tab.key);
                        setLookupOpen(true);
                      }}
                      className={`h-6.5 px-2.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        lookupType === tab.key
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {selectedCandidate ? (
                <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-white dark:bg-slate-900 border border-[#228B22]/35 dark:border-[#4ade80]/30">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-[#228B22]/10 dark:bg-[#4ade80]/15 text-[#1B6E1B] dark:text-[#4ade80] flex items-center justify-center shrink-0">
                      {selectedCandidate.entityType === 'STAFF' ? (
                        <Briefcase className="w-4 h-4" />
                      ) : selectedCandidate.entityType === 'STUDENT' ? (
                        <GraduationCap className="w-4 h-4" />
                      ) : (
                        <Users className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {selectedCandidate.fullName}
                        </p>
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-[#1B6E1B] dark:text-[#4ade80]">
                          {selectedCandidate.entityType === 'GUARDIAN'
                            ? 'Parent / Guardian'
                            : selectedCandidate.entityType === 'STAFF'
                              ? 'Staff'
                              : 'Student'}
                        </span>
                        {selectedCandidate.code && (
                          <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                            {selectedCandidate.code}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {selectedCandidate.subtitle}
                        {!selectedCandidate.email
                          ? ' · Add an email address below to finish account setup'
                          : ' · Will be linked on create'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleClearCandidate}
                    className="h-7 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    Change
                  </button>
                </div>
              ) : (
                <div className="relative">
                  <Search
                    className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="add-user-directory-search"
                    type="text"
                    value={lookupQuery}
                    onFocus={() => setLookupOpen(true)}
                    onChange={(e) => {
                      setLookupQuery(e.target.value);
                      setLookupOpen(true);
                    }}
                    placeholder="Search by name, admission #, staff #, email, or phone…"
                    className="w-full h-9.5 pl-9 pr-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                    aria-label="Search existing staff, students, or parents/guardians"
                  />
                  {lookupLoading && (
                    <Loader2 className="w-3.5 h-3.5 text-slate-400 animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
                  )}
                  {!lookupLoading && lookupQuery && (
                    <button
                      type="button"
                      onClick={() => setLookupQuery('')}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {lookupOpen && (
                    <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl overflow-hidden max-h-64 overflow-y-auto">
                      {lookupError ? (
                        <p className="px-4 py-3 text-xs text-red-600 dark:text-red-400">
                          {lookupError}
                        </p>
                      ) : lookupLoading && lookupResults.length === 0 ? (
                        <p className="px-4 py-5 text-xs text-slate-500 dark:text-slate-400 text-center">
                          Searching directory…
                        </p>
                      ) : lookupResults.length === 0 ? (
                        <p className="px-4 py-5 text-xs text-slate-500 dark:text-slate-400 text-center">
                          No matching staff, students, or guardians found. You can still enter details manually below.
                        </p>
                      ) : (
                        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                          {lookupResults.map((cand) => {
                            const disabled = cand.alreadyHasAccount;
                            return (
                              <li key={`${cand.entityType}-${cand.id}`}>
                                <button
                                  type="button"
                                  disabled={disabled}
                                  onClick={() => handleSelectCandidate(cand)}
                                  className="w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/70 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                                      {cand.entityType === 'STAFF' ? (
                                        <Briefcase className="w-3.5 h-3.5" />
                                      ) : cand.entityType === 'STUDENT' ? (
                                        <GraduationCap className="w-3.5 h-3.5" />
                                      ) : (
                                        <Users className="w-3.5 h-3.5" />
                                      )}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                          {cand.fullName}
                                        </span>
                                        <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                          ·{' '}
                                          {cand.entityType === 'GUARDIAN'
                                            ? 'Guardian'
                                            : cand.entityType === 'STAFF'
                                              ? 'Staff'
                                              : 'Student'}
                                        </span>
                                        {cand.code && (
                                          <span className="font-mono text-[10px] text-slate-400">
                                            {cand.code}
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                        {cand.subtitle}
                                        {cand.email ? ` · ${cand.email}` : cand.phone ? ` · ${cand.phone}` : ''}
                                      </p>
                                    </div>
                                  </div>
                                  {disabled ? (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                                      <CheckCircle2 className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80]" />
                                      Has account
                                    </span>
                                  ) : (
                                    <span className="text-[11px] font-semibold text-[#1B6E1B] dark:text-[#4ade80] whitespace-nowrap shrink-0">
                                      Select
                                    </span>
                                  )}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-0 lg:divide-x lg:divide-slate-200/80 dark:lg:divide-slate-800">
              {/* Left Column: Account Identity */}
              <div className="lg:col-span-6 lg:pr-7 space-y-4">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Account identity
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Personal details, sign-in credentials, and account status.
                  </p>
                </div>

                <div>
                  <FormFieldLabel htmlFor="add-user-name" label="Full name" required />
                  <input
                    id="add-user-name"
                    type="text"
                    required
                    aria-required="true"
                    disabled={Boolean(selectedCandidate)}
                    autoFocus={!selectedCandidate}
                    placeholder="Jane Wanjiku"
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25 disabled:bg-slate-50 dark:disabled:bg-slate-900/70 disabled:text-slate-600 dark:disabled:text-slate-300 disabled:border-slate-200 dark:disabled:border-slate-800 disabled:cursor-not-allowed"
                  />
                  {selectedCandidate && (
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Synced from the linked person record. Click Change above to edit manually.
                    </p>
                  )}
                </div>

                <div>
                  <VerifiedContactField
                    id="add-user-email"
                    label="Email address"
                    type="email"
                    value={email}
                    placeholder="jane@school.ac.ke"
                    maxLength={255}
                    required
                    inputDisabled={Boolean(selectedCandidate && (selectedCandidate.email ?? '').trim())}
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
                    otpPanelClassName="max-w-xs"
                    onChange={(val) => {
                      emailOtp.handleValueChange(val);
                      setEmail(val);
                      if (formError) setFormError(null);
                    }}
                    onSendOtp={emailOtp.sendOtp}
                    onOtpChange={emailOtp.setOtp}
                    onConfirmOtp={emailOtp.confirmOtp}
                  />
                  {selectedCandidate && (
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {(selectedCandidate.email ?? '').trim()
                        ? 'Synced from the linked person record. Click Change above to edit manually.'
                        : 'No email is on file for this linked record — enter an email address for sign-in.'}
                    </p>
                  )}
                </div>

                <div>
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
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap shrink-0"
                    >
                      <KeyRound className="w-3 h-3" aria-hidden="true" />
                      <span>Generate</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1 min-w-0">
                      <input
                        id="add-user-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={10}
                        aria-required="true"
                        placeholder="Minimum 10 characters"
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
                  <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    The user will be required to change this temporary password on their first sign-in.
                  </p>
                </div>
              </div>

              {/* Right Column: Initial Access */}
              <div className="lg:col-span-6 lg:pl-7 pt-5 border-t border-slate-200/80 dark:border-slate-800 lg:pt-0 lg:border-t-0 space-y-4">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Initial access
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {isCampus
                      ? 'New users inherit your assigned branch scope automatically.'
                      : isSchool
                        ? 'Assign school-wide or branch-scoped access within your school.'
                        : 'Assign organization or school access immediately.'}
                  </p>
                </div>

                {(canAssignOrgAdmin || canLeaveUnassigned) && (
                  <div
                    role="group"
                    aria-label="Initial access assignment type"
                    className={`grid gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 ${
                      canLeaveUnassigned ? 'grid-cols-3' : 'grid-cols-2'
                    }`}
                  >
                    {canLeaveUnassigned && (
                      <button
                        type="button"
                        onClick={() => setAccessMode('NONE')}
                        className={`h-8 px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22] ${
                          accessMode === 'NONE'
                            ? 'bg-white dark:bg-slate-900 text-[#1B6E1B] dark:text-[#4ade80] shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        None yet
                      </button>
                    )}
                    {canAssignOrgAdmin && (
                      <button
                        type="button"
                        disabled={organizations.length === 0}
                        onClick={() => setAccessMode('ORG_ADMIN')}
                        className={`h-8 px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-[#228B22] ${
                          accessMode === 'ORG_ADMIN'
                            ? 'bg-white dark:bg-slate-900 text-[#1B6E1B] dark:text-[#4ade80] shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        Org admin
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={schools.length === 0}
                      onClick={() => setAccessMode('SCHOOL_MEMBER')}
                      className={`h-8 px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-[#228B22] ${
                        accessMode === 'SCHOOL_MEMBER'
                          ? 'bg-white dark:bg-slate-900 text-[#1B6E1B] dark:text-[#4ade80] shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      School member
                    </button>
                  </div>
                )}

                {accessMode === 'NONE' && (
                  <div className="pt-4 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    The account will be created without an organization or school membership. You can assign roles and scopes anytime from the user profile modal.
                  </div>
                )}

                {accessMode === 'ORG_ADMIN' && organizations.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <FormFieldLabel htmlFor="add-user-org" label="Organization" required />
                    <select
                      id="add-user-org"
                      required
                      aria-required="true"
                      disabled={!isPlatform && organizations.length <= 1}
                      value={organizationId}
                      onChange={(e) => setOrganizationId(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-950/60 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                    >
                      {organizations.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      Grants Organization Administrator access across all schools and branches inside this organization.
                    </p>
                  </div>
                )}

                {accessMode === 'SCHOOL_MEMBER' && schools.length > 0 && (
                    <div className="space-y-4 pt-1">
                      {canPickSchool ? (
                        <div>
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
                              const t = organizations.find((item) => item.id === s.organizationId);
                              return (
                                <option key={s.id} value={s.id}>
                                  {isPlatform && t ? `${s.name} (${t.name})` : s.name}
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      ) : (
                        <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80">
                          <Building2
                            className="w-4 h-4 text-[#1B6E1B] dark:text-[#4ade80] shrink-0"
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              Assigned school
                            </p>
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {selectedSchool?.name ?? 'Active school'}
                              {selectedSchool?.code ? (
                                <span className="ml-1.5 font-mono font-normal text-slate-500 dark:text-slate-400">
                                  {selectedSchool.code}
                                </span>
                              ) : null}
                            </p>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <FormFieldLabel htmlFor="add-user-scope" label="Scope" required />
                          <select
                            id="add-user-scope"
                            required
                            aria-required="true"
                            disabled={!canPickScope}
                            value={scope}
                            onChange={(e) => setScope(e.target.value as 'SCHOOL' | 'CAMPUS')}
                            className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-950/60 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                          >
                            {!isCampus && <option value="SCHOOL">School-wide</option>}
                            <option value="CAMPUS">Branch-scoped</option>
                          </select>
                        </div>

                        <div>
                          <FormFieldLabel htmlFor="add-user-role" label="Role" required />
                          <select
                            id="add-user-role"
                            required
                            aria-required="true"
                            disabled={availableRoles.length === 0}
                            value={roleKey}
                            onChange={(e) => setRoleKey(e.target.value)}
                            className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-950/60 disabled:text-slate-400 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                          >
                            {availableRoles.length === 0 ? (
                              <option value="">No roles for this scope</option>
                            ) : (
                              availableRoles.map((r) => (
                                <option key={r.id} value={r.key}>
                                  {r.name}
                                </option>
                              ))
                            )}
                          </select>
                        </div>
                      </div>

                      {scope === 'CAMPUS' &&
                        (canPickBranch ? (
                          <div>
                            <FormFieldLabel htmlFor="add-user-branch" label="Branch" required />
                            <select
                              id="add-user-branch"
                              required
                              aria-required="true"
                              disabled={schoolCampuses.length === 0}
                              value={campusId}
                              onChange={(e) => setCampusId(e.target.value)}
                              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-950/60 disabled:text-slate-400 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                            >
                              {schoolCampuses.length === 0 ? (
                                <option value="">No branches available</option>
                              ) : (
                                schoolCampuses.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))
                              )}
                            </select>
                          </div>
                        ) : (
                          <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80">
                            <GitBranch
                              className="w-4 h-4 text-[#1B6E1B] dark:text-[#4ade80] shrink-0"
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Assigned branch
                              </p>
                              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {selectedCampus?.name ?? 'Active branch'}
                              </p>
                            </div>
                          </div>
                        ))}

                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        Showing {scope === 'SCHOOL' ? 'school-wide' : 'branch-scoped'} roles only.
                        {selectedRole?.description ? ` ${selectedRole.description}` : ''}
                      </p>
                    </div>
                  )}
              </div>
            </div>
          </div>

          <div className="px-6 sm:px-7 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="h-9 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                submitting ||
                !allPasswordRulesMet ||
                (verificationPolicy.requireEmail && !emailOtp.verified) ||
                (accessMode === 'SCHOOL_MEMBER' && !roleKey)
              }
              className="h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-60 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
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
