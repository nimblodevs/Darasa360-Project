import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  Download,
  FileImage,
  FileText,
  Loader2,
  Mail,
  Phone,
  Plus,
  Search,
  Send,
  ShieldAlert,
  Star,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import type {
  ApplicantDocumentType,
  ApplicantWithDetails,
  ApplicationSource,
  BoardingPreference,
  Gender,
  GuardianRelationship,
  IntakeTerm,
  MealPlanPreference,
} from '@shared/types.ts';
import { KENYA_COUNTIES, getSubCountiesForCounty } from '@shared/kenyaLocations.ts';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { DatePicker } from '../components/DatePicker.tsx';
import {
  DOCUMENT_FORMAT_LABELS,
  DocumentPreviewModal,
  formatDocumentSize,
  type DocumentPreviewItem,
} from '../components/DocumentPreviewModal.tsx';
import {
  DocumentUploader,
  type UploadedDocumentFile,
} from '../components/DocumentUploader.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { LoadingState } from '../components/LoadingState.tsx';
import { PAGE_HEADER_SECONDARY_BTN, PageHeader } from '../components/PageHeader.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import {
  APPLICANT_DOCUMENT_TYPES,
  formatApplicantName,
  formatShortDate,
} from '../components/admissions/applicantUtils.ts';
import { downloadApplicationFormPdf } from '../components/admissions/applicationFormPdf.ts';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

interface AdmissionSchoolOption {
  id: string;
  organizationId: string;
  organizationName: string;
  name: string;
  code: string;
  operatingModel: 'STANDALONE' | 'MULTI_CAMPUS';
  county: string | null;
  subCounty: string | null;
  campuses: Array<{ id: string; name: string; code: string; isDefault: boolean }>;
}

interface StagedDocument {
  localId: string;
  type: ApplicantDocumentType;
  name: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
  sizeBytes: number;
  dataUrl: string;
}

type WizardStep = 1 | 2 | 3 | 4 | 5;

const WIZARD_STEPS: ReadonlyArray<{
  id: WizardStep;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 1,
    label: 'School & Placement',
    shortLabel: 'School',
    description: 'Choose the school, branch, and target grade you are applying to join.',
  },
  {
    id: 2,
    label: 'Applicant Details',
    shortLabel: 'Applicant',
    description: 'Student identity details carried forward onto the enrolled student profile.',
  },
  {
    id: 3,
    label: 'Parents / Guardians',
    shortLabel: 'Guardians',
    description: 'Add one or more parents, legal guardians, or sponsors. You may mark more than one as primary.',
  },
  {
    id: 4,
    label: 'Supporting Documents',
    shortLabel: 'Documents',
    description: 'Attach supporting PDF or image files for admissions review (optional now, recommended).',
  },
  {
    id: 5,
    label: 'Review & Submit',
    shortLabel: 'Review',
    description: 'Confirm your details and attached documents before submitting.',
  },
];

const SOURCE_LABELS: Record<ApplicationSource, string> = {
  ONLINE: 'Online admission',
  TRANSFER: 'Transfer student',
  WALK_IN: 'Walk-in / assisted',
};

const INTAKE_TERM_LABELS: Record<IntakeTerm, string> = {
  TERM_1: 'Term 1',
  TERM_2: 'Term 2',
  TERM_3: 'Term 3',
};

const BOARDING_LABELS: Record<BoardingPreference, string> = {
  DAY: 'Day scholar',
  BOARDING: 'Boarding',
  FLEXIBLE: 'Day or boarding (flexible)',
};

const MEAL_PLAN_LABELS: Record<MealPlanPreference, string> = {
  SCHOOL_LUNCH: 'School lunch program',
  PACKED_LUNCH: 'Packed lunch from home',
  NOT_APPLICABLE: 'Not applicable',
};

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Unknown'] as const;

const GENDER_LABELS: Record<Gender, string> = {
  FEMALE: 'Female',
  MALE: 'Male',
  OTHER: 'Other',
};

const RELATIONSHIP_LABELS: Record<GuardianRelationship, string> = {
  MOTHER: 'Mother',
  FATHER: 'Father',
  GUARDIAN: 'Guardian',
  SPONSOR: 'Sponsor',
  OTHER: 'Other',
};

interface GuardianDraft {
  localId: string;
  fullName: string;
  phone: string;
  email: string;
  occupation: string;
  nationalId: string;
  address: string;
  relationship: GuardianRelationship;
  isPrimary: boolean;
  isEmergencyContact: boolean;
}

const MAX_GUARDIANS = 6;

