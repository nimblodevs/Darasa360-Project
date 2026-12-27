import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  Crosshair,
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
  UserCircle2,
  X,
} from 'lucide-react';
import type {
  OperatingModel,
  OrganizationSchoolStructure,
  SchoolRecord,
  SchoolType,
  TenantRecord,
} from '../../../shared/types.ts';
import { KENYA_COUNTIES, getSubCountiesForCounty } from '../../../shared/kenyaLocations.ts';
import { AppShell } from '../components/AppShell.tsx';
import { BrandLogo } from '../components/BrandLogo.tsx';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import { apiFetch } from '../lib/api.ts';
import { useToast } from '../components/ToastProvider.tsx';

interface DraftSchool {
  key: string;
  name: string;
  code: string;
  codeTouched: boolean;
  operatingModel: OperatingModel;
  schoolType: SchoolType;
  defaultCampusName: string;
  county: string;
  subCounty: string;
  location: string;
  latitude: number | null;
  longitude: number | null;
  locating: boolean;
  locationError: string | null;
  nearestLandmark: string;
  poAddress: string;
  phoneNumber: string;
  email: string;
  website: string;
  registrationNumber: string;
  nemisNumber: string;
  knecCentreNumber: string;
  establishedYear: string;
}

interface CreateOrganizationResult {
  tenant: TenantRecord;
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
    defaultCampusName: '',
    county: '',
    subCounty: '',
    location: '',
    latitude: null,
    longitude: null,
    locating: false,
    locationError: null,
    nearestLandmark: '',
    poAddress: '',
    phoneNumber: '',
    email: '',
    website: '',
    registrationNumber: '',
    nemisNumber: '',
    knecCentreNumber: '',
    establishedYear: '',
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

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CODE_REGEX = /^[A-Za-z0-9_-]+$/;
const REG_CODE_REGEX = /^[A-Za-z0-9/_-]+$/;
const ALLOWED_LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_LOGO_FILE_BYTES = 2 * 1024 * 1024;
const MAX_LOGO_DIMENSION = 384;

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

export function CreateOrganizationPage() {
  const { user, contexts, refreshContexts, logout, theme, toggleTheme } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();
  const isFirstOrgOnboarding = contexts.length === 0;

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const [orgName, setOrgName] = useState('');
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
  const [setupSchoolsNow, setSetupSchoolsNow] = useState(true);
  const [draftSchools, setDraftSchools] = useState<DraftSchool[]>([makeDraftSchool()]);
  const [submitting, setSubmitting] = useState(false);
  const [stepError, setStepError] = useState<string | null>(null);
  const [showStep2Errors, setShowStep2Errors] = useState(false);
  const [onboardingSidebarOpen, setOnboardingSidebarOpen] = useState(false);

  const profileInitials = useMemo(() => {
    const source = (orgName.trim() || draftSchools[0]?.name.trim() || '');
    if (!source) return null;
    const parts = source.split(/[\s&.,/()-]+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return source.slice(0, 2).toUpperCase();
  }, [orgName, draftSchools]);

  const renderProfileAvatar = (sizeClass: string, textClass: string, iconClass: string) => {
    if (logoUrl) {
      return (
        <span
          className={`${sizeClass} rounded-full overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 inline-flex items-center justify-center shrink-0`}
        >
          <img src={logoUrl} alt="" className="w-full h-full object-cover" />
        </span>
      );
    }
    if (profileInitials) {
      return (
        <span
          className={`${sizeClass} rounded-full bg-[#228B22]/12 text-[#1B6E1B] dark:text-[#4ade80] font-display ${textClass} font-semibold inline-flex items-center justify-center shrink-0`}
        >
          {profileInitials}
        </span>
      );
    }
    return (
      <span
        className={`${sizeClass} rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 inline-flex items-center justify-center shrink-0`}
      >
        <UserCircle2 className={iconClass} />
      </span>
    );
  };

  const handleResetForm = () => {
    setOrgName('');
    setSlug('');
    setSlugTouched(false);
    setLogoUrl(null);
    setLogoError(null);
    setMotto('');
    setVision('');
    setMission('');
    setCounty('');
    setSubCounty('');
    setPoAddress('');
    setPhoneNumber('');
    setOrgEmail('');
    setStructure('SINGLE');
    setSetupSchoolsNow(true);
    setDraftSchools([makeDraftSchool()]);
    setStep(1);
    setStepError(null);
    setShowStep2Errors(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    notify('success', 'Form cleared.');
  };

  const effectiveSlug = slug.trim();
  const slugValid =
    effectiveSlug.length === 0 || (effectiveSlug.length >= 2 && SLUG_REGEX.test(effectiveSlug));
  const orgEmailTrimmed = orgEmail.trim();
  const orgEmailValid =
    orgEmailTrimmed.length === 0 || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(orgEmailTrimmed);
  const orgSubCounties = useMemo(() => getSubCountiesForCounty(county), [county]);
  const step1Valid = orgName.trim().length >= 2 && slugValid && orgEmailValid;

  const duplicateCodes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of draftSchools) {
      const code = d.code.trim().toUpperCase();
      if (code) counts.set(code, (counts.get(code) ?? 0) + 1);
    }
    const dupes = new Set<string>();
    counts.forEach((count, code) => {
      if (count > 1) dupes.add(code);
    });
    return dupes;
  }, [draftSchools]);

