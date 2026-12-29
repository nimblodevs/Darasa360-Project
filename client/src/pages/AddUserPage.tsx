import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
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
  GuardianAccountSummary,
  GuardianDetail,
  PlatformRoleItem,
  PlatformUserSummary,
  RecordStatus,
  StaffWithAssignments,
  StudentWithGuardians,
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
import { FieldError } from '../components/FieldError.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { PAGE_HEADER_SECONDARY_BTN, PageHeader } from '../components/PageHeader.tsx';
import {
  StepWizardFooter,
  StepWizardNav,
  type WizardStepItem,
} from '../components/StepWizardNav.tsx';
import { VerifiedContactField } from '../components/VerifiedContactField.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import {
  clearFieldError,
  extractApiFieldErrors,
  focusFirstInvalidField,
  inferFieldError,
  type FieldErrors,
} from '../lib/formErrors.ts';
import { useRouter } from '../lib/router.tsx';
import {
  useContactOtpVerification,
  useContactVerificationPolicy,
} from '../lib/useContactVerification.ts';

type UserStep = 1 | 2 | 3;
type AccessMode = 'NONE' | 'ORG_ADMIN' | 'SCHOOL_MEMBER';

const INPUT_CLASS =
  'w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25 transition-colors';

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

function ReviewRow({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="py-2.5 grid grid-cols-1 sm:grid-cols-3 gap-1 sm:gap-4 text-xs">
      <dt className="text-slate-500 dark:text-slate-400">{label}</dt>
      <dd
        className={`sm:col-span-2 text-slate-900 dark:text-slate-100 ${
          mono ? 'font-mono tabular-nums' : 'font-medium'
        }`}
      >
        {value || '—'}
      </dd>
    </div>
  );
}

