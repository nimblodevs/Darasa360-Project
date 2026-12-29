import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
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
  ShieldCheck,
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
import type {
  AdminRoleScope,
  UserCampusRef,
  UserOrganizationRef,
  UserSchoolRef,
} from '../components/AddUserModal.tsx';
import { AppShell } from '../components/AppShell.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { VerifiedContactField } from '../components/VerifiedContactField.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import {
  useContactOtpVerification,
  useContactVerificationPolicy,
} from '../lib/useContactVerification.ts';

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
  while (chars.length < targetLen) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const j = arr[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export function AddUserPage() {
  const { activeContext } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();
  const verificationPolicy = useContactVerificationPolicy();

  const [loadingMeta, setLoadingMeta] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [callerScope, setCallerScope] = useState<AdminRoleScope>('SCHOOL');
  const [organizations, setOrganizations] = useState<UserOrganizationRef[]>([]);
  const [schools, setSchools] = useState<UserSchoolRef[]>([]);
  const [campuses, setCampuses] = useState<UserCampusRef[]>([]);
  const [roles, setRoles] = useState<PlatformRoleItem[]>([]);

  // Form state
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
  const [roleKey, setRoleKey] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Directory candidate search (Staff, Students, Parents/Guardians)
  const [lookupType, setLookupType] = useState<'ALL' | UserLookupEntityType>('ALL');
  const [lookupQuery, setLookupQuery] = useState('');
  const [lookupResults, setLookupResults] = useState<UserLookupCandidate[]>([]);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupOpen, setLookupOpen] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [selectedCandidate, setSelectedCandidate] = useState<UserLookupCandidate | null>(null);
  const lookupRef = useRef<HTMLDivElement | null>(null);

  const isPlatform = callerScope === 'PLATFORM';
  const isOrganization = callerScope === 'ORGANIZATION';
  const isSchool = callerScope === 'SCHOOL';
  const isCampus = callerScope === 'CAMPUS';

  const emailOtp = useContactOtpVerification({
    kind: 'email',
    value: email,
    contextLabel: fullName.trim() || undefined,
    enabled: true,
    onNotify: notify,
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingMeta(true);
      setMetaError(null);
      try {
        const res = await apiFetch<{
          callerScope: AdminRoleScope;
          organizations: UserOrganizationRef[];
          schools: UserSchoolRef[];
          campuses: UserCampusRef[];
          roles: PlatformRoleItem[];
        }>('/users');
        if (cancelled) return;
        const orgs = res.organizations ?? [];
        const schs = res.schools ?? [];
        const cmps = res.campuses ?? [];
        setCallerScope(res.callerScope);
        setOrganizations(orgs);
        setSchools(schs);
        setCampuses(cmps);
        setRoles(res.roles ?? []);

        const defaultOrgId =
          (activeContext?.organizationId && orgs.some((o) => o.id === activeContext.organizationId)
            ? activeContext.organizationId
            : orgs[0]?.id) ?? '';
        const defaultSchoolId =
          (activeContext?.schoolId && schs.some((s) => s.id === activeContext.schoolId)
            ? activeContext.schoolId
            : schs[0]?.id) ?? '';
        const schoolCmp = cmps.filter((c) => c.schoolId === defaultSchoolId);
        const defaultCampusId =
          (activeContext?.campusId && schoolCmp.some((c) => c.id === activeContext.campusId)
            ? activeContext.campusId
            : schoolCmp[0]?.id) ?? '';

        setOrganizationId(defaultOrgId);
        setSchoolId(defaultSchoolId);
        setCampusId(defaultCampusId);

        if (res.callerScope === 'CAMPUS') {
          setAccessMode('SCHOOL_MEMBER');
          setScope('CAMPUS');
        } else if (res.callerScope === 'SCHOOL') {
          setAccessMode('SCHOOL_MEMBER');
          setScope('SCHOOL');
        } else if (res.callerScope === 'ORGANIZATION') {
          setAccessMode(defaultSchoolId ? 'SCHOOL_MEMBER' : 'ORG_ADMIN');
          setScope('SCHOOL');
        } else {
          setAccessMode(defaultSchoolId ? 'SCHOOL_MEMBER' : 'NONE');
          setScope('SCHOOL');
        }
      } catch (err) {
        if (!cancelled) {
          setMetaError(err instanceof Error ? err.message : 'Unable to load workspace directory.');
        }
      } finally {
        if (!cancelled) setLoadingMeta(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeContext?.organizationId, activeContext?.schoolId, activeContext?.campusId]);

  useEffect(() => {
    if (!lookupOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (lookupRef.current && !lookupRef.current.contains(e.target as Node)) {
        setLookupOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [lookupOpen]);

  useEffect(() => {
    if (!lookupOpen) return;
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
  }, [lookupOpen, lookupQuery, lookupType]);

  const schoolCampuses = useMemo(
    () => campuses.filter((c) => c.schoolId === schoolId),
    [campuses, schoolId]
  );

  const selectedSchool = useMemo(
    () => schools.find((s) => s.id === schoolId) ?? null,
    [schools, schoolId]
  );

  const selectedOrganization = useMemo(
    () => organizations.find((o) => o.id === organizationId) ?? null,
    [organizations, organizationId]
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
        if (r.organizationId && selectedSchool && r.organizationId !== selectedSchool.organizationId) {
          return false;
        }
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
      selectedCandidate?.suggestedRoleKey ?? (scope === 'SCHOOL' ? 'school_admin' : 'teacher');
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

  const allPasswordRulesMet = passwordRules.every((r) => r.met);
  const canAssignOrgAdmin = isPlatform || isOrganization;
  const canLeaveUnassigned = isPlatform;
  const canPickSchool = (isPlatform || isOrganization) && schools.length > 1;
  const canPickScope = !isCampus;
  const canPickBranch = !isCampus || schoolCampuses.length > 1;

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
      setFormError('Please verify the email address before continuing.');
      return;
    }
    if (!allPasswordRulesMet) {
      setFormError('Temporary password must meet all password requirements.');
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
      const label = res.user.userCode
        ? `${res.user.fullName} (${res.user.userCode})`
        : res.user.fullName;
      notify(
        'success',
        res.emailDelivery?.sent
          ? `User ${label} created and credentials emailed.`
          : `User ${label} created. Share the temporary password securely.`
      );
      navigate(`/app/users/${encodeURIComponent(res.user.id)}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create user account.';
      setFormError(msg);
      notify('error', msg);
    } finally {
      setSubmitting(false);
    }
  };

  const initials = useMemo(() => {
    const parts = fullName.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'NU';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }, [fullName]);

  return (
    <AppShell
      title="Add User"
      breadcrumb="Users / Add User"
      actions={
        <button
          type="button"
          onClick={() => navigate('/app/users/list')}
          className="h-9 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Users list</span>
        </button>
      }
    >
      {loadingMeta ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-14 text-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#228B22] mx-auto mb-2" />
          <p className="text-sm text-slate-500 dark:text-slate-400">Preparing account form…</p>
        </div>
      ) : metaError ? (
        <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-8 text-center text-sm text-red-700 dark:text-red-300">
          {metaError}
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Hero banner */}
          <section className="rounded-xl bg-[#1B6E1B] dark:bg-[#143d1d] px-6 py-5 text-white flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                <UserPlus className="w-5 h-5 text-white" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-lg font-semibold tracking-tight text-white">
                  Create a new user account
                </h2>
                <p className="text-xs sm:text-sm text-emerald-100/90 mt-0.5">
                  Find an existing staff member, student, or guardian — or enter credentials manually.
                </p>
              </div>
            </div>
            <div className="text-right hidden sm:block">
              <p className="text-[11px] uppercase tracking-wide text-emerald-100/75">Access scope</p>
              <p className="text-xs font-semibold text-white mt-0.5">
                {isPlatform
                  ? 'Platform Administrator'
                  : isOrganization
                    ? 'Organization Administrator'
                    : isSchool
                      ? 'School Administrator'
                      : 'Branch Administrator'}
              </p>
            </div>
          </section>

          {formError && (
            <div
              role="alert"
              className="px-4 py-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300"
            >
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Main Column */}
            <div className="lg:col-span-8 space-y-6">
              {/* Quick-find existing person */}
              <div
                ref={lookupRef}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-3.5 relative"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Link existing person
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Optional — search staff, students, or parents/guardians to pre-fill and connect this login.
                    </p>
                  </div>
                  <div
                    role="tablist"
                    aria-label="Filter person type"
                    className="inline-flex items-center gap-0.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80"
                  >
                    {(
                      [
                        { key: 'ALL', label: 'All' },
                        { key: 'STAFF', label: 'Staff' },
                        { key: 'STUDENT', label: 'Student' },
                        { key: 'GUARDIAN', label: 'Guardian' },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.key}
                        type="button"
                        role="tab"
                        aria-selected={lookupType === t.key}
                        onClick={() => {
                          setLookupType(t.key);
                          setLookupOpen(true);
                        }}
                        className={`h-7 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          lookupType === t.key
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                {selectedCandidate ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-[#228B22]/35 dark:border-[#4ade80]/30">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-[#228B22]/10 dark:bg-[#4ade80]/15 text-[#1B6E1B] dark:text-[#4ade80] flex items-center justify-center shrink-0">
                        {selectedCandidate.entityType === 'STAFF' ? (
                          <Briefcase className="w-4 h-4" />
                        ) : selectedCandidate.entityType === 'STUDENT' ? (
                          <GraduationCap className="w-4 h-4" />
                        ) : (
                          <Users className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {selectedCandidate.fullName}
                          </span>
                          <span className="text-[11px] font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                            {selectedCandidate.entityType === 'GUARDIAN'
                              ? 'Parent / Guardian'
                              : selectedCandidate.entityType === 'STAFF'
                                ? 'Staff'
                                : 'Student'}
                          </span>
                          {selectedCandidate.code && (
                            <span className="font-mono text-[11px] text-slate-500">
                              {selectedCandidate.code}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {selectedCandidate.subtitle}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedCandidate(null)}
                      className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Change
                    </button>
                  </div>
                ) : (
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={lookupQuery}
                      onFocus={() => setLookupOpen(true)}
                      onChange={(e) => {
                        setLookupQuery(e.target.value);
                        setLookupOpen(true);
                      }}
                      placeholder="Search by name, admission #, staff #, email, or phone…"
                      className="w-full h-10 pl-9 pr-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-950 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                    />
                    {lookupLoading && (
                      <Loader2 className="w-4 h-4 text-slate-400 animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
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
                      <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl overflow-hidden max-h-72 overflow-y-auto">
                        {lookupError ? (
                          <p className="px-4 py-3 text-xs text-red-600 dark:text-red-400">{lookupError}</p>
                        ) : lookupLoading && lookupResults.length === 0 ? (
                          <p className="px-4 py-6 text-xs text-slate-500 text-center">Searching directory…</p>
                        ) : lookupResults.length === 0 ? (
                          <p className="px-4 py-6 text-xs text-slate-500 text-center">
                            No matching staff, students, or guardians found.
                          </p>
                        ) : (
                          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                            {lookupResults.map((cand) => (
                              <li key={`${cand.entityType}-${cand.id}`}>
                                <button
                                  type="button"
                                  disabled={cand.alreadyHasAccount}
                                  onClick={() => handleSelectCandidate(cand)}
                                  className="w-full text-left px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/70 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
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
                                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                        {cand.fullName}{' '}
                                        <span className="font-normal text-slate-500">
                                          · {cand.entityType === 'GUARDIAN' ? 'Guardian' : cand.entityType === 'STAFF' ? 'Staff' : 'Student'}
                                        </span>
                                      </p>
                                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                        {cand.subtitle}
                                        {cand.email ? ` · ${cand.email}` : cand.phone ? ` · ${cand.phone}` : ''}
                                      </p>
                                    </div>
                                  </div>
                                  {cand.alreadyHasAccount ? (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 whitespace-nowrap shrink-0">
                                      <CheckCircle2 className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80]" />
                                      Has account
                                    </span>
                                  ) : (
                                    <span className="text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80] whitespace-nowrap shrink-0">
                                      Select
                                    </span>
                                  )}
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Account Identity */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Account identity &amp; credentials
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Sign-in details and initial temporary password.
                  </p>
                </div>
                <div className="p-6 space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <FormFieldLabel htmlFor="new-user-name" label="Full name" required />
                      <input
                        id="new-user-name"
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Jane Wanjiku"
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                      />
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="new-user-status" label="Account status" required />
                      <select
                        id="new-user-status"
                        value={status}
                        onChange={(e) => setStatus(e.target.value as RecordStatus)}
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                      >
                        <option value="ACTIVE">Active</option>
                        <option value="INACTIVE">Inactive</option>
                        <option value="SUSPENDED">Suspended</option>
                      </select>
                    </div>
                  </div>

                  <VerifiedContactField
                    id="new-user-email"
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
                    otpPanelClassName="max-w-xs"
                    onChange={(val) => {
                      emailOtp.handleValueChange(val);
                      setEmail(val);
                    }}
                    onSendOtp={emailOtp.sendOtp}
                    onOtpChange={emailOtp.setOtp}
                    onConfirmOtp={emailOtp.confirmOtp}
                  />

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <FormFieldLabel
                        htmlFor="new-user-password"
                        label="Temporary password"
                        required
                        className="mb-0"
                      />
                      <button
                        type="button"
                        onClick={handleGeneratePassword}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>Generate strong password</span>
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <input
                          id="new-user-password"
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={10}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Minimum 10 characters"
                          className="w-full h-10 pl-3 pr-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 placeholder:font-sans focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((p) => !p)}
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
                          className="h-10 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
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
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                      {passwordRules.map((r) => (
                        <div
                          key={r.id}
                          className={`inline-flex items-center gap-1.5 text-[11px] ${
                            r.met
                              ? 'text-[#1B6E1B] dark:text-[#4ade80] font-medium'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>{r.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Workspace Access */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Initial workspace access
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Choose where this user can sign in and what role they receive immediately.
                    </p>
                  </div>
                  {(canAssignOrgAdmin || canLeaveUnassigned) && (
                    <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
                      {canLeaveUnassigned && (
                        <button
                          type="button"
                          onClick={() => setAccessMode('NONE')}
                          className={`h-7.5 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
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
                          className={`h-7.5 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-45 ${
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
                        className={`h-7.5 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-45 ${
                          accessMode === 'SCHOOL_MEMBER'
                            ? 'bg-white dark:bg-slate-900 text-[#1B6E1B] dark:text-[#4ade80] shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        School member
                      </button>
                    </div>
                  )}
                </div>

                <div className="p-6">
                  {accessMode === 'NONE' && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      The user will be created without an organization or school membership. You can assign roles and scopes anytime from their user detail page.
                    </p>
                  )}

                  {accessMode === 'ORG_ADMIN' && (
                    <div className="max-w-md space-y-2">
                      <FormFieldLabel htmlFor="new-user-org" label="Organization" required />
                      <select
                        id="new-user-org"
                        value={organizationId}
                        disabled={!isPlatform && organizations.length <= 1}
                        onChange={(e) => setOrganizationId(e.target.value)}
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 disabled:bg-slate-50"
                      >
                        {organizations.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name}
                          </option>
                        ))}
                      </select>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Grants Organization Administrator access across all schools and branches inside this organization.
                      </p>
                    </div>
                  )}

                  {accessMode === 'SCHOOL_MEMBER' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="sm:col-span-2">
                        <FormFieldLabel htmlFor="new-user-school" label="School" required />
                        {canPickSchool ? (
                          <select
                            id="new-user-school"
                            value={schoolId}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              setSchoolId(nextId);
                              setCampusId(campuses.find((c) => c.schoolId === nextId)?.id ?? '');
                            }}
                            className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                          >
                            {schools.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name} ({s.code})
                              </option>
                            ))}
                          </select>
                        ) : (
                          <div className="h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 flex items-center gap-2 text-sm text-slate-800 dark:text-slate-200">
                            <Building2 className="w-4 h-4 text-[#1B6E1B] dark:text-[#4ade80]" />
                            <span className="truncate">{selectedSchool?.name ?? 'Assigned school'}</span>
                          </div>
                        )}
                      </div>

                      <div>
                        <FormFieldLabel htmlFor="new-user-scope" label="Scope" required />
                        <select
                          id="new-user-scope"
                          value={scope}
                          disabled={!canPickScope}
                          onChange={(e) => setScope(e.target.value as 'SCHOOL' | 'CAMPUS')}
                          className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 disabled:bg-slate-50"
                        >
                          {!isCampus && <option value="SCHOOL">School-wide</option>}
                          <option value="CAMPUS">Branch-scoped</option>
                        </select>
                      </div>

                      <div>
                        <FormFieldLabel htmlFor="new-user-role" label="Role" required />
                        <select
                          id="new-user-role"
                          value={roleKey}
                          disabled={availableRoles.length === 0}
                          onChange={(e) => setRoleKey(e.target.value)}
                          className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 disabled:bg-slate-50"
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

                      {scope === 'CAMPUS' && (
                        <div className="sm:col-span-2">
                          <FormFieldLabel htmlFor="new-user-branch" label="Branch" required />
                          {canPickBranch ? (
                            <select
                              id="new-user-branch"
                              value={campusId}
                              onChange={(e) => setCampusId(e.target.value)}
                              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                            >
                              {schoolCampuses.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <div className="h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 flex items-center gap-2 text-sm text-slate-800 dark:text-slate-200">
                              <GitBranch className="w-4 h-4 text-[#1B6E1B] dark:text-[#4ade80]" />
                              <span>{selectedCampus?.name ?? 'Assigned branch'}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Sticky Live Summary Sidebar */}
            <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-6">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
                <div className="flex items-center gap-3.5">
                  <div className="w-12 h-12 rounded-xl bg-[#1B6E1B]/10 dark:bg-[#4ade80]/15 text-[#1B6E1B] dark:text-[#4ade80] font-display font-bold text-base flex items-center justify-center shrink-0">
                    {initials}
                  </div>
                  <div className="min-w-0">
                    <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {fullName.trim() || 'New User Account'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {email.trim() || 'Email address pending'}
                    </p>
                  </div>
                </div>

                <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <dt className="text-slate-500">Status</dt>
                    <dd className="font-semibold text-slate-900 dark:text-slate-100">{status}</dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <dt className="text-slate-500">Access</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 text-right truncate">
                      {accessMode === 'NONE'
                        ? 'Unassigned'
                        : accessMode === 'ORG_ADMIN'
                          ? selectedOrganization?.name ?? 'Org admin'
                          : selectedSchool?.name ?? 'School member'}
                    </dd>
                  </div>
                  {accessMode === 'SCHOOL_MEMBER' && (
                    <div className="py-2.5 flex items-center justify-between gap-2">
                      <dt className="text-slate-500">Role</dt>
                      <dd className="font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                        {selectedRole?.name ?? 'Select role'}
                      </dd>
                    </div>
                  )}
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <dt className="text-slate-500">Linked record</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100">
                      {selectedCandidate
                        ? selectedCandidate.entityType === 'GUARDIAN'
                          ? 'Parent / Guardian'
                          : selectedCandidate.entityType === 'STAFF'
                            ? 'Staff Profile'
                            : 'Student Record'
                        : 'Standalone'}
                    </dd>
                  </div>
                </dl>

                <div className="flex items-start gap-2.5 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed pt-1">
                  <ShieldCheck className="w-4 h-4 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                  <span>
                    The user will be required to change this temporary password immediately on first sign-in.
                  </span>
                </div>

                <div className="space-y-2 pt-2">
                  <button
                    type="submit"
                    disabled={
                      submitting ||
                      !allPasswordRulesMet ||
                      (verificationPolicy.requireEmail && !emailOtp.verified) ||
                      (accessMode === 'SCHOOL_MEMBER' && !roleKey)
                    }
                    className="w-full h-10 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-55 disabled:cursor-not-allowed transition-colors inline-flex items-center justify-center gap-1.5"
                  >
                    {submitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <UserPlus className="w-4 h-4" />
                    )}
                    <span>{submitting ? 'Creating user…' : 'Create user account'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/app/users/list')}
                    disabled={submitting}
                    className="w-full h-9 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </aside>
          </div>
        </form>
      )}
    </AppShell>
  );
}
