import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Briefcase,
  Check,
  ExternalLink,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  GuardianDetail,
  GuardianPersonLookupOption,
  GuardianRelationship,
  LinkableStudentOption,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { FieldError } from '../components/FieldError.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { PAGE_HEADER_SECONDARY_BTN, PageHeader } from '../components/PageHeader.tsx';
import { SearchField } from '../components/SearchField.tsx';
import {
  StepWizardFooter,
  StepWizardNav,
  type WizardStepItem,
} from '../components/StepWizardNav.tsx';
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

type GuardianStep = 1 | 2 | 3;

interface SchoolRef {
  id: string;
  name: string;
  code: string;
  organizationId: string;
}

interface PendingStudentLink {
  student: LinkableStudentOption;
  relationship: GuardianRelationship;
  isPrimary: boolean;
  isEmergencyContact: boolean;
}

const RELATIONSHIP_OPTIONS: Array<{ value: GuardianRelationship; label: string }> = [
  { value: 'MOTHER', label: 'Mother' },
  { value: 'FATHER', label: 'Father' },
  { value: 'GUARDIAN', label: 'Guardian' },
  { value: 'SPONSOR', label: 'Sponsor' },
  { value: 'OTHER', label: 'Other' },
];

const RELATIONSHIP_LABELS: Record<GuardianRelationship, string> = {
  MOTHER: 'Mother',
  FATHER: 'Father',
  GUARDIAN: 'Guardian',
  SPONSOR: 'Sponsor',
  OTHER: 'Other',
};

const INPUT_CLASS =
  'w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25 transition-colors';

const READONLY_CLASS =
  'w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 text-sm text-slate-600 dark:text-slate-300 cursor-default focus:outline-none';

function getInitials(name: string, fallback = 'PG'): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return fallback;
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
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

