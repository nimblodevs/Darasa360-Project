import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import type {
  CampusRecord,
  EmploymentType,
  SchoolRecord,
  StaffCategory,
  StaffGender,
} from '@shared/types.ts';
import { KENYA_COUNTIES, getSubCountiesForCounty } from '@shared/kenyaLocations.ts';
import { AppShell } from '../components/AppShell.tsx';
import { DatePicker } from '../components/DatePicker.tsx';
import { DepartmentCombobox } from '../components/DepartmentCombobox.tsx';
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

type StaffStep = 1 | 2 | 3 | 4;

const STAFF_CATEGORIES: Array<{ value: StaffCategory; label: string }> = [
  { value: 'TEACHING', label: 'Teaching' },
  { value: 'ADMINISTRATION', label: 'Administration' },
  { value: 'NON_TEACHING', label: 'Non-teaching' },
  { value: 'SUPPORT', label: 'Support' },
];

const STAFF_CATEGORY_LABELS: Record<StaffCategory, string> = {
  TEACHING: 'Teaching',
  ADMINISTRATION: 'Administration',
  NON_TEACHING: 'Non-teaching',
  SUPPORT: 'Support',
};

const GENDER_LABELS: Record<StaffGender, string> = {
  FEMALE: 'Female',
  MALE: 'Male',
  OTHER: 'Other',
};

const EMPLOYMENT_OPTIONS: Array<{ value: EmploymentType; label: string; hint: string }> = [
  { value: 'PERMANENT', label: 'Permanent', hint: 'Full-time ongoing contract' },
  { value: 'CONTRACT', label: 'Contract', hint: 'Fixed-term engagement' },
  { value: 'PART_TIME', label: 'Part-time', hint: 'Reduced weekly hours' },
  { value: 'INTERN', label: 'Intern', hint: 'Training or teaching attachment' },
];

const QUALIFICATION_OPTIONS = [
  'PhD',
  "Master's Degree",
  "Bachelor's of Education",
  "Bachelor's Degree",
  'Postgraduate Diploma in Education (PGDE)',
  'Higher Diploma',
  'Diploma',
  'Certificate',
  'Other',
];

const EMERGENCY_RELATIONSHIPS = [
  'Spouse',
  'Parent',
  'Sibling',
  'Child',
  'Relative',
  'Colleague',
  'Friend',
  'Other',
];

const INPUT_CLASS =
  'w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25 transition-colors';

const READONLY_CLASS =
  'w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 text-sm text-slate-600 dark:text-slate-300 cursor-default focus:outline-none';

function getTodayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function calculateAge(dateOfBirth: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) return null;
  const [y, m, d] = dateOfBirth.split('-').map(Number);
  const dob = new Date(y, m - 1, d);
  if (
    Number.isNaN(dob.getTime()) ||
    dob.getFullYear() !== y ||
    dob.getMonth() !== m - 1 ||
    dob.getDate() !== d
  ) {
    return null;
  }
  const today = new Date();
  if (dob > today) return null;
  let age = today.getFullYear() - y;
  const monthDiff = today.getMonth() - (m - 1);
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < d)) {
    age -= 1;
  }
  return age >= 0 ? age : null;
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

