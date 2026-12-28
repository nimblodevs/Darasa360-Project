import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Crosshair,
  Eye,
  FileText,
  GitBranch,
  ImagePlus,
  Loader2,
  LogOut,
  MapPin,
  Menu,
  Moon,
  Plus,
  RotateCcw,
  School,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  OperatingModel,
  OrganizationDocumentType,
  OrganizationSchoolStructure,
  SchoolDocumentType,
  SchoolRecord,
  SchoolType,
  OrganizationRecord,
} from '@shared/types.ts';
import { KENYA_COUNTIES, getSubCountiesForCounty } from '@shared/kenyaLocations.ts';
import { AppShell } from '../components/AppShell.tsx';
import { BrandLogo } from '../components/BrandLogo.tsx';
import {
  DocumentPreviewModal,
  type DocumentPreviewItem,
} from '../components/DocumentPreviewModal.tsx';
import { FormFieldLabel as FieldLabel } from '../components/FormFieldLabel.tsx';
import { UserAvatar } from '../components/UserAvatar.tsx';
import { VerifiedContactField } from '../components/VerifiedContactField.tsx';
import {
  isValidPhoneNumber,
  normalizePhoneForComparison,
} from '../lib/schoolFormUtils.ts';
import {
  checkFieldAvailability,
  useContactOtpVerification,
} from '../lib/useContactVerification.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import { apiFetch } from '../lib/api.ts';
import { useToast } from '../components/ToastProvider.tsx';

interface DraftSchoolDocument {
  type: SchoolDocumentType;
  name: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
  sizeBytes: number;
  dataUrl: string;
}

interface SchoolDocSlotConfig {
  type: SchoolDocumentType;
  label: string;
  description: string;
  required: boolean;
}

const SCHOOL_DOCUMENT_SLOTS: SchoolDocSlotConfig[] = [
  {
    type: 'REGISTRATION_CERTIFICATE',
    label: 'Certificate of Registration (MoE)',
    description: 'Official Ministry of Education school registration or provisional certificate.',
    required: true,
  },
  {
    type: 'TAX_COMPLIANCE',
    label: 'KRA PIN / Tax Compliance Certificate',
    description: 'Current KRA PIN certificate or valid tax compliance certificate for the school.',
    required: true,
  },
  {
    type: 'BUSINESS_REGISTRATION',
    label: 'Business / Entity registration',
    description: 'Certificate of Incorporation, Business Name registration, or entity registration certificate.',
    required: true,
  },
  {
    type: 'ID_COPY',
    label: 'ID copy',
    description: 'Clear copy of the school director, proprietor, or authorized representative national ID or passport.',
    required: true,
  },
  {
    type: 'SAFETY_CERTIFICATE',
    label: 'Public Health & Safety Certificate',
    description: 'Inspection clearance from Public Health or fire safety authority.',
    required: false,
  },
  {
    type: 'OWNERSHIP_PROOF',
    label: 'Title Deed / Lease Agreement',
    description: 'Proof of land or premises ownership or a valid tenancy lease.',
    required: false,
  },
  {
    type: 'OTHER',
    label: 'Other supporting document',
    description: 'Any additional official letter (e.g. KNEC centre letter or sponsor approval).',
    required: false,
  },
];

const REQUIRED_SCHOOL_DOC_TYPES: SchoolDocumentType[] = SCHOOL_DOCUMENT_SLOTS.filter(
  (s) => s.required
).map((s) => s.type);

const ALLOWED_DOC_TYPES: Array<DraftSchoolDocument['mimeType']> = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
];
const MAX_DOC_FILE_BYTES = 2 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface DraftOrganizationDocument {
  type: OrganizationDocumentType;
  name: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
  sizeBytes: number;
  dataUrl: string;
}

interface OrgDocSlotConfig {
  type: OrganizationDocumentType;
  label: string;
  description: string;
  required: boolean;
}

const ORGANIZATION_DOCUMENT_SLOTS: OrgDocSlotConfig[] = [
  {
    type: 'CERTIFICATE_OF_INCORPORATION',
    label: 'Certificate of Incorporation / Entity Registration',
    description:
      'Certificate of Incorporation, Business Name registration, Society, Trust, or NGO registration certificate.',
    required: true,
  },
  {
    type: 'TAX_COMPLIANCE',
    label: 'KRA PIN / Tax Compliance Certificate',
    description:
      'Current organization KRA PIN certificate or valid Tax Compliance Certificate.',
    required: true,
  },
  {
    type: 'DIRECTOR_ID_COPY',
    label: 'Director / Authorized Representative ID copy',
    description:
      'Clear copy of the national ID or passport for the director, proprietor, or authorized signatory.',
    required: true,
  },
  {
    type: 'CR12_OR_LIST',
    label: 'CR12 / List of Directors or Trustees',
    description:
      'Recent CR12 extract, official trustee list, or board resolution confirming authorized signatories.',
    required: false,
  },
  {
    type: 'OTHER',
    label: 'Other supporting document',
    description:
      'Any additional official identity or authorization letter for the organization.',
    required: false,
  },
];

const REQUIRED_ORG_DOC_TYPES: OrganizationDocumentType[] = ORGANIZATION_DOCUMENT_SLOTS.filter(
  (s) => s.required
).map((s) => s.type);

function readOrgDocumentFile(
  file: File,
  type: OrganizationDocumentType
): Promise<DraftOrganizationDocument> {
  return readSchoolDocumentFile(file, type as unknown as SchoolDocumentType).then((doc) => ({
    ...doc,
    type,
  }));
}

function readSchoolDocumentFile(
  file: File,
  type: SchoolDocumentType
): Promise<DraftSchoolDocument> {
  return new Promise((resolve, reject) => {
    const mime = file.type as DraftSchoolDocument['mimeType'];
    if (!ALLOWED_DOC_TYPES.includes(mime)) {
      reject(new Error('Upload a PDF, PNG, JPG, or WebP document.'));
      return;
    }
    if (file.size === 0) {
      reject(new Error('The selected file is empty.'));
      return;
    }
    if (file.size > MAX_DOC_FILE_BYTES) {
      reject(new Error('Document must be 2 MB or smaller.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to read the selected file.'));
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl || !dataUrl.startsWith('data:')) {
        reject(new Error('Unable to read the selected file.'));
        return;
      }
      resolve({
        type,
        name: file.name.trim().slice(0, 160) || `${type.toLowerCase()}`,
        mimeType: mime,
        sizeBytes: file.size,
        dataUrl,
      });
    };
    reader.readAsDataURL(file);
  });
}

interface DraftSchool {
  key: string;
  name: string;
  code: string;
  codeTouched: boolean;
  operatingModel: OperatingModel;
  schoolType: SchoolType;
  motto: string;
  vision: string;
  mission: string;
  defaultCampusName: string;
  county: string;
  subCounty: string;
  location: string;
  latitude: string;
  longitude: string;
  locating: boolean;
  locationError: string | null;
  nearestLandmark: string;
  poAddress: string;
  phoneNumber: string;
  phoneChecking?: boolean;
  phoneVerified: boolean;
  phoneVerificationToken: string | null;
  phoneOtpSent: boolean;
  phoneOtp: string;
  phoneOtpSending: boolean;
  phoneOtpVerifying: boolean;
  phoneOtpError: string | null;
  phoneOtpResendAt: number | null;
  phoneOtpPreview: string | null;
  email: string;
  emailChecking?: boolean;
  emailVerified: boolean;
  emailVerificationToken: string | null;
  emailOtpSent: boolean;
  emailOtp: string;
  emailOtpSending: boolean;
  emailOtpVerifying: boolean;
  emailOtpError: string | null;
  emailOtpResendAt: number | null;
  emailOtpPreview: string | null;
  website: string;
  registrationNumber: string;
  nemisNumber: string;
  knecCentreNumber: string;
  establishedYear: string;
  documents: Partial<Record<SchoolDocumentType, DraftSchoolDocument>>;
}

interface SchoolFieldErrors {
  name?: string;
  code?: string;
  motto?: string;
  vision?: string;
  mission?: string;
  campus?: string;
  county?: string;
  subCounty?: string;
  location?: string;
  latitude?: string;
  longitude?: string;
  nearestLandmark?: string;
  phoneNumber?: string;
  email?: string;
  website?: string;
  registrationNumber?: string;
  nemisNumber?: string;
  knecCentreNumber?: string;
  establishedYear?: string;
}

interface CreateOrganizationResult {
  organization: OrganizationRecord;
  schools: SchoolRecord[];
}

function makeDraftSchool(): DraftSchool {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: '',
    code: '',
    codeTouched: false,
    operatingModel: 'STANDALONE',
    schoolType: 'PRIVATE',
    motto: '',
    vision: '',
    mission: '',
    defaultCampusName: '',
    county: '',
    subCounty: '',
    location: '',
    latitude: '',
    longitude: '',
    locating: false,
    locationError: null,
    nearestLandmark: '',
    poAddress: '',
    phoneNumber: '',
    phoneChecking: false,
    phoneVerified: false,
    phoneVerificationToken: null,
    phoneOtpSent: false,
    phoneOtp: '',
    phoneOtpSending: false,
    phoneOtpVerifying: false,
    phoneOtpError: null,
    phoneOtpResendAt: null,
    phoneOtpPreview: null,
    email: '',
    emailChecking: false,
    emailVerified: false,
    emailVerificationToken: null,
    emailOtpSent: false,
    emailOtp: '',
    emailOtpSending: false,
    emailOtpVerifying: false,
    emailOtpError: null,
    emailOtpResendAt: null,
    emailOtpPreview: null,
    website: '',
    registrationNumber: '',
    nemisNumber: '',
    knecCentreNumber: '',
    establishedYear: '',
    documents: {},
  };
}

function slugifyOrgName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
}

function suggestOrgCode(name: string): string {
  const words = name
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) {
    return words[0].slice(0, 6).toUpperCase();
  }
  return words
    .slice(0, 6)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

function suggestSchoolCode(name: string): string {
  const words = name
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) {
    return `${words[0].slice(0, 4).toUpperCase()}-01`;
  }
  const initials = words
    .slice(0, 4)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  return `${initials}-01`;
}

function getEntityInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return '';
  const parts = cleaned.split(/[\s&.,/()-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CODE_REGEX = /^[A-Za-z0-9_-]+$/;
const REG_CODE_REGEX = /^[A-Za-z0-9/_-]+$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_LOGO_FILE_BYTES = 2 * 1024 * 1024;
const MAX_LOGO_DIMENSION = 384;

const INPUT_BASE =
  'w-full h-10 px-3 rounded-lg border bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-colors focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]';
const READONLY_INPUT_BASE =
  'w-full h-10 px-3 rounded-lg border bg-slate-50 dark:bg-slate-900/70 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 placeholder:font-sans font-mono tabular-nums cursor-default select-text transition-colors focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]';
const INPUT_NORMAL = 'border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-600';
const INPUT_ERROR = 'border-red-400 dark:border-red-500 focus:ring-red-500/20 focus:border-red-500';
const SELECT_BASE =
  'w-full h-10 pl-3 pr-9 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-600 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 appearance-none transition-colors focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22] disabled:bg-slate-100/80 dark:disabled:bg-slate-900/60 disabled:text-slate-400 dark:disabled:text-slate-500 disabled:hover:border-slate-300 dark:disabled:hover:border-slate-700 disabled:cursor-not-allowed';

function readAndNormalizeLogo(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_LOGO_TYPES.includes(file.type)) {
      reject(new Error('Upload a PNG, JPG, or WebP image file.'));
      return;
    }
    if (file.size > MAX_LOGO_FILE_BYTES) {
      reject(new Error('Logo file must be 2 MB or smaller.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to read image file.'));
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        reject(new Error('Unable to read image file.'));
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error('The selected file is not a valid image.'));
      img.onload = () => {
        const largest = Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height);
        if (largest <= MAX_LOGO_DIMENSION && dataUrl.length <= 280_000) {
          resolve(dataUrl);
          return;
        }
        const scale = Math.min(1, MAX_LOGO_DIMENSION / Math.max(1, largest));
        const targetW = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
        const targetH = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const outputType = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
        const optimized =
          outputType === 'image/jpeg'
            ? canvas.toDataURL('image/jpeg', 0.88)
            : canvas.toDataURL('image/png');
        resolve(optimized);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

function CollapsibleSection({
  title,
  description,
  summary,
  hasError,
  open,
  onToggle,
  children,
}: {
  title: string;
  description: string;
  summary?: string | null;
  hasError?: boolean;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="border-t border-slate-100 dark:border-slate-800 pt-5">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="w-full flex items-center justify-between gap-4 text-left group rounded-lg -mx-2 px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22]"
      >
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <span>{title}</span>
            {hasError && (
              <span className="text-[11px] font-medium text-red-600 dark:text-red-400">
                Needs attention
              </span>
            )}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
            {summary || description}
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 group-hover:text-slate-800 dark:group-hover:text-slate-200 whitespace-nowrap shrink-0">
          <span>{open ? 'Hide' : summary ? 'Edit' : 'Add'}</span>
          <ChevronDown
            className={`w-4 h-4 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </span>
      </button>

      {open && <div className="mt-4 space-y-4 animate-darasa-fade-in">{children}</div>}
    </div>
  );
}

export function CreateOrganizationPage() {
  const { user, contexts, refreshContexts, logout, theme, toggleTheme } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();
  const isFirstOrgOnboarding = contexts.length === 0;

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const orgDocInputRefs = useRef<Partial<Record<OrganizationDocumentType, HTMLInputElement | null>>>({});
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);

  // Step 1 state
  const [orgName, setOrgName] = useState('');
  const [orgCode, setOrgCode] = useState('');
  const [orgCodeTouched, setOrgCodeTouched] = useState(false);
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [logoDragging, setLogoDragging] = useState(false);
  const [logoProcessing, setLogoProcessing] = useState(false);
  const [motto, setMotto] = useState('');
  const [vision, setVision] = useState('');
  const [mission, setMission] = useState('');
  const [county, setCounty] = useState('');
  const [subCounty, setSubCounty] = useState('');
  const [poAddress, setPoAddress] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [orgEmail, setOrgEmail] = useState('');
  const [structure, setStructure] = useState<OrganizationSchoolStructure>('SINGLE');
  const [previewDoc, setPreviewDoc] = useState<DocumentPreviewItem | null>(null);
  const [otpNow, setOtpNow] = useState(() => Date.now());
  const [requireSchoolEmailVerification, setRequireSchoolEmailVerification] = useState(true);
  const [requireSchoolPhoneVerification, setRequireSchoolPhoneVerification] = useState(true);

  const orgPhoneOtp = useContactOtpVerification({
    kind: 'phone',
    value: phoneNumber,
    contextLabel: orgName.trim() || undefined,
    availabilityField: 'orgPhone',
    checkUnique: true,
    onNotify: notify,
  });
  const orgEmailOtp = useContactOtpVerification({
    kind: 'email',
    value: orgEmail,
    contextLabel: orgName.trim() || undefined,
    availabilityField: 'orgEmail',
    checkUnique: true,
    onNotify: notify,
  });

  const [step1Checking, setStep1Checking] = useState(false);
  const [step2Checking, setStep2Checking] = useState(false);
  const [orgNameAvail, setOrgNameAvail] = useState<{ available: boolean; message: string | null }>({
    available: true,
    message: null,
  });
  const [orgCodeAvail, setOrgCodeAvail] = useState<{ available: boolean; message: string | null }>({
    available: true,
    message: null,
  });
  const [orgSlugAvail, setOrgSlugAvail] = useState<{ available: boolean; message: string | null }>({
    available: true,
    message: null,
  });

  useEffect(() => {
    let cancelled = false;
    apiFetch<{
      requireSchoolEmailVerification?: boolean;
      requireSchoolPhoneVerification?: boolean;
    }>('/settings/effective')
      .then((res) => {
        if (cancelled) return;
        if (typeof res.requireSchoolEmailVerification === 'boolean') {
          setRequireSchoolEmailVerification(res.requireSchoolEmailVerification);
        }
        if (typeof res.requireSchoolPhoneVerification === 'boolean') {
          setRequireSchoolPhoneVerification(res.requireSchoolPhoneVerification);
        }
      })
      .catch(() => {
        // fail closed to defaults (true)
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const [step1Touched, setStep1Touched] = useState<{
    name?: boolean;
    code?: boolean;
    slug?: boolean;
    motto?: boolean;
    vision?: boolean;
    mission?: boolean;
    county?: boolean;
    subCounty?: boolean;
    phone?: boolean;
    email?: boolean;
  }>({});

  // Step 2 & 3 state
  const [setupSchoolsNow, setSetupSchoolsNow] = useState(true);
  const [draftSchools, setDraftSchools] = useState<DraftSchool[]>([makeDraftSchool()]);
  const [expandedSchoolKey, setExpandedSchoolKey] = useState<string>(() => '');
  const [expandedDocSchoolKey, setExpandedDocSchoolKey] = useState<string>(() => '');
  const [schoolSections, setSchoolSections] = useState<
    Record<string, { location?: boolean; contact?: boolean; regulatory?: boolean }>
  >({});
  const [docErrors, setDocErrors] = useState<Record<string, string>>({});
  const [docDraggingKey, setDocDraggingKey] = useState<string | null>(null);
  const [docProcessingKey, setDocProcessingKey] = useState<string | null>(null);

  // Step 4 state (Organization identity documents)
  const [orgDocuments, setOrgDocuments] = useState<
    Partial<Record<OrganizationDocumentType, DraftOrganizationDocument>>
  >({});
  const [orgDocErrors, setOrgDocErrors] = useState<
    Partial<Record<OrganizationDocumentType, string>>
  >({});
  const [orgDocDraggingType, setOrgDocDraggingType] = useState<OrganizationDocumentType | null>(null);
  const [orgDocProcessingType, setOrgDocProcessingType] = useState<OrganizationDocumentType | null>(null);

  // Submission & chrome
  const [submitting, setSubmitting] = useState(false);
  const [stepError, setStepError] = useState<string | null>(null);
  const [showStep2Errors, setShowStep2Errors] = useState(false);
  const [showStep3Errors, setShowStep3Errors] = useState(false);
  const [showStep4Errors, setShowStep4Errors] = useState(false);
  const [onboardingSidebarOpen, setOnboardingSidebarOpen] = useState(false);

  const activeExpandedKey = useMemo(() => {
    if (draftSchools.length === 1) return draftSchools[0].key;
    if (draftSchools.some((d) => d.key === expandedSchoolKey)) return expandedSchoolKey;
    return draftSchools[0]?.key ?? '';
  }, [draftSchools, expandedSchoolKey]);

  const activeDocExpandedKey = useMemo(() => {
    if (draftSchools.length === 1) return draftSchools[0].key;
    if (draftSchools.some((d) => d.key === expandedDocSchoolKey)) return expandedDocSchoolKey;
    return draftSchools[0]?.key ?? '';
  }, [draftSchools, expandedDocSchoolKey]);

  const orgInitials = useMemo(
    () => getEntityInitials(orgName.trim() || draftSchools[0]?.name.trim() || ''),
    [orgName, draftSchools]
  );

  const hasOrgLocationOrContact = Boolean(
    county.trim() || subCounty.trim() || poAddress.trim() || phoneNumber.trim() || orgEmail.trim()
  );

  const handleResetForm = () => {
    const freshSchool = makeDraftSchool();
    setOrgName('');
    setOrgCode('');
    setOrgCodeTouched(false);
    setSlug('');
    setSlugTouched(false);
    setStep1Checking(false);
    setOrgNameAvail({ available: true, message: null });
    setOrgCodeAvail({ available: true, message: null });
    setOrgSlugAvail({ available: true, message: null });
    setLogoUrl(null);
    setLogoError(null);
    setMotto('');
    setVision('');
    setMission('');
    setCounty('');
    setSubCounty('');
    setPoAddress('');
    setPhoneNumber('');
    orgPhoneOtp.reset();
    setOrgEmail('');
    orgEmailOtp.reset();
    setStructure('SINGLE');
    setStep1Touched({});
    setSetupSchoolsNow(true);
    setDraftSchools([freshSchool]);
    setExpandedSchoolKey(freshSchool.key);
    setExpandedDocSchoolKey(freshSchool.key);
    setSchoolSections({});
    setDocErrors({});
    setOrgDocuments({});
    setOrgDocErrors({});
    setStep(1);
    setStepError(null);
    setShowStep2Errors(false);
    setShowStep3Errors(false);
    setShowStep4Errors(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    notify('success', 'Form cleared.');
  };

  const orgNameTrimmed = orgName.trim();
  const orgNameValid = orgNameTrimmed.length >= 2 && orgNameAvail.available;
  const orgCodeTrimmed = orgCode.trim().toUpperCase();
  const orgCodeValid =
    orgCodeTrimmed.length >= 2 &&
    orgCodeTrimmed.length <= 24 &&
    CODE_REGEX.test(orgCodeTrimmed) &&
    orgCodeAvail.available;
  const effectiveSlug = slug.trim();
  const slugValid =
    effectiveSlug.length === 0 ||
    (effectiveSlug.length >= 2 && SLUG_REGEX.test(effectiveSlug) && orgSlugAvail.available);
  const orgCountyValid = county.trim().length >= 2;
  const orgSubCountyValid = subCounty.trim().length >= 2;
  const orgPhoneTrimmed = phoneNumber.trim();
  const orgPhoneFormatValid = isValidPhoneNumber(orgPhoneTrimmed);
  const orgPhoneValid =
    orgPhoneFormatValid &&
    orgPhoneOtp.available &&
    (!requireSchoolPhoneVerification || orgPhoneOtp.verified);
  const orgEmailTrimmed = orgEmail.trim();
  const orgEmailFormatValid = EMAIL_REGEX.test(orgEmailTrimmed);
  const orgEmailValid =
    orgEmailFormatValid &&
    orgEmailOtp.available &&
    (!requireSchoolEmailVerification || orgEmailOtp.verified);
  const orgMottoTrimmed = motto.trim();
  const orgMottoValid = orgMottoTrimmed.length >= 1 && orgMottoTrimmed.length <= 160;
  const orgVisionTrimmed = vision.trim();
  const orgVisionValid = orgVisionTrimmed.length >= 1 && orgVisionTrimmed.length <= 500;
  const orgMissionTrimmed = mission.trim();
  const orgMissionValid = orgMissionTrimmed.length >= 1 && orgMissionTrimmed.length <= 500;
  const orgSubCounties = useMemo(() => getSubCountiesForCounty(county), [county]);
  const step1Valid =
    orgNameValid &&
    orgCodeValid &&
    slugValid &&
    orgMottoValid &&
    orgVisionValid &&
    orgMissionValid &&
    orgCountyValid &&
    orgSubCountyValid &&
    orgPhoneValid &&
    orgEmailValid;

  const [schoolAvailErrors, setSchoolAvailErrors] = useState<
    Record<
      string,
      Partial<
        Record<
          | 'name'
          | 'code'
          | 'phoneNumber'
          | 'email'
          | 'registrationNumber'
          | 'nemisNumber'
          | 'knecCentreNumber',
          string
        >
      >
    >
  >({});

  const orgPhoneNorm = normalizePhoneForComparison(orgPhoneTrimmed);
  const orgEmailLower = orgEmailTrimmed.toLowerCase();

  const normalizeSchoolNameKey = (v: string) => v.trim().replace(/\s+/g, ' ').toLowerCase();
  const normalizeRegKey = (v: string) => v.trim().replace(/\s+/g, ' ').toUpperCase();

  const duplicateSchoolFields = useMemo(() => {
    const countDupes = (values: string[]) => {
      const counts = new Map<string, number>();
      for (const val of values) {
        if (val) counts.set(val, (counts.get(val) ?? 0) + 1);
      }
      const dupes = new Set<string>();
      counts.forEach((count, key) => {
        if (count > 1) dupes.add(key);
      });
      return dupes;
    };

    return {
      names: countDupes(draftSchools.map((d) => normalizeSchoolNameKey(d.name))),
      codes: countDupes(draftSchools.map((d) => d.code.trim().toUpperCase())),
      phones: countDupes(draftSchools.map((d) => normalizePhoneForComparison(d.phoneNumber))),
      emails: countDupes(draftSchools.map((d) => d.email.trim().toLowerCase())),
      regNumbers: countDupes(draftSchools.map((d) => normalizeRegKey(d.registrationNumber))),
      nemis: countDupes(draftSchools.map((d) => normalizeRegKey(d.nemisNumber))),
      knec: countDupes(draftSchools.map((d) => normalizeRegKey(d.knecCentreNumber))),
    };
  }, [draftSchools]);

  const validateSchoolRow = (d: DraftSchool): SchoolFieldErrors => {
    const name = d.name.trim();
    const nameKey = normalizeSchoolNameKey(name);
    const code = d.code.trim().toUpperCase();
    const countyVal = d.county.trim();
    const subCountyVal = d.subCounty.trim();
    const locationVal = d.location.trim();
    const landmarkVal = d.nearestLandmark.trim();
    const phoneVal = d.phoneNumber.trim();
    const email = d.email.trim();
    const website = d.website.trim();
    const regNo = d.registrationNumber.trim();
    const regKey = normalizeRegKey(regNo);
    const nemis = d.nemisNumber.trim();
    const nemisKey = normalizeRegKey(nemis);
    const knec = d.knecCentreNumber.trim();
    const knecKey = normalizeRegKey(knec);
    const yearRaw = d.establishedYear.trim();
    const currentYear = new Date().getFullYear();
    const errors: SchoolFieldErrors = {};

    const avail = schoolAvailErrors[d.key] ?? {};
    if (name.length < 2) {
      errors.name = 'Enter at least 2 characters.';
    } else if (duplicateSchoolFields.names.has(nameKey)) {
      errors.name = `Duplicate school name "${name}" in this organization.`;
    } else if (avail.name) {
      errors.name = avail.name;
    }
    if (code.length < 2) {
      errors.code = 'Enter at least 2 characters.';
    } else if (!CODE_REGEX.test(code)) {
      errors.code = 'Use letters, numbers, hyphens, or underscores.';
    } else if (duplicateSchoolFields.codes.has(code)) {
      errors.code = `Duplicate code "${code}" in this organization.`;
    } else if (avail.code) {
      errors.code = avail.code;
    }
    const mottoVal = d.motto.trim();
    if (!mottoVal) {
      errors.motto = 'School motto is required.';
    } else if (mottoVal.length > 160) {
      errors.motto = 'Motto must be 160 characters or fewer.';
    }
    const visionVal = d.vision.trim();
    if (!visionVal) {
      errors.vision = 'School vision is required.';
    } else if (visionVal.length > 500) {
      errors.vision = 'Vision must be 500 characters or fewer.';
    }
    const missionVal = d.mission.trim();
    if (!missionVal) {
      errors.mission = 'School mission is required.';
    } else if (missionVal.length > 500) {
      errors.mission = 'Mission must be 500 characters or fewer.';
    }
    if (d.defaultCampusName.trim().length === 1) {
      errors.campus = 'Use at least 2 characters or leave blank.';
    }
    if (countyVal.length < 2) {
      errors.county = 'Select a county.';
    }
    if (subCountyVal.length < 2) {
      errors.subCounty = 'Select a sub-county.';
    }
    if (locationVal.length < 2) {
      errors.location = 'Enter the area or town.';
    }
    if (landmarkVal.length < 2) {
      errors.nearestLandmark = 'Enter the nearest landmark.';
    }
    const latRaw = d.latitude.trim();
    const lngRaw = d.longitude.trim();
    const latNum = latRaw ? Number(latRaw) : NaN;
    const lngNum = lngRaw ? Number(lngRaw) : NaN;
    if (!latRaw) {
      errors.latitude = 'Latitude is required.';
    } else if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90) {
      errors.latitude = 'Enter a valid latitude (-90 to 90).';
    }
    if (!lngRaw) {
      errors.longitude = 'Longitude is required.';
    } else if (!Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) {
      errors.longitude = 'Enter a valid longitude (-180 to 180).';
    }
    const isAdditionalSchool = draftSchools[0]?.key !== d.key;
    const schoolPhoneNorm = normalizePhoneForComparison(phoneVal);
    if (!isValidPhoneNumber(phoneVal)) {
      errors.phoneNumber = 'Enter a valid phone number (at least 7 digits).';
    } else if (isAdditionalSchool && orgPhoneNorm && schoolPhoneNorm === orgPhoneNorm) {
      errors.phoneNumber =
        'Only the initial school in this organization can use the organization phone number. Use a unique phone number for additional schools.';
    } else if (duplicateSchoolFields.phones.has(schoolPhoneNorm)) {
      errors.phoneNumber = 'Duplicate school phone number in this organization.';
    } else if (avail.phoneNumber) {
      errors.phoneNumber = avail.phoneNumber;
    } else if (requireSchoolPhoneVerification && (!d.phoneVerified || !d.phoneVerificationToken)) {
      errors.phoneNumber = 'Verify this phone number using the OTP code.';
    }
    if (!email) {
      errors.email = 'School email is required.';
    } else if (!EMAIL_REGEX.test(email)) {
      errors.email = 'Enter a valid email address.';
    } else if (isAdditionalSchool && orgEmailLower && email.toLowerCase() === orgEmailLower) {
      errors.email =
        'Only the initial school in this organization can use the organization email address. Use a unique email for additional schools.';
    } else if (duplicateSchoolFields.emails.has(email.toLowerCase())) {
      errors.email = 'Duplicate school email address in this organization.';
    } else if (avail.email) {
      errors.email = avail.email;
    } else if (requireSchoolEmailVerification && (!d.emailVerified || !d.emailVerificationToken)) {
      errors.email = 'Verify this school email using the OTP sent to it.';
    }
    if (website && !/^https?:\/\/.+/i.test(website)) {
      errors.website = 'Start with http:// or https://';
    }
    if (regNo.length < 2) {
      errors.registrationNumber = 'Registration / MoE number is required.';
    } else if (duplicateSchoolFields.regNumbers.has(regKey)) {
      errors.registrationNumber = `Duplicate registration number "${regNo}" in this organization.`;
    } else if (avail.registrationNumber) {
      errors.registrationNumber = avail.registrationNumber;
    }
    if (nemis && !REG_CODE_REGEX.test(nemis)) {
      errors.nemisNumber = 'Use letters, numbers, slashes, or hyphens.';
    } else if (nemis && duplicateSchoolFields.nemis.has(nemisKey)) {
      errors.nemisNumber = `Duplicate NEMIS number "${nemis.toUpperCase()}" in this organization.`;
    } else if (nemis && avail.nemisNumber) {
      errors.nemisNumber = avail.nemisNumber;
    }
    if (knec && !REG_CODE_REGEX.test(knec)) {
      errors.knecCentreNumber = 'Use letters, numbers, slashes, or hyphens.';
    } else if (knec && duplicateSchoolFields.knec.has(knecKey)) {
      errors.knecCentreNumber = `Duplicate KNEC centre number "${knec.toUpperCase()}" in this organization.`;
    } else if (knec && avail.knecCentreNumber) {
      errors.knecCentreNumber = avail.knecCentreNumber;
    }
    if (yearRaw) {
      const parsed = Number(yearRaw);
      if (!/^\d{4}$/.test(yearRaw) || parsed < 1800 || parsed > currentYear) {
        errors.establishedYear = `Enter a year between 1800 and ${currentYear}.`;
      }
    }
    return errors;
  };

  const getMissingRequiredDocs = (d: DraftSchool): SchoolDocumentType[] =>
    REQUIRED_SCHOOL_DOC_TYPES.filter((t) => !d.documents[t]);

  const toggleSchoolSection = (
    key: string,
    section: 'location' | 'contact' | 'regulatory'
  ) => {
    setSchoolSections((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        [section]: !(prev[key]?.[section] ?? true),
      },
    }));
  };

  const handleStructureChange = (next: OrganizationSchoolStructure) => {
    setStructure(next);
    if (next === 'SINGLE' && draftSchools.length > 1) {
      setDraftSchools([draftSchools[0]]);
      setExpandedSchoolKey(draftSchools[0].key);
    } else if (draftSchools.length === 0) {
      const fresh = makeDraftSchool();
      setDraftSchools([fresh]);
      setExpandedSchoolKey(fresh.key);
    }
  };

  const handleUpdateDraft = (key: string, patch: Partial<DraftSchool>) => {
    setDraftSchools((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row;
        const next = { ...row, ...patch };
        if (patch.name !== undefined && !row.codeTouched && patch.code === undefined) {
          next.code = suggestSchoolCode(patch.name);
        }
        if (patch.county !== undefined && patch.county !== row.county) {
          const validSubs = getSubCountiesForCounty(patch.county);
          if (!validSubs.includes(next.subCounty)) {
            next.subCounty = '';
          }
        }
        if (
          patch.phoneNumber !== undefined &&
          normalizePhoneForComparison(patch.phoneNumber) !==
            normalizePhoneForComparison(row.phoneNumber)
        ) {
          next.phoneChecking = false;
          next.phoneVerified = false;
          next.phoneVerificationToken = null;
          next.phoneOtpSent = false;
          next.phoneOtp = '';
          next.phoneOtpError = null;
          next.phoneOtpResendAt = null;
          next.phoneOtpPreview = null;
        }
        if (
          patch.email !== undefined &&
          patch.email.trim().toLowerCase() !== row.email.trim().toLowerCase()
        ) {
          next.emailChecking = false;
          next.emailVerified = false;
          next.emailVerificationToken = null;
          next.emailOtpSent = false;
          next.emailOtp = '';
          next.emailOtpError = null;
          next.emailOtpResendAt = null;
          next.emailOtpPreview = null;
        }
        return next;
      })
    );
    if (
      patch.name !== undefined ||
      patch.code !== undefined ||
      patch.phoneNumber !== undefined ||
      patch.email !== undefined ||
      patch.registrationNumber !== undefined ||
      patch.nemisNumber !== undefined ||
      patch.knecCentreNumber !== undefined
    ) {
      const targetRow = draftSchools.find((r) => r.key === key);
      const autoCodeUpdated =
        patch.name !== undefined && targetRow && !targetRow.codeTouched && patch.code === undefined;
      setSchoolAvailErrors((prev) => {
        const current = prev[key];
        if (!current) return prev;
        const nextRow = { ...current };
        if (patch.name !== undefined) delete nextRow.name;
        if (patch.code !== undefined || autoCodeUpdated) delete nextRow.code;
        if (patch.phoneNumber !== undefined) delete nextRow.phoneNumber;
        if (patch.email !== undefined) delete nextRow.email;
        if (patch.registrationNumber !== undefined) delete nextRow.registrationNumber;
        if (patch.nemisNumber !== undefined) delete nextRow.nemisNumber;
        if (patch.knecCentreNumber !== undefined) delete nextRow.knecCentreNumber;
        if (Object.keys(nextRow).length === 0) {
          const copy = { ...prev };
          delete copy[key];
          return copy;
        }
        return { ...prev, [key]: nextRow };
      });
    }
    if (stepError) setStepError(null);
  };

  const hasActiveOtpCooldown = draftSchools.some(
    (d) =>
      (typeof d.emailOtpResendAt === 'number' && d.emailOtpResendAt > otpNow) ||
      (typeof d.phoneOtpResendAt === 'number' && d.phoneOtpResendAt > otpNow)
  );

  useEffect(() => {
    if (!hasActiveOtpCooldown) return;
    const timer = window.setInterval(() => {
      setOtpNow(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveOtpCooldown]);

  const handleSendSchoolEmailOtp = async (key: string) => {
    const targetIdx = draftSchools.findIndex((d) => d.key === key);
    const target = targetIdx >= 0 ? draftSchools[targetIdx] : undefined;
    if (!target || target.emailOtpSending || target.emailChecking) return;
    const normalizedEmail = target.email.trim().toLowerCase();
    if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
      handleUpdateDraft(key, { emailOtpError: 'Enter a valid school email address first.' });
      return;
    }

    if (!target.emailOtpSent) {
      if (targetIdx > 0 && orgEmailLower && normalizedEmail === orgEmailLower) {
        setSchoolAvailErrors((prev) => ({
          ...prev,
          [key]: {
            ...(prev[key] ?? {}),
            email:
              'Only the initial school in this organization can use the organization email address. Use a unique email for additional schools.',
          },
        }));
        return;
      }
      const dupOther = draftSchools.some(
        (d) => d.key !== key && d.email.trim().toLowerCase() === normalizedEmail
      );
      if (dupOther) {
        setSchoolAvailErrors((prev) => ({
          ...prev,
          [key]: {
            ...(prev[key] ?? {}),
            email: 'This email address is already used by another school in this form.',
          },
        }));
        return;
      }

      handleUpdateDraft(key, { emailChecking: true, emailOtpError: null });
      setSchoolAvailErrors((prev) => {
        if (!prev[key]?.email) return prev;
        const nextRow = { ...prev[key] };
        delete nextRow.email;
        return { ...prev, [key]: nextRow };
      });
      try {
        const checkRes = await checkFieldAvailability({
          field: 'schoolEmail',
          value: normalizedEmail,
        });
        if (!checkRes.available) {
          handleUpdateDraft(key, { emailChecking: false });
          setSchoolAvailErrors((prev) => ({
            ...prev,
            [key]: {
              ...(prev[key] ?? {}),
              email: checkRes.message ?? 'This email address is already registered.',
            },
          }));
          return;
        }
        if (checkRes.verified && checkRes.verificationToken) {
          handleUpdateDraft(key, {
            emailChecking: false,
            emailVerified: true,
            emailVerificationToken: checkRes.verificationToken,
            emailOtpSent: false,
            emailOtp: '',
            emailOtpError: null,
            emailOtpResendAt: null,
            emailOtpPreview: null,
          });
          notify('success', 'This email address is already verified.');
          return;
        }
        handleUpdateDraft(key, { emailChecking: false });
      } catch (err) {
        handleUpdateDraft(key, {
          emailChecking: false,
          emailOtpError:
            err instanceof Error
              ? err.message
              : 'Unable to check email availability. Please try again.',
        });
        return;
      }
    }

    handleUpdateDraft(key, { emailOtpSending: true, emailOtpError: null });
    try {
      const res = await apiFetch<{
        sent: boolean;
        email: string;
        expiresInMinutes: number;
        resendCooldownSeconds: number;
        emailDeliveryConfigured: boolean;
        previewOtp?: string;
      }>('/schools/email-verification/send', {
        method: 'POST',
        body: JSON.stringify({
          email: normalizedEmail,
          ...(target.name.trim() ? { schoolName: target.name.trim() } : {}),
        }),
      });
      const resendAt = Date.now() + (res.resendCooldownSeconds || 30) * 1000;
      setOtpNow(Date.now());
      handleUpdateDraft(key, {
        emailOtpSent: true,
        emailOtp: '',
        emailOtpSending: false,
        emailOtpError: null,
        emailOtpResendAt: resendAt,
        emailOtpPreview: res.previewOtp ?? null,
      });
      notify(
        'success',
        res.emailDeliveryConfigured
          ? `Verification code sent to ${res.email}.`
          : 'Verification code generated. Enter it below to verify.'
      );
    } catch (err) {
      handleUpdateDraft(key, {
        emailOtpSending: false,
        emailOtpError:
          err instanceof Error ? err.message : 'Unable to send verification code.',
      });
    }
  };

  const handleConfirmSchoolEmailOtp = async (key: string) => {
    const target = draftSchools.find((d) => d.key === key);
    if (!target || target.emailOtpVerifying) return;
    const normalizedEmail = target.email.trim().toLowerCase();
    const code = target.emailOtp.replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6) {
      handleUpdateDraft(key, { emailOtpError: 'Enter the 6-digit verification code.' });
      return;
    }

    handleUpdateDraft(key, { emailOtpVerifying: true, emailOtpError: null });
    try {
      const res = await apiFetch<{
        verified: boolean;
        email: string;
        verifiedAt: string;
        verificationToken: string;
      }>('/schools/email-verification/confirm', {
        method: 'POST',
        body: JSON.stringify({
          email: normalizedEmail,
          otp: code,
        }),
      });
      handleUpdateDraft(key, {
        emailVerified: true,
        emailVerificationToken: res.verificationToken,
        emailOtpSent: false,
        emailOtp: '',
        emailOtpVerifying: false,
        emailOtpError: null,
        emailOtpResendAt: null,
        emailOtpPreview: null,
      });
      notify('success', `School email "${res.email}" verified.`);
    } catch (err) {
      handleUpdateDraft(key, {
        emailOtpVerifying: false,
        emailOtpError:
          err instanceof Error ? err.message : 'Unable to verify code. Please try again.',
      });
    }
  };

  const handleSendSchoolPhoneOtp = async (key: string) => {
    const targetIdx = draftSchools.findIndex((d) => d.key === key);
    const target = targetIdx >= 0 ? draftSchools[targetIdx] : undefined;
    if (!target || target.phoneOtpSending || target.phoneChecking) return;
    const rawPhone = target.phoneNumber.trim();
    if (!isValidPhoneNumber(rawPhone)) {
      handleUpdateDraft(key, { phoneOtpError: 'Enter a valid phone number first.' });
      return;
    }

    if (!target.phoneOtpSent) {
      const phoneNorm = normalizePhoneForComparison(rawPhone);
      if (targetIdx > 0 && orgPhoneNorm && phoneNorm === orgPhoneNorm) {
        setSchoolAvailErrors((prev) => ({
          ...prev,
          [key]: {
            ...(prev[key] ?? {}),
            phoneNumber:
              'Only the initial school in this organization can use the organization phone number. Use a unique phone number for additional schools.',
          },
        }));
        return;
      }
      const dupOther = draftSchools.some(
        (d) => d.key !== key && normalizePhoneForComparison(d.phoneNumber) === phoneNorm
      );
      if (dupOther) {
        setSchoolAvailErrors((prev) => ({
          ...prev,
          [key]: {
            ...(prev[key] ?? {}),
            phoneNumber: 'This phone number is already used by another school in this form.',
          },
        }));
        return;
      }

      handleUpdateDraft(key, { phoneChecking: true, phoneOtpError: null });
      setSchoolAvailErrors((prev) => {
        if (!prev[key]?.phoneNumber) return prev;
        const nextRow = { ...prev[key] };
        delete nextRow.phoneNumber;
        return { ...prev, [key]: nextRow };
      });
      try {
        const checkRes = await checkFieldAvailability({
          field: 'schoolPhone',
          value: rawPhone,
        });
        if (!checkRes.available) {
          handleUpdateDraft(key, { phoneChecking: false });
          setSchoolAvailErrors((prev) => ({
            ...prev,
            [key]: {
              ...(prev[key] ?? {}),
              phoneNumber: checkRes.message ?? 'This phone number is already registered.',
            },
          }));
          return;
        }
        if (checkRes.verified && checkRes.verificationToken) {
          handleUpdateDraft(key, {
            phoneChecking: false,
            phoneVerified: true,
            phoneVerificationToken: checkRes.verificationToken,
            phoneOtpSent: false,
            phoneOtp: '',
            phoneOtpError: null,
            phoneOtpResendAt: null,
            phoneOtpPreview: null,
          });
          notify('success', 'This phone number is already verified.');
          return;
        }
        handleUpdateDraft(key, { phoneChecking: false });
      } catch (err) {
        handleUpdateDraft(key, {
          phoneChecking: false,
          phoneOtpError:
            err instanceof Error
              ? err.message
              : 'Unable to check phone availability. Please try again.',
        });
        return;
      }
    }

    handleUpdateDraft(key, { phoneOtpSending: true, phoneOtpError: null });
    try {
      const res = await apiFetch<{
        sent: boolean;
        phoneNumber: string;
        expiresInMinutes: number;
        resendCooldownSeconds: number;
        smsDeliveryConfigured: boolean;
        previewOtp?: string;
      }>('/schools/phone-verification/send', {
        method: 'POST',
        body: JSON.stringify({
          phoneNumber: rawPhone,
          ...(target.name.trim() ? { schoolName: target.name.trim() } : {}),
        }),
      });
      const resendAt = Date.now() + (res.resendCooldownSeconds || 30) * 1000;
      setOtpNow(Date.now());
      handleUpdateDraft(key, {
        phoneOtpSent: true,
        phoneOtp: '',
        phoneOtpSending: false,
        phoneOtpError: null,
        phoneOtpResendAt: resendAt,
        phoneOtpPreview: res.previewOtp ?? null,
      });
      notify(
        'success',
        res.smsDeliveryConfigured
          ? `Verification code sent to ${res.phoneNumber}.`
          : 'Verification code generated. Enter it below to verify.'
      );
    } catch (err) {
      handleUpdateDraft(key, {
        phoneOtpSending: false,
        phoneOtpError:
          err instanceof Error ? err.message : 'Unable to send verification code.',
      });
    }
  };

  const handleConfirmSchoolPhoneOtp = async (key: string) => {
    const target = draftSchools.find((d) => d.key === key);
    if (!target || target.phoneOtpVerifying) return;
    const rawPhone = target.phoneNumber.trim();
    const code = target.phoneOtp.replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6) {
      handleUpdateDraft(key, { phoneOtpError: 'Enter the 6-digit verification code.' });
      return;
    }

    handleUpdateDraft(key, { phoneOtpVerifying: true, phoneOtpError: null });
    try {
      const res = await apiFetch<{
        verified: boolean;
        phoneNumber: string;
        verifiedAt: string;
        verificationToken: string;
      }>('/schools/phone-verification/confirm', {
        method: 'POST',
        body: JSON.stringify({
          phoneNumber: rawPhone,
          otp: code,
        }),
      });
      handleUpdateDraft(key, {
        phoneVerified: true,
        phoneVerificationToken: res.verificationToken,
        phoneOtpSent: false,
        phoneOtp: '',
        phoneOtpVerifying: false,
        phoneOtpError: null,
        phoneOtpResendAt: null,
        phoneOtpPreview: null,
      });
      notify('success', `Phone number "${res.phoneNumber}" verified.`);
    } catch (err) {
      handleUpdateDraft(key, {
        phoneOtpVerifying: false,
        phoneOtpError:
          err instanceof Error ? err.message : 'Unable to verify code. Please try again.',
      });
    }
  };

  const handleAddDraft = () => {
    if (draftSchools.length >= 20) return;
    const fresh = makeDraftSchool();
    setDraftSchools((prev) => [...prev, fresh]);
    setExpandedSchoolKey(fresh.key);
  };

  const handleRemoveDraft = (key: string) => {
    setDraftSchools((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((row) => row.key !== key);
      if (expandedSchoolKey === key) {
        setExpandedSchoolKey(next[0]?.key ?? '');
      }
      return next;
    });
  };

  const handleUseOrgName = (key: string) => {
    if (!orgNameTrimmed) return;
    handleUpdateDraft(key, {
      name: orgNameTrimmed,
      code: suggestSchoolCode(orgNameTrimmed),
      codeTouched: false,
    });
  };

  const handleCopyOrgDetails = (key: string) => {
    const isInitialSchool = draftSchools[0]?.key === key;
    handleUpdateDraft(key, {
      ...(county ? { county } : {}),
      ...(subCounty ? { subCounty } : {}),
      ...(poAddress.trim() ? { poAddress: poAddress.trim() } : {}),
      ...(isInitialSchool && phoneNumber.trim()
        ? {
            phoneNumber: phoneNumber.trim(),
            ...(orgPhoneOtp.verified && orgPhoneOtp.verificationToken
              ? {
                  phoneVerified: true,
                  phoneVerificationToken: orgPhoneOtp.verificationToken,
                  phoneOtpSent: false,
                  phoneOtp: '',
                  phoneOtpError: null,
                }
              : {}),
          }
        : {}),
      ...(isInitialSchool && orgEmailTrimmed
        ? {
            email: orgEmailTrimmed,
            ...(orgEmailOtp.verified && orgEmailOtp.verificationToken
              ? {
                  emailVerified: true,
                  emailVerificationToken: orgEmailOtp.verificationToken,
                  emailOtpSent: false,
                  emailOtp: '',
                  emailOtpError: null,
                }
              : {}),
          }
        : {}),
    });
    setSchoolSections((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        location: Boolean(county || subCounty) || prev[key]?.location,
        contact:
          Boolean(
            poAddress.trim() ||
              (isInitialSchool && (phoneNumber.trim() || orgEmailTrimmed))
          ) || prev[key]?.contact,
      },
    }));
    notify(
      'success',
      isInitialSchool
        ? 'Copied organization location and contact details.'
        : 'Copied organization location and address. Additional schools need a unique phone and email.'
    );
  };

  const handleCaptureLocation = (key: string) => {
    if (!navigator.geolocation) {
      handleUpdateDraft(key, {
        locationError: 'Location services are not supported in this browser.',
      });
      return;
    }
    handleUpdateDraft(key, { locating: true, locationError: null });
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = Number(position.coords.latitude.toFixed(6));
        const lng = Number(position.coords.longitude.toFixed(6));
        handleUpdateDraft(key, {
          latitude: lat.toFixed(6),
          longitude: lng.toFixed(6),
          locating: false,
          locationError: null,
        });
      },
      (err) => {
        const message =
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied. Allow location access to capture coordinates.'
            : err.code === err.TIMEOUT
              ? 'Timed out while fetching location. Please try again.'
              : 'Unable to determine your current location.';
        handleUpdateDraft(key, { locating: false, locationError: message });
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const handleLogoFile = async (file: File | undefined) => {
    if (!file) return;
    setLogoError(null);
    setLogoProcessing(true);
    try {
      const normalized = await readAndNormalizeLogo(file);
      if (normalized.length > 1_500_000) {
        throw new Error('Processed logo is still too large. Please try a smaller image.');
      }
      setLogoUrl(normalized);
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Unable to load logo image.');
    } finally {
      setLogoProcessing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSchoolDocFile = async (
    schoolKey: string,
    docType: SchoolDocumentType,
    file: File | undefined
  ) => {
    if (!file) return;
    const slotKey = `${schoolKey}:${docType}`;
    setDocErrors((prev) => {
      const next = { ...prev };
      delete next[slotKey];
      return next;
    });
    setDocProcessingKey(slotKey);
    try {
      const doc = await readSchoolDocumentFile(file, docType);
      setDraftSchools((prev) =>
        prev.map((row) =>
          row.key === schoolKey
            ? { ...row, documents: { ...row.documents, [docType]: doc } }
            : row
        )
      );
      if (stepError) setStepError(null);
    } catch (err) {
      setDocErrors((prev) => ({
        ...prev,
        [slotKey]: err instanceof Error ? err.message : 'Unable to upload document.',
      }));
    } finally {
      setDocProcessingKey(null);
      const el = docInputRefs.current[slotKey];
      if (el) el.value = '';
    }
  };

  const handleRemoveSchoolDoc = (schoolKey: string, docType: SchoolDocumentType) => {
    const slotKey = `${schoolKey}:${docType}`;
    setDraftSchools((prev) =>
      prev.map((row) => {
        if (row.key !== schoolKey) return row;
        const nextDocs = { ...row.documents };
        delete nextDocs[docType];
        return { ...row, documents: nextDocs };
      })
    );
    setDocErrors((prev) => {
      const next = { ...prev };
      delete next[slotKey];
      return next;
    });
  };

  const handleOrgDocFile = async (docType: OrganizationDocumentType, file: File | undefined) => {
    if (!file) return;
    setOrgDocErrors((prev) => {
      const next = { ...prev };
      delete next[docType];
      return next;
    });
    setOrgDocProcessingType(docType);
    try {
      const doc = await readOrgDocumentFile(file, docType);
      setOrgDocuments((prev) => ({ ...prev, [docType]: doc }));
      if (stepError) setStepError(null);
    } catch (err) {
      setOrgDocErrors((prev) => ({
        ...prev,
        [docType]: err instanceof Error ? err.message : 'Unable to upload document.',
      }));
    } finally {
      setOrgDocProcessingType(null);
      const el = orgDocInputRefs.current[docType];
      if (el) el.value = '';
    }
  };

  const handleRemoveOrgDoc = (docType: OrganizationDocumentType) => {
    setOrgDocuments((prev) => {
      const next = { ...prev };
      delete next[docType];
      return next;
    });
    setOrgDocErrors((prev) => {
      const next = { ...prev };
      delete next[docType];
      return next;
    });
  };

  const validateAndOpenStep2Errors = (): boolean => {
    setShowStep2Errors(true);
    let firstErrorSchoolKey: string | null = null;
    const sectionsToOpen: Record<
      string,
      { location?: boolean; contact?: boolean; regulatory?: boolean }
    > = {};

    for (const d of draftSchools) {
      const errs = validateSchoolRow(d);
      if (Object.keys(errs).length > 0) {
        if (!firstErrorSchoolKey) firstErrorSchoolKey = d.key;
        if (
          errs.county ||
          errs.subCounty ||
          errs.location ||
          errs.nearestLandmark ||
          errs.latitude ||
          errs.longitude
        ) {
          sectionsToOpen[d.key] = { ...sectionsToOpen[d.key], location: true };
        }
        if (errs.phoneNumber || errs.email || errs.website) {
          sectionsToOpen[d.key] = { ...sectionsToOpen[d.key], contact: true };
        }
        if (errs.registrationNumber || errs.nemisNumber || errs.knecCentreNumber || errs.establishedYear) {
          sectionsToOpen[d.key] = { ...sectionsToOpen[d.key], regulatory: true };
        }
      }
    }

    if (firstErrorSchoolKey) {
      setExpandedSchoolKey(firstErrorSchoolKey);
      setSchoolSections((prev) => {
        const next = { ...prev };
        for (const [k, patch] of Object.entries(sectionsToOpen)) {
          next[k] = { ...next[k], ...patch };
        }
        return next;
      });
      setStep(2);
      setStepError('Complete all required school fields before continuing.');
      return false;
    }
    return true;
  };

  const handleGoToStep2 = async () => {
    if (step1Checking) return;
    setStep1Touched({
      name: true,
      code: true,
      slug: true,
      motto: true,
      vision: true,
      mission: true,
      county: true,
      subCounty: true,
      phone: true,
      email: true,
    });
    if (orgNameTrimmed.length < 2) {
      setStepError('Enter an organization name (at least 2 characters).');
      return;
    }
    if (
      orgCodeTrimmed.length < 2 ||
      orgCodeTrimmed.length > 24 ||
      !CODE_REGEX.test(orgCodeTrimmed)
    ) {
      setStepError('Enter an organization code (2–24 letters, numbers, hyphens, or underscores).');
      return;
    }
    if (effectiveSlug.length > 0 && (effectiveSlug.length < 2 || !SLUG_REGEX.test(effectiveSlug))) {
      setStepError('Slug must be at least 2 characters and use lowercase letters, numbers, and hyphens.');
      return;
    }
    if (!orgMottoTrimmed) {
      setStepError('Enter the organization motto.');
      return;
    }
    if (!orgVisionTrimmed) {
      setStepError('Enter the organization vision.');
      return;
    }
    if (!orgMissionTrimmed) {
      setStepError('Enter the organization mission.');
      return;
    }
    if (!orgCountyValid) {
      setStepError('Select the organization county.');
      return;
    }
    if (!orgSubCountyValid) {
      setStepError('Select the organization sub-county.');
      return;
    }
    if (!orgPhoneFormatValid) {
      setStepError('Enter a valid organization phone number (at least 7 digits).');
      return;
    }
    if (!orgPhoneOtp.available) {
      setStepError(orgPhoneOtp.availabilityError ?? 'This phone number is already registered.');
      return;
    }
    if (requireSchoolPhoneVerification && !orgPhoneOtp.verified) {
      setStepError('Verify the organization phone number using the OTP code before continuing.');
      return;
    }
    if (!orgEmailFormatValid) {
      setStepError('Enter a valid organization email address.');
      return;
    }
    if (!orgEmailOtp.available) {
      setStepError(orgEmailOtp.availabilityError ?? 'This email address is already registered.');
      return;
    }
    if (requireSchoolEmailVerification && !orgEmailOtp.verified) {
      setStepError('Verify the organization email address using the OTP code before continuing.');
      return;
    }

    setStep1Checking(true);
    setStepError(null);
    try {
      const [nameRes, codeRes, slugRes] = await Promise.all([
        checkFieldAvailability({ field: 'orgName', value: orgNameTrimmed }),
        checkFieldAvailability({ field: 'orgCode', value: orgCodeTrimmed }),
        effectiveSlug
          ? checkFieldAvailability({ field: 'orgSlug', value: effectiveSlug })
          : Promise.resolve(null),
      ]);
      setOrgNameAvail({
        available: nameRes.available,
        message: nameRes.available
          ? null
          : (nameRes.message ?? 'This organization name is already registered.'),
      });
      setOrgCodeAvail({
        available: codeRes.available,
        message: codeRes.available
          ? null
          : (codeRes.message ?? 'This organization code is already in use.'),
      });
      setOrgSlugAvail({
        available: slugRes ? slugRes.available : true,
        message:
          slugRes && !slugRes.available
            ? (slugRes.message ?? 'This workspace URL is already taken.')
            : null,
      });

      if (!nameRes.available) {
        setStepError(nameRes.message ?? 'This organization name is already registered.');
        return;
      }
      if (!codeRes.available) {
        setStepError(codeRes.message ?? 'This organization code is already in use.');
        return;
      }
      if (slugRes && !slugRes.available) {
        setStepError(slugRes.message ?? 'This workspace URL is already taken.');
        return;
      }
    } catch (err) {
      setStepError(
        err instanceof Error
          ? err.message
          : 'Unable to check organization availability. Please try again.'
      );
      return;
    } finally {
      setStep1Checking(false);
    }

    setStepError(null);
    setStep(2);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const checkStep2Availability = async (): Promise<boolean> => {
    const checks: Array<{
      key: string;
      field:
        | 'name'
        | 'code'
        | 'phoneNumber'
        | 'email'
        | 'registrationNumber'
        | 'nemisNumber'
        | 'knecCentreNumber';
      apiField:
        | 'schoolName'
        | 'schoolCode'
        | 'schoolPhone'
        | 'schoolEmail'
        | 'registrationNumber'
        | 'nemisNumber'
        | 'knecCentreNumber';
      value: string;
    }> = [];

    for (const d of draftSchools) {
      const sName = d.name.trim();
      if (sName.length >= 2) {
        checks.push({ key: d.key, field: 'name', apiField: 'schoolName', value: sName });
      }
      const sCode = d.code.trim().toUpperCase();
      if (sCode.length >= 2 && CODE_REGEX.test(sCode)) {
        checks.push({ key: d.key, field: 'code', apiField: 'schoolCode', value: sCode });
      }
      const sPhone = d.phoneNumber.trim();
      if (isValidPhoneNumber(sPhone)) {
        checks.push({ key: d.key, field: 'phoneNumber', apiField: 'schoolPhone', value: sPhone });
      }
      const sEmail = d.email.trim().toLowerCase();
      if (sEmail && EMAIL_REGEX.test(sEmail)) {
        checks.push({ key: d.key, field: 'email', apiField: 'schoolEmail', value: sEmail });
      }
      const sReg = d.registrationNumber.trim();
      if (sReg.length >= 2) {
        checks.push({
          key: d.key,
          field: 'registrationNumber',
          apiField: 'registrationNumber',
          value: sReg,
        });
      }
      const sNemis = d.nemisNumber.trim().toUpperCase();
      if (sNemis.length >= 2 && REG_CODE_REGEX.test(sNemis)) {
        checks.push({
          key: d.key,
          field: 'nemisNumber',
          apiField: 'nemisNumber',
          value: sNemis,
        });
      }
      const sKnec = d.knecCentreNumber.trim().toUpperCase();
      if (sKnec.length >= 2 && REG_CODE_REGEX.test(sKnec)) {
        checks.push({
          key: d.key,
          field: 'knecCentreNumber',
          apiField: 'knecCentreNumber',
          value: sKnec,
        });
      }
    }

    if (checks.length === 0) return true;

    setStep2Checking(true);
    try {
      const results = await Promise.all(
        checks.map(async (c) => ({
          ...c,
          res: await checkFieldAvailability({ field: c.apiField, value: c.value }),
        }))
      );

      const nextErrors: typeof schoolAvailErrors = {};
      const sectionsToOpen: Record<
        string,
        { location?: boolean; contact?: boolean; regulatory?: boolean }
      > = {};
      let firstErrorSchoolKey: string | null = null;
      let firstErrorMessage: string | null = null;

      for (const item of results) {
        if (item.res.available) continue;
        const msg = item.res.message ?? 'This value is already registered.';
        nextErrors[item.key] = {
          ...(nextErrors[item.key] ?? {}),
          [item.field]: msg,
        };
        if (!firstErrorSchoolKey) {
          firstErrorSchoolKey = item.key;
          firstErrorMessage = msg;
        }
        if (item.field === 'phoneNumber' || item.field === 'email') {
          sectionsToOpen[item.key] = { ...sectionsToOpen[item.key], contact: true };
        }
        if (
          item.field === 'registrationNumber' ||
          item.field === 'nemisNumber' ||
          item.field === 'knecCentreNumber'
        ) {
          sectionsToOpen[item.key] = { ...sectionsToOpen[item.key], regulatory: true };
        }
      }

      setSchoolAvailErrors(nextErrors);

      if (firstErrorSchoolKey) {
        setShowStep2Errors(true);
        setExpandedSchoolKey(firstErrorSchoolKey);
        setSchoolSections((prev) => {
          const next = { ...prev };
          for (const [k, patch] of Object.entries(sectionsToOpen)) {
            next[k] = { ...next[k], ...patch };
          }
          return next;
        });
        setStep(2);
        setStepError(firstErrorMessage ?? 'Resolve duplicate school details before continuing.');
        return false;
      }

      return true;
    } catch (err) {
      setStep(2);
      setStepError(
        err instanceof Error
          ? err.message
          : 'Unable to verify school uniqueness right now. Please try again.'
      );
      return false;
    } finally {
      setStep2Checking(false);
    }
  };

  const handleGoToStep3 = async () => {
    if (step2Checking || submitting) return;
    if (!step1Valid) {
      void handleGoToStep2();
      return;
    }
    if (!setupSchoolsNow) {
      void handleGoToStep4();
      return;
    }
    if (!validateAndOpenStep2Errors()) {
      return;
    }
    const available = await checkStep2Availability();
    if (!available) return;
    setStepError(null);
    setExpandedDocSchoolKey((prev) =>
      draftSchools.some((d) => d.key === prev) ? prev : draftSchools[0]?.key ?? ''
    );
    setStep(3);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleGoToStep4 = async () => {
    if (step2Checking || submitting) return;
    if (!step1Valid) {
      void handleGoToStep2();
      return;
    }
    if (setupSchoolsNow) {
      if (!validateAndOpenStep2Errors()) {
        return;
      }
      const available = await checkStep2Availability();
      if (!available) return;
      setShowStep3Errors(true);
      const firstIncompleteDocSchool = draftSchools.find(
        (d) => getMissingRequiredDocs(d).length > 0
      );
      if (firstIncompleteDocSchool) {
        setExpandedDocSchoolKey(firstIncompleteDocSchool.key);
        setStep(3);
        setStepError(
          'Upload all required documents for each initial school before continuing.'
        );
        return;
      }
    }
    setStepError(null);
    setStep(4);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const missingRequiredOrgDocs = useMemo(
    () => REQUIRED_ORG_DOC_TYPES.filter((t) => !orgDocuments[t]),
    [orgDocuments]
  );
  const uploadedOrgRequiredCount = REQUIRED_ORG_DOC_TYPES.length - missingRequiredOrgDocs.length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step === 1) {
      void handleGoToStep2();
      return;
    }
    if (step === 2) {
      void (setupSchoolsNow ? handleGoToStep3() : handleGoToStep4());
      return;
    }
    if (step === 3) {
      void handleGoToStep4();
      return;
    }

    let schoolsPayload: Array<{
      name: string;
      code: string;
      operatingModel: OperatingModel;
      schoolType: SchoolType;
      motto: string;
      vision: string;
      mission: string;
      defaultCampusName?: string;
      county: string;
      subCounty: string;
      location: string;
      latitude: number;
      longitude: number;
      nearestLandmark: string;
      poAddress?: string;
      phoneNumber: string;
      email: string;
      website?: string;
      registrationNumber: string;
      nemisNumber?: string;
      knecCentreNumber?: string;
      establishedYear?: number;
      documents: DraftSchoolDocument[];
      emailVerificationToken?: string;
      phoneVerificationToken?: string;
    }> = [];

    if (setupSchoolsNow) {
      if (!validateAndOpenStep2Errors()) {
        return;
      }
      const available = await checkStep2Availability();
      if (!available) return;

      setShowStep3Errors(true);
      const firstIncompleteDocSchool = draftSchools.find(
        (d) => getMissingRequiredDocs(d).length > 0
      );
      if (firstIncompleteDocSchool) {
        setExpandedDocSchoolKey(firstIncompleteDocSchool.key);
        setStep(3);
        setStepError(
          'Upload all required documents for each initial school before creating the organization.'
        );
        return;
      }

      schoolsPayload = draftSchools.map((s) => ({
        name: s.name.trim(),
        code: s.code.trim().toUpperCase(),
        operatingModel: s.operatingModel,
        schoolType: s.schoolType,
        motto: s.motto.trim(),
        vision: s.vision.trim(),
        mission: s.mission.trim(),
        ...(s.defaultCampusName.trim() ? { defaultCampusName: s.defaultCampusName.trim() } : {}),
        county: s.county.trim(),
        subCounty: s.subCounty.trim(),
        location: s.location.trim(),
        latitude: Number(Number(s.latitude.trim()).toFixed(6)),
        longitude: Number(Number(s.longitude.trim()).toFixed(6)),
        nearestLandmark: s.nearestLandmark.trim(),
        ...(s.poAddress.trim() ? { poAddress: s.poAddress.trim() } : {}),
        phoneNumber: s.phoneNumber.trim(),
        email: s.email.trim().toLowerCase(),
        ...(s.website.trim() ? { website: s.website.trim() } : {}),
        registrationNumber: s.registrationNumber.trim(),
        ...(s.nemisNumber.trim() ? { nemisNumber: s.nemisNumber.trim().toUpperCase() } : {}),
        ...(s.knecCentreNumber.trim() ? { knecCentreNumber: s.knecCentreNumber.trim().toUpperCase() } : {}),
        ...(s.establishedYear.trim() ? { establishedYear: Number(s.establishedYear.trim()) } : {}),
        documents: Object.values(s.documents).filter((doc): doc is DraftSchoolDocument =>
          Boolean(doc)
        ),
        ...(requireSchoolEmailVerification && s.emailVerificationToken
          ? { emailVerificationToken: s.emailVerificationToken }
          : {}),
        ...(requireSchoolPhoneVerification && s.phoneVerificationToken
          ? { phoneVerificationToken: s.phoneVerificationToken }
          : {}),
      }));
    }

    setShowStep4Errors(true);
    if (missingRequiredOrgDocs.length > 0) {
      setStep(4);
      setStepError(
        'Upload all required organization identity documents before creating the organization.'
      );
      return;
    }

    const orgDocsPayload = Object.values(orgDocuments).filter(
      (doc): doc is DraftOrganizationDocument => Boolean(doc)
    );

    setStepError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<CreateOrganizationResult>('/organizations', {
        method: 'POST',
        body: JSON.stringify({
          name: orgNameTrimmed,
          code: orgCodeTrimmed,
          ...(effectiveSlug ? { slug: effectiveSlug } : {}),
          schoolStructure: structure,
          ...(logoUrl ? { logoUrl } : {}),
          motto: orgMottoTrimmed,
          vision: orgVisionTrimmed,
          mission: orgMissionTrimmed,
          county: county.trim(),
          subCounty: subCounty.trim(),
          ...(poAddress.trim() ? { poAddress: poAddress.trim() } : {}),
          phoneNumber: orgPhoneTrimmed,
          ...(orgEmailTrimmed ? { email: orgEmailTrimmed.toLowerCase() } : {}),
          ...(requireSchoolPhoneVerification && orgPhoneOtp.verificationToken
            ? { phoneVerificationToken: orgPhoneOtp.verificationToken }
            : {}),
          ...(orgEmailTrimmed && requireSchoolEmailVerification && orgEmailOtp.verificationToken
            ? { emailVerificationToken: orgEmailOtp.verificationToken }
            : {}),
          documents: orgDocsPayload,
          initialSchools: schoolsPayload,
        }),
      });
      await refreshContexts(`ORGANIZATION:${res.organization.id}`);
      const countMsg =
        res.schools.length > 0
          ? ` with ${res.schools.length} school${res.schools.length === 1 ? '' : 's'}`
          : '';
      notify('success', `Organization "${res.organization.name}" created${countMsg}.`);
      navigate(isFirstOrgOnboarding ? '/app/dashboard' : '/app/schools', true);
    } catch (err) {
      setStepError(err instanceof Error ? err.message : 'Unable to create organization.');
    } finally {
      setSubmitting(false);
    }
  };

  const previewSchoolCount = setupSchoolsNow ? draftSchools.length : 0;
  const schoolsStepReady =
    !setupSchoolsNow ||
    draftSchools.every((d) => Object.keys(validateSchoolRow(d)).length === 0);
  const documentsStepReady =
    !setupSchoolsNow ||
    draftSchools.every((d) => getMissingRequiredDocs(d).length === 0);
  const orgDocumentsStepReady = missingRequiredOrgDocs.length === 0;

  const showNameError = Boolean(!orgNameAvail.available || (step1Touched.name && !orgNameValid));
  const showCodeError = Boolean(!orgCodeAvail.available || (step1Touched.code && !orgCodeValid));
  const showSlugError = !slugValid;
  const showMottoError = Boolean(step1Touched.motto && !orgMottoValid);
  const showVisionError = Boolean(step1Touched.vision && !orgVisionValid);
  const showMissionError = Boolean(step1Touched.mission && !orgMissionValid);
  const showCountyError = Boolean(step1Touched.county && !orgCountyValid);
  const showSubCountyError = Boolean(step1Touched.subCounty && !orgSubCountyValid);
  const showPhoneError = Boolean(!orgPhoneOtp.available || (step1Touched.phone && !orgPhoneValid));
  const showEmailError = Boolean(!orgEmailOtp.available || (step1Touched.email && !orgEmailValid));

  const pageContent = (
    <div className="max-w-[1280px] mx-auto">
      {/* Intro & Stepper */}
      <header className="mb-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            {isFirstOrgOnboarding && (
              <p className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] mb-1">
                Welcome{user?.fullName ? `, ${user.fullName}` : ''}
                <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                Final setup step
              </p>
            )}
            <h2 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-slate-900 dark:text-slate-100 [text-wrap:balance]">
              {isFirstOrgOnboarding ? 'Create your first organization' : 'New organization'}
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
              Set up your organization identity, choose single or multi-school governance, and optionally provision your initial school(s).
            </p>
          </div>
        </div>

        <nav
          aria-label="Organization setup steps"
          className="mt-5 flex items-center gap-6 border-b border-slate-200 dark:border-slate-800 text-xs overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <button
            type="button"
            aria-current={step === 1 ? 'step' : undefined}
            onClick={() => {
              if (!submitting && !step2Checking) {
                setStepError(null);
                setStep(1);
              }
            }}
            className={`relative flex items-center gap-2 pb-3 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22] after:absolute after:bottom-0 after:inset-x-0 after:h-[2px] after:transition-colors ${
              step === 1
                ? 'after:bg-[#228B22] text-slate-900 dark:text-slate-100 font-semibold'
                : 'after:bg-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-full inline-flex items-center justify-center font-mono text-[11px] tabular-nums transition-colors ${
                step > 1
                  ? 'bg-[#228B22] text-white'
                  : 'bg-[#228B22]/12 text-[#1B6E1B] dark:text-[#4ade80] font-semibold'
              }`}
            >
              {step > 1 ? <Check className="w-3 h-3 stroke-[2.5]" /> : '1'}
            </span>
            <span>Organization details</span>
          </button>

          <button
            type="button"
            aria-current={step === 2 ? 'step' : undefined}
            onClick={() => {
              if (!submitting && !step1Checking && !step2Checking) void handleGoToStep2();
            }}
            className={`relative flex items-center gap-2 pb-3 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22] after:absolute after:bottom-0 after:inset-x-0 after:h-[2px] after:transition-colors ${
              step === 2
                ? 'after:bg-[#228B22] text-slate-900 dark:text-slate-100 font-semibold'
                : step1Valid
                  ? 'after:bg-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  : 'after:bg-transparent text-slate-400 dark:text-slate-600'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-full inline-flex items-center justify-center font-mono text-[11px] tabular-nums transition-colors ${
                step > 2
                  ? 'bg-[#228B22] text-white'
                  : step === 2
                    ? 'bg-[#228B22]/12 text-[#1B6E1B] dark:text-[#4ade80] font-semibold'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              {step > 2 ? <Check className="w-3 h-3 stroke-[2.5]" /> : '2'}
            </span>
            <span>{structure === 'SINGLE' ? 'Initial school' : 'Initial schools'}</span>
            {setupSchoolsNow && structure === 'MULTIPLE' && draftSchools.length > 0 && (
              <span className="font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                ({draftSchools.length})
              </span>
            )}
          </button>

          {setupSchoolsNow && (
            <button
              type="button"
              aria-current={step === 3 ? 'step' : undefined}
              onClick={() => {
                if (!submitting && !step2Checking) void handleGoToStep3();
              }}
              className={`relative flex items-center gap-2 pb-3 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22] after:absolute after:bottom-0 after:inset-x-0 after:h-[2px] after:transition-colors ${
                step === 3
                  ? 'after:bg-[#228B22] text-slate-900 dark:text-slate-100 font-semibold'
                  : step1Valid && schoolsStepReady
                    ? 'after:bg-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    : 'after:bg-transparent text-slate-400 dark:text-slate-600'
              }`}
            >
              <span
                className={`w-5 h-5 rounded-full inline-flex items-center justify-center font-mono text-[11px] tabular-nums transition-colors ${
                  step > 3
                    ? 'bg-[#228B22] text-white'
                    : step === 3
                      ? 'bg-[#228B22]/12 text-[#1B6E1B] dark:text-[#4ade80] font-semibold'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                }`}
              >
                {step > 3 ? <Check className="w-3 h-3 stroke-[2.5]" /> : '3'}
              </span>
              <span>School documents</span>
            </button>
          )}

          <button
            type="button"
            aria-current={step === 4 ? 'step' : undefined}
            onClick={() => {
              if (!submitting && !step2Checking) void handleGoToStep4();
            }}
            className={`relative flex items-center gap-2 pb-3 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22] after:absolute after:bottom-0 after:inset-x-0 after:h-[2px] after:transition-colors ${
              step === 4
                ? 'after:bg-[#228B22] text-slate-900 dark:text-slate-100 font-semibold'
                : step1Valid && schoolsStepReady && documentsStepReady
                  ? 'after:bg-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  : 'after:bg-transparent text-slate-400 dark:text-slate-600'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-full inline-flex items-center justify-center font-mono text-[11px] tabular-nums transition-colors ${
                step === 4
                  ? 'bg-[#228B22]/12 text-[#1B6E1B] dark:text-[#4ade80] font-semibold'
                  : orgDocumentsStepReady
                    ? 'bg-[#228B22] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              {step !== 4 && orgDocumentsStepReady ? (
                <Check className="w-3 h-3 stroke-[2.5]" />
              ) : setupSchoolsNow ? (
                '4'
              ) : (
                '3'
              )}
            </span>
            <span>Organization identity</span>
          </button>
        </nav>
      </header>

      {/* Main 2-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          noValidate
          className="lg:col-span-8 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden"
        >
          {step === 1 ? (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {/* Section 1: Identity & Branding */}
              <section className="p-6 sm:p-7 space-y-5">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Identity &amp; workspace
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    The top-level account that owns your schools, staff, and access policies.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row gap-6 items-start">
                  {/* Logo Upload Dropzone */}
                  <div className="shrink-0">
                    <FieldLabel label="Logo" optional />
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      onChange={(e) => {
                        void handleLogoFile(e.target.files?.[0]);
                      }}
                    />
                    <div className="relative w-28 h-28">
                      <button
                        type="button"
                        disabled={logoProcessing}
                        onClick={() => fileInputRef.current?.click()}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setLogoDragging(true);
                        }}
                        onDragLeave={() => setLogoDragging(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setLogoDragging(false);
                          void handleLogoFile(e.dataTransfer.files?.[0]);
                        }}
                        aria-label={logoUrl ? 'Change organization logo' : 'Upload organization logo'}
                        className={`group relative w-full h-full rounded-xl overflow-hidden flex flex-col items-center justify-center text-center transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] ${
                          logoUrl
                            ? 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-2'
                            : logoDragging
                              ? 'border-2 border-dashed border-[#228B22] bg-[#228B22]/8 text-[#1B6E1B] dark:text-[#4ade80]'
                              : 'border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 hover:border-[#228B22]/60 hover:bg-[#228B22]/[0.04] text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {logoUrl ? (
                          <>
                            <img
                              src={logoUrl}
                              alt="Organization logo preview"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-contain"
                            />
                            <span className="absolute inset-0 bg-slate-950/60 text-white text-xs font-medium flex items-center justify-center opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">
                              Change
                            </span>
                          </>
                        ) : logoProcessing ? (
                          <Loader2 className="w-5 h-5 animate-spin text-[#228B22]" />
                        ) : (
                          <>
                            <ImagePlus className="w-5 h-5 mb-1.5 text-slate-400 dark:text-slate-500 group-hover:text-[#228B22] dark:group-hover:text-[#4ade80] transition-colors" />
                            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                              Upload
                            </span>
                            <span className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                              PNG, JPG · 2 MB
                            </span>
                          </>
                        )}
                      </button>
                      {logoUrl && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setLogoUrl(null);
                            setLogoError(null);
                            if (fileInputRef.current) fileInputRef.current.value = '';
                          }}
                          aria-label="Remove logo"
                          className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600 dark:hover:text-red-400 shadow-xs flex items-center justify-center transition-colors"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    {logoError && (
                      <p className="mt-1.5 text-[11px] text-red-600 dark:text-red-400 max-w-[7rem] leading-tight">
                        {logoError}
                      </p>
                    )}
                  </div>

                  {/* Organization Name, Code & Workspace Identifier */}
                  <div className="flex-1 min-w-0 w-full space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
                      <div className="sm:col-span-8">
                        <FieldLabel
                          htmlFor="create-org-name"
                          label="Organization name"
                          required
                          meta={`${orgName.length}/120`}
                        />
                        <input
                          id="create-org-name"
                          type="text"
                          required
                          aria-required="true"
                          autoFocus
                          maxLength={120}
                          aria-invalid={showNameError}
                          aria-describedby={showNameError ? 'create-org-name-error' : undefined}
                          value={orgName}
                          onBlur={() => setStep1Touched((prev) => ({ ...prev, name: true }))}
                          onChange={(e) => {
                            const next = e.target.value;
                            setOrgName(next);
                            if (!orgNameAvail.available) {
                              setOrgNameAvail({ available: true, message: null });
                            }
                            if (!slugTouched) {
                              setSlug(slugifyOrgName(next));
                              if (!orgSlugAvail.available) {
                                setOrgSlugAvail({ available: true, message: null });
                              }
                            }
                            if (!orgCodeTouched) {
                              setOrgCode(suggestOrgCode(next));
                              if (!orgCodeAvail.available) {
                                setOrgCodeAvail({ available: true, message: null });
                              }
                            }
                            if (stepError) setStepError(null);
                          }}
                          placeholder="e.g. Highlands Education Trust or Mlimani Academy"
                          className={`${INPUT_BASE} ${showNameError ? INPUT_ERROR : INPUT_NORMAL}`}
                        />
                        {showNameError && (
                          <p id="create-org-name-error" className="mt-1 text-xs text-red-600 dark:text-red-400">
                            {!orgNameAvail.available
                              ? orgNameAvail.message
                              : 'Enter at least 2 characters.'}
                          </p>
                        )}
                      </div>

                      <div className="sm:col-span-4">
                        <FieldLabel
                          htmlFor="create-org-code"
                          label="Organization code"
                          required
                          meta={`${orgCode.length}/24`}
                        />
                        <input
                          id="create-org-code"
                          type="text"
                          required
                          aria-required="true"
                          maxLength={24}
                          aria-invalid={showCodeError}
                          aria-describedby={showCodeError ? 'create-org-code-error' : undefined}
                          value={orgCode}
                          onBlur={() => setStep1Touched((prev) => ({ ...prev, code: true }))}
                          onChange={(e) => {
                            setOrgCodeTouched(true);
                            setOrgCode(
                              e.target.value
                                .toUpperCase()
                                .replace(/[^A-Z0-9_-]/g, '')
                                .slice(0, 24)
                            );
                            if (!orgCodeAvail.available) {
                              setOrgCodeAvail({ available: true, message: null });
                            }
                            if (stepError) setStepError(null);
                          }}
                          placeholder="e.g. HET"
                          className={`${INPUT_BASE} font-mono text-xs uppercase tracking-wide ${showCodeError ? INPUT_ERROR : INPUT_NORMAL}`}
                        />
                        {showCodeError ? (
                          <p id="create-org-code-error" className="mt-1 text-xs text-red-600 dark:text-red-400">
                            {!orgCodeAvail.available
                              ? orgCodeAvail.message
                              : '2–24 chars (A–Z, 0–9, - or _).'}
                          </p>
                        ) : (
                          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                            Short unique ID.
                          </p>
                        )}
                      </div>
                    </div>

                    <div>
                      <FieldLabel htmlFor="create-org-slug" label="Workspace URL" optional />
                      <div
                        className={`flex items-center rounded-lg border overflow-hidden bg-white dark:bg-slate-950 transition-colors focus-within:ring-2 ${
                          showSlugError
                            ? 'border-red-400 dark:border-red-500 focus-within:ring-red-500/20 focus-within:border-red-500'
                            : 'border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-600 focus-within:ring-[#228B22]/30 focus-within:border-[#228B22]'
                        }`}
                      >
                        <span className="h-10 px-3 flex items-center bg-slate-50 dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap select-none">
                          darasa360.app/
                        </span>
                        <input
                          id="create-org-slug"
                          type="text"
                          maxLength={64}
                          aria-invalid={showSlugError}
                          value={slug}
                          onChange={(e) => {
                            setSlugTouched(true);
                            setSlug(
                              e.target.value
                                .toLowerCase()
                                .replace(/[^a-z0-9-]/g, '-')
                                .replace(/-+/g, '-')
                            );
                            if (!orgSlugAvail.available) {
                              setOrgSlugAvail({ available: true, message: null });
                            }
                            if (stepError) setStepError(null);
                          }}
                          placeholder="highlands-education-trust"
                          className="flex-1 min-w-0 h-10 px-3 bg-transparent text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                        />
                        {effectiveSlug.length >= 2 && slugValid && (
                          <span className="pr-3 text-[#1B6E1B] dark:text-[#4ade80] shrink-0" aria-hidden="true">
                            <Check className="w-3.5 h-3.5" />
                          </span>
                        )}
                      </div>
                      {showSlugError ? (
                        <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                          {!orgSlugAvail.available
                            ? orgSlugAvail.message
                            : 'Use at least 2 lowercase letters, numbers, or single hyphens.'}
                        </p>
                      ) : (
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          Auto-generated from your name. Customize anytime before saving.
                        </p>
                      )}
                    </div>

                    <div>
                      <FieldLabel
                        htmlFor="create-org-motto"
                        label="Motto"
                        required
                        meta={`${motto.length}/160`}
                      />
                      <input
                        id="create-org-motto"
                        type="text"
                        required
                        aria-required="true"
                        maxLength={160}
                        aria-invalid={showMottoError}
                        aria-describedby={showMottoError ? 'create-org-motto-error' : undefined}
                        value={motto}
                        onBlur={() => setStep1Touched((prev) => ({ ...prev, motto: true }))}
                        onChange={(e) => {
                          setMotto(e.target.value);
                          if (stepError) setStepError(null);
                        }}
                        placeholder="e.g. Excellence, Integrity & Service"
                        className={`${INPUT_BASE} ${showMottoError ? INPUT_ERROR : INPUT_NORMAL}`}
                      />
                      {showMottoError && (
                        <p id="create-org-motto-error" className="mt-1 text-xs text-red-600 dark:text-red-400">
                          {orgMottoTrimmed.length > 160
                            ? 'Motto must be 160 characters or fewer.'
                            : 'Organization motto is required.'}
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <FieldLabel
                          htmlFor="create-org-vision"
                          label="Vision"
                          required
                          meta={`${vision.length}/500`}
                        />
                        <textarea
                          id="create-org-vision"
                          rows={3}
                          required
                          aria-required="true"
                          maxLength={500}
                          aria-invalid={showVisionError}
                          aria-describedby={showVisionError ? 'create-org-vision-error' : undefined}
                          value={vision}
                          onBlur={() => setStep1Touched((prev) => ({ ...prev, vision: true }))}
                          onChange={(e) => {
                            setVision(e.target.value);
                            if (stepError) setStepError(null);
                          }}
                          placeholder="The future your organization aspires to shape for learners."
                          className={`w-full px-3 py-2.5 rounded-lg border ${
                            showVisionError ? INPUT_ERROR : INPUT_NORMAL
                          } bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 resize-none transition-colors focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]`}
                        />
                        {showVisionError && (
                          <p id="create-org-vision-error" className="mt-1 text-xs text-red-600 dark:text-red-400">
                            {orgVisionTrimmed.length > 500
                              ? 'Vision must be 500 characters or fewer.'
                              : 'Organization vision is required.'}
                          </p>
                        )}
                      </div>

                      <div>
                        <FieldLabel
                          htmlFor="create-org-mission"
                          label="Mission"
                          required
                          meta={`${mission.length}/500`}
                        />
                        <textarea
                          id="create-org-mission"
                          rows={3}
                          required
                          aria-required="true"
                          maxLength={500}
                          aria-invalid={showMissionError}
                          aria-describedby={showMissionError ? 'create-org-mission-error' : undefined}
                          value={mission}
                          onBlur={() => setStep1Touched((prev) => ({ ...prev, mission: true }))}
                          onChange={(e) => {
                            setMission(e.target.value);
                            if (stepError) setStepError(null);
                          }}
                          placeholder="How your schools deliver quality education every day."
                          className={`w-full px-3 py-2.5 rounded-lg border ${
                            showMissionError ? INPUT_ERROR : INPUT_NORMAL
                          } bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 resize-none transition-colors focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]`}
                        />
                        {showMissionError && (
                          <p id="create-org-mission-error" className="mt-1 text-xs text-red-600 dark:text-red-400">
                            {orgMissionTrimmed.length > 500
                              ? 'Mission must be 500 characters or fewer.'
                              : 'Organization mission is required.'}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </section>

              {/* Section 2: School Structure */}
              <section className="p-6 sm:p-7 space-y-4">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    School structure <span className="text-red-600 dark:text-red-400" aria-hidden="true">*</span>
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Choose how many independent schools this organization will manage.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5" role="radiogroup" aria-label="School structure">
                  {([
                    {
                      value: 'SINGLE' as OrganizationSchoolStructure,
                      title: 'One school',
                      description: 'Single institution managing students, staff, and academics under one roof.',
                      note: 'Branches can still be added later',
                      icon: School,
                    },
                    {
                      value: 'MULTIPLE' as OrganizationSchoolStructure,
                      title: 'Multiple schools',
                      description: 'School group, trust, or network operating two or more independent schools.',
                      note: 'Configure up to 20 schools at setup',
                      icon: Building2,
                    },
                  ]).map((option) => {
                    const selected = structure === option.value;
                    const Icon = option.icon;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => handleStructureChange(option.value)}
                        className={`text-left rounded-xl border p-4 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] flex flex-col justify-between ${
                          selected
                            ? 'border-[#228B22] bg-[#228B22]/[0.05]'
                            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50 hover:border-slate-300 dark:hover:border-slate-600'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <span
                                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                                  selected
                                    ? 'bg-[#228B22] text-white'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                <Icon className="w-4 h-4" />
                              </span>
                              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {option.title}
                              </span>
                            </div>
                            <span
                              className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                                selected
                                  ? 'border-[#228B22] bg-[#228B22] text-white'
                                  : 'border-slate-300 dark:border-slate-600'
                              }`}
                            >
                              {selected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                            </span>
                          </div>
                          <p className="mt-2.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                            {option.description}
                          </p>
                        </div>
                        <p className="mt-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                          {option.note}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Section 3: Location, Contact & Collapsible Institutional Profile */}
              <section className="p-6 sm:p-7 space-y-5">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Location &amp; contact
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Head office jurisdiction and official contact channels. You can reuse these for your schools in Step 2.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <FieldLabel htmlFor="create-org-county" label="County" required />
                    <div className="relative">
                      <select
                        id="create-org-county"
                        required
                        aria-required="true"
                        aria-invalid={showCountyError}
                        value={county}
                        onBlur={() => setStep1Touched((prev) => ({ ...prev, county: true }))}
                        onChange={(e) => {
                          const nextCounty = e.target.value;
                          setCounty(nextCounty);
                          const validSubs = getSubCountiesForCounty(nextCounty);
                          if (!validSubs.includes(subCounty)) {
                            setSubCounty('');
                          }
                          if (stepError) setStepError(null);
                        }}
                        className={`${SELECT_BASE} ${showCountyError ? 'border-red-400 dark:border-red-500' : ''}`}
                      >
                        <option value="">Select county</option>
                        {KENYA_COUNTIES.map((c) => (
                          <option key={c.code} value={c.name}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        aria-hidden="true"
                        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500"
                      />
                    </div>
                    {showCountyError && (
                      <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                        Select a county.
                      </p>
                    )}
                  </div>

                  <div>
                    <FieldLabel htmlFor="create-org-sub-county" label="Sub-county" required />
                    <div className="relative">
                      <select
                        id="create-org-sub-county"
                        required
                        aria-required="true"
                        aria-invalid={showSubCountyError}
                        value={subCounty}
                        disabled={!county}
                        onBlur={() => setStep1Touched((prev) => ({ ...prev, subCounty: true }))}
                        onChange={(e) => {
                          setSubCounty(e.target.value);
                          if (stepError) setStepError(null);
                        }}
                        className={`${SELECT_BASE} ${showSubCountyError ? 'border-red-400 dark:border-red-500' : ''}`}
                      >
                        <option value="">
                          {county ? 'Select sub-county' : 'Select a county first'}
                        </option>
                        {orgSubCounties.map((sub) => (
                          <option key={sub} value={sub}>
                            {sub}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        aria-hidden="true"
                        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500"
                      />
                    </div>
                    {showSubCountyError && (
                      <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                        Select a sub-county.
                      </p>
                    )}
                  </div>

                  <div className="sm:col-span-2">
                    <FieldLabel htmlFor="create-org-address" label="Postal / physical address" optional />
                    <input
                      id="create-org-address"
                      type="text"
                      maxLength={160}
                      value={poAddress}
                      onChange={(e) => setPoAddress(e.target.value)}
                      placeholder="e.g. P.O. Box 12345-00100, Nairobi"
                      className={`${INPUT_BASE} ${INPUT_NORMAL}`}
                    />
                  </div>

                  <VerifiedContactField
                    id="create-org-phone"
                    label="Phone number"
                    type="tel"
                    required
                    value={phoneNumber}
                    placeholder="+254 712 345 678"
                    maxLength={40}
                    showVerify={requireSchoolPhoneVerification}
                    canVerify={orgPhoneOtp.canVerify}
                    verified={orgPhoneOtp.verified}
                    checking={orgPhoneOtp.checking}
                    availabilityError={orgPhoneOtp.availabilityError}
                    otpSent={orgPhoneOtp.otpSent}
                    otp={orgPhoneOtp.otp}
                    otpSending={orgPhoneOtp.otpSending}
                    otpVerifying={orgPhoneOtp.otpVerifying}
                    otpError={orgPhoneOtp.otpError}
                    otpPreview={orgPhoneOtp.otpPreview}
                    previewHint="SMS not configured in dev — use code"
                    cooldownRemaining={orgPhoneOtp.cooldownRemaining}
                    fieldError={
                      showPhoneError
                        ? !orgPhoneFormatValid
                          ? 'Enter a valid phone number (at least 7 digits).'
                          : !orgPhoneOtp.available
                            ? (orgPhoneOtp.availabilityError ?? 'This phone number is already registered.')
                            : 'Verify this phone number using the OTP code.'
                        : undefined
                    }
                    disabled={submitting}
                    inputClassName="font-mono text-xs tabular-nums"
                    otpAriaLabel="Organization phone verification code"
                    verifiedLabel="Organization phone verified"
                    onChange={(nextVal) => {
                      orgPhoneOtp.handleValueChange(nextVal);
                      setPhoneNumber(nextVal);
                      if (stepError) setStepError(null);
                    }}
                    onSendOtp={() => void orgPhoneOtp.sendOtp()}
                    onOtpChange={orgPhoneOtp.setOtp}
                    onConfirmOtp={() => void orgPhoneOtp.confirmOtp()}
                  />

                  <VerifiedContactField
                    id="create-org-email"
                    label="Email address"
                    type="email"
                    required
                    value={orgEmail}
                    placeholder="info@organization.ac.ke"
                    maxLength={255}
                    showVerify={requireSchoolEmailVerification}
                    canVerify={orgEmailOtp.canVerify}
                    verified={orgEmailOtp.verified}
                    checking={orgEmailOtp.checking}
                    availabilityError={orgEmailOtp.availabilityError}
                    otpSent={orgEmailOtp.otpSent}
                    otp={orgEmailOtp.otp}
                    otpSending={orgEmailOtp.otpSending}
                    otpVerifying={orgEmailOtp.otpVerifying}
                    otpError={orgEmailOtp.otpError}
                    otpPreview={orgEmailOtp.otpPreview}
                    previewHint="SMTP not configured in dev — use code"
                    cooldownRemaining={orgEmailOtp.cooldownRemaining}
                    fieldError={
                      showEmailError
                        ? !orgEmailTrimmed
                          ? 'Organization email address is required.'
                          : !orgEmailFormatValid
                            ? 'Enter a valid email address.'
                            : !orgEmailOtp.available
                              ? (orgEmailOtp.availabilityError ?? 'This email address is already registered.')
                              : 'Verify this email address using the OTP code.'
                        : undefined
                    }
                    disabled={submitting}
                    otpAriaLabel="Organization email verification code"
                    verifiedLabel="Organization email verified"
                    onChange={(nextVal) => {
                      orgEmailOtp.handleValueChange(nextVal);
                      setOrgEmail(nextVal);
                      if (stepError) setStepError(null);
                    }}
                    onSendOtp={() => void orgEmailOtp.sendOtp()}
                    onOtpChange={orgEmailOtp.setOtp}
                    onConfirmOtp={() => void orgEmailOtp.confirmOtp()}
                  />
                </div>
              </section>
            </div>
          ) : step === 2 ? (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {/* Step 2 Header & Timing Switch */}
              <section className="p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {structure === 'SINGLE' ? 'Initial school setup' : 'Initial schools setup'}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Each school automatically receives one default campus (MAIN) on creation.
                  </p>
                </div>

                <div
                  role="tablist"
                  aria-label="School setup timing"
                  className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg shrink-0 self-start"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={setupSchoolsNow}
                    onClick={() => {
                      setSetupSchoolsNow(true);
                      setStepError(null);
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      setupSchoolsNow
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    Add now
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={!setupSchoolsNow}
                    onClick={() => {
                      setSetupSchoolsNow(false);
                      setStepError(null);
                      setShowStep2Errors(false);
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      !setupSchoolsNow
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    Skip for now
                  </button>
                </div>
              </section>

              {setupSchoolsNow ? (
                <>
                  {draftSchools.map((draft, idx) => {
                    const errs: SchoolFieldErrors = showStep2Errors
                      ? validateSchoolRow(draft)
                      : { ...(schoolAvailErrors[draft.key] ?? {}) };
                    const errorCount = Object.keys(errs).length;
                    const subCounties = getSubCountiesForCounty(draft.county);
                    const idPrefix = `school-${draft.key}`;
                    const isExpanded = activeExpandedKey === draft.key;
                    const secState = schoolSections[draft.key] ?? {};

                    const locationSummary = [
                      [draft.subCounty.trim(), draft.county.trim()].filter(Boolean).join(', '),
                      draft.location.trim(),
                      draft.latitude.trim() && draft.longitude.trim() ? 'GPS set' : '',
                    ]
                      .filter(Boolean)
                      .join(' · ');

                    const contactSummary = [
                      draft.phoneNumber.trim(),
                      draft.email.trim(),
                      draft.poAddress.trim(),
                    ]
                      .filter(Boolean)
                      .join(' · ');

                    const regulatorySummary = [
                      draft.nemisNumber.trim() ? `NEMIS ${draft.nemisNumber.trim().toUpperCase()}` : '',
                      draft.knecCentreNumber.trim() ? `KNEC ${draft.knecCentreNumber.trim().toUpperCase()}` : '',
                      draft.registrationNumber.trim(),
                      draft.establishedYear.trim() ? `Est. ${draft.establishedYear.trim()}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ');

                    const schoolSummaryLine = [
                      draft.code.trim().toUpperCase() || 'No code',
                      draft.operatingModel === 'MULTI_CAMPUS' ? 'Multi-campus' : 'Standalone',
                      draft.schoolType === 'PUBLIC' ? 'Public' : 'Private',
                    ].join(' · ');

                    return (
                      <section key={draft.key} className="p-6 sm:p-7">
                        {/* Header Bar (accordion trigger when multiple schools) */}
                        <div className="flex items-center justify-between gap-3">
                          {draftSchools.length > 1 ? (
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onClick={() => setExpandedSchoolKey(draft.key)}
                              className="flex-1 min-w-0 flex items-center gap-3 text-left group rounded-lg focus-visible:outline-2 focus-visible:outline-[#228B22]"
                            >
                              <span
                                className={`w-7 h-7 rounded-md font-mono text-[11px] font-semibold tabular-nums inline-flex items-center justify-center shrink-0 ${
                                  errorCount > 0
                                    ? 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                                    : isExpanded
                                      ? 'bg-[#228B22] text-white'
                                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {draft.name.trim() || `School ${idx + 1}`}
                                  {errorCount > 0 && (
                                    <span className="ml-2 text-xs font-medium text-red-600 dark:text-red-400">
                                      {errorCount} {errorCount === 1 ? 'issue' : 'issues'}
                                    </span>
                                  )}
                                </p>
                                <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                  {schoolSummaryLine}
                                </p>
                              </div>
                              <ChevronDown
                                className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-150 ${
                                  isExpanded ? 'rotate-180' : ''
                                }`}
                                aria-hidden="true"
                              />
                            </button>
                          ) : (
                            <div className="min-w-0">
                              <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {draft.name.trim() || 'Primary school details'}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                Essential identity and operating model for your first school.
                              </p>
                            </div>
                          )}

                          <div className="flex items-center gap-3 shrink-0">
                            {isExpanded &&
                              idx === 0 &&
                              orgNameTrimmed.length >= 2 &&
                              draft.name.trim() !== orgNameTrimmed && (
                                <button
                                  type="button"
                                  onClick={() => handleUseOrgName(draft.key)}
                                  className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap shrink-0"
                                >
                                  Use org name
                                </button>
                              )}
                            {structure === 'MULTIPLE' && draftSchools.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveDraft(draft.key)}
                                aria-label={`Remove school ${idx + 1}`}
                                className="h-8 px-2 rounded-md text-xs font-medium text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Remove</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="mt-5 space-y-5 animate-darasa-fade-in">
                            {/* Core Identity */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                              <div className="sm:col-span-2">
                                <FieldLabel htmlFor={`${idPrefix}-name`} label="School name" required />
                                <input
                                  id={`${idPrefix}-name`}
                                  type="text"
                                  required
                                  aria-required="true"
                                  autoFocus={idx === 0}
                                  aria-invalid={Boolean(errs.name)}
                                  value={draft.name}
                                  onChange={(e) =>
                                    handleUpdateDraft(draft.key, { name: e.target.value })
                                  }
                                  placeholder={
                                    structure === 'SINGLE'
                                      ? 'e.g. Mlimani Academy'
                                      : 'e.g. Highlands Primary'
                                  }
                                  className={`${INPUT_BASE} ${errs.name ? INPUT_ERROR : INPUT_NORMAL}`}
                                />
                                {errs.name && (
                                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                                    {errs.name}
                                  </p>
                                )}
                              </div>

                              <div>
                                <FieldLabel htmlFor={`${idPrefix}-code`} label="School code" required />
                                <input
                                  id={`${idPrefix}-code`}
                                  type="text"
                                  required
                                  aria-required="true"
                                  maxLength={24}
                                  aria-invalid={Boolean(errs.code)}
                                  value={draft.code}
                                  onChange={(e) =>
                                    handleUpdateDraft(draft.key, {
                                      code: e.target.value.toUpperCase(),
                                      codeTouched: true,
                                    })
                                  }
                                  placeholder="KLB-01"
                                  className={`${INPUT_BASE} font-mono text-xs tabular-nums uppercase ${
                                    errs.code ? INPUT_ERROR : INPUT_NORMAL
                                  }`}
                                />
                                {errs.code && (
                                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                                    {errs.code}
                                  </p>
                                )}
                              </div>
                            </div>

                            <div>
                              <FieldLabel
                                htmlFor={`${idPrefix}-motto`}
                                label="School motto"
                                required
                                meta={`${draft.motto.length}/160`}
                              />
                              <input
                                id={`${idPrefix}-motto`}
                                type="text"
                                required
                                aria-required="true"
                                maxLength={160}
                                aria-invalid={Boolean(errs.motto)}
                                value={draft.motto}
                                onChange={(e) =>
                                  handleUpdateDraft(draft.key, { motto: e.target.value })
                                }
                                placeholder="e.g. Excellence, Integrity & Service"
                                className={`${INPUT_BASE} ${errs.motto ? INPUT_ERROR : INPUT_NORMAL}`}
                              />
                              {errs.motto && (
                                <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                                  {errs.motto}
                                </p>
                              )}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <div>
                                <FieldLabel
                                  htmlFor={`${idPrefix}-vision`}
                                  label="School vision"
                                  required
                                  meta={`${draft.vision.length}/500`}
                                />
                                <textarea
                                  id={`${idPrefix}-vision`}
                                  rows={3}
                                  required
                                  aria-required="true"
                                  maxLength={500}
                                  aria-invalid={Boolean(errs.vision)}
                                  value={draft.vision}
                                  onChange={(e) =>
                                    handleUpdateDraft(draft.key, { vision: e.target.value })
                                  }
                                  placeholder="The future this school aspires to shape for learners."
                                  className={`w-full px-3 py-2.5 rounded-lg border ${
                                    errs.vision ? INPUT_ERROR : INPUT_NORMAL
                                  } bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 resize-none transition-colors focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]`}
                                />
                                {errs.vision && (
                                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                                    {errs.vision}
                                  </p>
                                )}
                              </div>

                              <div>
                                <FieldLabel
                                  htmlFor={`${idPrefix}-mission`}
                                  label="School mission"
                                  required
                                  meta={`${draft.mission.length}/500`}
                                />
                                <textarea
                                  id={`${idPrefix}-mission`}
                                  rows={3}
                                  required
                                  aria-required="true"
                                  maxLength={500}
                                  aria-invalid={Boolean(errs.mission)}
                                  value={draft.mission}
                                  onChange={(e) =>
                                    handleUpdateDraft(draft.key, { mission: e.target.value })
                                  }
                                  placeholder="How this school delivers quality education every day."
                                  className={`w-full px-3 py-2.5 rounded-lg border ${
                                    errs.mission ? INPUT_ERROR : INPUT_NORMAL
                                  } bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 resize-none transition-colors focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]`}
                                />
                                {errs.mission && (
                                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                                    {errs.mission}
                                  </p>
                                )}
                              </div>
                            </div>

                            {/* Operating Model & Type */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                              <div>
                                <FieldLabel label="Operating model" />
                                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                                  {([
                                    {
                                      value: 'STANDALONE' as OperatingModel,
                                      label: 'Standalone',
                                      icon: MapPin,
                                    },
                                    {
                                      value: 'MULTI_CAMPUS' as OperatingModel,
                                      label: 'Multi-campus',
                                      icon: GitBranch,
                                    },
                                  ]).map((opt) => {
                                    const active = draft.operatingModel === opt.value;
                                    const Icon = opt.icon;
                                    return (
                                      <button
                                        key={opt.value}
                                        type="button"
                                        onClick={() =>
                                          handleUpdateDraft(draft.key, { operatingModel: opt.value })
                                        }
                                        className={`h-8 px-2 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                                          active
                                            ? 'bg-white dark:bg-slate-900 text-[#1B6E1B] dark:text-[#4ade80] shadow-xs'
                                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                                        }`}
                                      >
                                        <Icon className="w-3.5 h-3.5 shrink-0" />
                                        <span>{opt.label}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              <div>
                                <FieldLabel label="School type" />
                                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                                  {([
                                    { value: 'PRIVATE' as SchoolType, label: 'Private' },
                                    { value: 'PUBLIC' as SchoolType, label: 'Public' },
                                  ]).map((opt) => {
                                    const active = draft.schoolType === opt.value;
                                    return (
                                      <button
                                        key={opt.value}
                                        type="button"
                                        onClick={() =>
                                          handleUpdateDraft(draft.key, { schoolType: opt.value })
                                        }
                                        className={`h-8 px-2 rounded-md text-xs font-medium inline-flex items-center justify-center transition-colors whitespace-nowrap shrink-0 ${
                                          active
                                            ? 'bg-white dark:bg-slate-900 text-[#1B6E1B] dark:text-[#4ade80] shadow-xs'
                                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                                        }`}
                                      >
                                        {opt.label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>

                            {/* Default Campus */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                              <div className="sm:col-span-2">
                                <FieldLabel
                                  htmlFor={`${idPrefix}-campus`}
                                  label="Default campus name"
                                  optional
                                />
                                <input
                                  id={`${idPrefix}-campus`}
                                  type="text"
                                  maxLength={100}
                                  aria-invalid={Boolean(errs.campus)}
                                  value={draft.defaultCampusName}
                                  onChange={(e) =>
                                    handleUpdateDraft(draft.key, {
                                      defaultCampusName: e.target.value,
                                    })
                                  }
                                  placeholder="Main Campus"
                                  className={`${INPUT_BASE} ${errs.campus ? INPUT_ERROR : INPUT_NORMAL}`}
                                />
                                {errs.campus && (
                                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                                    {errs.campus}
                                  </p>
                                )}
                              </div>

                              <div>
                                <FieldLabel htmlFor={`${idPrefix}-campus-code`} label="Campus code" />
                                <input
                                  id={`${idPrefix}-campus-code`}
                                  type="text"
                                  value="MAIN"
                                  readOnly
                                  className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs font-mono text-slate-500 dark:text-slate-400 cursor-default"
                                />
                              </div>
                            </div>

                            {/* One-click copy helper from Organization Step 1 */}
                            {hasOrgLocationOrContact && (
                              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                                <span className="text-xs text-slate-500 dark:text-slate-400">
                                  {idx === 0
                                    ? 'Same county, address, or contact details as your organization?'
                                    : 'Same county or address as your organization? Additional schools require a unique phone and email.'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleCopyOrgDetails(draft.key)}
                                  className="h-8 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>Copy from organization</span>
                                </button>
                              </div>
                            )}

                            {/* Location & Jurisdiction (open by default — required fields) */}
                            <CollapsibleSection
                              title="Location & jurisdiction"
                              description="County, sub-county, area/town, nearest landmark, and GPS coordinates."
                              summary={locationSummary || null}
                              hasError={Boolean(
                                errs.county ||
                                  errs.subCounty ||
                                  errs.location ||
                                  errs.nearestLandmark ||
                                  errs.latitude ||
                                  errs.longitude
                              )}
                              open={secState.location ?? true}
                              onToggle={() => toggleSchoolSection(draft.key, 'location')}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                  Capture exact site coordinates directly from your browser.
                                </p>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={draft.locating || submitting}
                                    onClick={() => handleCaptureLocation(draft.key)}
                                    className="h-8 px-3 text-xs font-medium rounded-lg border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/[0.06] transition-colors inline-flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap shrink-0"
                                  >
                                    {draft.locating ? (
                                      <>
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        <span>Locating…</span>
                                      </>
                                    ) : (
                                      <>
                                        <Crosshair className="w-3.5 h-3.5" />
                                        <span>
                                          {draft.latitude.trim() && draft.longitude.trim()
                                            ? 'Refresh GPS'
                                            : 'Use GPS location'}
                                        </span>
                                      </>
                                    )}
                                  </button>
                                  {(draft.latitude.trim() || draft.longitude.trim()) && !draft.locating && (
                                    <button
                                      type="button"
                                      aria-label={`Clear GPS coordinates for school ${idx + 1}`}
                                      onClick={() =>
                                        handleUpdateDraft(draft.key, {
                                          latitude: '',
                                          longitude: '',
                                          locationError: null,
                                        })
                                      }
                                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-white dark:hover:bg-slate-800 transition-colors shrink-0"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                  <FieldLabel htmlFor={`${idPrefix}-county`} label="County" required />
                                  <div className="relative">
                                    <select
                                      id={`${idPrefix}-county`}
                                      required
                                      aria-required="true"
                                      aria-invalid={Boolean(errs.county)}
                                      value={draft.county}
                                      onChange={(e) =>
                                        handleUpdateDraft(draft.key, { county: e.target.value })
                                      }
                                      className={`${SELECT_BASE} ${errs.county ? 'border-red-400 dark:border-red-500' : ''}`}
                                    >
                                      <option value="">Select county</option>
                                      {KENYA_COUNTIES.map((c) => (
                                        <option key={c.code} value={c.name}>
                                          {c.name}
                                        </option>
                                      ))}
                                    </select>
                                    <ChevronDown
                                      aria-hidden="true"
                                      className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500"
                                    />
                                  </div>
                                  {errs.county && (
                                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                                      {errs.county}
                                    </p>
                                  )}
                                </div>

                                <div>
                                  <FieldLabel htmlFor={`${idPrefix}-sub-county`} label="Sub-county" required />
                                  <div className="relative">
                                    <select
                                      id={`${idPrefix}-sub-county`}
                                      required
                                      aria-required="true"
                                      aria-invalid={Boolean(errs.subCounty)}
                                      value={draft.subCounty}
                                      disabled={!draft.county}
                                      onChange={(e) =>
                                        handleUpdateDraft(draft.key, { subCounty: e.target.value })
                                      }
                                      className={`${SELECT_BASE} ${errs.subCounty ? 'border-red-400 dark:border-red-500' : ''}`}
                                    >
                                      <option value="">
                                        {draft.county ? 'Select sub-county' : 'Select a county first'}
                                      </option>
                                      {subCounties.map((sub) => (
                                        <option key={sub} value={sub}>
                                          {sub}
                                        </option>
                                      ))}
                                    </select>
                                    <ChevronDown
                                      aria-hidden="true"
                                      className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500"
                                    />
                                  </div>
                                  {errs.subCounty && (
                                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                                      {errs.subCounty}
                                    </p>
                                  )}
                                </div>

                                <div>
                                  <FieldLabel htmlFor={`${idPrefix}-location`} label="Area / town" required />
                                  <input
                                    id={`${idPrefix}-location`}
                                    type="text"
                                    required
                                    aria-required="true"
                                    aria-invalid={Boolean(errs.location)}
                                    maxLength={160}
                                    value={draft.location}
                                    onChange={(e) =>
                                      handleUpdateDraft(draft.key, { location: e.target.value })
                                    }
                                    placeholder="e.g. Westlands, Parklands"
                                    className={`${INPUT_BASE} ${errs.location ? INPUT_ERROR : INPUT_NORMAL}`}
                                  />
                                  {errs.location && (
                                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                                      {errs.location}
                                    </p>
                                  )}
                                </div>

                                <div>
                                  <FieldLabel htmlFor={`${idPrefix}-landmark`} label="Nearest landmark" required />
                                  <input
                                    id={`${idPrefix}-landmark`}
                                    type="text"
                                    required
                                    aria-required="true"
                                    aria-invalid={Boolean(errs.nearestLandmark)}
                                    maxLength={160}
                                    value={draft.nearestLandmark}
                                    onChange={(e) =>
                                      handleUpdateDraft(draft.key, {
                                        nearestLandmark: e.target.value,
                                      })
                                    }
                                    placeholder="e.g. Opposite Sarit Centre"
                                    className={`${INPUT_BASE} ${errs.nearestLandmark ? INPUT_ERROR : INPUT_NORMAL}`}
                                  />
                                  {errs.nearestLandmark && (
                                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                                      {errs.nearestLandmark}
                                    </p>
                                  )}
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                  <FieldLabel htmlFor={`${idPrefix}-lat`} label="Latitude" required />
                                  <input
                                    id={`${idPrefix}-lat`}
                                    type="text"
                                    readOnly
                                    required
                                    aria-required="true"
                                    aria-readonly="true"
                                    aria-invalid={Boolean(errs.latitude)}
                                    value={draft.latitude}
                                    placeholder="Use GPS button"
                                    className={`${READONLY_INPUT_BASE} ${
                                      errs.latitude ? INPUT_ERROR : INPUT_NORMAL
                                    }`}
                                  />
                                  {errs.latitude && (
                                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                                      {errs.latitude}
                                    </p>
                                  )}
                                </div>
                                <div>
                                  <FieldLabel htmlFor={`${idPrefix}-lng`} label="Longitude" required />
                                  <input
                                    id={`${idPrefix}-lng`}
                                    type="text"
                                    readOnly
                                    required
                                    aria-required="true"
                                    aria-readonly="true"
                                    aria-invalid={Boolean(errs.longitude)}
                                    value={draft.longitude}
                                    placeholder="Use GPS button"
                                    className={`${READONLY_INPUT_BASE} ${
                                      errs.longitude ? INPUT_ERROR : INPUT_NORMAL
                                    }`}
                                  />
                                  {errs.longitude && (
                                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                                      {errs.longitude}
                                    </p>
                                  )}
                                </div>
                              </div>
                              {draft.locationError && (
                                <p className="text-xs text-red-600 dark:text-red-400">
                                  {draft.locationError}
                                </p>
                              )}
                            </CollapsibleSection>

                            {/* Contact & Address (open by default — required fields) */}
                            <CollapsibleSection
                              title="Contact & address"
                              description="Phone number, school email, postal address, and website."
                              summary={contactSummary || null}
                              hasError={Boolean(errs.phoneNumber || errs.email || errs.website)}
                              open={secState.contact ?? true}
                              onToggle={() => toggleSchoolSection(draft.key, 'contact')}
                            >
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <VerifiedContactField
                                  id={`${idPrefix}-phone`}
                                  label="Phone number"
                                  type="tel"
                                  value={draft.phoneNumber}
                                  placeholder="+254 712 345 678"
                                  maxLength={40}
                                  showVerify={requireSchoolPhoneVerification}
                                  canVerify={isValidPhoneNumber(draft.phoneNumber)}
                                  verified={draft.phoneVerified}
                                  checking={Boolean(draft.phoneChecking)}
                                  availabilityError={schoolAvailErrors[draft.key]?.phoneNumber ?? null}
                                  otpSent={draft.phoneOtpSent}
                                  otp={draft.phoneOtp}
                                  otpSending={draft.phoneOtpSending}
                                  otpVerifying={draft.phoneOtpVerifying}
                                  otpError={draft.phoneOtpError}
                                  otpPreview={draft.phoneOtpPreview}
                                  previewHint="SMS not configured in dev — use code"
                                  cooldownRemaining={
                                    draft.phoneOtpResendAt
                                      ? Math.max(0, Math.ceil((draft.phoneOtpResendAt - otpNow) / 1000))
                                      : 0
                                  }
                                  fieldError={errs.phoneNumber}
                                  disabled={submitting}
                                  inputClassName="font-mono text-xs tabular-nums"
                                  otpAriaLabel="School phone verification code"
                                  verifiedLabel="Phone number verified"
                                  onChange={(val) =>
                                    handleUpdateDraft(draft.key, { phoneNumber: val })
                                  }
                                  onSendOtp={() => void handleSendSchoolPhoneOtp(draft.key)}
                                  onOtpChange={(val) =>
                                    handleUpdateDraft(draft.key, {
                                      phoneOtp: val,
                                      phoneOtpError: null,
                                    })
                                  }
                                  onConfirmOtp={() => void handleConfirmSchoolPhoneOtp(draft.key)}
                                />

                                <VerifiedContactField
                                  id={`${idPrefix}-email`}
                                  label="School email"
                                  type="email"
                                  value={draft.email}
                                  placeholder="info@mlimaniacademy.ac.ke"
                                  maxLength={255}
                                  showVerify={requireSchoolEmailVerification}
                                  canVerify={EMAIL_REGEX.test(draft.email.trim())}
                                  verified={draft.emailVerified}
                                  checking={Boolean(draft.emailChecking)}
                                  availabilityError={schoolAvailErrors[draft.key]?.email ?? null}
                                  otpSent={draft.emailOtpSent}
                                  otp={draft.emailOtp}
                                  otpSending={draft.emailOtpSending}
                                  otpVerifying={draft.emailOtpVerifying}
                                  otpError={draft.emailOtpError}
                                  otpPreview={draft.emailOtpPreview}
                                  previewHint="SMTP not configured in dev — use code"
                                  cooldownRemaining={
                                    draft.emailOtpResendAt
                                      ? Math.max(0, Math.ceil((draft.emailOtpResendAt - otpNow) / 1000))
                                      : 0
                                  }
                                  fieldError={errs.email}
                                  disabled={submitting}
                                  otpAriaLabel="School email verification code"
                                  verifiedLabel="Email verified"
                                  onChange={(val) =>
                                    handleUpdateDraft(draft.key, { email: val })
                                  }
                                  onSendOtp={() => void handleSendSchoolEmailOtp(draft.key)}
                                  onOtpChange={(val) =>
                                    handleUpdateDraft(draft.key, {
                                      emailOtp: val,
                                      emailOtpError: null,
                                    })
                                  }
                                  onConfirmOtp={() => void handleConfirmSchoolEmailOtp(draft.key)}
                                />

                                <div>
                                  <FieldLabel
                                    htmlFor={`${idPrefix}-po-address`}
                                    label="Postal / physical address"
                                  />
                                  <input
                                    id={`${idPrefix}-po-address`}
                                    type="text"
                                    maxLength={160}
                                    value={draft.poAddress}
                                    onChange={(e) =>
                                      handleUpdateDraft(draft.key, { poAddress: e.target.value })
                                    }
                                    placeholder="e.g. P.O. Box 419-01001, Kalimoni"
                                    className={`${INPUT_BASE} ${INPUT_NORMAL}`}
                                  />
                                </div>

                                <div>
                                  <FieldLabel htmlFor={`${idPrefix}-website`} label="Website" />
                                  <input
                                    id={`${idPrefix}-website`}
                                    type="url"
                                    maxLength={200}
                                    aria-invalid={Boolean(errs.website)}
                                    value={draft.website}
                                    onChange={(e) =>
                                      handleUpdateDraft(draft.key, { website: e.target.value })
                                    }
                                    placeholder="https://mlimaniacademy.ac.ke"
                                    className={`${INPUT_BASE} ${errs.website ? INPUT_ERROR : INPUT_NORMAL}`}
                                  />
                                  {errs.website && (
                                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                                      {errs.website}
                                    </p>
                                  )}
                                </div>
                              </div>
                            </CollapsibleSection>

                            {/* Regulatory & Examination Codes (open by default — required Registration / MoE number) */}
                            <CollapsibleSection
                              title="Regulatory & examination codes"
                              description="Registration / MoE number, NEMIS, KNEC centre number, and year established."
                              summary={regulatorySummary || null}
                              hasError={Boolean(
                                errs.registrationNumber ||
                                  errs.nemisNumber ||
                                  errs.knecCentreNumber ||
                                  errs.establishedYear
                              )}
                              open={secState.regulatory ?? true}
                              onToggle={() => toggleSchoolSection(draft.key, 'regulatory')}
                            >
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                  <FieldLabel htmlFor={`${idPrefix}-nemis`} label="NEMIS number" />
                                  <input
                                    id={`${idPrefix}-nemis`}
                                    type="text"
                                    maxLength={40}
                                    aria-invalid={Boolean(errs.nemisNumber)}
                                    value={draft.nemisNumber}
                                    onChange={(e) =>
                                      handleUpdateDraft(draft.key, {
                                        nemisNumber: e.target.value.toUpperCase(),
                                      })
                                    }
                                    placeholder="e.g. SCH/047/00123"
                                    className={`${INPUT_BASE} font-mono text-xs tabular-nums uppercase ${
                                      errs.nemisNumber ? INPUT_ERROR : INPUT_NORMAL
                                    }`}
                                  />
                                  {errs.nemisNumber && (
                                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                                      {errs.nemisNumber}
                                    </p>
                                  )}
                                </div>

                                <div>
                                  <FieldLabel
                                    htmlFor={`${idPrefix}-knec`}
                                    label="KNEC centre number"
                                  />
                                  <input
                                    id={`${idPrefix}-knec`}
                                    type="text"
                                    maxLength={32}
                                    aria-invalid={Boolean(errs.knecCentreNumber)}
                                    value={draft.knecCentreNumber}
                                    onChange={(e) =>
                                      handleUpdateDraft(draft.key, {
                                        knecCentreNumber: e.target.value.toUpperCase(),
                                      })
                                    }
                                    placeholder="e.g. 20401001"
                                    className={`${INPUT_BASE} font-mono text-xs tabular-nums uppercase ${
                                      errs.knecCentreNumber ? INPUT_ERROR : INPUT_NORMAL
                                    }`}
                                  />
                                  {errs.knecCentreNumber && (
                                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                                      {errs.knecCentreNumber}
                                    </p>
                                  )}
                                </div>

                                <div>
                                  <FieldLabel
                                    htmlFor={`${idPrefix}-reg`}
                                    label="Registration / MoE number"
                                    required
                                  />
                                  <input
                                    id={`${idPrefix}-reg`}
                                    type="text"
                                    required
                                    aria-required="true"
                                    aria-invalid={Boolean(errs.registrationNumber)}
                                    maxLength={80}
                                    value={draft.registrationNumber}
                                    onChange={(e) =>
                                      handleUpdateDraft(draft.key, {
                                        registrationNumber: e.target.value,
                                      })
                                    }
                                    placeholder="e.g. MOE/NRB/00421"
                                    className={`${INPUT_BASE} ${errs.registrationNumber ? INPUT_ERROR : INPUT_NORMAL} font-mono text-xs tabular-nums`}
                                  />
                                  {errs.registrationNumber && (
                                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                                      {errs.registrationNumber}
                                    </p>
                                  )}
                                </div>

                                <div>
                                  <FieldLabel htmlFor={`${idPrefix}-year`} label="Year established" />
                                  <input
                                    id={`${idPrefix}-year`}
                                    type="text"
                                    inputMode="numeric"
                                    maxLength={4}
                                    aria-invalid={Boolean(errs.establishedYear)}
                                    value={draft.establishedYear}
                                    onChange={(e) =>
                                      handleUpdateDraft(draft.key, {
                                        establishedYear: e.target.value
                                          .replace(/\D/g, '')
                                          .slice(0, 4),
                                      })
                                    }
                                    placeholder={`e.g. ${new Date().getFullYear() - 10}`}
                                    className={`${INPUT_BASE} font-mono text-xs tabular-nums ${
                                      errs.establishedYear ? INPUT_ERROR : INPUT_NORMAL
                                    }`}
                                  />
                                  {errs.establishedYear && (
                                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                                      {errs.establishedYear}
                                    </p>
                                  )}
                                </div>
                              </div>
                            </CollapsibleSection>
                          </div>
                        )}
                      </section>
                    );
                  })}

                  {structure === 'MULTIPLE' && draftSchools.length < 20 && (
                    <div className="px-6 sm:px-7 py-4">
                      <button
                        type="button"
                        onClick={handleAddDraft}
                        className="w-full h-10 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/[0.05] hover:border-[#228B22]/60 transition-colors inline-flex items-center justify-center gap-1.5"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Add another school</span>
                        <span className="font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                          ({draftSchools.length}/20)
                        </span>
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <section className="p-6 sm:p-8">
                  <div className="flex items-start gap-3.5 max-w-lg">
                    <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 inline-flex items-center justify-center shrink-0 mt-0.5">
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Organization will be created without schools
                      </p>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        You will be assigned as Organization Administrator immediately. Add schools and branches anytime from the Schools workspace.
                      </p>
                    </div>
                  </div>
                </section>
              )}
            </div>
          ) : step === 3 ? (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {/* Step 3 Header */}
              <section className="p-6 sm:p-7">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Required school documents
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Upload compliance documents for each initial school. Accepted formats: PDF, PNG, JPG, or WebP (max 2 MB per file).
                </p>
              </section>

              {draftSchools.map((draft, idx) => {
                const isExpanded = activeDocExpandedKey === draft.key;
                const missingRequired = getMissingRequiredDocs(draft);
                const uploadedRequiredCount =
                  REQUIRED_SCHOOL_DOC_TYPES.length - missingRequired.length;
                const hasDocError = showStep3Errors && missingRequired.length > 0;

                return (
                  <section key={draft.key} className="p-6 sm:p-7">
                    <div className="flex items-center justify-between gap-3">
                      {draftSchools.length > 1 ? (
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => setExpandedDocSchoolKey(draft.key)}
                          className="flex-1 min-w-0 flex items-center gap-3 text-left group rounded-lg focus-visible:outline-2 focus-visible:outline-[#228B22]"
                        >
                          <span
                            className={`w-7 h-7 rounded-md font-mono text-[11px] font-semibold tabular-nums inline-flex items-center justify-center shrink-0 ${
                              hasDocError
                                ? 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                                : missingRequired.length === 0
                                  ? 'bg-[#228B22] text-white'
                                  : isExpanded
                                    ? 'bg-[#228B22]/15 text-[#1B6E1B] dark:text-[#4ade80]'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {missingRequired.length === 0 ? (
                              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                            ) : (
                              String(idx + 1).padStart(2, '0')
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {draft.name.trim() || `School ${idx + 1}`}
                            </p>
                            <p
                              className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                                hasDocError
                                  ? 'text-red-600 dark:text-red-400'
                                  : missingRequired.length === 0
                                    ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                                    : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {uploadedRequiredCount} / {REQUIRED_SCHOOL_DOC_TYPES.length} required uploaded
                            </p>
                          </div>
                          <ChevronDown
                            className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-150 ${
                              isExpanded ? 'rotate-180' : ''
                            }`}
                            aria-hidden="true"
                          />
                        </button>
                      ) : (
                        <div className="flex-1 min-w-0 flex items-center justify-between gap-4">
                          <div className="min-w-0">
                            <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {draft.name.trim() || 'Initial school'}
                            </p>
                            <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                              {draft.code.trim().toUpperCase() || 'CODE'}
                              {draft.registrationNumber.trim()
                                ? ` · ${draft.registrationNumber.trim()}`
                                : ''}
                            </p>
                          </div>
                          <span
                            className={`text-xs font-mono tabular-nums whitespace-nowrap shrink-0 ${
                              hasDocError
                                ? 'text-red-600 dark:text-red-400 font-semibold'
                                : missingRequired.length === 0
                                  ? 'text-[#1B6E1B] dark:text-[#4ade80] font-semibold'
                                  : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {uploadedRequiredCount} / {REQUIRED_SCHOOL_DOC_TYPES.length} required
                          </span>
                        </div>
                      )}
                    </div>

                    {isExpanded && (
                      <div className="mt-5 space-y-3 animate-darasa-fade-in">
                        {SCHOOL_DOCUMENT_SLOTS.map((slot) => {
                          const slotKey = `${draft.key}:${slot.type}`;
                          const uploaded = draft.documents[slot.type];
                          const slotError = docErrors[slotKey];
                          const isMissing = showStep3Errors && slot.required && !uploaded;
                          const isDragging = docDraggingKey === slotKey;
                          const isProcessing = docProcessingKey === slotKey;
                          const inputId = `doc-${draft.key}-${slot.type}`;

                          return (
                            <div
                              key={slot.type}
                              onDragOver={(e) => {
                                e.preventDefault();
                                setDocDraggingKey(slotKey);
                              }}
                              onDragLeave={() => setDocDraggingKey((cur) => (cur === slotKey ? null : cur))}
                              onDrop={(e) => {
                                e.preventDefault();
                                setDocDraggingKey(null);
                                void handleSchoolDocFile(
                                  draft.key,
                                  slot.type,
                                  e.dataTransfer.files?.[0]
                                );
                              }}
                              className={`rounded-xl border p-4 transition-colors ${
                                isDragging
                                  ? 'border-[#228B22] bg-[#228B22]/[0.05]'
                                  : isMissing || slotError
                                    ? 'border-red-300 dark:border-red-800/80 bg-red-50/40 dark:bg-red-950/15'
                                    : uploaded
                                      ? 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                                      : 'border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/40'
                              }`}
                            >
                              <input
                                id={inputId}
                                ref={(el) => {
                                  docInputRefs.current[slotKey] = el;
                                }}
                                type="file"
                                accept="application/pdf,image/png,image/jpeg,image/webp"
                                className="sr-only"
                                onChange={(e) => {
                                  void handleSchoolDocFile(
                                    draft.key,
                                    slot.type,
                                    e.target.files?.[0]
                                  );
                                }}
                              />

                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="flex items-start gap-3 min-w-0 flex-1">
                                  <span
                                    className={`w-9 h-9 rounded-lg inline-flex items-center justify-center shrink-0 mt-0.5 ${
                                      uploaded
                                        ? 'bg-[#228B22]/12 text-[#1B6E1B] dark:text-[#4ade80]'
                                        : isMissing || slotError
                                          ? 'bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400'
                                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500'
                                    }`}
                                    aria-hidden="true"
                                  >
                                    {uploaded ? (
                                      <Check className="w-4 h-4 stroke-[2.5]" />
                                    ) : (
                                      <FileText className="w-4 h-4" />
                                    )}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                                      <span>{slot.label}</span>
                                      {slot.required ? (
                                        <span className="text-red-600 dark:text-red-400" aria-hidden="true">
                                          *
                                        </span>
                                      ) : (
                                        <span className="text-[11px] font-normal text-slate-400 dark:text-slate-500">
                                          optional
                                        </span>
                                      )}
                                    </p>
                                    {uploaded ? (
                                      <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 flex items-center gap-1.5 min-w-0 flex-wrap">
                                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate max-w-[260px]">
                                          {uploaded.name}
                                        </span>
                                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                                          ·
                                        </span>
                                        <span className="font-mono uppercase text-[10px]">
                                          {uploaded.mimeType === 'application/pdf'
                                            ? 'PDF'
                                            : uploaded.mimeType.replace('image/', '').toUpperCase()}
                                        </span>
                                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                                          ·
                                        </span>
                                        <span className="font-mono tabular-nums">
                                          {formatBytes(uploaded.sizeBytes)}
                                        </span>
                                      </p>
                                    ) : (
                                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                                        {slot.description}
                                      </p>
                                    )}
                                    {(slotError || isMissing) && (
                                      <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">
                                        {slotError || 'This document is required to complete setup.'}
                                      </p>
                                    )}
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0 sm:self-center">
                                  {uploaded ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setPreviewDoc({
                                            title: slot.label,
                                            name: uploaded.name,
                                            mimeType: uploaded.mimeType,
                                            sizeBytes: uploaded.sizeBytes,
                                            dataUrl: uploaded.dataUrl,
                                          })
                                        }
                                        aria-label={`Preview ${uploaded.name}`}
                                        className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                                      >
                                        <Eye className="w-3.5 h-3.5" />
                                        <span className="hidden sm:inline">Preview</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isProcessing || submitting}
                                        onClick={() => docInputRefs.current[slotKey]?.click()}
                                        className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors whitespace-nowrap"
                                      >
                                        Replace
                                      </button>
                                      <button
                                        type="button"
                                        disabled={submitting}
                                        onClick={() => handleRemoveSchoolDoc(draft.key, slot.type)}
                                        aria-label={`Remove ${slot.label}`}
                                        className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 inline-flex items-center justify-center transition-colors shrink-0"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={isProcessing || submitting}
                                      onClick={() => docInputRefs.current[slotKey]?.click()}
                                      className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#228B22] hover:text-[#1B6E1B] dark:hover:text-[#4ade80] text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors whitespace-nowrap"
                                    >
                                      {isProcessing ? (
                                        <>
                                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                          <span>Reading…</span>
                                        </>
                                      ) : (
                                        <>
                                          <Upload className="w-3.5 h-3.5" />
                                          <span>Upload file</span>
                                        </>
                                      )}
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {/* Step 4 Header */}
              <section className="p-6 sm:p-7 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Organization identity documents
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Upload official registration and identity documents for{' '}
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {orgNameTrimmed || 'your organization'}
                    </span>
                    . Accepted formats: PDF, PNG, JPG, or WebP (max 2 MB per file).
                  </p>
                </div>
                <span
                  className={`text-xs font-mono tabular-nums whitespace-nowrap shrink-0 ${
                    showStep4Errors && missingRequiredOrgDocs.length > 0
                      ? 'text-red-600 dark:text-red-400 font-semibold'
                      : missingRequiredOrgDocs.length === 0
                        ? 'text-[#1B6E1B] dark:text-[#4ade80] font-semibold'
                        : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {uploadedOrgRequiredCount} / {REQUIRED_ORG_DOC_TYPES.length} required uploaded
                </span>
              </section>

              <section className="p-6 sm:p-7 space-y-3">
                {ORGANIZATION_DOCUMENT_SLOTS.map((slot) => {
                  const uploaded = orgDocuments[slot.type];
                  const slotError = orgDocErrors[slot.type];
                  const isMissing = showStep4Errors && slot.required && !uploaded;
                  const isDragging = orgDocDraggingType === slot.type;
                  const isProcessing = orgDocProcessingType === slot.type;
                  const inputId = `org-doc-${slot.type}`;

                  return (
                    <div
                      key={slot.type}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setOrgDocDraggingType(slot.type);
                      }}
                      onDragLeave={() =>
                        setOrgDocDraggingType((cur) => (cur === slot.type ? null : cur))
                      }
                      onDrop={(e) => {
                        e.preventDefault();
                        setOrgDocDraggingType(null);
                        void handleOrgDocFile(slot.type, e.dataTransfer.files?.[0]);
                      }}
                      className={`rounded-xl border p-4 transition-colors ${
                        isDragging
                          ? 'border-[#228B22] bg-[#228B22]/[0.05]'
                          : isMissing || slotError
                            ? 'border-red-300 dark:border-red-800/80 bg-red-50/40 dark:bg-red-950/15'
                            : uploaded
                              ? 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                              : 'border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/40'
                      }`}
                    >
                      <input
                        id={inputId}
                        ref={(el) => {
                          orgDocInputRefs.current[slot.type] = el;
                        }}
                        type="file"
                        accept="application/pdf,image/png,image/jpeg,image/webp"
                        className="sr-only"
                        onChange={(e) => {
                          void handleOrgDocFile(slot.type, e.target.files?.[0]);
                        }}
                      />

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <span
                            className={`w-9 h-9 rounded-lg inline-flex items-center justify-center shrink-0 mt-0.5 ${
                              uploaded
                                ? 'bg-[#228B22]/12 text-[#1B6E1B] dark:text-[#4ade80]'
                                : isMissing || slotError
                                  ? 'bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400'
                                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500'
                            }`}
                            aria-hidden="true"
                          >
                            {uploaded ? (
                              <Check className="w-4 h-4 stroke-[2.5]" />
                            ) : (
                              <FileText className="w-4 h-4" />
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                              <span>{slot.label}</span>
                              {slot.required ? (
                                <span className="text-red-600 dark:text-red-400" aria-hidden="true">
                                  *
                                </span>
                              ) : (
                                <span className="text-[11px] font-normal text-slate-400 dark:text-slate-500">
                                  optional
                                </span>
                              )}
                            </p>
                            {uploaded ? (
                              <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 flex items-center gap-1.5 min-w-0 flex-wrap">
                                <span className="font-medium text-slate-800 dark:text-slate-200 truncate max-w-[260px]">
                                  {uploaded.name}
                                </span>
                                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                                  ·
                                </span>
                                <span className="font-mono uppercase text-[10px]">
                                  {uploaded.mimeType === 'application/pdf'
                                    ? 'PDF'
                                    : uploaded.mimeType.replace('image/', '').toUpperCase()}
                                </span>
                                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                                  ·
                                </span>
                                <span className="font-mono tabular-nums">
                                  {formatBytes(uploaded.sizeBytes)}
                                </span>
                              </p>
                            ) : (
                              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                                {slot.description}
                              </p>
                            )}
                            {(slotError || isMissing) && (
                              <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">
                                {slotError || 'This document is required to create the organization.'}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 sm:self-center">
                          {uploaded ? (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  setPreviewDoc({
                                    title: slot.label,
                                    name: uploaded.name,
                                    mimeType: uploaded.mimeType,
                                    sizeBytes: uploaded.sizeBytes,
                                    dataUrl: uploaded.dataUrl,
                                  })
                                }
                                aria-label={`Preview ${uploaded.name}`}
                                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Preview</span>
                              </button>
                              <button
                                type="button"
                                disabled={isProcessing || submitting}
                                onClick={() => orgDocInputRefs.current[slot.type]?.click()}
                                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors whitespace-nowrap"
                              >
                                Replace
                              </button>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleRemoveOrgDoc(slot.type)}
                                aria-label={`Remove ${slot.label}`}
                                className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 inline-flex items-center justify-center transition-colors shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={isProcessing || submitting}
                              onClick={() => orgDocInputRefs.current[slot.type]?.click()}
                              className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#228B22] hover:text-[#1B6E1B] dark:hover:text-[#4ade80] text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors whitespace-nowrap"
                            >
                              {isProcessing ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  <span>Reading…</span>
                                </>
                              ) : (
                                <>
                                  <Upload className="w-3.5 h-3.5" />
                                  <span>Upload file</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </section>
            </div>
          )}

          {/* Error Alert */}
          {stepError && (
            <div
              role="alert"
              className="mx-6 sm:mx-7 mb-5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs font-medium text-red-700 dark:text-red-300"
            >
              {stepError}
            </div>
          )}

          {/* Form Footer Actions */}
          <div className="px-6 sm:px-7 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-3">
            {step > 1 ? (
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setStepError(null);
                  if (step === 4) {
                    setStep(setupSchoolsNow ? 3 : 2);
                  } else if (step === 3) {
                    setStep(2);
                  } else {
                    setStep(1);
                  }
                }}
                className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            ) : isFirstOrgOnboarding ? (
              <button
                type="button"
                disabled={submitting}
                onClick={handleResetForm}
                className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset form</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={() => navigate('/app/schools')}
                className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
            )}

            {step === 1 ? (
              <button
                type="button"
                disabled={step1Checking || submitting}
                onClick={() => void handleGoToStep2()}
                className="h-9 px-5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] disabled:opacity-60 disabled:cursor-not-allowed text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
              >
                {step1Checking ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Checking…</span>
                  </>
                ) : (
                  <>
                    <span>Continue to {structure === 'SINGLE' ? 'school' : 'schools'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            ) : step === 2 ? (
              <button
                type="button"
                disabled={step2Checking || submitting}
                onClick={() => void (setupSchoolsNow ? handleGoToStep3() : handleGoToStep4())}
                className="h-9 px-5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] disabled:opacity-60 disabled:cursor-not-allowed text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
              >
                {step2Checking ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Checking…</span>
                  </>
                ) : (
                  <>
                    <span>
                      {setupSchoolsNow ? 'Continue to school documents' : 'Continue to org identity'}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            ) : step === 3 ? (
              <button
                type="button"
                disabled={step2Checking || submitting}
                onClick={() => void handleGoToStep4()}
                className="h-9 px-5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] disabled:opacity-60 disabled:cursor-not-allowed text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
              >
                {step2Checking ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Checking…</span>
                  </>
                ) : (
                  <>
                    <span>Continue to org identity</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            ) : (
              <button
                type="submit"
                disabled={submitting || step2Checking}
                className="h-9 px-5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
              >
                {submitting || step2Checking ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{step2Checking ? 'Checking…' : 'Creating…'}</span>
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>
                      {setupSchoolsNow
                        ? `Create organization & ${draftSchools.length === 1 ? 'school' : `${draftSchools.length} schools`}`
                        : 'Create organization'}
                    </span>
                  </>
                )}
              </button>
            )}
          </div>
        </form>

        {/* Sticky Live Workspace Preview */}
        <aside className="lg:col-span-4 lg:sticky lg:top-20 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
          {/* Forest Header Banner echoing Organization/Schools */}
          <div className="px-5 py-4 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229]">
            <p className="text-[11px] font-medium text-emerald-100/80 mb-3">
              Workspace preview
            </p>
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-white/95 dark:bg-slate-900 ring-1 ring-white/25 flex items-center justify-center shrink-0 overflow-hidden p-1">
                {logoUrl ? (
                  <img
                    src={logoUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                ) : orgInitials ? (
                  <span className="font-display text-sm font-bold text-[#1B6E1B] dark:text-[#4ade80]">
                    {orgInitials}
                  </span>
                ) : (
                  <Building2 className="w-5 h-5 text-[#1B6E1B] dark:text-[#4ade80]" />
                )}
              </div>
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-white truncate">
                  {orgNameTrimmed || 'Your organization'}
                </p>
                <p className="text-xs font-mono text-emerald-100/90 truncate mt-0.5">
                  {orgCodeTrimmed ? (
                    <>
                      <span>{orgCodeTrimmed}</span>
                      <span aria-hidden="true" className="mx-1.5 text-emerald-200/50">·</span>
                    </>
                  ) : null}
                  /{effectiveSlug || 'organization-slug'}
                </p>
              </div>
            </div>
          </div>

          <div className="p-5 space-y-5">
            {/* Key Metadata Line (Zero-pill) */}
            <div className="text-xs text-slate-600 dark:text-slate-400">
              <span
                className={
                  structure === 'MULTIPLE'
                    ? 'font-medium text-[#1B6E1B] dark:text-[#4ade80]'
                    : 'font-medium text-slate-800 dark:text-slate-200'
                }
              >
                {structure === 'MULTIPLE' ? 'Multiple schools' : 'One school'}
              </span>
              <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
              <span className="font-mono tabular-nums">{previewSchoolCount}</span>{' '}
              {previewSchoolCount === 1 ? 'school' : 'schools'}
              {previewSchoolCount > 0 && (
                <>
                  <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                  <span className="font-mono tabular-nums">{previewSchoolCount}</span>{' '}
                  {previewSchoolCount === 1 ? 'default campus' : 'default campuses'}
                </>
              )}
            </div>

            {/* Motto / Vision / Mission */}
            {(motto.trim() || vision.trim() || mission.trim()) && (
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                {motto.trim() && (
                  <p className="text-xs italic text-slate-700 dark:text-slate-300 leading-relaxed">
                    &ldquo;{motto.trim()}&rdquo;
                  </p>
                )}
                {vision.trim() && (
                  <div>
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Vision
                    </p>
                    <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed line-clamp-3">
                      {vision.trim()}
                    </p>
                  </div>
                )}
                {mission.trim() && (
                  <div>
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Mission
                    </p>
                    <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed line-clamp-3">
                      {mission.trim()}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Organization Location & Contact */}
            {hasOrgLocationOrContact && (
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Head office
                </p>
                {(county.trim() || subCounty.trim()) && (
                  <p className="text-slate-800 dark:text-slate-200 font-medium">
                    {[county.trim(), subCounty.trim()].filter(Boolean).join(', ')}
                  </p>
                )}
                {poAddress.trim() && <p>{poAddress.trim()}</p>}
                {phoneNumber.trim() && (
                  <p className="font-mono text-[11px] tabular-nums">{phoneNumber.trim()}</p>
                )}
                {orgEmailTrimmed && <p className="truncate">{orgEmailTrimmed}</p>}
              </div>
            )}

            {/* Hierarchy Tree Preview */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-3">
                Provisioned structure
              </p>
              {!setupSchoolsNow ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No schools queued yet. Add schools anytime after creation.
                </p>
              ) : (
                <ol className="space-y-1">
                  {draftSchools.map((d, i) => {
                    const isLast = i === draftSchools.length - 1;
                    const jurisdiction = [d.county.trim(), d.subCounty.trim()]
                      .filter(Boolean)
                      .join(', ');
                    return (
                      <li key={d.key} className="relative flex items-start gap-3 py-1.5">
                        {!isLast && (
                          <span
                            aria-hidden="true"
                            className="absolute left-[11.5px] top-7 -bottom-2 w-px bg-slate-200 dark:bg-slate-700"
                          />
                        )}
                        <span className="relative z-10 w-6 h-6 rounded-md bg-[#228B22]/10 text-[#1B6E1B] dark:text-[#4ade80] font-mono text-[9px] font-semibold tabular-nums inline-flex items-center justify-center shrink-0">
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                            {d.name.trim() || `School ${i + 1}`}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            <span className="font-mono tabular-nums">
                              {d.code.trim().toUpperCase() || 'CODE'}
                            </span>
                            <span aria-hidden="true" className="mx-1 text-slate-300 dark:text-slate-700">·</span>
                            <span>{d.schoolType === 'PUBLIC' ? 'Public' : 'Private'}</span>
                            <span aria-hidden="true" className="mx-1 text-slate-300 dark:text-slate-700">·</span>
                            <span>{d.operatingModel === 'MULTI_CAMPUS' ? 'Multi-campus' : 'Standalone'}</span>
                          </p>
                          {jurisdiction && (
                            <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                              {jurisdiction}
                            </p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>

            {/* Readiness Checklist */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-2">
                Setup readiness
              </p>
              {[
                { label: 'Organization name', done: orgNameValid },
                { label: 'Organization code', done: orgCodeValid },
                {
                  label: 'Location, phone & email',
                  done: orgCountyValid && orgSubCountyValid && orgPhoneValid && orgEmailValid,
                },
                { label: 'Valid workspace URL', done: slugValid && effectiveSlug.length >= 2 },
                {
                  label: setupSchoolsNow ? 'Initial school details' : 'Schools skipped for now',
                  done: schoolsStepReady,
                },
                ...(setupSchoolsNow
                  ? [{ label: 'Required school documents', done: documentsStepReady }]
                  : []),
                { label: 'Organization identity documents', done: orgDocumentsStepReady },
              ].map((item) => (
                <div key={item.label} className="flex items-center gap-2">
                  <span
                    className={`w-4 h-4 rounded-full inline-flex items-center justify-center shrink-0 transition-colors ${
                      item.done
                        ? 'bg-[#228B22] text-white'
                        : 'border border-slate-300 dark:border-slate-600'
                    }`}
                    aria-hidden="true"
                  >
                    {item.done && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                  </span>
                  <span
                    className={
                      item.done
                        ? 'text-slate-700 dark:text-slate-200'
                        : 'text-slate-400 dark:text-slate-500'
                    }
                  >
                    {item.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );

  if (isFirstOrgOnboarding) {
    const totalOnboardingSteps = setupSchoolsNow ? 6 : 5;
    const completedStepsCount = setupSchoolsNow
      ? step === 1
        ? 2
        : step === 2
          ? 3
          : step === 3
            ? 4
            : 5
      : step === 1
        ? 2
        : step === 2
          ? 3
          : 4;
    const progressWidthClass = setupSchoolsNow
      ? step === 1
        ? 'w-2/6'
        : step === 2
          ? 'w-3/6'
          : step === 3
            ? 'w-4/6'
            : 'w-5/6'
      : step === 1
        ? 'w-2/5'
        : step === 2
          ? 'w-3/5'
          : 'w-4/5';
    const onboardingSteps = [
      {
        num: '01',
        title: 'Account created',
        detail: user?.email || 'Credentials secured',
        state: 'done' as const,
        onClick: undefined,
        disabled: true,
      },
      {
        num: '02',
        title: 'Email verified',
        detail: 'One-time code confirmed',
        state: 'done' as const,
        onClick: undefined,
        disabled: true,
      },
      {
        num: '03',
        title: 'Organization details',
        detail: orgNameTrimmed || 'Name, code & contact',
        state: step === 1 ? ('active' as const) : ('done' as const),
        onClick: () => {
          if (!submitting) {
            setStepError(null);
            setStep(1);
            setOnboardingSidebarOpen(false);
          }
        },
        disabled: submitting,
      },
      {
        num: '04',
        title: structure === 'SINGLE' ? 'Initial school' : 'Initial schools',
        detail: setupSchoolsNow
          ? `${draftSchools.length} ${draftSchools.length === 1 ? 'school' : 'schools'} queued`
          : 'Skipped for now',
        state: step === 2 ? ('active' as const) : step > 2 ? ('done' as const) : ('upcoming' as const),
        onClick: () => {
          if (!submitting && !step1Checking) {
            void handleGoToStep2();
            setOnboardingSidebarOpen(false);
          }
        },
        disabled: submitting,
      },
      ...(setupSchoolsNow
        ? [
            {
              num: '05',
              title: 'School documents',
              detail: documentsStepReady
                ? 'Required files attached'
                : `${REQUIRED_SCHOOL_DOC_TYPES.length} required per school`,
              state: step === 3 ? ('active' as const) : step > 3 ? ('done' as const) : ('upcoming' as const),
              onClick: () => {
                if (!submitting && !step2Checking) {
                  void handleGoToStep3();
                  setOnboardingSidebarOpen(false);
                }
              },
              disabled: submitting || step2Checking,
            },
          ]
        : []),
      {
        num: setupSchoolsNow ? '06' : '05',
        title: 'Organization identity',
        detail: orgDocumentsStepReady
          ? 'Identity files attached'
          : `${uploadedOrgRequiredCount}/${REQUIRED_ORG_DOC_TYPES.length} required uploaded`,
        state: step === 4 ? ('active' as const) : orgDocumentsStepReady ? ('done' as const) : ('upcoming' as const),
        onClick: () => {
          if (!submitting && !step2Checking) {
            void handleGoToStep4();
            setOnboardingSidebarOpen(false);
          }
        },
        disabled: submitting || step2Checking,
      },
    ];

    const OnboardingSidebarContent = (
      <div className="flex flex-col h-full">
        <div className="h-16 px-6 flex items-center justify-between shrink-0">
          <BrandLogo size={26} />
          <button
            type="button"
            onClick={() => setOnboardingSidebarOpen(false)}
            aria-label="Close setup navigation"
            className="lg:hidden h-8 w-8 -mr-1.5 inline-flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 py-4 bg-slate-50/70 dark:bg-slate-950/40 border-b border-slate-200/80 dark:border-slate-800 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Setup progress
            </span>
            <span className="font-mono text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-200">
              {completedStepsCount} / {totalOnboardingSteps}
            </span>
          </div>
          <div
            role="progressbar"
            aria-valuenow={completedStepsCount}
            aria-valuemin={0}
            aria-valuemax={totalOnboardingSteps}
            aria-label="Organization setup progress"
            className="mt-2.5 h-1 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden"
          >
            <div
              className={`h-full rounded-full bg-[#228B22] transition-all duration-300 ease-out ${progressWidthClass}`}
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-6 space-y-6">
          <div>
            <p className="px-2.5 mb-3 text-xs font-semibold text-slate-500 dark:text-slate-400">
              Setup checklist
            </p>
            <ol className="space-y-1">
              {onboardingSteps.map((item, idx) => {
                const isLast = idx === onboardingSteps.length - 1;
                const isInteractive = Boolean(item.onClick) && !item.disabled;
                return (
                  <li key={item.num} className="relative">
                    {!isLast && (
                      <span
                        aria-hidden="true"
                        className={`absolute left-[24.5px] top-10 -bottom-2 w-px ${
                          item.state === 'done'
                            ? 'bg-[#228B22]/35 dark:bg-[#4ade80]/30'
                            : 'bg-slate-200 dark:bg-slate-800'
                        }`}
                      />
                    )}
                    <button
                      type="button"
                      disabled={!isInteractive}
                      aria-current={item.state === 'active' ? 'step' : undefined}
                      onClick={item.onClick}
                      className={`w-full flex items-start gap-3 px-2.5 py-2.5 rounded-lg text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] ${
                        item.state === 'active'
                          ? 'bg-slate-100/80 dark:bg-slate-800/70 text-slate-900 dark:text-slate-100'
                          : isInteractive
                            ? 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                            : 'text-slate-600 dark:text-slate-400 cursor-default'
                      }`}
                    >
                      <span
                        className={`relative z-10 w-7 h-7 rounded-lg inline-flex items-center justify-center shrink-0 mt-0.5 font-mono text-[10px] font-semibold tabular-nums transition-colors ${
                          item.state === 'done'
                            ? 'bg-[#228B22] text-white'
                            : item.state === 'active'
                              ? 'border-[1.5px] border-[#228B22] bg-[#228B22]/10 text-[#1B6E1B] dark:text-[#4ade80]'
                              : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {item.state === 'done' ? <Check className="w-3.5 h-3.5 stroke-[2.5]" /> : item.num}
                      </span>
                      <span className="min-w-0 flex-1 pt-0.5">
                        <span
                          className={`block text-xs font-semibold truncate ${
                            item.state === 'active'
                              ? 'text-slate-900 dark:text-slate-100'
                              : item.state === 'done'
                                ? 'text-slate-800 dark:text-slate-200'
                                : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {item.title}
                        </span>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {item.detail}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>

          <div className="pt-5 border-t border-slate-100 dark:border-slate-800 px-2.5 space-y-3">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Included at setup
            </p>
            <ul className="space-y-2.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              <li className="flex items-start gap-2.5">
                <School className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                <span>Default campus created per school</span>
              </li>
              <li className="flex items-start gap-2.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                <span>Organization isolation &amp; scoped roles</span>
              </li>
              <li className="flex items-start gap-2.5">
                <GitBranch className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                <span>Audit trail enabled automatically</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => {
              setOnboardingSidebarOpen(false);
              navigate('/app/account');
            }}
            aria-label="Open account and security settings"
            className="w-full flex items-center gap-3 p-2 mb-2.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors text-left group focus-visible:outline-2 focus-visible:outline-[#228B22]"
          >
            <UserAvatar
              avatarUrl={user?.avatarUrl}
              fullName={user?.fullName}
              email={user?.email}
              sizeClass="w-9 h-9"
              textClass="text-xs"
              roundedClass="rounded-full"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                {user?.fullName ?? 'Account owner'}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {user?.email}
              </p>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-300 transition-colors shrink-0" />
          </button>
          <button
            type="button"
            onClick={() => {
              void logout().then(() => navigate('/login', true));
            }}
            className="w-full h-8 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    );

    return (
      <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        <aside className="hidden lg:flex lg:flex-col lg:w-72 lg:shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 h-screen">
          {OnboardingSidebarContent}
        </aside>

        {onboardingSidebarOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-slate-950/45"
              onClick={() => setOnboardingSidebarOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative w-72 max-w-[85vw] h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 z-10">
              {OnboardingSidebarContent}
            </aside>
          </div>
        )}

        <div className="flex-1 min-w-0 flex flex-col">
          <header className="h-16 sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200/80 dark:border-slate-800 px-4 sm:px-5 lg:px-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setOnboardingSidebarOpen(true)}
                aria-label="Open setup navigation"
                className="lg:hidden h-9 w-9 -ml-1.5 rounded-lg inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="text-slate-500 dark:text-slate-400 hidden sm:inline whitespace-nowrap">
                  Workspace setup
                </span>
                <span className="text-slate-300 dark:text-slate-700 hidden sm:inline" aria-hidden="true">
                  /
                </span>
                <h1 className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
                  Create organization
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
              <span className="hidden sm:inline text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 pr-1 whitespace-nowrap">
                Step {step} of {setupSchoolsNow ? 3 : 2}
              </span>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                className="h-9 w-9 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center transition-colors shrink-0"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => navigate('/app/account')}
                aria-label="Profile"
                title="Profile"
                className="inline-flex h-9 w-9 rounded-full hover:ring-2 hover:ring-[#228B22]/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22] items-center justify-center transition-shadow shrink-0"
              >
                <UserAvatar
                  avatarUrl={user?.avatarUrl}
                  fullName={user?.fullName}
                  email={user?.email}
                  sizeClass="w-9 h-9"
                  textClass="text-xs"
                  roundedClass="rounded-full"
                />
              </button>
            </div>
          </header>

          <main className="flex-1 w-full px-4 sm:px-5 lg:px-6 py-7 sm:py-9">
            {pageContent}
          </main>

          <footer className="mt-auto border-t border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/60">
            <div className="w-full px-4 sm:px-5 lg:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
              <p className="whitespace-nowrap">
                &copy; {new Date().getFullYear()} Darasa360°
                <span aria-hidden="true" className="mx-2 text-slate-300 dark:text-slate-700">·</span>
                School Management Platform
              </p>
              <nav className="flex flex-wrap items-center justify-center gap-5" aria-label="Footer navigation">
                <button
                  type="button"
                  onClick={() => navigate('/app/account')}
                  className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  Account &amp; security
                </button>
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  {theme === 'dark' ? 'Light theme' : 'Dark theme'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void logout().then(() => navigate('/login', true));
                  }}
                  className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  Sign out
                </button>
              </nav>
            </div>
          </footer>
        </div>
        <DocumentPreviewModal document={previewDoc} onClose={() => setPreviewDoc(null)} />
      </div>
    );
  }

  return (
    <AppShell
      title="Create organization"
      breadcrumb="Schools"
      actions={
        <button
          type="button"
          onClick={() => navigate('/app/schools')}
          className="h-9 px-3.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to schools</span>
        </button>
      }
    >
      {pageContent}
      <DocumentPreviewModal document={previewDoc} onClose={() => setPreviewDoc(null)} />
    </AppShell>
  );
}
