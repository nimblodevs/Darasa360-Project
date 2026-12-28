import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Crosshair,
  Loader2,
  Pencil,
  X,
} from 'lucide-react';
import type { CampusDocumentType, CampusRecord } from '@shared/types.ts';
import { KENYA_COUNTIES, getSubCountiesForCounty } from '@shared/kenyaLocations.ts';
import { apiFetch } from '../lib/api.ts';
import { normalizePhoneForComparison } from '../lib/schoolFormUtils.ts';
import {
  useContactOtpVerification,
  useContactVerificationPolicy,
} from '../lib/useContactVerification.ts';
import { DocumentPreviewModal, type DocumentPreviewItem } from './DocumentPreviewModal.tsx';
import { EntityDocumentsSection, type EntityDocumentTypeOption } from './EntityDocumentsSection.tsx';
import { FormFieldLabel } from './FormFieldLabel.tsx';
import { EntityLogoHeaderBadge, LogoUploadAvatar } from './LogoUploadAvatar.tsx';
import { useToast } from './ToastProvider.tsx';
import { VerifiedBadgeIcon } from './VerifiedBadgeIcon.tsx';
import { VerifiedContactField } from './VerifiedContactField.tsx';

const CAMPUS_DOC_TYPE_OPTIONS: EntityDocumentTypeOption[] = [
  { value: 'REGISTRATION_CERTIFICATE', label: 'Branch Registration Certificate' },
  { value: 'BUSINESS_PERMIT', label: 'County Business Permit' },
  { value: 'SAFETY_CERTIFICATE', label: 'Fire & Safety Certificate' },
  { value: 'OWNERSHIP_OR_LEASE_PROOF', label: 'Title Deed / Lease Agreement' },
  { value: 'HEALTH_INSPECTION', label: 'Public Health Inspection Report' },
  { value: 'OTHER', label: 'Other supporting document' },
] satisfies Array<{ value: CampusDocumentType; label: string }>;

export type BranchDetailRecord = CampusRecord & {
  schoolName: string;
  schoolCode: string;
};

export function splitPoAddress(raw: string): { primary: string; secondary: string | null } {
  const cleaned = raw.trim();
  const match = cleaned.match(/^((?:P\.?O\.?\s*Box\s*)?\d+\s*-\s*\d+)[,\s]+(.+)$/i);
  if (match) {
    return { primary: match[1].trim(), secondary: match[2].trim() || null };
  }
  const commaIdx = cleaned.indexOf(',');
  if (commaIdx > 0) {
    return {
      primary: cleaned.slice(0, commaIdx).trim(),
      secondary: cleaned.slice(commaIdx + 1).trim() || null,
    };
  }
  return { primary: cleaned, secondary: null };
}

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

type CopyField = 'coords' | 'phone' | 'email' | 'address';

interface CopyValueButtonProps {
  label: string;
  copied: boolean;
  onClick: () => void;
  showText?: boolean;
}

function CopyValueButton({ label, copied, onClick, showText = false }: CopyValueButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={copied ? `${label} copied` : `Copy ${label.toLowerCase()}`}
      className={`inline-flex items-center justify-center gap-1.5 rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] whitespace-nowrap shrink-0 ${
        showText
          ? 'h-7 px-2.5 text-[11px] font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          : 'w-7 h-7 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
      }`}
    >
      {copied ? (
        <>
          <Check className="w-3.5 h-3.5 text-[#1B6E1B] dark:text-[#4ade80]" />
          {showText && <span className="text-[#1B6E1B] dark:text-[#4ade80]">Copied</span>}
        </>
      ) : (
        <>
          <Copy className="w-3.5 h-3.5" />
          {showText && <span>Copy</span>}
        </>
      )}
    </button>
  );
}

interface BranchDetailModalProps {
  branch: BranchDetailRecord | null;
  initialMode?: 'view' | 'edit';
  canManageDocuments?: boolean;
  hqContacts?: {
    email: string;
    phone: string;
    poAddress: string;
  } | null;
  onClose: () => void;
  onUpdated: (updated: CampusRecord) => Promise<void> | void;
  suppressEscape?: boolean;
}

