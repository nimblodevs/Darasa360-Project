import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  Crosshair,
  Eye,
  FileText,
  GitBranch,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  School,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  OperatingModel,
  OrganizationSchoolStructure,
  SchoolDocumentType,
  SchoolRecord,
  SchoolType,
  OrganizationRecord,
} from '@shared/types.ts';
import { KENYA_COUNTIES, getSubCountiesForCounty } from '@shared/kenyaLocations.ts';
import { AppShell } from '../components/AppShell.tsx';
import {
  DocumentPreviewModal,
  type DocumentPreviewItem,
} from '../components/DocumentPreviewModal.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { VerifiedContactField } from '../components/VerifiedContactField.tsx';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import { apiFetch } from '../lib/api.ts';
import {
  CODE_REGEX,
  EMAIL_REGEX,
  REG_CODE_REGEX,
  REQUIRED_SCHOOL_DOC_TYPES,
  SCHOOL_DOCUMENT_SLOTS,
  formatBytes,
  isValidPhoneNumber,
  normalizePhoneForComparison,
  readSchoolDocumentFile,
  suggestCampusCode,
  suggestSchoolCode,
  type DraftSchoolDocument,
} from '../lib/schoolFormUtils.ts';
import { useToast } from '../components/ToastProvider.tsx';
import { checkFieldAvailability } from '../lib/useContactVerification.ts';

interface DraftBranch {
  key: string;
  name: string;
  code: string;
  codeTouched: boolean;
  latitude: string;
  longitude: string;
  locating: boolean;
  locationError: string | null;
}

type SchoolWithCount = SchoolRecord & { campusCount: number };
type WizardStep = 1 | 2 | 3 | 4 | 5;

const WIZARD_STEPS: ReadonlyArray<{
  id: WizardStep;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 1,
    label: 'School profile',
    shortLabel: 'Profile',
    description: 'Set the parent organization, school name, code, operating model, and type.',
  },
  {
    id: 2,
    label: 'Location',
    shortLabel: 'Location',
    description: 'Specify the county, sub-county, area, nearest landmark, and GPS coordinates.',
  },
  {
    id: 3,
    label: 'Contact & records',
    shortLabel: 'Contact',
    description: 'Add contact details, verify required channels, and record official MoE numbers.',
  },
  {
    id: 4,
    label: 'Documents',
    shortLabel: 'Documents',
    description: 'Upload required registration and compliance documents (PDF, PNG, JPG, or WebP).',
  },
  {
    id: 5,
    label: 'Campuses & review',
    shortLabel: 'Review',
    description: 'Configure your default campus, optional branches, and review before creating.',
  },
];

const INPUT_BASE =
  'w-full h-10 px-3 rounded-lg border bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 transition-colors';
const READONLY_INPUT_BASE =
  'w-full h-10 px-3 rounded-lg border bg-slate-50 dark:bg-slate-900/70 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 placeholder:font-sans font-mono tabular-nums cursor-default select-text focus:outline-none focus:ring-2 transition-colors';
const INPUT_NORMAL =
  'border-slate-300 dark:border-slate-700 focus:border-[#228B22] focus:ring-[#228B22]/25';
const INPUT_ERROR =
  'border-red-400 dark:border-red-600 focus:border-red-500 focus:ring-red-500/20';

function getEntityInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'OR';
  const parts = cleaned.split(/[\s&.,/()-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return cleaned.slice(0, 2).toUpperCase();
}

function makeDraftBranch(): DraftBranch {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: '',
    code: '',
    codeTouched: false,
    latitude: '',
    longitude: '',
    locating: false,
    locationError: null,
  };
}