function createEmptyGuardian(overrides?: Partial<GuardianDraft>): GuardianDraft {
  return {
    localId: `g-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    fullName: '',
    phone: '',
    email: '',
    occupation: '',
    nationalId: '',
    address: '',
    relationship: 'MOTHER',
    isPrimary: true,
    isEmergencyContact: true,
    ...overrides,
  };
}

interface SearchableFieldItem {
  id: string;
  label: string;
  step: WizardStep;
  elementId: string;
  keywords: string;
  docType?: ApplicantDocumentType;
}

const SEARCHABLE_FIELDS: ReadonlyArray<SearchableFieldItem> = [
  { id: 'school', label: 'School', step: 1, elementId: 'apply-school', keywords: 'school institution campus academy select' },
  { id: 'source', label: 'Application type', step: 1, elementId: 'apply-source', keywords: 'online transfer source type' },
  { id: 'campus', label: 'Preferred branch / campus', step: 1, elementId: 'apply-campus', keywords: 'branch campus location preferred' },
  { id: 'alt-campus', label: 'Alternate branch', step: 1, elementId: 'apply-alt-campus', keywords: 'alternate second backup branch campus' },
  { id: 'grade', label: 'Target grade / class', step: 1, elementId: 'apply-grade', keywords: 'grade class form level year placement target' },
  { id: 'stream', label: 'Preferred stream', step: 1, elementId: 'apply-stream', keywords: 'stream section arm east west north south' },
  { id: 'intake-year', label: 'Intake year', step: 1, elementId: 'apply-intake-year', keywords: 'intake year admission academic cycle' },
  { id: 'intake-term', label: 'Intake term', step: 1, elementId: 'apply-intake-term', keywords: 'intake term semester start date' },
  { id: 'boarding', label: 'Day / boarding preference', step: 1, elementId: 'apply-boarding', keywords: 'day boarding hostel scholar residence' },
  { id: 'prev-school', label: 'Previous school', step: 1, elementId: 'apply-prev', keywords: 'previous former last school transfer' },
  { id: 'prev-grade', label: 'Previous grade completed', step: 1, elementId: 'apply-prev-grade', keywords: 'previous grade completed class last' },
  { id: 'transfer-reason', label: 'Reason for transfer', step: 1, elementId: 'apply-transfer-reason', keywords: 'transfer reason relocation leaving' },
  { id: 'meal-plan', label: 'Meal plan preference', step: 1, elementId: 'apply-meal', keywords: 'meal lunch food catering packed' },
  { id: 'transport', label: 'School transport required', step: 1, elementId: 'apply-transport', keywords: 'bus transport van shuttle pick up drop' },
  { id: 'cocurricular', label: 'Co-curricular interests', step: 1, elementId: 'apply-cocurricular', keywords: 'sports clubs music drama co-curricular activities' },
  { id: 'first-name', label: 'First name', step: 2, elementId: 'apply-first', keywords: 'first given student applicant name' },
  { id: 'middle-name', label: 'Middle name', step: 2, elementId: 'apply-mid', keywords: 'middle second other name' },
  { id: 'last-name', label: 'Last name', step: 2, elementId: 'apply-last', keywords: 'last surname family name' },
  { id: 'dob', label: 'Date of birth', step: 2, elementId: 'apply-first', keywords: 'date of birth dob birthday born' },
  { id: 'age', label: 'Age (calculated)', step: 2, elementId: 'apply-age', keywords: 'age years old calculated birthday dob' },
  { id: 'gender', label: 'Gender', step: 2, elementId: 'apply-gender', keywords: 'gender sex male female boy girl' },
  { id: 'nemis', label: 'NEMIS / UPI', step: 2, elementId: 'apply-nemis', keywords: 'nemis upi identifier id national learner number' },
  { id: 'birth-cert', label: 'Birth certificate number', step: 2, elementId: 'apply-birth-cert', keywords: 'birth certificate entry number serial' },
  { id: 'nationality', label: 'Nationality', step: 2, elementId: 'apply-nationality', keywords: 'nationality citizenship country kenyan' },
  { id: 'religion', label: 'Religion', step: 2, elementId: 'apply-religion', keywords: 'religion faith denomination' },
  { id: 'county', label: 'County', step: 2, elementId: 'apply-county', keywords: 'county region location residence home' },
  { id: 'sub-county', label: 'Sub-county / constituency', step: 2, elementId: 'apply-sub-county', keywords: 'sub-county subcounty constituency ward area' },
  { id: 'home-address', label: 'Home address', step: 2, elementId: 'apply-address', keywords: 'home address estate street house postal box' },
  { id: 'languages', label: 'Languages spoken', step: 2, elementId: 'apply-languages', keywords: 'languages spoken english kiswahili mother tongue' },
  { id: 'blood-group', label: 'Blood group', step: 2, elementId: 'apply-blood-group', keywords: 'blood group type medical health' },
  { id: 'allergies', label: 'Known allergies', step: 2, elementId: 'apply-allergies', keywords: 'allergies food drug asthma reaction health' },
  { id: 'special-needs', label: 'Special needs / accommodations', step: 2, elementId: 'apply-special-needs', keywords: 'special needs disability accessibility iep accommodation' },
  { id: 'medical', label: 'Medical or learning support notes', step: 2, elementId: 'apply-medical', keywords: 'medical health allergy allergies medication disability learning support special needs' },
  { id: 'g-name', label: 'Guardian full name', step: 3, elementId: 'apply-gname-0', keywords: 'guardian parent mother father sponsor contact name primary' },
  { id: 'g-rel', label: 'Guardian relationship', step: 3, elementId: 'apply-grel-0', keywords: 'relationship mother father guardian sponsor relative' },
  { id: 'g-phone', label: 'Guardian phone number', step: 3, elementId: 'apply-gphone-0', keywords: 'phone mobile telephone tel contact number guardian parent' },
  { id: 'g-email', label: 'Guardian email address', step: 3, elementId: 'apply-gemail-0', keywords: 'email mail address contact guardian parent' },
  { id: 'g-occ', label: 'Guardian occupation', step: 3, elementId: 'apply-gocc-0', keywords: 'occupation job work profession employer' },
  { id: 'g-id', label: 'Guardian National ID / Passport', step: 3, elementId: 'apply-gid-0', keywords: 'national id passport guardian parent number' },
  { id: 'docs-upload', label: 'Supporting documents upload', step: 4, elementId: 'apply-doc-type', keywords: 'document file upload attach pdf image scan' },
  { id: 'notes', label: 'Additional notes for admissions', step: 4, elementId: 'apply-notes', keywords: 'notes sibling remarks comments scheduling transport' },
  { id: 'review', label: 'Review & Submit', step: 5, elementId: '', keywords: 'review summary confirm submit send final' },
  ...APPLICANT_DOCUMENT_TYPES.map((d) => ({
    id: `doc-${d.value}`,
    label: d.label,
    step: 4 as WizardStep,
    elementId: 'apply-doc-type',
    keywords: `document attachment upload ${d.label.toLowerCase()} ${d.category.toLowerCase()}`,
    docType: d.value as ApplicantDocumentType,
  })),
];

const MAX_DOCUMENTS = 12;

const INPUT_CLASS =
  'w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22]';

const INPUT_ERROR_CLASS =
  'w-full h-10 px-3 rounded-lg border border-red-400 dark:border-red-500 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500';

function splitFullName(fullName: string | undefined): { first: string; middle: string; last: string } {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: '', middle: '', last: '' };
  if (parts.length === 1) return { first: parts[0], middle: '', last: '' };
  if (parts.length === 2) return { first: parts[0], middle: '', last: parts[1] };
  return {
    first: parts[0],
    middle: parts.slice(1, -1).join(' '),
    last: parts[parts.length - 1],
  };
}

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

function getGuardianInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function ApplicationFormPage() {
  const { user, activeContext, hasPermission, refreshContexts } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();
  const formCardRef = useRef<HTMLFormElement | null>(null);

  const isStaffSubmit =
    Boolean(user?.isPlatformAdmin) ||
    (Boolean(activeContext) && hasPermission('application.create'));

  const [schools, setSchools] = useState<AdmissionSchoolOption[]>([]);
  const [loadingSchools, setLoadingSchools] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<ApplicantWithDetails | null>(null);
  const [docType, setDocType] = useState<ApplicantDocumentType>('BIRTH_CERTIFICATE');
  const [stagedDocs, setStagedDocs] = useState<StagedDocument[]>([]);
  const [previewDoc, setPreviewDoc] = useState<DocumentPreviewItem | null>(null);
  const [removeTarget, setRemoveTarget] = useState<StagedDocument | null>(null);

  // Wizard state
  const [currentStep, setCurrentStep] = useState<WizardStep>(1);
  const [highestUnlockedStep, setHighestUnlockedStep] = useState<WizardStep>(1);
  const [stepAttempted, setStepAttempted] = useState<Partial<Record<WizardStep, boolean>>>({});
  const [stepError, setStepError] = useState<string | null>(null);

  // Search & download menu state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const downloadMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(e.target as Node)) {
        setDownloadMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setDownloadMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const nameParts = useMemo(
    () => (isStaffSubmit ? { first: '', middle: '', last: '' } : splitFullName(user?.fullName)),
    [isStaffSubmit, user?.fullName]
  );

  const [form, setForm] = useState({
    schoolId: '',
    campusId: '',
    alternateCampusId: '',
    intakeYear: String(new Date().getFullYear()),
    intakeTerm: 'TERM_1' as IntakeTerm | '',
    boardingPreference: 'DAY' as BoardingPreference | '',
    targetGradeLevel: '',
    preferredStream: '',
    previousSchool: '',
    previousGradeCompleted: '',
    reasonForTransfer: '',
    transportRequired: false,
    mealPlanPreference: 'SCHOOL_LUNCH' as MealPlanPreference | '',
    coCurricularInterests: '',
    firstName: nameParts.first,
    middleName: nameParts.middle,
    lastName: nameParts.last,
    dateOfBirth: '2014-05-10',
    gender: 'FEMALE' as Gender,
    nationalNemisUpi: '',
    nationality: 'Kenyan',
    birthCertificateNumber: '',
    religion: '',
    county: '',
    subCounty: '',
    homeAddress: '',
    languagesSpoken: 'English, Kiswahili',
    bloodGroup: '',
    allergies: '',
    specialNeeds: '',
    source: 'ONLINE' as ApplicationSource,
    medicalNotes: '',
    notes: '',
    guardians: [
      createEmptyGuardian({
        email: isStaffSubmit ? '' : (user?.email ?? ''),
        relationship: 'MOTHER',
        isPrimary: true,
        isEmergencyContact: true,
      }),
    ] as GuardianDraft[],
  });

  const subCountiesForCounty = useMemo(
    () => (form.county ? getSubCountiesForCounty(form.county) : []),
    [form.county]
  );

  const applicantAge = useMemo(() => formatAge(form.dateOfBirth), [form.dateOfBirth]);
  const applicantAgeDetail = useMemo(() => {
    const parsed = calculateAge(form.dateOfBirth);
    if (!parsed) return 'Calculated automatically from date of birth';
    if (parsed.years === 0) return `${parsed.months} month${parsed.months === 1 ? '' : 's'} old`;
    return parsed.months > 0
      ? `${parsed.years} yr${parsed.years === 1 ? '' : 's'}, ${parsed.months} mo${parsed.months === 1 ? '' : 's'}`
      : `${parsed.years} year${parsed.years === 1 ? '' : 's'} old`;
  }, [form.dateOfBirth]);

  const updateGuardian = (localId: string, patch: Partial<GuardianDraft>) => {
    setForm((prev) => ({
      ...prev,
      guardians: prev.guardians.map((g) => (g.localId === localId ? { ...g, ...patch } : g)),
    }));
    if (stepError) setStepError(null);
  };

  const addGuardianDraft = () => {
    if (form.guardians.length >= MAX_GUARDIANS) {
      notify('error', `You can add up to ${MAX_GUARDIANS} guardians per application.`);
      return;
    }
    const nextRel: GuardianRelationship = form.guardians.length === 1 ? 'FATHER' : 'GUARDIAN';
    setForm((prev) => ({
      ...prev,
      guardians: [
        ...prev.guardians,
        createEmptyGuardian({
          relationship: nextRel,
          isPrimary: true,
          isEmergencyContact: true,
        }),
      ],
    }));
  };

  const removeGuardianDraft = (localId: string) => {
    if (form.guardians.length <= 1) return;
    setForm((prev) => ({
      ...prev,
      guardians: prev.guardians.filter((g) => g.localId !== localId),
    }));
  };

  useEffect(() => {
    let active = true;
    setLoadingSchools(true);
    apiFetch<{ schools: AdmissionSchoolOption[] }>('/admissions/schools')
      .then((res) => {
        if (!active) return;
        const list = res.schools ?? [];
        setSchools(list);
        const preferred =
          (activeContext?.schoolId && list.some((s) => s.id === activeContext.schoolId)
            ? activeContext.schoolId
            : list[0]?.id) ?? '';
        const selected = list.find((s) => s.id === preferred) ?? null;
        const defCampus =
          selected?.campuses.find((c) => c.isDefault) ?? selected?.campuses[0] ?? null;
        setForm((prev) => ({
          ...prev,
          schoolId:
            prev.schoolId && list.some((s) => s.id === prev.schoolId) ? prev.schoolId : preferred,
          campusId:
            prev.campusId && selected?.campuses.some((c) => c.id === prev.campusId)
              ? prev.campusId
              : (defCampus?.id ?? ''),
        }));
      })
      .catch((err) => {
        if (!active) return;
        notify('error', err instanceof Error ? err.message : 'Unable to load available schools.');
      })
      .finally(() => {
        if (active) setLoadingSchools(false);
      });
    return () => {
      active = false;
    };
  }, [activeContext?.schoolId, notify]);

  const selectedSchool = useMemo(
    () => schools.find((s) => s.id === form.schoolId) ?? null,
    [schools, form.schoolId]
  );
  const isMultiCampus = selectedSchool?.operatingModel === 'MULTI_CAMPUS';
  const campuses = selectedSchool?.campuses ?? [];
  const selectedCampus = campuses.find((c) => c.id === form.campusId) ?? null;
  const alternateCampus = campuses.find((c) => c.id === form.alternateCampusId) ?? null;

  const handleSchoolChange = (nextSchoolId: string) => {
    const school = schools.find((s) => s.id === nextSchoolId) ?? null;
    const defCampus = school?.campuses.find((c) => c.isDefault) ?? school?.campuses[0] ?? null;
    setForm((prev) => ({
      ...prev,
      schoolId: nextSchoolId,
      campusId: defCampus?.id ?? '',
      alternateCampusId: '',
    }));
  };

  const docTypeLabel = (type: string) =>
    APPLICANT_DOCUMENT_TYPES.find((opt) => opt.value === type)?.label ?? type;

  const docTypeCategory = (type: string) =>
    APPLICANT_DOCUMENT_TYPES.find((opt) => opt.value === type)?.category ?? 'Other';

  const scrollToCardTop = () => {
    formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return { fields: [] as SearchableFieldItem[], schools: [] as AdmissionSchoolOption[] };
    const matchedFields = SEARCHABLE_FIELDS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.keywords.includes(q) ||
        WIZARD_STEPS[item.step - 1].label.toLowerCase().includes(q)
    ).slice(0, 7);
    const matchedSchools = schools
      .filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.code.toLowerCase().includes(q) ||
          s.organizationName.toLowerCase().includes(q) ||
          (s.county ?? '').toLowerCase().includes(q) ||
          (s.subCounty ?? '').toLowerCase().includes(q)
      )
      .slice(0, 4);
    return { fields: matchedFields, schools: matchedSchools };
  }, [searchQuery, schools]);

  const jumpToSearchField = (item: SearchableFieldItem) => {
    setSearchOpen(false);
    setSearchQuery('');
    setStepError(null);
    if (item.docType) {
      setDocType(item.docType);
    }
    setCurrentStep(item.step);
    if (item.step > highestUnlockedStep) {
      setHighestUnlockedStep(item.step);
    }
    window.setTimeout(() => {
      if (!item.elementId) {
        scrollToCardTop();
        return;
      }
      const el = document.getElementById(item.elementId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus({ preventScroll: true });
      } else {
        scrollToCardTop();
      }
    }, 60);
  };

  const selectSearchSchool = (school: AdmissionSchoolOption) => {
    setSearchOpen(false);
    setSearchQuery('');
    setStepError(null);
    handleSchoolChange(school.id);
    setCurrentStep(1);
    notify('success', `Selected ${school.name}.`);
    window.setTimeout(() => {
      const el = document.getElementById('apply-school');
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.focus({ preventScroll: true });
    }, 60);
  };

  const handleDownloadPdf = (mode: 'draft' | 'blank' | 'submitted') => {
    setDownloadMenuOpen(false);
    if (mode === 'submitted' && submitted) {
      const primaryGuardian = submitted.guardians?.[0];
      downloadApplicationFormPdf({
        applicationNumber: submitted.applicationNumber,
        status: submitted.status,
        submittedAt: submitted.createdAt,
        schoolName: submitted.schoolName ?? selectedSchool?.name,
        schoolCode: selectedSchool?.code,
        organizationName: selectedSchool?.organizationName,
        schoolLocation: [selectedSchool?.subCounty, selectedSchool?.county].filter(Boolean).join(', ') || null,
        campusName: submitted.campusName ?? selectedCampus?.name,
        alternateCampusName: submitted.alternateCampusName ?? alternateCampus?.name,
        source: submitted.source,
        intakeYear: submitted.intakeYear ?? '',
        intakeTerm: submitted.intakeTerm ?? '',
        boardingPreference: submitted.boardingPreference ?? '',
        targetGradeLevel: submitted.targetGradeLevel,
        preferredStream: submitted.preferredStream ?? '',
        previousSchool: submitted.previousSchool ?? '',
        previousGradeCompleted: submitted.previousGradeCompleted ?? '',
        reasonForTransfer: submitted.reasonForTransfer ?? '',
        transportRequired: Boolean(submitted.transportRequired),
        mealPlanPreference: submitted.mealPlanPreference ?? '',
        coCurricularInterests: submitted.coCurricularInterests ?? '',
        firstName: submitted.firstName,
        middleName: submitted.middleName ?? '',
        lastName: submitted.lastName,
        dateOfBirth: submitted.dateOfBirth,
        gender: submitted.gender,
        nationalNemisUpi: submitted.nationalNemisUpi ?? '',
        nationality: submitted.nationality ?? '',
        birthCertificateNumber: submitted.birthCertificateNumber ?? '',
        religion: submitted.religion ?? '',
        county: submitted.county ?? '',
        subCounty: submitted.subCounty ?? '',
        homeAddress: submitted.homeAddress ?? '',
        languagesSpoken: submitted.languagesSpoken ?? '',
        bloodGroup: submitted.bloodGroup ?? '',
        allergies: submitted.allergies ?? '',
        specialNeeds: submitted.specialNeeds ?? '',
        medicalNotes: submitted.medicalNotes ?? '',
        guardianName: primaryGuardian?.fullName ?? '',
        guardianRelationship: primaryGuardian?.relationship ?? 'MOTHER',
        guardianPhone: primaryGuardian?.phone ?? '',
        guardianEmail: primaryGuardian?.email ?? '',
        guardianOccupation: primaryGuardian?.occupation ?? '',
        isPrimary: primaryGuardian?.isPrimary ?? true,
        isEmergencyContact: primaryGuardian?.isEmergencyContact ?? true,
        guardians: (submitted.guardians ?? []).map((g) => ({
          fullName: g.fullName,
          relationship: g.relationship,
          phone: g.phone,
          email: g.email ?? '',
          occupation: g.occupation ?? '',
          nationalId: g.nationalId ?? '',
          address: g.address ?? '',
          isPrimary: g.isPrimary,
          isEmergencyContact: g.isEmergencyContact,
        })),
        notes: form.notes ?? '',
        documents: (submitted.documents ?? []).map((d) => ({
          type: d.type,
          name: d.name,
          sizeBytes: d.sizeBytes,
        })),
      });
      notify('success', `Downloaded A4 PDF for ${submitted.applicationNumber}.`);
      return;
    }

    const isBlank = mode === 'blank';
    const firstGuardian = form.guardians[0] ?? createEmptyGuardian();
    downloadApplicationFormPdf({
      blankMode: isBlank,
      schoolName: selectedSchool?.name ?? null,
      schoolCode: selectedSchool?.code ?? null,
      organizationName: selectedSchool?.organizationName ?? null,
      schoolLocation: [selectedSchool?.subCounty, selectedSchool?.county].filter(Boolean).join(', ') || null,
      campusName: selectedCampus?.name ?? null,
      alternateCampusName: alternateCampus?.name ?? null,
      source: form.source,
      intakeYear: form.intakeYear,
      intakeTerm: form.intakeTerm,
      boardingPreference: form.boardingPreference,
      targetGradeLevel: form.targetGradeLevel,
      preferredStream: form.preferredStream,
      previousSchool: form.previousSchool,
      previousGradeCompleted: form.previousGradeCompleted,
      reasonForTransfer: form.reasonForTransfer,
      transportRequired: form.transportRequired,
      mealPlanPreference: form.mealPlanPreference,
      coCurricularInterests: form.coCurricularInterests,
      firstName: form.firstName,
      middleName: form.middleName,
      lastName: form.lastName,
      dateOfBirth: form.dateOfBirth,
      gender: form.gender,
      nationalNemisUpi: form.nationalNemisUpi,
      nationality: form.nationality,
      birthCertificateNumber: form.birthCertificateNumber,
      religion: form.religion,
      county: form.county,
      subCounty: form.subCounty,
      homeAddress: form.homeAddress,
      languagesSpoken: form.languagesSpoken,
      bloodGroup: form.bloodGroup,
      allergies: form.allergies,
      specialNeeds: form.specialNeeds,
      medicalNotes: form.medicalNotes,
      guardianName: firstGuardian.fullName,
      guardianRelationship: firstGuardian.relationship,
      guardianPhone: firstGuardian.phone,
      guardianEmail: firstGuardian.email,
      guardianOccupation: firstGuardian.occupation,
      isPrimary: firstGuardian.isPrimary,
      isEmergencyContact: firstGuardian.isEmergencyContact,
      guardians: form.guardians.map((g) => ({
        fullName: g.fullName,
        relationship: g.relationship,
        phone: g.phone,
        email: g.email,
        occupation: g.occupation,
        nationalId: g.nationalId,
        address: g.address,
        isPrimary: g.isPrimary,
        isEmergencyContact: g.isEmergencyContact,
      })),
      notes: form.notes,
      documents: isBlank
        ? []
        : stagedDocs.map((d) => ({ type: d.type, name: d.name, sizeBytes: d.sizeBytes })),
    });
    notify('success', isBlank ? 'Blank A4 application form downloaded.' : 'Filled draft A4 PDF downloaded.');
  };

  const getStepValidationError = (step: WizardStep): string | null => {
    if (step === 1) {
      if (!form.schoolId) return 'Select a school to apply to.';
      if (isMultiCampus && campuses.length > 0 && !form.campusId) {
        return 'Select a preferred branch.';
      }
      if (!form.targetGradeLevel.trim()) return 'Enter the target grade or class.';
      return null;
    }
    if (step === 2) {
      if (!form.firstName.trim()) return 'Enter the applicant’s first name.';
      if (!form.lastName.trim()) return 'Enter the applicant’s last name.';
      if (!form.dateOfBirth) return 'Select the applicant’s date of birth.';
      return null;
    }
    if (step === 3) {
      if (form.guardians.length === 0) {
        return 'Add at least one parent or guardian contact.';
      }
      for (let i = 0; i < form.guardians.length; i += 1) {
        const g = form.guardians[i];
        const label = form.guardians.length === 1 ? 'guardian' : `guardian #${i + 1}`;
        if (!g.fullName.trim()) return `Enter the full name for ${label}.`;
        if (g.phone.trim().length < 7) {
          return `Enter a valid phone number (at least 7 digits) for ${label}.`;
        }
        if (g.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(g.email.trim())) {
          return `Enter a valid email address for ${label} or leave it blank.`;
        }
      }
      return null;
    }
    return null;
  };

  const stepComplete: Record<WizardStep, boolean> = useMemo(
    () => ({
      1: getStepValidationError(1) === null,
      2: getStepValidationError(2) === null,
      3: getStepValidationError(3) === null,
      4: stagedDocs.length > 0 || highestUnlockedStep >= 5,
      5:
        getStepValidationError(1) === null &&
        getStepValidationError(2) === null &&
        getStepValidationError(3) === null,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [form, isMultiCampus, campuses.length, stagedDocs.length, highestUnlockedStep]
  );

  const showErrors = Boolean(stepAttempted[currentStep]);

  const goToStep = (target: WizardStep) => {
    if (target === currentStep || submitting) return;
    if (target < currentStep || target <= highestUnlockedStep) {
      setStepError(null);
      setCurrentStep(target);
      scrollToCardTop();
      return;
    }
    for (let s = currentStep; s < target; s += 1) {
      const err = getStepValidationError(s as WizardStep);
      if (err) {
        setStepAttempted((prev) => ({ ...prev, [s]: true }));
        setCurrentStep(s as WizardStep);
        setStepError(err);
        scrollToCardTop();
        return;
      }
    }
    setStepError(null);
    setCurrentStep(target);
    if (target > highestUnlockedStep) setHighestUnlockedStep(target);
    scrollToCardTop();
  };

  const handleNextStep = () => {
    const err = getStepValidationError(currentStep);
    if (err) {
      setStepAttempted((prev) => ({ ...prev, [currentStep]: true }));
      setStepError(err);
      return;
    }
    setStepError(null);
    if (currentStep < 5) {
      const next = (currentStep + 1) as WizardStep;
      setCurrentStep(next);
      if (next > highestUnlockedStep) setHighestUnlockedStep(next);
      scrollToCardTop();
    }
  };

  const handlePrevStep = () => {
    if (currentStep <= 1 || submitting) return;
    setStepError(null);
    setCurrentStep((currentStep - 1) as WizardStep);
    scrollToCardTop();
  };

  const handleDocumentsSelected = (
    files: UploadedDocumentFile[],
    meta: { type: string }
  ) => {
    const added: StagedDocument[] = files.map((file) => ({
      localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      type: meta.type as ApplicantDocumentType,
      name: file.name,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      dataUrl: file.dataUrl,
    }));
    if (added.length > 0) {
      setStagedDocs((prev) => [...prev, ...added]);
      notify('success', `${added.length} document${added.length > 1 ? 's' : ''} attached.`);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (currentStep < 5) {
      handleNextStep();
      return;
    }
    for (const s of [1, 2, 3] as WizardStep[]) {
      const err = getStepValidationError(s);
      if (err) {
        setStepAttempted((prev) => ({ ...prev, [s]: true }));
        setCurrentStep(s);
        setStepError(err);
        scrollToCardTop();
        return;
      }
    }

    setStepError(null);
    setSubmitting(true);
    try {
      const documentsPayload = stagedDocs.map((d) => ({
        type: d.type,
        name: d.name,
        mimeType: d.mimeType,
        sizeBytes: d.sizeBytes,
        dataUrl: d.dataUrl,
      }));
      const guardiansPayload = form.guardians.map((g) => ({
        fullName: g.fullName.trim(),
        phone: g.phone.trim(),
        email: g.email.trim() || '',
        occupation: g.occupation.trim() || null,
        nationalId: g.nationalId.trim() || null,
        address: g.address.trim() || null,
        relationship: g.relationship,
        isPrimary: g.isPrimary,
        isEmergencyContact: g.isEmergencyContact,
      }));
      const basePayload: Record<string, unknown> = {
        firstName: form.firstName.trim(),
        middleName: form.middleName.trim() || null,
        lastName: form.lastName.trim(),
        dateOfBirth: form.dateOfBirth,
        gender: form.gender,
        intakeYear: form.intakeYear.trim() || null,
        intakeTerm: form.intakeTerm || null,
        boardingPreference: form.boardingPreference || null,
        targetGradeLevel: form.targetGradeLevel.trim(),
        preferredStream: form.preferredStream.trim() || null,
        previousSchool: form.previousSchool.trim() || null,
        previousGradeCompleted: form.previousGradeCompleted.trim() || null,
        reasonForTransfer: form.reasonForTransfer.trim() || null,
        transportRequired: form.transportRequired,
        mealPlanPreference: form.mealPlanPreference || null,
        coCurricularInterests: form.coCurricularInterests.trim() || null,
        nationalNemisUpi: form.nationalNemisUpi.trim() || null,
        nationality: form.nationality.trim() || null,
        birthCertificateNumber: form.birthCertificateNumber.trim() || null,
        religion: form.religion.trim() || null,
        county: form.county.trim() || null,
        subCounty: form.subCounty.trim() || null,
        homeAddress: form.homeAddress.trim() || null,
        languagesSpoken: form.languagesSpoken.trim() || null,
        bloodGroup: form.bloodGroup.trim() || null,
        allergies: form.allergies.trim() || null,
        specialNeeds: form.specialNeeds.trim() || null,
        source: form.source,
        medicalNotes: form.medicalNotes.trim() || null,
        notes: form.notes.trim() || null,
        guardians: guardiansPayload,
        guardian: guardiansPayload[0],
        documents: documentsPayload,
      };
      if (isMultiCampus && form.campusId) {
        basePayload.campusId = form.campusId;
        if (form.alternateCampusId) {
          basePayload.alternateCampusId = form.alternateCampusId;
        }
      }

      const res = isStaffSubmit
        ? await apiFetch<{ applicant: ApplicantWithDetails }>(
            `/schools/${encodeURIComponent(form.schoolId)}/applicants`,
            { method: 'POST', body: JSON.stringify(basePayload) }
          )
        : await apiFetch<{ applicant: ApplicantWithDetails }>('/admissions/applications', {
            method: 'POST',
            body: JSON.stringify({ ...basePayload, schoolId: form.schoolId }),
          });

      setSubmitted(res.applicant);
      notify(
        'success',
        `Application ${res.applicant.applicationNumber} submitted with ${documentsPayload.length} document${documentsPayload.length === 1 ? '' : 's'}.`
      );
      if (!isStaffSubmit) {
        await refreshContexts().catch(() => undefined);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to submit application.';
      setStepError(msg);
      notify('error', msg);
    } finally {
      setSubmitting(false);
    }
  };

  const resetForAnother = () => {
    setSubmitted(null);
    setStagedDocs([]);
    setCurrentStep(1);
    setHighestUnlockedStep(1);
    setStepAttempted({});
    setStepError(null);
    setForm((prev) => ({
      ...prev,
      firstName: isStaffSubmit ? '' : nameParts.first,
      middleName: isStaffSubmit ? '' : nameParts.middle,
      lastName: isStaffSubmit ? '' : nameParts.last,
      targetGradeLevel: '',
      preferredStream: '',
      previousSchool: '',
      previousGradeCompleted: '',
      reasonForTransfer: '',
      transportRequired: false,
      coCurricularInterests: '',
      nationalNemisUpi: '',
      birthCertificateNumber: '',
      religion: '',
      county: '',
      subCounty: '',
      homeAddress: '',
      bloodGroup: '',
      allergies: '',
      specialNeeds: '',
      medicalNotes: '',
      notes: '',
      guardians: [
        createEmptyGuardian({
          email: isStaffSubmit ? '' : (user?.email ?? ''),
          relationship: 'MOTHER',
          isPrimary: true,
          isEmergencyContact: true,
        }),
      ],
    }));
  };

  const activeStepMeta = WIZARD_STEPS[currentStep - 1];
  const applicantDisplayName = [form.firstName.trim(), form.middleName.trim(), form.lastName.trim()]
    .filter(Boolean)
    .join(' ');
  const completedStepsCount = ([1, 2, 3] as WizardStep[]).filter((s) => stepComplete[s]).length + (stagedDocs.length > 0 ? 1 : 0);
  const readinessPct = Math.round((completedStepsCount / 4) * 100);

  if (loadingSchools) {
    return (
      <AppShell title="Application Form">
        <div className="space-y-6">
          <PageHeader
            icon={FileText}
            title="Student Admission Application"
            subtitle="Complete your application details and upload supporting admission documents."
          />
          <LoadingState label="Loading schools open for admission…" />
        </div>
      </AppShell>
    );
  }

  if (submitted) {
    const docCount = submitted.documents?.length ?? 0;
    return (
      <AppShell title="Application Submitted" breadcrumb="Admissions">
        <div className="space-y-6">
          <PageHeader
            icon={CheckCircle2}
            title="Application submitted"
            subtitle={`Reference ${submitted.applicationNumber} has been queued for admissions review.`}
            backAction={{
              label: isStaffSubmit ? 'Applicants' : 'My Applications',
              onClick: () => navigate(isStaffSubmit ? '/app/applicants' : '/app/my-applications'),
            }}
          />
          <div className="max-w-2xl mx-auto">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="bg-[#1B6E1B] dark:bg-[#143d1d] px-6 py-6 text-white">
                <div className="w-10 h-10 rounded-lg bg-white/15 flex items-center justify-center mb-3">
                  <CheckCircle2 className="w-5 h-5 text-white" />
                </div>
                <h2 className="font-display text-xl font-semibold tracking-tight">
                  Application received
              </h2>
              <p className="mt-1 text-sm text-emerald-100/90">
                Your application is now queued for admissions review. Once approved and enrolled,
                your account role will automatically update from User to Student.
              </p>
            </div>
            <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              <div className="px-6 py-3.5 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Application number</dt>
                <dd className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {submitted.applicationNumber}
                </dd>
              </div>
              <div className="px-6 py-3.5 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Applicant</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">
                  {formatApplicantName(submitted)}
                </dd>
              </div>
              <div className="px-6 py-3.5 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">School & branch</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100 text-right">
                  {submitted.schoolName ?? selectedSchool?.name}
                  {submitted.campusName ? ` · ${submitted.campusName}` : ''}
                </dd>
              </div>
              <div className="px-6 py-3.5 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Target placement</dt>
                <dd className="text-slate-800 dark:text-slate-200">
                  {submitted.targetGradeLevel}
                  {submitted.preferredStream ? ` · ${submitted.preferredStream}` : ''}
                </dd>
              </div>
              <div className="px-6 py-3.5 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Attached documents</dt>
                <dd className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                  {docCount} file{docCount === 1 ? '' : 's'}
                </dd>
              </div>
              <div className="px-6 py-3.5 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Current status</dt>
                <dd className="font-medium text-[#228B22] dark:text-[#4ade80]">Submitted</dd>
              </div>
            </dl>
            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-end gap-2.5 bg-slate-50/70 dark:bg-slate-900/50">
              <button
                type="button"
                onClick={() => handleDownloadPdf('submitted')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download A4 PDF</span>
              </button>
              <button
                type="button"
                onClick={resetForAnother}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                Submit another
              </button>
              <button
                type="button"
                onClick={() =>
                  navigate(
                    isStaffSubmit
                      ? `/app/applicants/${encodeURIComponent(submitted.id)}`
                      : '/app/my-applications'
                  )
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors whitespace-nowrap shrink-0"
              >
                <span>{isStaffSubmit ? 'Open Applicant Details' : 'Track My Applications'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          </div>
        </div>
      </AppShell>
    );
  }

  if (schools.length === 0) {
    return (
      <AppShell title="Application Form" breadcrumb="Admissions">
        <div className="space-y-6">
          <PageHeader
            icon={FileText}
            title="Student Admission Application"
            subtitle="Complete your application details and upload supporting admission documents."
          />
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center max-w-xl mx-auto">
            <Building2 className="w-8 h-8 mx-auto text-slate-400" />
            <h2 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              No schools open for applications yet
            </h2>
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
              Once an active school and campus are configured in the platform, they will appear here
              for student applications.
            </p>
          </div>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell
      title="Application Form"
      breadcrumb={isStaffSubmit ? 'Admissions · New Entry' : 'Admissions'}
    >
      <div className="space-y-6">
        <PageHeader
          icon={FileText}
          title={selectedSchool ? `Apply to ${selectedSchool.name}` : 'Student Admission Application'}
          subtitle="Provide student biodata, guardian contacts, target grade placement, and supporting admission documents."
          backAction={
            isStaffSubmit
              ? { label: 'Applicants', onClick: () => navigate('/app/applicants') }
              : undefined
          }
          meta={[
            selectedSchool?.name ?? 'Select a school',
            `${schools.length} ${schools.length === 1 ? 'school' : 'schools'} open`,
          ]}
          actions={
            <>
              <div ref={downloadMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setDownloadMenuOpen((v) => !v)}
                  aria-haspopup="menu"
                  aria-expanded={downloadMenuOpen}
                  className={PAGE_HEADER_SECONDARY_BTN}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Download A4 PDF</span>
                  <span className="sm:hidden">A4 PDF</span>
                  <ChevronDown className="w-3.5 h-3.5 text-emerald-100/80" />
                </button>
                {downloadMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 top-full mt-1.5 w-56 z-40 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1 overflow-hidden text-left"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleDownloadPdf('draft')}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                    >
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                        Download filled draft
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Includes details entered so far
                      </p>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleDownloadPdf('blank')}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors border-t border-slate-100 dark:border-slate-800"
                    >
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                        Download blank form
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Printable A4 copy for pen & paper
                      </p>
                    </button>
                  </div>
                )}
              </div>
              {!isStaffSubmit && (
                <button
                  type="button"
                  onClick={() => navigate('/app/my-applications')}
                  className={PAGE_HEADER_SECONDARY_BTN}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>My Applications</span>
                </button>
              )}
            </>
          }
        />

        {/* Search Bar */}
        <div ref={searchBoxRef} className="relative max-w-xl">
        <Search
          className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <input
          type="search"
          value={searchQuery}
          onFocus={() => setSearchOpen(true)}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setSearchOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && searchQuery.trim()) {
              e.preventDefault();
              if (searchResults.fields[0]) {
                jumpToSearchField(searchResults.fields[0]);
              } else if (searchResults.schools[0]) {
                selectSearchSchool(searchResults.schools[0]);
              }
            }
          }}
          placeholder="Search form fields, documents, or schools…"
          aria-label="Search application form fields, documents, or schools"
          className="w-full h-10 pl-9 pr-9 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22]"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSearchOpen(false);
            }}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}

        {searchOpen && searchQuery.trim() && (
          <div className="absolute left-0 right-0 top-full mt-1.5 z-40 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden max-h-80 overflow-y-auto">
            {searchResults.fields.length === 0 && searchResults.schools.length === 0 ? (
              <p className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                No matching fields or schools found for “{searchQuery.trim()}”.
              </p>
            ) : (
              <>
                {searchResults.schools.length > 0 && (
                  <div className="border-b border-slate-100 dark:border-slate-800">
                    <p className="px-3.5 pt-2.5 pb-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                      Schools
                    </p>
                    {searchResults.schools.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => selectSearchSchool(s)}
                        className="w-full px-3.5 py-2 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                            {s.name}{' '}
                            <span className="font-mono text-[11px] text-slate-400">({s.code})</span>
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {s.organizationName}
                            {s.county ? ` · ${s.county}` : ''}
                          </p>
                        </div>
                        <span className="text-[11px] font-medium text-[#1B6E1B] dark:text-[#4ade80] whitespace-nowrap shrink-0">
                          Select
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {searchResults.fields.length > 0 && (
                  <div>
                    <p className="px-3.5 pt-2.5 pb-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                      Form fields & documents
                    </p>
                    {searchResults.fields.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => jumpToSearchField(item)}
                        className="w-full px-3.5 py-2 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                      >
                        <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {item.label}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                          Step {item.step} · {WIZARD_STEPS[item.step - 1].shortLabel}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Step-by-Step Wizard */}
        <form
          ref={formCardRef}
          onSubmit={handleSubmit}
          noValidate
          className="lg:col-span-8 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden scroll-mt-20"
        >
          {/* Stepper Header */}
          <div className="px-5 sm:px-6 pt-5 pb-4 border-b border-slate-100 dark:border-slate-800">
            {/* Desktop horizontal stepper */}
            <nav aria-label="Application form steps" className="hidden sm:block">
              <ol className="flex items-start justify-between gap-2">
                {WIZARD_STEPS.map((step, idx) => {
                  const isActive = step.id === currentStep;
                  const isDone =
                    step.id !== currentStep &&
                    (step.id < currentStep || (step.id <= 3 && stepComplete[step.id]));
                  const isError =
                    Boolean(stepAttempted[step.id]) && step.id <= 3 && !stepComplete[step.id];
                  const isLast = idx === WIZARD_STEPS.length - 1;
                  return (
                    <li key={step.id} className="relative flex-1 min-w-0">
                      {!isLast && (
                        <span
                          aria-hidden="true"
                          className={`absolute left-[calc(50%+16px)] right-[calc(-50%+16px)] top-3.5 h-px transition-colors ${
                            step.id < currentStep || (step.id <= 3 && stepComplete[step.id])
                              ? 'bg-[#228B22]/60'
                              : 'bg-slate-200 dark:bg-slate-800'
                          }`}
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => goToStep(step.id)}
                        aria-current={isActive ? 'step' : undefined}
                        className="group relative z-10 w-full flex flex-col items-center text-center focus-visible:outline-2 focus-visible:outline-[#228B22] rounded-lg py-0.5 transition-colors cursor-pointer"
                      >
                        <span
                          className={`w-7 h-7 rounded-full inline-flex items-center justify-center text-xs font-mono font-semibold tabular-nums transition-colors ${
                            isActive
                              ? 'bg-[#228B22] text-white ring-4 ring-[#228B22]/15'
                              : isError
                                ? 'border border-red-400 text-red-600 dark:text-red-400 bg-white dark:bg-slate-900'
                                : isDone
                                  ? 'bg-[#228B22] text-white'
                                  : 'border border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900 group-hover:border-[#228B22]/50'
                          }`}
                        >
                          {isDone && !isError ? <Check className="w-3.5 h-3.5" /> : step.id}
                        </span>
                        <span
                          className={`mt-2 text-[11px] leading-tight whitespace-nowrap ${
                            isActive
                              ? 'font-semibold text-[#1B6E1B] dark:text-[#4ade80]'
                              : isDone
                                ? 'font-medium text-slate-800 dark:text-slate-200'
                                : 'font-medium text-slate-500 dark:text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-300'
                          }`}
                        >
                          {step.shortLabel}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </nav>

            {/* Mobile compact progress */}
            <div className="sm:hidden space-y-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <span className="font-mono tabular-nums text-[#1B6E1B] dark:text-[#4ade80]">
                    Step {currentStep} of {WIZARD_STEPS.length}
                  </span>
                  <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">
                    ·
                  </span>
                  <span>{activeStepMeta.label}</span>
                </p>
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {Math.round((currentStep / WIZARD_STEPS.length) * 100)}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#228B22] transition-all duration-300"
                  style={{ width: `${(currentStep / WIZARD_STEPS.length) * 100}%` }}
                />
              </div>
            </div>
          </div>

          {/* Active Step Header */}
          <div className="px-6 pt-6 pb-2">
            <p className="text-[11px] font-mono font-medium tabular-nums text-slate-500 dark:text-slate-400">
              STEP 0{currentStep} / 0{WIZARD_STEPS.length}
            </p>
            <h2 className="mt-1 font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              {activeStepMeta.label}
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {activeStepMeta.description}
            </p>
          </div>

          {/* STEP 1: School & Placement */}
          {currentStep === 1 && (
            <div className="px-6 py-5 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <FormFieldLabel htmlFor="apply-school" label="School" required />
                  <select
                    id="apply-school"
                    value={form.schoolId}
                    onChange={(e) => {
                      handleSchoolChange(e.target.value);
                      setStepError(null);
                    }}
                    className={showErrors && !form.schoolId ? INPUT_ERROR_CLASS : INPUT_CLASS}
                  >
                    {schools.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.code})
                      </option>
                    ))}
                  </select>
                  {selectedSchool && (
                    <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {selectedSchool.organizationName}
                      {selectedSchool.county ? ` · ${selectedSchool.county}` : ''}
                      {selectedSchool.subCounty ? ` · ${selectedSchool.subCounty}` : ''}
                    </p>
                  )}
                </div>
                <div>
                  <FormFieldLabel htmlFor="apply-source" label="Application type" required />
                  <select
                    id="apply-source"
                    value={form.source === 'WALK_IN' ? 'ONLINE' : form.source}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, source: e.target.value as ApplicationSource }))
                    }
                    className={INPUT_CLASS}
                  >
                    <option value="ONLINE">Online admission</option>
                    <option value="TRANSFER">Transfer student</option>
                  </select>
                  {isStaffSubmit && (
                    <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      For walk-in or assisted enrollment, use{' '}
                      <button
                        type="button"
                        onClick={() => navigate('/app/students/new')}
                        className="font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                      >
                        Add Student
                      </button>{' '}
                      to bypass the online application.
                    </p>
                  )}
                </div>
              </div>

              {isMultiCampus && campuses.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <FormFieldLabel htmlFor="apply-campus" label="Preferred branch" required />
                    <select
                      id="apply-campus"
                      value={form.campusId}
                      onChange={(e) => {
                        setForm((f) => ({ ...f, campusId: e.target.value }));
                        setStepError(null);
                      }}
                      className={showErrors && !form.campusId ? INPUT_ERROR_CLASS : INPUT_CLASS}
                    >
                      {campuses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <FormFieldLabel htmlFor="apply-alt-campus" label="Alternate branch" optional />
                    <select
                      id="apply-alt-campus"
                      value={form.alternateCampusId}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, alternateCampusId: e.target.value }))
                      }
                      className={INPUT_CLASS}
                    >
                      <option value="">None</option>
                      {campuses
                        .filter((c) => c.id !== form.campusId)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                    </select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <FormFieldLabel htmlFor="apply-grade" label="Target grade / class" required />
                  <input
                    id="apply-grade"
                    type="text"
                    placeholder="e.g. Grade 5"
                    value={form.targetGradeLevel}
                    onChange={(e) => {
                      setForm((f) => ({ ...f, targetGradeLevel: e.target.value }));
                      if (stepError) setStepError(null);
                    }}
                    className={
                      showErrors && !form.targetGradeLevel.trim() ? INPUT_ERROR_CLASS : INPUT_CLASS
                    }
                  />
                </div>
                <div>
                  <FormFieldLabel htmlFor="apply-stream" label="Preferred stream" optional />
                  <input
                    id="apply-stream"
                    type="text"
                    placeholder="e.g. East"
                    value={form.preferredStream}
                    onChange={(e) => setForm((f) => ({ ...f, preferredStream: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <FormFieldLabel htmlFor="apply-boarding" label="Day / boarding" optional />
                  <select
                    id="apply-boarding"
                    value={form.boardingPreference}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        boardingPreference: e.target.value as BoardingPreference | '',
                      }))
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

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <FormFieldLabel htmlFor="apply-intake-year" label="Intake year" optional />
                  <input
                    id="apply-intake-year"
                    type="text"
                    inputMode="numeric"
                    placeholder="e.g. 2027"
                    value={form.intakeYear}
                    onChange={(e) => setForm((f) => ({ ...f, intakeYear: e.target.value }))}
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <FormFieldLabel htmlFor="apply-intake-term" label="Intake term" optional />
                  <select
                    id="apply-intake-term"
                    value={form.intakeTerm}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, intakeTerm: e.target.value as IntakeTerm | '' }))
                    }
                    className={INPUT_CLASS}
                  >
                    <option value="">Select term</option>
                    <option value="TERM_1">Term 1</option>
                    <option value="TERM_2">Term 2</option>
                    <option value="TERM_3">Term 3</option>
                  </select>
                </div>
                <div>
                  <FormFieldLabel htmlFor="apply-meal" label="Meal plan preference" optional />
                  <select
                    id="apply-meal"
                    value={form.mealPlanPreference}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        mealPlanPreference: e.target.value as MealPlanPreference | '',
                      }))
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

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Prior schooling & student preferences
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <FormFieldLabel htmlFor="apply-prev" label="Previous school" optional />
                    <input
                      id="apply-prev"
                      type="text"
                      placeholder="Name of last school attended"
                      value={form.previousSchool}
                      onChange={(e) => setForm((f) => ({ ...f, previousSchool: e.target.value }))}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <FormFieldLabel
                      htmlFor="apply-prev-grade"
                      label="Previous grade completed"
                      optional
                    />
                    <input
                      id="apply-prev-grade"
                      type="text"
                      placeholder="e.g. Grade 4"
                      value={form.previousGradeCompleted}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, previousGradeCompleted: e.target.value }))
                      }
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>
                {form.source === 'TRANSFER' && (
                  <div>
                    <FormFieldLabel
                      htmlFor="apply-transfer-reason"
                      label="Reason for transfer"
                      optional
                    />
                    <textarea
                      id="apply-transfer-reason"
                      rows={2}
                      placeholder="e.g. Family relocation, curriculum transition, sibling enrolled..."
                      value={form.reasonForTransfer}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, reasonForTransfer: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22]"
                    />
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                  <div>
                    <FormFieldLabel
                      htmlFor="apply-cocurricular"
                      label="Co-curricular interests"
                      optional
                    />
                    <input
                      id="apply-cocurricular"
                      type="text"
                      placeholder="e.g. Football, Music, Robotics, Debate"
                      value={form.coCurricularInterests}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, coCurricularInterests: e.target.value }))
                      }
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div className="pb-2.5">
                    <label
                      htmlFor="apply-transport"
                      className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      <input
                        id="apply-transport"
                        type="checkbox"
                        checked={form.transportRequired}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, transportRequired: e.target.checked }))
                        }
                        className="rounded border-slate-300 text-[#228B22] focus:ring-[#228B22]"
                      />
                      School transport / bus service required
                    </label>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: Applicant Details */}
          {currentStep === 2 && (
            <div className="px-6 py-5 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <FormFieldLabel htmlFor="apply-first" label="First name" required />
                  <input
                    id="apply-first"
                    type="text"
                    value={form.firstName}
                    onChange={(e) => {
                      setForm((f) => ({ ...f, firstName: e.target.value }));
                      if (stepError) setStepError(null);
                    }}
                    className={
                      showErrors && !form.firstName.trim() ? INPUT_ERROR_CLASS : INPUT_CLASS
                    }
                  />
                </div>
                <div>
                  <FormFieldLabel htmlFor="apply-mid" label="Middle name" optional />
                  <input
                    id="apply-mid"
                    type="text"
                    value={form.middleName}
                    onChange={(e) => setForm((f) => ({ ...f, middleName: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <FormFieldLabel htmlFor="apply-last" label="Last name" required />
                  <input
                    id="apply-last"
                    type="text"
                    value={form.lastName}
                    onChange={(e) => {
                      setForm((f) => ({ ...f, lastName: e.target.value }));
                      if (stepError) setStepError(null);
                    }}
                    className={
                      showErrors && !form.lastName.trim() ? INPUT_ERROR_CLASS : INPUT_CLASS
                    }
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <FormFieldLabel label="Date of birth" required />
                  <DatePicker
                    required
                    value={form.dateOfBirth}
                    ariaLabel="Date of birth"
                    onChange={(val) => {
                      setForm((f) => ({ ...f, dateOfBirth: val }));
                      if (stepError) setStepError(null);
                    }}
                  />
                </div>
                <div>
                  <FormFieldLabel htmlFor="apply-age" label="Age" />
                  <input
                    id="apply-age"
                    type="text"
                    readOnly
                    value={applicantAge}
                    title={applicantAgeDetail}
                    aria-describedby="apply-age-hint"
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 text-sm font-mono tabular-nums text-slate-700 dark:text-slate-300 cursor-default focus:outline-none"
                  />
                  <p
                    id="apply-age-hint"
                    className="mt-1 text-[11px] text-slate-400 dark:text-slate-500"
                  >
                    {applicantAgeDetail}
                  </p>
                </div>
                <div>
                  <FormFieldLabel htmlFor="apply-gender" label="Gender" required />
                  <select
                    id="apply-gender"
                    value={form.gender}
                    onChange={(e) => setForm((f) => ({ ...f, gender: e.target.value as Gender }))}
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
                  <FormFieldLabel htmlFor="apply-nemis" label="NEMIS / UPI" optional />
                  <input
                    id="apply-nemis"
                    type="text"
                    placeholder="Optional identifier"
                    value={form.nationalNemisUpi}
                    onChange={(e) => setForm((f) => ({ ...f, nationalNemisUpi: e.target.value }))}
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
                <div>
                  <FormFieldLabel
                    htmlFor="apply-birth-cert"
                    label="Birth certificate no."
                    optional
                  />
                  <input
                    id="apply-birth-cert"
                    type="text"
                    placeholder="Entry / serial number"
                    value={form.birthCertificateNumber}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, birthCertificateNumber: e.target.value }))
                    }
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
                <div>
                  <FormFieldLabel htmlFor="apply-nationality" label="Nationality" optional />
                  <input
                    id="apply-nationality"
                    type="text"
                    placeholder="e.g. Kenyan"
                    value={form.nationality}
                    onChange={(e) => setForm((f) => ({ ...f, nationality: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <FormFieldLabel htmlFor="apply-religion" label="Religion" optional />
                  <input
                    id="apply-religion"
                    type="text"
                    placeholder="Optional"
                    value={form.religion}
                    onChange={(e) => setForm((f) => ({ ...f, religion: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <FormFieldLabel htmlFor="apply-languages" label="Languages spoken" optional />
                  <input
                    id="apply-languages"
                    type="text"
                    placeholder="e.g. English, Kiswahili"
                    value={form.languagesSpoken}
                    onChange={(e) => setForm((f) => ({ ...f, languagesSpoken: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <FormFieldLabel htmlFor="apply-blood-group" label="Blood group" optional />
                  <select
                    id="apply-blood-group"
                    value={form.bloodGroup}
                    onChange={(e) => setForm((f) => ({ ...f, bloodGroup: e.target.value }))}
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
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Residential address
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <FormFieldLabel htmlFor="apply-county" label="County" optional />
                    <select
                      id="apply-county"
                      value={form.county}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, county: e.target.value, subCounty: '' }))
                      }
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
                    <FormFieldLabel htmlFor="apply-sub-county" label="Sub-county" optional />
                    <select
                      id="apply-sub-county"
                      value={form.subCounty}
                      disabled={!form.county}
                      onChange={(e) => setForm((f) => ({ ...f, subCounty: e.target.value }))}
                      className={`${INPUT_CLASS} disabled:opacity-60`}
                    >
                      <option value="">
                        {form.county ? 'Select sub-county' : 'Select county first'}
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
                  <FormFieldLabel htmlFor="apply-address" label="Home address / estate" optional />
                  <input
                    id="apply-address"
                    type="text"
                    placeholder="Estate, road, apartment, or P.O. Box"
                    value={form.homeAddress}
                    onChange={(e) => setForm((f) => ({ ...f, homeAddress: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Health & learning support
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <FormFieldLabel htmlFor="apply-allergies" label="Known allergies" optional />
                    <input
                      id="apply-allergies"
                      type="text"
                      placeholder="Food, medication, or environmental"
                      value={form.allergies}
                      onChange={(e) => setForm((f) => ({ ...f, allergies: e.target.value }))}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <FormFieldLabel
                      htmlFor="apply-special-needs"
                      label="Special needs / accommodations"
                      optional
                    />
                    <input
                      id="apply-special-needs"
                      type="text"
                      placeholder="Accessibility, sensory, or IEP needs"
                      value={form.specialNeeds}
                      onChange={(e) => setForm((f) => ({ ...f, specialNeeds: e.target.value }))}
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>
                <div>
                  <FormFieldLabel
                    htmlFor="apply-medical"
                    label="Medical or learning support notes"
                    optional
                  />
                  <textarea
                    id="apply-medical"
                    rows={3}
                    placeholder="Ongoing medication, dietary restrictions, or emergency medical guidance..."
                    value={form.medicalNotes}
                    onChange={(e) => setForm((f) => ({ ...f, medicalNotes: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22]"
                  />
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: Parents / Guardians (supports multiple primary guardians) */}
          {currentStep === 3 && (
            <div className="px-6 py-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Add up to {MAX_GUARDIANS} contacts. You may designate more than one primary
                  guardian or emergency contact.
                </p>
                <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                  <span>
                    {form.guardians.filter((g) => g.isPrimary).length} primary
                  </span>
                  <span className="text-slate-300 dark:text-slate-700">|</span>
                  <span>
                    {form.guardians.length}/{MAX_GUARDIANS} contacts
                  </span>
                </div>
              </div>

              <div className="space-y-4">
                {form.guardians.map((g, idx) => {
                  const initials = getGuardianInitials(g.fullName);
                  const compactInput =
                    'w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[13px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22] transition-colors';
                  const compactInputError =
                    'w-full h-9 px-3 rounded-lg border border-red-400 dark:border-red-500 bg-white dark:bg-slate-950 text-[13px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 transition-colors';
                  const hasNameError = showErrors && !g.fullName.trim();
                  const hasPhoneError = showErrors && g.phone.trim().length < 7;

                  return (
                    <div
                      key={g.localId}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 overflow-hidden transition-colors"
                    >
                      {/* Card Header */}
                      <div className="px-4 py-2.5 bg-slate-50/80 dark:bg-slate-800/40 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            aria-hidden="true"
                            className={`w-8 h-8 rounded-lg font-display text-[11px] font-bold inline-flex items-center justify-center shrink-0 ${
                              initials
                                ? 'bg-[#228B22]/12 dark:bg-[#228B22]/20 text-[#1B6E1B] dark:text-[#4ade80]'
                                : 'bg-slate-200/70 dark:bg-slate-700/70 text-slate-500 dark:text-slate-300'
                            }`}
                          >
                            {initials || <UserRound className="w-4 h-4" />}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {g.fullName.trim() || `Guardian ${idx + 1}`}
                            </p>
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                              <span>{RELATIONSHIP_LABELS[g.relationship]}</span>
                              {g.isPrimary && (
                                <>
                                  <span className="text-slate-300 dark:text-slate-600">·</span>
                                  <span className="font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                                    Primary
                                  </span>
                                </>
                              )}
                              {g.isEmergencyContact && (
                                <>
                                  <span className="text-slate-300 dark:text-slate-600">·</span>
                                  <span className="font-medium text-amber-700 dark:text-amber-400">
                                    Emergency
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {form.guardians.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeGuardianDraft(g.localId)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors shrink-0"
                            aria-label={`Remove guardian ${idx + 1}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>

                      {/* Card Body: Compact 3-column grid */}
                      <div className="p-4 space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-3.5 gap-y-3">
                          <div>
                            <FormFieldLabel
                              htmlFor={`apply-gname-${idx}`}
                              label="Full name"
                              required
                            />
                            <input
                              id={`apply-gname-${idx}`}
                              type="text"
                              placeholder="e.g. Jane Wanjiku"
                              value={g.fullName}
                              onChange={(e) =>
                                updateGuardian(g.localId, { fullName: e.target.value })
                              }
                              className={hasNameError ? compactInputError : compactInput}
                            />
                          </div>
                          <div>
                            <FormFieldLabel
                              htmlFor={`apply-grel-${idx}`}
                              label="Relationship"
                              required
                            />
                            <select
                              id={`apply-grel-${idx}`}
                              value={g.relationship}
                              onChange={(e) =>
                                updateGuardian(g.localId, {
                                  relationship: e.target.value as GuardianRelationship,
                                })
                              }
                              className={compactInput}
                            >
                              <option value="MOTHER">Mother</option>
                              <option value="FATHER">Father</option>
                              <option value="GUARDIAN">Guardian</option>
                              <option value="SPONSOR">Sponsor</option>
                              <option value="OTHER">Other</option>
                            </select>
                          </div>
                          <div>
                            <FormFieldLabel
                              htmlFor={`apply-gphone-${idx}`}
                              label="Phone number"
                              required
                            />
                            <div className="relative">
                              <Phone
                                aria-hidden="true"
                                className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2"
                              />
                              <input
                                id={`apply-gphone-${idx}`}
                                type="tel"
                                placeholder="+254 712 345 678"
                                value={g.phone}
                                onChange={(e) =>
                                  updateGuardian(g.localId, { phone: e.target.value })
                                }
                                className={`${hasPhoneError ? compactInputError : compactInput} pl-8 font-mono tabular-nums`}
                              />
                            </div>
                          </div>
                          <div>
                            <FormFieldLabel
                              htmlFor={`apply-gemail-${idx}`}
                              label="Email address"
                              optional
                            />
                            <div className="relative">
                              <Mail
                                aria-hidden="true"
                                className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2"
                              />
                              <input
                                id={`apply-gemail-${idx}`}
                                type="email"
                                placeholder="name@example.com"
                                value={g.email}
                                onChange={(e) =>
                                  updateGuardian(g.localId, { email: e.target.value })
                                }
                                className={`${compactInput} pl-8`}
                              />
                            </div>
                          </div>
                          <div>
                            <FormFieldLabel
                              htmlFor={`apply-gocc-${idx}`}
                              label="Occupation"
                              optional
                            />
                            <input
                              id={`apply-gocc-${idx}`}
                              type="text"
                              placeholder="e.g. Teacher"
                              value={g.occupation}
                              onChange={(e) =>
                                updateGuardian(g.localId, { occupation: e.target.value })
                              }
                              className={compactInput}
                            />
                          </div>
                          <div>
                            <FormFieldLabel
                              htmlFor={`apply-gid-${idx}`}
                              label="National ID / Passport"
                              optional
                            />
                            <input
                              id={`apply-gid-${idx}`}
                              type="text"
                              placeholder="ID or passport no."
                              value={g.nationalId}
                              onChange={(e) =>
                                updateGuardian(g.localId, { nationalId: e.target.value })
                              }
                              className={`${compactInput} font-mono tabular-nums`}
                            />
                          </div>
                          <div className="sm:col-span-2 lg:col-span-2 max-w-md">
                            <FormFieldLabel
                              htmlFor={`apply-gaddr-${idx}`}
                              label="Residential address"
                              optional
                            />
                            <input
                              id={`apply-gaddr-${idx}`}
                              type="text"
                              placeholder="Leave blank if same as applicant"
                              value={g.address}
                              onChange={(e) =>
                                updateGuardian(g.localId, { address: e.target.value })
                              }
                              className={compactInput}
                            />
                          </div>
                        </div>

                        {/* Contact Role Toggles */}
                        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-2xl">
                          <label
                            className={`flex items-start gap-2.5 px-3 py-2.5 rounded-lg border cursor-pointer transition-colors ${
                              g.isPrimary
                                ? 'border-[#228B22]/45 bg-[#228B22]/[0.04] dark:border-[#4ade80]/35 dark:bg-[#228B22]/10'
                                : 'border-slate-200 dark:border-slate-700/80 hover:border-slate-300 dark:hover:border-slate-600'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={g.isPrimary}
                              onChange={(e) =>
                                updateGuardian(g.localId, { isPrimary: e.target.checked })
                              }
                              className="mt-0.5 rounded border-slate-300 text-[#228B22] focus:ring-[#228B22]"
                            />
                            <div className="min-w-0">
                              <span className="flex items-center gap-1.5 text-xs font-medium text-slate-900 dark:text-slate-100">
                                <Star
                                  aria-hidden="true"
                                  className={`w-3.5 h-3.5 ${
                                    g.isPrimary
                                      ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                                      : 'text-slate-400'
                                  }`}
                                />
                                Primary guardian
                              </span>
                              <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                Main contact for admissions updates & billing
                              </span>
                            </div>
                          </label>

                          <label
                            className={`flex items-start gap-2.5 px-3 py-2.5 rounded-lg border cursor-pointer transition-colors ${
                              g.isEmergencyContact
                                ? 'border-amber-500/45 bg-amber-500/[0.04] dark:border-amber-400/35 dark:bg-amber-500/10'
                                : 'border-slate-200 dark:border-slate-700/80 hover:border-slate-300 dark:hover:border-slate-600'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={g.isEmergencyContact}
                              onChange={(e) =>
                                updateGuardian(g.localId, {
                                  isEmergencyContact: e.target.checked,
                                })
                              }
                              className="mt-0.5 rounded border-slate-300 text-[#228B22] focus:ring-[#228B22]"
                            />
                            <div className="min-w-0">
                              <span className="flex items-center gap-1.5 text-xs font-medium text-slate-900 dark:text-slate-100">
                                <ShieldAlert
                                  aria-hidden="true"
                                  className={`w-3.5 h-3.5 ${
                                    g.isEmergencyContact
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-slate-400'
                                  }`}
                                />
                                Emergency contact
                              </span>
                              <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                Contacted first in urgent situations
                              </span>
                            </div>
                          </label>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {form.guardians.length < MAX_GUARDIANS && (
                <div className="pt-1 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={addGuardianDraft}
                    className="h-9 px-4 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-[#228B22] dark:hover:border-[#4ade80] hover:bg-[#228B22]/[0.03] text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add another guardian</span>
                  </button>
                  <span className="text-[11px] text-slate-400 dark:text-slate-500">
                    {MAX_GUARDIANS - form.guardians.length} remaining
                  </span>
                </div>
              )}
            </div>
          )}

          {/* STEP 4: Supporting Documents */}
          {currentStep === 4 && (
            <div className="px-6 py-5 space-y-5">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>PDF, PNG, JPG, or WebP · max 2 MB per file</span>
                <span className="font-mono tabular-nums">
                  {stagedDocs.length} / {MAX_DOCUMENTS} attached
                </span>
              </div>

              <DocumentUploader
                id="apply-doc-uploader"
                variant="compact"
                multiple
                maxFiles={MAX_DOCUMENTS}
                currentCount={stagedDocs.length}
                typeOptions={APPLICANT_DOCUMENT_TYPES.map((opt) => ({
                  value: opt.value,
                  label: `${opt.label} · ${opt.category}`,
                }))}
                selectedType={docType}
                onTypeChange={(value) => setDocType(value as ApplicantDocumentType)}
                placeholder="Drop PDF or image here, or browse"
                onFilesSelected={handleDocumentsSelected}
                onError={(message) => notify('error', message)}
                showError={false}
              />

              {stagedDocs.length > 0 ? (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  {stagedDocs.map((doc) => {
                    const isPdf = doc.mimeType === 'application/pdf';
                    return (
                      <li
                        key={doc.localId}
                        className="px-4 py-3 flex items-center justify-between gap-3 bg-white dark:bg-slate-900 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            aria-hidden="true"
                            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                              isPdf
                                ? 'bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400'
                                : 'bg-emerald-50 dark:bg-emerald-950/40 text-[#1B6E1B] dark:text-[#4ade80]'
                            }`}
                          >
                            {isPdf ? (
                              <FileText className="w-4 h-4" />
                            ) : (
                              <FileImage className="w-4 h-4" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                              {docTypeLabel(doc.type)}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {doc.name} · {docTypeCategory(doc.type)} ·{' '}
                              {DOCUMENT_FORMAT_LABELS[doc.mimeType] ?? 'File'} ·{' '}
                              <span className="font-mono tabular-nums">
                                {formatDocumentSize(doc.sizeBytes)}
                              </span>
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewDoc({
                                title: docTypeLabel(doc.type),
                                name: doc.name,
                                mimeType: doc.mimeType,
                                sizeBytes: doc.sizeBytes,
                                dataUrl: doc.dataUrl,
                              })
                            }
                            aria-label={`Preview ${doc.name}`}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition-colors whitespace-nowrap shrink-0"
                          >
                            Preview
                          </button>
                          <button
                            type="button"
                            onClick={() => setRemoveTarget(doc)}
                            aria-label={`Remove ${doc.name}`}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 px-4 py-6 text-center">
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    No files attached yet
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Birth certificate, passport photo, and previous report card are recommended. You
                    can also upload more later from My Applications.
                  </p>
                </div>
              )}

              <div>
                <FormFieldLabel
                  htmlFor="apply-notes"
                  label="Additional notes for admissions"
                  optional
                />
                <textarea
                  id="apply-notes"
                  rows={2}
                  placeholder="Any context, sibling enrolled at this school, or scheduling notes..."
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22]"
                />
              </div>
            </div>
          )}

          {/* STEP 5: Review & Submit */}
          {currentStep === 5 && (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {/* Summary: School & Placement */}
              <div className="px-6 py-4">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    School & Placement
                  </h3>
                  <button
                    type="button"
                    onClick={() => goToStep(1)}
                    className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                  >
                    Edit
                  </button>
                </div>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs">
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">School</dt>
                    <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                      {selectedSchool ? `${selectedSchool.name} (${selectedSchool.code})` : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Application type</dt>
                    <dd className="mt-0.5 text-slate-800 dark:text-slate-200">
                      {SOURCE_LABELS[form.source]}
                    </dd>
                  </div>
                  {isMultiCampus && (
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Preferred branch</dt>
                      <dd className="mt-0.5 text-slate-800 dark:text-slate-200">
                        {selectedCampus?.name ?? '—'}
                        {alternateCampus ? ` (alt: ${alternateCampus.name})` : ''}
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Target placement</dt>
                    <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                      {form.targetGradeLevel.trim() || '—'}
                      {form.preferredStream.trim() ? ` · ${form.preferredStream.trim()}` : ''}
                    </dd>
                  </div>
                  {form.previousSchool.trim() && (
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Previous school</dt>
                      <dd className="mt-0.5 text-slate-800 dark:text-slate-200">
                        {form.previousSchool.trim()}
                        {form.previousGradeCompleted.trim()
                          ? ` (${form.previousGradeCompleted.trim()})`
                          : ''}
                      </dd>
                    </div>
                  )}
                  {(form.intakeTerm || form.intakeYear.trim()) && (
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Intake</dt>
                      <dd className="mt-0.5 text-slate-800 dark:text-slate-200">
                        {[
                          form.intakeTerm ? INTAKE_TERM_LABELS[form.intakeTerm] : '',
                          form.intakeYear.trim(),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </dd>
                    </div>
                  )}
                  {form.boardingPreference && (
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Boarding / day</dt>
                      <dd className="mt-0.5 text-slate-800 dark:text-slate-200">
                        {BOARDING_LABELS[form.boardingPreference]}
                      </dd>
                    </div>
                  )}
                  {(form.transportRequired || form.mealPlanPreference) && (
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Transport & meals</dt>
                      <dd className="mt-0.5 text-slate-800 dark:text-slate-200">
                        {[
                          form.transportRequired ? 'School bus required' : '',
                          form.mealPlanPreference ? MEAL_PLAN_LABELS[form.mealPlanPreference] : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </dd>
                    </div>
                  )}
                  {form.coCurricularInterests.trim() && (
                    <div className="sm:col-span-2">
                      <dt className="text-slate-500 dark:text-slate-400">Co-curricular interests</dt>
                      <dd className="mt-0.5 text-slate-800 dark:text-slate-200">
                        {form.coCurricularInterests.trim()}
                      </dd>
                    </div>
                  )}
                  {form.reasonForTransfer.trim() && (
                    <div className="sm:col-span-2">
                      <dt className="text-slate-500 dark:text-slate-400">Reason for transfer</dt>
                      <dd className="mt-0.5 text-slate-800 dark:text-slate-200">
                        {form.reasonForTransfer.trim()}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>

              {/* Summary: Applicant Details */}
              <div className="px-6 py-4">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Applicant Details
                  </h3>
                  <button
                    type="button"
                    onClick={() => goToStep(2)}
                    className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                  >
                    Edit
                  </button>
                </div>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs">
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Full name</dt>
                    <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                      {applicantDisplayName || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Date of birth & gender</dt>
                    <dd className="mt-0.5 text-slate-800 dark:text-slate-200">
                      {formatShortDate(form.dateOfBirth)}
                      {applicantAge !== '—' ? ` (${applicantAge})` : ''} · {GENDER_LABELS[form.gender]}
                    </dd>
                  </div>
                  {form.nationalNemisUpi.trim() && (
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">NEMIS / UPI</dt>
                      <dd className="mt-0.5 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {form.nationalNemisUpi.trim()}
                      </dd>
                    </div>
                  )}
                  {form.birthCertificateNumber.trim() && (
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Birth certificate no.</dt>
                      <dd className="mt-0.5 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {form.birthCertificateNumber.trim()}
                      </dd>
                    </div>
                  )}
                  {form.nationality.trim() && (
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Nationality</dt>
                      <dd className="mt-0.5 text-slate-800 dark:text-slate-200">
                        {form.nationality.trim()}
                      </dd>
                    </div>
                  )}
                  {(form.homeAddress.trim() || form.subCounty || form.county) && (
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Home location</dt>
                      <dd className="mt-0.5 text-slate-800 dark:text-slate-200">
                        {[form.homeAddress.trim(), form.subCounty, form.county]
                          .filter(Boolean)
                          .join(', ')}
                      </dd>
                    </div>
                  )}
                  {(form.religion.trim() || form.languagesSpoken.trim() || form.bloodGroup) && (
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Background</dt>
                      <dd className="mt-0.5 text-slate-800 dark:text-slate-200">
                        {[
                          form.religion.trim(),
                          form.languagesSpoken.trim(),
                          form.bloodGroup ? `Blood ${form.bloodGroup}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </dd>
                    </div>
                  )}
                  {form.allergies.trim() && (
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Allergies</dt>
                      <dd className="mt-0.5 text-slate-800 dark:text-slate-200">
                        {form.allergies.trim()}
                      </dd>
                    </div>
                  )}
                  {form.specialNeeds.trim() && (
                    <div className="sm:col-span-2">
                      <dt className="text-slate-500 dark:text-slate-400">Special needs / accommodations</dt>
                      <dd className="mt-0.5 text-slate-800 dark:text-slate-200">
                        {form.specialNeeds.trim()}
                      </dd>
                    </div>
                  )}
                  {form.medicalNotes.trim() && (
                    <div className="sm:col-span-2">
                      <dt className="text-slate-500 dark:text-slate-400">Support notes</dt>
                      <dd className="mt-0.5 text-slate-800 dark:text-slate-200">
                        {form.medicalNotes.trim()}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>

              {/* Summary: Parents / Guardians */}
              <div className="px-6 py-4">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Parents / Guardians ({form.guardians.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => goToStep(3)}
                    className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                  >
                    Edit
                  </button>
                </div>
                <ul className="space-y-3 text-xs">
                  {form.guardians.map((g, idx) => (
                    <li
                      key={g.localId}
                      className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 px-3.5 py-2.5"
                    >
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        {g.fullName.trim() || `Guardian ${idx + 1}`}
                        <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400">
                          · {RELATIONSHIP_LABELS[g.relationship]}
                          {g.isPrimary ? ' · Primary' : ''}
                          {g.isEmergencyContact ? ' · Emergency' : ''}
                        </span>
                      </p>
                      <p className="mt-1 text-slate-600 dark:text-slate-400">
                        <span className="font-mono tabular-nums">{g.phone.trim() || '—'}</span>
                        {g.email.trim() ? ` · ${g.email.trim()}` : ''}
                        {g.occupation.trim() ? ` · ${g.occupation.trim()}` : ''}
                        {g.nationalId.trim() ? ` · ID ${g.nationalId.trim()}` : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Summary: Attached Documents */}
              <div className="px-6 py-4">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Supporting Documents ({stagedDocs.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => goToStep(4)}
                    className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                  >
                    Manage
                  </button>
                </div>
                {stagedDocs.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No files attached yet. You can still submit and upload them later from My
                    Applications.
                  </p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {stagedDocs.map((doc) => (
                      <li
                        key={doc.localId}
                        className="flex items-center justify-between gap-3 py-1"
                      >
                        <span className="truncate text-slate-800 dark:text-slate-200">
                          <span className="font-medium">{docTypeLabel(doc.type)}</span>
                          <span className="text-slate-500 dark:text-slate-400"> · {doc.name}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewDoc({
                              title: docTypeLabel(doc.type),
                              name: doc.name,
                              mimeType: doc.mimeType,
                              sizeBytes: doc.sizeBytes,
                              dataUrl: doc.dataUrl,
                            })
                          }
                          className="text-[11px] font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap shrink-0"
                        >
                          Preview
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {form.notes.trim() && (
                  <p className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                    <span className="font-medium text-slate-700 dark:text-slate-300">Notes: </span>
                    {form.notes.trim()}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Footer Navigation */}
          <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              {stepError ? (
                <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
                  {stepError}
                </p>
              ) : currentStep === 5 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isStaffSubmit
                    ? 'Creates an applicant entry inside this school.'
                    : 'Your account remains User until enrolled as Student.'}
                </p>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  Step {currentStep} of {WIZARD_STEPS.length} · Next:{' '}
                  {WIZARD_STEPS[currentStep].label}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 shrink-0">
              {currentStep === 1 ? (
                !isStaffSubmit && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => navigate('/app/my-applications')}
                    className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    Cancel
                  </button>
                )
              ) : (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handlePrevStep}
                  className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors whitespace-nowrap inline-flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>
              )}

              {currentStep < 5 ? (
                <button
                  type="button"
                  onClick={handleNextStep}
                  className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors whitespace-nowrap inline-flex items-center gap-1.5"
                >
                  <span>Continue</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors disabled:opacity-60 whitespace-nowrap inline-flex items-center gap-1.5"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Submitting…</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Submit application</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </form>

        {/* Right: Sticky Step Checklist Rail */}
        <aside className="lg:col-span-4 lg:sticky lg:top-20 space-y-4">
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Submission readiness
                </h2>
                <span className="font-mono text-xs font-semibold tabular-nums text-[#1B6E1B] dark:text-[#4ade80]">
                  {readinessPct}%
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Complete required steps to submit your application
              </p>
              <div className="mt-3 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#228B22] transition-all duration-300"
                  style={{ width: `${readinessPct}%` }}
                />
              </div>
            </div>

            <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {WIZARD_STEPS.map((step) => {
                const isActive = step.id === currentStep;
                const done = step.id <= 4 && stepComplete[step.id];
                let detail = '';
                if (step.id === 1) {
                  detail = selectedSchool
                    ? `${selectedSchool.name}${form.targetGradeLevel.trim() ? ` · ${form.targetGradeLevel.trim()}` : ''}`
                    : 'Select a school';
                } else if (step.id === 2) {
                  detail = applicantDisplayName || 'Name, DOB & gender';
                } else if (step.id === 3) {
                  const namedCount = form.guardians.filter((g) => g.fullName.trim()).length;
                  const primaryCount = form.guardians.filter((g) => g.isPrimary).length;
                  detail =
                    namedCount > 0
                      ? `${namedCount} guardian${namedCount === 1 ? '' : 's'}${primaryCount > 1 ? ` · ${primaryCount} primary` : ''}`
                      : 'Add at least 1 guardian';
                } else if (step.id === 4) {
                  detail =
                    stagedDocs.length > 0
                      ? `${stagedDocs.length} file${stagedDocs.length === 1 ? '' : 's'} attached`
                      : 'Optional now, recommended';
                } else {
                  detail = 'Final check before sending';
                }

                return (
                  <li key={step.id}>
                    <button
                      type="button"
                      onClick={() => goToStep(step.id)}
                      className={`w-full px-5 py-3 flex items-start justify-between gap-3 text-left transition-colors ${
                        isActive
                          ? 'bg-emerald-50/60 dark:bg-emerald-950/25'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        {done ? (
                          <CheckCircle2 className="w-4 h-4 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                        ) : (
                          <Circle
                            className={`w-4 h-4 shrink-0 mt-0.5 ${
                              isActive ? 'text-[#228B22]' : 'text-slate-300 dark:text-slate-600'
                            }`}
                          />
                        )}
                        <div className="min-w-0">
                          <p
                            className={`text-xs truncate ${
                              isActive
                                ? 'font-semibold text-[#1B6E1B] dark:text-[#4ade80]'
                                : 'font-medium text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {step.label}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {detail}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`text-[11px] whitespace-nowrap shrink-0 mt-0.5 ${
                          done
                            ? 'text-[#228B22] dark:text-[#4ade80] font-medium'
                            : isActive
                              ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                              : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {done ? 'Ready' : isActive ? 'Current' : step.id === 4 ? 'Optional' : step.id === 5 ? 'Final' : 'Required'}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-[11px] text-slate-500 dark:text-slate-400">
              Signed in as <span className="font-medium text-slate-700 dark:text-slate-300">{user?.email}</span>
            </div>
          </section>
        </aside>
      </div>

      <DocumentPreviewModal document={previewDoc} onClose={() => setPreviewDoc(null)} />

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title="Remove attached document?"
        description={
          removeTarget ? `Remove "${removeTarget.name}" from this application draft?` : ''
        }
        confirmLabel="Remove"
        destructive
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => {
          if (removeTarget) {
            setStagedDocs((prev) => prev.filter((d) => d.localId !== removeTarget.localId));
          }
          setRemoveTarget(null);
        }}
      />
      </div>
    </AppShell>
  );
}