export function BranchDetailModal({
  branch,
  initialMode = 'view',
  canManageDocuments = false,
  hqContacts,
  onClose,
  onUpdated,
  suppressEscape = false,
}: BranchDetailModalProps) {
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
  const [poAddress, setPoAddress] = useState('');
  const [useHqContacts, setUseHqContacts] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copiedField, setCopiedField] = useState<CopyField | null>(null);
  const [previewDoc, setPreviewDoc] = useState<DocumentPreviewItem | null>(null);

  const branchEmailOtp = useContactOtpVerification({
    kind: 'email',
    value: email,
    contextLabel: name || branch?.name,
    checkUnique: false,
    enabled: Boolean(branch) && mode === 'edit',
    onNotify: notify,
  });

  const branchPhoneOtp = useContactOtpVerification({
    kind: 'phone',
    value: phone,
    contextLabel: name || branch?.name,
    checkUnique: false,
    enabled: Boolean(branch) && mode === 'edit',
    onNotify: notify,
  });

  const hydrateForm = (target: BranchDetailRecord) => {
    setName(target.name ?? '');
    setLogoUrl(target.logoUrl ?? null);
    setMotto(target.motto ?? '');
    setVision(target.vision ?? '');
    setMission(target.mission ?? '');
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
    setPoAddress(target.poAddress ?? '');
    setUseHqContacts(false);
    branchEmailOtp.reset();
    branchPhoneOtp.reset();
  };

  useEffect(() => {
    if (!branch) return;
    const allowedMode = branch.status === 'ACTIVE' ? initialMode : 'view';
    setMode(allowedMode);
    hydrateForm(branch);
    setCopiedField(null);
    setPreviewDoc(null);
  }, [branch, initialMode]);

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
    if (!branch || suppressEscape || previewDoc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        if (mode === 'edit' && initialMode === 'view') {
          hydrateForm(branch);
          setMode('view');
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [branch, suppressEscape, previewDoc, mode, initialMode, saving, onClose]);

  const resolvedHq = useMemo(() => {
    const hqEmail = (hqContacts?.email ?? '').trim();
    const hqPhone = (hqContacts?.phone ?? '').trim();
    const hqPoAddress = (hqContacts?.poAddress ?? '').trim();
    return {
      email: hqEmail,
      phone: hqPhone,
      poAddress: hqPoAddress,
      hasAny: Boolean(hqEmail || hqPhone || hqPoAddress),
    };
  }, [hqContacts]);

  if (!branch) return null;

  const hasCoords = typeof branch.latitude === 'number' && typeof branch.longitude === 'number';
  const parsedAddress = branch.poAddress ? splitPoAddress(branch.poAddress) : null;
  const emailUnchangedAndVerified =
    Boolean(branch.emailVerifiedAt) &&
    Boolean(email.trim()) &&
    email.trim().toLowerCase() === (branch.email ?? '').trim().toLowerCase();
  const phoneUnchangedAndVerified =
    Boolean(branch.phoneVerifiedAt) &&
    Boolean(phone.trim()) &&
    normalizePhoneForComparison(phone) ===
      normalizePhoneForComparison(branch.phoneNumber ?? '');
  const isEmailVerifiedNow = emailUnchangedAndVerified || branchEmailOtp.verified;
  const isPhoneVerifiedNow = phoneUnchangedAndVerified || branchPhoneOtp.verified;
  const statusLabel =
    branch.status === 'ACTIVE'
      ? 'Active'
      : branch.status === 'SUSPENDED'
        ? 'Suspended'
        : 'Inactive';
  const statusToneClass =
    branch.status === 'ACTIVE'
      ? 'text-[#1B6E1B] dark:text-[#4ade80]'
      : branch.status === 'SUSPENDED'
        ? 'text-amber-700 dark:text-amber-400'
        : 'text-slate-500 dark:text-slate-400';

  const hqSummary = [resolvedHq.email, resolvedHq.phone, resolvedHq.poAddress]
    .filter(Boolean)
    .join(' · ');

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
    hydrateForm(branch);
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

  const handleToggleHqContacts = (checked: boolean) => {
    setUseHqContacts(checked);
    if (checked) {
      branchEmailOtp.handleValueChange(resolvedHq.email);
      branchPhoneOtp.handleValueChange(resolvedHq.phone);
      setEmail(resolvedHq.email);
      setPhone(resolvedHq.phone);
      setPoAddress(resolvedHq.poAddress);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();
    if (trimmedName.length < 2) {
      notify('error', 'Enter a branch name (at least 2 characters).');
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      notify('error', 'Enter a valid email address.');
      return;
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

    setSaving(true);
    try {
      const payload = {
        name: trimmedName,
        logoUrl: logoUrl ?? null,
        motto: motto.trim() || null,
        vision: vision.trim() || null,
        mission: mission.trim() || null,
        county: county.trim() || null,
        subCounty: subCounty.trim() || null,
        location: location.trim() || null,
        latitude: Number(latNum.toFixed(6)),
        longitude: Number(lngNum.toFixed(6)),
        nearestLandmark: landmark.trim() || null,
        email: trimmedEmail || null,
        phoneNumber: phone.trim() || null,
        poAddress: poAddress.trim() || null,
        ...(branchEmailOtp.verificationToken
          ? { emailVerificationToken: branchEmailOtp.verificationToken }
          : {}),
        ...(branchPhoneOtp.verificationToken
          ? { phoneVerificationToken: branchPhoneOtp.verificationToken }
          : {}),
      };
      const res = await apiFetch<{ campus: CampusRecord }>(`/campuses/${branch.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await onUpdated(res.campus);
      notify('success', `Branch "${res.campus.name}" updated.`);
      setMode('view');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update branch.');
    } finally {
      setSaving(false);
    }
  };

  const phoneHref = branch.phoneNumber
    ? `tel:${branch.phoneNumber.replace(/[^+\d]/g, '')}`
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-950/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="branch-detail-modal-title"
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <div
        className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 sm:px-7 py-5 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <EntityLogoHeaderBadge
              logoUrl={branch.logoUrl}
              name={branch.name}
              code={branch.code}
              defaultInitials="BR"
            />
            <div className="min-w-0">
              <h2
                id="branch-detail-modal-title"
                className="font-display text-lg sm:text-xl font-bold tracking-tight text-white truncate"
              >
                {mode === 'edit' ? 'Edit branch' : branch.name}
              </h2>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-emerald-100/90">
                <span className="font-mono tabular-nums text-white font-medium">
                  {branch.code}
                </span>
                <span aria-hidden="true" className="text-emerald-200/70">·</span>
                <span className="truncate">{branch.schoolName}</span>
                {branch.isDefault && (
                  <>
                    <span aria-hidden="true" className="text-emerald-200/70">·</span>
                    <span className="font-semibold text-white">
                      HQ / Main
                    </span>
                  </>
                )}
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
                  Branch type
                </dt>
                <dd className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                  {branch.isDefault ? 'Default HQ' : 'Campus branch'}
                </dd>
              </div>
              <div className="px-5 sm:px-6 py-3.5 border-r border-slate-200/70 dark:border-slate-800">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  School code
                </dt>
                <dd className="mt-1 font-mono text-sm font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  {branch.schoolCode}
                </dd>
              </div>
              <div className="px-5 sm:px-6 py-3.5">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Created
                </dt>
                <dd className="mt-1 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300 leading-5">
                  {formatDate(branch.createdAt)}
                </dd>
              </div>
            </dl>

            {/* Primary Details */}
            <div className="flex-1 overflow-y-auto px-6 sm:px-7 py-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8 md:gap-0 md:divide-x md:divide-slate-100 md:dark:divide-slate-800">
                {/* Left Column: Location */}
                <section className="md:pr-8 space-y-5">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Location &amp; coordinates
                  </h3>

                  <dl className="space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          County
                        </dt>
                        <dd className="mt-1 text-sm text-slate-900 dark:text-slate-100">
                          {branch.county || (
                            <span className="text-slate-400 dark:text-slate-500">Not set</span>
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Sub-county
                        </dt>
                        <dd className="mt-1 text-sm text-slate-900 dark:text-slate-100">
                          {branch.subCounty || (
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
                        {branch.location || (
                          <span className="text-slate-400 dark:text-slate-500">Not set</span>
                        )}
                      </dd>
                    </div>

                    <div>
                      <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Nearest landmark
                      </dt>
                      <dd className="mt-1 text-sm text-slate-900 dark:text-slate-100">
                        {branch.nearestLandmark || (
                          <span className="text-slate-400 dark:text-slate-500">Not set</span>
                        )}
                      </dd>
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
                                `${branch.latitude!.toFixed(6)}, ${branch.longitude!.toFixed(6)}`,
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
                            <span className="mt-0.5 block font-mono text-sm tabular-nums text-slate-900 dark:text-slate-100">
                              {branch.latitude!.toFixed(6)}°
                            </span>
                          </div>
                          <div>
                            <span className="block text-[11px] text-slate-400 dark:text-slate-500">
                              Longitude
                            </span>
                            <span className="mt-0.5 block font-mono text-sm tabular-nums text-slate-900 dark:text-slate-100">
                              {branch.longitude!.toFixed(6)}°
                            </span>
                          </div>
                        </dd>
                      ) : (
                        <dd className="mt-1.5 flex items-center justify-between gap-3">
                          <span className="text-sm text-slate-400 dark:text-slate-500">
                            Not captured
                          </span>
                          {branch.status === 'ACTIVE' && (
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
                        {branch.phoneNumber ? (
                          <>
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              <a
                                href={phoneHref ?? undefined}
                                className="font-mono text-sm tabular-nums text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] hover:underline underline-offset-2 transition-colors truncate"
                              >
                                {branch.phoneNumber}
                              </a>
                              {branch.phoneVerifiedAt && (
                                <VerifiedBadgeIcon
                                  label="Verified phone number"
                                  verifiedAt={branch.phoneVerifiedAt}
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
                                  branch.phoneNumber!,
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
                        {branch.email ? (
                          <>
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              <a
                                href={`mailto:${branch.email}`}
                                className="text-sm text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] hover:underline underline-offset-2 transition-colors break-all"
                              >
                                {branch.email}
                              </a>
                              {branch.emailVerifiedAt && (
                                <VerifiedBadgeIcon
                                  label="Verified email address"
                                  verifiedAt={branch.emailVerifiedAt}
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
                                  branch.email!,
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
                                branch.poAddress!.trim(),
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
                      {branch.motto ? (
                        <span className="italic">&ldquo;{branch.motto}&rdquo;</span>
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
                      {branch.vision || (
                        <span className="text-slate-400 dark:text-slate-500">Not set</span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Mission
                    </dt>
                    <dd className="mt-1 text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                      {branch.mission || (
                        <span className="text-slate-400 dark:text-slate-500">Not set</span>
                      )}
                    </dd>
                  </div>
                </dl>
              </section>

              {/* Branch Documents */}
              <EntityDocumentsSection
                title="Branch documents"
                emptyDescription="No branch documents uploaded yet."
                documents={branch.documents ?? []}
                typeOptions={CAMPUS_DOC_TYPE_OPTIONS}
                canManage={canManageDocuments}
                onPreview={setPreviewDoc}
                onUpload={async (payload) => {
                  const res = await apiFetch<{ campus: CampusRecord }>(
                    `/campuses/${branch.id}/documents`,
                    { method: 'POST', body: JSON.stringify(payload) }
                  );
                  await onUpdated(res.campus);
                }}
                onDelete={async (documentId) => {
                  const res = await apiFetch<{ campus: CampusRecord }>(
                    `/campuses/${branch.id}/documents/${encodeURIComponent(documentId)}`,
                    { method: 'DELETE' }
                  );
                  await onUpdated(res.campus);
                }}
              />

              {/* Quiet Record Line */}
              <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  Branch code{' '}
                  <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {branch.code}
                  </span>
                </span>
                <span>
                  Last updated{' '}
                  <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {formatDate(branch.updatedAt)}
                  </span>
                </span>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="px-6 sm:px-7 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {branch.isDefault
                  ? 'Default HQ branch stays active'
                  : branch.status !== 'ACTIVE'
                    ? 'Activate this branch from the table to edit details'
                    : null}
              </div>

              <div className="flex items-center gap-2.5 ml-auto">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-10 px-4 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  Close
                </button>
                {branch.status === 'ACTIVE' && (
                  <button
                    type="button"
                    onClick={() => enterEditMode(false)}
                    className="h-10 px-5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit branch</span>
                  </button>
                )}
              </div>
            </div>
          </>
        ) : (
          <form onSubmit={handleSave} className="flex flex-col flex-1 min-h-0">
            <div className="flex-1 overflow-y-auto px-6 sm:px-7 py-5 space-y-5">
              {/* Identity Bar */}
              <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center">
                <LogoUploadAvatar
                  logoUrl={logoUrl}
                  name={name || branch.name}
                  code={branch.code}
                  defaultInitials="BR"
                  label="Branch logo"
                  helperText="PNG, JPG, WebP (max 2 MB)"
                  disabled={saving}
                  sizeClass="w-20 h-20"
                  textClass="text-xl"
                  onChange={setLogoUrl}
                />
                <div className="flex-1 min-w-0 w-full grid grid-cols-1 sm:grid-cols-4 gap-4">
                  <div className="sm:col-span-3">
                    <FormFieldLabel
                      htmlFor="edit-branch-name"
                      label="Branch name"
                      required
                    />
                    <input
                      id="edit-branch-name"
                      type="text"
                      required
                      aria-required="true"
                      autoFocus
                      maxLength={100}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Westlands Branch"
                      className="w-full h-9.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                    />
                  </div>
                  <div>
                    <FormFieldLabel htmlFor="edit-branch-code" label="Branch code" />
                    <input
                      id="edit-branch-code"
                      type="text"
                      readOnly
                      value={branch.code}
                      className="w-full h-9.5 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-mono tabular-nums uppercase text-slate-500 dark:text-slate-400 focus:outline-none cursor-default"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-0 lg:divide-x lg:divide-slate-200/80 dark:lg:divide-slate-800">
                {/* Left Column: Location & Coordinates */}
                <div className="lg:col-span-6 lg:pr-7 space-y-3.5">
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
                        htmlFor="edit-branch-county"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                      >
                        County
                      </label>
                      <select
                        id="edit-branch-county"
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
                        htmlFor="edit-branch-sub-county"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Sub-county
                      </label>
                      <select
                        id="edit-branch-sub-county"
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
                        htmlFor="edit-branch-location"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Area / Location
                      </label>
                      <input
                        ref={locationInputRef}
                        id="edit-branch-location"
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
                        htmlFor="edit-branch-landmark"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Nearest landmark
                      </label>
                      <input
                        id="edit-branch-landmark"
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
                        htmlFor="edit-branch-lat"
                        label="Latitude"
                        required
                      />
                      <input
                        id="edit-branch-lat"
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
                        htmlFor="edit-branch-lng"
                        label="Longitude"
                        required
                      />
                      <input
                        id="edit-branch-lng"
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

                {/* Right Column: Contact & Address */}
                <div className="lg:col-span-6 lg:pl-7 pt-5 border-t border-slate-100 dark:border-slate-800 lg:pt-0 lg:border-t-0 space-y-3.5">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Contact &amp; address
                      </h3>
                      {!branch.isDefault && (
                        <label
                          htmlFor="edit-branch-use-hq-contacts"
                          className={`inline-flex items-center gap-2 text-xs select-none ${
                            resolvedHq.hasAny
                              ? 'text-slate-700 dark:text-slate-300 cursor-pointer'
                              : 'text-slate-400 dark:text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          <input
                            id="edit-branch-use-hq-contacts"
                            type="checkbox"
                            checked={useHqContacts}
                            disabled={!resolvedHq.hasAny || saving}
                            onChange={(e) => handleToggleHqContacts(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-slate-300 dark:border-slate-600 accent-[#228B22] disabled:cursor-not-allowed"
                          />
                          <span className="whitespace-nowrap">Use HQ / Main contacts</span>
                        </label>
                      )}
                    </div>
                    {!branch.isDefault && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {resolvedHq.hasAny
                          ? hqSummary
                          : 'No HQ / Main email, phone, or address saved for this school yet.'}
                      </p>
                    )}
                  </div>

                  <VerifiedContactField
                    id="edit-branch-email"
                    label="Email"
                    type="email"
                    value={email}
                    placeholder="e.g. westlands@school.ac.ke"
                    maxLength={255}
                    required={false}
                    showVerify={verificationPolicy.requireEmail && Boolean(email.trim())}
                    canVerify={branchEmailOtp.canVerify}
                    verified={isEmailVerifiedNow}
                    checking={branchEmailOtp.checking}
                    availabilityError={branchEmailOtp.availabilityError}
                    otpSent={branchEmailOtp.otpSent}
                    otp={branchEmailOtp.otp}
                    otpSending={branchEmailOtp.otpSending}
                    otpVerifying={branchEmailOtp.otpVerifying}
                    otpError={branchEmailOtp.otpError}
                    otpPreview={branchEmailOtp.otpPreview}
                    previewHint="Email verification code (preview):"
                    cooldownRemaining={branchEmailOtp.cooldownRemaining}
                    disabled={saving}
                    otpAriaLabel="Branch email verification code"
                    verifiedLabel="Branch email address verified"
                    onChange={(val) => {
                      if (useHqContacts) setUseHqContacts(false);
                      branchEmailOtp.handleValueChange(val);
                      setEmail(val);
                    }}
                    onSendOtp={() => void branchEmailOtp.sendOtp()}
                    onOtpChange={branchEmailOtp.setOtp}
                    onConfirmOtp={() => void branchEmailOtp.confirmOtp()}
                  />

                  <VerifiedContactField
                    id="edit-branch-phone"
                    label="Phone number"
                    type="tel"
                    value={phone}
                    placeholder="e.g. +254 712 345 678"
                    maxLength={40}
                    required={false}
                    showVerify={verificationPolicy.requirePhone && Boolean(phone.trim())}
                    canVerify={branchPhoneOtp.canVerify}
                    verified={isPhoneVerifiedNow}
                    checking={branchPhoneOtp.checking}
                    availabilityError={branchPhoneOtp.availabilityError}
                    otpSent={branchPhoneOtp.otpSent}
                    otp={branchPhoneOtp.otp}
                    otpSending={branchPhoneOtp.otpSending}
                    otpVerifying={branchPhoneOtp.otpVerifying}
                    otpError={branchPhoneOtp.otpError}
                    otpPreview={branchPhoneOtp.otpPreview}
                    previewHint="Phone verification code (preview):"
                    cooldownRemaining={branchPhoneOtp.cooldownRemaining}
                    disabled={saving}
                    inputClassName="font-mono tabular-nums"
                    otpAriaLabel="Branch phone verification code"
                    verifiedLabel="Branch phone number verified"
                    onChange={(val) => {
                      if (useHqContacts) setUseHqContacts(false);
                      branchPhoneOtp.handleValueChange(val);
                      setPhone(val);
                    }}
                    onSendOtp={() => void branchPhoneOtp.sendOtp()}
                    onOtpChange={branchPhoneOtp.setOtp}
                    onConfirmOtp={() => void branchPhoneOtp.confirmOtp()}
                  />

                  <div>
                    <label
                      htmlFor="edit-branch-po-address"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Address
                    </label>
                    <input
                      id="edit-branch-po-address"
                      type="text"
                      maxLength={160}
                      value={poAddress}
                      onChange={(e) => {
                        if (useHqContacts) setUseHqContacts(false);
                        setPoAddress(e.target.value);
                      }}
                      placeholder="e.g. 419 - 01001 Kalimoni"
                      className="w-full h-9.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                    />
                  </div>
                </div>
              </div>

              {/* Motto, Vision & Mission */}
              <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-3.5">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Motto, vision &amp; mission
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Optional branch-specific identity statements.
                  </p>
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label
                      htmlFor="edit-branch-motto"
                      className="text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Motto
                    </label>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400">
                      {motto.length}/160
                    </span>
                  </div>
                  <input
                    id="edit-branch-motto"
                    type="text"
                    maxLength={160}
                    value={motto}
                    onChange={(e) => setMotto(e.target.value)}
                    placeholder="e.g. Nurturing Tomorrow's Leaders"
                    className="w-full h-9.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label
                        htmlFor="edit-branch-vision"
                        className="text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        Vision
                      </label>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400">
                        {vision.length}/500
                      </span>
                    </div>
                    <textarea
                      id="edit-branch-vision"
                      rows={3}
                      maxLength={500}
                      value={vision}
                      onChange={(e) => setVision(e.target.value)}
                      placeholder="The future this branch aspires to shape for learners."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 resize-none focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label
                        htmlFor="edit-branch-mission"
                        className="text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        Mission
                      </label>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400">
                        {mission.length}/500
                      </span>
                    </div>
                    <textarea
                      id="edit-branch-mission"
                      rows={3}
                      maxLength={500}
                      value={mission}
                      onChange={(e) => setMission(e.target.value)}
                      placeholder="How this branch delivers quality education every day."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 resize-none focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="px-6 sm:px-7 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  hydrateForm(branch);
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
