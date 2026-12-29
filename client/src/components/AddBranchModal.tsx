import React, { useEffect, useMemo, useState } from 'react';
import { Crosshair, Loader2, X } from 'lucide-react';
import type { CampusRecord, SchoolRecord } from '@shared/types.ts';
import { KENYA_COUNTIES, getSubCountiesForCounty } from '@shared/kenyaLocations.ts';
import { apiFetch } from '../lib/api.ts';
import { isValidPhoneNumber } from '../lib/schoolFormUtils.ts';
import {
  useContactOtpVerification,
  useContactVerificationPolicy,
} from '../lib/useContactVerification.ts';
import { FormFieldLabel } from './FormFieldLabel.tsx';
import { FieldError } from './FieldError.tsx';
import { LogoUploadAvatar } from './LogoUploadAvatar.tsx';
import { useToast } from './ToastProvider.tsx';
import { VerifiedContactField } from './VerifiedContactField.tsx';
import {
  clearFieldError,
  extractApiFieldErrors,
  fieldClass,
  focusFirstInvalidField,
  inferFieldError,
  type FieldErrors,
} from '../lib/formErrors.ts';

export type SchoolOption = SchoolRecord & { campusCount: number };

function suggestCampusCode(name: string): string {
  const words = name
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) {
    return words[0].slice(0, 4).toUpperCase();
  }
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

interface AddBranchModalProps {
  open: boolean;
  schools: SchoolOption[];
  hqCampuses?: CampusRecord[];
  initialSchoolId?: string | null;
  onClose: () => void;
  onCreated: () => Promise<void> | void;
}

