import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  AcademicYearRecord,
  BoardingPreference,
  CampusRecord,
  ClassRecord,
  Gender,
  GradeLevelRecord,
  GuardianRelationship,
  IntakeTerm,
  MealPlanPreference,
  SchoolRecord,
  TermRecord,
} from '@shared/types.ts';
import { KENYA_COUNTIES, getSubCountiesForCounty } from '@shared/kenyaLocations.ts';
import { AppShell } from '../components/AppShell.tsx';
import { DatePicker } from '../components/DatePicker.tsx';
import { FieldError } from '../components/FieldError.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { PAGE_HEADER_SECONDARY_BTN, PageHeader } from '../components/PageHeader.tsx';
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

type ManualEnrollmentSource = 'WALK_IN' | 'TRANSFER';
type StudentStep = 1 | 2 | 3 | 4 | 5;

interface AcademicsLookupResponse {
  academicYears?: AcademicYearRecord[];
  terms?: TermRecord[];
  gradeLevels?: GradeLevelRecord[];
  classes?: ClassRecord[];
}

interface GuardianDraft {
  id: string;
  fullName: string;
  relationship: GuardianRelationship;
  phone: string;
  email: string;
  nationalIdNumber: string;
  occupation: string;
  isPrimary: boolean;
  isEmergencyContact: boolean;
}

let guardianDraftCounter = 0;
function createGuardianDraft(isFirst: boolean): GuardianDraft {
  guardianDraftCounter += 1;
  return {
    id: `g-${Date.now()}-${guardianDraftCounter}`,
    fullName: '',
    relationship: isFirst ? 'MOTHER' : 'FATHER',
    phone: '',
    email: '',
    nationalIdNumber: '',
    occupation: '',
    isPrimary: isFirst,
    isEmergencyContact: true,
  };
}

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Unknown'] as const;

const BOARDING_LABELS: Record<BoardingPreference, string> = {
  DAY: 'Day scholar',
  BOARDING: 'Boarding',
  FLEXIBLE: 'Day or boarding',
};

const MEAL_LABELS: Record<MealPlanPreference, string> = {
  SCHOOL_LUNCH: 'School lunch program',
  PACKED_LUNCH: 'Packed lunch from home',
  NOT_APPLICABLE: 'Not applicable',
};

const INTAKE_TERM_LABELS: Record<IntakeTerm, string> = {
  TERM_1: 'Term 1',
  TERM_2: 'Term 2',
  TERM_3: 'Term 3',
};

const RELATIONSHIP_LABELS: Record<GuardianRelationship, string> = {
  MOTHER: 'Mother',
  FATHER: 'Father',
  GUARDIAN: 'Guardian',
  SPONSOR: 'Sponsor',
  OTHER: 'Other',
};

const GENDER_LABELS: Record<Gender, string> = {
  FEMALE: 'Female',
  MALE: 'Male',
  OTHER: 'Other',
};

const INPUT_CLASS =
  'w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25 transition-colors';

const READONLY_CLASS =
  'w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 text-sm font-mono tabular-nums text-slate-700 dark:text-slate-300 cursor-default focus:outline-none';

const TEXTAREA_CLASS =
  'w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25 resize-y transition-colors';

