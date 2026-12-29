import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Loader2,
  UserPlus,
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
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

type ManualEnrollmentSource = 'WALK_IN' | 'TRANSFER';

interface AcademicsLookupResponse {
  academicYears?: AcademicYearRecord[];
  terms?: TermRecord[];
  gradeLevels?: GradeLevelRecord[];
  classes?: ClassRecord[];
}

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Unknown'] as const;

const BOARDING_LABELS: Record<BoardingPreference, string> = {
  DAY: 'Day scholar',
  BOARDING: 'Boarding',
  FLEXIBLE: 'Day or boarding',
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

export function AddStudentPage() {
  const { user, activeContext, contexts, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const organizationId = activeContext?.organizationId ?? contexts[0]?.organizationId ?? null;
  const canViewApplicants = isPlatformAdmin || hasPermission('application.read');
  const canManageAcademics = isPlatformAdmin || hasPermission('academic.read');

  const [schools, setSchools] = useState<SchoolRecord[]>([]);
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);
  const [gradeLevels, setGradeLevels] = useState<GradeLevelRecord[]>([]);
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [loadingSchools, setLoadingSchools] = useState(true);
  const [loadingAcademics, setLoadingAcademics] = useState(false);
  const [academicsUnavailable, setAcademicsUnavailable] = useState(false);

  // 01. Placement & Enrollment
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

  // 02. Learner Identity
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

  // 03. Residential Address
  const [county, setCounty] = useState('');
  const [subCounty, setSubCounty] = useState('');
  const [homeAddress, setHomeAddress] = useState('');

  // 04. Health & Learning Support
  const [bloodGroup, setBloodGroup] = useState('');
  const [allergies, setAllergies] = useState('');
  const [specialNeeds, setSpecialNeeds] = useState('');
  const [medicalNotes, setMedicalNotes] = useState('');

  // 05. Optional Parent / Guardian
  const [linkGuardianNow, setLinkGuardianNow] = useState(false);
  const [guardianName, setGuardianName] = useState('');
  const [guardianRelationship, setGuardianRelationship] = useState<GuardianRelationship>('MOTHER');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [guardianEmail, setGuardianEmail] = useState('');
  const [guardianOccupation, setGuardianOccupation] = useState('');
  const [guardianIsPrimary, setGuardianIsPrimary] = useState(true);
  const [guardianIsEmergency, setGuardianIsEmergency] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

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

  // Load campuses & saved academics (grades, streams, active year/term) when school changes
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

  // Saved streams derived from school's active classes (prioritizing selected branch & grade)
  const { matchingStreams, otherSchoolStreams, allSavedStreams } = useMemo(() => {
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
    const matchedKeys = new Set(matched.map((s) => s.toLowerCase()));
    const others = allSaved.filter((s) => !matchedKeys.has(s.toLowerCase()));

    return {
      matchingStreams: matched,
      otherSchoolStreams: others,
      allSavedStreams: allSaved,
    };
  }, [classes, campusId, campuses.length, selectedGradeRecord]);

  // Keep selected stream valid when saved streams load/change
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

  const sectionStatus = useMemo(() => {
    const placementDone = Boolean(selectedSchoolId && gradeLevel.trim() && stream.trim());
    const identityDone = Boolean(firstName.trim() && lastName.trim() && dateOfBirth);
    const residenceDone = Boolean(county || homeAddress.trim());
    const healthDone = Boolean(bloodGroup || allergies.trim() || specialNeeds.trim() || medicalNotes.trim());
    const guardianDone = linkGuardianNow && Boolean(guardianName.trim() && guardianPhone.trim().length >= 7);
    return {
      placement: placementDone,
      identity: identityDone,
      residence: residenceDone,
      health: healthDone,
      guardian: guardianDone,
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
    linkGuardianNow,
    guardianName,
    guardianPhone,
  ]);

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!selectedSchoolId) {
      setFormError('Select a school to enroll this student in.');
      scrollToSection('section-placement');
      return;
    }
    if (!gradeLevel.trim()) {
      setFormError('Select or enter the grade level.');
      scrollToSection('section-placement');
      return;
    }
    if (!stream.trim()) {
      setFormError(
        allSavedStreams.length === 0
          ? 'No saved streams exist for this school yet. Add a stream in Academics before enrolling.'
          : 'Select a saved stream for this student.'
      );
      scrollToSection('section-placement');
      return;
    }
    if (!firstName.trim() || !lastName.trim()) {
      setFormError('First name and last name are required.');
      scrollToSection('section-identity');
      return;
    }
    if (!dateOfBirth) {
      setFormError('Date of birth is required.');
      scrollToSection('section-identity');
      return;
    }
    if (linkGuardianNow) {
      if (guardianName.trim().length < 2) {
        setFormError('Enter the guardian’s full name or turn off guardian linking for now.');
        scrollToSection('section-guardian');
        return;
      }
      if (guardianPhone.trim().length < 7) {
        setFormError('Enter a valid guardian phone number (at least 7 digits).');
        scrollToSection('section-guardian');
        return;
      }
      if (guardianEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guardianEmail.trim())) {
        setFormError('Enter a valid guardian email address or leave it blank.');
        scrollToSection('section-guardian');
        return;
      }
    }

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

      let guardianWarning: string | null = null;
      if (linkGuardianNow && guardianName.trim() && guardianPhone.trim()) {
        try {
          await apiFetch(`/students/${encodeURIComponent(created.student.id)}/guardians`, {
            method: 'POST',
            body: JSON.stringify({
              fullName: guardianName.trim(),
              phone: guardianPhone.trim(),
              email: guardianEmail.trim() || '',
              occupation: guardianOccupation.trim() || null,
              relationship: guardianRelationship,
              isPrimary: guardianIsPrimary,
              isEmergencyContact: guardianIsEmergency,
            }),
          });
        } catch (gErr) {
          guardianWarning =
            gErr instanceof Error ? gErr.message : 'Could not link guardian automatically.';
        }
      }

      if (guardianWarning) {
        notify(
          'success',
          `Enrolled ${fullName} (${created.student.admissionNumber}). Guardian link skipped: ${guardianWarning}`
        );
      } else {
        notify(
          'success',
          `Enrolled ${fullName} as ${created.student.admissionNumber}.`
        );
      }
      navigate(`/app/students/${encodeURIComponent(created.student.id)}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to enroll student.';
      setFormError(msg);
      notify('error', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell
      title="Add Student"
      breadcrumb="Students / Add Student"
      actions={
        <div className="flex items-center gap-2">
          {canViewApplicants && (
            <button
              type="button"
              onClick={() => navigate('/app/applicants')}
              className="hidden sm:inline-flex h-9 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <span>Applicants</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate('/app/students/list')}
            className="h-9 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Student list</span>
          </button>
        </div>
      }
    >
      {loadingSchools ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-14 text-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#228B22] mx-auto mb-2" />
          <p className="text-sm text-slate-500 dark:text-slate-400">Loading enrollment form…</p>
        </div>
      ) : schools.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center max-w-xl mx-auto">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            No schools available
          </h2>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
            Create or switch to a school before enrolling students manually.
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Calm Editorial Header Strip */}
          <header className="pb-5 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="max-w-2xl">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Direct Enrollment · Walk-in &amp; Assisted Intake
              </p>
              <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
                Enroll a student directly
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Register walk-in or staff-assisted students without an online application.
                Admission number and admission date are assigned automatically on save.
              </p>
            </div>
            {canViewApplicants && (
              <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 shrink-0">
                <span>Already applied online?</span>
                <button
                  type="button"
                  onClick={() => navigate('/app/applicants')}
                  className="font-semibold text-[#1B6E1B] dark:text-[#4ade80] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <span>Enroll from applicant details</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </header>

          {formError && (
            <div
              role="alert"
              className="px-4 py-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs font-medium text-red-700 dark:text-red-300"
            >
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Main Enrollment Flow */}
            <div className="lg:col-span-8 space-y-6">
              {/* 01. Placement & Enrollment */}
              <section
                id="section-placement"
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 scroll-mt-6"
              >
                <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      01. Placement &amp; enrollment
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      School, branch, grade, saved stream, intake cycle, and learner preferences.
                    </p>
                  </div>
                  {/* Interactive Enrollment Type Segmented Control */}
                  <div
                    role="group"
                    aria-label="Enrollment type"
                    className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80"
                  >
                    {(
                      [
                        { value: 'WALK_IN', label: 'Walk-in / assisted' },
                        { value: 'TRANSFER', label: 'Transfer student' },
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
                  {/* School & Branch */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <FormFieldLabel htmlFor="stu-school" label="School" required />
                      <select
                        id="stu-school"
                        value={selectedSchoolId}
                        onChange={(e) => setSelectedSchoolId(e.target.value)}
                        required
                        className={INPUT_CLASS}
                      >
                        {schools.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.code})
                          </option>
                        ))}
                      </select>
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

                  {/* Grade, Saved Stream, Boarding */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <FormFieldLabel htmlFor="stu-grade" label="Grade level" required />
                      {gradeLevels.length > 0 ? (
                        <select
                          id="stu-grade"
                          value={gradeLevel}
                          onChange={(e) => setGradeLevel(e.target.value)}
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
                          value={gradeLevel}
                          onChange={(e) => setGradeLevel(e.target.value)}
                          placeholder="e.g. Grade 4"
                          className={INPUT_CLASS}
                        />
                      )}
                    </div>

                    <div>
                      <div className="flex items-baseline justify-between gap-2 mb-1.5">
                        <label
                          htmlFor="stu-stream"
                          className="text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Stream
                          <span className="ml-0.5 text-red-600 dark:text-red-400 font-semibold">*</span>
                        </label>
                        {canManageAcademics && (
                          <button
                            type="button"
                            onClick={() => navigate('/app/academics/streams')}
                            className="text-[11px] font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap"
                          >
                            Manage streams
                          </button>
                        )}
                      </div>
                      {loadingAcademics ? (
                        <div className="h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 flex items-center gap-2 text-xs text-slate-500">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Loading streams…</span>
                        </div>
                      ) : allSavedStreams.length > 0 ? (
                        <select
                          id="stu-stream"
                          value={stream}
                          onChange={(e) => setStream(e.target.value)}
                          required
                          className={INPUT_CLASS}
                        >
                          <option value="">Select saved stream</option>
                          {matchingStreams.length > 0 && otherSchoolStreams.length > 0 ? (
                            <>
                              <optgroup label="Assigned to selected grade">
                                {matchingStreams.map((s) => (
                                  <option key={`m-${s}`} value={s}>
                                    {s}
                                  </option>
                                ))}
                              </optgroup>
                              <optgroup label="Other saved streams">
                                {otherSchoolStreams.map((s) => (
                                  <option key={`o-${s}`} value={s}>
                                    {s}
                                  </option>
                                ))}
                              </optgroup>
                            </>
                          ) : (
                            allSavedStreams.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))
                          )}
                        </select>
                      ) : academicsUnavailable ? (
                        <input
                          id="stu-stream"
                          required
                          value={stream}
                          onChange={(e) => setStream(e.target.value)}
                          placeholder="Enter stream name"
                          className={INPUT_CLASS}
                        />
                      ) : (
                        <select
                          id="stu-stream"
                          value=""
                          disabled
                          className={`${INPUT_CLASS} disabled:opacity-65`}
                        >
                          <option value="">No saved streams yet</option>
                        </select>
                      )}
                      {!loadingAcademics && !academicsUnavailable && allSavedStreams.length === 0 && (
                        <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                          Add streams in Academics → Streams first to assign this learner.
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
                        <option value="FLEXIBLE">Day or boarding (flexible)</option>
                      </select>
                    </div>
                  </div>

                  {/* Intake Cycle & Meal Plan */}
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

                  {/* Prior Schooling & Student Preferences */}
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
                          School transport / bus service required
                        </label>
                      </div>
                    </div>
                  </div>
                </div>
              </section>

              {/* 02. Learner Identity */}
              <section
                id="section-identity"
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 scroll-mt-6"
              >
                <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    02. Learner identity
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Official student details displayed on rosters, ID cards, and academic reports.
                  </p>
                </div>

                <div className="p-6 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <FormFieldLabel htmlFor="stu-first" label="First name" required />
                      <input
                        id="stu-first"
                        required
                        value={firstName}
                        onChange={(e) => setFirstName(e.target.value)}
                        placeholder="Amani"
                        className={INPUT_CLASS}
                      />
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
                        value={lastName}
                        onChange={(e) => setLastName(e.target.value)}
                        placeholder="Kamau"
                        className={INPUT_CLASS}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <FormFieldLabel label="Date of birth" required />
                      <DatePicker
                        required
                        value={dateOfBirth}
                        ariaLabel="Date of birth"
                        onChange={setDateOfBirth}
                      />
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
              </section>

              {/* 03. Residential Address */}
              <section
                id="section-residence"
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 scroll-mt-6"
              >
                <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    03. Residential address
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Home location used for bus routing, correspondence, and emergency outreach.
                  </p>
                </div>

                <div className="p-6 space-y-4">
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
              </section>

              {/* 04. Health & Learning Support */}
              <section
                id="section-health"
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 scroll-mt-6"
              >
                <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    04. Health &amp; learning support
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Key medical, dietary, or classroom accommodation notes for staff care.
                  </p>
                </div>

                <div className="p-6 space-y-4">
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
              </section>

              {/* 05. Parent / Guardian (Optional Quick Link) */}
              <section
                id="section-guardian"
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 scroll-mt-6"
              >
                <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      05. Primary parent / guardian
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Optionally link a parent or guardian now. Additional contacts can be added on the student profile.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={linkGuardianNow}
                      onChange={(e) => setLinkGuardianNow(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-600 text-[#228B22] focus:ring-[#228B22]"
                    />
                    <span>Link now</span>
                  </label>
                </div>

                {linkGuardianNow ? (
                  <div className="p-6 space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <FormFieldLabel
                          htmlFor="stu-g-name"
                          label="Full name"
                          required
                        />
                        <input
                          id="stu-g-name"
                          value={guardianName}
                          onChange={(e) => setGuardianName(e.target.value)}
                          placeholder="e.g. Jane Wanjiku"
                          className={INPUT_CLASS}
                        />
                      </div>
                      <div>
                        <FormFieldLabel
                          htmlFor="stu-g-rel"
                          label="Relationship"
                          required
                        />
                        <select
                          id="stu-g-rel"
                          value={guardianRelationship}
                          onChange={(e) =>
                            setGuardianRelationship(e.target.value as GuardianRelationship)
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

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <FormFieldLabel
                          htmlFor="stu-g-phone"
                          label="Phone number"
                          required
                        />
                        <input
                          id="stu-g-phone"
                          type="tel"
                          value={guardianPhone}
                          onChange={(e) => setGuardianPhone(e.target.value)}
                          placeholder="+254 712 345 678"
                          className={`${INPUT_CLASS} font-mono tabular-nums`}
                        />
                      </div>
                      <div>
                        <FormFieldLabel
                          htmlFor="stu-g-email"
                          label="Email address"
                          optional
                        />
                        <input
                          id="stu-g-email"
                          type="email"
                          value={guardianEmail}
                          onChange={(e) => setGuardianEmail(e.target.value)}
                          placeholder="parent@example.com"
                          className={INPUT_CLASS}
                        />
                      </div>
                      <div>
                        <FormFieldLabel
                          htmlFor="stu-g-occ"
                          label="Occupation"
                          optional
                        />
                        <input
                          id="stu-g-occ"
                          value={guardianOccupation}
                          onChange={(e) => setGuardianOccupation(e.target.value)}
                          placeholder="Optional"
                          className={INPUT_CLASS}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-6 pt-1">
                      <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={guardianIsPrimary}
                          onChange={(e) => setGuardianIsPrimary(e.target.checked)}
                          className="rounded border-slate-300 dark:border-slate-600 text-[#228B22] focus:ring-[#228B22]"
                        />
                        <span>Primary guardian</span>
                      </label>
                      <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={guardianIsEmergency}
                          onChange={(e) => setGuardianIsEmergency(e.target.checked)}
                          className="rounded border-slate-300 dark:border-slate-600 text-[#228B22] focus:ring-[#228B22]"
                        />
                        <span>Emergency contact</span>
                      </label>
                    </div>
                  </div>
                ) : (
                  <div className="px-6 py-4 text-xs text-slate-500 dark:text-slate-400">
                    Skipped for now — you can link one or more parents/guardians on the student profile immediately after enrollment.
                  </div>
                )}
              </section>
            </div>

            {/* Sticky Live Preview & Readiness Rail */}
            <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-6">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                {/* Identity Summary Header */}
                <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center gap-3.5">
                  <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-display font-bold text-base flex items-center justify-center shrink-0">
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

                {/* Unboxed Summary Key-Values */}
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
                    <dt className="text-slate-500 dark:text-slate-400">Enrollment type</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100">
                      {enrollmentSource === 'TRANSFER' ? 'Transfer' : 'Walk-in / assisted'}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">Admission no.</dt>
                    <dd className="font-mono font-semibold text-[#1B6E1B] dark:text-[#4ade80]">
                      Auto-generated
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">Admission date</dt>
                    <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {todayFormatted} · System
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">Gender &amp; age</dt>
                    <dd className="text-slate-900 dark:text-slate-100 tabular-nums">
                      {GENDER_LABELS[gender]} · {studentAge}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">Intake</dt>
                    <dd className="text-slate-900 dark:text-slate-100 tabular-nums">
                      {intakeYear || '—'}
                      {intakeTerm ? ` · ${INTAKE_TERM_LABELS[intakeTerm]}` : ''}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">Boarding</dt>
                    <dd className="text-slate-900 dark:text-slate-100">
                      {boardingPreference ? BOARDING_LABELS[boardingPreference] : '—'}
                    </dd>
                  </div>
                  {linkGuardianNow && guardianName.trim() && (
                    <div className="py-3 flex items-center justify-between gap-3">
                      <dt className="text-slate-500 dark:text-slate-400">Guardian</dt>
                      <dd className="text-slate-900 dark:text-slate-100 text-right truncate">
                        {guardianName.trim()} · {RELATIONSHIP_LABELS[guardianRelationship]}
                      </dd>
                    </div>
                  )}
                </dl>

                {/* Interactive Section Jump List */}
                <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-2">
                    Sections
                  </p>
                  {(
                    [
                      { id: 'section-placement', label: '01. Placement & stream', done: sectionStatus.placement, req: true },
                      { id: 'section-identity', label: '02. Learner identity', done: sectionStatus.identity, req: true },
                      { id: 'section-residence', label: '03. Residential address', done: sectionStatus.residence, req: false },
                      { id: 'section-health', label: '04. Health & support', done: sectionStatus.health, req: false },
                      { id: 'section-guardian', label: '05. Primary guardian', done: sectionStatus.guardian, req: false },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => scrollToSection(item.id)}
                      className="w-full flex items-center justify-between gap-2 py-1 text-left text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors"
                    >
                      <span className="truncate">{item.label}</span>
                      {item.done ? (
                        <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                      ) : (
                        <span className="text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
                          {item.req ? 'Required' : 'Optional'}
                        </span>
                      )}
                    </button>
                  ))}
                </div>

                {/* Single Primary Action */}
                <div className="px-6 pb-6 pt-2 space-y-2">
                  <button
                    type="submit"
                    disabled={submitting || !selectedSchoolId}
                    className="w-full h-10 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-55 disabled:cursor-not-allowed transition-colors inline-flex items-center justify-center gap-1.5"
                  >
                    {submitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <UserPlus className="w-4 h-4" />
                    )}
                    <span>{submitting ? 'Enrolling student…' : 'Enroll student'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/app/students/list')}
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
