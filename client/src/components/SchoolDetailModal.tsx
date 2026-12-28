import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Crosshair,
  GitBranch,
  Loader2,
  Pencil,
  X,
} from 'lucide-react';
import type {
  OperatingModel,
  RecordStatus,
  SchoolDocumentType,
  SchoolRecord,
  SchoolType,
} from '@shared/types.ts';
import { KENYA_COUNTIES, getSubCountiesForCounty } from '@shared/kenyaLocations.ts';
import { apiFetch } from '../lib/api.ts';
import {
  DocumentPreviewModal,
  type DocumentPreviewItem,
} from './DocumentPreviewModal.tsx';
import { EntityDocumentsSection, type EntityDocumentTypeOption } from './EntityDocumentsSection.tsx';
import { FormFieldLabel } from './FormFieldLabel.tsx';
import { EntityLogoHeaderBadge, LogoUploadAvatar } from './LogoUploadAvatar.tsx';
import { useToast } from './ToastProvider.tsx';
import { splitPoAddress } from './BranchDetailModal.tsx';
import { VerifiedBadgeIcon } from './VerifiedBadgeIcon.tsx';
import { VerifiedContactField } from './VerifiedContactField.tsx';
import { normalizePhoneForComparison } from '../lib/schoolFormUtils.ts';
import {
  checkFieldAvailability,
  useContactOtpVerification,
  useContactVerificationPolicy,
} from '../lib/useContactVerification.ts';

export type SchoolDetailRecord = SchoolRecord & {
  campusCount: number;
  organizationName?: string;
};