  const validateSchoolRow = (d: DraftSchool) => {
    const name = d.name.trim();
    const code = d.code.trim().toUpperCase();
    const email = d.email.trim();
    const website = d.website.trim();
    const nemis = d.nemisNumber.trim();
    const knec = d.knecCentreNumber.trim();
    const yearRaw = d.establishedYear.trim();
    const currentYear = new Date().getFullYear();
    const errors: {
      name?: string;
      code?: string;
      campus?: string;
      email?: string;
      website?: string;
      nemisNumber?: string;
      knecCentreNumber?: string;
      establishedYear?: string;
    } = {};

    if (name.length < 2) {
      errors.name = 'Enter at least 2 characters.';
    }
    if (code.length < 2) {
      errors.code = 'Enter at least 2 characters.';
    } else if (!CODE_REGEX.test(code)) {
      errors.code = 'Use letters, numbers, hyphens, or underscores.';
    } else if (duplicateCodes.has(code)) {
      errors.code = `Duplicate code "${code}".`;
    }
    if (d.defaultCampusName.trim().length === 1) {
      errors.campus = 'Use at least 2 characters or leave blank.';
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.email = 'Enter a valid email address.';
    }
    if (website && !/^https?:\/\/.+/i.test(website)) {
      errors.website = 'Start with http:// or https://';
    }
    if (nemis && !REG_CODE_REGEX.test(nemis)) {
      errors.nemisNumber = 'Use letters, numbers, slashes, or hyphens.';
    }
    if (knec && !REG_CODE_REGEX.test(knec)) {
      errors.knecCentreNumber = 'Use letters, numbers, slashes, or hyphens.';
    }
    if (yearRaw) {
      const parsed = Number(yearRaw);
      if (!/^\d{4}$/.test(yearRaw) || parsed < 1800 || parsed > currentYear) {
        errors.establishedYear = `Enter a year between 1800 and ${currentYear}.`;
      }
    }
    return errors;
  };