export function CreateSchoolPage() {
  const { user, activeContext, contexts, refreshContexts, switchContext } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);

  const [platformOrganizations, setPlatformOrganizations] = useState<Array<{ organizationId: string; organizationName: string }>>([]);

  useEffect(() => {
    if (!isPlatformAdmin) return;
    let cancelled = false;
    apiFetch<{ organizations: OrganizationRecord[] }>('/platform/organizations')
      .then((res) => {
        if (cancelled) return;
        setPlatformOrganizations(
          res.organizations.map((t) => ({ organizationId: t.id, organizationName: t.name }))
        );
      })
      .catch(() => {
        // leave empty; fallback to contexts
      });
    return () => {
      cancelled = true;
    };
  }, [isPlatformAdmin]);

  const organizationContexts = useMemo(() => {
    const map = new Map<string, { organizationId: string; organizationName: string }>();
    for (const c of contexts) {
      if (!map.has(c.organizationId) || c.scope === 'ORGANIZATION') {
        map.set(c.organizationId, { organizationId: c.organizationId, organizationName: c.organizationName });
      }
    }
    if (isPlatformAdmin) {
      for (const t of platformOrganizations) {
        if (!map.has(t.organizationId)) {
          map.set(t.organizationId, t);
        }
      }
    }
    return Array.from(map.values());
  }, [contexts, isPlatformAdmin, platformOrganizations]);

  const [selectedOrganizationId, setSelectedOrganizationId] = useState<string>(
    activeContext?.organizationId ?? contexts[0]?.organizationId ?? ''
  );

  useEffect(() => {
    if (activeContext?.organizationId) {
      setSelectedOrganizationId(activeContext.organizationId);
      return;
    }
    if (!selectedOrganizationId) {
      const fallback = organizationContexts[0]?.organizationId ?? '';
      if (fallback) setSelectedOrganizationId(fallback);
    }
  }, [activeContext?.organizationId, organizationContexts, selectedOrganizationId]);

  const [organizationDetails, setOrganizationDetails] = useState<OrganizationRecord | null>(null);
  const [existingSchools, setExistingSchools] = useState<SchoolWithCount[]>([]);
  const [loadingOrg, setLoadingOrg] = useState(false);
  const [updatingStructure, setUpdatingStructure] = useState(false);

  // School identity & operating model
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [codeTouched, setCodeTouched] = useState(false);
  const [operatingModel, setOperatingModel] = useState<OperatingModel>('STANDALONE');
  const [schoolType, setSchoolType] = useState<SchoolType>('PRIVATE');
  const [motto, setMotto] = useState('');
  const [vision, setVision] = useState('');
  const [mission, setMission] = useState('');

  // Location & jurisdiction
  const [county, setCounty] = useState('');
  const [subCounty, setSubCounty] = useState('');
  const [location, setLocation] = useState('');
  const [nearestLandmark, setNearestLandmark] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  // Contact & verification
  const [phoneNumber, setPhoneNumber] = useState('');
  const [phoneVerified, setPhoneVerified] = useState(false);
  const [phoneVerificationToken, setPhoneVerificationToken] = useState<string | null>(null);
  const [phoneOtpSent, setPhoneOtpSent] = useState(false);
  const [phoneOtp, setPhoneOtp] = useState('');
  const [phoneOtpSending, setPhoneOtpSending] = useState(false);
  const [phoneOtpVerifying, setPhoneOtpVerifying] = useState(false);
  const [phoneOtpError, setPhoneOtpError] = useState<string | null>(null);
  const [phoneOtpResendAt, setPhoneOtpResendAt] = useState<number | null>(null);
  const [phoneOtpPreview, setPhoneOtpPreview] = useState<string | null>(null);
  const [phoneChecking, setPhoneChecking] = useState(false);
  const [phoneAvailable, setPhoneAvailable] = useState(true);
  const [phoneAvailabilityError, setPhoneAvailabilityError] = useState<string | null>(null);
  const [phoneCheckedValue, setPhoneCheckedValue] = useState<string | null>(null);
  const phoneCheckSeqRef = useRef(0);

  const [email, setEmail] = useState('');
  const [emailVerified, setEmailVerified] = useState(false);
  const [emailVerificationToken, setEmailVerificationToken] = useState<string | null>(null);
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailOtp, setEmailOtp] = useState('');
  const [emailOtpSending, setEmailOtpSending] = useState(false);
  const [emailOtpVerifying, setEmailOtpVerifying] = useState(false);
  const [emailOtpError, setEmailOtpError] = useState<string | null>(null);
  const [emailOtpResendAt, setEmailOtpResendAt] = useState<number | null>(null);
  const [emailOtpPreview, setEmailOtpPreview] = useState<string | null>(null);
  const [emailChecking, setEmailChecking] = useState(false);
  const [emailAvailable, setEmailAvailable] = useState(true);
  const [emailAvailabilityError, setEmailAvailabilityError] = useState<string | null>(null);
  const [emailCheckedValue, setEmailCheckedValue] = useState<string | null>(null);
  const emailCheckSeqRef = useRef(0);

  const [otpNow, setOtpNow] = useState(() => Date.now());
  const [requireSchoolEmailVerification, setRequireSchoolEmailVerification] = useState(true);
  const [requireSchoolPhoneVerification, setRequireSchoolPhoneVerification] = useState(true);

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

  const [poAddress, setPoAddress] = useState('');
  const [website, setWebsite] = useState('');

  // Registration & records
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [nemisNumber, setNemisNumber] = useState('');
  const [knecCentreNumber, setKnecCentreNumber] = useState('');
  const [establishedYear, setEstablishedYear] = useState('');

  // Documents
  const [documents, setDocuments] = useState<Partial<Record<SchoolDocumentType, DraftSchoolDocument>>>({});
  const [docErrors, setDocErrors] = useState<Partial<Record<SchoolDocumentType, string>>>({});
  const [docProcessing, setDocProcessing] = useState<SchoolDocumentType | null>(null);
  const [previewDoc, setPreviewDoc] = useState<DocumentPreviewItem | null>(null);
  const docInputRefs = useRef<Partial<Record<SchoolDocumentType, HTMLInputElement | null>>>({});

  // Default campus & extra branches
  const [defaultCampusName, setDefaultCampusName] = useState('');
  const [branches, setBranches] = useState<DraftBranch[]>([]);

  const [currentStep, setCurrentStep] = useState<WizardStep>(1);
  const [highestUnlockedStep, setHighestUnlockedStep] = useState<WizardStep>(1);
  const [stepAttempted, setStepAttempted] = useState<Partial<Record<WizardStep, boolean>>>({});
  const formCardRef = useRef<HTMLFormElement | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const showErrors = Boolean(stepAttempted[currentStep]);

  const [stepChecking, setStepChecking] = useState(false);
  const [schoolNameAvail, setSchoolNameAvail] = useState<{
    available: boolean;
    message: string | null;
  }>({ available: true, message: null });
  const [schoolCodeAvail, setSchoolCodeAvail] = useState<{
    available: boolean;
    message: string | null;
  }>({ available: true, message: null });
  const [schoolRegAvail, setSchoolRegAvail] = useState<{
    available: boolean;
    message: string | null;
  }>({ available: true, message: null });
  const [schoolNemisAvail, setSchoolNemisAvail] = useState<{
    available: boolean;
    message: string | null;
  }>({ available: true, message: null });
  const [schoolKnecAvail, setSchoolKnecAvail] = useState<{
    available: boolean;
    message: string | null;
  }>({ available: true, message: null });

  const effectivePhoneVerified = phoneVerified && Boolean(phoneVerificationToken);
  const effectivePhoneToken = effectivePhoneVerified ? phoneVerificationToken : null;

  const effectiveEmailVerified = emailVerified && Boolean(emailVerificationToken);
  const effectiveEmailToken = effectiveEmailVerified ? emailVerificationToken : null;

  const hasActiveCooldown =
    (typeof emailOtpResendAt === 'number' && emailOtpResendAt > otpNow) ||
    (typeof phoneOtpResendAt === 'number' && phoneOtpResendAt > otpNow);

  useEffect(() => {
    if (!hasActiveCooldown) return;
    const timer = window.setInterval(() => setOtpNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveCooldown]);

  const loadOrganization = useCallback(async () => {
    if (!selectedOrganizationId) {
      setOrganizationDetails(null);
      setExistingSchools([]);
      return;
    }
    setLoadingOrg(true);
    try {
      const [organizationRes, schoolRes] = await Promise.all([
        apiFetch<{ organization: OrganizationRecord; schoolCount: number }>(`/organizations/${selectedOrganizationId}`).catch(
          () => null
        ),
        apiFetch<{ schools: SchoolWithCount[] }>(`/organizations/${selectedOrganizationId}/schools`).catch(
          () => null
        ),
      ]);
      setOrganizationDetails(organizationRes?.organization ?? null);
      setExistingSchools(schoolRes?.schools ?? []);
    } finally {
      setLoadingOrg(false);
    }
  }, [selectedOrganizationId]);

  useEffect(() => {
    void loadOrganization();
  }, [loadOrganization]);

  const activeStructure: OrganizationSchoolStructure =
    organizationDetails?.schoolStructure ?? 'MULTIPLE';
  const singleSchoolLimitReached =
    activeStructure === 'SINGLE' && existingSchools.length >= 1;

  const subCountyOptions = useMemo(
    () => (county ? getSubCountiesForCounty(county) : []),
    [county]
  );

  const trimmedName = name.trim();
  const normalizedCode = code.trim().toUpperCase();
  const trimmedDefaultCampus = defaultCampusName.trim();

  const schoolErrors = useMemo(() => {
    const errs: {
      name?: string;
      code?: string;
      motto?: string;
      vision?: string;
      mission?: string;
      county?: string;
      subCounty?: string;
      location?: string;
      nearestLandmark?: string;
      latitude?: string;
      longitude?: string;
      phoneNumber?: string;
      email?: string;
      website?: string;
      registrationNumber?: string;
      nemisNumber?: string;
      knecCentreNumber?: string;
      establishedYear?: string;
      defaultCampus?: string;
    } = {};

    const currentYear = new Date().getFullYear();

    if (trimmedName.length < 2) {
      errs.name = 'Enter at least 2 characters.';
    } else if (!schoolNameAvail.available) {
      errs.name = schoolNameAvail.message ?? 'This school name is already registered.';
    }
    if (normalizedCode.length < 2) {
      errs.code = 'Enter at least 2 characters.';
    } else if (!CODE_REGEX.test(normalizedCode)) {
      errs.code = 'Use letters, numbers, hyphens, or underscores.';
    } else if (!schoolCodeAvail.available) {
      errs.code = schoolCodeAvail.message ?? 'This school code is already in use.';
    }
    if (!motto.trim()) {
      errs.motto = 'School motto is required.';
    } else if (motto.trim().length > 160) {
      errs.motto = 'Motto must be 160 characters or fewer.';
    }
    if (!vision.trim()) {
      errs.vision = 'School vision is required.';
    } else if (vision.trim().length > 500) {
      errs.vision = 'Vision must be 500 characters or fewer.';
    }
    if (!mission.trim()) {
      errs.mission = 'School mission is required.';
    } else if (mission.trim().length > 500) {
      errs.mission = 'Mission must be 500 characters or fewer.';
    }
    if (county.trim().length < 2) {
      errs.county = 'Select a county.';
    }
    if (subCounty.trim().length < 2) {
      errs.subCounty = 'Select a sub-county.';
    }
    if (location.trim().length < 2) {
      errs.location = 'Enter the area or town.';
    }
    if (nearestLandmark.trim().length < 2) {
      errs.nearestLandmark = 'Enter the nearest landmark.';
    }
    const latRaw = latitude.trim();
    const lngRaw = longitude.trim();
    const latNum = latRaw ? Number(latRaw) : NaN;
    const lngNum = lngRaw ? Number(lngRaw) : NaN;
    if (!latRaw) {
      errs.latitude = 'Latitude is required.';
    } else if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90) {
      errs.latitude = 'Enter a valid latitude (-90 to 90).';
    }
    if (!lngRaw) {
      errs.longitude = 'Longitude is required.';
    } else if (!Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) {
      errs.longitude = 'Enter a valid longitude (-180 to 180).';
    }
    if (!isValidPhoneNumber(phoneNumber)) {
      errs.phoneNumber = 'Enter a valid phone number (at least 7 digits).';
    } else if (!phoneAvailable) {
      errs.phoneNumber = phoneAvailabilityError ?? 'This phone number is already registered.';
    } else if (requireSchoolPhoneVerification && (!effectivePhoneVerified || !effectivePhoneToken)) {
      errs.phoneNumber = 'Verify this phone number using the OTP code.';
    }
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      errs.email = 'School email is required.';
    } else if (!EMAIL_REGEX.test(trimmedEmail)) {
      errs.email = 'Enter a valid email address.';
    } else if (!emailAvailable) {
      errs.email = emailAvailabilityError ?? 'This email address is already registered.';
    } else if (requireSchoolEmailVerification && (!effectiveEmailVerified || !effectiveEmailToken)) {
      errs.email = 'Verify this school email using the OTP code.';
    }
    if (website.trim() && !/^https?:\/\/.+/i.test(website.trim())) {
      errs.website = 'Start with http:// or https://';
    }
    if (registrationNumber.trim().length < 2) {
      errs.registrationNumber = 'Registration / MoE number is required.';
    } else if (!schoolRegAvail.available) {
      errs.registrationNumber =
        schoolRegAvail.message ?? 'This registration / MoE number is already registered.';
    }
    if (nemisNumber.trim() && !REG_CODE_REGEX.test(nemisNumber.trim())) {
      errs.nemisNumber = 'Use letters, numbers, slashes, or hyphens.';
    } else if (nemisNumber.trim() && !schoolNemisAvail.available) {
      errs.nemisNumber = schoolNemisAvail.message ?? 'This NEMIS code is already registered.';
    }
    if (knecCentreNumber.trim() && !REG_CODE_REGEX.test(knecCentreNumber.trim())) {
      errs.knecCentreNumber = 'Use letters, numbers, slashes, or hyphens.';
    } else if (knecCentreNumber.trim() && !schoolKnecAvail.available) {
      errs.knecCentreNumber =
        schoolKnecAvail.message ?? 'This KNEC centre code is already registered.';
    }
    if (establishedYear.trim()) {
      const parsed = Number(establishedYear.trim());
      if (!/^\d{4}$/.test(establishedYear.trim()) || parsed < 1800 || parsed > currentYear) {
        errs.establishedYear = `Enter a year between 1800 and ${currentYear}.`;
      }
    }
    if (trimmedDefaultCampus.length === 1) {
      errs.defaultCampus = 'Enter at least 2 characters or leave blank.';
    }
    return errs;
  }, [
    trimmedName,
    normalizedCode,
    motto,
    vision,
    mission,
    schoolNameAvail.available,
    schoolNameAvail.message,
    schoolCodeAvail.available,
    schoolCodeAvail.message,
    phoneAvailable,
    phoneAvailabilityError,
    emailAvailable,
    emailAvailabilityError,
    schoolRegAvail.available,
    schoolRegAvail.message,
    schoolNemisAvail.available,
    schoolNemisAvail.message,
    schoolKnecAvail.available,
    schoolKnecAvail.message,
    county,
    subCounty,
    location,
    nearestLandmark,
    latitude,
    longitude,
    phoneNumber,
    effectivePhoneVerified,
    effectivePhoneToken,
    requireSchoolPhoneVerification,
    email,
    effectiveEmailVerified,
    effectiveEmailToken,
    requireSchoolEmailVerification,
    website,
    registrationNumber,
    nemisNumber,
    knecCentreNumber,
    establishedYear,
    trimmedDefaultCampus,
  ]);

  const missingRequiredDocs = useMemo(
    () => REQUIRED_SCHOOL_DOC_TYPES.filter((t) => !documents[t]),
    [documents]
  );

  const duplicateBranchCodes = useMemo(() => {
    const counts = new Map<string, number>();
    counts.set('MAIN', 1);
    for (const b of branches) {
      const c = b.code.trim().toUpperCase();
      if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    const dupes = new Set<string>();
    counts.forEach((count, c) => {
      if (count > 1) dupes.add(c);
    });
    return dupes;
  }, [branches]);

  const getBranchErrors = (branch: DraftBranch) => {
    const errs: { name?: string; code?: string; latitude?: string; longitude?: string } = {};
    const bName = branch.name.trim();
    const bCode = branch.code.trim().toUpperCase();
    if (bName.length < 2) errs.name = 'Enter at least 2 characters.';
    if (bCode.length < 2) {
      errs.code = 'Enter at least 2 characters.';
    } else if (!CODE_REGEX.test(bCode)) {
      errs.code = 'Letters, numbers, hyphens, or underscores only.';
    } else if (bCode === 'MAIN') {
      errs.code = 'Code "MAIN" is reserved for the default campus.';
    } else if (duplicateBranchCodes.has(bCode)) {
      errs.code = `Duplicate branch code "${bCode}".`;
    }
    const latRaw = branch.latitude.trim();
    const lngRaw = branch.longitude.trim();
    const latNum = latRaw ? Number(latRaw) : NaN;
    const lngNum = lngRaw ? Number(lngRaw) : NaN;
    if (!latRaw) {
      errs.latitude = 'Latitude is required.';
    } else if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90) {
      errs.latitude = 'Valid range: -90 to 90.';
    }
    if (!lngRaw) {
      errs.longitude = 'Longitude is required.';
    } else if (!Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) {
      errs.longitude = 'Valid range: -180 to 180.';
    }
    return errs;
  };

  const handlePhoneChange = (nextVal: string) => {
    if (normalizePhoneForComparison(nextVal) !== normalizePhoneForComparison(phoneNumber)) {
      phoneCheckSeqRef.current += 1;
      setPhoneVerified(false);
      setPhoneVerificationToken(null);
      setPhoneChecking(false);
      setPhoneAvailable(true);
      setPhoneAvailabilityError(null);
      setPhoneCheckedValue(null);
      setPhoneOtpSent(false);
      setPhoneOtp('');
      setPhoneOtpError(null);
      setPhoneOtpResendAt(null);
      setPhoneOtpPreview(null);
    }
    setPhoneNumber(nextVal);
    if (formError) setFormError(null);
  };

  const handleEmailChange = (nextVal: string) => {
    if (nextVal.trim().toLowerCase() !== email.trim().toLowerCase()) {
      emailCheckSeqRef.current += 1;
      setEmailVerified(false);
      setEmailVerificationToken(null);
      setEmailChecking(false);
      setEmailAvailable(true);
      setEmailAvailabilityError(null);
      setEmailCheckedValue(null);
      setEmailOtpSent(false);
      setEmailOtp('');
      setEmailOtpError(null);
      setEmailOtpResendAt(null);
      setEmailOtpPreview(null);
    }
    setEmail(nextVal);
    if (formError) setFormError(null);
  };

  const handleSendPhoneOtp = async () => {
    if (phoneOtpSending || phoneChecking) return;
    const trimmedPhone = phoneNumber.trim();
    if (!isValidPhoneNumber(trimmedPhone)) {
      setPhoneOtpError('Enter a valid phone number first.');
      return;
    }
    if (!phoneOtpSent || phoneCheckedValue !== trimmedPhone) {
      const seq = ++phoneCheckSeqRef.current;
      setPhoneChecking(true);
      setPhoneOtpError(null);
      setPhoneAvailabilityError(null);
      try {
        const checkRes = await checkFieldAvailability({
          field: 'schoolPhone',
          value: trimmedPhone,
          ...(selectedOrganizationId ? { parentOrganizationId: selectedOrganizationId } : {}),
        });
        if (phoneCheckSeqRef.current !== seq) return;
        setPhoneChecking(false);
        setPhoneCheckedValue(trimmedPhone);
        if (!checkRes.available) {
          setPhoneAvailable(false);
          setPhoneAvailabilityError(checkRes.message ?? 'This phone number is already registered.');
          return;
        }
        setPhoneAvailable(true);
        setPhoneAvailabilityError(null);
        if (checkRes.verified && checkRes.verificationToken) {
          setPhoneVerified(true);
          setPhoneVerificationToken(checkRes.verificationToken);
          setPhoneOtpSent(false);
          setPhoneOtp('');
          setPhoneOtpResendAt(null);
          setPhoneOtpPreview(null);
          notify('success', 'This phone number is already verified.');
          return;
        }
      } catch (err) {
        if (phoneCheckSeqRef.current !== seq) return;
        setPhoneChecking(false);
        setPhoneOtpError(
          err instanceof Error ? err.message : 'Unable to check phone availability. Please try again.'
        );
        return;
      }
    }
    setPhoneOtpSending(true);
    setPhoneOtpError(null);
    try {
      const res = await apiFetch<{
        sent: boolean;
        phoneNumber: string;
        resendCooldownSeconds: number;
        smsDeliveryConfigured: boolean;
        previewOtp?: string;
      }>('/schools/phone-verification/send', {
        method: 'POST',
        body: JSON.stringify({
          phoneNumber: trimmedPhone,
          ...(trimmedName ? { schoolName: trimmedName } : {}),
        }),
      });
      setOtpNow(Date.now());
      setPhoneOtpSent(true);
      setPhoneOtp('');
      setPhoneOtpResendAt(Date.now() + (res.resendCooldownSeconds || 30) * 1000);
      setPhoneOtpPreview(res.previewOtp ?? null);
      notify(
        'success',
        res.smsDeliveryConfigured
          ? `Verification code sent to ${res.phoneNumber}.`
          : 'Verification code generated. Enter it below to verify.'
      );
    } catch (err) {
      setPhoneOtpError(
        err instanceof Error ? err.message : 'Unable to send verification code.'
      );
    } finally {
      setPhoneOtpSending(false);
    }
  };

  const handleConfirmPhoneOtp = async () => {
    if (phoneOtpVerifying) return;
    const digits = phoneOtp.replace(/\D/g, '').slice(0, 6);
    if (digits.length !== 6) {
      setPhoneOtpError('Enter the 6-digit verification code.');
      return;
    }
    setPhoneOtpVerifying(true);
    setPhoneOtpError(null);
    try {
      const res = await apiFetch<{
        verified: boolean;
        phoneNumber: string;
        verificationToken: string;
      }>('/schools/phone-verification/confirm', {
        method: 'POST',
        body: JSON.stringify({
          phoneNumber: phoneNumber.trim(),
          otp: digits,
        }),
      });
      setPhoneVerified(true);
      setPhoneVerificationToken(res.verificationToken);
      setPhoneOtpSent(false);
      setPhoneOtp('');
      setPhoneOtpResendAt(null);
      setPhoneOtpPreview(null);
      notify('success', `Phone number "${res.phoneNumber}" verified.`);
    } catch (err) {
      setPhoneOtpError(
        err instanceof Error ? err.message : 'Unable to verify code. Please try again.'
      );
    } finally {
      setPhoneOtpVerifying(false);
    }
  };

  const handleSendEmailOtp = async () => {
    if (emailOtpSending || emailChecking) return;
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
      setEmailOtpError('Enter a valid school email address first.');
      return;
    }
    if (!emailOtpSent || emailCheckedValue !== normalizedEmail) {
      const seq = ++emailCheckSeqRef.current;
      setEmailChecking(true);
      setEmailOtpError(null);
      setEmailAvailabilityError(null);
      try {
        const checkRes = await checkFieldAvailability({
          field: 'schoolEmail',
          value: normalizedEmail,
          ...(selectedOrganizationId ? { parentOrganizationId: selectedOrganizationId } : {}),
        });
        if (emailCheckSeqRef.current !== seq) return;
        setEmailChecking(false);
        setEmailCheckedValue(normalizedEmail);
        if (!checkRes.available) {
          setEmailAvailable(false);
          setEmailAvailabilityError(checkRes.message ?? 'This email address is already registered.');
          return;
        }
        setEmailAvailable(true);
        setEmailAvailabilityError(null);
        if (checkRes.verified && checkRes.verificationToken) {
          setEmailVerified(true);
          setEmailVerificationToken(checkRes.verificationToken);
          setEmailOtpSent(false);
          setEmailOtp('');
          setEmailOtpResendAt(null);
          setEmailOtpPreview(null);
          notify('success', 'This email address is already verified.');
          return;
        }
      } catch (err) {
        if (emailCheckSeqRef.current !== seq) return;
        setEmailChecking(false);
        setEmailOtpError(
          err instanceof Error ? err.message : 'Unable to check email availability. Please try again.'
        );
        return;
      }
    }
    setEmailOtpSending(true);
    setEmailOtpError(null);
    try {
      const res = await apiFetch<{
        sent: boolean;
        email: string;
        resendCooldownSeconds: number;
        emailDeliveryConfigured: boolean;
        previewOtp?: string;
      }>('/schools/email-verification/send', {
        method: 'POST',
        body: JSON.stringify({
          email: normalizedEmail,
          ...(trimmedName ? { schoolName: trimmedName } : {}),
        }),
      });
      setOtpNow(Date.now());
      setEmailOtpSent(true);
      setEmailOtp('');
      setEmailOtpResendAt(Date.now() + (res.resendCooldownSeconds || 30) * 1000);
      setEmailOtpPreview(res.previewOtp ?? null);
      notify(
        'success',
        res.emailDeliveryConfigured
          ? `Verification code sent to ${res.email}.`
          : 'Verification code generated. Enter it below to verify.'
      );
    } catch (err) {
      setEmailOtpError(
        err instanceof Error ? err.message : 'Unable to send verification code.'
      );
    } finally {
      setEmailOtpSending(false);
    }
  };

  const handleConfirmEmailOtp = async () => {
    if (emailOtpVerifying) return;
    const normalizedEmail = email.trim().toLowerCase();
    const digits = emailOtp.replace(/\D/g, '').slice(0, 6);
    if (digits.length !== 6) {
      setEmailOtpError('Enter the 6-digit verification code.');
      return;
    }
    setEmailOtpVerifying(true);
    setEmailOtpError(null);
    try {
      const res = await apiFetch<{
        verified: boolean;
        email: string;
        verificationToken: string;
      }>('/schools/email-verification/confirm', {
        method: 'POST',
        body: JSON.stringify({
          email: normalizedEmail,
          otp: digits,
        }),
      });
      setEmailVerified(true);
      setEmailVerificationToken(res.verificationToken);
      setEmailOtpSent(false);
      setEmailOtp('');
      setEmailOtpResendAt(null);
      setEmailOtpPreview(null);
      notify('success', `School email "${res.email}" verified.`);
    } catch (err) {
      setEmailOtpError(
        err instanceof Error ? err.message : 'Unable to verify code. Please try again.'
      );
    } finally {
      setEmailOtpVerifying(false);
    }
  };

  const handleCaptureLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationError('Geolocation is not available in this browser.');
      return;
    }
    setLocating(true);
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(6));
        setLongitude(pos.coords.longitude.toFixed(6));
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        setLocationError(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied. Allow location access or enter coordinates manually.'
            : 'Unable to fetch GPS coordinates. Enter them manually or try again.'
        );
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const handleCaptureBranchLocation = (key: string) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      handleUpdateBranch(key, { locationError: 'Geolocation is not available in this browser.' });
      return;
    }
    handleUpdateBranch(key, { locating: true, locationError: null });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        handleUpdateBranch(key, {
          latitude: pos.coords.latitude.toFixed(6),
          longitude: pos.coords.longitude.toFixed(6),
          locating: false,
          locationError: null,
        });
      },
      (err) => {
        handleUpdateBranch(key, {
          locating: false,
          locationError:
            err.code === err.PERMISSION_DENIED
              ? 'Location permission denied.'
              : 'Unable to fetch GPS coordinates.',
        });
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const handleDocFile = async (docType: SchoolDocumentType, file: File | undefined) => {
    if (!file) return;
    setDocErrors((prev) => {
      const next = { ...prev };
      delete next[docType];
      return next;
    });
    setDocProcessing(docType);
    try {
      const doc = await readSchoolDocumentFile(file, docType);
      setDocuments((prev) => ({ ...prev, [docType]: doc }));
      if (formError) setFormError(null);
    } catch (err) {
      setDocErrors((prev) => ({
        ...prev,
        [docType]: err instanceof Error ? err.message : 'Unable to upload document.',
      }));
    } finally {
      setDocProcessing(null);
      const el = docInputRefs.current[docType];
      if (el) el.value = '';
    }
  };

  const handleRemoveDoc = (docType: SchoolDocumentType) => {
    setDocuments((prev) => {
      const next = { ...prev };
      delete next[docType];
      return next;
    });
    setDocErrors((prev) => {
      const next = { ...prev };
      delete next[docType];
      return next;
    });
  };

  const handleModelChange = (next: OperatingModel) => {
    setOperatingModel(next);
    if (next === 'STANDALONE') {
      setBranches([]);
    }
    setFormError(null);
  };

  const handleAddBranch = () => {
    setBranches((prev) => [...prev, makeDraftBranch()]);
    setFormError(null);
  };

  const handleUpdateBranch = (key: string, patch: Partial<DraftBranch>) => {
    setBranches((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row;
        const next = { ...row, ...patch };
        if (patch.name !== undefined && !row.codeTouched && patch.code === undefined) {
          next.code = suggestCampusCode(patch.name);
        }
        return next;
      })
    );
    setFormError(null);
  };

  const handleRemoveBranch = (key: string) => {
    setBranches((prev) => prev.filter((row) => row.key !== key));
  };

  const handleEnableMultipleSchools = async () => {
    if (!selectedOrganizationId || !isPlatformAdmin) return;
    setUpdatingStructure(true);
    try {
      const res = await apiFetch<{ organization: OrganizationRecord }>(`/organizations/${selectedOrganizationId}`, {
        method: 'PATCH',
        body: JSON.stringify({ schoolStructure: 'MULTIPLE' }),
      });
      setOrganizationDetails(res.organization);
      notify('success', 'Organization updated to allow multiple schools.');
    } catch (err) {
      notify(
        'error',
        err instanceof Error ? err.message : 'Unable to update organization structure.'
      );
    } finally {
      setUpdatingStructure(false);
    }
  };

  const scrollToWizardTop = () => {
    window.requestAnimationFrame(() => {
      formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const getStepValidationError = (step: WizardStep): string | null => {
    if (step === 1) {
      if (!selectedOrganizationId) return 'Select a parent organization first.';
      if (schoolErrors.name || schoolErrors.code || schoolErrors.motto || schoolErrors.vision || schoolErrors.mission) {
        return 'Complete all required school identity fields (name, code, motto, vision, and mission) to continue.';
      }
      return null;
    }
    if (step === 2) {
      if (
        schoolErrors.county ||
        schoolErrors.subCounty ||
        schoolErrors.location ||
        schoolErrors.nearestLandmark ||
        schoolErrors.latitude ||
        schoolErrors.longitude
      ) {
        return 'Complete all required location fields and GPS coordinates to continue.';
      }
      return null;
    }
    if (step === 3) {
      if (
        schoolErrors.phoneNumber ||
        schoolErrors.email ||
        schoolErrors.website ||
        schoolErrors.registrationNumber ||
        schoolErrors.nemisNumber ||
        schoolErrors.knecCentreNumber ||
        schoolErrors.establishedYear
      ) {
        return 'Fix the highlighted contact, verification, or registration fields to continue.';
      }
      return null;
    }
    if (step === 4) {
      if (missingRequiredDocs.length > 0) {
        return `Upload all ${REQUIRED_SCHOOL_DOC_TYPES.length} required school documents (${missingRequiredDocs.length} remaining).`;
      }
      return null;
    }
    if (schoolErrors.defaultCampus) {
      return 'Enter at least 2 characters for the default campus name or leave it blank.';
    }
    const activeBranches = operatingModel === 'MULTI_CAMPUS' ? branches : [];
    const branchHasError = activeBranches.some((b) => Object.keys(getBranchErrors(b)).length > 0);
    if (branchHasError) {
      return 'Fix the highlighted branch details or remove incomplete rows.';
    }
    return null;
  };

  const checkStep1Availability = async (): Promise<string | null> => {
    if (!selectedOrganizationId) return 'Select a parent organization first.';
    const [nameRes, codeRes] = await Promise.all([
      checkFieldAvailability({
        field: 'schoolName',
        value: trimmedName,
        parentOrganizationId: selectedOrganizationId,
      }),
      checkFieldAvailability({
        field: 'schoolCode',
        value: normalizedCode,
        parentOrganizationId: selectedOrganizationId,
      }),
    ]);
    setSchoolNameAvail({
      available: nameRes.available,
      message: nameRes.available
        ? null
        : (nameRes.message ?? 'This school name is already registered.'),
    });
    setSchoolCodeAvail({
      available: codeRes.available,
      message: codeRes.available
        ? null
        : (codeRes.message ?? 'This school code is already in use.'),
    });
    if (!nameRes.available) {
      return nameRes.message ?? 'This school name is already registered.';
    }
    if (!codeRes.available) {
      return codeRes.message ?? 'This school code is already in use.';
    }
    return null;
  };

  const checkStep3Availability = async (): Promise<string | null> => {
    if (!selectedOrganizationId) return 'Select a parent organization first.';
    const trimmedPhone = phoneNumber.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedReg = registrationNumber.trim();
    const trimmedNemis = nemisNumber.trim().toUpperCase();
    const trimmedKnec = knecCentreNumber.trim().toUpperCase();
    const [phoneRes, emailRes, regRes, nemisRes, knecRes] = await Promise.all([
      trimmedPhone
        ? checkFieldAvailability({
            field: 'schoolPhone',
            value: trimmedPhone,
            parentOrganizationId: selectedOrganizationId,
          })
        : Promise.resolve(null),
      trimmedEmail
        ? checkFieldAvailability({
            field: 'schoolEmail',
            value: trimmedEmail,
            parentOrganizationId: selectedOrganizationId,
          })
        : Promise.resolve(null),
      checkFieldAvailability({
        field: 'registrationNumber',
        value: trimmedReg,
        parentOrganizationId: selectedOrganizationId,
      }),
      trimmedNemis
        ? checkFieldAvailability({
            field: 'nemisNumber',
            value: trimmedNemis,
            parentOrganizationId: selectedOrganizationId,
          })
        : Promise.resolve(null),
      trimmedKnec
        ? checkFieldAvailability({
            field: 'knecCentreNumber',
            value: trimmedKnec,
            parentOrganizationId: selectedOrganizationId,
          })
        : Promise.resolve(null),
    ]);
    if (phoneRes) {
      setPhoneCheckedValue(trimmedPhone);
      setPhoneAvailable(phoneRes.available);
      setPhoneAvailabilityError(
        phoneRes.available
          ? null
          : (phoneRes.message ?? 'This phone number is already registered.')
      );
    }
    if (emailRes) {
      setEmailCheckedValue(trimmedEmail);
      setEmailAvailable(emailRes.available);
      setEmailAvailabilityError(
        emailRes.available
          ? null
          : (emailRes.message ?? 'This email address is already registered.')
      );
    }
    setSchoolRegAvail({
      available: regRes.available,
      message: regRes.available
        ? null
        : (regRes.message ?? 'This registration / MoE number is already registered.'),
    });
    setSchoolNemisAvail({
      available: nemisRes ? nemisRes.available : true,
      message:
        nemisRes && !nemisRes.available
          ? (nemisRes.message ?? 'This NEMIS code is already registered.')
          : null,
    });
    setSchoolKnecAvail({
      available: knecRes ? knecRes.available : true,
      message:
        knecRes && !knecRes.available
          ? (knecRes.message ?? 'This KNEC centre code is already registered.')
          : null,
    });
    if (phoneRes && !phoneRes.available) {
      return phoneRes.message ?? 'This phone number is already registered.';
    }
    if (emailRes && !emailRes.available) {
      return emailRes.message ?? 'This email address is already registered.';
    }
    if (!regRes.available) {
      return regRes.message ?? 'This registration / MoE number is already registered.';
    }
    if (nemisRes && !nemisRes.available) {
      return nemisRes.message ?? 'This NEMIS code is already registered.';
    }
    if (knecRes && !knecRes.available) {
      return knecRes.message ?? 'This KNEC centre code is already registered.';
    }
    return null;
  };

  const goToStep = async (target: WizardStep) => {
    if (target === currentStep || stepChecking || submitting) return;
    if (target < currentStep || target <= highestUnlockedStep) {
      setFormError(null);
      setCurrentStep(target);
      scrollToWizardTop();
      return;
    }
    // Validate sequential steps up to target
    for (let s = currentStep; s < target; s += 1) {
      const stepId = s as WizardStep;
      const err = getStepValidationError(stepId);
      if (err) {
        setStepAttempted((prev) => ({ ...prev, [stepId]: true }));
        setCurrentStep(stepId);
        setFormError(err);
        scrollToWizardTop();
        return;
      }
      if (stepId === 1 || stepId === 3) {
        setStepChecking(true);
        setFormError(null);
        try {
          const availErr =
            stepId === 1
              ? await checkStep1Availability()
              : await checkStep3Availability();
          if (availErr) {
            setStepAttempted((prev) => ({ ...prev, [stepId]: true }));
            setCurrentStep(stepId);
            setFormError(availErr);
            scrollToWizardTop();
            return;
          }
        } catch (checkErr) {
          setStepAttempted((prev) => ({ ...prev, [stepId]: true }));
          setCurrentStep(stepId);
          setFormError(
            checkErr instanceof Error
              ? checkErr.message
              : 'Unable to check availability. Please try again.'
          );
          scrollToWizardTop();
          return;
        } finally {
          setStepChecking(false);
        }
      }
    }
    setFormError(null);
    setHighestUnlockedStep((prev) => (target > prev ? target : prev));
    setCurrentStep(target);
    scrollToWizardTop();
  };

  const handleNextStep = async () => {
    if (stepChecking || submitting) return;
    const err = getStepValidationError(currentStep);
    if (err) {
      setStepAttempted((prev) => ({ ...prev, [currentStep]: true }));
      setFormError(err);
      return;
    }
    if (currentStep === 1 || currentStep === 3) {
      setStepChecking(true);
      setFormError(null);
      try {
        const availErr =
          currentStep === 1
            ? await checkStep1Availability()
            : await checkStep3Availability();
        if (availErr) {
          setStepAttempted((prev) => ({ ...prev, [currentStep]: true }));
          setFormError(availErr);
          return;
        }
      } catch (checkErr) {
        setStepAttempted((prev) => ({ ...prev, [currentStep]: true }));
        setFormError(
          checkErr instanceof Error
            ? checkErr.message
            : 'Unable to check availability. Please try again.'
        );
        return;
      } finally {
        setStepChecking(false);
      }
    }
    setFormError(null);
    if (currentStep < 5) {
      const next = (currentStep + 1) as WizardStep;
      setHighestUnlockedStep((prev) => (next > prev ? next : prev));
      setCurrentStep(next);
      scrollToWizardTop();
    }
  };

  const handlePrevStep = () => {
    if (currentStep <= 1 || stepChecking || submitting) return;
    setFormError(null);
    setCurrentStep((prev) => (prev - 1) as WizardStep);
    scrollToWizardTop();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (stepChecking || submitting) return;
    if (currentStep < 5) {
      await handleNextStep();
      return;
    }

    setStepAttempted({ 1: true, 2: true, 3: true, 4: true, 5: true });
    setFormError(null);

    for (const step of [1, 2, 3, 4, 5] as WizardStep[]) {
      const err = getStepValidationError(step);
      if (err) {
        setCurrentStep(step);
        setFormError(err);
        scrollToWizardTop();
        return;
      }
    }

    setSubmitting(true);
    try {
      const [step1Err, step3Err] = await Promise.all([
        checkStep1Availability(),
        checkStep3Availability(),
      ]);
      if (step1Err) {
        setCurrentStep(1);
        setFormError(step1Err);
        scrollToWizardTop();
        setSubmitting(false);
        return;
      }
      if (step3Err) {
        setCurrentStep(3);
        setFormError(step3Err);
        scrollToWizardTop();
        setSubmitting(false);
        return;
      }
    } catch (checkErr) {
      setFormError(
        checkErr instanceof Error
          ? checkErr.message
          : 'Unable to check availability. Please try again.'
      );
      setSubmitting(false);
      return;
    }

    const activeBranches = operatingModel === 'MULTI_CAMPUS' ? branches : [];

    let createdSchoolId: string | null = null;
    try {
      const docsPayload = Object.values(documents).filter(
        (doc): doc is DraftSchoolDocument => Boolean(doc)
      );
      const created = await apiFetch<{ school: SchoolRecord }>(
        `/organizations/${selectedOrganizationId}/schools`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: trimmedName,
            code: normalizedCode,
            operatingModel,
            schoolType,
            motto: motto.trim(),
            vision: vision.trim(),
            mission: mission.trim(),
            ...(trimmedDefaultCampus ? { defaultCampusName: trimmedDefaultCampus } : {}),
            county: county.trim(),
            subCounty: subCounty.trim(),
            location: location.trim(),
            nearestLandmark: nearestLandmark.trim(),
            latitude: Number(Number(latitude.trim()).toFixed(6)),
            longitude: Number(Number(longitude.trim()).toFixed(6)),
            phoneNumber: phoneNumber.trim(),
            email: email.trim().toLowerCase(),
            ...(poAddress.trim() ? { poAddress: poAddress.trim() } : {}),
            ...(website.trim() ? { website: website.trim() } : {}),
            registrationNumber: registrationNumber.trim(),
            ...(nemisNumber.trim() ? { nemisNumber: nemisNumber.trim().toUpperCase() } : {}),
            ...(knecCentreNumber.trim() ? { knecCentreNumber: knecCentreNumber.trim().toUpperCase() } : {}),
            ...(establishedYear.trim() ? { establishedYear: Number(establishedYear.trim()) } : {}),
            documents: docsPayload,
            ...(requireSchoolEmailVerification && effectiveEmailToken
              ? { emailVerificationToken: effectiveEmailToken }
              : {}),
            ...(requireSchoolPhoneVerification && effectivePhoneToken
              ? { phoneVerificationToken: effectivePhoneToken }
              : {}),
          }),
        }
      );
      createdSchoolId = created.school.id;

      let branchesAdded = 0;
      const failedBranches: string[] = [];
      for (const b of activeBranches) {
        try {
          await apiFetch(`/schools/${createdSchoolId}/campuses`, {
            method: 'POST',
            body: JSON.stringify({
              name: b.name.trim(),
              code: b.code.trim().toUpperCase(),
              latitude: Number(Number(b.latitude.trim()).toFixed(6)),
              longitude: Number(Number(b.longitude.trim()).toFixed(6)),
            }),
          });
          branchesAdded += 1;
        } catch {
          failedBranches.push(b.name.trim());
        }
      }

      const nextContexts = await refreshContexts();
      const matchingOrganizationCtx = nextContexts.find(
        (c) => c.organizationId === selectedOrganizationId && c.schoolId === createdSchoolId
      );
      if (matchingOrganizationCtx && activeContext?.organizationId !== selectedOrganizationId) {
        await switchContext(matchingOrganizationCtx).catch(() => undefined);
      }

      if (failedBranches.length > 0) {
        notify(
          'error',
          `School "${trimmedName}" created, but some branches could not be added: ${failedBranches.join(', ')}.`
        );
      } else if (branchesAdded > 0) {
        notify(
          'success',
          `School "${trimmedName}" created with ${branchesAdded + 1} campuses.`
        );
      } else {
        notify('success', `School "${trimmedName}" created with a default campus.`);
      }
      navigate('/app/schools');
    } catch (err) {
      if (createdSchoolId) {
        await refreshContexts();
        navigate('/app/schools');
        return;
      }
      setFormError(err instanceof Error ? err.message : 'Unable to create school.');
    } finally {
      setSubmitting(false);
    }
  };

  const orgName =
    organizationDetails?.name ??
    organizationContexts.find((c) => c.organizationId === selectedOrganizationId)?.organizationName ??
    'Organization';

  const resolvedDefaultCampusLabel =
    trimmedDefaultCampus ||
    (operatingModel === 'STANDALONE'
      ? `${trimmedName || 'School'} (Main)`
      : 'Main Campus');

  const previewBranchCount = operatingModel === 'MULTI_CAMPUS' ? 1 + branches.length : 1;
  const previewJurisdiction = [county.trim(), subCounty.trim()].filter(Boolean).join(', ');

  const identityReady =
    !schoolErrors.name &&
    !schoolErrors.code &&
    !schoolErrors.motto &&
    !schoolErrors.vision &&
    !schoolErrors.mission;
  const locationReady =
    !schoolErrors.county &&
    !schoolErrors.subCounty &&
    !schoolErrors.location &&
    !schoolErrors.nearestLandmark &&
    !schoolErrors.latitude &&
    !schoolErrors.longitude;
  const contactReady =
    !schoolErrors.phoneNumber &&
    !schoolErrors.email &&
    !schoolErrors.website &&
    (!requireSchoolPhoneVerification || phoneVerified) &&
    (!requireSchoolEmailVerification || emailVerified);
  const regulatoryReady =
    !schoolErrors.registrationNumber &&
    !schoolErrors.nemisNumber &&
    !schoolErrors.knecCentreNumber &&
    !schoolErrors.establishedYear;
  const docsReady = missingRequiredDocs.length === 0;
  const uploadedRequiredCount = REQUIRED_SCHOOL_DOC_TYPES.length - missingRequiredDocs.length;
  const activeBranchesCount = operatingModel === 'MULTI_CAMPUS' ? branches.length : 0;
  const branchesReady =
    !schoolErrors.defaultCampus &&
    (operatingModel !== 'MULTI_CAMPUS' ||
      branches.every((b) => Object.keys(getBranchErrors(b)).length === 0));

  const stepComplete: Record<WizardStep, boolean> = {
    1: Boolean(selectedOrganizationId) && identityReady,
    2: locationReady,
    3: contactReady && regulatoryReady,
    4: docsReady,
    5: Boolean(selectedOrganizationId) && identityReady && locationReady && contactReady && regulatoryReady && docsReady && branchesReady,
  };
  const completedStepsCount = ([1, 2, 3, 4, 5] as WizardStep[]).filter((s) => stepComplete[s]).length;
  const activeStepMeta = WIZARD_STEPS[currentStep - 1];

  return (
    <AppShell
      title="Create school"
      breadcrumb="Schools"
      actions={
        <button
          type="button"
          onClick={() => navigate('/app/schools')}
          className="h-9 px-3.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to schools</span>
        </button>
      }
    >
      {!selectedOrganizationId ? (
        <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-8 sm:p-12 text-center">
          <div className="w-12 h-12 rounded-xl bg-[#228B22]/10 text-[#228B22] dark:text-[#4ade80] flex items-center justify-center mx-auto">
            <Building2 className="w-6 h-6" />
          </div>
          <h2 className="mt-4 font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Create an organization first
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Every school belongs to an organization. Create your organization first and include your initial school right away.
          </p>
          <button
            type="button"
            onClick={() => navigate('/app/organizations/new')}
            className="mt-6 h-10 px-5 text-sm font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors whitespace-nowrap"
          >
            Create organization
          </button>
        </section>
      ) : singleSchoolLimitReached && !loadingOrg ? (
        <section className="border border-[#FF6347]/35 rounded-xl bg-white dark:bg-slate-900 p-6 sm:p-8 max-w-2xl">
          <div className="flex items-start gap-4">
            <div className="w-10 h-10 rounded-lg bg-[#FF6347]/10 text-[#D94E35] dark:text-[#FF8A75] flex items-center justify-center shrink-0">
              <School className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Single-school organization limit reached
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {orgName} is configured for a single school and already has{' '}
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {existingSchools[0]?.name}
                </span>
                . {isPlatformAdmin
                  ? 'As a platform administrator, you can enable multiple schools below to continue.'
                  : 'Only a platform administrator can allow multiple schools after creation. You can still add branches or campuses to your existing school.'}
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                {isPlatformAdmin && (
                  <button
                    type="button"
                    disabled={updatingStructure}
                    onClick={handleEnableMultipleSchools}
                    className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors disabled:opacity-60 whitespace-nowrap"
                  >
                    {updatingStructure ? 'Updating…' : 'Allow multiple schools'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigate('/app/schools')}
                  className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  Back to schools
                </button>
              </div>
            </div>
          </div>
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Multi-step Wizard */}
          <form
            ref={formCardRef}
            onSubmit={handleSubmit}
            noValidate
            className="lg:col-span-8 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden scroll-mt-20"
          >
            {/* Stepper Header */}
            <div className="px-5 sm:px-6 pt-5 pb-4 border-b border-slate-100 dark:border-slate-800">
              {/* Desktop horizontal stepper */}
              <nav aria-label="Create school steps" className="hidden sm:block">
                <ol className="flex items-start justify-between gap-2">
                  {WIZARD_STEPS.map((step, idx) => {
                    const isActive = step.id === currentStep;
                    const isDone = stepComplete[step.id] && step.id !== currentStep;
                    const isLast = idx === WIZARD_STEPS.length - 1;
                    return (
                      <li key={step.id} className="relative flex-1 min-w-0">
                        {!isLast && (
                          <span
                            aria-hidden="true"
                            className={`absolute left-[calc(50%+16px)] right-[calc(-50%+16px)] top-3.5 h-px transition-colors ${
                              stepComplete[step.id]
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
                                : isDone
                                  ? 'bg-[#228B22] text-white'
                                  : stepAttempted[step.id] && !stepComplete[step.id]
                                    ? 'border border-red-400 text-red-600 dark:text-red-400 bg-white dark:bg-slate-900'
                                    : 'border border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900 group-hover:border-[#228B22]/50'
                            }`}
                          >
                            {isDone ? <Check className="w-3.5 h-3.5" /> : step.id}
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

              {/* Mobile compact progress indicator */}
              <div className="sm:hidden space-y-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    <span className="font-mono tabular-nums text-[#1B6E1B] dark:text-[#4ade80]">
                      Step {currentStep} of {WIZARD_STEPS.length}
                    </span>
                    <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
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

            {/* Active Step Title Band */}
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

            {/* STEP 1: School Profile */}
            {currentStep === 1 && (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {/* Parent Organization Context */}
            <div className="px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 flex items-center justify-center shrink-0 overflow-hidden">
                  {organizationDetails?.logoUrl ? (
                    <img
                      src={organizationDetails.logoUrl}
                      alt={orgName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="font-display text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80]">
                      {getEntityInitials(orgName)}
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Parent organization
                  </p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {orgName}
                  </p>
                </div>
              </div>

              {organizationContexts.length > 1 && (
                <select
                  aria-label="Select organization"
                  value={selectedOrganizationId}
                  onChange={(e) => {
                    setSelectedOrganizationId(e.target.value);
                    phoneCheckSeqRef.current += 1;
                    emailCheckSeqRef.current += 1;
                    setPhoneAvailable(true);
                    setPhoneAvailabilityError(null);
                    setPhoneCheckedValue(null);
                    setPhoneChecking(false);
                    setPhoneVerified(false);
                    setPhoneVerificationToken(null);
                    setPhoneOtpSent(false);
                    setPhoneOtp('');
                    setPhoneOtpError(null);
                    setEmailAvailable(true);
                    setEmailAvailabilityError(null);
                    setEmailCheckedValue(null);
                    setEmailChecking(false);
                    setEmailVerified(false);
                    setEmailVerificationToken(null);
                    setEmailOtpSent(false);
                    setEmailOtp('');
                    setEmailOtpError(null);
                    setSchoolNameAvail({ available: true, message: null });
                    setSchoolCodeAvail({ available: true, message: null });
                    setSchoolRegAvail({ available: true, message: null });
                    setSchoolNemisAvail({ available: true, message: null });
                    setSchoolKnecAvail({ available: true, message: null });
                  }}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                >
                  {organizationContexts.map((c) => (
                    <option key={c.organizationId} value={c.organizationId}>
                      {c.organizationName}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Section 1: School Identity */}
            <div className="p-6 space-y-4">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  School identity
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Give the school a recognizable name and a unique short code within {orgName}.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <FormFieldLabel htmlFor="new-school-name" label="School name" required />
                  <input
                    id="new-school-name"
                    type="text"
                    required
                    aria-required="true"
                    aria-invalid={Boolean(!schoolNameAvail.available || (showErrors && schoolErrors.name))}
                    autoFocus
                    value={name}
                    onChange={(e) => {
                      const next = e.target.value;
                      setName(next);
                      setSchoolNameAvail({ available: true, message: null });
                      if (!codeTouched) {
                        setCode(suggestSchoolCode(next));
                        setSchoolCodeAvail({ available: true, message: null });
                      }
                      if (formError) setFormError(null);
                    }}
                    placeholder="e.g. Kilimani Academy"
                    className={`${INPUT_BASE} ${
                      !schoolNameAvail.available || (showErrors && schoolErrors.name)
                        ? INPUT_ERROR
                        : INPUT_NORMAL
                    }`}
                  />
                  {(!schoolNameAvail.available || (showErrors && schoolErrors.name)) && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {!schoolNameAvail.available ? schoolNameAvail.message : schoolErrors.name}
                    </p>
                  )}
                </div>

                <div>
                  <FormFieldLabel htmlFor="new-school-code" label="School code" required />
                  <input
                    id="new-school-code"
                    type="text"
                    required
                    aria-required="true"
                    aria-invalid={Boolean(!schoolCodeAvail.available || (showErrors && schoolErrors.code))}
                    value={code}
                    onChange={(e) => {
                      setCodeTouched(true);
                      setCode(e.target.value.toUpperCase());
                      setSchoolCodeAvail({ available: true, message: null });
                      if (formError) setFormError(null);
                    }}
                    placeholder="KA-01"
                    className={`${INPUT_BASE} font-mono uppercase ${
                      !schoolCodeAvail.available || (showErrors && schoolErrors.code)
                        ? INPUT_ERROR
                        : INPUT_NORMAL
                    }`}
                  />
                  {(!schoolCodeAvail.available || (showErrors && schoolErrors.code)) && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {!schoolCodeAvail.available ? schoolCodeAvail.message : schoolErrors.code}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <FormFieldLabel
                  htmlFor="new-school-motto"
                  label="School motto"
                  required
                  meta={`${motto.length}/160`}
                />
                <input
                  id="new-school-motto"
                  type="text"
                  required
                  aria-required="true"
                  maxLength={160}
                  aria-invalid={Boolean(showErrors && schoolErrors.motto)}
                  value={motto}
                  onChange={(e) => {
                    setMotto(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="e.g. Excellence, Integrity & Service"
                  className={`${INPUT_BASE} ${
                    showErrors && schoolErrors.motto ? INPUT_ERROR : INPUT_NORMAL
                  }`}
                />
                {showErrors && schoolErrors.motto && (
                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                    {schoolErrors.motto}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <FormFieldLabel
                    htmlFor="new-school-vision"
                    label="School vision"
                    required
                    meta={`${vision.length}/500`}
                  />
                  <textarea
                    id="new-school-vision"
                    rows={3}
                    required
                    aria-required="true"
                    maxLength={500}
                    aria-invalid={Boolean(showErrors && schoolErrors.vision)}
                    value={vision}
                    onChange={(e) => {
                      setVision(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="The future your school aspires to shape for learners."
                    className={`w-full px-3 py-2.5 rounded-lg border bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 resize-none transition-colors focus:outline-none focus:ring-2 ${
                      showErrors && schoolErrors.vision ? INPUT_ERROR : INPUT_NORMAL
                    }`}
                  />
                  {showErrors && schoolErrors.vision && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {schoolErrors.vision}
                    </p>
                  )}
                </div>

                <div>
                  <FormFieldLabel
                    htmlFor="new-school-mission"
                    label="School mission"
                    required
                    meta={`${mission.length}/500`}
                  />
                  <textarea
                    id="new-school-mission"
                    rows={3}
                    required
                    aria-required="true"
                    maxLength={500}
                    aria-invalid={Boolean(showErrors && schoolErrors.mission)}
                    value={mission}
                    onChange={(e) => {
                      setMission(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="How your school delivers quality education every day."
                    className={`w-full px-3 py-2.5 rounded-lg border bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 resize-none transition-colors focus:outline-none focus:ring-2 ${
                      showErrors && schoolErrors.mission ? INPUT_ERROR : INPUT_NORMAL
                    }`}
                  />
                  {showErrors && schoolErrors.mission && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {schoolErrors.mission}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Section 2: Operating Model & Type */}
            <div className="p-6 space-y-4">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Operating model
                  <span className="ml-0.5 text-red-600 dark:text-red-400 font-semibold" aria-hidden="true">*</span>
                  <span className="sr-only"> (required)</span>
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Choose whether this school runs from a single location or multiple branches. You can upgrade a standalone school later anytime.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {([
                  {
                    value: 'STANDALONE' as OperatingModel,
                    title: 'Standalone',
                    description: 'Single site with no branch switcher needed. Best for one campus.',
                    icon: MapPin,
                  },
                  {
                    value: 'MULTI_CAMPUS' as OperatingModel,
                    title: 'Multi-campus',
                    description: 'Multiple branches under one school with shared leadership oversight.',
                    icon: GitBranch,
                  },
                ]).map((opt) => {
                  const selected = operatingModel === opt.value;
                  const Icon = opt.icon;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleModelChange(opt.value)}
                      className={`text-left rounded-lg border p-4 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] ${
                        selected
                          ? 'border-[#228B22] bg-[#228B22]/[0.05]'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              selected
                                ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                                : 'text-slate-400 dark:text-slate-500'
                            }`}
                          />
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {opt.title}
                          </span>
                        </div>
                        <span
                          className={`mt-0.5 w-3.5 h-3.5 rounded-full border-2 shrink-0 ${
                            selected
                              ? 'border-[#228B22] bg-[#228B22]'
                              : 'border-slate-300 dark:border-slate-600'
                          }`}
                        />
                      </div>
                      <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        {opt.description}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="pt-2">
                <FormFieldLabel label="School type" required className="mb-2" />
                <div className="grid grid-cols-2 gap-3">
                  {([
                    {
                      value: 'PRIVATE' as SchoolType,
                      title: 'Private',
                      description: 'Independently owned and funded school.',
                    },
                    {
                      value: 'PUBLIC' as SchoolType,
                      title: 'Public',
                      description: 'Government or state-funded school.',
                    },
                  ]).map((opt) => {
                    const selected = schoolType === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setSchoolType(opt.value)}
                        className={`text-left rounded-lg border p-3.5 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] ${
                          selected
                            ? 'border-[#228B22] bg-[#228B22]/[0.05]'
                            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {opt.title}
                          </span>
                          <span
                            className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 ${
                              selected
                                ? 'border-[#228B22] bg-[#228B22]'
                                : 'border-slate-300 dark:border-slate-600'
                            }`}
                          />
                        </div>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          {opt.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            </div>
            )}

            {/* STEP 2: Location & Jurisdiction */}
            {currentStep === 2 && (
            <div className="p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Location &amp; jurisdiction
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    County, sub-county, area, nearest landmark, and GPS coordinates.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={locating}
                  onClick={handleCaptureLocation}
                  className="h-8 px-3 rounded-lg border border-[#228B22]/40 text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/[0.06] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  {locating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Crosshair className="w-3.5 h-3.5" />
                  )}
                  <span>{locating ? 'Locating…' : 'Use current location'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <FormFieldLabel htmlFor="new-school-county" label="County" required />
                  <select
                    id="new-school-county"
                    required
                    aria-required="true"
                    aria-invalid={Boolean(showErrors && schoolErrors.county)}
                    value={county}
                    onChange={(e) => {
                      const nextCounty = e.target.value;
                      setCounty(nextCounty);
                      const validSubs = getSubCountiesForCounty(nextCounty);
                      if (!validSubs.includes(subCounty)) setSubCounty('');
                      if (formError) setFormError(null);
                    }}
                    className={`${INPUT_BASE} ${
                      showErrors && schoolErrors.county ? INPUT_ERROR : INPUT_NORMAL
                    }`}
                  >
                    <option value="">Select county</option>
                    {KENYA_COUNTIES.map((c) => (
                      <option key={c.code} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  {showErrors && schoolErrors.county && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {schoolErrors.county}
                    </p>
                  )}
                </div>

                <div>
                  <FormFieldLabel htmlFor="new-school-subcounty" label="Sub-county" required />
                  <select
                    id="new-school-subcounty"
                    required
                    aria-required="true"
                    disabled={!county}
                    aria-invalid={Boolean(showErrors && schoolErrors.subCounty)}
                    value={subCounty}
                    onChange={(e) => {
                      setSubCounty(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    className={`${INPUT_BASE} disabled:opacity-60 disabled:cursor-not-allowed ${
                      showErrors && schoolErrors.subCounty ? INPUT_ERROR : INPUT_NORMAL
                    }`}
                  >
                    <option value="">
                      {county ? 'Select sub-county' : 'Select county first'}
                    </option>
                    {subCountyOptions.map((sc) => (
                      <option key={sc} value={sc}>
                        {sc}
                      </option>
                    ))}
                  </select>
                  {showErrors && schoolErrors.subCounty && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {schoolErrors.subCounty}
                    </p>
                  )}
                </div>

                <div>
                  <FormFieldLabel htmlFor="new-school-location" label="Area / town" required />
                  <input
                    id="new-school-location"
                    type="text"
                    required
                    aria-required="true"
                    aria-invalid={Boolean(showErrors && schoolErrors.location)}
                    maxLength={160}
                    value={location}
                    onChange={(e) => {
                      setLocation(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="e.g. Kilimani"
                    className={`${INPUT_BASE} ${
                      showErrors && schoolErrors.location ? INPUT_ERROR : INPUT_NORMAL
                    }`}
                  />
                  {showErrors && schoolErrors.location && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {schoolErrors.location}
                    </p>
                  )}
                </div>

                <div>
                  <FormFieldLabel htmlFor="new-school-landmark" label="Nearest landmark" required />
                  <input
                    id="new-school-landmark"
                    type="text"
                    required
                    aria-required="true"
                    aria-invalid={Boolean(showErrors && schoolErrors.nearestLandmark)}
                    maxLength={160}
                    value={nearestLandmark}
                    onChange={(e) => {
                      setNearestLandmark(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="e.g. Opposite Yaya Centre"
                    className={`${INPUT_BASE} ${
                      showErrors && schoolErrors.nearestLandmark ? INPUT_ERROR : INPUT_NORMAL
                    }`}
                  />
                  {showErrors && schoolErrors.nearestLandmark && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {schoolErrors.nearestLandmark}
                    </p>
                  )}
                </div>

                <div>
                  <FormFieldLabel htmlFor="new-school-lat" label="Latitude" required />
                  <input
                    id="new-school-lat"
                    type="text"
                    readOnly
                    required
                    aria-required="true"
                    aria-readonly="true"
                    aria-invalid={Boolean(showErrors && schoolErrors.latitude)}
                    value={latitude}
                    placeholder="Use GPS button"
                    className={`${READONLY_INPUT_BASE} ${
                      showErrors && schoolErrors.latitude ? INPUT_ERROR : INPUT_NORMAL
                    }`}
                  />
                  {showErrors && schoolErrors.latitude && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {schoolErrors.latitude}
                    </p>
                  )}
                </div>

                <div>
                  <FormFieldLabel htmlFor="new-school-lng" label="Longitude" required />
                  <input
                    id="new-school-lng"
                    type="text"
                    readOnly
                    required
                    aria-required="true"
                    aria-readonly="true"
                    aria-invalid={Boolean(showErrors && schoolErrors.longitude)}
                    value={longitude}
                    placeholder="Use GPS button"
                    className={`${READONLY_INPUT_BASE} ${
                      showErrors && schoolErrors.longitude ? INPUT_ERROR : INPUT_NORMAL
                    }`}
                  />
                  {showErrors && schoolErrors.longitude && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {schoolErrors.longitude}
                    </p>
                  )}
                </div>
              </div>

              {locationError && (
                <p className="text-xs text-red-600 dark:text-red-400">{locationError}</p>
              )}
            </div>
            )}

            {/* STEP 3: Contact & Records */}
            {currentStep === 3 && (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {/* Section 4: Contact & Address */}
            <div className="p-6 space-y-4">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Contact &amp; address
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {requireSchoolPhoneVerification && requireSchoolEmailVerification
                    ? 'Verify both the school phone number and email address with an OTP code.'
                    : requireSchoolEmailVerification
                      ? 'Provide a phone number and verify the school email address with an OTP code.'
                      : requireSchoolPhoneVerification
                        ? 'Verify the school phone number with an OTP code and provide a school email address.'
                        : 'Provide the school phone number, email address, postal address, and website.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <VerifiedContactField
                  id="new-school-phone"
                  label="Phone number"
                  type="tel"
                  value={phoneNumber}
                  placeholder="+254 712 345 678"
                  maxLength={40}
                  showVerify={requireSchoolPhoneVerification}
                  canVerify={isValidPhoneNumber(phoneNumber)}
                  verified={effectivePhoneVerified}
                  checking={phoneChecking}
                  availabilityError={!phoneAvailable ? phoneAvailabilityError : null}
                  otpSent={phoneOtpSent}
                  otp={phoneOtp}
                  otpSending={phoneOtpSending}
                  otpVerifying={phoneOtpVerifying}
                  otpError={phoneOtpError}
                  otpPreview={phoneOtpPreview}
                  previewHint="SMS not configured in dev — use code"
                  cooldownRemaining={
                    phoneOtpResendAt
                      ? Math.max(0, Math.ceil((phoneOtpResendAt - otpNow) / 1000))
                      : 0
                  }
                  fieldError={showErrors ? schoolErrors.phoneNumber : undefined}
                  disabled={submitting}
                  inputClassName="font-mono text-xs tabular-nums"
                  otpAriaLabel="School phone verification code"
                  verifiedLabel="Phone number verified"
                  onChange={handlePhoneChange}
                  onSendOtp={() => void handleSendPhoneOtp()}
                  onOtpChange={(val) => {
                    setPhoneOtp(val);
                    setPhoneOtpError(null);
                  }}
                  onConfirmOtp={() => void handleConfirmPhoneOtp()}
                />

                <VerifiedContactField
                  id="new-school-email"
                  label="School email"
                  type="email"
                  value={email}
                  placeholder="info@kilimaniacademy.ac.ke"
                  maxLength={255}
                  showVerify={requireSchoolEmailVerification}
                  canVerify={EMAIL_REGEX.test(email.trim())}
                  verified={effectiveEmailVerified}
                  checking={emailChecking}
                  availabilityError={!emailAvailable ? emailAvailabilityError : null}
                  otpSent={emailOtpSent}
                  otp={emailOtp}
                  otpSending={emailOtpSending}
                  otpVerifying={emailOtpVerifying}
                  otpError={emailOtpError}
                  otpPreview={emailOtpPreview}
                  previewHint="SMTP not configured in dev — use code"
                  cooldownRemaining={
                    emailOtpResendAt
                      ? Math.max(0, Math.ceil((emailOtpResendAt - otpNow) / 1000))
                      : 0
                  }
                  fieldError={showErrors ? schoolErrors.email : undefined}
                  disabled={submitting}
                  otpAriaLabel="School email verification code"
                  verifiedLabel="Email verified"
                  onChange={handleEmailChange}
                  onSendOtp={() => void handleSendEmailOtp()}
                  onOtpChange={(val) => {
                    setEmailOtp(val);
                    setEmailOtpError(null);
                  }}
                  onConfirmOtp={() => void handleConfirmEmailOtp()}
                />

                <div>
                  <FormFieldLabel
                    htmlFor="new-school-po"
                    label="Postal / physical address"
                    optional
                  />
                  <input
                    id="new-school-po"
                    type="text"
                    maxLength={160}
                    value={poAddress}
                    onChange={(e) => setPoAddress(e.target.value)}
                    placeholder="P.O. Box 12345-00100, Nairobi"
                    className={`${INPUT_BASE} ${INPUT_NORMAL}`}
                  />
                </div>

                <div>
                  <FormFieldLabel htmlFor="new-school-website" label="Website" optional />
                  <input
                    id="new-school-website"
                    type="url"
                    maxLength={200}
                    aria-invalid={Boolean(showErrors && schoolErrors.website)}
                    value={website}
                    onChange={(e) => {
                      setWebsite(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="https://kilimaniacademy.ac.ke"
                    className={`${INPUT_BASE} ${
                      showErrors && schoolErrors.website ? INPUT_ERROR : INPUT_NORMAL
                    }`}
                  />
                  {showErrors && schoolErrors.website && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {schoolErrors.website}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Section 5: Registration & Official Records */}
            <div className="p-6 space-y-4">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Registration &amp; records
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Official Ministry of Education registration number and optional exam codes.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <FormFieldLabel
                    htmlFor="new-school-reg"
                    label="Registration / MoE number"
                    required
                  />
                  <input
                    id="new-school-reg"
                    type="text"
                    required
                    aria-required="true"
                    aria-invalid={Boolean(!schoolRegAvail.available || (showErrors && schoolErrors.registrationNumber))}
                    maxLength={80}
                    value={registrationNumber}
                    onChange={(e) => {
                      setRegistrationNumber(e.target.value);
                      setSchoolRegAvail({ available: true, message: null });
                      if (formError) setFormError(null);
                    }}
                    placeholder="e.g. MOE/P/12345/2024"
                    className={`${INPUT_BASE} font-mono text-xs ${
                      !schoolRegAvail.available || (showErrors && schoolErrors.registrationNumber)
                        ? INPUT_ERROR
                        : INPUT_NORMAL
                    }`}
                  />
                  {(!schoolRegAvail.available || (showErrors && schoolErrors.registrationNumber)) && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {!schoolRegAvail.available ? schoolRegAvail.message : schoolErrors.registrationNumber}
                    </p>
                  )}
                </div>

                <div>
                  <FormFieldLabel htmlFor="new-school-nemis" label="NEMIS number" optional />
                  <input
                    id="new-school-nemis"
                    type="text"
                    maxLength={40}
                    aria-invalid={Boolean(!schoolNemisAvail.available || (showErrors && schoolErrors.nemisNumber))}
                    value={nemisNumber}
                    onChange={(e) => {
                      setNemisNumber(e.target.value.toUpperCase());
                      setSchoolNemisAvail({ available: true, message: null });
                      if (formError) setFormError(null);
                    }}
                    placeholder="e.g. 47K12345"
                    className={`${INPUT_BASE} font-mono uppercase text-xs ${
                      !schoolNemisAvail.available || (showErrors && schoolErrors.nemisNumber)
                        ? INPUT_ERROR
                        : INPUT_NORMAL
                    }`}
                  />
                  {(!schoolNemisAvail.available || (showErrors && schoolErrors.nemisNumber)) && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {!schoolNemisAvail.available ? schoolNemisAvail.message : schoolErrors.nemisNumber}
                    </p>
                  )}
                </div>

                <div>
                  <FormFieldLabel htmlFor="new-school-knec" label="KNEC centre number" optional />
                  <input
                    id="new-school-knec"
                    type="text"
                    maxLength={32}
                    aria-invalid={Boolean(!schoolKnecAvail.available || (showErrors && schoolErrors.knecCentreNumber))}
                    value={knecCentreNumber}
                    onChange={(e) => {
                      setKnecCentreNumber(e.target.value.toUpperCase());
                      setSchoolKnecAvail({ available: true, message: null });
                      if (formError) setFormError(null);
                    }}
                    placeholder="e.g. 20401234"
                    className={`${INPUT_BASE} font-mono uppercase text-xs ${
                      !schoolKnecAvail.available || (showErrors && schoolErrors.knecCentreNumber)
                        ? INPUT_ERROR
                        : INPUT_NORMAL
                    }`}
                  />
                  {(!schoolKnecAvail.available || (showErrors && schoolErrors.knecCentreNumber)) && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {!schoolKnecAvail.available ? schoolKnecAvail.message : schoolErrors.knecCentreNumber}
                    </p>
                  )}
                </div>

                <div>
                  <FormFieldLabel
                    htmlFor="new-school-year"
                    label="Year established"
                    optional
                  />
                  <input
                    id="new-school-year"
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    aria-invalid={Boolean(showErrors && schoolErrors.establishedYear)}
                    value={establishedYear}
                    onChange={(e) =>
                      setEstablishedYear(e.target.value.replace(/\D/g, '').slice(0, 4))
                    }
                    placeholder="e.g. 2012"
                    className={`${INPUT_BASE} font-mono tabular-nums ${
                      showErrors && schoolErrors.establishedYear ? INPUT_ERROR : INPUT_NORMAL
                    }`}
                  />
                  {showErrors && schoolErrors.establishedYear && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {schoolErrors.establishedYear}
                    </p>
                  )}
                </div>
              </div>
            </div>
            </div>
            )}

            {/* STEP 4: Required & Optional School Documents */}
            {currentStep === 4 && (
            <div className="p-6 space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Compliance documents
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Upload PDF, PNG, JPG, or WebP files (max 2 MB each).
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  {uploadedRequiredCount} / {REQUIRED_SCHOOL_DOC_TYPES.length} required uploaded
                </span>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {SCHOOL_DOCUMENT_SLOTS.map((slot) => {
                  const uploaded = documents[slot.type];
                  const slotError = docErrors[slot.type];
                  const missing = showErrors && slot.required && !uploaded;
                  const processing = docProcessing === slot.type;
                  const inputId = `new-school-doc-${slot.type}`;
                  return (
                    <div
                      key={slot.type}
                      className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        missing ? 'bg-red-50/40 dark:bg-red-950/15' : 'bg-white dark:bg-slate-900'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-lg inline-flex items-center justify-center shrink-0 ${
                            uploaded
                              ? 'bg-[#228B22]/12 text-[#1B6E1B] dark:text-[#4ade80]'
                              : missing
                                ? 'bg-red-100/70 dark:bg-red-900/30 text-red-600 dark:text-red-400'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {uploaded ? (
                            <Check className="w-4 h-4" />
                          ) : (
                            <FileText className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {slot.label}
                            {slot.required ? (
                              <span
                                className="ml-0.5 text-red-600 dark:text-red-400"
                                aria-hidden="true"
                              >
                                *
                              </span>
                            ) : (
                              <span className="ml-1.5 text-[11px] font-normal text-slate-400 dark:text-slate-500">
                                Optional
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {uploaded
                              ? `${uploaded.name} · ${formatBytes(uploaded.sizeBytes)}`
                              : slot.description}
                          </p>
                          {(slotError || missing) && (
                            <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                              {slotError || 'This document is required.'}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <input
                          ref={(el) => {
                            docInputRefs.current[slot.type] = el;
                          }}
                          id={inputId}
                          type="file"
                          accept=".pdf,image/png,image/jpeg,image/webp"
                          className="sr-only"
                          onChange={(e) => void handleDocFile(slot.type, e.target.files?.[0])}
                        />
                        {uploaded && (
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
                            className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Preview</span>
                          </button>
                        )}
                        <label
                          htmlFor={inputId}
                          className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                            uploaded
                              ? 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                              : 'border border-[#228B22]/45 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/[0.06]'
                          }`}
                        >
                          {processing ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Upload className="w-3.5 h-3.5" />
                          )}
                          <span>{processing ? 'Reading…' : uploaded ? 'Replace' : 'Upload'}</span>
                        </label>
                        {uploaded && (
                          <button
                            type="button"
                            onClick={() => handleRemoveDoc(slot.type)}
                            aria-label={`Remove ${slot.label}`}
                            className="h-8 w-8 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 inline-flex items-center justify-center transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            )}

            {/* STEP 5: Campuses & Review */}
            {currentStep === 5 && (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {/* Default Campus & Optional Additional Branches */}
            <div className="p-6 space-y-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {operatingModel === 'MULTI_CAMPUS' ? 'Campuses & branches' : 'Default campus'}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {operatingModel === 'MULTI_CAMPUS'
                      ? 'A protected default campus (MAIN) is created automatically. Optionally add extra branches now.'
                      : 'A default campus (MAIN) is created automatically for enrollments and staff.'}
                  </p>
                </div>
                {operatingModel === 'MULTI_CAMPUS' && (
                  <button
                    type="button"
                    onClick={handleAddBranch}
                    className="h-8 px-3 text-xs font-medium rounded-lg border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/6 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add branch</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <FormFieldLabel
                    htmlFor="default-campus-name"
                    label="Default campus name"
                    optional
                  />
                  <input
                    id="default-campus-name"
                    type="text"
                    value={defaultCampusName}
                    onChange={(e) => setDefaultCampusName(e.target.value)}
                    placeholder={
                      operatingModel === 'STANDALONE'
                        ? `${trimmedName || 'School'} (Main)`
                        : 'Main Campus'
                    }
                    className={`${INPUT_BASE} ${
                      showErrors && schoolErrors.defaultCampus ? INPUT_ERROR : INPUT_NORMAL
                    }`}
                  />
                  {showErrors && schoolErrors.defaultCampus && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {schoolErrors.defaultCampus}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="default-campus-code"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Code
                  </label>
                  <input
                    id="default-campus-code"
                    type="text"
                    value="MAIN"
                    readOnly
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-sm font-mono text-slate-500 dark:text-slate-400 cursor-default"
                  />
                </div>
              </div>

              {operatingModel === 'MULTI_CAMPUS' && branches.length > 0 && (
                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Additional branches ({branches.length})
                  </p>
                  {branches.map((branch, idx) => {
                    const errs = showErrors ? getBranchErrors(branch) : {};
                    return (
                      <div
                        key={branch.key}
                        className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Branch {idx + 1}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={branch.locating}
                              onClick={() => handleCaptureBranchLocation(branch.key)}
                              className="h-7 px-2.5 rounded-md border border-[#228B22]/40 text-[11px] font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/[0.06] inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-60"
                            >
                              {branch.locating ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Crosshair className="w-3 h-3" />
                              )}
                              <span>GPS</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveBranch(branch.key)}
                              aria-label={`Remove branch ${idx + 1}`}
                              className="h-7 w-7 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 inline-flex items-center justify-center transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                          <div className="sm:col-span-8">
                            <FormFieldLabel
                              htmlFor={`branch-name-${branch.key}`}
                              label="Branch name"
                              required
                              className="text-[11px] mb-1"
                            />
                            <input
                              id={`branch-name-${branch.key}`}
                              type="text"
                              required
                              aria-required="true"
                              aria-invalid={Boolean(errs.name)}
                              value={branch.name}
                              onChange={(e) =>
                                handleUpdateBranch(branch.key, { name: e.target.value })
                              }
                              placeholder="e.g. Westlands Branch"
                              className={`${INPUT_BASE} ${errs.name ? INPUT_ERROR : INPUT_NORMAL}`}
                            />
                            {errs.name && (
                              <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                                {errs.name}
                              </p>
                            )}
                          </div>

                          <div className="sm:col-span-4">
                            <FormFieldLabel
                              htmlFor={`branch-code-${branch.key}`}
                              label="Branch code"
                              required
                              className="text-[11px] mb-1"
                            />
                            <input
                              id={`branch-code-${branch.key}`}
                              type="text"
                              required
                              aria-required="true"
                              aria-invalid={Boolean(errs.code)}
                              value={branch.code}
                              onChange={(e) =>
                                handleUpdateBranch(branch.key, {
                                  codeTouched: true,
                                  code: e.target.value.toUpperCase(),
                                })
                              }
                              placeholder="WST"
                              className={`${INPUT_BASE} font-mono uppercase ${
                                errs.code ? INPUT_ERROR : INPUT_NORMAL
                              }`}
                            />
                            {errs.code && (
                              <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                                {errs.code}
                              </p>
                            )}
                          </div>

                          <div className="sm:col-span-6">
                            <FormFieldLabel
                              htmlFor={`branch-lat-${branch.key}`}
                              label="Latitude"
                              required
                              className="text-[11px] mb-1"
                            />
                            <input
                              id={`branch-lat-${branch.key}`}
                              type="text"
                              readOnly
                              required
                              aria-required="true"
                              aria-readonly="true"
                              aria-invalid={Boolean(errs.latitude)}
                              value={branch.latitude}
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

                          <div className="sm:col-span-6">
                            <FormFieldLabel
                              htmlFor={`branch-lng-${branch.key}`}
                              label="Longitude"
                              required
                              className="text-[11px] mb-1"
                            />
                            <input
                              id={`branch-lng-${branch.key}`}
                              type="text"
                              readOnly
                              required
                              aria-required="true"
                              aria-readonly="true"
                              aria-invalid={Boolean(errs.longitude)}
                              value={branch.longitude}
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

                        {branch.locationError && (
                          <p className="text-xs text-red-600 dark:text-red-400">
                            {branch.locationError}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Review Summary */}
            <div className="p-6 space-y-4">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Review summary
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Confirm everything below before creating the school. Select Edit to update any section.
                </p>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                {[
                  {
                    step: 1 as WizardStep,
                    title: 'School profile',
                    lines: [
                      `${trimmedName || '—'} · ${normalizedCode || '—'}`,
                      `${orgName} · ${schoolType === 'PUBLIC' ? 'Public' : 'Private'} · ${operatingModel === 'MULTI_CAMPUS' ? 'Multi-campus' : 'Standalone'}`,
                      motto.trim() ? `“${motto.trim()}”` : 'Motto: —',
                      `Vision: ${vision.trim() || '—'} · Mission: ${mission.trim() || '—'}`,
                    ],
                  },
                  {
                    step: 2 as WizardStep,
                    title: 'Location',
                    lines: [
                      [county, subCounty, location].filter(Boolean).join(', ') || '—',
                      `Landmark: ${nearestLandmark.trim() || '—'} · GPS: ${latitude.trim() || '—'}, ${longitude.trim() || '—'}`,
                    ],
                  },
                  {
                    step: 3 as WizardStep,
                    title: 'Contact & records',
                    lines: [
                      `${phoneNumber.trim() || '—'}${requireSchoolPhoneVerification ? (phoneVerified ? ' (verified)' : ' (unverified)') : ''} · ${email.trim() || '—'}${requireSchoolEmailVerification ? (emailVerified ? ' (verified)' : ' (unverified)') : ''}`,
                      `MoE: ${registrationNumber.trim() || '—'}${nemisNumber.trim() ? ` · NEMIS: ${nemisNumber.trim().toUpperCase()}` : ''}${knecCentreNumber.trim() ? ` · KNEC: ${knecCentreNumber.trim().toUpperCase()}` : ''}${establishedYear.trim() ? ` · Est. ${establishedYear.trim()}` : ''}`,
                    ],
                  },
                  {
                    step: 4 as WizardStep,
                    title: 'Documents',
                    lines: [
                      `${uploadedRequiredCount} of ${REQUIRED_SCHOOL_DOC_TYPES.length} required documents uploaded${Object.keys(documents).length > uploadedRequiredCount ? ` · ${Object.keys(documents).length - uploadedRequiredCount} optional` : ''}`,
                    ],
                  },
                ].map((summary) => (
                  <div
                    key={summary.step}
                    className="px-4 py-3.5 flex items-start justify-between gap-4 bg-white dark:bg-slate-900"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {summary.title}
                      </p>
                      {summary.lines.map((line, i) => (
                        <p
                          key={i}
                          className="text-xs text-slate-600 dark:text-slate-400 break-words tabular-nums"
                        >
                          {line}
                        </p>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => goToStep(summary.step)}
                      className="h-7 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
            </div>
            )}

            {/* Footer Actions */}
            <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                {formError ? (
                  <p className="text-xs font-medium text-red-600 dark:text-red-400">{formError}</p>
                ) : currentStep === 5 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono tabular-nums">{previewBranchCount}</span>{' '}
                    {previewBranchCount === 1 ? 'campus' : 'campuses'} will be provisioned on save.
                  </p>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    Step {currentStep} of {WIZARD_STEPS.length} · Next: {WIZARD_STEPS[currentStep].label}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 shrink-0">
                {currentStep === 1 ? (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => navigate('/app/schools')}
                    className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    Cancel
                  </button>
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
                    disabled={stepChecking || submitting}
                    onClick={() => void handleNextStep()}
                    className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] disabled:opacity-60 disabled:cursor-not-allowed text-white transition-colors whitespace-nowrap inline-flex items-center gap-1.5"
                  >
                    {stepChecking ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Checking…</span>
                      </>
                    ) : (
                      <>
                        <span>Continue</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={submitting}
                    className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors disabled:opacity-60 whitespace-nowrap inline-flex items-center gap-1.5"
                  >
                    {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>
                      {submitting
                        ? 'Creating school…'
                        : operatingModel === 'MULTI_CAMPUS' && activeBranchesCount > 0
                          ? `Create school & ${activeBranchesCount} ${activeBranchesCount === 1 ? 'branch' : 'branches'}`
                          : 'Create school'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </form>

          {/* Right: Live Topology Preview */}
          <aside className="lg:col-span-4 lg:sticky lg:top-20 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Live preview
              </p>
              <div className="mt-3 flex items-start gap-3">
                <div
                  className={`w-9 h-9 rounded-lg inline-flex items-center justify-center shrink-0 ${
                    operatingModel === 'MULTI_CAMPUS'
                      ? 'bg-[#228B22]/12 text-[#1B6E1B] dark:text-[#4ade80]'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {operatingModel === 'MULTI_CAMPUS' ? (
                    <GitBranch className="w-4 h-4" />
                  ) : (
                    <MapPin className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">
                    {trimmedName || 'Your new school'}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono">{normalizedCode || 'CODE'}</span>
                    <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                    <span>{schoolType === 'PUBLIC' ? 'Public' : 'Private'}</span>
                    <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                    <span
                      className={
                        operatingModel === 'MULTI_CAMPUS'
                          ? 'text-[#1B6E1B] dark:text-[#4ade80] font-medium'
                          : ''
                      }
                    >
                      {operatingModel === 'MULTI_CAMPUS' ? 'Multi-campus' : 'Standalone'}
                    </span>
                  </p>
                  {previewJurisdiction && (
                    <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500 truncate">
                      {previewJurisdiction}
                    </p>
                  )}
                </div>
              </div>
              {(motto.trim() || vision.trim() || mission.trim()) && (
                <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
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
                      <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed line-clamp-2">
                        {vision.trim()}
                      </p>
                    </div>
                  )}
                  {mission.trim() && (
                    <div>
                      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Mission
                      </p>
                      <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed line-clamp-2">
                        {mission.trim()}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="p-5 space-y-5">
              <div>
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-3">
                  Site structure
                </p>
                <ol className="space-y-1">
                  <li className="relative flex items-start gap-3 py-1.5">
                    {operatingModel === 'MULTI_CAMPUS' && branches.length > 0 && (
                      <span
                        aria-hidden="true"
                        className="absolute left-[11.5px] top-7 -bottom-2 w-px bg-slate-200 dark:bg-slate-700"
                      />
                    )}
                    <span
                      className={`relative z-10 w-6 h-6 rounded-md inline-flex items-center justify-center shrink-0 font-mono text-[9px] font-semibold ${
                        operatingModel === 'MULTI_CAMPUS'
                          ? 'bg-[#228B22] text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {operatingModel === 'MULTI_CAMPUS' ? 'HQ' : '01'}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {resolvedDefaultCampusLabel}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-mono">MAIN</span>
                        <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                        <span>Default campus</span>
                      </p>
                    </div>
                  </li>

                  {operatingModel === 'MULTI_CAMPUS' &&
                    branches.map((branch, idx) => {
                      const isLast = idx === branches.length - 1;
                      return (
                        <li key={branch.key} className="relative flex items-start gap-3 py-1.5">
                          {!isLast && (
                            <span
                              aria-hidden="true"
                              className="absolute left-[11.5px] top-7 -bottom-2 w-px bg-slate-200 dark:bg-slate-700"
                            />
                          )}
                          <span className="relative z-10 w-6 h-6 rounded-md border border-[#228B22]/50 bg-[#228B22]/8 text-[#1B6E1B] dark:text-[#4ade80] inline-flex items-center justify-center shrink-0 font-mono text-[9px] font-semibold">
                            {String(idx + 2).padStart(2, '0')}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                              {branch.name.trim() || `Branch ${idx + 1}`}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              <span className="font-mono">{branch.code.trim().toUpperCase() || 'CODE'}</span>
                              <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                              <span>Branch</span>
                            </p>
                          </div>
                        </li>
                      );
                    })}
                </ol>
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Setup progress
                  </p>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {completedStepsCount} / 5 complete
                  </span>
                </div>
                {WIZARD_STEPS.map((step) => {
                  const done = stepComplete[step.id];
                  const active = step.id === currentStep;
                  return (
                    <button
                      key={step.id}
                      type="button"
                      onClick={() => goToStep(step.id)}
                      className={`w-full flex items-center gap-2.5 px-2 py-1.5 -mx-2 rounded-lg text-left transition-colors ${
                        active
                          ? 'bg-[#228B22]/[0.06]'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <span
                        className={`w-4 h-4 rounded-full inline-flex items-center justify-center shrink-0 transition-colors ${
                          done
                            ? 'bg-[#228B22] text-white'
                            : active
                              ? 'border-2 border-[#228B22]'
                              : 'border border-slate-300 dark:border-slate-600'
                        }`}
                        aria-hidden="true"
                      >
                        {done && <Check className="w-2.5 h-2.5" />}
                      </span>
                      <span
                        className={`flex-1 truncate ${
                          active
                            ? 'font-semibold text-[#1B6E1B] dark:text-[#4ade80]'
                            : done
                              ? 'text-slate-900 dark:text-slate-100'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {step.label}
                      </span>
                      {step.id === 4 && (
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                          {uploadedRequiredCount}/{REQUIRED_SCHOOL_DOC_TYPES.length}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5 text-xs text-slate-600 dark:text-slate-400">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Included automatically
                </p>
                <div className="flex items-start gap-2.5">
                  <School className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                  <span>You are assigned as School Admin with immediate access.</span>
                </div>
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                  <span>All records and campuses remain strictly isolated to this school.</span>
                </div>
              </div>
            </div>
          </aside>
        </div>
      )}

      <DocumentPreviewModal document={previewDoc} onClose={() => setPreviewDoc(null)} />
    </AppShell>
  );
}
