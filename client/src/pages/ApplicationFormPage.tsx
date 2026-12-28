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
  Search,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  ApplicantDocumentType,
  ApplicantWithDetails,
  ApplicationSource,
  Gender,
  GuardianRelationship,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { DatePicker } from '../components/DatePicker.tsx';
import {
  DOCUMENT_FORMAT_LABELS,
  DocumentPreviewModal,
  formatDocumentSize,
  type DocumentPreviewItem,
} from '../components/DocumentPreviewModal.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { LoadingState } from '../components/LoadingState.tsx';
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
    label: 'Primary Guardian',
    shortLabel: 'Guardian',
    description: 'Parent, legal guardian, or sponsor contact linked upon enrollment.',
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
  { id: 'source', label: 'Application type', step: 1, elementId: 'apply-source', keywords: 'online transfer walk-in source type' },
  { id: 'campus', label: 'Preferred branch / campus', step: 1, elementId: 'apply-campus', keywords: 'branch campus location preferred' },
  { id: 'alt-campus', label: 'Alternate branch', step: 1, elementId: 'apply-alt-campus', keywords: 'alternate second backup branch campus' },
  { id: 'grade', label: 'Target grade / class', step: 1, elementId: 'apply-grade', keywords: 'grade class form level year placement target' },
  { id: 'stream', label: 'Preferred stream', step: 1, elementId: 'apply-stream', keywords: 'stream section arm east west north south' },
  { id: 'prev-school', label: 'Previous school', step: 1, elementId: 'apply-prev', keywords: 'previous former last school transfer' },
  { id: 'first-name', label: 'First name', step: 2, elementId: 'apply-first', keywords: 'first given student applicant name' },
  { id: 'middle-name', label: 'Middle name', step: 2, elementId: 'apply-mid', keywords: 'middle second other name' },
  { id: 'last-name', label: 'Last name', step: 2, elementId: 'apply-last', keywords: 'last surname family name' },
  { id: 'dob', label: 'Date of birth', step: 2, elementId: 'apply-first', keywords: 'date of birth dob birthday age born' },
  { id: 'gender', label: 'Gender', step: 2, elementId: 'apply-gender', keywords: 'gender sex male female boy girl' },
  { id: 'nemis', label: 'NEMIS / UPI', step: 2, elementId: 'apply-nemis', keywords: 'nemis upi identifier id national learner number' },
  { id: 'medical', label: 'Medical or learning support notes', step: 2, elementId: 'apply-medical', keywords: 'medical health allergy allergies medication disability learning support special needs' },
  { id: 'g-name', label: 'Guardian full name', step: 3, elementId: 'apply-gname', keywords: 'guardian parent mother father sponsor contact name' },
  { id: 'g-rel', label: 'Guardian relationship', step: 3, elementId: 'apply-grel', keywords: 'relationship mother father guardian sponsor relative' },
  { id: 'g-phone', label: 'Guardian phone number', step: 3, elementId: 'apply-gphone', keywords: 'phone mobile telephone tel contact number guardian parent' },
  { id: 'g-email', label: 'Guardian email address', step: 3, elementId: 'apply-gemail', keywords: 'email mail address contact guardian parent' },
  { id: 'g-occ', label: 'Guardian occupation', step: 3, elementId: 'apply-gocc', keywords: 'occupation job work profession employer' },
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

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_DOCUMENTS = 12;

const INPUT_CLASS =
  'w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22]';

const INPUT_ERROR_CLASS =
  'w-full h-10 px-3 rounded-lg border border-red-400 dark:border-red-500 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500';

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Unable to read file contents.'));
      }
    };
    reader.onerror = () => reject(new Error('Unable to read file contents.'));
    reader.readAsDataURL(file);
  });
}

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