  const handleStructureChange = (next: OrganizationSchoolStructure) => {
    setStructure(next);
    if (next === 'SINGLE' && draftSchools.length > 1) {
      setDraftSchools([draftSchools[0]]);
    } else if (draftSchools.length === 0) {
      setDraftSchools([makeDraftSchool()]);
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
        return next;
      })
    );
    if (stepError) setStepError(null);
  };

  const handleAddDraft = () => {
    if (draftSchools.length >= 20) return;
    setDraftSchools((prev) => [...prev, makeDraftSchool()]);
  };

  const handleRemoveDraft = (key: string) => {
    setDraftSchools((prev) => (prev.length <= 1 ? prev : prev.filter((row) => row.key !== key)));
  };

  const handleUseOrgName = (key: string) => {
    const trimmed = orgName.trim();
    if (!trimmed) return;
    handleUpdateDraft(key, {
      name: trimmed,
      code: suggestSchoolCode(trimmed),
      codeTouched: false,
    });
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
          latitude: lat,
          longitude: lng,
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

  const handleGoToStep2 = () => {
    if (orgName.trim().length < 2) {
      setStepError('Enter an organization name (at least 2 characters).');
      return;
    }
    if (!slugValid) {
      setStepError('Slug must be at least 2 characters and use lowercase letters, numbers, and hyphens.');
      return;
    }
    if (!orgEmailValid) {
      setStepError('Enter a valid organization email address.');
      return;
    }
    setStepError(null);
    setStep(2);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step === 1) {
      handleGoToStep2();
      return;
    }

    let schoolsPayload: Array<{
      name: string;
      code: string;
      operatingModel: OperatingModel;
      schoolType: SchoolType;
      defaultCampusName?: string;
      county?: string;
      subCounty?: string;
      location?: string;
      latitude?: number;
      longitude?: number;
      nearestLandmark?: string;
      poAddress?: string;
      phoneNumber?: string;
      email?: string;
      website?: string;
      registrationNumber?: string;
      nemisNumber?: string;
      knecCentreNumber?: string;
      establishedYear?: number;
    }> = [];

    if (setupSchoolsNow) {
      setShowStep2Errors(true);
      const hasRowError = draftSchools.some((d) => Object.keys(validateSchoolRow(d)).length > 0);
      if (hasRowError) {
        setStepError('Fix the highlighted school fields before creating the organization.');
        return;
      }
      schoolsPayload = draftSchools.map((s) => ({
        name: s.name.trim(),
        code: s.code.trim().toUpperCase(),
        operatingModel: s.operatingModel,
        schoolType: s.schoolType,
        ...(s.defaultCampusName.trim() ? { defaultCampusName: s.defaultCampusName.trim() } : {}),
        ...(s.county.trim() ? { county: s.county.trim() } : {}),
        ...(s.subCounty.trim() ? { subCounty: s.subCounty.trim() } : {}),
        ...(s.location.trim() ? { location: s.location.trim() } : {}),
        ...(typeof s.latitude === 'number' && typeof s.longitude === 'number'
          ? { latitude: s.latitude, longitude: s.longitude }
          : {}),
        ...(s.nearestLandmark.trim() ? { nearestLandmark: s.nearestLandmark.trim() } : {}),
        ...(s.poAddress.trim() ? { poAddress: s.poAddress.trim() } : {}),
        ...(s.phoneNumber.trim() ? { phoneNumber: s.phoneNumber.trim() } : {}),
        ...(s.email.trim() ? { email: s.email.trim().toLowerCase() } : {}),
        ...(s.website.trim() ? { website: s.website.trim() } : {}),
        ...(s.registrationNumber.trim() ? { registrationNumber: s.registrationNumber.trim() } : {}),
        ...(s.nemisNumber.trim() ? { nemisNumber: s.nemisNumber.trim().toUpperCase() } : {}),
        ...(s.knecCentreNumber.trim() ? { knecCentreNumber: s.knecCentreNumber.trim().toUpperCase() } : {}),
        ...(s.establishedYear.trim() ? { establishedYear: Number(s.establishedYear.trim()) } : {}),
      }));
    }

    setStepError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<CreateOrganizationResult>('/tenants', {
        method: 'POST',
        body: JSON.stringify({
          name: orgName.trim(),
          ...(effectiveSlug ? { slug: effectiveSlug } : {}),
          schoolStructure: structure,
          ...(logoUrl ? { logoUrl } : {}),
          ...(motto.trim() ? { motto: motto.trim() } : {}),
          ...(vision.trim() ? { vision: vision.trim() } : {}),
          ...(mission.trim() ? { mission: mission.trim() } : {}),
          ...(county.trim() ? { county: county.trim() } : {}),
          ...(subCounty.trim() ? { subCounty: subCounty.trim() } : {}),
          ...(poAddress.trim() ? { poAddress: poAddress.trim() } : {}),
          ...(phoneNumber.trim() ? { phoneNumber: phoneNumber.trim() } : {}),
          ...(orgEmailTrimmed ? { email: orgEmailTrimmed.toLowerCase() } : {}),
          initialSchools: schoolsPayload,
        }),
      });
      await refreshContexts(`TENANT:${res.tenant.id}`);
      const countMsg =
        res.schools.length > 0
          ? ` with ${res.schools.length} school${res.schools.length === 1 ? '' : 's'}`
          : '';
      notify('success', `Organization "${res.tenant.name}" created${countMsg}.`);
      navigate(isFirstOrgOnboarding ? '/app/dashboard' : '/app/schools', true);
    } catch (err) {
      setStepError(err instanceof Error ? err.message : 'Unable to create organization.');
    } finally {
      setSubmitting(false);
    }
  };

  const previewSchoolCount = setupSchoolsNow ? draftSchools.length : 0;

  const pageContent = (
    <>
      {/* Page Intro & Step Indicator */}
      <div className="mb-6">
        <div className="mb-3">
          {isFirstOrgOnboarding && (
            <p className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80]">
              Welcome{user?.fullName ? `, ${user.fullName}` : ''}
              <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
              Final setup step
            </p>
          )}
          <h2 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 [text-wrap:balance]">
            {isFirstOrgOnboarding ? 'Create your first organization' : 'New organization setup'}
          </h2>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
          Configure your organization identity, school structure, and initial school(s). You can refine branding details at any time from Schools.
        </p>

        <div className="mt-5 flex items-center gap-6 border-b border-slate-200 dark:border-slate-800 text-xs">
          <button
            type="button"
            onClick={() => {
              if (!submitting) {
                setStepError(null);
                setStep(1);
              }
            }}
            className={`flex items-center gap-2 pb-3 border-b-2 -mb-px transition-colors whitespace-nowrap ${
              step === 1
                ? 'border-[#228B22] text-slate-900 dark:text-slate-100 font-semibold'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-full inline-flex items-center justify-center font-mono text-[11px] tabular-nums ${
                step === 2
                  ? 'bg-[#228B22] text-white'
                  : 'bg-[#228B22]/12 text-[#228B22] dark:text-[#4ade80] font-semibold'
              }`}
            >
              {step === 2 ? <Check className="w-3 h-3" /> : '1'}
            </span>
            <span>Organization details</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!submitting && step1Valid) handleGoToStep2();
            }}
            disabled={!step1Valid}
            className={`flex items-center gap-2 pb-3 border-b-2 -mb-px transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed ${
              step === 2
                ? 'border-[#228B22] text-slate-900 dark:text-slate-100 font-semibold'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-full inline-flex items-center justify-center font-mono text-[11px] tabular-nums ${
                step === 2
                  ? 'bg-[#228B22]/12 text-[#228B22] dark:text-[#4ade80] font-semibold'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              2
            </span>
            <span>{structure === 'SINGLE' ? 'Initial school' : 'Initial schools'}</span>
          </button>
        </div>
      </div>

      {/* Main 2-Column Layout: Form + Live Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-8 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden"
        >
          <div className="p-6 sm:p-7 space-y-6">
            {step === 1 ? (
              <>
                {/* Unified Logo Uploader/Holder + Organization Name & Slug */}
                <div className="flex flex-col sm:flex-row gap-6 items-start">
                  <div className="shrink-0">
                    <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Organization logo
                    </span>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      onChange={(e) => {
                        void handleLogoFile(e.target.files?.[0]);
                      }}
                    />
                    <div className="relative w-32 h-32">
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
                              ? 'border-2 border-dashed border-[#228B22] bg-[#228B22]/8 text-[#228B22] dark:text-[#4ade80]'
                              : 'border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 hover:border-[#228B22]/60 hover:bg-[#228B22]/4 text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {logoUrl ? (
                          <>
                            <img
                              src={logoUrl}
                              alt="Organization logo preview"
                              className="w-full h-full object-contain"
                            />
                            <span className="absolute inset-0 bg-slate-950/55 text-white text-xs font-medium flex items-center justify-center opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">
                              Change logo
                            </span>
                          </>
                        ) : (
                          <>
                            <ImagePlus className="w-6 h-6 mb-1.5 text-slate-400 dark:text-slate-500 group-hover:text-[#228B22] dark:group-hover:text-[#4ade80] transition-colors" />
                            <span className="text-xs font-medium leading-tight px-2">
                              {logoProcessing ? 'Loading…' : 'Upload logo'}
                            </span>
                            <span className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                              or drop image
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
                          className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-[#FF6347] dark:hover:text-[#FF8A75] shadow-sm flex items-center justify-center transition-colors"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      PNG, JPG, WebP · 2 MB
                    </p>
                    {logoError && (
                      <p className="mt-1 text-[11px] text-red-600 dark:text-red-400 max-w-[10rem]">
                        {logoError}
                      </p>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 w-full space-y-4">
                    <div>
                      <label
                        htmlFor="create-org-name"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Organization name *
                      </label>
                      <input
                        id="create-org-name"
                        type="text"
                        required
                        autoFocus
                        maxLength={120}
                        value={orgName}
                        onChange={(e) => {
                          const next = e.target.value;
                          setOrgName(next);
                          if (!slugTouched) {
                            setSlug(slugifyOrgName(next));
                          }
                          if (stepError) setStepError(null);
                        }}
                        placeholder="e.g. Highlands Education Trust or Mlimani Academy"
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                      />
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        Top-level account owning your school records, staff, and permissions.
                      </p>
                    </div>

                    <div>
                      <label
                        htmlFor="create-org-slug"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Workspace identifier (slug)
                      </label>
                      <div
                        className={`flex items-center rounded-lg border overflow-hidden bg-white dark:bg-slate-950 transition-colors focus-within:ring-2 focus-within:ring-[#228B22]/35 focus-within:border-[#228B22] ${
                          !slugValid
                            ? 'border-red-400 dark:border-red-500'
                            : 'border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        <span className="h-10 px-3 flex items-center bg-slate-50 dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap select-none">
                          darasa360.app/
                        </span>
                        <input
                          id="create-org-slug"
                          type="text"
                          maxLength={64}
                          value={slug}
                          onChange={(e) => {
                            setSlugTouched(true);
                            setSlug(
                              e.target.value
                                .toLowerCase()
                                .replace(/[^a-z0-9-]/g, '-')
                                .replace(/-+/g, '-')
                            );
                            if (stepError) setStepError(null);
                          }}
                          placeholder="highlands-education-trust"
                          className="flex-1 min-w-0 h-10 px-3 bg-transparent text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                        />
                      </div>
                      {!slugValid ? (
                        <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                          Use at least 2 lowercase letters, numbers, or single hyphens (no leading or trailing hyphen).
                        </p>
                      ) : (
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          Auto-generated from the organization name. Customize if needed.
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Motto, Vision & Mission */}
                <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Motto, vision &amp; mission
                    <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400">
                      (optional)
                    </span>
                  </p>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="create-org-motto"
                        className="text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        Motto
                      </label>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400">
                        {motto.length}/160
                      </span>
                    </div>
                    <input
                      id="create-org-motto"
                      type="text"
                      maxLength={160}
                      value={motto}
                      onChange={(e) => setMotto(e.target.value)}
                      placeholder="e.g. Excellence, Integrity & Service"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label
                          htmlFor="create-org-vision"
                          className="text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Vision
                        </label>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400">
                          {vision.length}/500
                        </span>
                      </div>
                      <textarea
                        id="create-org-vision"
                        rows={3}
                        maxLength={500}
                        value={vision}
                        onChange={(e) => setVision(e.target.value)}
                        placeholder="The future your organization aspires to shape for learners."
                        className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 resize-none focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label
                          htmlFor="create-org-mission"
                          className="text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Mission
                        </label>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400">
                          {mission.length}/500
                        </span>
                      </div>
                      <textarea
                        id="create-org-mission"
                        rows={3}
                        maxLength={500}
                        value={mission}
                        onChange={(e) => setMission(e.target.value)}
                        placeholder="How your schools deliver quality education every day."
                        className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 resize-none focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                      />
                    </div>
                  </div>
                </div>

                {/* Location & Contact */}
                <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Location &amp; contact
                    <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400">
                      (optional)
                    </span>
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="create-org-county"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        County
                      </label>
                      <div className="relative">
                        <select
                          id="create-org-county"
                          value={county}
                          onChange={(e) => {
                            const nextCounty = e.target.value;
                            setCounty(nextCounty);
                            const validSubs = getSubCountiesForCounty(nextCounty);
                            if (!validSubs.includes(subCounty)) {
                              setSubCounty('');
                            }
                          }}
                          className="w-full h-10 pl-3 pr-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 appearance-none focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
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
                    </div>

                    <div>
                      <label
                        htmlFor="create-org-sub-county"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Sub-county
                      </label>
                      <div className="relative">
                        <select
                          id="create-org-sub-county"
                          value={subCounty}
                          disabled={!county}
                          onChange={(e) => setSubCounty(e.target.value)}
                          className="w-full h-10 pl-3 pr-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 appearance-none focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22] disabled:bg-slate-100/80 dark:disabled:bg-slate-900/60 disabled:text-slate-400 dark:disabled:text-slate-500 disabled:cursor-not-allowed"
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
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="create-org-address"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Address
                    </label>
                    <input
                      id="create-org-address"
                      type="text"
                      maxLength={160}
                      value={poAddress}
                      onChange={(e) => setPoAddress(e.target.value)}
                      placeholder="e.g. P.O. Box 12345-00100, Nairobi"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="create-org-phone"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Phone number
                      </label>
                      <input
                        id="create-org-phone"
                        type="tel"
                        maxLength={40}
                        value={phoneNumber}
                        onChange={(e) => setPhoneNumber(e.target.value)}
                        placeholder="+254 712 345 678"
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="create-org-email"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Email address
                      </label>
                      <input
                        id="create-org-email"
                        type="email"
                        maxLength={255}
                        value={orgEmail}
                        onChange={(e) => {
                          setOrgEmail(e.target.value);
                          if (stepError) setStepError(null);
                        }}
                        placeholder="info@organization.ac.ke"
                        className={`w-full h-10 px-3 rounded-lg border bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22] ${
                          !orgEmailValid
                            ? 'border-red-400 dark:border-red-500'
                            : 'border-slate-300 dark:border-slate-700'
                        }`}
                      />
                      {!orgEmailValid && (
                        <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                          Enter a valid email address.
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* School Structure Selector */}
                <div className="pt-5 border-t border-slate-100 dark:border-slate-800">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-3">
                    How many schools will this organization run? *
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {([
                      {
                        value: 'SINGLE' as OrganizationSchoolStructure,
                        title: 'One school',
                        description:
                          'Ideal for a single institution managing its students, staff, and academics under one roof.',
                        note: 'Platform admin required to expand later',
                        icon: School,
                      },
                      {
                        value: 'MULTIPLE' as OrganizationSchoolStructure,
                        title: 'Multiple schools',
                        description:
                          'Built for school groups, trusts, or networks operating two or more independent schools.',
                        note: 'Up to 20 schools at setup',
                        icon: Building2,
                      },
                    ]).map((option) => {
                      const selected = structure === option.value;
                      const Icon = option.icon;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => handleStructureChange(option.value)}
                          className={`text-left rounded-xl border p-4 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] flex flex-col justify-between ${
                            selected
                              ? 'border-[#228B22] bg-[#228B22]/6'
                              : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2.5">
                                <div
                                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                    selected
                                      ? 'bg-[#228B22] text-white'
                                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  <Icon className="w-4 h-4" />
                                </div>
                                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                  {option.title}
                                </span>
                              </div>
                              <span
                                className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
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
                          <p className="mt-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            {option.note}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : (
              <>
                {/* Step 2: Add schools now vs later */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      {structure === 'SINGLE' ? 'Set up your school' : 'Set up your schools'}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Each school automatically receives one default campus in the same transaction.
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
                </div>

                {setupSchoolsNow ? (
                  <div className="space-y-4">
                    {draftSchools.map((draft, idx) => {
                      const errs = showStep2Errors ? validateSchoolRow(draft) : {};
                      const subCounties = getSubCountiesForCounty(draft.county);
                      const idPrefix = `school-${draft.key}`;
                      return (
                        <div
                          key={draft.key}
                          className="border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-6 bg-slate-50/40 dark:bg-slate-950/35"
                        >
                          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-slate-800">
                            <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                              {structure === 'SINGLE' ? 'School 1' : `School ${idx + 1}`}
                            </p>
                            <div className="flex items-center gap-3">
                              {idx === 0 &&
                                orgName.trim().length >= 2 &&
                                draft.name.trim() !== orgName.trim() && (
                                  <button
                                    type="button"
                                    onClick={() => handleUseOrgName(draft.key)}
                                    className="text-xs font-medium text-[#228B22] dark:text-[#4ade80] hover:underline whitespace-nowrap shrink-0"
                                  >
                                    Use organization name
                                  </button>
                                )}
                              {structure === 'MULTIPLE' && draftSchools.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveDraft(draft.key)}
                                  aria-label={`Remove school ${idx + 1}`}
                                  className="text-xs font-medium text-slate-500 hover:text-[#FF6347] inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Remove</span>
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="space-y-4">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                              <div className="sm:col-span-2">
                                <label
                                  htmlFor={`${idPrefix}-name`}
                                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                >
                                  School name *
                                </label>
                                <input
                                  id={`${idPrefix}-name`}
                                  type="text"
                                  autoFocus={idx === 0}
                                  value={draft.name}
                                  onChange={(e) =>
                                    handleUpdateDraft(draft.key, { name: e.target.value })
                                  }
                                  placeholder={
                                    structure === 'SINGLE'
                                      ? 'e.g. Mlimani Academy'
                                      : 'e.g. Highlands Primary'
                                  }
                                  className={`w-full h-10 px-3 rounded-lg border bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22] ${
                                    errs.name
                                      ? 'border-red-400 dark:border-red-500'
                                      : 'border-slate-300 dark:border-slate-700'
                                  }`}
                                />
                                {errs.name && (
                                  <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                                    {errs.name}
                                  </p>
                                )}
                              </div>

                              <div>
                                <label
                                  htmlFor={`${idPrefix}-code`}
                                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                >
                                  School code *
                                </label>
                                <input
                                  id={`${idPrefix}-code`}
                                  type="text"
                                  maxLength={24}
                                  value={draft.code}
                                  onChange={(e) =>
                                    handleUpdateDraft(draft.key, {
                                      code: e.target.value.toUpperCase(),
                                      codeTouched: true,
                                    })
                                  }
                                  placeholder="KLB-01"
                                  className={`w-full h-10 px-3 rounded-lg border bg-white dark:bg-slate-950 text-xs font-mono tabular-nums uppercase text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22] ${
                                    errs.code
                                      ? 'border-red-400 dark:border-red-500'
                                      : 'border-slate-300 dark:border-slate-700'
                                  }`}
                                />
                                {errs.code && (
                                  <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                                    {errs.code}
                                  </p>
                                )}
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                              <div>
                                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                                  Operating model
                                </span>
                                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/60 dark:bg-slate-800 rounded-lg">
                                  {([
                                    {
                                      value: 'STANDALONE' as OperatingModel,
                                      label: 'Standalone',
                                      icon: MapPin,
                                    },
                                    {
                                      value: 'MULTI_CAMPUS' as OperatingModel,
                                      label: 'Multi-Campus',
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
                                            ? 'bg-white dark:bg-slate-900 text-[#228B22] dark:text-[#4ade80] shadow-xs'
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
                                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                                  School type
                                </span>
                                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/60 dark:bg-slate-800 rounded-lg">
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
                                            ? 'bg-white dark:bg-slate-900 text-[#228B22] dark:text-[#4ade80] shadow-xs'
                                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                                        }`}
                                      >
                                        {opt.label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              <div className="sm:col-span-2">
                                <label
                                  htmlFor={`${idPrefix}-campus`}
                                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                >
                                  Default campus name (optional)
                                </label>
                                <input
                                  id={`${idPrefix}-campus`}
                                  type="text"
                                  maxLength={100}
                                  value={draft.defaultCampusName}
                                  onChange={(e) =>
                                    handleUpdateDraft(draft.key, {
                                      defaultCampusName: e.target.value,
                                    })
                                  }
                                  placeholder="Main Campus"
                                  className={`w-full h-10 px-3 rounded-lg border bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22] ${
                                    errs.campus
                                      ? 'border-red-400 dark:border-red-500'
                                      : 'border-slate-300 dark:border-slate-700'
                                  }`}
                                />
                                {errs.campus && (
                                  <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                                    {errs.campus}
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="pt-5 border-t border-slate-200/80 dark:border-slate-800 space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                  Location &amp; jurisdiction
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                  Administrative county, sub-county, physical area, and optional GPS coordinates.
                                </p>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={draft.locating || submitting}
                                  onClick={() => handleCaptureLocation(draft.key)}
                                  className="h-8 px-3 text-xs font-medium rounded-lg border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/6 transition-colors inline-flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap shrink-0"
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
                                        {draft.latitude !== null ? 'Refresh GPS' : 'Use GPS location'}
                                      </span>
                                    </>
                                  )}
                                </button>
                                {draft.latitude !== null && !draft.locating && (
                                  <button
                                    type="button"
                                    aria-label={`Clear GPS coordinates for school ${idx + 1}`}
                                    onClick={() =>
                                      handleUpdateDraft(draft.key, {
                                        latitude: null,
                                        longitude: null,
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
                                <label
                                  htmlFor={`${idPrefix}-county`}
                                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                >
                                  County
                                </label>
                                <div className="relative">
                                  <select
                                    id={`${idPrefix}-county`}
                                    value={draft.county}
                                    onChange={(e) =>
                                      handleUpdateDraft(draft.key, { county: e.target.value })
                                    }
                                    className="w-full h-10 pl-3 pr-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 appearance-none focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                                  >
                                    <option value="">Select county</option>
                                    {KENYA_COUNTIES.map((county) => (
                                      <option key={county.code} value={county.name}>
                                        {county.name}
                                      </option>
                                    ))}
                                  </select>
                                  <ChevronDown
                                    aria-hidden="true"
                                    className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500"
                                  />
                                </div>
                              </div>

                              <div>
                                <label
                                  htmlFor={`${idPrefix}-sub-county`}
                                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                >
                                  Sub-County
                                </label>
                                <div className="relative">
                                  <select
                                    id={`${idPrefix}-sub-county`}
                                    value={draft.subCounty}
                                    disabled={!draft.county}
                                    onChange={(e) =>
                                      handleUpdateDraft(draft.key, { subCounty: e.target.value })
                                    }
                                    className="w-full h-10 pl-3 pr-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 appearance-none focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22] disabled:bg-slate-100/80 dark:disabled:bg-slate-900/60 disabled:text-slate-400 dark:disabled:text-slate-500 disabled:cursor-not-allowed"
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
                              </div>

                              <div>
                                <label
                                  htmlFor={`${idPrefix}-location`}
                                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                >
                                  Location (area / town)
                                </label>
                                <input
                                  id={`${idPrefix}-location`}
                                  type="text"
                                  maxLength={160}
                                  value={draft.location}
                                  onChange={(e) =>
                                    handleUpdateDraft(draft.key, { location: e.target.value })
                                  }
                                  placeholder="e.g. Westlands, Parklands"
                                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                                />
                              </div>

                              <div>
                                <label
                                  htmlFor={`${idPrefix}-landmark`}
                                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                >
                                  Nearest landmark
                                </label>
                                <input
                                  id={`${idPrefix}-landmark`}
                                  type="text"
                                  maxLength={160}
                                  value={draft.nearestLandmark}
                                  onChange={(e) =>
                                    handleUpdateDraft(draft.key, {
                                      nearestLandmark: e.target.value,
                                    })
                                  }
                                  placeholder="e.g. Opposite Sarit Centre"
                                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                                />
                              </div>
                            </div>

                            {(draft.latitude !== null || draft.locationError) && (
                              <div>
                                {draft.latitude !== null && draft.longitude !== null && (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                      <label
                                        htmlFor={`${idPrefix}-lat`}
                                        className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                                      >
                                        Latitude
                                      </label>
                                      <input
                                        id={`${idPrefix}-lat`}
                                        type="text"
                                        readOnly
                                        value={draft.latitude.toFixed(6)}
                                        className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-950/60 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300 focus:outline-none cursor-default"
                                      />
                                    </div>
                                    <div>
                                      <label
                                        htmlFor={`${idPrefix}-lng`}
                                        className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                                      >
                                        Longitude
                                      </label>
                                      <input
                                        id={`${idPrefix}-lng`}
                                        type="text"
                                        readOnly
                                        value={draft.longitude.toFixed(6)}
                                        className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-950/60 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300 focus:outline-none cursor-default"
                                      />
                                    </div>
                                  </div>
                                )}
                                {draft.locationError && (
                                  <p className="mt-1.5 text-[11px] text-red-600 dark:text-red-400">
                                    {draft.locationError}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="pt-5 border-t border-slate-200/80 dark:border-slate-800 space-y-4">
                            <div>
                              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                Regulatory &amp; examination codes
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                Official Ministry of Education, NEMIS, and KNEC identifiers (optional).
                              </p>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <div>
                                <label
                                  htmlFor={`${idPrefix}-nemis`}
                                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                >
                                  NEMIS Number
                                </label>
                                <input
                                  id={`${idPrefix}-nemis`}
                                  type="text"
                                  maxLength={40}
                                  value={draft.nemisNumber}
                                  onChange={(e) =>
                                    handleUpdateDraft(draft.key, {
                                      nemisNumber: e.target.value.toUpperCase(),
                                    })
                                  }
                                  placeholder="e.g. SCH/047/00123"
                                  className={`w-full h-10 px-3 rounded-lg border bg-white dark:bg-slate-950 text-xs font-mono tabular-nums uppercase text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22] ${
                                    errs.nemisNumber
                                      ? 'border-red-400 dark:border-red-500'
                                      : 'border-slate-300 dark:border-slate-700'
                                  }`}
                                />
                                {errs.nemisNumber ? (
                                  <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                                    {errs.nemisNumber}
                                  </p>
                                ) : (
                                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                                    Institution code issued in NEMIS.
                                  </p>
                                )}
                              </div>

                              <div>
                                <label
                                  htmlFor={`${idPrefix}-knec`}
                                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                >
                                  KNEC Centre Number
                                </label>
                                <input
                                  id={`${idPrefix}-knec`}
                                  type="text"
                                  maxLength={32}
                                  value={draft.knecCentreNumber}
                                  onChange={(e) =>
                                    handleUpdateDraft(draft.key, {
                                      knecCentreNumber: e.target.value.toUpperCase(),
                                    })
                                  }
                                  placeholder="e.g. 20401001"
                                  className={`w-full h-10 px-3 rounded-lg border bg-white dark:bg-slate-950 text-xs font-mono tabular-nums uppercase text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22] ${
                                    errs.knecCentreNumber
                                      ? 'border-red-400 dark:border-red-500'
                                      : 'border-slate-300 dark:border-slate-700'
                                  }`}
                                />
                                {errs.knecCentreNumber ? (
                                  <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                                    {errs.knecCentreNumber}
                                  </p>
                                ) : (
                                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                                    Examination centre code for national assessments.
                                  </p>
                                )}
                              </div>

                              <div>
                                <label
                                  htmlFor={`${idPrefix}-reg`}
                                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                >
                                  Registration / MoE number
                                </label>
                                <input
                                  id={`${idPrefix}-reg`}
                                  type="text"
                                  maxLength={80}
                                  value={draft.registrationNumber}
                                  onChange={(e) =>
                                    handleUpdateDraft(draft.key, {
                                      registrationNumber: e.target.value,
                                    })
                                  }
                                  placeholder="e.g. MOE/NRB/00421"
                                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                                />
                              </div>

                              <div>
                                <label
                                  htmlFor={`${idPrefix}-year`}
                                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                >
                                  Year established
                                </label>
                                <input
                                  id={`${idPrefix}-year`}
                                  type="text"
                                  inputMode="numeric"
                                  maxLength={4}
                                  value={draft.establishedYear}
                                  onChange={(e) =>
                                    handleUpdateDraft(draft.key, {
                                      establishedYear: e.target.value.replace(/\D/g, '').slice(0, 4),
                                    })
                                  }
                                  placeholder={`e.g. ${new Date().getFullYear() - 10}`}
                                  className={`w-full h-10 px-3 rounded-lg border bg-white dark:bg-slate-950 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22] ${
                                    errs.establishedYear
                                      ? 'border-red-400 dark:border-red-500'
                                      : 'border-slate-300 dark:border-slate-700'
                                  }`}
                                />
                                {errs.establishedYear && (
                                  <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                                    {errs.establishedYear}
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="pt-5 border-t border-slate-200/80 dark:border-slate-800 space-y-4">
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              Contact &amp; address
                            </p>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <div>
                                <label
                                  htmlFor={`${idPrefix}-phone`}
                                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                >
                                  Phone number
                                </label>
                                <input
                                  id={`${idPrefix}-phone`}
                                  type="tel"
                                  maxLength={40}
                                  value={draft.phoneNumber}
                                  onChange={(e) =>
                                    handleUpdateDraft(draft.key, { phoneNumber: e.target.value })
                                  }
                                  placeholder="e.g. +254 712 345 678"
                                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                                />
                              </div>

                              <div>
                                <label
                                  htmlFor={`${idPrefix}-email`}
                                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                >
                                  School email
                                </label>
                                <input
                                  id={`${idPrefix}-email`}
                                  type="email"
                                  maxLength={255}
                                  value={draft.email}
                                  onChange={(e) =>
                                    handleUpdateDraft(draft.key, { email: e.target.value })
                                  }
                                  placeholder="e.g. info@mlimaniacademy.ac.ke"
                                  className={`w-full h-10 px-3 rounded-lg border bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22] ${
                                    errs.email
                                      ? 'border-red-400 dark:border-red-500'
                                      : 'border-slate-300 dark:border-slate-700'
                                  }`}
                                />
                                {errs.email && (
                                  <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                                    {errs.email}
                                  </p>
                                )}
                              </div>

                              <div>
                                <label
                                  htmlFor={`${idPrefix}-po-address`}
                                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                >
                                  Postal / physical address
                                </label>
                                <input
                                  id={`${idPrefix}-po-address`}
                                  type="text"
                                  maxLength={160}
                                  value={draft.poAddress}
                                  onChange={(e) =>
                                    handleUpdateDraft(draft.key, { poAddress: e.target.value })
                                  }
                                  placeholder="e.g. 419 - 01001 Kalimoni"
                                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                                />
                              </div>

                              <div>
                                <label
                                  htmlFor={`${idPrefix}-website`}
                                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                                >
                                  Website (optional)
                                </label>
                                <input
                                  id={`${idPrefix}-website`}
                                  type="url"
                                  maxLength={200}
                                  value={draft.website}
                                  onChange={(e) =>
                                    handleUpdateDraft(draft.key, { website: e.target.value })
                                  }
                                  placeholder="https://mlimaniacademy.ac.ke"
                                  className={`w-full h-10 px-3 rounded-lg border bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22] ${
                                    errs.website
                                      ? 'border-red-400 dark:border-red-500'
                                      : 'border-slate-300 dark:border-slate-700'
                                  }`}
                                />
                                {errs.website && (
                                  <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                                    {errs.website}
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}

                    {structure === 'MULTIPLE' && draftSchools.length < 20 && (
                      <button
                        type="button"
                        onClick={handleAddDraft}
                        className="w-full h-11 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs font-medium text-[#228B22] dark:text-[#4ade80] hover:bg-[#228B22]/5 hover:border-[#228B22]/50 transition-colors inline-flex items-center justify-center gap-1.5"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Add another school</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-6 bg-slate-50/50 dark:bg-slate-950/40">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      Organization will be created empty
                    </p>
                    <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed max-w-lg">
                      You will be assigned as organization administrator immediately. Use the{' '}
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        Create school
                      </span>{' '}
                      button on the Schools page whenever you are ready.
                    </p>
                  </div>
                )}
              </>
            )}

            {stepError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-300"
              >
                {stepError}
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="px-6 sm:px-7 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-between gap-3">
            {step === 2 ? (
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setStepError(null);
                  setStep(1);
                }}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            ) : isFirstOrgOnboarding ? (
              <button
                type="button"
                disabled={submitting}
                onClick={handleResetForm}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset form</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={() => navigate('/app/schools')}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
            )}

            {step === 1 ? (
              <button
                type="button"
                onClick={handleGoToStep2}
                disabled={!step1Valid}
                className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                <span>Continue</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
              >
                <Check className="w-3.5 h-3.5" />
                <span>
                  {submitting
                    ? 'Creating organization…'
                    : setupSchoolsNow
                      ? `Create organization & ${draftSchools.length === 1 ? 'school' : `${draftSchools.length} schools`}`
                      : 'Create organization'}
                </span>
              </button>
            )}
          </div>
        </form>

        {/* Sticky Live Preview Sidebar */}
        <aside className="lg:col-span-4 lg:sticky lg:top-20 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-6 space-y-5">
          <div>
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Live preview
            </p>
            <div className="mt-4 flex items-start gap-3.5">
              {logoUrl ? (
                <div className="w-12 h-12 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-1 flex items-center justify-center shrink-0 overflow-hidden">
                  <img
                    src={logoUrl}
                    alt=""
                    className="w-full h-full object-contain"
                  />
                </div>
              ) : (
                <div className="w-12 h-12 rounded-xl bg-[#228B22]/10 text-[#228B22] dark:text-[#4ade80] flex items-center justify-center shrink-0">
                  <Building2 className="w-5 h-5" />
                </div>
              )}
              <div className="min-w-0">
                <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">
                  {orgName.trim() || 'Your organization'}
                </p>
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  /{effectiveSlug || 'organization-slug'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  <span
                    className={
                      structure === 'MULTIPLE'
                        ? 'text-[#228B22] dark:text-[#4ade80] font-medium'
                        : 'text-[#FF6347] dark:text-[#FF8A75] font-medium'
                    }
                  >
                    {structure === 'MULTIPLE' ? 'Multiple schools' : 'One school'}
                  </span>
                  <span aria-hidden="true"> · </span>
                  <span className="font-mono tabular-nums">{previewSchoolCount}</span>{' '}
                  {previewSchoolCount === 1 ? 'school' : 'schools'}
                </p>
              </div>
            </div>
          </div>

          {(motto.trim() || vision.trim() || mission.trim()) && (
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
              {motto.trim() && (
                <div>
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Motto
                  </p>
                  <p className="mt-0.5 text-xs italic text-slate-700 dark:text-slate-300">
                    &ldquo;{motto.trim()}&rdquo;
                  </p>
                </div>
              )}
              {vision.trim() && (
                <div>
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Vision
                  </p>
                  <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    {vision.trim()}
                  </p>
                </div>
              )}
              {mission.trim() && (
                <div>
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Mission
                  </p>
                  <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    {mission.trim()}
                  </p>
                </div>
              )}
            </div>
          )}

          {(county.trim() || subCounty.trim() || poAddress.trim() || phoneNumber.trim() || orgEmailTrimmed) && (
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs text-slate-600 dark:text-slate-400">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Location &amp; contact
              </p>
              {(county.trim() || subCounty.trim()) && (
                <p className="text-slate-700 dark:text-slate-300">
                  {[subCounty.trim(), county.trim()].filter(Boolean).join(', ')}
                </p>
              )}
              {poAddress.trim() && (
                <p className="text-slate-700 dark:text-slate-300">{poAddress.trim()}</p>
              )}
              {phoneNumber.trim() && (
                <p className="font-mono text-[11px] tabular-nums">{phoneNumber.trim()}</p>
              )}
              {orgEmailTrimmed && (
                <p className="truncate">{orgEmailTrimmed}</p>
              )}
            </div>
          )}

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-2">
              Initial schools
            </p>
            {!setupSchoolsNow ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Skipped — add schools after creation.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {draftSchools.map((d, i) => {
                  const jurisdiction = [d.subCounty.trim(), d.county.trim()]
                    .filter(Boolean)
                    .join(', ');
                  const locationLine = [jurisdiction, d.location.trim()]
                    .filter(Boolean)
                    .join(' · ');
                  const regulatoryLine = [
                    d.nemisNumber.trim() ? `NEMIS ${d.nemisNumber.trim().toUpperCase()}` : '',
                    d.knecCentreNumber.trim() ? `KNEC ${d.knecCentreNumber.trim().toUpperCase()}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  const contactLine = [
                    d.nearestLandmark.trim(),
                    d.poAddress.trim(),
                    d.phoneNumber.trim(),
                  ]
                    .filter(Boolean)
                    .join(' · ');

                  return (
                    <li key={d.key} className="text-xs text-slate-700 dark:text-slate-300 space-y-0.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate font-medium">
                          {d.name.trim() || `School ${i + 1}`}
                        </span>
                        <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                          {d.code.trim().toUpperCase() || '—'} ·{' '}
                          {d.operatingModel === 'MULTI_CAMPUS' ? 'Multi' : 'Single'}
                        </span>
                      </div>
                      {locationLine && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {locationLine}
                        </p>
                      )}
                      {regulatoryLine && (
                        <p className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400 truncate">
                          {regulatoryLine}
                        </p>
                      )}
                      {contactLine && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {contactLine}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </>
  );

  if (isFirstOrgOnboarding) {
    const completedStepsCount = step === 1 ? 2 : 3;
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
        detail: orgName.trim() || 'Name, logo & structure',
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
        state: step === 2 ? ('active' as const) : ('upcoming' as const),
        onClick: () => {
          if (!submitting && step1Valid) {
            handleGoToStep2();
            setOnboardingSidebarOpen(false);
          }
        },
        disabled: submitting || !step1Valid,
      },
    ];

    const OnboardingSidebarContent = (
      <div className="flex flex-col h-full">
        {/* Sidebar Brand Zone */}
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

        {/* Setup Progress Summary */}
        <div className="px-6 py-4 bg-slate-50/70 dark:bg-slate-950/40 border-b border-slate-200/80 dark:border-slate-800 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Setup progress
            </span>
            <span className="font-mono text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-200">
              {completedStepsCount} / 4
            </span>
          </div>
          <div
            role="progressbar"
            aria-valuenow={completedStepsCount}
            aria-valuemin={0}
            aria-valuemax={4}
            aria-label="Organization setup progress"
            className="mt-2.5 h-1 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden"
          >
            <div
              className={`h-full w-full rounded-full bg-[#228B22] origin-left transition-transform duration-300 ease-out ${
                step === 1 ? 'scale-x-50' : 'scale-x-75'
              }`}
            />
          </div>
        </div>

        {/* Onboarding Step Rail */}
        <div className="flex-1 overflow-y-auto px-4 py-6 space-y-6">
          <div>
            <p className="px-2.5 mb-3 text-xs font-semibold text-slate-500 dark:text-slate-400">
              Setup checklist
            </p>
            <ol className="space-y-1.5">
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
                      className={`w-full flex items-start gap-3 px-2.5 py-2.5 rounded-lg border text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] ${
                        item.state === 'active'
                          ? 'bg-slate-50 dark:bg-slate-800/70 border-slate-200/90 dark:border-slate-700/80 text-slate-900 dark:text-slate-100'
                          : isInteractive
                            ? 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                            : 'border-transparent text-slate-600 dark:text-slate-400 cursor-default'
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
                <span>Tenant isolation &amp; scoped roles</span>
              </li>
              <li className="flex items-start gap-2.5">
                <GitBranch className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                <span>Audit trail enabled automatically</span>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Signed-in User Bar */}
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
            {renderProfileAvatar('w-9 h-9', 'text-xs', 'w-5 h-5')}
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
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:flex-col lg:w-72 lg:shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 h-screen">
          {OnboardingSidebarContent}
        </aside>

        {/* Mobile Sidebar Drawer */}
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

        {/* Main Column */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Navbar */}
          <header className="h-16 sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm px-4 sm:px-5 lg:px-6 flex items-center justify-between gap-4">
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
                Step {step} of 2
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
                {renderProfileAvatar('w-9 h-9', 'text-xs', 'w-5 h-5')}
              </button>
            </div>
          </header>

          {/* Main Workspace */}
          <main className="flex-1 w-full px-4 sm:px-5 lg:px-6 py-7 sm:py-9">
            {pageContent}
          </main>

          {/* Footer */}
          <footer className="mt-auto border-t border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/60">
            <div className="w-full px-4 sm:px-5 lg:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
              <p className="whitespace-nowrap">
                &copy; {new Date().getFullYear()} Darasa360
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
          className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Schools</span>
        </button>
      }
    >
      {pageContent}
    </AppShell>
  );
}