function calculateAge(dateOfBirth: string): { years: number; months: number } | null {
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
  let years = today.getFullYear() - y;
  let months = today.getMonth() - (m - 1);
  if (today.getDate() < d) {
    months -= 1;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  if (years < 0) return null;
  return { years, months };
}

function formatAge(dateOfBirth: string): string {
  const age = calculateAge(dateOfBirth);
  if (!age) return '—';
  if (age.years === 0) {
    return age.months === 1 ? '1 month' : `${age.months} months`;
  }
  return age.years === 1 ? '1 year' : `${age.years} years`;
}

function inferTermFromName(name: string | undefined): IntakeTerm | '' {
  if (!name) return '';
  const n = name.toLowerCase();
  if (n.includes('1')) return 'TERM_1';
  if (n.includes('2')) return 'TERM_2';
  if (n.includes('3')) return 'TERM_3';
  return '';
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

export function AddStudentPage() {
  const { user, activeContext, contexts, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const organizationId = activeContext?.organizationId ?? contexts[0]?.organizationId ?? null;
  const canViewApplicants = isPlatformAdmin || hasPermission('application.read');

  const [step, setStep] = useState<StudentStep>(1);
  const [maxReachedStep, setMaxReachedStep] = useState<StudentStep>(1);

  const [schools, setSchools] = useState<SchoolRecord[]>([]);
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);
  const [gradeLevels, setGradeLevels] = useState<GradeLevelRecord[]>([]);
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [loadingSchools, setLoadingSchools] = useState(true);
  const [loadingAcademics, setLoadingAcademics] = useState(false);
  const [academicsUnavailable, setAcademicsUnavailable] = useState(false);

  // Step 1: Placement & Enrollment
  const [selectedSchoolId, setSelectedSchoolId] = useState('');
  const [campusId, setCampusId] = useState('');
  const [enrollmentSource, setEnrollmentSource] = useState<ManualEnrollmentSource>('WALK_IN');
  const [gradeLevel, setGradeLevel] = useState('');
  const [stream, setStream] = useState('');
  const [intakeYear, setIntakeYear] = useState(() => String(new Date().getFullYear()));
  const [intakeTerm, setIntakeTerm] = useState<IntakeTerm | ''>('TERM_1');
  const [boardingPreference, setBoardingPreference] = useState<BoardingPreference | ''>('DAY');
  const [mealPlanPreference, setMealPlanPreference] = useState<MealPlanPreference | ''>('SCHOOL_LUNCH');
  const [transportRequired, setTransportRequired] = useState(false);
  const [coCurricularInterests, setCoCurricularInterests] = useState('');
  const [previousSchool, setPreviousSchool] = useState('');
  const [previousGradeCompleted, setPreviousGradeCompleted] = useState('');
  const [reasonForTransfer, setReasonForTransfer] = useState('');

  // Step 2: Learner Identity
  const [firstName, setFirstName] = useState('');
  const [middleName, setMiddleName] = useState('');
  const [lastName, setLastName] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('2015-01-15');
  const [gender, setGender] = useState<Gender>('FEMALE');
  const [nationalNemisUpi, setNationalNemisUpi] = useState('');
  const [birthCertificateNumber, setBirthCertificateNumber] = useState('');
  const [nationality, setNationality] = useState('Kenyan');
  const [religion, setReligion] = useState('');
  const [languagesSpoken, setLanguagesSpoken] = useState('English, Kiswahili');

  // Step 3: Residence & Health
  const [county, setCounty] = useState('');
  const [subCounty, setSubCounty] = useState('');
  const [homeAddress, setHomeAddress] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');
  const [allergies, setAllergies] = useState('');
  const [specialNeeds, setSpecialNeeds] = useState('');
  const [medicalNotes, setMedicalNotes] = useState('');

  // Step 4: Optional Parents / Guardians (supports multiple)
  const [guardians, setGuardians] = useState<GuardianDraft[]>([]);
  const [expandedGuardianId, setExpandedGuardianId] = useState<string | null>(null);

  const handleAddGuardian = () => {
    const draft = createGuardianDraft(guardians.length === 0);
    setGuardians((prev) => [...prev, draft]);
    setExpandedGuardianId(draft.id);
    setFormError(null);
  };

  const handleUpdateGuardian = <K extends keyof GuardianDraft>(
    id: string,
    field: K,
    value: GuardianDraft[K]
  ) => {
    setFieldErrors((prev) => clearFieldError(prev, `guardian.${id}.${String(field)}`));
    setGuardians((prev) =>
      prev.map((item) => {
        if (field === 'isPrimary' && value === true) {
          return { ...item, isPrimary: item.id === id };
        }
        return item.id === id ? { ...item, [field]: value } : item;
      })
    );
  };

  const handleRemoveGuardian = (id: string) => {
    setGuardians((prev) => {
      const removed = prev.find((g) => g.id === id);
      const next = prev.filter((g) => g.id !== id);
      if (removed?.isPrimary && next.length > 0 && !next.some((g) => g.isPrimary)) {
        next[0] = { ...next[0], isPrimary: true };
      }
      if (expandedGuardianId === id) {
        setExpandedGuardianId(next[next.length - 1]?.id ?? null);
      }
      return next;
    });
    setFormError(null);
  };

  const primaryGuardian = useMemo(
    () => guardians.find((g) => g.isPrimary) ?? guardians[0] ?? null,
    [guardians]
  );

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  // Load schools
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

  // Load campuses & saved academics when school changes
  useEffect(() => {
    if (!selectedSchoolId) {
      setCampuses([]);
      setCampusId('');
      setGradeLevels([]);
      setClasses([]);
      setAcademicsUnavailable(false);
      return;
    }
    let cancelled = false;
    setLoadingAcademics(true);
    setAcademicsUnavailable(false);

    (async () => {
      const [campusRes, academicsRes] = await Promise.allSettled([
        apiFetch<{ campuses: CampusRecord[] }>(`/schools/${selectedSchoolId}/campuses`),
        apiFetch<AcademicsLookupResponse>(`/schools/${selectedSchoolId}/academics`),
      ]);
      if (cancelled) return;

      if (campusRes.status === 'fulfilled') {
        const activeCampuses = (campusRes.value.campuses ?? []).filter((c) => c.status === 'ACTIVE');
        setCampuses(activeCampuses);
        const preferredCampus =
          (activeContext?.campusId && activeCampuses.some((c) => c.id === activeContext.campusId)
            ? activeContext.campusId
            : activeCampuses.find((c) => c.isDefault)?.id ?? activeCampuses[0]?.id) ?? '';
        setCampusId(preferredCampus);
      } else {
        setCampuses([]);
        setCampusId('');
      }

      if (academicsRes.status === 'fulfilled') {
        const data = academicsRes.value;
        const activeGrades = (data.gradeLevels ?? [])
          .filter((g) => g.status === 'ACTIVE')
          .sort((a, b) => a.sequenceOrder - b.sequenceOrder);
        setGradeLevels(activeGrades);
        setClasses((data.classes ?? []).filter((c) => c.status === 'ACTIVE'));

        const activeYear = (data.academicYears ?? []).find((y) => y.isCurrent);
        if (activeYear?.name) {
          const yrMatch = activeYear.name.match(/\d{4}/);
          if (yrMatch) setIntakeYear(yrMatch[0]);
        }
        const activeTerm = (data.terms ?? []).find((t) => t.isCurrent);
        const inferred = inferTermFromName(activeTerm?.name);
        if (inferred) setIntakeTerm(inferred);

        setGradeLevel((prev) =>
          prev && activeGrades.some((g) => g.name === prev) ? prev : (activeGrades[0]?.name ?? prev)
        );
      } else {
        setGradeLevels([]);
        setClasses([]);
        setAcademicsUnavailable(true);
      }

      setLoadingAcademics(false);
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
  const selectedGradeRecord = useMemo(
    () =>
      gradeLevels.find(
        (g) => g.name.trim().toLowerCase() === gradeLevel.trim().toLowerCase()
      ) ?? null,
    [gradeLevels, gradeLevel]
  );

  const { matchingStreams, allSavedStreams } = useMemo(() => {
    const campusClasses =
      campusId && campuses.length > 1
        ? classes.filter((c) => c.campusId === campusId)
        : classes;

    const extractUnique = (source: ClassRecord[]) => {
      const seen = new Map<string, string>();
      for (const cls of source) {
        const trimmed = cls.streamName?.trim();
        if (!trimmed) continue;
        const key = trimmed.toLowerCase();
        if (!seen.has(key)) seen.set(key, trimmed);
      }
      return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
    };

    const allSaved = extractUnique(classes);
    const gradeFiltered = selectedGradeRecord
      ? campusClasses.filter((c) => c.gradeLevelId === selectedGradeRecord.id)
      : campusClasses;
    const matched = extractUnique(gradeFiltered);

    return {
      matchingStreams: matched,
      allSavedStreams: allSaved,
    };
  }, [classes, campusId, campuses.length, selectedGradeRecord]);

  useEffect(() => {
    if (allSavedStreams.length === 0) return;
    setStream((prev) => {
      if (prev && allSavedStreams.some((s) => s.toLowerCase() === prev.toLowerCase())) {
        return prev;
      }
      return matchingStreams[0] ?? allSavedStreams[0] ?? '';
    });
  }, [matchingStreams, allSavedStreams]);

  const subCountiesForCounty = useMemo(
    () => (county ? getSubCountiesForCounty(county) : []),
    [county]
  );

  const studentAge = useMemo(() => formatAge(dateOfBirth), [dateOfBirth]);
  const studentAgeDetail = useMemo(() => {
    const parsed = calculateAge(dateOfBirth);
    if (!parsed) return 'Calculated automatically from date of birth';
    if (parsed.years === 0) return `${parsed.months} month${parsed.months === 1 ? '' : 's'} old`;
    return parsed.months > 0
      ? `${parsed.years} yr${parsed.years === 1 ? '' : 's'}, ${parsed.months} mo${parsed.months === 1 ? '' : 's'}`
      : `${parsed.years} year${parsed.years === 1 ? '' : 's'} old`;
  }, [dateOfBirth]);

  const fullName = [firstName.trim(), middleName.trim(), lastName.trim()].filter(Boolean).join(' ');
  const initials = useMemo(() => {
    const f = firstName.trim()[0] ?? 'N';
    const l = lastName.trim()[0] ?? 'S';
    return `${f}${l}`.toUpperCase();
  }, [firstName, lastName]);

  const todayFormatted = useMemo(
    () =>
      new Intl.DateTimeFormat('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }).format(new Date()),
    []
  );

  const stepStatus = useMemo(() => {
    const placementDone = Boolean(selectedSchoolId && gradeLevel.trim() && stream.trim());
    const identityDone = Boolean(firstName.trim() && lastName.trim() && dateOfBirth);
    const careDone = Boolean(
      county || homeAddress.trim() || bloodGroup || allergies.trim() || specialNeeds.trim() || medicalNotes.trim()
    );
    const guardianDone =
      guardians.length > 0 &&
      guardians.every(
        (g) =>
          g.fullName.trim().length >= 2 &&
          g.phone.trim().length >= 7 &&
          (!g.email.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(g.email.trim()))
      );
    return {
      1: placementDone,
      2: identityDone,
      3: careDone,
      4: guardianDone,
      5: placementDone && identityDone,
    };
  }, [
    selectedSchoolId,
    gradeLevel,
    stream,
    firstName,
    lastName,
    dateOfBirth,
    county,
    homeAddress,
    bloodGroup,
    allergies,
    specialNeeds,
    medicalNotes,
    guardians,
  ]);

  const wizardSteps: WizardStepItem[] = useMemo(
    () => [
      { id: 1, label: 'Placement', complete: stepStatus[1] },
      { id: 2, label: 'Identity', complete: stepStatus[2] },
      { id: 3, label: 'Residence & health', optional: true, complete: stepStatus[3] },
      {
        id: 4,
        label: guardians.length > 0 ? `Guardians (${guardians.length})` : 'Guardians',
        optional: true,
        complete: stepStatus[4],
      },
      { id: 5, label: 'Review', complete: false },
    ],
    [stepStatus, guardians.length]
  );

  const getStepErrors = (targetStep: StudentStep): FieldErrors => {
    const errors: FieldErrors = {};
    if (targetStep === 1) {
      if (!selectedSchoolId) errors.schoolId = 'Select a school to enroll this student in.';
      if (!gradeLevel.trim()) errors.gradeLevel = 'Select or enter the grade level.';
      if (!stream.trim()) {
        errors.stream =
          allSavedStreams.length === 0
            ? 'No saved streams exist for this school yet. Add a stream in Academics before enrolling.'
            : 'Select a saved stream for this student.';
      }
    } else if (targetStep === 2) {
      if (!firstName.trim()) errors.firstName = 'First name is required.';
      if (!lastName.trim()) errors.lastName = 'Last name is required.';
      if (!dateOfBirth) {
        errors.dateOfBirth = 'Date of birth is required.';
      } else if (!calculateAge(dateOfBirth)) {
        errors.dateOfBirth = 'Enter a valid date of birth that is not in the future.';
      }
    } else if (targetStep === 4 && guardians.length > 0) {
      for (let idx = 0; idx < guardians.length; idx += 1) {
        const g = guardians[idx];
        const label = g.fullName.trim() || `Guardian ${idx + 1}`;
        if (g.fullName.trim().length < 2) {
          setExpandedGuardianId(g.id);
          errors[`guardian.${g.id}.fullName`] = 'Enter the guardian full name (at least 2 characters).';
        }
        if (g.phone.trim().length < 7) {
          setExpandedGuardianId(g.id);
          errors[`guardian.${g.id}.phone`] = `Enter a valid phone number (at least 7 digits) for ${label}.`;
        }
        if (g.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(g.email.trim())) {
          setExpandedGuardianId(g.id);
          errors[`guardian.${g.id}.email`] = 'Enter a valid email address or leave blank.';
        }
      }
    }
    return errors;
  };

  const getStepForField = (fieldKey: string): StudentStep => {
    if (['firstName', 'middleName', 'lastName', 'dateOfBirth', 'gender', 'nationalNemisUpi', 'birthCertificateNumber'].includes(fieldKey)) {
      return 2;
    }
    if (['county', 'subCounty', 'homeAddress', 'bloodGroup', 'allergies', 'specialNeeds', 'medicalNotes'].includes(fieldKey)) {
      return 3;
    }
    if (fieldKey.startsWith('guardian.')) return 4;
    return 1;
  };

  const goToStep = (next: StudentStep) => {
    if (next === step || submitting) return;
    setFormError(null);

    // Moving backwards is always allowed.
    if (next < step) {
      setStep(next);
      return;
    }

    // Moving forwards validates each skipped/current step.
    for (let s = step; s < next; s += 1) {
      const errs = getStepErrors(s as StudentStep);
      if (Object.keys(errs).length > 0) {
        setStep(s as StudentStep);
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
    if (step < 5) {
      goToStep((step + 1) as StudentStep);
    }
  };

  const handleBack = () => {
    if (step > 1) {
      setFormError(null);
      setStep((step - 1) as StudentStep);
    }
  };

  const handleFormKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (
      e.key === 'Enter' &&
      step < 5 &&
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
    if (step < 5) {
      handleNext();
      return;
    }
    setFormError(null);

    for (const s of [1, 2, 4] as StudentStep[]) {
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
      const payload: Record<string, unknown> = {
        firstName: firstName.trim(),
        middleName: middleName.trim() || null,
        lastName: lastName.trim(),
        dateOfBirth,
        gender,
        gradeLevel: gradeLevel.trim(),
        stream: stream.trim(),
        enrollmentSource,
        intakeYear: intakeYear.trim() || null,
        intakeTerm: intakeTerm || null,
        boardingPreference: boardingPreference || null,
        mealPlanPreference: mealPlanPreference || null,
        transportRequired,
        coCurricularInterests: coCurricularInterests.trim() || null,
        previousSchool: previousSchool.trim() || null,
        previousGradeCompleted: previousGradeCompleted.trim() || null,
        reasonForTransfer:
          enrollmentSource === 'TRANSFER' ? reasonForTransfer.trim() || null : null,
        nationalNemisUpi: nationalNemisUpi.trim() || null,
        birthCertificateNumber: birthCertificateNumber.trim() || null,
        nationality: nationality.trim() || null,
        religion: religion.trim() || null,
        languagesSpoken: languagesSpoken.trim() || null,
        bloodGroup: bloodGroup || null,
        county: county || null,
        subCounty: subCounty || null,
        homeAddress: homeAddress.trim() || null,
        allergies: allergies.trim() || null,
        specialNeeds: specialNeeds.trim() || null,
        medicalNotes: medicalNotes.trim() || null,
      };
      if (campuses.length > 1 && campusId) {
        payload.campusId = campusId;
      }

      const created = await apiFetch<{ student: { id: string; admissionNumber: string } }>(
        `/schools/${selectedSchoolId}/students`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );

      const guardianWarnings: string[] = [];
      let linkedCount = 0;
      if (guardians.length > 0) {
        // Send non-primary guardians first and primary last so backend demotion logic
        // preserves the user's selected primary guardian.
        const orderedGuardians = [
          ...guardians.filter((g) => !g.isPrimary),
          ...guardians.filter((g) => g.isPrimary),
        ];
        for (const g of orderedGuardians) {
          try {
            await apiFetch(`/students/${encodeURIComponent(created.student.id)}/guardians`, {
              method: 'POST',
              body: JSON.stringify({
                fullName: g.fullName.trim(),
                phone: g.phone.trim(),
                email: g.email.trim() || '',
                nationalIdNumber: g.nationalIdNumber.trim() || null,
                occupation: g.occupation.trim() || null,
                relationship: g.relationship,
                isPrimary: g.isPrimary,
                isEmergencyContact: g.isEmergencyContact,
              }),
            });
            linkedCount += 1;
          } catch (gErr) {
            const detail =
              gErr instanceof Error ? gErr.message : 'Could not link guardian automatically.';
            guardianWarnings.push(`${g.fullName.trim()}: ${detail}`);
          }
        }
      }

      if (guardianWarnings.length > 0) {
        notify(
          'success',
          `Enrolled ${fullName} (${created.student.admissionNumber}). Linked ${linkedCount}/${guardians.length} guardians. Skipped: ${guardianWarnings.join('; ')}`
        );
      } else if (linkedCount > 0) {
        notify(
          'success',
          `Enrolled ${fullName} as ${created.student.admissionNumber} with ${linkedCount} ${
            linkedCount === 1 ? 'guardian' : 'guardians'
          } linked.`
        );
      } else {
        notify('success', `Enrolled ${fullName} as ${created.student.admissionNumber}.`);
      }
      navigate(`/app/students/${encodeURIComponent(created.student.id)}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to enroll student.';
      const extracted = extractApiFieldErrors(err);
      const mapped =
        Object.keys(extracted).length > 0
          ? extracted
          : inferFieldError(msg, [
              { test: /first name/i, field: 'firstName' },
              { test: /last name/i, field: 'lastName' },
              { test: /birth|dob/i, field: 'dateOfBirth' },
              { test: /grade/i, field: 'gradeLevel' },
              { test: /stream/i, field: 'stream' },
              { test: /school/i, field: 'schoolId' },
              { test: /nemis|upi/i, field: 'nationalNemisUpi' },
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
      title="Add Student"
      breadcrumb="Students / Add Student"
    >
      {loadingSchools ? (
        <div className="space-y-6">
          <PageHeader
            initials={initials}
            title="Enroll a student"
            subtitle="Complete the guided steps below to register and place a student."
            backAction={{ label: 'Students', onClick: () => navigate('/app/students/list') }}
          />
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-14 text-center">
            <Loader2 className="w-6 h-6 animate-spin text-[#228B22] mx-auto mb-2" />
            <p className="text-sm text-slate-500 dark:text-slate-400">Loading enrollment wizard…</p>
          </div>
        </div>
      ) : schools.length === 0 ? (
        <div className="space-y-6">
          <PageHeader
            initials={initials}
            title="Enroll a student"
            subtitle="Complete the guided steps below to register and place a student."
            backAction={{ label: 'Students', onClick: () => navigate('/app/students/list') }}
          />
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center max-w-xl mx-auto">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              No schools available
            </h2>
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
              Create or switch to a school before enrolling students manually.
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
              label: 'Students',
              onClick: () => navigate('/app/students/list'),
            }}
            breadcrumbs={[{ label: 'Add Student' }]}
            title={fullName || 'Enroll a student'}
            subtitle="Complete the guided steps below. Admission number and admission date are assigned automatically on save."
            meta={[
              selectedSchool?.name,
              selectedCampus?.name,
              gradeLevel.trim()
                ? `${gradeLevel.trim()}${stream.trim() ? ` ${stream.trim()}` : ''}`
                : undefined,
              `Step ${step} of ${wizardSteps.length}`,
            ]}
            aside={
              !canViewApplicants
                ? {
                    label: 'Auto-generated admission number',
                    value: 'Direct enrollment',
                  }
                : undefined
            }
            actions={
              <>
                {canViewApplicants && (
                  <button
                    type="button"
                    onClick={() => navigate('/app/applicants')}
                    className={PAGE_HEADER_SECONDARY_BTN}
                  >
                    <span>Enroll from applicants</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigate('/app/students/list')}
                  className={PAGE_HEADER_SECONDARY_BTN}
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Student list</span>
                </button>
              </>
            }
            footer={
              <div className="px-5 sm:px-6 pt-3 pb-3 bg-white dark:bg-slate-900">
                <StepWizardNav
                  ariaLabel="Student enrollment steps"
                  steps={wizardSteps}
                  currentStep={step}
                  maxReachedStep={maxReachedStep}
                  disabled={submitting}
                  onSelectStep={(id) => goToStep(id as StudentStep)}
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
                {/* Step 1: Placement */}
                {step === 1 && (
                  <>
                    <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                          Placement &amp; enrollment
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          Choose the school, branch, grade level, saved stream, and intake cycle.
                        </p>
                      </div>
                      <div
                        role="group"
                        aria-label="Enrollment type"
                        className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80"
                      >
                        {(
                          [
                            { value: 'WALK_IN', label: 'Walk-in' },
                            { value: 'TRANSFER', label: 'Transfer' },
                          ] as const
                        ).map((opt) => {
                          const active = enrollmentSource === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => setEnrollmentSource(opt.value)}
                              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                                active
                                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="p-6 space-y-6">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <FormFieldLabel htmlFor="stu-school" label="School" required />
                          <select
                            id="stu-school"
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
                            <FormFieldLabel htmlFor="stu-campus" label="Branch / campus" required />
                            <select
                              id="stu-campus"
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
                            <FormFieldLabel htmlFor="stu-campus-single" label="Branch / campus" />
                            <input
                              id="stu-campus-single"
                              type="text"
                              readOnly
                              value={selectedCampus?.name ?? 'Main Campus'}
                              className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 text-sm text-slate-600 dark:text-slate-300 cursor-default focus:outline-none"
                            />
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                          <FormFieldLabel htmlFor="stu-grade" label="Grade level" required />
                          {gradeLevels.length > 0 ? (
                            <select
                              id="stu-grade"
                              value={gradeLevel}
                              aria-invalid={Boolean(fieldErrors.gradeLevel)}
                              onChange={(e) => {
                                setGradeLevel(e.target.value);
                                setFieldErrors((p) => clearFieldError(p, 'gradeLevel'));
                              }}
                              required
                              className={INPUT_CLASS}
                            >
                              <option value="">Select grade</option>
                              {gradeLevels.map((g) => (
                                <option key={g.id} value={g.name}>
                                  {g.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              id="stu-grade"
                              required
                              aria-invalid={Boolean(fieldErrors.gradeLevel)}
                              value={gradeLevel}
                              onChange={(e) => {
                                setGradeLevel(e.target.value);
                                setFieldErrors((p) => clearFieldError(p, 'gradeLevel'));
                              }}
                              placeholder="e.g. Grade 4"
                              className={INPUT_CLASS}
                            />
                          )}
                          <FieldError message={fieldErrors.gradeLevel} />
                        </div>

                        <div>
                          <FormFieldLabel htmlFor="stu-stream" label="Stream" required />
                          {loadingAcademics ? (
                            <div className="h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 flex items-center gap-2 text-xs text-slate-500">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Loading streams…</span>
                            </div>
                          ) : allSavedStreams.length > 0 ? (
                            <select
                              id="stu-stream"
                              value={stream}
                              aria-invalid={Boolean(fieldErrors.stream)}
                              onChange={(e) => {
                                setStream(e.target.value);
                                setFieldErrors((p) => clearFieldError(p, 'stream'));
                              }}
                              required
                              className={INPUT_CLASS}
                            >
                              <option value="">Select stream</option>
                              {allSavedStreams.map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>
                          ) : academicsUnavailable ? (
                            <input
                              id="stu-stream"
                              required
                              aria-invalid={Boolean(fieldErrors.stream)}
                              value={stream}
                              onChange={(e) => {
                                setStream(e.target.value);
                                setFieldErrors((p) => clearFieldError(p, 'stream'));
                              }}
                              placeholder="Enter stream name"
                              className={INPUT_CLASS}
                            />
                          ) : (
                            <select
                              id="stu-stream"
                              value=""
                              disabled
                              aria-invalid={Boolean(fieldErrors.stream)}
                              className={`${INPUT_CLASS} disabled:opacity-65`}
                            >
                              <option value="">No saved streams yet</option>
                            </select>
                          )}
                          <FieldError message={fieldErrors.stream} />
                          {!loadingAcademics && !academicsUnavailable && allSavedStreams.length === 0 && (
                            <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                              Add streams in Academics first to assign this learner.
                            </p>
                          )}
                        </div>

                        <div>
                          <FormFieldLabel htmlFor="stu-boarding" label="Day / boarding" optional />
                          <select
                            id="stu-boarding"
                            value={boardingPreference}
                            onChange={(e) =>
                              setBoardingPreference(e.target.value as BoardingPreference | '')
                            }
                            className={INPUT_CLASS}
                          >
                            <option value="">No preference</option>
                            <option value="DAY">Day scholar</option>
                            <option value="BOARDING">Boarding</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                          <FormFieldLabel htmlFor="stu-intake-year" label="Intake year" optional />
                          <input
                            id="stu-intake-year"
                            type="text"
                            inputMode="numeric"
                            placeholder="e.g. 2027"
                            value={intakeYear}
                            onChange={(e) => setIntakeYear(e.target.value)}
                            className={`${INPUT_CLASS} font-mono tabular-nums`}
                          />
                        </div>
                        <div>
                          <FormFieldLabel htmlFor="stu-intake-term" label="Intake term" optional />
                          <select
                            id="stu-intake-term"
                            value={intakeTerm}
                            onChange={(e) => setIntakeTerm(e.target.value as IntakeTerm | '')}
                            className={INPUT_CLASS}
                          >
                            <option value="">Select term</option>
                            <option value="TERM_1">Term 1</option>
                            <option value="TERM_2">Term 2</option>
                            <option value="TERM_3">Term 3</option>
                          </select>
                        </div>
                        <div>
                          <FormFieldLabel htmlFor="stu-meal" label="Meal plan" optional />
                          <select
                            id="stu-meal"
                            value={mealPlanPreference}
                            onChange={(e) =>
                              setMealPlanPreference(e.target.value as MealPlanPreference | '')
                            }
                            className={INPUT_CLASS}
                          >
                            <option value="">No preference</option>
                            <option value="SCHOOL_LUNCH">School lunch program</option>
                            <option value="PACKED_LUNCH">Packed lunch from home</option>
                            <option value="NOT_APPLICABLE">Not applicable</option>
                          </select>
                        </div>
                      </div>

                      <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <FormFieldLabel htmlFor="stu-prev-school" label="Previous school" optional />
                            <input
                              id="stu-prev-school"
                              type="text"
                              value={previousSchool}
                              onChange={(e) => setPreviousSchool(e.target.value)}
                              placeholder="Name of last school attended"
                              className={INPUT_CLASS}
                            />
                          </div>
                          <div>
                            <FormFieldLabel
                              htmlFor="stu-prev-grade"
                              label="Previous grade completed"
                              optional
                            />
                            <input
                              id="stu-prev-grade"
                              type="text"
                              value={previousGradeCompleted}
                              onChange={(e) => setPreviousGradeCompleted(e.target.value)}
                              placeholder="e.g. Grade 3"
                              className={INPUT_CLASS}
                            />
                          </div>
                        </div>

                        {enrollmentSource === 'TRANSFER' && (
                          <div>
                            <FormFieldLabel
                              htmlFor="stu-transfer-reason"
                              label="Reason for transfer"
                              optional
                            />
                            <textarea
                              id="stu-transfer-reason"
                              rows={2}
                              maxLength={500}
                              value={reasonForTransfer}
                              onChange={(e) => setReasonForTransfer(e.target.value)}
                              placeholder="e.g. Family relocation, curriculum transition, sibling enrolled…"
                              className={TEXTAREA_CLASS}
                            />
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                          <div>
                            <FormFieldLabel
                              htmlFor="stu-cocurricular"
                              label="Co-curricular interests"
                              optional
                            />
                            <input
                              id="stu-cocurricular"
                              type="text"
                              value={coCurricularInterests}
                              onChange={(e) => setCoCurricularInterests(e.target.value)}
                              placeholder="e.g. Football, Music, Robotics, Debate"
                              className={INPUT_CLASS}
                            />
                          </div>
                          <div className="pb-2.5">
                            <label
                              htmlFor="stu-transport"
                              className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
                            >
                              <input
                                id="stu-transport"
                                type="checkbox"
                                checked={transportRequired}
                                onChange={(e) => setTransportRequired(e.target.checked)}
                                className="rounded border-slate-300 dark:border-slate-600 text-[#228B22] focus:ring-[#228B22]"
                              />
                              <span>School transport / bus service required</span>
                            </label>
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {/* Step 2: Identity */}
                {step === 2 && (
                  <>
                    <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800">
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                        Learner identity
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Official details displayed on class rosters, student ID cards, and academic reports.
                      </p>
                    </div>

                    <div className="p-6 space-y-5">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                          <FormFieldLabel htmlFor="stu-first" label="First name" required />
                          <input
                            id="stu-first"
                            required
                            aria-invalid={Boolean(fieldErrors.firstName)}
                            value={firstName}
                            onChange={(e) => {
                              setFirstName(e.target.value);
                              setFieldErrors((p) => clearFieldError(p, 'firstName'));
                            }}
                            placeholder="Amani"
                            className={INPUT_CLASS}
                          />
                          <FieldError message={fieldErrors.firstName} />
                        </div>
                        <div>
                          <FormFieldLabel htmlFor="stu-middle" label="Middle name" optional />
                          <input
                            id="stu-middle"
                            value={middleName}
                            onChange={(e) => setMiddleName(e.target.value)}
                            placeholder="Wanjiru"
                            className={INPUT_CLASS}
                          />
                        </div>
                        <div>
                          <FormFieldLabel htmlFor="stu-last" label="Last name" required />
                          <input
                            id="stu-last"
                            required
                            aria-invalid={Boolean(fieldErrors.lastName)}
                            value={lastName}
                            onChange={(e) => {
                              setLastName(e.target.value);
                              setFieldErrors((p) => clearFieldError(p, 'lastName'));
                            }}
                            placeholder="Kamau"
                            className={INPUT_CLASS}
                          />
                          <FieldError message={fieldErrors.lastName} />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                          <FormFieldLabel label="Date of birth" required />
                          <DatePicker
                            required
                            value={dateOfBirth}
                            ariaLabel="Date of birth"
                            onChange={(val) => {
                              setDateOfBirth(val);
                              setFieldErrors((p) => clearFieldError(p, 'dateOfBirth'));
                            }}
                          />
                          <FieldError message={fieldErrors.dateOfBirth} />
                        </div>
                        <div>
                          <FormFieldLabel htmlFor="stu-age" label="Age" />
                          <input
                            id="stu-age"
                            type="text"
                            readOnly
                            value={studentAge}
                            title={studentAgeDetail}
                            aria-describedby="stu-age-hint"
                            className={READONLY_CLASS}
                          />
                          <p
                            id="stu-age-hint"
                            className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums"
                          >
                            {studentAgeDetail}
                          </p>
                        </div>
                        <div>
                          <FormFieldLabel htmlFor="stu-gender" label="Gender" required />
                          <select
                            id="stu-gender"
                            value={gender}
                            onChange={(e) => setGender(e.target.value as Gender)}
                            className={INPUT_CLASS}
                          >
                            <option value="FEMALE">Female</option>
                            <option value="MALE">Male</option>
                            <option value="OTHER">Other</option>
                          </select>
                        </div>
                      </div>

                      <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          <div>
                            <FormFieldLabel htmlFor="stu-nemis" label="NEMIS / UPI" optional />
                            <input
                              id="stu-nemis"
                              value={nationalNemisUpi}
                              onChange={(e) => setNationalNemisUpi(e.target.value)}
                              placeholder="e.g. NEM-482910"
                              className={`${INPUT_CLASS} font-mono tabular-nums`}
                            />
                          </div>
                          <div>
                            <FormFieldLabel
                              htmlFor="stu-birth-cert"
                              label="Birth certificate no."
                              optional
                            />
                            <input
                              id="stu-birth-cert"
                              value={birthCertificateNumber}
                              onChange={(e) => setBirthCertificateNumber(e.target.value)}
                              placeholder="Entry / serial number"
                              className={`${INPUT_CLASS} font-mono tabular-nums`}
                            />
                          </div>
                          <div>
                            <FormFieldLabel htmlFor="stu-nationality" label="Nationality" optional />
                            <input
                              id="stu-nationality"
                              value={nationality}
                              onChange={(e) => setNationality(e.target.value)}
                              placeholder="e.g. Kenyan"
                              className={INPUT_CLASS}
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <FormFieldLabel htmlFor="stu-religion" label="Religion" optional />
                            <input
                              id="stu-religion"
                              value={religion}
                              onChange={(e) => setReligion(e.target.value)}
                              placeholder="Optional"
                              className={INPUT_CLASS}
                            />
                          </div>
                          <div>
                            <FormFieldLabel
                              htmlFor="stu-languages"
                              label="Languages spoken"
                              optional
                            />
                            <input
                              id="stu-languages"
                              value={languagesSpoken}
                              onChange={(e) => setLanguagesSpoken(e.target.value)}
                              placeholder="e.g. English, Kiswahili"
                              className={INPUT_CLASS}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {/* Step 3: Residence & Health */}
                {step === 3 && (
                  <>
                    <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800">
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                        Residence &amp; health support
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Optional home address for routing and medical or learning accommodation notes for staff care.
                      </p>
                    </div>

                    <div className="p-6 space-y-6">
                      <div className="space-y-4">
                        <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Residential address
                        </h4>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <FormFieldLabel htmlFor="stu-county" label="County" optional />
                            <select
                              id="stu-county"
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
                            <FormFieldLabel htmlFor="stu-sub-county" label="Sub-county" optional />
                            <select
                              id="stu-sub-county"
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
                            htmlFor="stu-home-address"
                            label="Home address / estate"
                            optional
                          />
                          <input
                            id="stu-home-address"
                            type="text"
                            value={homeAddress}
                            onChange={(e) => setHomeAddress(e.target.value)}
                            placeholder="Estate, road, apartment, or P.O. Box"
                            className={INPUT_CLASS}
                          />
                        </div>
                      </div>

                      <div className="pt-6 border-t border-slate-100 dark:border-slate-800 space-y-4">
                        <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Health &amp; learning support
                        </h4>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          <div>
                            <FormFieldLabel htmlFor="stu-blood" label="Blood group" optional />
                            <select
                              id="stu-blood"
                              value={bloodGroup}
                              onChange={(e) => setBloodGroup(e.target.value)}
                              className={INPUT_CLASS}
                            >
                              <option value="">Select blood group</option>
                              {BLOOD_GROUPS.map((bg) => (
                                <option key={bg} value={bg}>
                                  {bg}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <FormFieldLabel htmlFor="stu-allergies" label="Known allergies" optional />
                            <input
                              id="stu-allergies"
                              value={allergies}
                              onChange={(e) => setAllergies(e.target.value)}
                              placeholder="Food, medication, or environmental"
                              className={INPUT_CLASS}
                            />
                          </div>
                          <div>
                            <FormFieldLabel
                              htmlFor="stu-special-needs"
                              label="Special needs / support"
                              optional
                            />
                            <input
                              id="stu-special-needs"
                              value={specialNeeds}
                              onChange={(e) => setSpecialNeeds(e.target.value)}
                              placeholder="Accessibility, sensory, or IEP"
                              className={INPUT_CLASS}
                            />
                          </div>
                        </div>
                        <div>
                          <FormFieldLabel
                            htmlFor="stu-medical"
                            label="Medical or learning support notes"
                            optional
                          />
                          <textarea
                            id="stu-medical"
                            rows={3}
                            maxLength={500}
                            value={medicalNotes}
                            onChange={(e) => setMedicalNotes(e.target.value)}
                            placeholder="Ongoing medication, dietary restrictions, or emergency medical guidance…"
                            className={TEXTAREA_CLASS}
                          />
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {/* Step 4: Parents & Guardians (supports multiple) */}
                {step === 4 && (
                  <>
                    <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                          Parents &amp; guardians
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                          {guardians.length === 0
                            ? 'Optional — add one or more parents, guardians, or sponsors now, or skip and link later.'
                            : `${guardians.length} ${guardians.length === 1 ? 'contact' : 'contacts'} added · Designate one primary contact and any emergency contacts.`}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleAddGuardian}
                        className="h-9 px-3.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{guardians.length === 0 ? 'Add guardian' : 'Add another'}</span>
                      </button>
                    </div>

                    {guardians.length === 0 ? (
                      <div className="px-6 py-12 text-center space-y-2">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          No parents or guardians added yet
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                          Add the learner&apos;s mother, father, legal guardian, or sponsor now so emergency contacts and school notices are ready on day one — or skip and link them later.
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-200 dark:divide-slate-800">
                        {guardians.map((g, idx) => {
                          const isExpanded = expandedGuardianId === g.id;
                          const displayName = g.fullName.trim() || `Guardian ${idx + 1}`;
                          const metaParts = [
                            RELATIONSHIP_LABELS[g.relationship],
                            g.phone.trim() || 'No phone yet',
                            g.isPrimary ? 'Primary' : '',
                            g.isEmergencyContact ? 'Emergency' : '',
                          ].filter(Boolean);

                          return (
                            <div key={g.id} className="bg-white dark:bg-slate-900">
                              {/* Summary Header Row */}
                              <div className="px-6 py-4 flex items-center justify-between gap-4">
                                <button
                                  type="button"
                                  aria-expanded={isExpanded}
                                  onClick={() =>
                                    setExpandedGuardianId(isExpanded ? null : g.id)
                                  }
                                  className="min-w-0 flex-1 text-left flex items-center gap-3 group"
                                >
                                  <span className="w-7 h-7 rounded-md bg-slate-100 dark:bg-slate-800 text-xs font-mono tabular-nums font-semibold text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                                    {String(idx + 1).padStart(2, '0')}
                                  </span>
                                  <div className="min-w-0">
                                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate group-hover:text-[#1B6E1B] dark:group-hover:text-[#4ade80] transition-colors">
                                      {displayName}
                                    </p>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                                      {metaParts.map((part, pIdx) => (
                                        <React.Fragment key={`${g.id}-m-${pIdx}`}>
                                          {pIdx > 0 && <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>}
                                          <span
                                            className={
                                              part === 'Primary'
                                                ? 'font-semibold text-[#1B6E1B] dark:text-[#4ade80]'
                                                : part === 'Emergency'
                                                  ? 'font-medium text-slate-700 dark:text-slate-300'
                                                  : ''
                                            }
                                          >
                                            {part}
                                          </span>
                                        </React.Fragment>
                                      ))}
                                    </p>
                                  </div>
                                </button>

                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedGuardianId(isExpanded ? null : g.id)
                                    }
                                    className="h-8 px-2.5 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                                  >
                                    <span>{isExpanded ? 'Collapse' : 'Edit'}</span>
                                    {isExpanded ? (
                                      <ChevronUp className="w-3.5 h-3.5" />
                                    ) : (
                                      <ChevronDown className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Remove ${displayName}`}
                                    onClick={() => handleRemoveGuardian(g.id)}
                                    className="h-8 w-8 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:text-red-400 dark:hover:bg-red-950/40 inline-flex items-center justify-center transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>

                              {/* Expanded Editor */}
                              {isExpanded && (
                                <div className="px-6 pb-6 pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-5 bg-slate-50/40 dark:bg-slate-950/30">
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                      <FormFieldLabel
                                        htmlFor={`stu-g-name-${g.id}`}
                                        label="Full name"
                                        required
                                      />
                                      <input
                                        id={`stu-g-name-${g.id}`}
                                        aria-invalid={Boolean(fieldErrors[`guardian.${g.id}.fullName`])}
                                        value={g.fullName}
                                        onChange={(e) =>
                                          handleUpdateGuardian(g.id, 'fullName', e.target.value)
                                        }
                                        placeholder="e.g. Jane Wanjiku"
                                        className={INPUT_CLASS}
                                      />
                                      <FieldError message={fieldErrors[`guardian.${g.id}.fullName`]} />
                                    </div>
                                    <div>
                                      <FormFieldLabel
                                        htmlFor={`stu-g-rel-${g.id}`}
                                        label="Relationship"
                                        required
                                      />
                                      <select
                                        id={`stu-g-rel-${g.id}`}
                                        value={g.relationship}
                                        onChange={(e) =>
                                          handleUpdateGuardian(
                                            g.id,
                                            'relationship',
                                            e.target.value as GuardianRelationship
                                          )
                                        }
                                        className={INPUT_CLASS}
                                      >
                                        <option value="MOTHER">Mother</option>
                                        <option value="FATHER">Father</option>
                                        <option value="GUARDIAN">Guardian</option>
                                        <option value="SPONSOR">Sponsor</option>
                                        <option value="OTHER">Other</option>
                                      </select>
                                    </div>
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                      <FormFieldLabel
                                        htmlFor={`stu-g-phone-${g.id}`}
                                        label="Phone number"
                                        required
                                      />
                                      <input
                                        id={`stu-g-phone-${g.id}`}
                                        type="tel"
                                        aria-invalid={Boolean(fieldErrors[`guardian.${g.id}.phone`])}
                                        value={g.phone}
                                        onChange={(e) =>
                                          handleUpdateGuardian(g.id, 'phone', e.target.value)
                                        }
                                        placeholder="+254 712 345 678"
                                        className={`${INPUT_CLASS} font-mono tabular-nums`}
                                      />
                                      <FieldError message={fieldErrors[`guardian.${g.id}.phone`]} />
                                    </div>
                                    <div>
                                      <FormFieldLabel
                                        htmlFor={`stu-g-email-${g.id}`}
                                        label="Email address"
                                        optional
                                      />
                                      <input
                                        id={`stu-g-email-${g.id}`}
                                        type="email"
                                        aria-invalid={Boolean(fieldErrors[`guardian.${g.id}.email`])}
                                        value={g.email}
                                        onChange={(e) =>
                                          handleUpdateGuardian(g.id, 'email', e.target.value)
                                        }
                                        placeholder="parent@example.com"
                                        className={INPUT_CLASS}
                                      />
                                      <FieldError message={fieldErrors[`guardian.${g.id}.email`]} />
                                    </div>
                                    <div>
                                      <FormFieldLabel
                                        htmlFor={`stu-g-id-${g.id}`}
                                        label="ID number"
                                        optional
                                      />
                                      <input
                                        id={`stu-g-id-${g.id}`}
                                        maxLength={40}
                                        value={g.nationalIdNumber}
                                        onChange={(e) =>
                                          handleUpdateGuardian(g.id, 'nationalIdNumber', e.target.value)
                                        }
                                        placeholder="e.g. 28491032"
                                        className={`${INPUT_CLASS} font-mono tabular-nums`}
                                      />
                                    </div>
                                    <div>
                                      <FormFieldLabel
                                        htmlFor={`stu-g-occ-${g.id}`}
                                        label="Occupation"
                                        optional
                                      />
                                      <input
                                        id={`stu-g-occ-${g.id}`}
                                        value={g.occupation}
                                        onChange={(e) =>
                                          handleUpdateGuardian(g.id, 'occupation', e.target.value)
                                        }
                                        placeholder="Optional"
                                        className={INPUT_CLASS}
                                      />
                                    </div>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 pt-1">
                                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                                      <input
                                        type="radio"
                                        name="primary-guardian-selection"
                                        checked={g.isPrimary}
                                        onChange={() =>
                                          handleUpdateGuardian(g.id, 'isPrimary', true)
                                        }
                                        className="border-slate-300 dark:border-slate-600 text-[#228B22] focus:ring-[#228B22]"
                                      />
                                      <span>Primary guardian</span>
                                    </label>
                                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={g.isEmergencyContact}
                                        onChange={(e) =>
                                          handleUpdateGuardian(
                                            g.id,
                                            'isEmergencyContact',
                                            e.target.checked
                                          )
                                        }
                                        className="rounded border-slate-300 dark:border-slate-600 text-[#228B22] focus:ring-[#228B22]"
                                      />
                                      <span>Emergency contact</span>
                                    </label>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}

                {/* Step 5: Review & Confirm */}
                {step === 5 && (
                  <>
                    <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800">
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                        Review &amp; enroll
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Confirm the learner details before creating the official student record.
                      </p>
                    </div>

                    <div className="px-6 py-2 divide-y divide-slate-200 dark:divide-slate-800">
                      {/* Placement summary */}
                      <section className="py-5">
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            01. Placement &amp; enrollment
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
                          <ReviewRow label="School" value={selectedSchool ? `${selectedSchool.name} (${selectedSchool.code})` : ''} />
                          <ReviewRow label="Branch / campus" value={selectedCampus?.name ?? 'Main Campus'} />
                          <ReviewRow label="Enrollment type" value={enrollmentSource === 'TRANSFER' ? 'Transfer student' : 'Walk-in / assisted'} />
                          <ReviewRow label="Grade & stream" value={[gradeLevel, stream].filter(Boolean).join(' · ')} />
                          <ReviewRow
                            label="Intake cycle"
                            value={[intakeYear, intakeTerm ? INTAKE_TERM_LABELS[intakeTerm] : ''].filter(Boolean).join(' · ')}
                            mono
                          />
                          <ReviewRow
                            label="Boarding & meals"
                            value={[
                              boardingPreference ? BOARDING_LABELS[boardingPreference] : '',
                              mealPlanPreference ? MEAL_LABELS[mealPlanPreference] : '',
                              transportRequired ? 'Transport required' : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          />
                          {(previousSchool.trim() || previousGradeCompleted.trim()) && (
                            <ReviewRow
                              label="Previous schooling"
                              value={[previousSchool.trim(), previousGradeCompleted.trim()].filter(Boolean).join(' · ')}
                            />
                          )}
                          {enrollmentSource === 'TRANSFER' && reasonForTransfer.trim() && (
                            <ReviewRow label="Transfer reason" value={reasonForTransfer.trim()} />
                          )}
                          {coCurricularInterests.trim() && (
                            <ReviewRow label="Co-curricular" value={coCurricularInterests.trim()} />
                          )}
                        </dl>
                      </section>

                      {/* Identity summary */}
                      <section className="py-5">
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            02. Learner identity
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
                          <ReviewRow label="Full name" value={fullName} />
                          <ReviewRow label="Date of birth" value={`${dateOfBirth} · ${studentAge}`} mono />
                          <ReviewRow label="Gender" value={GENDER_LABELS[gender]} />
                          <ReviewRow label="Admission no." value="Assigned automatically on save" mono />
                          <ReviewRow label="Admission date" value={`${todayFormatted} · System`} mono />
                          {(nationalNemisUpi.trim() || birthCertificateNumber.trim()) && (
                            <ReviewRow
                              label="Identifiers"
                              value={[
                                nationalNemisUpi.trim() ? `NEMIS: ${nationalNemisUpi.trim()}` : '',
                                birthCertificateNumber.trim() ? `Birth cert: ${birthCertificateNumber.trim()}` : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                              mono
                            />
                          )}
                          <ReviewRow
                            label="Background"
                            value={[nationality.trim(), religion.trim(), languagesSpoken.trim()]
                              .filter(Boolean)
                              .join(' · ')}
                          />
                        </dl>
                      </section>

                      {/* Residence & Health summary */}
                      <section className="py-5">
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            03. Residence &amp; health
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
                            label="Location"
                            value={[subCounty, county].filter(Boolean).join(', ') || 'Not specified'}
                          />
                          <ReviewRow label="Home address" value={homeAddress.trim() || 'Not specified'} />
                          <ReviewRow label="Blood group" value={bloodGroup || 'Not specified'} mono={Boolean(bloodGroup)} />
                          <ReviewRow
                            label="Allergies & support"
                            value={
                              [allergies.trim(), specialNeeds.trim()].filter(Boolean).join(' · ') ||
                              'None noted'
                            }
                          />
                          {medicalNotes.trim() && (
                            <ReviewRow label="Medical notes" value={medicalNotes.trim()} />
                          )}
                        </dl>
                      </section>

                      {/* Guardians summary */}
                      <section className="py-5">
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                            04. Parents &amp; guardians
                            {guardians.length > 0 ? ` (${guardians.length})` : ''}
                          </h4>
                          <button
                            type="button"
                            onClick={() => goToStep(4)}
                            className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                          >
                            Edit
                          </button>
                        </div>
                        {guardians.length > 0 ? (
                          <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
                            {guardians.map((g, idx) => (
                              <dl
                                key={g.id}
                                className="py-2 first:pt-0 last:pb-0 divide-y divide-slate-100 dark:divide-slate-800/60"
                              >
                                <ReviewRow
                                  label={`Guardian ${idx + 1}`}
                                  value={[
                                    g.fullName.trim() || '—',
                                    RELATIONSHIP_LABELS[g.relationship],
                                    g.isPrimary ? 'Primary' : '',
                                    g.isEmergencyContact ? 'Emergency' : '',
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                />
                                <ReviewRow label="Phone" value={g.phone.trim() || '—'} mono />
                                {g.email.trim() && (
                                  <ReviewRow label="Email" value={g.email.trim()} />
                                )}
                                {g.nationalIdNumber.trim() && (
                                  <ReviewRow label="ID number" value={g.nationalIdNumber.trim()} mono />
                                )}
                                {g.occupation.trim() && (
                                  <ReviewRow label="Occupation" value={g.occupation.trim()} />
                                )}
                              </dl>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-500 dark:text-slate-400 py-1">
                            Skipped for now — can be linked on the student profile after enrollment.
                          </p>
                        )}
                      </section>
                    </div>
                  </>
                )}

                <StepWizardFooter
                  currentStep={step}
                  totalSteps={5}
                  isFirstStep={step === 1}
                  isLastStep={step === 5}
                  nextLabel={step === 4 ? 'Review details' : 'Continue'}
                  submitLabel={submitting ? 'Enrolling…' : 'Enroll student'}
                  submittingLabel="Enrolling student…"
                  submitting={submitting}
                  submitDisabled={!selectedSchoolId}
                  helperText={
                    step === 3 || step === 4
                      ? 'Optional step — you can continue without filling this out.'
                      : undefined
                  }
                  onBack={handleBack}
                  onNext={handleNext}
                  onCancel={() => navigate('/app/students/list')}
                />
              </div>
            </div>

            {/* Sticky Live Preview & Step Progress Rail */}
            <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-6">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center gap-3.5">
                  <div className="w-12 h-12 rounded-xl bg-[#228B22]/10 dark:bg-[#4ade80]/15 text-[#1B6E1B] dark:text-[#4ade80] font-display font-bold text-base flex items-center justify-center shrink-0">
                    {initials}
                  </div>
                  <div className="min-w-0">
                    <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {fullName || 'New Student'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                      {gradeLevel || 'Grade pending'}
                      {stream ? ` · ${stream}` : ''}
                      {studentAge !== '—' ? ` · ${studentAge}` : ''}
                    </p>
                  </div>
                </div>

                <dl className="px-6 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  <div className="py-3 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">School</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 text-right truncate">
                      {selectedSchool?.name ?? '—'}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">Branch</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 text-right truncate">
                      {selectedCampus?.name ?? 'Main Campus'}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">Admission no.</dt>
                    <dd className="font-mono font-semibold text-[#1B6E1B] dark:text-[#4ade80]">
                      Auto-generated
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">Intake</dt>
                    <dd className="text-slate-900 dark:text-slate-100 tabular-nums">
                      {intakeYear || '—'}
                      {intakeTerm ? ` · ${INTAKE_TERM_LABELS[intakeTerm]}` : ''}
                    </dd>
                  </div>
                  {guardians.length > 0 && (
                    <div className="py-3 flex items-center justify-between gap-3">
                      <dt className="text-slate-500 dark:text-slate-400">
                        {guardians.length === 1 ? 'Guardian' : 'Guardians'}
                      </dt>
                      <dd className="text-slate-900 dark:text-slate-100 text-right truncate tabular-nums">
                        {primaryGuardian?.fullName.trim() || `${guardians.length} added`}
                        {guardians.length > 1 ? ` +${guardians.length - 1}` : ''}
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
                        onClick={() => goToStep(item.id as StudentStep)}
                        className={`w-full flex items-center justify-between gap-2 py-1.5 px-2 -mx-2 rounded-md text-left text-xs transition-colors ${
                          isCurrent
                            ? 'bg-[#228B22]/8 dark:bg-[#4ade80]/10 text-slate-900 dark:text-slate-100 font-semibold'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <span className="truncate tabular-nums">
                          {idx + 1}. {item.label}
                        </span>
                        {done && item.id < 5 ? (
                          <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                        ) : (
                          <span className="text-[11px] font-normal text-slate-400 dark:text-slate-500 shrink-0">
                            {isCurrent ? 'Current' : item.optional ? 'Optional' : item.id === 5 ? 'Final' : 'Required'}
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