export function ApplicationFormPage() {
  const { user, activeContext, hasPermission, refreshContexts } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const formCardRef = useRef<HTMLFormElement | null>(null);

  const isStaffSubmit =
    Boolean(user?.isPlatformAdmin) ||
    (Boolean(activeContext) && hasPermission('application.create'));

  const [schools, setSchools] = useState<AdmissionSchoolOption[]>([]);
  const [loadingSchools, setLoadingSchools] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<ApplicantWithDetails | null>(null);
  const [dragActive, setDragActive] = useState(false);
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
    firstName: nameParts.first,
    middleName: nameParts.middle,
    lastName: nameParts.last,
    dateOfBirth: '2014-05-10',
    gender: 'FEMALE' as Gender,
    targetGradeLevel: '',
    preferredStream: '',
    previousSchool: '',
    nationalNemisUpi: '',
    source: (isStaffSubmit ? 'WALK_IN' : 'ONLINE') as ApplicationSource,
    medicalNotes: '',
    notes: '',
    guardianName: '',
    guardianPhone: '',
    guardianEmail: isStaffSubmit ? '' : (user?.email ?? ''),
    guardianOccupation: '',
    guardianRelationship: 'MOTHER' as GuardianRelationship,
    isPrimary: true,
    isEmergencyContact: true,
  });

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
        targetGradeLevel: submitted.targetGradeLevel,
        preferredStream: submitted.preferredStream ?? '',
        previousSchool: submitted.previousSchool ?? '',
        firstName: submitted.firstName,
        middleName: submitted.middleName ?? '',
        lastName: submitted.lastName,
        dateOfBirth: submitted.dateOfBirth,
        gender: submitted.gender,
        nationalNemisUpi: submitted.nationalNemisUpi ?? '',
        medicalNotes: submitted.medicalNotes ?? '',
        guardianName: primaryGuardian?.fullName ?? '',
        guardianRelationship: primaryGuardian?.relationship ?? 'MOTHER',
        guardianPhone: primaryGuardian?.phone ?? '',
        guardianEmail: primaryGuardian?.email ?? '',
        guardianOccupation: primaryGuardian?.occupation ?? '',
        isPrimary: primaryGuardian?.isPrimary ?? true,
        isEmergencyContact: primaryGuardian?.isEmergencyContact ?? true,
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
    downloadApplicationFormPdf({
      blankMode: isBlank,
      schoolName: selectedSchool?.name ?? null,
      schoolCode: selectedSchool?.code ?? null,
      organizationName: selectedSchool?.organizationName ?? null,
      schoolLocation: [selectedSchool?.subCounty, selectedSchool?.county].filter(Boolean).join(', ') || null,
      campusName: selectedCampus?.name ?? null,
      alternateCampusName: alternateCampus?.name ?? null,
      source: form.source,
      targetGradeLevel: form.targetGradeLevel,
      preferredStream: form.preferredStream,
      previousSchool: form.previousSchool,
      firstName: form.firstName,
      middleName: form.middleName,
      lastName: form.lastName,
      dateOfBirth: form.dateOfBirth,
      gender: form.gender,
      nationalNemisUpi: form.nationalNemisUpi,
      medicalNotes: form.medicalNotes,
      guardianName: form.guardianName,
      guardianRelationship: form.guardianRelationship,
      guardianPhone: form.guardianPhone,
      guardianEmail: form.guardianEmail,
      guardianOccupation: form.guardianOccupation,
      isPrimary: form.isPrimary,
      isEmergencyContact: form.isEmergencyContact,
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
      if (!form.guardianName.trim()) return 'Enter the primary guardian’s full name.';
      if (form.guardianPhone.trim().length < 7) {
        return 'Enter a valid guardian phone number (at least 7 digits).';
      }
      if (
        form.guardianEmail.trim() &&
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.guardianEmail.trim())
      ) {
        return 'Enter a valid guardian email address or leave it blank.';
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

  const stageFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const remaining = MAX_DOCUMENTS - stagedDocs.length;
    if (remaining <= 0) {
      notify('error', `Maximum of ${MAX_DOCUMENTS} documents allowed per application.`);
      return;
    }

    const files = Array.from(fileList).slice(0, remaining);
    const added: StagedDocument[] = [];
    for (const file of files) {
      if (!ALLOWED_MIME_TYPES.has(file.type)) {
        notify('error', `${file.name}: Only PDF, PNG, JPG, or WebP files are allowed.`);
        continue;
      }
      if (file.size <= 0) {
        notify('error', `${file.name}: File appears to be empty.`);
        continue;
      }
      if (file.size > MAX_BYTES) {
        notify('error', `${file.name}: Exceeds maximum allowed size of 2 MB.`);
        continue;
      }
      try {
        const dataUrl = await readFileAsDataUrl(file);
        added.push({
          localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          type: docType,
          name: file.name,
          mimeType: file.type as StagedDocument['mimeType'],
          sizeBytes: file.size,
          dataUrl,
        });
      } catch (err) {
        notify('error', err instanceof Error ? err.message : `Could not read ${file.name}.`);
      }
    }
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
      const basePayload: Record<string, unknown> = {
        firstName: form.firstName.trim(),
        middleName: form.middleName.trim() || null,
        lastName: form.lastName.trim(),
        dateOfBirth: form.dateOfBirth,
        gender: form.gender,
        targetGradeLevel: form.targetGradeLevel.trim(),
        preferredStream: form.preferredStream.trim() || null,
        previousSchool: form.previousSchool.trim() || null,
        nationalNemisUpi: form.nationalNemisUpi.trim() || null,
        source: form.source,
        medicalNotes: form.medicalNotes.trim() || null,
        notes: form.notes.trim() || null,
        guardian: {
          fullName: form.guardianName.trim(),
          phone: form.guardianPhone.trim(),
          email: form.guardianEmail.trim() || '',
          occupation: form.guardianOccupation.trim() || null,
          relationship: form.guardianRelationship,
          isPrimary: form.isPrimary,
          isEmergencyContact: form.isEmergencyContact,
        },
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
      nationalNemisUpi: '',
      medicalNotes: '',
      notes: '',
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
        <LoadingState label="Loading schools open for admission…" />
      </AppShell>
    );
  }

  if (submitted) {
    const docCount = submitted.documents?.length ?? 0;
    return (
      <AppShell title="Application Submitted" breadcrumb="Admissions">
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
      </AppShell>
    );
  }

  if (schools.length === 0) {
    return (
      <AppShell title="Application Form" breadcrumb="Admissions">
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
      </AppShell>
    );
  }

  return (
    <AppShell
      title="Application Form"
      breadcrumb={isStaffSubmit ? 'Admissions · New Entry' : 'Admissions'}
      actions={
        <div className="flex items-center gap-2">
          <div ref={downloadMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setDownloadMenuOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={downloadMenuOpen}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Download A4 PDF</span>
              <span className="sm:hidden">A4 PDF</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>
            {downloadMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-1.5 w-56 z-40 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1 overflow-hidden"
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
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              My Applications
            </button>
          )}
        </div>
      }
    >
      {/* Search Bar */}
      <div ref={searchBoxRef} className="relative mb-5 max-w-xl">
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
                    value={form.source}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, source: e.target.value as ApplicationSource }))
                    }
                    className={INPUT_CLASS}
                  >
                    <option value="ONLINE">Online admission</option>
                    <option value="TRANSFER">Transfer student</option>
                    <option value="WALK_IN">Walk-in / assisted</option>
                  </select>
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
                  <FormFieldLabel htmlFor="apply-prev" label="Previous school" optional />
                  <input
                    id="apply-prev"
                    type="text"
                    placeholder="If transferring"
                    value={form.previousSchool}
                    onChange={(e) => setForm((f) => ({ ...f, previousSchool: e.target.value }))}
                    className={INPUT_CLASS}
                  />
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
                  placeholder="Allergies, ongoing medication, or accessibility accommodations..."
                  value={form.medicalNotes}
                  onChange={(e) => setForm((f) => ({ ...f, medicalNotes: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22]"
                />
              </div>
            </div>
          )}

          {/* STEP 3: Primary Guardian */}
          {currentStep === 3 && (
            <div className="px-6 py-5 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <FormFieldLabel htmlFor="apply-gname" label="Guardian full name" required />
                  <input
                    id="apply-gname"
                    type="text"
                    value={form.guardianName}
                    onChange={(e) => {
                      setForm((f) => ({ ...f, guardianName: e.target.value }));
                      if (stepError) setStepError(null);
                    }}
                    className={
                      showErrors && !form.guardianName.trim() ? INPUT_ERROR_CLASS : INPUT_CLASS
                    }
                  />
                </div>
                <div>
                  <FormFieldLabel htmlFor="apply-grel" label="Relationship" required />
                  <select
                    id="apply-grel"
                    value={form.guardianRelationship}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        guardianRelationship: e.target.value as GuardianRelationship,
                      }))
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
                <div>
                  <FormFieldLabel htmlFor="apply-gphone" label="Phone number" required />
                  <input
                    id="apply-gphone"
                    type="tel"
                    placeholder="+254 712 345 678"
                    value={form.guardianPhone}
                    onChange={(e) => {
                      setForm((f) => ({ ...f, guardianPhone: e.target.value }));
                      if (stepError) setStepError(null);
                    }}
                    className={`${
                      showErrors && form.guardianPhone.trim().length < 7
                        ? INPUT_ERROR_CLASS
                        : INPUT_CLASS
                    } font-mono`}
                  />
                </div>
                <div>
                  <FormFieldLabel htmlFor="apply-gemail" label="Email address" optional />
                  <input
                    id="apply-gemail"
                    type="email"
                    value={form.guardianEmail}
                    onChange={(e) => {
                      setForm((f) => ({ ...f, guardianEmail: e.target.value }));
                      if (stepError) setStepError(null);
                    }}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <FormFieldLabel htmlFor="apply-gocc" label="Occupation" optional />
                  <input
                    id="apply-gocc"
                    type="text"
                    value={form.guardianOccupation}
                    onChange={(e) => setForm((f) => ({ ...f, guardianOccupation: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
                <div className="flex items-end gap-5 pb-2">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isPrimary}
                      onChange={(e) => setForm((f) => ({ ...f, isPrimary: e.target.checked }))}
                      className="rounded border-slate-300 text-[#228B22] focus:ring-[#228B22]"
                    />
                    Primary contact
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isEmergencyContact}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, isEmergencyContact: e.target.checked }))
                      }
                      className="rounded border-slate-300 text-[#228B22] focus:ring-[#228B22]"
                    />
                    Emergency contact
                  </label>
                </div>
              </div>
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

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-5">
                  <FormFieldLabel htmlFor="apply-doc-type" label="Document type" />
                  <select
                    id="apply-doc-type"
                    value={docType}
                    onChange={(e) => setDocType(e.target.value as ApplicantDocumentType)}
                    className={INPUT_CLASS}
                  >
                    {APPLICANT_DOCUMENT_TYPES.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label} · {opt.category}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-7">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="application/pdf,image/png,image/jpeg,image/webp"
                    onChange={(e) => {
                      void stageFiles(e.target.files);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => fileInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragActive(true);
                    }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragActive(false);
                      void stageFiles(e.dataTransfer.files);
                    }}
                    className={`h-10 px-4 rounded-lg border border-dashed flex items-center justify-center gap-2 text-xs font-medium cursor-pointer transition-colors ${
                      dragActive
                        ? 'border-[#228B22] bg-[#228B22]/8 text-[#1B6E1B] dark:text-[#4ade80]'
                        : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 text-slate-600 dark:text-slate-300 hover:border-[#228B22]'
                    }`}
                  >
                    <Upload className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Drop PDF or image here, or browse</span>
                  </div>
                </div>
              </div>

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
                      {formatShortDate(form.dateOfBirth)} · {GENDER_LABELS[form.gender]}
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

              {/* Summary: Primary Guardian */}
              <div className="px-6 py-4">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Primary Guardian
                  </h3>
                  <button
                    type="button"
                    onClick={() => goToStep(3)}
                    className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                  >
                    Edit
                  </button>
                </div>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs">
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Name & relationship</dt>
                    <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                      {form.guardianName.trim() || '—'} ·{' '}
                      {RELATIONSHIP_LABELS[form.guardianRelationship]}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Phone number</dt>
                    <dd className="mt-0.5 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {form.guardianPhone.trim() || '—'}
                    </dd>
                  </div>
                  {form.guardianEmail.trim() && (
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Email</dt>
                      <dd className="mt-0.5 text-slate-800 dark:text-slate-200">
                        {form.guardianEmail.trim()}
                      </dd>
                    </div>
                  )}
                  {form.guardianOccupation.trim() && (
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Occupation</dt>
                      <dd className="mt-0.5 text-slate-800 dark:text-slate-200">
                        {form.guardianOccupation.trim()}
                      </dd>
                    </div>
                  )}
                </dl>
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
                  detail = form.guardianName.trim() || 'Name & phone required';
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
    </AppShell>
  );
}