export function AddStaffPage() {
  const { user, activeContext, contexts } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();
  const verificationPolicy = useContactVerificationPolicy();

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const organizationId = activeContext?.organizationId ?? contexts[0]?.organizationId ?? null;

  const [step, setStep] = useState<StaffStep>(1);
  const [maxReachedStep, setMaxReachedStep] = useState<StaffStep>(1);

  const [schools, setSchools] = useState<SchoolRecord[]>([]);
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);
  const [loadingSchools, setLoadingSchools] = useState(true);

  // Step 1: Personal Details, Contact & Address
  const [selectedSchoolId, setSelectedSchoolId] = useState('');
  const [campusId, setCampusId] = useState('');
  const [fullName, setFullName] = useState('');
  const [gender, setGender] = useState<StaffGender | ''>('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [nationalIdNumber, setNationalIdNumber] = useState('');
  const [nationality, setNationality] = useState('Kenyan');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [alternativePhone, setAlternativePhone] = useState('');
  const [county, setCounty] = useState('');
  const [subCounty, setSubCounty] = useState('');
  const [homeAddress, setHomeAddress] = useState('');

  // Step 2: Role & Employment Terms
  const [staffCategory, setStaffCategory] = useState<StaffCategory>('TEACHING');
  const [designation, setDesignation] = useState('');
  const [department, setDepartment] = useState('');
  const [employmentType, setEmploymentType] = useState<EmploymentType>('PERMANENT');
  const [hireDate, setHireDate] = useState(getTodayIso);
  const [contractEndDate, setContractEndDate] = useState('');
  const [reportingTo, setReportingTo] = useState('');
  const [tscNumber, setTscNumber] = useState('');
  const [highestQualification, setHighestQualification] = useState('');
  const [kraPin, setKraPin] = useState('');

  // Step 3: Emergency Contact (Optional)
  const [emergencyContactName, setEmergencyContactName] = useState('');
  const [emergencyContactRelationship, setEmergencyContactRelationship] = useState('');
  const [emergencyContactPhone, setEmergencyContactPhone] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const emailOtp = useContactOtpVerification({
    kind: 'email',
    value: email,
    contextLabel: fullName.trim() || undefined,
    enabled: true,
    onNotify: notify,
  });

  const phoneOtp = useContactOtpVerification({
    kind: 'phone',
    value: phone,
    contextLabel: fullName.trim() || undefined,
    enabled: true,
    onNotify: notify,
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingSchools(true);
      try {
        const res = isPlatformAdmin
          ? await apiFetch<{ schools: SchoolRecord[] }>('/platform/schools')
          : organizationId
            ? await apiFetch<{ schools: SchoolRecord[] }>(`/organizations/${organizationId}/schools`)
            : { schools: [] };
        if (cancelled) return;
        const list = res.schools ?? [];
        setSchools(list);
        const preferred =
          (activeContext?.schoolId && list.some((s) => s.id === activeContext.schoolId)
            ? activeContext.schoolId
            : list[0]?.id) ?? '';
        setSelectedSchoolId(preferred);
      } catch (err) {
        if (!cancelled) notify('error', err instanceof Error ? err.message : 'Unable to load schools.');
      } finally {
        if (!cancelled) setLoadingSchools(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isPlatformAdmin, organizationId, activeContext?.schoolId, notify]);

  useEffect(() => {
    if (!selectedSchoolId) {
      setCampuses([]);
      setCampusId('');
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch<{ campuses: CampusRecord[] }>(
          `/schools/${selectedSchoolId}/campuses`
        );
        if (cancelled) return;
        const list = (res.campuses ?? []).filter((c) => c.status === 'ACTIVE');
        setCampuses(list);
        const preferred =
          (activeContext?.campusId && list.some((c) => c.id === activeContext.campusId)
            ? activeContext.campusId
            : list[0]?.id) ?? '';
        setCampusId(preferred);
      } catch {
        if (!cancelled) {
          setCampuses([]);
          setCampusId('');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedSchoolId, activeContext?.campusId]);

  const selectedSchool = useMemo(
    () => schools.find((s) => s.id === selectedSchoolId) ?? null,
    [schools, selectedSchoolId]
  );
  const selectedCampus = useMemo(
    () => campuses.find((c) => c.id === campusId) ?? null,
    [campuses, campusId]
  );
  const subCountiesForCounty = useMemo(
    () => (county ? getSubCountiesForCounty(county) : []),
    [county]
  );
  const staffAge = useMemo(() => calculateAge(dateOfBirth), [dateOfBirth]);
  const staffAgeLabel = staffAge !== null ? `${staffAge} ${staffAge === 1 ? 'year' : 'years'}` : '—';

  const initials = useMemo(() => {
    const parts = fullName.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'ST';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }, [fullName]);

  const employmentLabel =
    EMPLOYMENT_OPTIONS.find((o) => o.value === employmentType)?.label ?? employmentType;
  const showsContractEnd = employmentType === 'CONTRACT' || employmentType === 'INTERN';

  const stepStatus = useMemo(() => {
    const emailValid = Boolean(email.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()));
    const emailOk = emailValid && (!verificationPolicy.requireEmail || emailOtp.verified);
    const phoneOk = !verificationPolicy.requirePhone || !phone.trim() || phoneOtp.verified;
    const personalDone = Boolean(
      selectedSchoolId && fullName.trim().length >= 2 && emailOk && phoneOk
    );
    const roleDone = Boolean(designation.trim().length >= 2);
    const emergencyDone = Boolean(emergencyContactName.trim() || emergencyContactPhone.trim());
    return {
      1: personalDone,
      2: roleDone,
      3: emergencyDone,
      4: personalDone && roleDone,
    };
  }, [
    selectedSchoolId,
    fullName,
    email,
    phone,
    verificationPolicy.requireEmail,
    verificationPolicy.requirePhone,
    emailOtp.verified,
    phoneOtp.verified,
    designation,
    emergencyContactName,
    emergencyContactPhone,
  ]);

  const wizardSteps: WizardStepItem[] = useMemo(
    () => [
      { id: 1, label: 'Personal details', complete: stepStatus[1] },
      { id: 2, label: 'Role & terms', complete: stepStatus[2] },
      { id: 3, label: 'Emergency contact', optional: true, complete: stepStatus[3] },
      { id: 4, label: 'Review', complete: false },
    ],
    [stepStatus]
  );

  const getStepErrors = (targetStep: StaffStep): FieldErrors => {
    const errors: FieldErrors = {};
    if (targetStep === 1) {
      if (!selectedSchoolId) errors.schoolId = 'Select a school for this staff member.';
      if (fullName.trim().length < 2) errors.fullName = 'Full name is required (at least 2 characters).';
      if (dateOfBirth && dateOfBirth > getTodayIso()) {
        errors.dateOfBirth = 'Date of birth cannot be in the future.';
      }
      if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        errors.email = 'Enter a valid work email address.';
      } else if (verificationPolicy.requireEmail && !emailOtp.verified) {
        errors.email = 'Verify this email address before continuing.';
      }
      if (verificationPolicy.requirePhone && phone.trim() && !phoneOtp.verified) {
        errors.phone = 'Verify this phone number before continuing.';
      }
      if (alternativePhone.trim() && alternativePhone.trim().length < 7) {
        errors.alternativePhone = 'Enter a valid alternative phone number or leave it blank.';
      }
    } else if (targetStep === 2) {
      if (designation.trim().length < 2) {
        errors.designation = 'Designation / role title is required.';
      }
      if (showsContractEnd && contractEndDate && hireDate && contractEndDate < hireDate) {
        errors.contractEndDate = 'Contract end date cannot be earlier than the hire date.';
      }
    } else if (targetStep === 3) {
      if (emergencyContactPhone.trim() && emergencyContactPhone.trim().length < 7) {
        errors.emergencyContactPhone = 'Enter a valid phone number (at least 7 digits).';
      }
    }
    return errors;
  };

  const getStepForField = (fieldKey: string): StaffStep => {
    if (
      [
        'designation',
        'department',
        'employmentType',
        'staffCategory',
        'hireDate',
        'contractEndDate',
        'reportingTo',
        'tscNumber',
        'highestQualification',
        'kraPin',
      ].includes(fieldKey)
    ) {
      return 2;
    }
    if (
      ['emergencyContactName', 'emergencyContactRelationship', 'emergencyContactPhone'].includes(
        fieldKey
      )
    ) {
      return 3;
    }
    return 1;
  };

  const goToStep = (next: StaffStep) => {
    if (next === step || submitting) return;
    setFormError(null);

    if (next < step) {
      setStep(next);
      return;
    }

    for (let s = step; s < next; s += 1) {
      const errs = getStepErrors(s as StaffStep);
      if (Object.keys(errs).length > 0) {
        setStep(s as StaffStep);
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
    if (step < 4) goToStep((step + 1) as StaffStep);
  };

  const handleBack = () => {
    if (step > 1) {
      setFormError(null);
      setStep((step - 1) as StaffStep);
    }
  };

  const handleFormKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (
      e.key === 'Enter' &&
      step < 4 &&
      e.target instanceof HTMLElement &&
      e.target.tagName !== 'TEXTAREA' &&
      e.target.tagName !== 'BUTTON'
    ) {
      e.preventDefault();
      handleNext();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step < 4) {
      handleNext();
      return;
    }
    setFormError(null);

    for (const s of [1, 2, 3] as StaffStep[]) {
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
      const res = await apiFetch<{ staff?: { id: string; fullName: string; staffNumber: string } }>(
        `/schools/${selectedSchoolId}/staff`,
        {
          method: 'POST',
          body: JSON.stringify({
            ...(campuses.length > 1 && campusId ? { campusId } : {}),
            // staffNumber is intentionally omitted so the server assigns a unique ID automatically.
            fullName: fullName.trim(),
            email: email.trim().toLowerCase(),
            phone: phone.trim() || null,
            alternativePhone: alternativePhone.trim() || null,
            gender: gender || null,
            dateOfBirth: dateOfBirth || null,
            nationalIdNumber: nationalIdNumber.trim() || null,
            nationality: nationality.trim() || null,
            county: county || null,
            subCounty: subCounty || null,
            homeAddress: homeAddress.trim() || null,
            staffCategory,
            department: department.trim() || null,
            designation: designation.trim(),
            employmentType,
            hireDate: hireDate || null,
            contractEndDate: showsContractEnd && contractEndDate ? contractEndDate : null,
            reportingTo: reportingTo.trim() || null,
            tscNumber: tscNumber.trim().toUpperCase() || null,
            highestQualification: highestQualification || null,
            kraPin: kraPin.trim().toUpperCase() || null,
            emergencyContactName: emergencyContactName.trim() || null,
            emergencyContactRelationship: emergencyContactRelationship || null,
            emergencyContactPhone: emergencyContactPhone.trim() || null,
            ...(verificationPolicy.requireEmail && emailOtp.verificationToken
              ? { emailVerificationToken: emailOtp.verificationToken }
              : {}),
            ...(phoneOtp.verificationToken
              ? { phoneVerificationToken: phoneOtp.verificationToken }
              : {}),
          }),
        }
      );
      const assignedLabel = res.staff?.staffNumber ? ` (${res.staff.staffNumber})` : '';
      notify(
        'success',
        `Added ${fullName.trim()}${assignedLabel} to staff directory.`
      );
      if (res.staff?.id) {
        navigate(`/app/staff/${encodeURIComponent(res.staff.id)}`);
      } else {
        navigate('/app/staff/list');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to add staff profile.';
      const extracted = extractApiFieldErrors(err);
      const mapped =
        Object.keys(extracted).length > 0
          ? extracted
          : inferFieldError(msg, [
              { test: /email/i, field: 'email' },
              { test: /alternative phone/i, field: 'alternativePhone' },
              { test: /emergency.*phone/i, field: 'emergencyContactPhone' },
              { test: /phone/i, field: 'phone' },
              { test: /full name|name/i, field: 'fullName' },
              { test: /birth|dob/i, field: 'dateOfBirth' },
              { test: /designation|title/i, field: 'designation' },
              { test: /contract/i, field: 'contractEndDate' },
              { test: /school/i, field: 'schoolId' },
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
      title="Add Staff"
      breadcrumb="Human Resource / Add Staff"
    >
      {loadingSchools ? (
        <div className="space-y-6">
          <PageHeader
            initials={initials}
            title="Add a staff member"
            subtitle="Enter personal, contact, role, and emergency details."
            backAction={{ label: 'Human Resource', onClick: () => navigate('/app/staff/list') }}
          />
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-14 text-center">
            <Loader2 className="w-6 h-6 animate-spin text-[#228B22] mx-auto mb-2" />
            <p className="text-sm text-slate-500 dark:text-slate-400">Loading staff onboarding…</p>
          </div>
        </div>
      ) : schools.length === 0 ? (
        <div className="space-y-6">
          <PageHeader
            initials={initials}
            title="Add a staff member"
            subtitle="Enter personal, contact, role, and emergency details."
            backAction={{ label: 'Human Resource', onClick: () => navigate('/app/staff/list') }}
          />
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center max-w-xl mx-auto">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              No schools available
            </h2>
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
              Create or switch to a school before adding staff members.
            </p>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} onKeyDown={handleFormKeyDown} noValidate className="space-y-6">
          {/* Unified Identity Hero Header + Step Navigation */}
          <PageHeader
            initials={initials}
            mediaSize="lg"
            backAction={{
              label: 'Human Resource',
              onClick: () => navigate('/app/staff/list'),
            }}
            breadcrumbs={[{ label: 'Add Staff' }]}
            title={fullName.trim() || 'Add a staff member'}
            subtitle="Enter personal, contact, role, and emergency details. Staff number is assigned automatically on save."
            meta={[
              selectedSchool?.name,
              selectedCampus?.name,
              STAFF_CATEGORY_LABELS[staffCategory],
              designation.trim() || undefined,
              `Step ${step} of ${wizardSteps.length}`,
            ]}
            aside={{
              label: 'Auto-generated staff number',
              value: employmentLabel,
            }}
            actions={
              <button
                type="button"
                onClick={() => navigate('/app/staff/list')}
                className={PAGE_HEADER_SECONDARY_BTN}
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Staff list</span>
              </button>
            }
            footer={
              <div className="px-5 sm:px-6 pt-3 pb-3 bg-white dark:bg-slate-900">
                <StepWizardNav
                  ariaLabel="Staff onboarding steps"
                  steps={wizardSteps}
                  currentStep={step}
                  maxReachedStep={maxReachedStep}
                  disabled={submitting}
                  onSelectStep={(id) => goToStep(id as StaffStep)}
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
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-darasa-fade-in"
              >
                {/* Step 1: Personal Details, Contact & Address */}
                {step === 1 && (
                  <>
                    <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800">
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                        Personal details
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        School assignment, identity, age, contact numbers, and residential address.
                      </p>
                    </div>

                    <div className="p-6 space-y-6">
                      {/* School & Branch */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <FormFieldLabel htmlFor="stf-school" label="School" required />
                          <select
                            id="stf-school"
                            value={selectedSchoolId}
                            aria-invalid={Boolean(fieldErrors.schoolId)}
                            onChange={(e) => {
                              setSelectedSchoolId(e.target.value);
                              setFieldErrors((p) => clearFieldError(p, 'schoolId'));
                            }}
                            required
                            className={INPUT_CLASS}
                          >
                            {schools.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name} ({s.code})
                              </option>
                            ))}
                          </select>
                          <FieldError message={fieldErrors.schoolId} />
                        </div>

                        {campuses.length > 1 ? (
                          <div>
                            <FormFieldLabel htmlFor="stf-campus" label="Branch / campus" required />
                            <select
                              id="stf-campus"
                              value={campusId}
                              onChange={(e) => setCampusId(e.target.value)}
                              required
                              className={INPUT_CLASS}
                            >
                              {campuses.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        ) : (
                          <div>
                            <FormFieldLabel htmlFor="stf-campus-single" label="Branch / campus" />
                            <input
                              id="stf-campus-single"
                              type="text"
                              readOnly
                              value={selectedCampus?.name ?? 'Main Campus'}
                              className={READONLY_CLASS}
                            />
                          </div>
                        )}
                      </div>

                      {/* Identity & Age */}
                      <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
                        <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Identity &amp; age
                        </h4>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="sm:col-span-2">
                            <FormFieldLabel htmlFor="stf-name" label="Full name" required />
                            <input
                              id="stf-name"
                              required
                              aria-invalid={Boolean(fieldErrors.fullName)}
                              value={fullName}
                              onChange={(e) => {
                                setFullName(e.target.value);
                                setFieldErrors((p) => clearFieldError(p, 'fullName'));
                              }}
                              placeholder="e.g. Grace Muthoni Kariuki"
                              className={INPUT_CLASS}
                            />
                            <FieldError message={fieldErrors.fullName} />
                          </div>

                          <div>
                            <FormFieldLabel htmlFor="stf-gender" label="Gender" optional />
                            <select
                              id="stf-gender"
                              value={gender}
                              onChange={(e) => setGender(e.target.value as StaffGender | '')}
                              className={INPUT_CLASS}
                            >
                              <option value="">Select gender</option>
                              <option value="FEMALE">Female</option>
                              <option value="MALE">Male</option>
                              <option value="OTHER">Other</option>
                            </select>
                          </div>

                          <div className="grid grid-cols-3 gap-3">
                            <div className="col-span-2">
                              <FormFieldLabel label="Date of birth" optional />
                              <DatePicker
                                value={dateOfBirth}
                                ariaLabel="Staff date of birth"
                                onChange={(val) => {
                                  setDateOfBirth(val);
                                  setFieldErrors((p) => clearFieldError(p, 'dateOfBirth'));
                                }}
                              />
                              <FieldError message={fieldErrors.dateOfBirth} />
                            </div>
                            <div>
                              <FormFieldLabel htmlFor="stf-age" label="Age" />
                              <input
                                id="stf-age"
                                type="text"
                                readOnly
                                value={staffAgeLabel}
                                className={`${READONLY_CLASS} font-mono tabular-nums`}
                              />
                            </div>
                          </div>

                          <div>
                            <FormFieldLabel
                              htmlFor="stf-national-id"
                              label="ID number"
                              optional
                            />
                            <input
                              id="stf-national-id"
                              value={nationalIdNumber}
                              onChange={(e) => setNationalIdNumber(e.target.value)}
                              placeholder="e.g. 28491032"
                              className={`${INPUT_CLASS} font-mono tabular-nums`}
                            />
                          </div>

                          <div>
                            <FormFieldLabel htmlFor="stf-nationality" label="Nationality" optional />
                            <input
                              id="stf-nationality"
                              value={nationality}
                              onChange={(e) => setNationality(e.target.value)}
                              placeholder="e.g. Kenyan"
                              className={INPUT_CLASS}
                            />
                          </div>
                        </div>
                      </div>

                      {/* Contact & Address */}
                      <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
                        <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Contact &amp; address
                        </h4>

                        <VerifiedContactField
                          id="stf-email"
                          label="Work email"
                          type="email"
                          value={email}
                          placeholder="grace.muthoni@school.ac.ke"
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
                          otpAriaLabel="Staff email verification code"
                          verifiedLabel="Verified staff email"
                          onChange={(val) => {
                            emailOtp.handleValueChange(val);
                            setEmail(val);
                            setFieldErrors((p) => clearFieldError(p, 'email'));
                          }}
                          onSendOtp={emailOtp.sendOtp}
                          onOtpChange={emailOtp.setOtp}
                          onConfirmOtp={emailOtp.confirmOtp}
                        />
                        <FieldError message={fieldErrors.email} className="-mt-2.5" />

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <VerifiedContactField
                              id="stf-phone"
                              label="Phone number"
                              type="tel"
                              value={phone}
                              placeholder="0712 345 678"
                              maxLength={30}
                              required={false}
                              showVerify={verificationPolicy.requirePhone && phone.trim().length > 0}
                              canVerify={phoneOtp.canVerify}
                              verified={phoneOtp.verified}
                              checking={phoneOtp.checking}
                              otpSent={phoneOtp.otpSent}
                              otp={phoneOtp.otp}
                              otpSending={phoneOtp.otpSending}
                              otpVerifying={phoneOtp.otpVerifying}
                              otpError={phoneOtp.otpError}
                              otpPreview={phoneOtp.otpPreview}
                              previewHint="Enter the 6-digit SMS code sent to this phone."
                              cooldownRemaining={phoneOtp.cooldownRemaining}
                              otpAriaLabel="Staff phone verification code"
                              verifiedLabel="Verified staff phone"
                              onChange={(val) => {
                                phoneOtp.handleValueChange(val);
                                setPhone(val);
                                setFieldErrors((p) => clearFieldError(p, 'phone'));
                              }}
                              onSendOtp={phoneOtp.sendOtp}
                              onOtpChange={phoneOtp.setOtp}
                              onConfirmOtp={phoneOtp.confirmOtp}
                            />
                            <FieldError message={fieldErrors.phone} />
                          </div>

                          <div>
                            <FormFieldLabel
                              htmlFor="stf-alt-phone"
                              label="Alternative phone number"
                              optional
                            />
                            <input
                              id="stf-alt-phone"
                              type="tel"
                              maxLength={30}
                              aria-invalid={Boolean(fieldErrors.alternativePhone)}
                              value={alternativePhone}
                              onChange={(e) => {
                                setAlternativePhone(e.target.value);
                                setFieldErrors((p) => clearFieldError(p, 'alternativePhone'));
                              }}
                              placeholder="0720 000 000"
                              className={`${INPUT_CLASS} font-mono tabular-nums`}
                            />
                            <FieldError message={fieldErrors.alternativePhone} />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <FormFieldLabel htmlFor="stf-county" label="County" optional />
                            <select
                              id="stf-county"
                              value={county}
                              onChange={(e) => {
                                setCounty(e.target.value);
                                setSubCounty('');
                              }}
                              className={INPUT_CLASS}
                            >
                              <option value="">Select county</option>
                              {KENYA_COUNTIES.map((c) => (
                                <option key={c.code} value={c.name}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <FormFieldLabel htmlFor="stf-sub-county" label="Sub-county" optional />
                            <select
                              id="stf-sub-county"
                              value={subCounty}
                              disabled={!county}
                              onChange={(e) => setSubCounty(e.target.value)}
                              className={`${INPUT_CLASS} disabled:opacity-60`}
                            >
                              <option value="">
                                {county ? 'Select sub-county' : 'Select county first'}
                              </option>
                              {subCountiesForCounty.map((sc) => (
                                <option key={sc} value={sc}>
                                  {sc}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div>
                          <FormFieldLabel
                            htmlFor="stf-address"
                            label="Home address / estate"
                            optional
                          />
                          <input
                            id="stf-address"
                            value={homeAddress}
                            onChange={(e) => setHomeAddress(e.target.value)}
                            placeholder="Estate, road, apartment, or P.O. Box"
                            className={INPUT_CLASS}
                          />
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {/* Step 2: Role, Department & Employment Terms */}
                {step === 2 && (
                  <>
                    <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800">
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                        Role &amp; employment terms
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Define role category, department, contract timeline, and professional credentials.
                      </p>
                    </div>

                    <div className="p-6 space-y-6">
                      <div>
                        <FormFieldLabel label="Staff category" required />
                        <div
                          role="group"
                          aria-label="Staff category"
                          className="mt-1.5 grid grid-cols-2 sm:grid-cols-4 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 gap-1"
                        >
                          {STAFF_CATEGORIES.map((cat) => {
                            const active = staffCategory === cat.value;
                            return (
                              <button
                                key={cat.value}
                                type="button"
                                aria-pressed={active}
                                onClick={() => setStaffCategory(cat.value)}
                                className={`h-8 px-2.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                                  active
                                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                                }`}
                              >
                                {cat.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <FormFieldLabel htmlFor="stf-designation" label="Designation / title" required />
                          <input
                            id="stf-designation"
                            required
                            aria-invalid={Boolean(fieldErrors.designation)}
                            value={designation}
                            onChange={(e) => {
                              setDesignation(e.target.value);
                              setFieldErrors((p) => clearFieldError(p, 'designation'));
                            }}
                            placeholder={
                              staffCategory === 'TEACHING'
                                ? 'e.g. Senior Mathematics Teacher'
                                : staffCategory === 'ADMINISTRATION'
                                  ? 'e.g. Deputy Principal'
                                  : staffCategory === 'SUPPORT'
                                    ? 'e.g. Laboratory Technician'
                                    : 'e.g. School Bursar'
                            }
                            className={INPUT_CLASS}
                          />
                          <FieldError message={fieldErrors.designation} />
                        </div>
                        <div>
                          <FormFieldLabel htmlFor="staff-department" label="Department" optional />
                          <DepartmentCombobox
                            id="staff-department"
                            value={department}
                            onChange={setDepartment}
                            placeholder="Search or select department"
                          />
                        </div>
                      </div>

                      <div>
                        <FormFieldLabel label="Employment type" required />
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-1.5">
                          {EMPLOYMENT_OPTIONS.map((opt) => {
                            const active = employmentType === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                aria-pressed={active}
                                onClick={() => setEmploymentType(opt.value)}
                                className={`text-left px-4 py-3 rounded-lg border transition-colors flex items-start justify-between gap-3 ${
                                  active
                                    ? 'border-[#228B22] bg-[#228B22]/6 dark:bg-[#4ade80]/10'
                                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                                }`}
                              >
                                <div>
                                  <p
                                    className={`text-xs font-semibold ${
                                      active
                                        ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                                        : 'text-slate-900 dark:text-slate-100'
                                    }`}
                                  >
                                    {opt.label}
                                  </p>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                    {opt.hint}
                                  </p>
                                </div>
                                {active && (
                                  <Check className="w-4 h-4 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
                        <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Reporting &amp; tenure
                        </h4>
                        <div className={`grid grid-cols-1 gap-4 ${showsContractEnd ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                          <div>
                            <FormFieldLabel label="Hire / start date" optional />
                            <DatePicker
                              value={hireDate}
                              ariaLabel="Hire or start date"
                              onChange={setHireDate}
                            />
                          </div>
                          {showsContractEnd && (
                            <div>
                              <FormFieldLabel label="Contract end date" optional />
                              <DatePicker
                                value={contractEndDate}
                                ariaLabel="Contract end date"
                                onChange={(val) => {
                                  setContractEndDate(val);
                                  setFieldErrors((p) => clearFieldError(p, 'contractEndDate'));
                                }}
                              />
                              <FieldError message={fieldErrors.contractEndDate} />
                            </div>
                          )}
                          <div>
                            <FormFieldLabel htmlFor="stf-reporting" label="Reports to" optional />
                            <input
                              id="stf-reporting"
                              value={reportingTo}
                              onChange={(e) => setReportingTo(e.target.value)}
                              placeholder="e.g. Principal / HOD Sciences"
                              className={INPUT_CLASS}
                            />
                          </div>
                        </div>
                      </div>

                      <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
                        <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Qualifications &amp; compliance
                        </h4>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          <div>
                            <FormFieldLabel
                              htmlFor="stf-qualification"
                              label="Highest qualification"
                              optional
                            />
                            <select
                              id="stf-qualification"
                              value={highestQualification}
                              onChange={(e) => setHighestQualification(e.target.value)}
                              className={INPUT_CLASS}
                            >
                              <option value="">Select qualification</option>
                              {QUALIFICATION_OPTIONS.map((q) => (
                                <option key={q} value={q}>
                                  {q}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <FormFieldLabel
                              htmlFor="stf-tsc"
                              label={staffCategory === 'TEACHING' ? 'TSC number (recommended)' : 'TSC number'}
                              optional
                            />
                            <input
                              id="stf-tsc"
                              value={tscNumber}
                              onChange={(e) => setTscNumber(e.target.value.toUpperCase())}
                              placeholder="e.g. 542819"
                              className={`${INPUT_CLASS} font-mono tabular-nums`}
                            />
                          </div>

                          <div>
                            <FormFieldLabel htmlFor="stf-kra" label="KRA PIN" optional />
                            <input
                              id="stf-kra"
                              value={kraPin}
                              onChange={(e) => setKraPin(e.target.value.toUpperCase())}
                              placeholder="e.g. A012345678Z"
                              className={`${INPUT_CLASS} font-mono tabular-nums`}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {/* Step 3: Emergency Contact (Optional) */}
                {step === 3 && (
                  <>
                    <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800">
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                        Emergency contact
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Optional — a trusted person to notify in case of a workplace emergency.
                      </p>
                    </div>

                    <div className="p-6">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                          <FormFieldLabel
                            htmlFor="stf-emg-name"
                            label="Contact name"
                            optional
                          />
                          <input
                            id="stf-emg-name"
                            value={emergencyContactName}
                            onChange={(e) => setEmergencyContactName(e.target.value)}
                            placeholder="e.g. David Kariuki"
                            className={INPUT_CLASS}
                          />
                        </div>
                        <div>
                          <FormFieldLabel
                            htmlFor="stf-emg-rel"
                            label="Relationship"
                            optional
                          />
                          <select
                            id="stf-emg-rel"
                            value={emergencyContactRelationship}
                            onChange={(e) => setEmergencyContactRelationship(e.target.value)}
                            className={INPUT_CLASS}
                          >
                            <option value="">Select relationship</option>
                            {EMERGENCY_RELATIONSHIPS.map((rel) => (
                              <option key={rel} value={rel}>
                                {rel}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <FormFieldLabel
                            htmlFor="stf-emg-phone"
                            label="Phone number"
                            optional
                          />
                          <input
                            id="stf-emg-phone"
                            type="tel"
                            aria-invalid={Boolean(fieldErrors.emergencyContactPhone)}
                            value={emergencyContactPhone}
                            onChange={(e) => {
                              setEmergencyContactPhone(e.target.value);
                              setFieldErrors((p) => clearFieldError(p, 'emergencyContactPhone'));
                            }}
                            placeholder="+254 712 345 678"
                            className={`${INPUT_CLASS} font-mono tabular-nums`}
                          />
                          <FieldError message={fieldErrors.emergencyContactPhone} />
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {/* Step 4: Review & Save */}
                {step === 4 && (
                  <>
                    <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800">
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                        Review &amp; save
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Confirm the staff profile details before adding them to the school directory.
                      </p>
                    </div>

                    <div className="px-6 py-2 divide-y divide-slate-200 dark:divide-slate-800">
                      <section className="py-5">
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            01. Personal details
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
                          <ReviewRow
                            label="School"
                            value={selectedSchool ? `${selectedSchool.name} (${selectedSchool.code})` : ''}
                          />
                          <ReviewRow label="Branch / campus" value={selectedCampus?.name ?? 'Main Campus'} />
                          <ReviewRow label="Full name" value={fullName.trim()} />
                          {(gender || dateOfBirth) && (
                            <ReviewRow
                              label="Gender & age"
                              value={[
                                gender ? GENDER_LABELS[gender] : '',
                                dateOfBirth ? `${dateOfBirth}${staffAge !== null ? ` (${staffAgeLabel})` : ''}` : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                              mono={Boolean(dateOfBirth)}
                            />
                          )}
                          {(nationalIdNumber.trim() || nationality.trim()) && (
                            <ReviewRow
                              label="ID number & nationality"
                              value={[nationalIdNumber.trim(), nationality.trim()].filter(Boolean).join(' · ')}
                            />
                          )}
                          <ReviewRow
                            label="Work email"
                            value={
                              email.trim() +
                              (verificationPolicy.requireEmail && emailOtp.verified ? ' · Verified' : '')
                            }
                          />
                          <ReviewRow
                            label="Phone number"
                            value={
                              phone.trim()
                                ? phone.trim() +
                                  (verificationPolicy.requirePhone && phoneOtp.verified
                                    ? ' · Verified'
                                    : '')
                                : 'Not provided'
                            }
                            mono={Boolean(phone.trim())}
                          />
                          {alternativePhone.trim() && (
                            <ReviewRow label="Alternative phone" value={alternativePhone.trim()} mono />
                          )}
                          <ReviewRow
                            label="Address"
                            value={
                              [homeAddress.trim(), subCounty, county].filter(Boolean).join(', ') ||
                              'Not specified'
                            }
                          />
                        </dl>
                      </section>

                      <section className="py-5">
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            02. Role &amp; employment terms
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
                          <ReviewRow label="Staff category" value={STAFF_CATEGORY_LABELS[staffCategory]} />
                          <ReviewRow label="Designation / title" value={designation.trim()} />
                          <ReviewRow label="Department" value={department.trim() || 'Not specified'} />
                          <ReviewRow label="Employment type" value={employmentLabel} />
                          <ReviewRow
                            label="Tenure"
                            value={[
                              hireDate ? `Starts ${hireDate}` : '',
                              showsContractEnd && contractEndDate ? `Ends ${contractEndDate}` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ') || 'Not specified'}
                            mono={Boolean(hireDate || contractEndDate)}
                          />
                          {reportingTo.trim() && (
                            <ReviewRow label="Reports to" value={reportingTo.trim()} />
                          )}
                          {(highestQualification || tscNumber.trim() || kraPin.trim()) && (
                            <ReviewRow
                              label="Credentials"
                              value={[
                                highestQualification,
                                tscNumber.trim() ? `TSC ${tscNumber.trim().toUpperCase()}` : '',
                                kraPin.trim() ? `KRA ${kraPin.trim().toUpperCase()}` : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            />
                          )}
                        </dl>
                      </section>

                      <section className="py-5">
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            03. Emergency contact
                          </h4>
                          <button
                            type="button"
                            onClick={() => goToStep(3)}
                            className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                          >
                            Edit
                          </button>
                        </div>
                        <dl className="divide-y divide-slate-100 dark:divide-slate-800/70">
                          <ReviewRow
                            label="Contact"
                            value={
                              emergencyContactName.trim() || emergencyContactPhone.trim()
                                ? [
                                    emergencyContactName.trim(),
                                    emergencyContactRelationship,
                                    emergencyContactPhone.trim(),
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')
                                : 'Not provided'
                            }
                          />
                        </dl>
                      </section>

                      <div className="py-4 flex items-start gap-2.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        <ShieldCheck className="w-4 h-4 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                        <span>
                          A unique staff number is generated automatically on save. After creating the profile, you can assign classes and subjects or link a login account from Add User.
                        </span>
                      </div>
                    </div>
                  </>
                )}

                <StepWizardFooter
                  currentStep={step}
                  totalSteps={4}
                  isFirstStep={step === 1}
                  isLastStep={step === 4}
                  nextLabel={step === 3 ? 'Review details' : 'Continue'}
                  submitLabel="Save staff profile"
                  submittingLabel="Adding staff…"
                  submitting={submitting}
                  submitDisabled={!selectedSchoolId}
                  helperText={
                    step === 3
                      ? 'Optional step — you can continue without filling this out.'
                      : undefined
                  }
                  onBack={handleBack}
                  onNext={handleNext}
                  onCancel={() => navigate('/app/staff/list')}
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
                      {fullName.trim() || 'New Staff Member'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {designation.trim() || 'Designation pending'}
                      {' · '}
                      {STAFF_CATEGORY_LABELS[staffCategory]}
                    </p>
                  </div>
                </div>

                <dl className="px-6 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  <div className="py-3 flex items-center justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">School</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 text-right truncate">
                      {selectedSchool?.name ?? '—'}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">Branch</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 text-right truncate">
                      {selectedCampus?.name ?? 'Main Campus'}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">Department</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 text-right truncate">
                      {department.trim() || '—'}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">Contract</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100">
                      {employmentLabel}
                    </dd>
                  </div>
                  {hireDate && (
                    <div className="py-3 flex items-center justify-between gap-2">
                      <dt className="text-slate-500 dark:text-slate-400">Start date</dt>
                      <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {hireDate}
                      </dd>
                    </div>
                  )}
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
                        onClick={() => goToStep(item.id as StaffStep)}
                        className={`w-full flex items-center justify-between gap-2 py-1.5 px-2 -mx-2 rounded-md text-left text-xs transition-colors ${
                          isCurrent
                            ? 'bg-[#228B22]/8 dark:bg-[#4ade80]/10 text-slate-900 dark:text-slate-100 font-semibold'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <span className="truncate tabular-nums">
                          {idx + 1}. {item.label}
                        </span>
                        {done && item.id < 4 ? (
                          <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                        ) : (
                          <span className="text-[11px] font-normal text-slate-400 dark:text-slate-500 shrink-0">
                            {isCurrent ? 'Current' : item.optional ? 'Optional' : item.id === 4 ? 'Final' : 'Required'}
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