export function AddBranchModal({
  open,
  schools,
  hqCampuses,
  initialSchoolId,
  onClose,
  onCreated,
}: AddBranchModalProps) {
  const { notify } = useToast();
  const verificationPolicy = useContactVerificationPolicy();

  const [schoolId, setSchoolId] = useState('');
  const [branchName, setBranchName] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [motto, setMotto] = useState('');
  const [vision, setVision] = useState('');
  const [mission, setMission] = useState('');
  const [codeTouched, setCodeTouched] = useState(false);
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [county, setCounty] = useState('');
  const [subCounty, setSubCounty] = useState('');
  const [landmark, setLandmark] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [poAddress, setPoAddress] = useState('');
  const [useHqContacts, setUseHqContacts] = useState(false);
  const [fetchedHqCampus, setFetchedHqCampus] = useState<CampusRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const branchEmailOtp = useContactOtpVerification({
    kind: 'email',
    value: email,
    contextLabel: branchName || 'New branch',
    checkUnique: false,
    enabled: open,
    onNotify: notify,
  });

  const branchPhoneOtp = useContactOtpVerification({
    kind: 'phone',
    value: phone,
    contextLabel: branchName || 'New branch',
    checkUnique: false,
    enabled: open,
    onNotify: notify,
  });

  useEffect(() => {
    if (!open) return;
    const resolved =
      (initialSchoolId ? schools.find((s) => s.id === initialSchoolId) : undefined) ??
      schools[0] ??
      null;
    setSchoolId(resolved?.id ?? '');
    setBranchName('');
    setBranchCode('');
    setLogoUrl(null);
    setMotto('');
    setVision('');
    setMission('');
    setCodeTouched(false);
    setLatInput('');
    setLngInput('');
    setLocating(false);
    setLocationError(null);
    setCounty('');
    setSubCounty('');
    setLandmark('');
    setEmail('');
    setPhone('');
    setPoAddress('');
    setUseHqContacts(false);
    setFetchedHqCampus(null);
    setFieldErrors({});
    branchEmailOtp.reset();
    branchPhoneOtp.reset();
  }, [open, initialSchoolId, schools]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  const targetSchool = useMemo(
    () => schools.find((s) => s.id === schoolId) ?? schools[0] ?? null,
    [schools, schoolId]
  );

  const providedHqCampus = useMemo(
    () =>
      targetSchool && hqCampuses
        ? hqCampuses.find((c) => c.schoolId === targetSchool.id && c.isDefault) ?? null
        : null,
    [hqCampuses, targetSchool]
  );

  useEffect(() => {
    if (!open || !targetSchool || hqCampuses) {
      setFetchedHqCampus(null);
      return;
    }
    let cancelled = false;
    void apiFetch<{ campuses: CampusRecord[] }>(`/schools/${targetSchool.id}/campuses`)
      .then((res) => {
        if (cancelled) return;
        setFetchedHqCampus(res.campuses.find((c) => c.isDefault) ?? null);
      })
      .catch(() => {
        if (!cancelled) setFetchedHqCampus(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, targetSchool, hqCampuses]);

  const hqCampus = providedHqCampus ?? fetchedHqCampus;

  const hqContacts = useMemo(() => {
    const hqEmail = (hqCampus?.email ?? targetSchool?.email ?? '').trim();
    const hqPhone = (hqCampus?.phoneNumber ?? targetSchool?.phoneNumber ?? '').trim();
    const hqPoAddress = (hqCampus?.poAddress ?? targetSchool?.poAddress ?? '').trim();
    return {
      email: hqEmail,
      phone: hqPhone,
      poAddress: hqPoAddress,
      hasAny: Boolean(hqEmail || hqPhone || hqPoAddress),
    };
  }, [hqCampus, targetSchool]);

  useEffect(() => {
    if (!useHqContacts) return;
    if (!hqContacts.hasAny) {
      setUseHqContacts(false);
      return;
    }
    setEmail(hqContacts.email);
    setPhone(hqContacts.phone);
    setPoAddress(hqContacts.poAddress);
  }, [useHqContacts, hqContacts]);

  if (!open || !targetSchool) return null;

  const willUpgrade = targetSchool.operatingModel === 'STANDALONE';
  const subCountyOptions = getSubCountiesForCounty(county);

  const handleToggleHqContacts = (checked: boolean) => {
    setUseHqContacts(checked);
    if (checked) {
      branchEmailOtp.handleValueChange(hqContacts.email);
      branchPhoneOtp.handleValueChange(hqContacts.phone);
      setEmail(hqContacts.email);
      setPhone(hqContacts.phone);
      setPoAddress(hqContacts.poAddress);
    }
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

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formEl = e.currentTarget;
    const trimmedName = branchName.trim();
    const trimmedCode = branchCode.trim().toUpperCase();
    const trimmedCounty = county.trim();
    const trimmedSubCounty = subCounty.trim();
    const trimmedLandmark = landmark.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedPhone = phone.trim();
    const latRaw = latInput.trim();
    const lngRaw = lngInput.trim();
    const latNum = latRaw ? Number(latRaw) : NaN;
    const lngNum = lngRaw ? Number(lngRaw) : NaN;

    const nextErrors: FieldErrors = {};
    if (!trimmedName) nextErrors.name = 'Enter a branch name.';
    if (!trimmedCode) nextErrors.code = 'Enter a branch code.';
    if (!trimmedCounty) nextErrors.county = 'Select a county for this branch.';
    if (!trimmedSubCounty) nextErrors.subCounty = 'Select a sub-county for this branch.';
    if (!trimmedLandmark) nextErrors.landmark = 'Enter the nearest landmark for this branch.';
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      nextErrors.email = 'Enter a valid email address for this branch.';
    } else if (verificationPolicy.requireEmail && !branchEmailOtp.verified) {
      nextErrors.email = 'Verify the branch email address with an OTP code before continuing.';
    }
    if (!trimmedPhone || !isValidPhoneNumber(trimmedPhone)) {
      nextErrors.phone = 'Enter a valid Kenyan phone number (e.g. 0712 345 678 or +254 712 345 678).';
    } else if (verificationPolicy.requirePhone && !branchPhoneOtp.verified) {
      nextErrors.phone = 'Verify the branch phone number with an OTP code before continuing.';
    }
    if (!latRaw || !Number.isFinite(latNum) || latNum < -90 || latNum > 90) {
      nextErrors.latitude = 'Latitude is required (between -90 and 90).';
    }
    if (!lngRaw || !Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) {
      nextErrors.longitude = 'Longitude is required (between -180 and 180).';
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setLocationError(null);
      focusFirstInvalidField(formEl);
      return;
    }
    setFieldErrors({});
    setLocationError(null);
    const latitude = Number(latNum.toFixed(6));
    const longitude = Number(lngNum.toFixed(6));
    setSubmitting(true);
    let upgradedApplied = false;
    try {
      if (willUpgrade) {
        await apiFetch(`/schools/${targetSchool.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ operatingModel: 'MULTI_CAMPUS' }),
        });
        upgradedApplied = true;
      }
      await apiFetch(`/schools/${targetSchool.id}/campuses`, {
        method: 'POST',
        body: JSON.stringify({
          name: trimmedName,
          code: trimmedCode,
          ...(logoUrl ? { logoUrl } : {}),
          ...(motto.trim() ? { motto: motto.trim() } : {}),
          ...(vision.trim() ? { vision: vision.trim() } : {}),
          ...(mission.trim() ? { mission: mission.trim() } : {}),
          county: trimmedCounty,
          subCounty: trimmedSubCounty,
          latitude,
          longitude,
          location: `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`,
          nearestLandmark: trimmedLandmark,
          email: trimmedEmail,
          phoneNumber: trimmedPhone,
          ...(poAddress.trim() ? { poAddress: poAddress.trim() } : {}),
          ...(branchEmailOtp.verificationToken
            ? { emailVerificationToken: branchEmailOtp.verificationToken }
            : {}),
          ...(branchPhoneOtp.verificationToken
            ? { phoneVerificationToken: branchPhoneOtp.verificationToken }
            : {}),
        }),
      });
      onClose();
      await onCreated();
      notify(
        'success',
        willUpgrade
          ? `Branch "${trimmedName}" added and ${targetSchool.name} switched to multi-campus.`
          : `Branch "${trimmedName}" added to ${targetSchool.name}.`
      );
    } catch (err) {
      if (upgradedApplied) {
        await onCreated();
      }
      const apiFields = extractApiFieldErrors(err, {
        phoneNumber: 'phone',
        nearestLandmark: 'landmark',
      });
      if (Object.keys(apiFields).length > 0) {
        setFieldErrors(apiFields);
        return;
      }
      const msg = err instanceof Error ? err.message : 'Unable to create branch / campus.';
      const inferred = inferFieldError(msg, [
        { test: /code/i, field: 'code' },
        { test: /name/i, field: 'name' },
        { test: /email/i, field: 'email' },
        { test: /phone/i, field: 'phone' },
        { test: /county/i, field: 'county' },
        { test: /landmark/i, field: 'landmark' },
        { test: /latitude/i, field: 'latitude' },
        { test: /longitude/i, field: 'longitude' },
      ]);
      if (Object.keys(inferred).length > 0) {
        setFieldErrors(inferred);
      } else {
        notify('error', msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-campus-modal-title"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229] flex items-start justify-between gap-4 shrink-0">
          <div>
            <h2
              id="add-campus-modal-title"
              className="font-display text-base font-semibold text-white"
            >
              Add branch / campus
            </h2>
            <p className="mt-0.5 text-xs text-emerald-100/90">
              Create a new branch under {targetSchool.name}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close modal"
            disabled={submitting}
            onClick={onClose}
            className="w-8 h-8 -mr-1 -mt-0.5 inline-flex items-center justify-center text-white/80 hover:text-white hover:bg-white/15 rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0">
          <div className="px-6 py-5 space-y-4 overflow-y-auto flex-1">
            {willUpgrade && (
              <div className="rounded-lg border border-[#228B22]/25 bg-[#228B22]/5 px-3.5 py-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                Adding this branch will automatically switch{' '}
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {targetSchool.name}
                </span>{' '}
                from Standalone to Multi-Campus mode.
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-4 items-start">
              <LogoUploadAvatar
                logoUrl={logoUrl}
                name={branchName || targetSchool.name}
                code={branchCode}
                defaultInitials="BR"
                label="Branch logo"
                helperText="Optional · click to upload"
                disabled={submitting}
                sizeClass="w-20 h-20"
                textClass="text-xl"
                onChange={setLogoUrl}
              />
              <div className="flex-1 min-w-0 w-full grid grid-cols-1 md:grid-cols-12 gap-3.5">
                {schools.length > 1 && (
                  <div className="md:col-span-5">
                    <FormFieldLabel
                      htmlFor="campus-school-select"
                      label="School"
                      required
                    />
                    <select
                      id="campus-school-select"
                      required
                      aria-required="true"
                      value={targetSchool.id}
                      onChange={(e) => setSchoolId(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                    >
                      {schools.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.code})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className={schools.length > 1 ? 'md:col-span-4' : 'md:col-span-8'}>
                  <FormFieldLabel
                    htmlFor="campus-name-input"
                    label="Branch name"
                    required
                  />
                  <input
                    id="campus-name-input"
                    type="text"
                    required
                    aria-required="true"
                    aria-invalid={fieldErrors.name ? true : undefined}
                    autoFocus
                    maxLength={100}
                    value={branchName}
                    onChange={(e) => {
                      const nextName = e.target.value;
                      setBranchName(nextName);
                      setFieldErrors((prev) => clearFieldError(prev, 'name'));
                      if (!codeTouched) {
                        setBranchCode(suggestCampusCode(nextName));
                        setFieldErrors((prev) => clearFieldError(prev, 'code'));
                      }
                    }}
                    placeholder="e.g. Westlands Branch"
                    className={fieldClass(
                      'w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]',
                      fieldErrors.name
                    )}
                  />
                  <FieldError message={fieldErrors.name} />
                </div>
                <div className={schools.length > 1 ? 'md:col-span-3' : 'md:col-span-4'}>
                  <FormFieldLabel
                    htmlFor="campus-code-input"
                    label="Branch code"
                    required
                  />
                  <input
                    id="campus-code-input"
                    type="text"
                    required
                    aria-required="true"
                    aria-invalid={fieldErrors.code ? true : undefined}
                    maxLength={24}
                    value={branchCode}
                    onChange={(e) => {
                      setCodeTouched(true);
                      setBranchCode(e.target.value.toUpperCase());
                      setFieldErrors((prev) => clearFieldError(prev, 'code'));
                    }}
                    placeholder="e.g. WST"
                    className={fieldClass(
                      'w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono uppercase text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]',
                      fieldErrors.code
                    )}
                  />
                  <FieldError message={fieldErrors.code} />
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <FormFieldLabel
                      htmlFor="campus-county-select"
                      label="County"
                      required
                    />
                    <select
                      id="campus-county-select"
                      required
                      aria-required="true"
                      aria-invalid={fieldErrors.county ? true : undefined}
                      value={county}
                      onChange={(e) => {
                        setCounty(e.target.value);
                        setSubCounty('');
                        setFieldErrors((prev) => clearFieldError(clearFieldError(prev, 'county'), 'subCounty'));
                      }}
                      className={fieldClass(
                        'w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]',
                        fieldErrors.county
                      )}
                    >
                      <option value="">Select county</option>
                      {KENYA_COUNTIES.map((c) => (
                        <option key={c.code} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <FieldError message={fieldErrors.county} />
                  </div>
                  <div>
                    <FormFieldLabel
                      htmlFor="campus-sub-county-select"
                      label="Sub-county"
                      required
                    />
                    <select
                      id="campus-sub-county-select"
                      required
                      aria-required="true"
                      aria-invalid={fieldErrors.subCounty ? true : undefined}
                      value={subCounty}
                      disabled={!county}
                      onChange={(e) => {
                        setSubCounty(e.target.value);
                        setFieldErrors((prev) => clearFieldError(prev, 'subCounty'));
                      }}
                      className={fieldClass(
                        'w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 disabled:bg-slate-50 disabled:dark:bg-slate-950/60 disabled:text-slate-400 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]',
                        fieldErrors.subCounty
                      )}
                    >
                      <option value="">{county ? 'Select sub-county' : 'Select county first'}</option>
                      {subCountyOptions.map((sc) => (
                        <option key={sc} value={sc}>
                          {sc}
                        </option>
                      ))}
                    </select>
                    <FieldError message={fieldErrors.subCounty} />
                  </div>
                </div>

                <div>
                  <FormFieldLabel
                    htmlFor="campus-landmark-input"
                    label="Nearest Landmark"
                    required
                  />
                  <input
                    id="campus-landmark-input"
                    type="text"
                    required
                    aria-required="true"
                    aria-invalid={fieldErrors.landmark ? true : undefined}
                    maxLength={160}
                    value={landmark}
                    onChange={(e) => {
                      setLandmark(e.target.value);
                      setFieldErrors((prev) => clearFieldError(prev, 'landmark'));
                    }}
                    placeholder="e.g. Opposite Sarit Centre"
                    className={fieldClass(
                      'w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]',
                      fieldErrors.landmark
                    )}
                  />
                  <FieldError message={fieldErrors.landmark} />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Location (GPS Coordinates)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={locating || submitting}
                        onClick={handleCaptureLocation}
                        className="h-8 px-3 text-xs font-medium rounded-lg border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/6 transition-colors inline-flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        {locating ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Locating…</span>
                          </>
                        ) : (
                          <>
                            <Crosshair className="w-3.5 h-3.5" />
                            <span>{latInput.trim() && lngInput.trim() ? 'Refresh GPS' : 'Use GPS location'}</span>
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
                  <div className="grid grid-cols-2 gap-3.5">
                    <div>
                      <FormFieldLabel
                        htmlFor="campus-latitude-input"
                        label="Latitude"
                        required
                      />
                      <input
                        id="campus-latitude-input"
                        type="text"
                        readOnly
                        required
                        aria-required="true"
                        aria-readonly="true"
                        aria-invalid={fieldErrors.latitude ? true : undefined}
                        value={latInput}
                        placeholder="Use GPS button"
                        className={fieldClass(
                          'w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 placeholder:font-sans cursor-default select-text focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]',
                          fieldErrors.latitude
                        )}
                      />
                      <FieldError message={fieldErrors.latitude} />
                    </div>
                    <div>
                      <FormFieldLabel
                        htmlFor="campus-longitude-input"
                        label="Longitude"
                        required
                      />
                      <input
                        id="campus-longitude-input"
                        type="text"
                        readOnly
                        required
                        aria-required="true"
                        aria-readonly="true"
                        aria-invalid={fieldErrors.longitude ? true : undefined}
                        value={lngInput}
                        placeholder="Use GPS button"
                        className={fieldClass(
                          'w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 placeholder:font-sans cursor-default select-text focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]',
                          fieldErrors.longitude
                        )}
                      />
                      <FieldError message={fieldErrors.longitude} />
                    </div>
                  </div>
                  {locationError && (
                    <FieldError message={locationError} />
                  )}
                </div>
              </div>

              <div className="space-y-3.5 pt-4 border-t border-slate-200/80 dark:border-slate-800 md:pt-0 md:border-t-0 md:pl-6 md:border-l md:border-slate-200/80 md:dark:border-slate-800">
                <div className="flex items-center min-h-[20px]">
                  <label
                    htmlFor="campus-use-hq-contacts"
                    className={`inline-flex items-center gap-2 text-xs font-medium select-none ${
                      hqContacts.hasAny
                        ? 'text-slate-700 dark:text-slate-300 cursor-pointer'
                        : 'text-slate-400 dark:text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    <input
                      id="campus-use-hq-contacts"
                      type="checkbox"
                      checked={useHqContacts}
                      disabled={!hqContacts.hasAny || submitting}
                      onChange={(e) => handleToggleHqContacts(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 dark:border-slate-600 accent-[#228B22] disabled:cursor-not-allowed"
                    />
                    <span className="whitespace-nowrap">Use HQ / Main contacts</span>
                  </label>
                </div>

                <VerifiedContactField
                  id="campus-email-input"
                  label="Email"
                  type="email"
                  value={email}
                  placeholder="e.g. westlands@school.ac.ke"
                  maxLength={255}
                  required
                  showVerify={verificationPolicy.requireEmail}
                  canVerify={branchEmailOtp.canVerify}
                  verified={branchEmailOtp.verified}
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
                  disabled={submitting}
                  otpAriaLabel="Branch email verification code"
                  verifiedLabel="Branch email address verified"
                  onChange={(val) => {
                    if (useHqContacts) setUseHqContacts(false);
                    branchEmailOtp.handleValueChange(val);
                    setEmail(val);
                    setFieldErrors((prev) => clearFieldError(prev, 'email'));
                  }}
                  onSendOtp={() => void branchEmailOtp.sendOtp()}
                  onOtpChange={branchEmailOtp.setOtp}
                  onConfirmOtp={() => void branchEmailOtp.confirmOtp()}
                />
                <FieldError message={fieldErrors.email} />

                <VerifiedContactField
                  id="campus-phone-input"
                  label="Phone Number"
                  type="tel"
                  value={phone}
                  placeholder="e.g. 0712 345 678"
                  maxLength={40}
                  required
                  showVerify={verificationPolicy.requirePhone}
                  canVerify={branchPhoneOtp.canVerify}
                  verified={branchPhoneOtp.verified}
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
                  disabled={submitting}
                  inputClassName="font-mono tabular-nums"
                  otpAriaLabel="Branch phone verification code"
                  verifiedLabel="Branch phone number verified"
                  onChange={(val) => {
                    if (useHqContacts) setUseHqContacts(false);
                    branchPhoneOtp.handleValueChange(val);
                    setPhone(val);
                    setFieldErrors((prev) => clearFieldError(prev, 'phone'));
                  }}
                  onSendOtp={() => void branchPhoneOtp.sendOtp()}
                  onOtpChange={branchPhoneOtp.setOtp}
                  onConfirmOtp={() => void branchPhoneOtp.confirmOtp()}
                />
                <FieldError message={fieldErrors.phone} />

                <div>
                  <FormFieldLabel
                    htmlFor="campus-po-address-input"
                    label="Address"
                    optional
                  />
                  <input
                    id="campus-po-address-input"
                    type="text"
                    maxLength={160}
                    value={poAddress}
                    onChange={(e) => {
                      if (useHqContacts) setUseHqContacts(false);
                      setPoAddress(e.target.value);
                    }}
                    placeholder="e.g. 419 - 01001 Kalimoni"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                  />
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-3.5">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <FormFieldLabel htmlFor="campus-motto-input" label="Motto" optional />
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    {motto.length}/160
                  </span>
                </div>
                <input
                  id="campus-motto-input"
                  type="text"
                  maxLength={160}
                  value={motto}
                  onChange={(e) => setMotto(e.target.value)}
                  placeholder="e.g. Nurturing Tomorrow's Leaders"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <FormFieldLabel htmlFor="campus-vision-input" label="Vision" optional />
                    <span className="text-[11px] font-mono tabular-nums text-slate-400">
                      {vision.length}/500
                    </span>
                  </div>
                  <textarea
                    id="campus-vision-input"
                    rows={2}
                    maxLength={500}
                    value={vision}
                    onChange={(e) => setVision(e.target.value)}
                    placeholder="The future this branch aspires to shape."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 resize-none focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <FormFieldLabel htmlFor="campus-mission-input" label="Mission" optional />
                    <span className="text-[11px] font-mono tabular-nums text-slate-400">
                      {mission.length}/500
                    </span>
                  </div>
                  <textarea
                    id="campus-mission-input"
                    rows={2}
                    maxLength={500}
                    value={mission}
                    onChange={(e) => setMission(e.target.value)}
                    placeholder="How this branch delivers quality education."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 resize-none focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {submitting ? 'Adding branch…' : 'Add branch / campus'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