function formatDate(iso: string | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function safeWebsiteHref(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

const SCHOOL_DOC_TYPE_OPTIONS: EntityDocumentTypeOption[] = [
  { value: 'REGISTRATION_CERTIFICATE', label: 'Certificate of Registration (MoE)' },
  { value: 'TAX_COMPLIANCE', label: 'KRA PIN / Tax Compliance Certificate' },
  { value: 'BUSINESS_REGISTRATION', label: 'Business / Entity registration' },
  { value: 'ID_COPY', label: 'ID copy' },
  { value: 'SAFETY_CERTIFICATE', label: 'Public Health & Safety Certificate' },
  { value: 'OWNERSHIP_PROOF', label: 'Title Deed / Lease Agreement' },
  { value: 'OTHER', label: 'Other supporting document' },
] satisfies Array<{ value: SchoolDocumentType; label: string }>;

type CopyField = 'coords' | 'phone' | 'email' | 'website' | 'address';

function CopyValueButton({
  label,
  copied,
  onClick,
}: {
  label: string;
  copied: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={copied ? `${label} copied` : `Copy ${label.toLowerCase()}`}
      className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] shrink-0"
    >
      {copied ? (
        <Check className="w-3.5 h-3.5 text-[#1B6E1B] dark:text-[#4ade80]" />
      ) : (
        <Copy className="w-3.5 h-3.5" />
      )}
    </button>
  );
}

interface SchoolDetailModalProps {
  school: SchoolDetailRecord | null;
  initialMode?: 'view' | 'edit';
  canEdit?: boolean;
  canViewBranches?: boolean;
  onOpenBranches?: (schoolId: string) => void;
  onClose: () => void;
  onUpdated: (updated: SchoolRecord) => Promise<void> | void;
  suppressEscape?: boolean;
}

export function SchoolDetailModal({
  school,
  initialMode = 'view',
  canEdit = false,
  canViewBranches = false,
  onOpenBranches,
  onClose,
  onUpdated,
  suppressEscape = false,
}: SchoolDetailModalProps) {
  const { notify } = useToast();
  const verificationPolicy = useContactVerificationPolicy();
  const locationInputRef = useRef<HTMLInputElement | null>(null);
  const focusLocationOnEditRef = useRef(false);
  const copyTimerRef = useRef<number | null>(null);

  const [mode, setMode] = useState<'view' | 'edit'>(initialMode);
  const [name, setName] = useState('');
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [motto, setMotto] = useState('');
  const [vision, setVision] = useState('');
  const [mission, setMission] = useState('');
  const [operatingModel, setOperatingModel] = useState<OperatingModel>('STANDALONE');
  const [schoolType, setSchoolType] = useState<SchoolType>('PRIVATE');
  const [status, setStatus] = useState<RecordStatus>('ACTIVE');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [nemisNumber, setNemisNumber] = useState('');
  const [knecCentreNumber, setKnecCentreNumber] = useState('');
  const [establishedYear, setEstablishedYear] = useState('');
  const [county, setCounty] = useState('');
  const [subCounty, setSubCounty] = useState('');
  const [location, setLocation] = useState('');
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [landmark, setLandmark] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [website, setWebsite] = useState('');
  const [poAddress, setPoAddress] = useState('');
  const [saving, setSaving] = useState(false);
  const [copiedField, setCopiedField] = useState<CopyField | null>(null);
  const [previewDoc, setPreviewDoc] = useState<DocumentPreviewItem | null>(null);
  const [fieldErrors, setFieldErrors] = useState<
    Partial<
      Record<
        'name' | 'registrationNumber' | 'nemisNumber' | 'knecCentreNumber' | 'email' | 'phone',
        string
      >
    >
  >({});

  const schoolEmailOtp = useContactOtpVerification({
    kind: 'email',
    value: email,
    contextLabel: name || school?.name,
    availabilityField: 'schoolEmail',
    checkUnique: true,
    excludeSchoolId: school?.id,
    parentOrganizationId: school?.organizationId,
    enabled: Boolean(school) && mode === 'edit',
    onNotify: notify,
  });

  const schoolPhoneOtp = useContactOtpVerification({
    kind: 'phone',
    value: phone,
    contextLabel: name || school?.name,
    availabilityField: 'schoolPhone',
    checkUnique: true,
    excludeSchoolId: school?.id,
    parentOrganizationId: school?.organizationId,
    enabled: Boolean(school) && mode === 'edit',
    onNotify: notify,
  });

  const hydrateForm = (target: SchoolDetailRecord) => {
    setName(target.name ?? '');
    setLogoUrl(target.logoUrl ?? null);
    setMotto(target.motto ?? '');
    setVision(target.vision ?? '');
    setMission(target.mission ?? '');
    setOperatingModel(target.operatingModel ?? 'STANDALONE');
    setSchoolType(target.schoolType ?? 'PRIVATE');
    setStatus(target.status ?? 'ACTIVE');
    setRegistrationNumber(target.registrationNumber ?? '');
    setNemisNumber(target.nemisNumber ?? '');
    setKnecCentreNumber(target.knecCentreNumber ?? '');
    setEstablishedYear(
      typeof target.establishedYear === 'number' ? String(target.establishedYear) : ''
    );
    setCounty(target.county ?? '');
    setSubCounty(target.subCounty ?? '');
    setLocation(target.location ?? '');
    setLatInput(typeof target.latitude === 'number' ? target.latitude.toFixed(6) : '');
    setLngInput(typeof target.longitude === 'number' ? target.longitude.toFixed(6) : '');
    setLocating(false);
    setLocationError(null);
    setLandmark(target.nearestLandmark ?? '');
    setEmail(target.email ?? '');
    setPhone(target.phoneNumber ?? '');
    setWebsite(target.website ?? '');
    setPoAddress(target.poAddress ?? '');
    setFieldErrors({});
    schoolEmailOtp.reset();
    schoolPhoneOtp.reset();
  };

  useEffect(() => {
    if (!school) return;
    setMode(canEdit ? initialMode : 'view');
    hydrateForm(school);
    setCopiedField(null);
    setPreviewDoc(null);
  }, [school, initialMode, canEdit]);

  useEffect(() => {
    if (mode === 'edit' && focusLocationOnEditRef.current) {
      focusLocationOnEditRef.current = false;
      window.setTimeout(() => {
        locationInputRef.current?.focus();
      }, 20);
    }
  }, [mode]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!school || suppressEscape || previewDoc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        if (mode === 'edit' && initialMode === 'view') {
          hydrateForm(school);
          setMode('view');
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [school, suppressEscape, previewDoc, mode, initialMode, saving, onClose]);

  if (!school) return null;

  const hasCoords = typeof school.latitude === 'number' && typeof school.longitude === 'number';
  const parsedAddress = school.poAddress ? splitPoAddress(school.poAddress) : null;
  const emailUnchangedAndVerified =
    Boolean(school.emailVerifiedAt) &&
    Boolean(email.trim()) &&
    email.trim().toLowerCase() === (school.email ?? '').trim().toLowerCase();
  const phoneUnchangedAndVerified =
    Boolean(school.phoneVerifiedAt) &&
    Boolean(phone.trim()) &&
    normalizePhoneForComparison(phone) ===
      normalizePhoneForComparison(school.phoneNumber ?? '');
  const isEmailVerifiedNow = emailUnchangedAndVerified || schoolEmailOtp.verified;
  const isPhoneVerifiedNow = phoneUnchangedAndVerified || schoolPhoneOtp.verified;
  const websiteHref = safeWebsiteHref(school.website);
  const phoneHref = school.phoneNumber
    ? `tel:${school.phoneNumber.replace(/[^+\d]/g, '')}`
    : null;
  const branchCount =
    school.operatingModel === 'MULTI_CAMPUS' ? Math.max(1, school.campusCount) : 1;

  const statusLabel =
    school.status === 'ACTIVE'
      ? 'Active'
      : school.status === 'SUSPENDED'
        ? 'Suspended'
        : 'Inactive';
  const statusToneClass =
    school.status === 'ACTIVE'
      ? 'text-[#1B6E1B] dark:text-[#4ade80]'
      : school.status === 'SUSPENDED'
        ? 'text-amber-700 dark:text-amber-400'
        : 'text-slate-500 dark:text-slate-400';

  const handleCopyValue = async (field: CopyField, value: string, failureMessage: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopiedField(null), 1800);
    } catch {
      notify('error', failureMessage);
    }
  };

  const enterEditMode = (focusLocation = false) => {
    if (!canEdit) return;
    hydrateForm(school);
    focusLocationOnEditRef.current = focusLocation;
    setMode('edit');
  };

  const handleCaptureLocation = () => {
    if (!navigator.geolocation) {
      setLocationError('Location services are not supported in this browser.');
      return;
    }
    setLocating(true);
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = Number(position.coords.latitude.toFixed(6));
        const lng = Number(position.coords.longitude.toFixed(6));
        setLatInput(lat.toFixed(6));
        setLngInput(lng.toFixed(6));
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setLocationError(
            'Location permission denied. Allow location access to capture coordinates.'
          );
        } else if (err.code === err.TIMEOUT) {
          setLocationError('Timed out while fetching location. Please try again.');
        } else {
          setLocationError('Unable to determine your current location.');
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedWebsite = website.trim();
    const trimmedYear = establishedYear.trim();

    if (trimmedName.length < 2) {
      notify('error', 'Enter a school name (at least 2 characters).');
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      notify('error', 'Enter a valid email address.');
      return;
    }
    if (trimmedWebsite && !/^https?:\/\/.+/i.test(trimmedWebsite)) {
      notify('error', 'Website URL must start with http:// or https://.');
      return;
    }
    let parsedYear: number | null = null;
    if (trimmedYear) {
      const n = Number(trimmedYear);
      const maxYear = new Date().getFullYear();
      if (!Number.isInteger(n) || n < 1800 || n > maxYear) {
        notify('error', `Established year must be between 1800 and ${maxYear}.`);
        return;
      }
      parsedYear = n;
    }

    const latRaw = latInput.trim();
    const lngRaw = lngInput.trim();
    const latNum = latRaw ? Number(latRaw) : NaN;
    const lngNum = lngRaw ? Number(lngRaw) : NaN;
    if (!latRaw || !Number.isFinite(latNum) || latNum < -90 || latNum > 90) {
      setLocationError('Latitude is required (between -90 and 90).');
      notify('error', 'Enter a valid latitude between -90 and 90.');
      return;
    }
    if (!lngRaw || !Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) {
      setLocationError('Longitude is required (between -180 and 180).');
      notify('error', 'Enter a valid longitude between -180 and 180.');
      return;
    }
    setLocationError(null);
    setFieldErrors({});

    const trimmedReg = registrationNumber.trim();
    const trimmedNemis = nemisNumber.trim().toUpperCase();
    const trimmedKnec = knecCentreNumber.trim().toUpperCase();
    const trimmedPhone = phone.trim();

    setSaving(true);
    try {
      const checks: Array<{
        key: 'name' | 'registrationNumber' | 'nemisNumber' | 'knecCentreNumber' | 'email' | 'phone';
        field:
          | 'schoolName'
          | 'registrationNumber'
          | 'nemisNumber'
          | 'knecCentreNumber'
          | 'schoolEmail'
          | 'schoolPhone';
        value: string;
      }> = [{ key: 'name', field: 'schoolName', value: trimmedName }];
      if (trimmedReg) {
        checks.push({ key: 'registrationNumber', field: 'registrationNumber', value: trimmedReg });
      }
      if (trimmedNemis) {
        checks.push({ key: 'nemisNumber', field: 'nemisNumber', value: trimmedNemis });
      }
      if (trimmedKnec) {
        checks.push({ key: 'knecCentreNumber', field: 'knecCentreNumber', value: trimmedKnec });
      }
      if (trimmedEmail) {
        checks.push({ key: 'email', field: 'schoolEmail', value: trimmedEmail });
      }
      if (trimmedPhone) {
        checks.push({ key: 'phone', field: 'schoolPhone', value: trimmedPhone });
      }

      const availResults = await Promise.all(
        checks.map(async (c) => {
          const res = await checkFieldAvailability({
            field: c.field,
            value: c.value,
            excludeSchoolId: school.id,
            parentOrganizationId: school.organizationId,
          });
          return { key: c.key, res };
        })
      );
      const nextFieldErrors: Partial<
        Record<
          'name' | 'registrationNumber' | 'nemisNumber' | 'knecCentreNumber' | 'email' | 'phone',
          string
        >
      > = {};
      let firstMessage: string | null = null;
      for (const item of availResults) {
        if (!item.res.available) {
          const msg = item.res.message ?? 'This value is already registered.';
          nextFieldErrors[item.key] = msg;
          if (!firstMessage) firstMessage = msg;
        }
      }
      if (firstMessage) {
        setFieldErrors(nextFieldErrors);
        notify('error', firstMessage);
        setSaving(false);
        return;
      }

      const payload = {
        name: trimmedName,
        logoUrl: logoUrl ?? null,
        motto: motto.trim() || null,
        vision: vision.trim() || null,
        mission: mission.trim() || null,
        operatingModel,
        schoolType,
        status,
        registrationNumber: trimmedReg || null,
        nemisNumber: trimmedNemis || null,
        knecCentreNumber: trimmedKnec || null,
        establishedYear: parsedYear,
        county: county.trim() || null,
        subCounty: subCounty.trim() || null,
        location: location.trim() || null,
        latitude: Number(latNum.toFixed(6)),
        longitude: Number(lngNum.toFixed(6)),
        nearestLandmark: landmark.trim() || null,
        email: trimmedEmail || null,
        phoneNumber: trimmedPhone || null,
        website: trimmedWebsite || null,
        poAddress: poAddress.trim() || null,
        ...(schoolEmailOtp.verificationToken
          ? { emailVerificationToken: schoolEmailOtp.verificationToken }
          : {}),
        ...(schoolPhoneOtp.verificationToken
          ? { phoneVerificationToken: schoolPhoneOtp.verificationToken }
          : {}),
      };
      const res = await apiFetch<{ school: SchoolRecord }>(`/schools/${school.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await onUpdated(res.school);
      notify('success', `School "${res.school.name}" updated.`);
      setMode('view');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update school.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-950/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="school-detail-modal-title"
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <div
        className={`w-full ${mode === 'edit' ? 'max-w-6xl' : 'max-w-4xl'} max-h-[92vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden animate-modal-in`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 sm:px-7 py-5 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <EntityLogoHeaderBadge
              logoUrl={school.logoUrl}
              name={school.name}
              code={school.code}
              defaultInitials="SC"
            />
            <div className="min-w-0">
              <h2
                id="school-detail-modal-title"
                className="font-display text-lg sm:text-xl font-bold tracking-tight text-white truncate"
              >
                {mode === 'edit' ? 'Edit school' : school.name}
              </h2>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-emerald-100/90">
                <span className="font-mono tabular-nums text-white font-medium">
                  {school.code}
                </span>
                {school.organizationName && (
                  <>
                    <span aria-hidden="true" className="text-emerald-200/70">·</span>
                    <span className="truncate">{school.organizationName}</span>
                  </>
                )}
                <span aria-hidden="true" className="text-emerald-200/70">·</span>
                <span className="font-medium text-white">
                  {school.schoolType === 'PUBLIC' ? 'Public school' : 'Private school'}
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close modal"
            disabled={saving}
            onClick={onClose}
            className="w-9 h-9 rounded-lg inline-flex items-center justify-center text-white/80 hover:text-white hover:bg-white/15 transition-colors focus-visible:outline-2 focus-visible:outline-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {mode === 'view' ? (
          <>
            {/* At-a-glance Summary Strip */}
            <dl className="grid grid-cols-2 sm:grid-cols-4 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 shrink-0">
              <div className="px-5 sm:px-6 py-3.5 border-r border-b sm:border-b-0 border-slate-200/70 dark:border-slate-800">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Status
                </dt>
                <dd className={`mt-1 text-sm font-semibold ${statusToneClass}`}>
                  {statusLabel}
                </dd>
              </div>
              <div className="px-5 sm:px-6 py-3.5 sm:border-r border-b sm:border-b-0 border-slate-200/70 dark:border-slate-800">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Operating model
                </dt>
                <dd className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                  {school.operatingModel === 'MULTI_CAMPUS' ? 'Multi-campus' : 'Standalone'}
                </dd>
              </div>
              <div className="px-5 sm:px-6 py-3.5 border-r border-slate-200/70 dark:border-slate-800">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Branches
                </dt>
                <dd className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {branchCount}
                </dd>
              </div>
              <div className="px-5 sm:px-6 py-3.5">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Established
                </dt>
                <dd className="mt-1 font-mono text-sm tabular-nums text-slate-700 dark:text-slate-300">
                  {school.establishedYear ?? '—'}
                </dd>
              </div>
            </dl>

            {/* Primary Details */}
            <div className="flex-1 overflow-y-auto px-6 sm:px-7 py-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8 md:gap-0 md:divide-x md:divide-slate-100 md:dark:divide-slate-800">
                {/* Left Column: Location & Registration */}
                <section className="md:pr-8 space-y-5">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Location &amp; registration
                  </h3>

                  <dl className="space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          County
                        </dt>
                        <dd className="mt-1 text-sm text-slate-900 dark:text-slate-100">
                          {school.county || (
                            <span className="text-slate-400 dark:text-slate-500">Not set</span>
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Sub-county
                        </dt>
                        <dd className="mt-1 text-sm text-slate-900 dark:text-slate-100">
                          {school.subCounty || (
                            <span className="text-slate-400 dark:text-slate-500">Not set</span>
                          )}
                        </dd>
                      </div>
                    </div>

                    <div>
                      <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Area / Location
                      </dt>
                      <dd className="mt-1 text-sm text-slate-900 dark:text-slate-100">
                        {school.location || (
                          <span className="text-slate-400 dark:text-slate-500">Not set</span>
                        )}
                      </dd>
                    </div>

                    <div>
                      <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Nearest landmark
                      </dt>
                      <dd className="mt-1 text-sm text-slate-900 dark:text-slate-100">
                        {school.nearestLandmark || (
                          <span className="text-slate-400 dark:text-slate-500">Not set</span>
                        )}
                      </dd>
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Registration no.
                          </dt>
                          <dd className="mt-1 font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100">
                            {school.registrationNumber || (
                              <span className="font-sans text-slate-400 dark:text-slate-500">Not set</span>
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            NEMIS code
                          </dt>
                          <dd className="mt-1 font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100">
                            {school.nemisNumber || (
                              <span className="font-sans text-slate-400 dark:text-slate-500">Not set</span>
                            )}
                          </dd>
                        </div>
                      </div>
                      <div>
                        <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          KNEC centre number
                        </dt>
                        <dd className="mt-1 font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100">
                          {school.knecCentreNumber || (
                            <span className="font-sans text-slate-400 dark:text-slate-500">Not set</span>
                          )}
                        </dd>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                      <dt className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        <span>GPS coordinates</span>
                        {hasCoords && (
                          <CopyValueButton
                            label="Coordinates"
                            copied={copiedField === 'coords'}
                            onClick={() =>
                              void handleCopyValue(
                                'coords',
                                `${school.latitude!.toFixed(6)}, ${school.longitude!.toFixed(6)}`,
                                'Unable to copy coordinates.'
                              )
                            }
                          />
                        )}
                      </dt>
                      {hasCoords ? (
                        <dd className="mt-2 grid grid-cols-2 gap-4">
                          <div>
                            <span className="block text-[11px] text-slate-400 dark:text-slate-500">
                              Latitude
                            </span>
                            <span className="mt-0.5 block font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100">
                              {school.latitude!.toFixed(6)}°
                            </span>
                          </div>
                          <div>
                            <span className="block text-[11px] text-slate-400 dark:text-slate-500">
                              Longitude
                            </span>
                            <span className="mt-0.5 block font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100">
                              {school.longitude!.toFixed(6)}°
                            </span>
                          </div>
                        </dd>
                      ) : (
                        <dd className="mt-1.5 flex items-center justify-between gap-3">
                          <span className="text-sm text-slate-400 dark:text-slate-500">
                            Not captured
                          </span>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => enterEditMode(true)}
                              className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22] rounded"
                            >
                              Add coordinates
                            </button>
                          )}
                        </dd>
                      )}
                    </div>
                  </dl>
                </section>

                {/* Right Column: Contact & Address */}
                <section className="pt-7 border-t border-slate-100 dark:border-slate-800 md:pt-0 md:border-t-0 md:pl-8 space-y-5">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Contact &amp; address
                  </h3>

                  <dl className="space-y-4">
                    <div>
                      <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Phone number
                      </dt>
                      <dd className="mt-1 flex items-center justify-between gap-2">
                        {school.phoneNumber ? (
                          <>
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              <a
                                href={phoneHref ?? undefined}
                                className="font-mono text-sm tabular-nums text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] hover:underline underline-offset-2 transition-colors truncate"
                              >
                                {school.phoneNumber}
                              </a>
                              {school.phoneVerifiedAt && (
                                <VerifiedBadgeIcon
                                  label="Verified phone number"
                                  verifiedAt={school.phoneVerifiedAt}
                                  className="w-4 h-4"
                                />
                              )}
                            </span>
                            <CopyValueButton
                              label="Phone number"
                              copied={copiedField === 'phone'}
                              onClick={() =>
                                void handleCopyValue(
                                  'phone',
                                  school.phoneNumber!,
                                  'Unable to copy phone number.'
                                )
                              }
                            />
                          </>
                        ) : (
                          <span className="text-sm text-slate-400 dark:text-slate-500">
                            Not set
                          </span>
                        )}
                      </dd>
                    </div>

                    <div>
                      <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Email address
                      </dt>
                      <dd className="mt-1 flex items-center justify-between gap-2">
                        {school.email ? (
                          <>
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              <a
                                href={`mailto:${school.email}`}
                                className="text-sm text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] hover:underline underline-offset-2 transition-colors break-all"
                              >
                                {school.email}
                              </a>
                              {school.emailVerifiedAt && (
                                <VerifiedBadgeIcon
                                  label="Verified email address"
                                  verifiedAt={school.emailVerifiedAt}
                                  className="w-4 h-4"
                                />
                              )}
                            </span>
                            <CopyValueButton
                              label="Email address"
                              copied={copiedField === 'email'}
                              onClick={() =>
                                void handleCopyValue(
                                  'email',
                                  school.email!,
                                  'Unable to copy email address.'
                                )
                              }
                            />
                          </>
                        ) : (
                          <span className="text-sm text-slate-400 dark:text-slate-500">
                            Not set
                          </span>
                        )}
                      </dd>
                    </div>

                    <div>
                      <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Website
                      </dt>
                      <dd className="mt-1 flex items-center justify-between gap-2">
                        {websiteHref ? (
                          <>
                            <a
                              href={websiteHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-sm text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] hover:underline underline-offset-2 transition-colors truncate"
                            >
                              {school.website}
                            </a>
                            <CopyValueButton
                              label="Website"
                              copied={copiedField === 'website'}
                              onClick={() =>
                                void handleCopyValue(
                                  'website',
                                  school.website!,
                                  'Unable to copy website.'
                                )
                              }
                            />
                          </>
                        ) : (
                          <span className="text-sm text-slate-400 dark:text-slate-500">
                            Not set
                          </span>
                        )}
                      </dd>
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                      <dt className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        <span>Address</span>
                        {parsedAddress && (
                          <CopyValueButton
                            label="Address"
                            copied={copiedField === 'address'}
                            onClick={() =>
                              void handleCopyValue(
                                'address',
                                school.poAddress!.trim(),
                                'Unable to copy address.'
                              )
                            }
                          />
                        )}
                      </dt>
                      <dd className="mt-1.5">
                        {parsedAddress ? (
                          <div>
                            <p className="font-mono text-sm tabular-nums text-slate-900 dark:text-slate-100">
                              {parsedAddress.primary}
                            </p>
                            {parsedAddress.secondary && (
                              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                {parsedAddress.secondary}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-sm text-slate-400 dark:text-slate-500">
                            Not set
                          </span>
                        )}
                      </dd>
                    </div>
                  </dl>
                </section>
              </div>

              {/* Motto, Vision & Mission */}
              <section className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Motto, vision &amp; mission
                </h3>
                <dl className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  <div>
                    <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Motto
                    </dt>
                    <dd className="mt-1 text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                      {school.motto ? (
                        <span className="italic">&ldquo;{school.motto}&rdquo;</span>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">Not set</span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Vision
                    </dt>
                    <dd className="mt-1 text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                      {school.vision || (
                        <span className="text-slate-400 dark:text-slate-500">Not set</span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Mission
                    </dt>
                    <dd className="mt-1 text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                      {school.mission || (
                        <span className="text-slate-400 dark:text-slate-500">Not set</span>
                      )}
                    </dd>
                  </div>
                </dl>
              </section>

              {/* School Documents */}
              <EntityDocumentsSection
                title="School documents"
                emptyDescription="No school documents uploaded yet."
                documents={school.documents ?? []}
                typeOptions={SCHOOL_DOC_TYPE_OPTIONS}
                canManage={canEdit}
                onPreview={setPreviewDoc}
                onUpload={async (payload) => {
                  const res = await apiFetch<{ school: SchoolRecord }>(
                    `/schools/${school.id}/documents`,
                    { method: 'POST', body: JSON.stringify(payload) }
                  );
                  await onUpdated(res.school);
                }}
                onDelete={async (documentId) => {
                  const res = await apiFetch<{ school: SchoolRecord }>(
                    `/schools/${school.id}/documents/${encodeURIComponent(documentId)}`,
                    { method: 'DELETE' }
                  );
                  await onUpdated(res.school);
                }}
              />

              {/* Quiet Record Line */}
              <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  Created{' '}
                  <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {formatDate(school.createdAt)}
                  </span>
                </span>
                <span>
                  Last updated{' '}
                  <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {formatDate(school.updatedAt)}
                  </span>
                </span>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="px-6 sm:px-7 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-3 shrink-0">
              {canViewBranches && onOpenBranches ? (
                <button
                  type="button"
                  onClick={() => onOpenBranches(school.id)}
                  className="h-10 px-4 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  <GitBranch className="w-3.5 h-3.5" />
                  <span>View branches</span>
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2.5 ml-auto">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-10 px-4 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  Close
                </button>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => enterEditMode(false)}
                    className="h-10 px-5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit school</span>
                  </button>
                )}
              </div>
            </div>
          </>
        ) : (
          <form onSubmit={handleSave} className="flex flex-col flex-1 min-h-0">
            <div className="flex-1 overflow-y-auto px-6 sm:px-7 py-5">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-0 lg:divide-x lg:divide-slate-200/80 dark:lg:divide-slate-800">
                {/* Left Column: Identity & Registration */}
                <div className="lg:col-span-6 lg:pr-7 space-y-4">
                  <div className="flex flex-col sm:flex-row gap-4 items-start">
                    <LogoUploadAvatar
                      logoUrl={logoUrl}
                      name={name || school.name}
                      code={school.code}
                      defaultInitials="SC"
                      label="School logo"
                      helperText="PNG, JPG, WebP (max 2 MB)"
                      disabled={saving}
                      sizeClass="w-20 h-20"
                      textClass="text-xl"
                      onChange={setLogoUrl}
                    />
                    <div className="flex-1 min-w-0 w-full grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                      <div className="sm:col-span-2">
                        <FormFieldLabel
                          htmlFor="edit-school-name"
                          label="School name"
                          required
                        />
                        <input
                          id="edit-school-name"
                          type="text"
                          required
                          aria-required="true"
                          autoFocus
                          maxLength={140}
                          value={name}
                          aria-invalid={Boolean(fieldErrors.name)}
                          onChange={(e) => {
                            setName(e.target.value);
                            if (fieldErrors.name) setFieldErrors((p) => ({ ...p, name: undefined }));
                          }}
                          placeholder="e.g. Savanna Academy"
                          className={`w-full h-9.5 px-3 rounded-lg border bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                            fieldErrors.name
                              ? 'border-red-400 dark:border-red-500 focus:ring-red-500/20 focus:border-red-500'
                              : 'border-slate-300 dark:border-slate-700 focus:ring-[#228B22]/35 focus:border-[#228B22]'
                          }`}
                        />
                        {fieldErrors.name && (
                          <p className="mt-1 text-xs text-red-600 dark:text-red-400">{fieldErrors.name}</p>
                        )}
                      </div>
                      <div>
                        <FormFieldLabel htmlFor="edit-school-code" label="School code" />
                        <input
                          id="edit-school-code"
                          type="text"
                          readOnly
                          value={school.code}
                          className="w-full h-9.5 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-mono tabular-nums uppercase text-slate-500 dark:text-slate-400 focus:outline-none cursor-default"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <div>
                      <FormFieldLabel
                        htmlFor="edit-school-model"
                        label="Operating model"
                        required
                      />
                      <select
                        id="edit-school-model"
                        required
                        aria-required="true"
                        value={operatingModel}
                        onChange={(e) => setOperatingModel(e.target.value as OperatingModel)}
                        className="w-full h-9.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                      >
                        <option value="STANDALONE">Standalone</option>
                        <option value="MULTI_CAMPUS">Multi-campus</option>
                      </select>
                    </div>
                    <div>
                      <FormFieldLabel
                        htmlFor="edit-school-type"
                        label="School type"
                        required
                      />
                      <select
                        id="edit-school-type"
                        required
                        aria-required="true"
                        value={schoolType}
                        onChange={(e) => setSchoolType(e.target.value as SchoolType)}
                        className="w-full h-9.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                      >
                        <option value="PRIVATE">Private</option>
                        <option value="PUBLIC">Public</option>
                      </select>
                    </div>
                    <div>
                      <FormFieldLabel
                        htmlFor="edit-school-status"
                        label="Status"
                        required
                      />
                      <select
                        id="edit-school-status"
                        required
                        aria-required="true"
                        value={status}
                        onChange={(e) => setStatus(e.target.value as RecordStatus)}
                        className="w-full h-9.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                      >
                        <option value="ACTIVE">Active</option>
                        <option value="SUSPENDED">Suspended</option>
                        <option value="INACTIVE">Inactive</option>
                      </select>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                    <div>
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Registration &amp; identifiers
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Official ministry, examination centre, and founding details.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label
                          htmlFor="edit-school-reg"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                        >
                          Registration number
                        </label>
                        <input
                          id="edit-school-reg"
                          type="text"
                          maxLength={80}
                          value={registrationNumber}
                          aria-invalid={Boolean(fieldErrors.registrationNumber)}
                          onChange={(e) => {
                            setRegistrationNumber(e.target.value);
                            if (fieldErrors.registrationNumber) {
                              setFieldErrors((p) => ({ ...p, registrationNumber: undefined }));
                            }
                          }}
                          placeholder="e.g. MOE/SEC/12345"
                          className={`w-full h-9.5 px-3 rounded-lg border bg-white dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                            fieldErrors.registrationNumber
                              ? 'border-red-400 dark:border-red-500 focus:ring-red-500/20 focus:border-red-500'
                              : 'border-slate-300 dark:border-slate-700 focus:ring-[#228B22]/35 focus:border-[#228B22]'
                          }`}
                        />
                        {fieldErrors.registrationNumber && (
                          <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                            {fieldErrors.registrationNumber}
                          </p>
                        )}
                      </div>
                      <div>
                        <label
                          htmlFor="edit-school-year"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                        >
                          Established year
                        </label>
                        <input
                          id="edit-school-year"
                          type="number"
                          min={1800}
                          max={new Date().getFullYear()}
                          value={establishedYear}
                          onChange={(e) => setEstablishedYear(e.target.value)}
                          placeholder="e.g. 2005"
                          className="w-full h-9.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="edit-school-nemis"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                        >
                          NEMIS code
                        </label>
                        <input
                          id="edit-school-nemis"
                          type="text"
                          maxLength={40}
                          value={nemisNumber}
                          aria-invalid={Boolean(fieldErrors.nemisNumber)}
                          onChange={(e) => {
                            setNemisNumber(e.target.value);
                            if (fieldErrors.nemisNumber) {
                              setFieldErrors((p) => ({ ...p, nemisNumber: undefined }));
                            }
                          }}
                          placeholder="e.g. K23456"
                          className={`w-full h-9.5 px-3 rounded-lg border bg-white dark:bg-slate-950 text-sm font-mono uppercase text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:normal-case placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                            fieldErrors.nemisNumber
                              ? 'border-red-400 dark:border-red-500 focus:ring-red-500/20 focus:border-red-500'
                              : 'border-slate-300 dark:border-slate-700 focus:ring-[#228B22]/35 focus:border-[#228B22]'
                          }`}
                        />
                        {fieldErrors.nemisNumber && (
                          <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                            {fieldErrors.nemisNumber}
                          </p>
                        )}
                      </div>
                      <div>
                        <label
                          htmlFor="edit-school-knec"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                        >
                          KNEC centre number
                        </label>
                        <input
                          id="edit-school-knec"
                          type="text"
                          maxLength={32}
                          value={knecCentreNumber}
                          aria-invalid={Boolean(fieldErrors.knecCentreNumber)}
                          onChange={(e) => {
                            setKnecCentreNumber(e.target.value);
                            if (fieldErrors.knecCentreNumber) {
                              setFieldErrors((p) => ({ ...p, knecCentreNumber: undefined }));
                            }
                          }}
                          placeholder="e.g. 20400123"
                          className={`w-full h-9.5 px-3 rounded-lg border bg-white dark:bg-slate-950 text-sm font-mono uppercase text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:normal-case placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                            fieldErrors.knecCentreNumber
                              ? 'border-red-400 dark:border-red-500 focus:ring-red-500/20 focus:border-red-500'
                              : 'border-slate-300 dark:border-slate-700 focus:ring-[#228B22]/35 focus:border-[#228B22]'
                          }`}
                        />
                        {fieldErrors.knecCentreNumber && (
                          <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                            {fieldErrors.knecCentreNumber}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                    <div>
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Motto, vision &amp; mission
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        School identity statements displayed to staff and families.
                      </p>
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label
                          htmlFor="edit-school-motto"
                          className="text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Motto
                        </label>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400">
                          {motto.length}/160
                        </span>
                      </div>
                      <input
                        id="edit-school-motto"
                        type="text"
                        maxLength={160}
                        value={motto}
                        onChange={(e) => setMotto(e.target.value)}
                        placeholder="e.g. Strive for Excellence"
                        className="w-full h-9.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label
                            htmlFor="edit-school-vision"
                            className="text-xs font-medium text-slate-700 dark:text-slate-300"
                          >
                            Vision
                          </label>
                          <span className="text-[11px] font-mono tabular-nums text-slate-400">
                            {vision.length}/500
                          </span>
                        </div>
                        <textarea
                          id="edit-school-vision"
                          rows={3}
                          maxLength={500}
                          value={vision}
                          onChange={(e) => setVision(e.target.value)}
                          placeholder="The future your school aspires to shape for learners."
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 resize-none focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                        />
                      </div>
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label
                            htmlFor="edit-school-mission"
                            className="text-xs font-medium text-slate-700 dark:text-slate-300"
                          >
                            Mission
                          </label>
                          <span className="text-[11px] font-mono tabular-nums text-slate-400">
                            {mission.length}/500
                          </span>
                        </div>
                        <textarea
                          id="edit-school-mission"
                          rows={3}
                          maxLength={500}
                          value={mission}
                          onChange={(e) => setMission(e.target.value)}
                          placeholder="How your school delivers quality education every day."
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 resize-none focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right Column: Location & Contact */}
                <div className="lg:col-span-6 lg:pl-7 pt-5 border-t border-slate-100 dark:border-slate-800 lg:pt-0 lg:border-t-0 space-y-4">
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Location &amp; coordinates
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          Physical area, landmark, and GPS coordinates.
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={locating || saving}
                          onClick={handleCaptureLocation}
                          className="h-8 px-3 text-xs font-medium rounded-lg border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/8 transition-colors inline-flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap shrink-0"
                        >
                          {locating ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Locating…</span>
                            </>
                          ) : (
                            <>
                              <Crosshair className="w-3.5 h-3.5" />
                              <span>{latInput.trim() && lngInput.trim() ? 'Refresh GPS' : 'Use GPS'}</span>
                            </>
                          )}
                        </button>
                        {(latInput.trim() || lngInput.trim()) && !locating && (
                          <button
                            type="button"
                            aria-label="Clear coordinates"
                            onClick={() => {
                              setLatInput('');
                              setLngInput('');
                              setLocationError(null);
                            }}
                            className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label
                          htmlFor="edit-school-county"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                        >
                          County
                        </label>
                        <select
                          id="edit-school-county"
                          value={county}
                          onChange={(e) => {
                            setCounty(e.target.value);
                            setSubCounty('');
                          }}
                          className="w-full h-9.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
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
                        <label
                          htmlFor="edit-school-sub-county"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                        >
                          Sub-county
                        </label>
                        <select
                          id="edit-school-sub-county"
                          value={subCounty}
                          disabled={!county}
                          onChange={(e) => setSubCounty(e.target.value)}
                          className="w-full h-9.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 disabled:bg-slate-50 disabled:dark:bg-slate-950/60 disabled:text-slate-400 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                        >
                          <option value="">
                            {county ? 'Select sub-county' : 'Select county first'}
                          </option>
                          {subCounty && !getSubCountiesForCounty(county).includes(subCounty) && (
                            <option value={subCounty}>{subCounty}</option>
                          )}
                          {getSubCountiesForCounty(county).map((sc) => (
                            <option key={sc} value={sc}>
                              {sc}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor="edit-school-location"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                        >
                          Area / Location
                        </label>
                        <input
                          ref={locationInputRef}
                          id="edit-school-location"
                          type="text"
                          maxLength={160}
                          value={location}
                          onChange={(e) => setLocation(e.target.value)}
                          placeholder="e.g. Westlands, Nairobi"
                          className="w-full h-9.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="edit-school-landmark"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                        >
                          Nearest landmark
                        </label>
                        <input
                          id="edit-school-landmark"
                          type="text"
                          maxLength={160}
                          value={landmark}
                          onChange={(e) => setLandmark(e.target.value)}
                          placeholder="e.g. Opposite Sarit Centre"
                          className="w-full h-9.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                        />
                      </div>
                      <div>
                        <FormFieldLabel
                          htmlFor="edit-school-lat"
                          label="Latitude"
                          required
                        />
                        <input
                          id="edit-school-lat"
                          type="text"
                          readOnly
                          required
                          aria-required="true"
                          aria-readonly="true"
                          value={latInput}
                          placeholder="Use GPS button"
                          className="w-full h-9.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 placeholder:font-sans cursor-default select-text focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                        />
                      </div>
                      <div>
                        <FormFieldLabel
                          htmlFor="edit-school-lng"
                          label="Longitude"
                          required
                        />
                        <input
                          id="edit-school-lng"
                          type="text"
                          readOnly
                          required
                          aria-required="true"
                          aria-readonly="true"
                          value={lngInput}
                          placeholder="Use GPS button"
                          className="w-full h-9.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 placeholder:font-sans cursor-default select-text focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                        />
                      </div>
                    </div>
                    {locationError && (
                      <p className="text-[11px] text-red-600 dark:text-red-400">{locationError}</p>
                    )}
                  </div>

                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Contact &amp; address
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <VerifiedContactField
                        id="edit-school-email"
                        label="Email"
                        type="email"
                        value={email}
                        placeholder="e.g. info@school.ac.ke"
                        maxLength={255}
                        required={false}
                        showVerify={verificationPolicy.requireEmail && Boolean(email.trim())}
                        canVerify={schoolEmailOtp.canVerify}
                        verified={isEmailVerifiedNow}
                        checking={schoolEmailOtp.checking}
                        availabilityError={schoolEmailOtp.availabilityError}
                        fieldError={fieldErrors.email}
                        otpSent={schoolEmailOtp.otpSent}
                        otp={schoolEmailOtp.otp}
                        otpSending={schoolEmailOtp.otpSending}
                        otpVerifying={schoolEmailOtp.otpVerifying}
                        otpError={schoolEmailOtp.otpError}
                        otpPreview={schoolEmailOtp.otpPreview}
                        previewHint="Email verification code (preview):"
                        cooldownRemaining={schoolEmailOtp.cooldownRemaining}
                        disabled={saving}
                        otpAriaLabel="School email verification code"
                        verifiedLabel="School email address verified"
                        onChange={(val) => {
                          schoolEmailOtp.handleValueChange(val);
                          setEmail(val);
                          if (fieldErrors.email) setFieldErrors((p) => ({ ...p, email: undefined }));
                        }}
                        onSendOtp={() => void schoolEmailOtp.sendOtp()}
                        onOtpChange={schoolEmailOtp.setOtp}
                        onConfirmOtp={() => void schoolEmailOtp.confirmOtp()}
                      />
                      <VerifiedContactField
                        id="edit-school-phone"
                        label="Phone number"
                        type="tel"
                        value={phone}
                        placeholder="e.g. +254 712 345 678"
                        maxLength={40}
                        required={false}
                        showVerify={verificationPolicy.requirePhone && Boolean(phone.trim())}
                        canVerify={schoolPhoneOtp.canVerify}
                        verified={isPhoneVerifiedNow}
                        checking={schoolPhoneOtp.checking}
                        availabilityError={schoolPhoneOtp.availabilityError}
                        fieldError={fieldErrors.phone}
                        otpSent={schoolPhoneOtp.otpSent}
                        otp={schoolPhoneOtp.otp}
                        otpSending={schoolPhoneOtp.otpSending}
                        otpVerifying={schoolPhoneOtp.otpVerifying}
                        otpError={schoolPhoneOtp.otpError}
                        otpPreview={schoolPhoneOtp.otpPreview}
                        previewHint="Phone verification code (preview):"
                        cooldownRemaining={schoolPhoneOtp.cooldownRemaining}
                        disabled={saving}
                        inputClassName="font-mono tabular-nums"
                        otpAriaLabel="School phone verification code"
                        verifiedLabel="School phone number verified"
                        onChange={(val) => {
                          schoolPhoneOtp.handleValueChange(val);
                          setPhone(val);
                          if (fieldErrors.phone) setFieldErrors((p) => ({ ...p, phone: undefined }));
                        }}
                        onSendOtp={() => void schoolPhoneOtp.sendOtp()}
                        onOtpChange={schoolPhoneOtp.setOtp}
                        onConfirmOtp={() => void schoolPhoneOtp.confirmOtp()}
                      />
                      <div>
                        <label
                          htmlFor="edit-school-website"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                        >
                          Website
                        </label>
                        <input
                          id="edit-school-website"
                          type="url"
                          maxLength={200}
                          value={website}
                          onChange={(e) => setWebsite(e.target.value)}
                          placeholder="https://school.ac.ke"
                          className="w-full h-9.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="edit-school-po-address"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                        >
                          Address
                        </label>
                        <input
                          id="edit-school-po-address"
                          type="text"
                          maxLength={160}
                          value={poAddress}
                          onChange={(e) => setPoAddress(e.target.value)}
                          placeholder="e.g. 419 - 01001 Kalimoni"
                          className="w-full h-9.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="px-6 sm:px-7 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  hydrateForm(school);
                  setMode('view');
                }}
                className="h-10 px-4 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-10 px-5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{saving ? 'Saving…' : 'Save changes'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
      <DocumentPreviewModal document={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
}