export function AddGuardianPage() {
  const { user, activeContext, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const canViewStudentDetails =
    isPlatformAdmin || Boolean(activeContext && hasPermission('student.read'));
  const canViewStaffDetails =
    isPlatformAdmin || Boolean(activeContext && hasPermission('staff.read'));
  const canViewGuardianDetails =
    isPlatformAdmin || Boolean(activeContext && hasPermission('guardian.read'));

  const [step, setStep] = useState<GuardianStep>(1);
  const [maxReachedStep, setMaxReachedStep] = useState<GuardianStep>(1);

  const [schools, setSchools] = useState<SchoolRef[]>([]);
  const [loadingSchools, setLoadingSchools] = useState(true);
  const [schoolId, setSchoolId] = useState('');

  // Step 1: Optional existing Staff / Guardian lookup
  const [personQuery, setPersonQuery] = useState('');
  const [debouncedPersonQuery, setDebouncedPersonQuery] = useState('');
  const [personResults, setPersonResults] = useState<GuardianPersonLookupOption[]>([]);
  const [searchingPeople, setSearchingPeople] = useState(false);
  const [hasSearchedPeople, setHasSearchedPeople] = useState(false);
  const [selectedPerson, setSelectedPerson] = useState<GuardianPersonLookupOption | null>(null);

  // Step 1: Contact & Profile
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [nationalIdNumber, setNationalIdNumber] = useState('');
  const [occupation, setOccupation] = useState('');

  // Step 2: Link Students (search-only — no default list rendered)
  const [studentQuery, setStudentQuery] = useState('');
  const [debouncedStudentQuery, setDebouncedStudentQuery] = useState('');
  const [studentSchoolFilter, setStudentSchoolFilter] = useState<string>('ALL');
  const [studentResults, setStudentResults] = useState<LinkableStudentOption[]>([]);
  const [searchingStudents, setSearchingStudents] = useState(false);
  const [hasSearchedStudents, setHasSearchedStudents] = useState(false);
  const [studentLoadError, setStudentLoadError] = useState<string | null>(null);
  const [pendingLinks, setPendingLinks] = useState<PendingStudentLink[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingSchools(true);
      try {
        const res = await apiFetch<{ schools: SchoolRef[] }>('/guardians?limit=1&offset=0');
        if (cancelled) return;
        const list = res.schools ?? [];
        setSchools(list);
        const preferred =
          (activeContext?.schoolId && list.some((s) => s.id === activeContext.schoolId)
            ? activeContext.schoolId
            : list[0]?.id) ?? '';
        setSchoolId(preferred);
      } catch {
        // Backend resolves default school if only one is authorized
      } finally {
        if (!cancelled) setLoadingSchools(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeContext?.schoolId]);

  useEffect(() => {
    if (selectedPerson) return;
    const trimmed = debouncedPersonQuery.trim();
    if (!trimmed) {
      setPersonResults([]);
      setSearchingPeople(false);
      setHasSearchedPeople(false);
      return;
    }
    let cancelled = false;
    (async () => {
      setSearchingPeople(true);
      try {
        const params = new URLSearchParams();
        params.set('search', trimmed);
        params.set('limit', '12');
        const res = await apiFetch<{ items: GuardianPersonLookupOption[] }>(
          `/guardians/person-search?${params.toString()}`
        );
        if (!cancelled) {
          setPersonResults(res.items ?? []);
          setHasSearchedPeople(true);
        }
      } catch {
        if (!cancelled) {
          setPersonResults([]);
          setHasSearchedPeople(true);
        }
      } finally {
        if (!cancelled) setSearchingPeople(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [debouncedPersonQuery, selectedPerson]);

  const handleSelectExistingPerson = (option: GuardianPersonLookupOption) => {
    setSelectedPerson(option);
    setPersonQuery('');
    setDebouncedPersonQuery('');
    setPersonResults([]);
    setHasSearchedPeople(false);
    setFullName(option.fullName);
    setPhone(option.phone ?? '');
    setEmail(option.email ?? '');
    setNationalIdNumber(option.nationalIdNumber ?? '');
    setOccupation(option.occupation ?? '');
    if (option.schoolId && schools.some((s) => s.id === option.schoolId)) {
      setSchoolId(option.schoolId);
    }
    setFieldErrors({});
  };

  const handleClearSelectedPerson = () => {
    setSelectedPerson(null);
    setPersonQuery('');
    setDebouncedPersonQuery('');
    setPersonResults([]);
    setHasSearchedPeople(false);
    setFullName('');
    setPhone('');
    setEmail('');
    setNationalIdNumber('');
    setOccupation('');
    setFieldErrors({});
  };

  const fetchLinkableStudents = useCallback(
    async (queryText: string, filterSchoolId: string, excludeGuardianId?: string | null) => {
      if (!canViewStudentDetails) {
        setStudentResults([]);
        setSearchingStudents(false);
        setStudentLoadError(null);
        setHasSearchedStudents(false);
        return [];
      }
      const trimmed = queryText.trim();
      if (!trimmed) {
        setStudentResults([]);
        setSearchingStudents(false);
        setStudentLoadError(null);
        setHasSearchedStudents(false);
        return [];
      }
      setSearchingStudents(true);
      setStudentLoadError(null);
      try {
        const params = new URLSearchParams();
        params.set('search', trimmed);
        if (filterSchoolId && filterSchoolId !== 'ALL') params.set('schoolId', filterSchoolId);
        if (excludeGuardianId) params.set('excludeGuardianId', excludeGuardianId);
        params.set('limit', '30');
        const res = await apiFetch<{ items: LinkableStudentOption[] }>(
          `/students/link-search?${params.toString()}`
        );
        setHasSearchedStudents(true);
        return res.items ?? [];
      } catch (err) {
        setStudentLoadError(err instanceof Error ? err.message : 'Unable to search students.');
        setHasSearchedStudents(true);
        return [];
      } finally {
        setSearchingStudents(false);
      }
    },
    [canViewStudentDetails]
  );

  useEffect(() => {
    if (step !== 2 || !canViewStudentDetails) return;
    const trimmed = debouncedStudentQuery.trim();
    if (!trimmed) {
      setStudentResults([]);
      setSearchingStudents(false);
      setStudentLoadError(null);
      setHasSearchedStudents(false);
      return;
    }
    let cancelled = false;
    (async () => {
      const items = await fetchLinkableStudents(
        trimmed,
        studentSchoolFilter,
        selectedPerson?.guardianId
      );
      if (!cancelled) {
        setStudentResults(items);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [step, canViewStudentDetails, debouncedStudentQuery, studentSchoolFilter, selectedPerson?.guardianId, fetchLinkableStudents]);

  const selectedSchool = useMemo(
    () => schools.find((s) => s.id === schoolId) ?? null,
    [schools, schoolId]
  );

  const selectedIds = useMemo(
    () => new Set(pendingLinks.map((p) => p.student.id)),
    [pendingLinks]
  );

  const sortedStudentResults = useMemo(() => {
    if (!schoolId) return studentResults;
    return [...studentResults].sort((a, b) => {
      const aPrimary = a.schoolId === schoolId ? 0 : 1;
      const bPrimary = b.schoolId === schoolId ? 0 : 1;
      if (aPrimary !== bPrimary) return aPrimary - bPrimary;
      return a.fullName.localeCompare(b.fullName);
    });
  }, [studentResults, schoolId]);

  const availableStudentResults = useMemo(
    () => sortedStudentResults.filter((stu) => !selectedIds.has(stu.id)),
    [sortedStudentResults, selectedIds]
  );

  const isExistingPersonSelected = Boolean(selectedPerson);

  const distinctSchoolCount = useMemo(() => {
    const ids = new Set<string>();
    if (schoolId) ids.add(schoolId);
    for (const p of pendingLinks) ids.add(p.student.schoolId);
    return ids.size;
  }, [schoolId, pendingLinks]);

  const initials = useMemo(() => getInitials(fullName, 'PG'), [fullName]);

  const stepStatus = useMemo(() => {
    const emailTrim = email.trim();
    const emailOk = !emailTrim || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrim);
    const contactDone = Boolean(
      (schools.length <= 1 || schoolId) &&
        fullName.trim().length >= 2 &&
        phone.trim().length >= 7 &&
        emailOk
    );
    const linksDone = pendingLinks.length > 0;
    return {
      1: contactDone,
      2: linksDone,
      3: contactDone,
    };
  }, [schools.length, schoolId, fullName, phone, email, pendingLinks.length]);

  const wizardSteps: WizardStepItem[] = useMemo(
    () => [
      { id: 1, label: 'Contact & profile', complete: stepStatus[1] },
      { id: 2, label: 'Link students', optional: true, complete: stepStatus[2] },
      { id: 3, label: 'Review', complete: false },
    ],
    [stepStatus]
  );

  const getStepErrors = (targetStep: GuardianStep): FieldErrors => {
    const errors: FieldErrors = {};
    if (targetStep === 1) {
      if (schools.length > 1 && !schoolId) {
        errors.schoolId = 'Select a primary school.';
      }
      if (fullName.trim().length < 2) {
        errors.fullName = 'Full name must be at least 2 characters.';
      }
      if (phone.trim().length < 7) {
        errors.phone = 'Enter a valid phone number (at least 7 digits).';
      }
      if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        errors.email = 'Enter a valid email address or leave blank.';
      }
    }
    return errors;
  };

  const goToStep = (next: GuardianStep) => {
    if (next === step || submitting) return;
    setFormError(null);

    if (next < step) {
      setStep(next);
      return;
    }

    for (let s = step; s < next; s += 1) {
      const errs = getStepErrors(s as GuardianStep);
      if (Object.keys(errs).length > 0) {
        setStep(s as GuardianStep);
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
    if (step < 3) goToStep((step + 1) as GuardianStep);
  };

  const handleBack = () => {
    if (step > 1) {
      setFormError(null);
      setStep((step - 1) as GuardianStep);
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
      if (step === 1) {
        handleNext();
      }
    }
  };

  const addStudentLink = (student: LinkableStudentOption) => {
    if (selectedIds.has(student.id)) return;
    setPendingLinks((prev) => [
      ...prev,
      {
        student,
        relationship: 'GUARDIAN',
        isPrimary: prev.length === 0,
        isEmergencyContact: true,
      },
    ]);
  };

  const removeStudentLink = (studentId: string) => {
    setPendingLinks((prev) => prev.filter((p) => p.student.id !== studentId));
  };

  const updateStudentLink = (
    studentId: string,
    patch: Partial<Pick<PendingStudentLink, 'relationship' | 'isPrimary' | 'isEmergencyContact'>>
  ) => {
    setPendingLinks((prev) =>
      prev.map((p) => (p.student.id === studentId ? { ...p, ...patch } : p))
    );
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (step < 3) {
      handleNext();
      return;
    }

    const formEl = e.currentTarget;
    setFormError(null);

    const step1Errors = getStepErrors(1);
    if (Object.keys(step1Errors).length > 0) {
      setStep(1);
      setFieldErrors(step1Errors);
      focusFirstInvalidField(formEl);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      if (selectedPerson?.guardianId) {
        const targetGuardianId = selectedPerson.guardianId;
        const profileChanged =
          fullName.trim() !== selectedPerson.fullName.trim() ||
          phone.trim() !== (selectedPerson.phone ?? '').trim() ||
          email.trim().toLowerCase() !== (selectedPerson.email ?? '').trim().toLowerCase() ||
          nationalIdNumber.trim() !== (selectedPerson.nationalIdNumber ?? '').trim() ||
          occupation.trim() !== (selectedPerson.occupation ?? '').trim();

        if (profileChanged) {
          await apiFetch<{ guardian: GuardianDetail }>(
            `/guardians/${encodeURIComponent(targetGuardianId)}`,
            {
              method: 'PATCH',
              body: JSON.stringify({
                fullName: fullName.trim(),
                phone: phone.trim(),
                email: email.trim().toLowerCase() || null,
                nationalIdNumber: nationalIdNumber.trim() || null,
                occupation: occupation.trim() || null,
                syncAcrossSchools: true,
              }),
            }
          );
        }

        let linkedNow = 0;
        for (const item of pendingLinks) {
          await apiFetch<{ guardian: GuardianDetail }>(
            `/guardians/${encodeURIComponent(targetGuardianId)}/students`,
            {
              method: 'POST',
              body: JSON.stringify({
                studentId: item.student.id,
                relationship: item.relationship,
                isPrimary: item.isPrimary,
                isEmergencyContact: item.isEmergencyContact,
              }),
            }
          );
          linkedNow += 1;
        }

        notify(
          'success',
          linkedNow > 0
            ? `${fullName.trim()} updated with ${linkedNow} linked student${linkedNow === 1 ? '' : 's'}.`
            : profileChanged
              ? `${fullName.trim()} updated.`
              : `Opened existing profile for ${fullName.trim()}.`
        );
        if (canViewGuardianDetails) {
          navigate(`/app/guardians/${encodeURIComponent(targetGuardianId)}`);
        } else {
          handleClearSelectedPerson();
          setPendingLinks([]);
          setStep(1);
          setMaxReachedStep(1);
        }
        return;
      }

      const res = await apiFetch<{ guardian: GuardianDetail }>('/guardians', {
        method: 'POST',
        body: JSON.stringify({
          ...(schoolId ? { schoolId } : {}),
          ...(selectedPerson?.staffId ? { staffId: selectedPerson.staffId } : {}),
          fullName: fullName.trim(),
          phone: phone.trim(),
          email: email.trim().toLowerCase(),
          nationalIdNumber: nationalIdNumber.trim() || null,
          occupation: occupation.trim() || null,
          studentLinks: pendingLinks.map((p) => ({
            studentId: p.student.id,
            relationship: p.relationship,
            isPrimary: p.isPrimary,
            isEmergencyContact: p.isEmergencyContact,
          })),
        }),
      });
      notify(
        'success',
        `${res.guardian.fullName} added${pendingLinks.length > 0 ? ` with ${pendingLinks.length} linked student${pendingLinks.length === 1 ? '' : 's'}` : ''}.`
      );
      if (canViewGuardianDetails) {
        navigate(`/app/guardians/${encodeURIComponent(res.guardian.id)}`);
      } else {
        handleClearSelectedPerson();
        setPendingLinks([]);
        setStep(1);
        setMaxReachedStep(1);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save parent/guardian.';
      const extracted = extractApiFieldErrors(err);
      const mapped =
        Object.keys(extracted).length > 0
          ? extracted
          : inferFieldError(msg, [
              { test: /school/i, field: 'schoolId' },
              { test: /full name|name/i, field: 'fullName' },
              { test: /phone/i, field: 'phone' },
              { test: /email/i, field: 'email' },
              { test: /id\s*number|national\s*id/i, field: 'nationalIdNumber' },
              { test: /occupation/i, field: 'occupation' },
            ]);
      if (Object.keys(mapped).length > 0) {
        setFieldErrors(mapped);
        setStep(1);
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
      title="Add Parent / Guardian"
      breadcrumb="Students / Parents & Guardians / Add"
    >
      {loadingSchools ? (
        <div className="space-y-6">
          <PageHeader
            icon={Users}
            title="Add a parent or guardian"
            subtitle="Enter contact information, optionally link students across authorized schools, and save the profile."
            backAction={
              canViewGuardianDetails
                ? { label: 'Parents & Guardians', onClick: () => navigate('/app/guardians') }
                : undefined
            }
          />
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-14 text-center">
            <Loader2 className="w-6 h-6 animate-spin text-[#228B22] mx-auto mb-2" />
            <p className="text-sm text-slate-500 dark:text-slate-400">Loading parent setup…</p>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} onKeyDown={handleFormKeyDown} noValidate className="space-y-6">
          {/* Unified Identity Hero Header + Step Navigation */}
          <PageHeader
            initials={initials}
            mediaSize="lg"
            backAction={
              canViewGuardianDetails
                ? { label: 'Parents & Guardians', onClick: () => navigate('/app/guardians') }
                : undefined
            }
            breadcrumbs={[{ label: 'Add Parent / Guardian' }]}
            title={fullName.trim() || 'Add a parent or guardian'}
            subtitle="Enter contact information, optionally link students across authorized schools, and save the profile."
            meta={[
              selectedSchool?.name,
              phone.trim() ? <span className="font-mono tabular-nums">{phone.trim()}</span> : undefined,
              `${pendingLinks.length} ${pendingLinks.length === 1 ? 'linked student' : 'linked students'}`,
              `Step ${step} of ${wizardSteps.length}`,
            ]}
            aside={{
              label: 'Guardian record',
              value: 'Cross-school linking enabled',
            }}
            actions={
              canViewGuardianDetails ? (
                <button
                  type="button"
                  onClick={() => navigate('/app/guardians')}
                  className={PAGE_HEADER_SECONDARY_BTN}
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to list</span>
                </button>
              ) : undefined
            }
            footer={
              <div className="px-5 sm:px-6 pt-3 pb-3 bg-white dark:bg-slate-900">
                <StepWizardNav
                  ariaLabel="Parent and guardian setup steps"
                  steps={wizardSteps}
                  currentStep={step}
                  maxReachedStep={maxReachedStep}
                  disabled={submitting}
                  onSelectStep={(id) => goToStep(id as GuardianStep)}
                />
              </div>
            }
          />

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
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden animate-darasa-fade-in"
              >
                {/* Step 1: Contact & Profile */}
                {step === 1 && (
                  <>
                    <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800">
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                        Contact &amp; profile
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Primary contact details used for school communication, matching across schools, and portal access.
                      </p>
                    </div>

                    <div className="p-6 space-y-6">
                      {/* Existing Staff or Guardian Lookup */}
                      <div className="pb-5 border-b border-slate-100 dark:border-slate-800 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              Find existing staff or guardian
                            </h4>
                            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                              Optional — search by name, phone number, staff number, or ID number to pre-fill details.
                            </p>
                          </div>
                        </div>

                        {selectedPerson ? (
                          <div className="space-y-2">
                            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-9 h-9 rounded-lg bg-[#228B22]/10 dark:bg-[#4ade80]/15 text-[#1B6E1B] dark:text-[#4ade80] flex items-center justify-center shrink-0">
                                  {selectedPerson.entityType === 'STAFF' ? (
                                    <Briefcase className="w-4 h-4" />
                                  ) : (
                                    <Users className="w-4 h-4" />
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                    {selectedPerson.fullName}
                                    <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                                      · {selectedPerson.entityType === 'STAFF'
                                        ? `Staff ${selectedPerson.staffNumber ?? ''}`.trim()
                                        : 'Existing guardian'}
                                    </span>
                                  </p>
                                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                    {selectedPerson.schoolName}
                                    {selectedPerson.nationalIdNumber ? (
                                      <span className="font-mono tabular-nums">
                                        {' '}
                                        · ID {selectedPerson.nationalIdNumber}
                                      </span>
                                    ) : null}
                                    {selectedPerson.guardianId ? (
                                      <span className="text-[#1B6E1B] dark:text-[#4ade80]">
                                        {' '}
                                        · {selectedPerson.linkedStudentCount} linked{' '}
                                        {selectedPerson.linkedStudentCount === 1 ? 'student' : 'students'}
                                      </span>
                                    ) : null}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                {selectedPerson.staffId && canViewStaffDetails && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      navigate(`/app/staff/${encodeURIComponent(selectedPerson.staffId!)}`)
                                    }
                                    className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    <span>Open staff profile</span>
                                  </button>
                                )}
                                {selectedPerson.guardianId && canViewGuardianDetails && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      navigate(`/app/guardians/${encodeURIComponent(selectedPerson.guardianId!)}`)
                                    }
                                    className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    <span>
                                      {selectedPerson.staffId && canViewStaffDetails
                                        ? 'Open guardian profile'
                                        : 'Open profile'}
                                    </span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={handleClearSelectedPerson}
                                  className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 whitespace-nowrap"
                                >
                                  Clear
                                </button>
                              </div>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              Fields below are pre-filled and locked from the selected record. Click Clear to enter details manually.
                            </p>
                          </div>
                        ) : (
                          <SearchField<GuardianPersonLookupOption>
                            id="guardian-person-search"
                            value={personQuery}
                            onChange={setPersonQuery}
                            onSearch={setDebouncedPersonQuery}
                            onClear={() => {
                              setDebouncedPersonQuery('');
                              setPersonResults([]);
                              setHasSearchedPeople(false);
                            }}
                            placeholder="Search existing staff or guardian by name, phone, staff #, or ID number…"
                            ariaLabel="Search existing staff or guardian"
                            loading={searchingPeople}
                            hasSearched={hasSearchedPeople}
                            results={personResults}
                            getItemKey={(person) => `${person.entityType}-${person.id}`}
                            onSelectItem={handleSelectExistingPerson}
                            maxResultsHeightClassName="max-h-64"
                            resultsClassName="bg-white dark:bg-slate-950/30"
                            loadingState={
                              <div className="px-4 py-4 text-xs text-slate-500 dark:text-slate-400">
                                Searching staff and parents…
                              </div>
                            }
                            emptyState={
                              <div className="px-4 py-4 text-xs text-slate-500 dark:text-slate-400">
                                No matching staff or guardians found for “{personQuery.trim()}”. Enter details manually below.
                              </div>
                            }
                            renderItem={(person, { isActive, select }) => (
                              <div
                                className={`px-4 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                                  isActive
                                    ? 'bg-slate-50 dark:bg-slate-800/60'
                                    : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                                }`}
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="w-8 h-8 rounded-lg bg-[#228B22]/10 dark:bg-[#4ade80]/15 text-[#1B6E1B] dark:text-[#4ade80] font-display font-bold text-xs flex items-center justify-center shrink-0">
                                    {person.entityType === 'STAFF' ? (
                                      <Briefcase className="w-3.5 h-3.5" />
                                    ) : (
                                      getInitials(person.fullName, 'PG')
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                      {person.fullName}
                                      <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400">
                                        · {person.entityType === 'STAFF'
                                          ? `Staff ${person.staffNumber ?? ''}`.trim()
                                          : 'Guardian'}
                                      </span>
                                    </p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                      {[
                                        person.phone ?? '',
                                        person.nationalIdNumber ? `ID ${person.nationalIdNumber}` : '',
                                        person.schoolName,
                                        person.linkedStudentCount > 0
                                          ? `${person.linkedStudentCount} linked ${
                                              person.linkedStudentCount === 1 ? 'student' : 'students'
                                            }`
                                          : '',
                                      ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                    </p>
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={select}
                                  className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#228B22] hover:text-[#1B6E1B] dark:hover:border-[#4ade80] dark:hover:text-[#4ade80] whitespace-nowrap shrink-0 transition-colors"
                                >
                                  Select
                                </button>
                              </div>
                            )}
                          />
                        )}
                      </div>

                      {/* Combined Contact & Profile Fields */}
                      <div className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          {schools.length > 1 ? (
                            <div className="sm:col-span-2">
                              <FormFieldLabel htmlFor="guardian-school" label="Primary school" required />
                              <select
                                id="guardian-school"
                                value={schoolId}
                                disabled={isExistingPersonSelected}
                                aria-invalid={Boolean(fieldErrors.schoolId)}
                                onChange={(e) => {
                                  setSchoolId(e.target.value);
                                  setFieldErrors((p) => clearFieldError(p, 'schoolId'));
                                }}
                                required
                                className={isExistingPersonSelected ? `${READONLY_CLASS} cursor-not-allowed` : INPUT_CLASS}
                              >
                                {schools.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.name} ({s.code})
                                  </option>
                                ))}
                              </select>
                              <FieldError message={fieldErrors.schoolId} />
                              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                                Students from any of your authorized schools can be linked in the next step.
                              </p>
                            </div>
                          ) : selectedSchool ? (
                            <div className="sm:col-span-2">
                              <FormFieldLabel htmlFor="guardian-school-single" label="Primary school" />
                              <input
                                id="guardian-school-single"
                                type="text"
                                readOnly
                                value={`${selectedSchool.name} (${selectedSchool.code})`}
                                className={READONLY_CLASS}
                              />
                            </div>
                          ) : null}

                          <div className="sm:col-span-2">
                            <FormFieldLabel htmlFor="guardian-full-name" label="Full name" required />
                            <input
                              id="guardian-full-name"
                              type="text"
                              required
                              readOnly={isExistingPersonSelected}
                              aria-readonly={isExistingPersonSelected}
                              aria-invalid={Boolean(fieldErrors.fullName)}
                              value={fullName}
                              onChange={(e) => {
                                setFullName(e.target.value);
                                setFieldErrors((p) => clearFieldError(p, 'fullName'));
                              }}
                              placeholder="Mary Njeri Kamau"
                              className={isExistingPersonSelected ? READONLY_CLASS : INPUT_CLASS}
                            />
                            <FieldError message={fieldErrors.fullName} />
                          </div>

                          <div>
                            <FormFieldLabel htmlFor="guardian-phone" label="Phone number" required />
                            <input
                              id="guardian-phone"
                              type="tel"
                              required
                              readOnly={isExistingPersonSelected}
                              aria-readonly={isExistingPersonSelected}
                              aria-invalid={Boolean(fieldErrors.phone)}
                              value={phone}
                              onChange={(e) => {
                                setPhone(e.target.value);
                                setFieldErrors((p) => clearFieldError(p, 'phone'));
                              }}
                              placeholder="0712 345 678"
                              className={`${isExistingPersonSelected ? READONLY_CLASS : INPUT_CLASS} font-mono tabular-nums placeholder:font-sans`}
                            />
                            <FieldError message={fieldErrors.phone} />
                          </div>

                          <div>
                            <FormFieldLabel htmlFor="guardian-email" label="Email address" optional />
                            <input
                              id="guardian-email"
                              type="email"
                              readOnly={isExistingPersonSelected}
                              aria-readonly={isExistingPersonSelected}
                              aria-invalid={Boolean(fieldErrors.email)}
                              value={email}
                              onChange={(e) => {
                                setEmail(e.target.value);
                                setFieldErrors((p) => clearFieldError(p, 'email'));
                              }}
                              placeholder="mary.kamau@example.com"
                              className={isExistingPersonSelected ? READONLY_CLASS : INPUT_CLASS}
                            />
                            <FieldError message={fieldErrors.email} />
                          </div>

                          <div>
                            <FormFieldLabel htmlFor="guardian-national-id" label="ID number" optional />
                            <input
                              id="guardian-national-id"
                              type="text"
                              maxLength={40}
                              readOnly={isExistingPersonSelected}
                              aria-readonly={isExistingPersonSelected}
                              aria-invalid={Boolean(fieldErrors.nationalIdNumber)}
                              value={nationalIdNumber}
                              onChange={(e) => {
                                setNationalIdNumber(e.target.value);
                                setFieldErrors((p) => clearFieldError(p, 'nationalIdNumber'));
                              }}
                              placeholder="e.g. 28491032"
                              className={`${isExistingPersonSelected ? READONLY_CLASS : INPUT_CLASS} font-mono tabular-nums placeholder:font-sans`}
                            />
                            <FieldError message={fieldErrors.nationalIdNumber} />
                          </div>

                          <div>
                            <FormFieldLabel htmlFor="guardian-occupation" label="Occupation" optional />
                            <input
                              id="guardian-occupation"
                              type="text"
                              readOnly={isExistingPersonSelected}
                              aria-readonly={isExistingPersonSelected}
                              aria-invalid={Boolean(fieldErrors.occupation)}
                              value={occupation}
                              onChange={(e) => {
                                setOccupation(e.target.value);
                                setFieldErrors((p) => clearFieldError(p, 'occupation'));
                              }}
                              placeholder="Civil Engineer"
                              className={isExistingPersonSelected ? READONLY_CLASS : INPUT_CLASS}
                            />
                            <FieldError message={fieldErrors.occupation} />
                          </div>
                        </div>

                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Phone, email, and ID number are used to match this parent across schools and pre-fill portal account creation.
                        </p>
                      </div>
                    </div>
                  </>
                )}

                {/* Step 2: Link Students (shows available students + search & filter) */}
                {step === 2 && (
                  <>
                    <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                          Link students
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          Select one or more learners to connect with {fullName.trim() || 'this guardian'}, including learners across different schools.
                        </p>
                      </div>
                      {pendingLinks.length > 0 && (
                        <span className="text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80] tabular-nums whitespace-nowrap shrink-0">
                          {pendingLinks.length} selected
                          {distinctSchoolCount > 1 ? ` · ${distinctSchoolCount} schools` : ''}
                        </span>
                      )}
                    </div>

                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {/* Search-only student lookup (no default list of students) */}
                      <div className="p-6">
                        {!canViewStudentDetails ? (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Searching and linking students requires permission to view student details. You can continue and save the parent/guardian profile.
                          </p>
                        ) : (
                        <SearchField<LinkableStudentOption>
                          id="guardian-student-link-search"
                          value={studentQuery}
                          onChange={setStudentQuery}
                          onSearch={setDebouncedStudentQuery}
                          onClear={() => {
                            setDebouncedStudentQuery('');
                            setStudentResults([]);
                            setStudentLoadError(null);
                            setHasSearchedStudents(false);
                          }}
                          placeholder="Search student by name, admission #, or grade…"
                          ariaLabel="Search students to link"
                          loading={searchingStudents}
                          hasSearched={hasSearchedStudents}
                          error={studentLoadError}
                          onRetry={() =>
                            void fetchLinkableStudents(
                              studentQuery,
                              studentSchoolFilter,
                              selectedPerson?.guardianId
                            ).then((items) => setStudentResults(items))
                          }
                          inputWrapperClassName="relative flex-1 min-w-[220px] max-w-md"
                          toolbarRight={
                            schools.length > 1 ? (
                              <select
                                aria-label="Filter students by school"
                                value={studentSchoolFilter}
                                onChange={(e) => setStudentSchoolFilter(e.target.value)}
                                className="h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                              >
                                <option value="ALL">All authorized schools</option>
                                {schools.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.name}
                                  </option>
                                ))}
                              </select>
                            ) : undefined
                          }
                          emptyHint={
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              Search by student name or admission number above to find and add learners.
                            </p>
                          }
                          results={availableStudentResults}
                          getItemKey={(stu) => stu.id}
                          isItemDisabled={(stu) => Boolean(stu.alreadyLinked)}
                          onSelectItem={addStudentLink}
                          maxResultsHeightClassName="max-h-80"
                          resultsHeader={
                            <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              <span>
                                {searchingStudents
                                  ? 'Searching students…'
                                  : `${availableStudentResults.length} matching ${
                                      availableStudentResults.length === 1 ? 'student' : 'students'
                                    }`}
                              </span>
                              <span>Click Add to link to this parent</span>
                            </div>
                          }
                          loadingState={
                            <div className="divide-y divide-slate-100 dark:divide-slate-800">
                              {[0, 1].map((row) => (
                                <div
                                  key={row}
                                  className="px-4 py-3.5 flex items-center justify-between gap-3 animate-pulse"
                                >
                                  <div className="flex items-center gap-3">
                                    <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800" />
                                    <div className="space-y-1.5">
                                      <div className="h-3.5 w-36 rounded bg-slate-100 dark:bg-slate-800" />
                                      <div className="h-3 w-48 rounded bg-slate-100 dark:bg-slate-800" />
                                    </div>
                                  </div>
                                  <div className="h-8 w-16 rounded-lg bg-slate-100 dark:bg-slate-800" />
                                </div>
                              ))}
                            </div>
                          }
                          emptyState={
                            <div className="px-4 py-8 text-center space-y-1">
                              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                {sortedStudentResults.length > 0
                                  ? `All matching students for “${studentQuery.trim()}” have been added.`
                                  : `No students match “${studentQuery.trim()}”`}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {sortedStudentResults.length > 0
                                  ? 'Review or manage added learners in Selected students below.'
                                  : 'Try a different student name, admission number, or grade level.'}
                              </p>
                            </div>
                          }
                          renderItem={(stu, { isActive, select }) => {
                            const otherSchool = Boolean(schoolId && stu.schoolId !== schoolId);
                            return (
                              <div
                                className={`px-4 py-3 flex items-center justify-between gap-3 transition-colors ${
                                  isActive
                                    ? 'bg-slate-50 dark:bg-slate-800/60'
                                    : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                                }`}
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <div
                                    className={`w-9 h-9 rounded-lg font-display font-bold text-xs flex items-center justify-center shrink-0 ${
                                      otherSchool
                                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                        : 'bg-[#228B22]/10 dark:bg-[#4ade80]/15 text-[#1B6E1B] dark:text-[#4ade80]'
                                    }`}
                                  >
                                    {getInitials(stu.fullName, 'ST')}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                      <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                        {stu.fullName}
                                      </span>
                                      <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                                        {stu.admissionNumber}
                                      </span>
                                      {otherSchool && (
                                        <span className="text-[11px] font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                                          · Cross-school
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                      {stu.schoolName} · {stu.gradeLevel}
                                      {stu.stream ? ` ${stu.stream}` : ''} · {stu.campusName}
                                    </p>
                                  </div>
                                </div>

                                {stu.alreadyLinked ? (
                                  <span className="text-xs font-medium text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
                                    Already linked
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={select}
                                    className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#228B22] hover:text-[#1B6E1B] dark:hover:border-[#4ade80] dark:hover:text-[#4ade80] hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>Add</span>
                                  </button>
                                )}
                              </div>
                            );
                          }}
                        />
                        )}
                      </div>

                      {/* Selected students configuration (shown below search) */}
                      {pendingLinks.length > 0 && (
                        <div className="p-6 bg-slate-50/60 dark:bg-slate-950/30 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              Selected students ({pendingLinks.length})
                            </h4>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              Set relationship and contact priority
                            </span>
                          </div>

                          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                            {pendingLinks.map((item) => {
                              const isOtherSchool = Boolean(
                                schoolId && item.student.schoolId !== schoolId
                              );
                              return (
                                <div key={item.student.id} className="p-4 space-y-3">
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="flex items-center gap-3 min-w-0">
                                      <div className="w-9 h-9 rounded-lg bg-[#228B22]/10 dark:bg-[#4ade80]/15 text-[#1B6E1B] dark:text-[#4ade80] font-display font-bold text-xs flex items-center justify-center shrink-0">
                                        {getInitials(item.student.fullName, 'ST')}
                                      </div>
                                      <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                            {item.student.fullName}
                                          </p>
                                          <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                                            {item.student.admissionNumber}
                                          </span>
                                          {isOtherSchool && (
                                            <span className="text-[11px] font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                                              · Cross-school
                                            </span>
                                          )}
                                        </div>
                                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                          {item.student.schoolName} · {item.student.gradeLevel}
                                          {item.student.stream ? ` ${item.student.stream}` : ''} ·{' '}
                                          {item.student.campusName}
                                        </p>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => removeStudentLink(item.student.id)}
                                      aria-label={`Remove ${item.student.fullName}`}
                                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors shrink-0"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-4 pl-12">
                                    <select
                                      value={item.relationship}
                                      onChange={(e) =>
                                        updateStudentLink(item.student.id, {
                                          relationship: e.target.value as GuardianRelationship,
                                        })
                                      }
                                      aria-label={`Relationship to ${item.student.fullName}`}
                                      className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                                    >
                                      {RELATIONSHIP_OPTIONS.map((opt) => (
                                        <option key={opt.value} value={opt.value}>
                                          {opt.label}
                                        </option>
                                      ))}
                                    </select>

                                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={item.isPrimary}
                                        onChange={(e) =>
                                          updateStudentLink(item.student.id, {
                                            isPrimary: e.target.checked,
                                          })
                                        }
                                        className="rounded border-slate-300 text-[#228B22] focus:ring-[#228B22]"
                                      />
                                      <span>Primary guardian</span>
                                    </label>

                                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={item.isEmergencyContact}
                                        onChange={(e) =>
                                          updateStudentLink(item.student.id, {
                                            isEmergencyContact: e.target.checked,
                                          })
                                        }
                                        className="rounded border-slate-300 text-[#228B22] focus:ring-[#228B22]"
                                      />
                                      <span>Emergency contact</span>
                                    </label>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}

                {/* Step 3: Review & Save */}
                {step === 3 && (
                  <>
                    <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800">
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                        Review &amp; save
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Confirm the parent / guardian details and linked students before saving.
                      </p>
                    </div>

                    <div className="px-6 py-2 divide-y divide-slate-200 dark:divide-slate-800">
                      <section className="py-5">
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            01. Contact &amp; profile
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
                          {selectedPerson && (
                            <ReviewRow
                              label="Matched record"
                              value={
                                selectedPerson.entityType === 'STAFF'
                                  ? `Staff ${selectedPerson.staffNumber ?? ''} · ${selectedPerson.fullName}`.trim()
                                  : `Existing guardian · ${selectedPerson.fullName}`
                              }
                            />
                          )}
                          {selectedSchool && (
                            <ReviewRow
                              label="Primary school"
                              value={`${selectedSchool.name} (${selectedSchool.code})`}
                            />
                          )}
                          <ReviewRow label="Full name" value={fullName.trim()} />
                          <ReviewRow label="ID number" value={nationalIdNumber.trim() || 'Not provided'} mono={Boolean(nationalIdNumber.trim())} />
                          <ReviewRow label="Phone number" value={phone.trim()} mono />
                          <ReviewRow label="Email address" value={email.trim() || 'Not provided'} />
                          <ReviewRow label="Occupation" value={occupation.trim() || 'Not provided'} />
                        </dl>
                      </section>

                      <section className="py-5">
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            02. Linked students ({pendingLinks.length})
                          </h4>
                          <button
                            type="button"
                            onClick={() => goToStep(2)}
                            className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                          >
                            Edit
                          </button>
                        </div>
                        {pendingLinks.length === 0 ? (
                          <p className="py-2 text-xs text-slate-500 dark:text-slate-400">
                            No students linked yet. You can connect learners anytime from the guardian profile.
                          </p>
                        ) : (
                          <dl className="divide-y divide-slate-100 dark:divide-slate-800/70">
                            {pendingLinks.map((item) => (
                              <ReviewRow
                                key={item.student.id}
                                label={`${item.student.fullName} (${item.student.admissionNumber})`}
                                value={[
                                  RELATIONSHIP_LABELS[item.relationship],
                                  item.student.schoolName,
                                  `${item.student.gradeLevel}${item.student.stream ? ` ${item.student.stream}` : ''}`,
                                  item.isPrimary ? 'Primary' : '',
                                  item.isEmergencyContact ? 'Emergency' : '',
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              />
                            ))}
                          </dl>
                        )}
                      </section>

                      <div className="py-4 flex items-start gap-2.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        <ShieldCheck className="w-4 h-4 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                        <span>
                          After saving, you can open the Portal account tab on this guardian&apos;s profile to create a pre-filled sign-in account.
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
                  nextLabel={step === 2 ? 'Review details' : 'Continue'}
                  submitLabel={selectedPerson?.guardianId ? 'Update & link guardian' : 'Save parent / guardian'}
                  submittingLabel="Saving…"
                  submitting={submitting}
                  helperText={
                    step === 2
                      ? 'Optional step — you can continue without linking students now.'
                      : undefined
                  }
                  onBack={handleBack}
                  onNext={handleNext}
                  onCancel={() => navigate(canViewGuardianDetails ? '/app/guardians' : '/app')}
                />
              </div>
            </div>

            {/* Sticky Preview & Step Progress Sidebar */}
            <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-6">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center gap-3.5">
                  <div className="w-12 h-12 rounded-xl bg-[#228B22]/10 dark:bg-[#4ade80]/15 text-[#1B6E1B] dark:text-[#4ade80] font-display font-bold text-base flex items-center justify-center shrink-0">
                    {initials}
                  </div>
                  <div className="min-w-0">
                    <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {fullName.trim() || 'New Parent / Guardian'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {occupation.trim() || 'Parent / Guardian'}
                    </p>
                  </div>
                </div>

                <dl className="px-6 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  <div className="py-3 flex items-center justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">Primary school</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 text-right truncate">
                      {selectedSchool?.name ?? '—'}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">ID number</dt>
                    <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100 text-right truncate">
                      {nationalIdNumber.trim() || 'Not provided'}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">Phone</dt>
                    <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100 text-right truncate">
                      {phone.trim() || '—'}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">Email</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 text-right truncate">
                      {email.trim() || 'Not provided'}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">Linked students</dt>
                    <dd className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                      {pendingLinks.length}
                      {distinctSchoolCount > 1 ? ` (${distinctSchoolCount} schools)` : ''}
                    </dd>
                  </div>
                </dl>

                {pendingLinks.length > 0 && (
                  <div className="px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Selected learners
                    </p>
                    <ul className="space-y-1">
                      {pendingLinks.slice(0, 4).map((item) => (
                        <li
                          key={item.student.id}
                          className="text-xs text-slate-700 dark:text-slate-300 truncate flex items-center justify-between gap-2"
                        >
                          <span className="truncate">{item.student.fullName}</span>
                          <span className="text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
                            {RELATIONSHIP_LABELS[item.relationship]}
                          </span>
                        </li>
                      ))}
                      {pendingLinks.length > 4 && (
                        <li className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          +{pendingLinks.length - 4} more
                        </li>
                      )}
                    </ul>
                  </div>
                )}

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
                        onClick={() => goToStep(item.id as GuardianStep)}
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
                            {isCurrent ? 'Current' : item.optional ? 'Optional' : 'Final'}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </aside>
          </div>
        </form>
      )}
    </AppShell>
  );
}