export function AddUserPage() {
  const { activeContext } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();
  const verificationPolicy = useContactVerificationPolicy();

  // Read optional pre-link parameter (e.g. /app/users/new?guardianId=..., studentId=..., staffId=...)
  const { prefillGuardianId, prefillStudentId, prefillStaffId } = useMemo(() => {
    if (typeof window === 'undefined') {
      return { prefillGuardianId: null, prefillStudentId: null, prefillStaffId: null };
    }
    const params = new URLSearchParams(window.location.search);
    return {
      prefillGuardianId: params.get('guardianId')?.trim() || null,
      prefillStudentId: params.get('studentId')?.trim() || null,
      prefillStaffId: params.get('staffId')?.trim() || null,
    };
  }, []);

  const [step, setStep] = useState<UserStep>(1);
  const [maxReachedStep, setMaxReachedStep] = useState<UserStep>(1);

  const [loadingMeta, setLoadingMeta] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [prefillGuardianError, setPrefillGuardianError] = useState<string | null>(null);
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
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  // Directory candidate search (search-only until typing)
  const [lookupType, setLookupType] = useState<'ALL' | UserLookupEntityType>('ALL');
  const [lookupQuery, setLookupQuery] = useState('');
  const [lookupResults, setLookupResults] = useState<UserLookupCandidate[]>([]);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupHasSearched, setLookupHasSearched] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [selectedCandidate, setSelectedCandidate] = useState<UserLookupCandidate | null>(null);
  const [prefilledExistingAccountId, setPrefilledExistingAccountId] = useState<string | null>(null);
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

  // Load workspace metadata + optional guardian prefill
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingMeta(true);
      setMetaError(null);
      setPrefillGuardianError(null);
      try {
        const res = await apiFetch<{
          callerScope: AdminRoleScope;
          organizations: UserOrganizationRef[];
          schools: UserSchoolRef[];
          campuses: UserCampusRef[];
          roles: PlatformRoleItem[];
        }>('/users/directory');
        if (cancelled) return;

        const orgs = res.organizations ?? [];
        const schs = res.schools ?? [];
        const cmps = res.campuses ?? [];
        const loadedRoles = res.roles ?? [];

        setCallerScope(res.callerScope);
        setOrganizations(orgs);
        setSchools(schs);
        setCampuses(cmps);
        setRoles(loadedRoles);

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

        // If navigated from Guardian Details, pre-fill the guardian record.
        if (prefillGuardianId) {
          try {
            const gRes = await apiFetch<{ guardian: GuardianDetail }>(
              `/guardians/${encodeURIComponent(prefillGuardianId)}`
            );
            if (cancelled) return;
            const g = gRes.guardian;
            const childPreview = g.linkedStudents.slice(0, 2).map((s) => s.fullName).join(', ');
            const candidate: UserLookupCandidate = {
              id: g.id,
              entityType: 'GUARDIAN',
              fullName: g.fullName,
              email: g.email,
              phone: g.phone,
              code: null,
              schoolId: g.schoolId,
              schoolName: g.schoolName,
              campusId: null,
              campusName: null,
              organizationId: g.organizationId,
              organizationName: g.organizationName,
              subtitle: childPreview ? `Parent of ${childPreview} · ${g.schoolName}` : g.schoolName,
              suggestedRoleKey: 'user',
              suggestedScope: 'SCHOOL',
              userId: g.userId,
              alreadyHasAccount: Boolean(g.account),
            };
            setSelectedCandidate(candidate);
            setFullName(g.fullName);
            setEmail(g.email ?? '');
            setLookupType('GUARDIAN');
            if (g.account?.id) {
              setPrefilledExistingAccountId(g.account.id);
            }
            if (schs.some((s) => s.id === g.schoolId)) {
              setSchoolId(g.schoolId);
              const matchCampuses = cmps.filter((c) => c.schoolId === g.schoolId);
              setCampusId(matchCampuses[0]?.id ?? '');
              setAccessMode('SCHOOL_MEMBER');
            }
            const targetScope: 'SCHOOL' | 'CAMPUS' = res.callerScope === 'CAMPUS' ? 'CAMPUS' : 'SCHOOL';
            setScope(targetScope);
            const parentRole = loadedRoles.find(
              (r) => /parent|guardian/i.test(r.key) && r.scopeDefault === targetScope
            );
            if (parentRole) setRoleKey(parentRole.key);
          } catch (gErr) {
            if (!cancelled) {
              setPrefillGuardianError(
                gErr instanceof Error
                  ? gErr.message
                  : 'Could not load the selected guardian details.'
              );
            }
          }
        } else if (prefillStudentId) {
          try {
            const sRes = await apiFetch<{
              student: StudentWithGuardians & {
                schoolName?: string;
                organizationName?: string;
                account?: GuardianAccountSummary | null;
              };
            }>(`/students/${encodeURIComponent(prefillStudentId)}`);
            if (cancelled) return;
            const stu = sRes.student;
            const stuFullName = [stu.firstName, stu.middleName, stu.lastName].filter(Boolean).join(' ');
            const candidate: UserLookupCandidate = {
              id: stu.id,
              entityType: 'STUDENT',
              fullName: stuFullName,
              email: stu.account?.email ?? null,
              phone: null,
              code: stu.admissionNumber,
              schoolId: stu.schoolId,
              schoolName: stu.schoolName ?? 'School',
              campusId: stu.campusId,
              campusName: stu.campusName ?? null,
              organizationId: stu.organizationId,
              organizationName: stu.organizationName ?? 'Organization',
              subtitle: [stu.gradeLevel, stu.stream, stu.schoolName].filter(Boolean).join(' · '),
              suggestedRoleKey: 'student',
              suggestedScope: 'CAMPUS',
              userId: stu.userId ?? null,
              alreadyHasAccount: Boolean(stu.account),
              existingUserCode: stu.account?.userCode ?? null,
              existingUserEmail: stu.account?.email ?? null,
            };
            setSelectedCandidate(candidate);
            setFullName(stuFullName);
            setEmail(stu.account?.email ?? '');
            setLookupType('STUDENT');
            if (stu.account?.id) {
              setPrefilledExistingAccountId(stu.account.id);
            }
            if (schs.some((s) => s.id === stu.schoolId)) {
              setSchoolId(stu.schoolId);
              const matchCampuses = cmps.filter((c) => c.schoolId === stu.schoolId);
              setCampusId(
                stu.campusId && matchCampuses.some((c) => c.id === stu.campusId)
                  ? stu.campusId
                  : (matchCampuses[0]?.id ?? '')
              );
              setAccessMode('SCHOOL_MEMBER');
            }
            setScope('CAMPUS');
            const studentRole = loadedRoles.find(
              (r) => /student|learner/i.test(r.key) && r.scopeDefault === 'CAMPUS'
            );
            if (studentRole) setRoleKey(studentRole.key);
          } catch (sErr) {
            if (!cancelled) {
              setPrefillGuardianError(
                sErr instanceof Error
                  ? sErr.message
                  : 'Could not load the selected student details.'
              );
            }
          }
        } else if (prefillStaffId) {
          try {
            const stRes = await apiFetch<{
              staff: StaffWithAssignments & {
                schoolName?: string;
                organizationName?: string;
                account?: GuardianAccountSummary | null;
              };
            }>(`/staff/${encodeURIComponent(prefillStaffId)}`);
            if (cancelled) return;
            const st = stRes.staff;
            const candidate: UserLookupCandidate = {
              id: st.id,
              entityType: 'STAFF',
              fullName: st.fullName,
              email: st.email || null,
              phone: st.phone ?? null,
              code: st.staffNumber,
              schoolId: st.schoolId,
              schoolName: st.schoolName ?? 'School',
              campusId: st.campusId,
              campusName: st.campusName ?? null,
              organizationId: st.organizationId,
              organizationName: st.organizationName ?? 'Organization',
              subtitle: [st.designation, st.department, st.schoolName].filter(Boolean).join(' · '),
              suggestedRoleKey: 'teacher',
              suggestedScope: 'CAMPUS',
              userId: st.userId ?? null,
              alreadyHasAccount: Boolean(st.account),
              existingUserCode: st.account?.userCode ?? null,
              existingUserEmail: st.account?.email ?? null,
            };
            setSelectedCandidate(candidate);
            setFullName(st.fullName);
            setEmail(st.email ?? '');
            setLookupType('STAFF');
            if (st.account?.id) {
              setPrefilledExistingAccountId(st.account.id);
            }
            if (schs.some((s) => s.id === st.schoolId)) {
              setSchoolId(st.schoolId);
              const matchCampuses = cmps.filter((c) => c.schoolId === st.schoolId);
              setCampusId(
                st.campusId && matchCampuses.some((c) => c.id === st.campusId)
                  ? st.campusId
                  : (matchCampuses[0]?.id ?? '')
              );
              setAccessMode('SCHOOL_MEMBER');
            }
            setScope('CAMPUS');
            const teacherRole = loadedRoles.find(
              (r) => /teacher|staff/i.test(r.key) && r.scopeDefault === 'CAMPUS'
            );
            if (teacherRole) setRoleKey(teacherRole.key);
          } catch (stErr) {
            if (!cancelled) {
              setPrefillGuardianError(
                stErr instanceof Error
                  ? stErr.message
                  : 'Could not load the selected staff details.'
              );
            }
          }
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
  }, [
    activeContext?.organizationId,
    activeContext?.schoolId,
    activeContext?.campusId,
    prefillGuardianId,
    prefillStudentId,
    prefillStaffId,
  ]);

  // Search directory only when user types a query
  useEffect(() => {
    const trimmed = lookupQuery.trim();
    if (!trimmed) {
      setLookupResults([]);
      setLookupLoading(false);
      setLookupHasSearched(false);
      setLookupError(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLookupLoading(true);
      setLookupError(null);
      try {
        const params = new URLSearchParams();
        params.set('search', trimmed);
        params.set('type', lookupType);
        params.set('limit', '12');
        const res = await apiFetch<{ items: UserLookupCandidate[] }>(
          `/directory/candidates?${params.toString()}`
        );
        if (!cancelled) {
          setLookupResults(res.items ?? []);
          setLookupHasSearched(true);
        }
      } catch (err) {
        if (!cancelled) {
          setLookupResults([]);
          setLookupHasSearched(true);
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
  }, [lookupQuery, lookupType]);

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

  const backPath = prefillGuardianId
    ? `/app/guardians/${encodeURIComponent(prefillGuardianId)}`
    : '/app/users/list';
  const backLabel = prefillGuardianId ? 'Back to guardian' : 'Users list';

  const initials = useMemo(() => {
    const parts = fullName.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'NU';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }, [fullName]);

  const stepStatus = useMemo(() => {
    const emailValid = Boolean(email.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()));
    const identityDone = Boolean(
      fullName.trim().length >= 2 &&
        emailValid &&
        (!verificationPolicy.requireEmail || emailOtp.verified)
    );
    const accessDone =
      accessMode === 'NONE' ||
      (accessMode === 'ORG_ADMIN' && Boolean(organizationId)) ||
      (accessMode === 'SCHOOL_MEMBER' &&
        Boolean(schoolId && roleKey && (scope !== 'CAMPUS' || campusId)));
    return {
      1: identityDone,
      2: accessDone,
      3: identityDone && accessDone && allPasswordRulesMet,
    };
  }, [
    fullName,
    email,
    verificationPolicy.requireEmail,
    emailOtp.verified,
    accessMode,
    organizationId,
    schoolId,
    roleKey,
    scope,
    campusId,
    allPasswordRulesMet,
  ]);

  const wizardSteps: WizardStepItem[] = useMemo(
    () => [
      { id: 1, label: 'Person & identity', complete: stepStatus[1] },
      { id: 2, label: 'Workspace access', complete: stepStatus[2] },
      { id: 3, label: 'Credentials & review', complete: stepStatus[3] },
    ],
    [stepStatus]
  );

  const getStepErrors = (targetStep: UserStep): FieldErrors => {
    const errors: FieldErrors = {};
    if (targetStep === 1) {
      if (fullName.trim().length < 2) {
        errors.fullName = 'Full name must be at least 2 characters.';
      }
      if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        errors.email = 'Enter a valid email address.';
      } else if (verificationPolicy.requireEmail && !emailOtp.verified) {
        errors.email = 'Verify this email address before continuing.';
      }
    } else if (targetStep === 2) {
      if (accessMode === 'ORG_ADMIN' && !organizationId) {
        errors.organizationId = 'Select an organization to assign.';
      }
      if (accessMode === 'SCHOOL_MEMBER') {
        if (!schoolId) errors.schoolId = 'Select a school to assign.';
        if (scope === 'CAMPUS' && !campusId) errors.campusId = 'Select a branch for branch-scoped access.';
        if (!roleKey) errors.roleKey = 'Select a role for this user.';
      }
    } else if (targetStep === 3) {
      if (!allPasswordRulesMet) {
        errors.password = 'Temporary password must meet all password requirements.';
      }
    }
    return errors;
  };

  const getStepForField = (fieldKey: string): UserStep => {
    if (['organizationId', 'schoolId', 'campusId', 'scope', 'roleKey'].includes(fieldKey)) {
      return 2;
    }
    if (fieldKey === 'password') return 3;
    return 1;
  };

  const goToStep = (next: UserStep) => {
    if (next === step || submitting) return;
    setFormError(null);
    if (next < step) {
      setStep(next);
      return;
    }
    for (let s = step; s < next; s += 1) {
      const errs = getStepErrors(s as UserStep);
      if (Object.keys(errs).length > 0) {
        setStep(s as UserStep);
        setFieldErrors(errs);
        focusFirstInvalidField();
        return;
      }
    }
    setFieldErrors({});
    setStep(next);
    setMaxReachedStep((prev) => (next > prev ? next : prev));
  };

  const handleNext = () => {
    if (step < 3) goToStep((step + 1) as UserStep);
  };

  const handleBack = () => {
    if (step > 1) {
      setFormError(null);
      setStep((step - 1) as UserStep);
    }
  };

  const handleFormKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (
      e.key === 'Enter' &&
      step < 3 &&
      e.target instanceof HTMLElement &&
      e.target.tagName !== 'TEXTAREA' &&
      e.target.tagName !== 'BUTTON'
    ) {
      e.preventDefault();
      handleNext();
    }
  };

  const handleSelectCandidate = (candidate: UserLookupCandidate) => {
    setSelectedCandidate(candidate);
    setFullName(candidate.fullName);
    setEmail(candidate.email ?? '');
    setPrefilledExistingAccountId(null);
    emailOtp.reset();
    setFormError(null);
    setLookupQuery('');
    setLookupResults([]);
    setLookupHasSearched(false);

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
    if (step < 3) {
      handleNext();
      return;
    }
    setFormError(null);

    for (const s of [1, 2, 3] as UserStep[]) {
      const errs = getStepErrors(s);
      if (Object.keys(errs).length > 0) {
        setStep(s);
        setFieldErrors(errs);
        focusFirstInvalidField();
        return;
      }
    }

    setFieldErrors({});

    setSubmitting(true);
    try {
      const res = await apiFetch<{
        user: PlatformUserSummary;
        emailDelivery?: { sent: boolean; reason?: 'not_configured' | 'send_failed' };
      }>('/users', {
        method: 'POST',
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim().toLowerCase(),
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
      const extracted = extractApiFieldErrors(err, { campusIds: 'campusId' });
      const mapped =
        Object.keys(extracted).length > 0
          ? extracted
          : inferFieldError(msg, [
              { test: /email/i, field: 'email' },
              { test: /password/i, field: 'password' },
              { test: /full name|name/i, field: 'fullName' },
              { test: /organization/i, field: 'organizationId' },
              { test: /school/i, field: 'schoolId' },
              { test: /branch|campus/i, field: 'campusId' },
              { test: /role/i, field: 'roleKey' },
            ]);
      const keys = Object.keys(mapped);
      if (keys.length > 0) {
        setFieldErrors(mapped);
        setStep(getStepForField(keys[0]));
        focusFirstInvalidField();
      } else {
        setFormError(msg);
      }
      notify('error', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell
      title="Add User"
      breadcrumb={
        prefillGuardianId
          ? 'Parents & Guardians / Create User Account'
          : 'Users / Add User'
      }
    >
      {loadingMeta ? (
        <div className="space-y-6">
          <PageHeader
            icon={UserPlus}
            title="Create a user account"
            subtitle="Link an existing staff member, student, or parent/guardian — or create a standalone sign-in."
            backAction={{ label: backLabel, onClick: () => navigate(backPath) }}
          />
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-14 text-center">
            <Loader2 className="w-6 h-6 animate-spin text-[#228B22] mx-auto mb-2" />
            <p className="text-sm text-slate-500 dark:text-slate-400">Preparing account form…</p>
          </div>
        </div>
      ) : metaError ? (
        <div className="space-y-6">
          <PageHeader
            icon={UserPlus}
            title="Create a user account"
            subtitle="Link an existing staff member, student, or parent/guardian — or create a standalone sign-in."
            backAction={{ label: backLabel, onClick: () => navigate(backPath) }}
          />
          <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-8 text-center text-sm text-red-700 dark:text-red-300">
            {metaError}
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} onKeyDown={handleFormKeyDown} noValidate className="space-y-6">
          {/* Unified Header + Step Wizard */}
          <PageHeader
            icon={UserPlus}
            mediaSize="lg"
            backAction={{
              label: prefillGuardianId ? 'Parents & Guardians' : 'Users',
              onClick: () => navigate(backPath),
            }}
            breadcrumbs={[{ label: 'Create user account' }]}
            title={fullName.trim() || 'Create a user account'}
            subtitle="Link an existing staff member, student, or parent/guardian — or create a standalone sign-in with workspace access."
            meta={[
              'Portal Account Setup',
              `Step ${step} of ${wizardSteps.length}`,
            ]}
            aside={{
              label: 'Your scope',
              value: isPlatform
                ? 'Platform Administrator'
                : isOrganization
                  ? 'Organization Administrator'
                  : isSchool
                    ? 'School Administrator'
                    : 'Branch Administrator',
            }}
            actions={
              <button
                type="button"
                onClick={() => navigate(backPath)}
                className={PAGE_HEADER_SECONDARY_BTN}
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{backLabel}</span>
              </button>
            }
            footer={
              <div className="px-5 sm:px-6 py-3.5 bg-white dark:bg-slate-900">
                <StepWizardNav
                  ariaLabel="User creation steps"
                  steps={wizardSteps}
                  currentStep={step}
                  maxReachedStep={maxReachedStep}
                  disabled={submitting}
                  onSelectStep={(id) => goToStep(id as UserStep)}
                />
              </div>
            }
          />

          {prefillGuardianError && (
            <div
              role="alert"
              className="px-4 py-3 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-xs font-medium text-amber-800 dark:text-amber-300"
            >
              {prefillGuardianError} You can still search for the guardian below or create the account manually.
            </div>
          )}

          {prefilledExistingAccountId && (
            <div className="px-4 py-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs font-medium text-[#165916] dark:text-emerald-200">
                This parent/guardian already has a linked portal account.
              </p>
              <button
                type="button"
                onClick={() => navigate(`/app/users/${encodeURIComponent(prefilledExistingAccountId)}`)}
                className="h-8 px-3 rounded-md bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open existing account</span>
              </button>
            </div>
          )}

          {formError && (
            <div
              role="alert"
              className="px-4 py-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs font-medium text-red-700 dark:text-red-300"
            >
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Active Step Panel */}
            <div className="lg:col-span-8">
              <div
                key={step}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-darasa-fade-in"
              >
                {/* Step 1: Link Person & Account Identity */}
                {step === 1 && (
                  <>
                    <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800">
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                        Person &amp; account identity
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Optionally link an existing record to pre-fill details, then confirm the user&apos;s name and sign-in email.
                      </p>
                    </div>

                    <div className="p-6 space-y-6">
                      {/* Link existing person (search-first) */}
                      <div ref={lookupRef} className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <label
                            htmlFor="user-lookup-input"
                            className="text-xs font-semibold text-slate-900 dark:text-slate-100"
                          >
                            Link existing person{' '}
                            <span className="font-normal text-slate-400 dark:text-slate-500">
                              (optional)
                            </span>
                          </label>
                          {!selectedCandidate && (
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
                                  onClick={() => setLookupType(t.key)}
                                  className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                                    lookupType === t.key
                                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                                  }`}
                                >
                                  {t.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {selectedCandidate ? (
                          <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-slate-50/70 dark:bg-slate-950/50 border border-[#228B22]/35 dark:border-[#4ade80]/30">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-10 h-10 rounded-lg bg-[#228B22]/10 dark:bg-[#4ade80]/15 text-[#1B6E1B] dark:text-[#4ade80] flex items-center justify-center shrink-0">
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
                                  <span className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                                    ·{' '}
                                    {selectedCandidate.entityType === 'GUARDIAN'
                                      ? 'Parent / Guardian'
                                      : selectedCandidate.entityType === 'STAFF'
                                        ? 'Staff'
                                        : 'Student'}
                                  </span>
                                  {selectedCandidate.code && (
                                    <span className="font-mono tabular-nums text-[11px] text-slate-500">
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
                              onClick={() => {
                                setSelectedCandidate(null);
                                setPrefilledExistingAccountId(null);
                              }}
                              className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                            >
                              Change
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            <div className="relative">
                              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                              <input
                                id="user-lookup-input"
                                type="text"
                                value={lookupQuery}
                                onChange={(e) => setLookupQuery(e.target.value)}
                                placeholder="Search by name, admission #, staff #, email, or phone…"
                                className="w-full h-10 pl-10 pr-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-950 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25 transition-colors"
                              />
                              {lookupLoading ? (
                                <Loader2 className="w-4 h-4 text-slate-400 animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
                              ) : lookupQuery ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setLookupQuery('');
                                    setLookupResults([]);
                                    setLookupHasSearched(false);
                                  }}
                                  aria-label="Clear search"
                                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              ) : null}
                            </div>

                            {lookupQuery.trim().length > 0 && (lookupHasSearched || lookupLoading) && (
                              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden max-h-64 overflow-y-auto">
                                {lookupError ? (
                                  <p className="px-4 py-3 text-xs text-red-600 dark:text-red-400">
                                    {lookupError}
                                  </p>
                                ) : lookupResults.length === 0 ? (
                                  <p className="px-4 py-6 text-xs text-slate-500 text-center">
                                    {lookupLoading
                                      ? 'Searching directory…'
                                      : 'No matching staff, students, or guardians found.'}
                                  </p>
                                ) : (
                                  <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                                    {lookupResults.map((cand) => (
                                      <li key={`${cand.entityType}-${cand.id}`}>
                                        <button
                                          type="button"
                                          disabled={cand.alreadyHasAccount}
                                          onClick={() => handleSelectCandidate(cand)}
                                          className="w-full text-left px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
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
                                                  ·{' '}
                                                  {cand.entityType === 'GUARDIAN'
                                                    ? 'Guardian'
                                                    : cand.entityType === 'STAFF'
                                                      ? 'Staff'
                                                      : 'Student'}
                                                </span>
                                              </p>
                                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                                {cand.subtitle}
                                                {cand.email
                                                  ? ` · ${cand.email}`
                                                  : cand.phone
                                                    ? ` · ${cand.phone}`
                                                    : ''}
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

                      <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <FormFieldLabel htmlFor="new-user-name" label="Full name" required />
                            <input
                              id="new-user-name"
                              type="text"
                              required
                              disabled={Boolean(selectedCandidate)}
                              aria-invalid={Boolean(fieldErrors.fullName)}
                              value={fullName}
                              onChange={(e) => {
                                setFullName(e.target.value);
                                setFieldErrors((p) => clearFieldError(p, 'fullName'));
                              }}
                              placeholder="Jane Wanjiku"
                              className={`${INPUT_CLASS} disabled:bg-slate-50 dark:disabled:bg-slate-900/70 disabled:text-slate-600 dark:disabled:text-slate-300 disabled:border-slate-200 dark:disabled:border-slate-800 disabled:cursor-not-allowed`}
                            />
                            {selectedCandidate && (
                              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                                Synced from the linked person record. Click Change above to edit manually.
                              </p>
                            )}
                            <FieldError message={fieldErrors.fullName} />
                          </div>
                          <div>
                            <FormFieldLabel
                              htmlFor="new-user-status"
                              label="Account status"
                              required
                            />
                            <select
                              id="new-user-status"
                              value={status}
                              onChange={(e) => setStatus(e.target.value as RecordStatus)}
                              className={INPUT_CLASS}
                            >
                              <option value="ACTIVE">Active</option>
                              <option value="INACTIVE">Inactive</option>
                              <option value="SUSPENDED">Suspended</option>
                            </select>
                          </div>
                        </div>

                        <div>
                          <VerifiedContactField
                            id="new-user-email"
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
                              setFieldErrors((p) => clearFieldError(p, 'email'));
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
                          <FieldError message={fieldErrors.email} className="mt-1" />
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {/* Step 2: Workspace Access */}
                {step === 2 && (
                  <>
                    <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                          Workspace access &amp; role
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
                            aria-invalid={Boolean(fieldErrors.organizationId)}
                            disabled={!isPlatform && organizations.length <= 1}
                            onChange={(e) => {
                              setOrganizationId(e.target.value);
                              setFieldErrors((p) => clearFieldError(p, 'organizationId'));
                            }}
                            className={`${INPUT_CLASS} disabled:bg-slate-50`}
                          >
                            {organizations.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.name}
                              </option>
                            ))}
                          </select>
                          <FieldError message={fieldErrors.organizationId} />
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
                                aria-invalid={Boolean(fieldErrors.schoolId)}
                                onChange={(e) => {
                                  const nextId = e.target.value;
                                  setSchoolId(nextId);
                                  setCampusId(campuses.find((c) => c.schoolId === nextId)?.id ?? '');
                                  setFieldErrors((p) => clearFieldError(p, 'schoolId'));
                                }}
                                className={INPUT_CLASS}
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
                                <span className="truncate">
                                  {selectedSchool?.name ?? 'Assigned school'}
                                </span>
                              </div>
                            )}
                            <FieldError message={fieldErrors.schoolId} />
                          </div>

                          <div>
                            <FormFieldLabel htmlFor="new-user-scope" label="Scope" required />
                            <select
                              id="new-user-scope"
                              value={scope}
                              disabled={!canPickScope}
                              onChange={(e) => setScope(e.target.value as 'SCHOOL' | 'CAMPUS')}
                              className={`${INPUT_CLASS} disabled:bg-slate-50`}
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
                              aria-invalid={Boolean(fieldErrors.roleKey)}
                              disabled={availableRoles.length === 0}
                              onChange={(e) => {
                                setRoleKey(e.target.value);
                                setFieldErrors((p) => clearFieldError(p, 'roleKey'));
                              }}
                              className={`${INPUT_CLASS} disabled:bg-slate-50`}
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
                            <FieldError message={fieldErrors.roleKey} />
                          </div>

                          {scope === 'CAMPUS' && (
                            <div className="sm:col-span-2">
                              <FormFieldLabel htmlFor="new-user-branch" label="Branch" required />
                              {canPickBranch ? (
                                <select
                                  id="new-user-branch"
                                  value={campusId}
                                  aria-invalid={Boolean(fieldErrors.campusId)}
                                  onChange={(e) => {
                                    setCampusId(e.target.value);
                                    setFieldErrors((p) => clearFieldError(p, 'campusId'));
                                  }}
                                  className={INPUT_CLASS}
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
                              <FieldError message={fieldErrors.campusId} />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                )}

                {/* Step 3: Temporary Password & Review */}
                {step === 3 && (
                  <>
                    <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800">
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                        Credentials &amp; review
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Set an initial temporary password and confirm all account details before creating the user.
                      </p>
                    </div>

                    <div className="px-6 py-2 divide-y divide-slate-200 dark:divide-slate-800">
                      <section className="py-5 space-y-2.5">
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
                              aria-invalid={Boolean(fieldErrors.password)}
                              value={password}
                              onChange={(e) => {
                                setPassword(e.target.value);
                                setFieldErrors((p) => clearFieldError(p, 'password'));
                              }}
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
                        <FieldError message={fieldErrors.password} />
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
                      </section>

                      <section className="py-5">
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            01. Person &amp; identity
                          </h4>
                          <button
                            type="button"
                            onClick={() => goToStep(1)}
                            className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                          >
                            Edit
                          </button>
                        </div>
                        <dl className="divide-y divide-slate-100 dark:divide-slate-800/70">
                          <ReviewRow label="Full name" value={fullName.trim()} />
                          <ReviewRow
                            label="Email address"
                            value={
                              email.trim() +
                              (verificationPolicy.requireEmail && emailOtp.verified
                                ? ' · Verified'
                                : '')
                            }
                          />
                          <ReviewRow label="Account status" value={status} />
                          <ReviewRow
                            label="Linked record"
                            value={
                              selectedCandidate
                                ? `${selectedCandidate.fullName} · ${
                                    selectedCandidate.entityType === 'GUARDIAN'
                                      ? 'Parent / Guardian'
                                      : selectedCandidate.entityType === 'STAFF'
                                        ? 'Staff'
                                        : 'Student'
                                  }`
                                : 'Standalone user'
                            }
                          />
                        </dl>
                      </section>

                      <section className="py-5">
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            02. Workspace access
                          </h4>
                          <button
                            type="button"
                            onClick={() => goToStep(2)}
                            className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                          >
                            Edit
                          </button>
                        </div>
                        <dl className="divide-y divide-slate-100 dark:divide-slate-800/70">
                          <ReviewRow
                            label="Access mode"
                            value={
                              accessMode === 'NONE'
                                ? 'Unassigned'
                                : accessMode === 'ORG_ADMIN'
                                  ? 'Organization admin'
                                  : 'School member'
                            }
                          />
                          {accessMode === 'ORG_ADMIN' && (
                            <ReviewRow
                              label="Organization"
                              value={selectedOrganization?.name ?? ''}
                            />
                          )}
                          {accessMode === 'SCHOOL_MEMBER' && (
                            <>
                              <ReviewRow
                                label="School"
                                value={
                                  selectedSchool
                                    ? `${selectedSchool.name} (${selectedSchool.code})`
                                    : ''
                                }
                              />
                              <ReviewRow
                                label="Scope"
                                value={
                                  scope === 'CAMPUS'
                                    ? `Branch · ${selectedCampus?.name ?? ''}`
                                    : 'School-wide'
                                }
                              />
                              <ReviewRow label="Role" value={selectedRole?.name ?? ''} />
                            </>
                          )}
                        </dl>
                      </section>

                      <div className="py-4 flex items-start gap-2.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        <ShieldCheck className="w-4 h-4 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                        <span>
                          The user will be required to change this temporary password immediately on first sign-in.
                        </span>
                      </div>
                    </div>
                  </>
                )}

                <StepWizardFooter
                  currentStep={step}
                  totalSteps={3}
                  isFirstStep={step === 1}
                  isLastStep={step === 3}
                  nextLabel={step === 2 ? 'Set password & review' : 'Continue'}
                  submitLabel="Create user account"
                  submittingLabel="Creating user…"
                  submitting={submitting}
                  submitDisabled={
                    !allPasswordRulesMet ||
                    Boolean(prefilledExistingAccountId) ||
                    (verificationPolicy.requireEmail && !emailOtp.verified) ||
                    (accessMode === 'SCHOOL_MEMBER' && !roleKey)
                  }
                  onBack={handleBack}
                  onNext={handleNext}
                  onCancel={() => navigate(backPath)}
                />
              </div>
            </div>

            {/* Sticky Live Summary Rail */}
            <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-6">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center gap-3.5">
                  <div className="w-12 h-12 rounded-xl bg-[#228B22]/10 dark:bg-[#4ade80]/15 text-[#1B6E1B] dark:text-[#4ade80] font-display font-bold text-base flex items-center justify-center shrink-0">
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

                <dl className="px-6 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  <div className="py-3 flex items-center justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">Status</dt>
                    <dd className="font-semibold text-slate-900 dark:text-slate-100">{status}</dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">Access</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 text-right truncate">
                      {accessMode === 'NONE'
                        ? 'Unassigned'
                        : accessMode === 'ORG_ADMIN'
                          ? selectedOrganization?.name ?? 'Org admin'
                          : selectedSchool?.name ?? 'School member'}
                    </dd>
                  </div>
                  {accessMode === 'SCHOOL_MEMBER' && (
                    <div className="py-3 flex items-center justify-between gap-2">
                      <dt className="text-slate-500 dark:text-slate-400">Role</dt>
                      <dd className="font-medium text-[#1B6E1B] dark:text-[#4ade80] text-right truncate">
                        {selectedRole?.name ?? 'Select role'}
                      </dd>
                    </div>
                  )}
                  <div className="py-3 flex items-center justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">Linked record</dt>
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

                {/* Step Checklist */}
                <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-2">
                    Steps
                  </p>
                  {wizardSteps.map((item, idx) => {
                    const isCurrent = item.id === step;
                    const done = Boolean(item.complete);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => goToStep(item.id as UserStep)}
                        className={`w-full flex items-center justify-between gap-2 py-1.5 px-2 -mx-2 rounded-md text-left text-xs transition-colors ${
                          isCurrent
                            ? 'bg-[#228B22]/8 dark:bg-[#4ade80]/10 text-slate-900 dark:text-slate-100 font-semibold'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <span className="truncate tabular-nums">
                          {idx + 1}. {item.label}
                        </span>
                        {done && item.id < 3 ? (
                          <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                        ) : (
                          <span className="text-[11px] font-normal text-slate-400 dark:text-slate-500 shrink-0">
                            {isCurrent ? 'Current' : item.id === 3 ? 'Final' : 'Required'}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {step === 3 && (
                  <div className="px-6 pb-6 pt-2">
                    <button
                      type="submit"
                      disabled={
                        submitting ||
                        !allPasswordRulesMet ||
                        Boolean(prefilledExistingAccountId) ||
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
                  </div>
                )}
              </div>
            </aside>
          </div>
        </form>
      )}
    </AppShell>
  );
}
