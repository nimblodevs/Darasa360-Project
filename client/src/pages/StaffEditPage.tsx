import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  BookOpen,
  Briefcase,
  CalendarOff,
  Eye,
  HeartPulse,
  Save,
} from 'lucide-react';
import type {
  CampusRecord,
  EmploymentType,
  StaffStatus,
  StaffWithAssignments,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { VerifiedBadgeIcon } from '../components/VerifiedBadgeIcon.tsx';
import { VerifiedContactField } from '../components/VerifiedContactField.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import {
  useContactOtpVerification,
  useContactVerificationPolicy,
} from '../lib/useContactVerification.ts';

type StaffDetailRecord = StaffWithAssignments & {
  organizationName?: string;
  schoolName?: string;
};

interface StaffEditFormState {
  fullName: string;
  phone: string;
  department: string;
  designation: string;
  employmentType: EmploymentType;
  campusId: string;
  status: StaffStatus;
  medicalNotes: string;
}

const STATUS_LABEL: Record<StaffStatus, string> = {
  ACTIVE: 'Active',
  ON_LEAVE: 'On Leave',
  SUSPENDED: 'Suspended',
  INACTIVE: 'Inactive',
};

const EMPLOYMENT_LABEL: Record<EmploymentType, string> = {
  PERMANENT: 'Permanent',
  CONTRACT: 'Contract',
  PART_TIME: 'Part-Time',
  INTERN: 'Intern',
};

const MEDICAL_NOTES_MAX = 2000;

function getInitials(name: string): string {
  const parts = name
    .replace(/^(Dr\.|Mr\.|Mrs\.|Ms\.|Prof\.)\s+/i, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function toFormState(record: StaffDetailRecord): StaffEditFormState {
  return {
    fullName: record.fullName,
    phone: record.phone ?? '',
    department: record.department ?? '',
    designation: record.designation,
    employmentType: record.employmentType,
    campusId: record.campusId,
    status: record.status,
    medicalNotes: record.medicalNotes ?? '',
  };
}

export function StaffEditPage({ staffId }: { staffId: string }) {
  const { user, activeContext, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [staff, setStaff] = useState<StaffDetailRecord | null>(null);
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState<StaffEditFormState>({
    fullName: '',
    phone: '',
    department: '',
    designation: '',
    employmentType: 'PERMANENT',
    campusId: '',
    status: 'ACTIVE',
    medicalNotes: '',
  });
  const [initialForm, setInitialForm] = useState<StaffEditFormState | null>(null);

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const canManage = isPlatformAdmin || !activeContext || hasPermission('staff.manage');
  const detailPath = `/app/staff/${encodeURIComponent(staffId)}`;

  const loadStaff = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ staff: StaffDetailRecord }>(
        `/staff/${encodeURIComponent(staffId)}`
      );
      setStaff(res.staff);
      const hydrated = toFormState(res.staff);
      setForm(hydrated);
      setInitialForm(hydrated);

      const campusRes = await apiFetch<{ campuses: CampusRecord[] }>(
        `/schools/${res.staff.schoolId}/campuses`
      ).catch(() => ({ campuses: [] as CampusRecord[] }));
      setCampuses(campusRes.campuses.filter((c) => c.status === 'ACTIVE'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load staff profile.');
      setStaff(null);
    } finally {
      setLoading(false);
    }
  }, [staffId]);

  useEffect(() => {
    void loadStaff();
  }, [loadStaff]);

  const isArchived = Boolean(staff?.deletedAt);
  const isMultiCampus = campuses.length > 1;
  const readOnly = isArchived || !canManage;

  const verificationPolicy = useContactVerificationPolicy();
  const phoneOtp = useContactOtpVerification({
    kind: 'phone',
    value: form.phone,
    contextLabel: form.fullName.trim() || staff?.fullName || undefined,
    checkUnique: false,
    enabled: Boolean(staff) && !readOnly,
    onNotify: notify,
  });

  const originalPhoneNorm = (staff?.phone ?? '').trim().replace(/\s+/g, '');
  const phoneUnchanged =
    Boolean(originalPhoneNorm) && form.phone.trim().replace(/\s+/g, '') === originalPhoneNorm;
  const phoneAlreadyVerified = phoneUnchanged && Boolean(staff?.phoneVerifiedAt);
  const phoneRequiresOtp =
    verificationPolicy.requirePhone &&
    Boolean(form.phone.trim()) &&
    !phoneAlreadyVerified &&
    !phoneOtp.verified;

  const isDirty = useMemo(() => {
    if (!initialForm) return false;
    return JSON.stringify(form) !== JSON.stringify(initialForm);
  }, [form, initialForm]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staff || readOnly) return;
    if (!form.fullName.trim()) {
      notify('error', 'Full name is required.');
      return;
    }
    if (!form.designation.trim()) {
      notify('error', 'Designation is required.');
      return;
    }
    if (phoneRequiresOtp) {
      notify('error', 'Please verify the updated phone number before saving.');
      return;
    }

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        fullName: form.fullName.trim(),
        phone: form.phone.trim() || null,
        department: form.department.trim() || null,
        designation: form.designation.trim(),
        employmentType: form.employmentType,
        status: form.status,
        medicalNotes: form.medicalNotes.trim() || null,
        ...(!phoneAlreadyVerified && phoneOtp.verificationToken
          ? { phoneVerificationToken: phoneOtp.verificationToken }
          : {}),
      };
      if (isMultiCampus && form.campusId) {
        payload.campusId = form.campusId;
      }

      await apiFetch<{ staff: StaffDetailRecord }>(`/staff/${encodeURIComponent(staff.id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });

      phoneOtp.reset();
      notify('success', 'Staff profile updated.');
      navigate(detailPath);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update staff profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell title="Edit Staff" flushTop>
      {loading ? (
        <div className="px-4 sm:px-5 lg:px-6 pt-4 space-y-6 animate-pulse">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-900">
            <div className="h-28 bg-[#1B6E1B]/25 dark:bg-[#143d1d]/60" />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              <div className="h-56 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
              <div className="h-56 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
            </div>
            <div className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
          </div>
        </div>
      ) : error || !staff ? (
        <div className="px-4 sm:px-5 lg:px-6 pt-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
            <Briefcase className="w-8 h-8 text-slate-400 mx-auto" />
            <h2 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Staff profile unavailable
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              {error ?? 'This staff profile could not be found or is outside your current scope.'}
            </p>
            <button
              type="button"
              onClick={() => navigate('/app/staff')}
              className="mt-5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors"
            >
              Return to Staff
            </button>
          </div>
        </div>
      ) : (
        <div className="px-4 sm:px-5 lg:px-6 pt-4 pb-10 space-y-6">
          {/* Header Banner */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div
              className={`px-5 sm:px-6 py-4 sm:py-5 border-b ${
                isArchived
                  ? 'bg-slate-700 dark:bg-slate-800 border-slate-600 dark:border-slate-700'
                  : 'bg-[#1B6E1B] dark:bg-[#143d1d] border-[#165916] dark:border-[#1e5229]'
              }`}
            >
              <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-emerald-100/85">
                <button
                  type="button"
                  onClick={() => navigate('/app/staff')}
                  className="inline-flex items-center gap-1 font-medium text-white/95 hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Staff</span>
                </button>
                <span aria-hidden="true" className="text-emerald-200/60">
                  /
                </span>
                <button
                  type="button"
                  onClick={() => navigate(detailPath)}
                  className="text-white/90 hover:text-white hover:underline underline-offset-4 truncate max-w-[200px] sm:max-w-xs"
                >
                  {staff.fullName}
                </button>
                <span aria-hidden="true" className="text-emerald-200/60">
                  /
                </span>
                <span className="text-emerald-100/90 font-medium">Edit</span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-14 h-14 rounded-xl bg-white/95 dark:bg-slate-900 ring-1 ring-white/25 flex items-center justify-center shrink-0">
                    <span
                      className={`font-display text-lg font-bold ${
                        isArchived
                          ? 'text-slate-700 dark:text-slate-300'
                          : 'text-[#1B6E1B] dark:text-[#4ade80]'
                      }`}
                    >
                      {getInitials(staff.fullName)}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white truncate">
                      Edit {staff.fullName}
                    </h2>
                    <p className="mt-1 text-xs text-emerald-100/90 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-mono tabular-nums">{staff.staffNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span>{staff.designation}</span>
                      {staff.department && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{staff.department}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{isArchived ? 'Archived' : STATUS_LABEL[staff.status]}</span>
                      {staff.campusName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{staff.campusName}</span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => navigate(detailPath)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-white text-[#1B6E1B] hover:bg-emerald-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>View profile</span>
                  </button>
                </div>
              </div>
            </div>

            {isArchived && (
              <div className="px-5 sm:px-6 py-3 bg-slate-50 dark:bg-slate-800/60 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-300">
                <div className="flex items-center gap-2">
                  <Archive className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                  <span>
                    This staff profile was archived on{' '}
                    <span className="font-mono tabular-nums">{formatDateTime(staff.deletedAt)}</span>{' '}
                    and is read-only. Reactivate the record from the profile page to make edits.
                  </span>
                </div>
              </div>
            )}
          </section>

          <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            <div className="lg:col-span-2 space-y-6">
              {/* Identity & Contact */}
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Identity &amp; Contact
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Display name and verified contact details for this staff member
                  </p>
                </div>
                <div className="p-5 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <FormFieldLabel htmlFor="ste-name" label="Full name" required />
                      <input
                        id="ste-name"
                        type="text"
                        required
                        disabled={readOnly}
                        maxLength={120}
                        value={form.fullName}
                        onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="ste-email" label="Email address" />
                      <div className="relative">
                        <input
                          id="ste-email"
                          type="email"
                          disabled
                          readOnly
                          value={staff.email}
                          className="w-full px-3 py-2 pr-9 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400"
                        />
                        {staff.emailVerifiedAt && (
                          <span className="absolute right-2.5 top-1/2 -translate-y-1/2">
                            <VerifiedBadgeIcon
                              label="Verified email"
                              verifiedAt={staff.emailVerifiedAt}
                              className="w-4 h-4"
                            />
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {readOnly ? (
                    <div>
                      <FormFieldLabel htmlFor="ste-phone-ro" label="Phone number" />
                      <input
                        id="ste-phone-ro"
                        type="tel"
                        disabled
                        readOnly
                        value={form.phone}
                        placeholder="Not provided"
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400"
                      />
                    </div>
                  ) : (
                    <VerifiedContactField
                      id="ste-phone"
                      label="Phone number"
                      type="tel"
                      placeholder="+254 712 345 678"
                      maxLength={30}
                      required={false}
                      showVerify={
                        verificationPolicy.requirePhone &&
                        Boolean(form.phone.trim()) &&
                        !phoneAlreadyVerified
                      }
                      canVerify={phoneOtp.canVerify}
                      verified={phoneAlreadyVerified || phoneOtp.verified}
                      otpSent={phoneOtp.otpSent}
                      otp={phoneOtp.otp}
                      otpSending={phoneOtp.otpSending}
                      otpVerifying={phoneOtp.otpVerifying}
                      otpError={phoneOtp.otpError}
                      otpPreview={phoneOtp.otpPreview}
                      previewHint="Use preview code for testing"
                      cooldownRemaining={phoneOtp.cooldownRemaining}
                      checking={phoneOtp.checking}
                      availabilityError={phoneOtp.availabilityError}
                      inputClassName="font-mono tabular-nums"
                      otpAriaLabel="Staff phone verification code"
                      verifiedLabel="Phone verified"
                      value={form.phone}
                      onChange={(val) => {
                        phoneOtp.handleValueChange(val);
                        setForm((f) => ({ ...f, phone: val }));
                      }}
                      onSendOtp={phoneOtp.sendOtp}
                      onOtpChange={phoneOtp.setOtp}
                      onConfirmOtp={phoneOtp.confirmOtp}
                    />
                  )}
                </div>
              </section>

              {/* Employment & Placement */}
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Employment &amp; Placement
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Designation, department, contract terms, campus assignment, and active status
                  </p>
                </div>
                <div className="p-5 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <FormFieldLabel htmlFor="ste-designation" label="Designation" required />
                      <input
                        id="ste-designation"
                        type="text"
                        required
                        disabled={readOnly}
                        maxLength={80}
                        value={form.designation}
                        onChange={(e) => setForm((f) => ({ ...f, designation: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="ste-dept" label="Department" optional />
                      <input
                        id="ste-dept"
                        type="text"
                        disabled={readOnly}
                        maxLength={80}
                        value={form.department}
                        onChange={(e) => setForm((f) => ({ ...f, department: e.target.value }))}
                        placeholder="e.g. Sciences, Languages"
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <FormFieldLabel htmlFor="ste-emp" label="Employment type" required />
                      <select
                        id="ste-emp"
                        disabled={readOnly}
                        value={form.employmentType}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            employmentType: e.target.value as EmploymentType,
                          }))
                        }
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      >
                        {(Object.keys(EMPLOYMENT_LABEL) as EmploymentType[]).map((key) => (
                          <option key={key} value={key}>
                            {EMPLOYMENT_LABEL[key]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="ste-status" label="Status" required />
                      <select
                        id="ste-status"
                        disabled={readOnly}
                        value={form.status}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            status: e.target.value as StaffStatus,
                          }))
                        }
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      >
                        {(Object.keys(STATUS_LABEL) as StaffStatus[]).map((key) => (
                          <option key={key} value={key}>
                            {STATUS_LABEL[key]}
                          </option>
                        ))}
                      </select>
                    </div>
                    {isMultiCampus ? (
                      <div>
                        <FormFieldLabel htmlFor="ste-campus" label="Campus" required />
                        <select
                          id="ste-campus"
                          disabled={readOnly}
                          value={form.campusId}
                          onChange={(e) => setForm((f) => ({ ...f, campusId: e.target.value }))}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                        >
                          {campuses.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name} ({c.code})
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <div>
                        <FormFieldLabel htmlFor="ste-staff-no" label="Staff number" />
                        <input
                          id="ste-staff-no"
                          type="text"
                          disabled
                          readOnly
                          value={staff.staffNumber}
                          className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400"
                        />
                      </div>
                    )}
                  </div>
                </div>
              </section>

              {/* Medical & Support Notes */}
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Medical &amp; Support Notes
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Allergies, accessibility considerations, or emergency guidance
                    </p>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                    {form.medicalNotes.length}/{MEDICAL_NOTES_MAX}
                  </span>
                </div>
                <div className="p-5">
                  <FormFieldLabel htmlFor="ste-medical" label="Summary notes" optional />
                  <textarea
                    id="ste-medical"
                    rows={4}
                    disabled={readOnly}
                    maxLength={MEDICAL_NOTES_MAX}
                    value={form.medicalNotes}
                    onChange={(e) => setForm((f) => ({ ...f, medicalNotes: e.target.value }))}
                    placeholder="Allergies, accessibility considerations, or emergency guidance..."
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                  />
                </div>
              </section>

              {/* Form Action Bar */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {readOnly
                    ? 'Record is currently read-only.'
                    : phoneRequiresOtp
                      ? 'Verify the updated phone number before saving.'
                      : isDirty
                        ? 'You have unsaved changes.'
                        : 'All changes saved.'}
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => navigate(detailPath)}
                    className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors"
                  >
                    Cancel
                  </button>
                  {!readOnly && (
                    <button
                      type="submit"
                      disabled={saving || !isDirty || phoneRequiresOtp}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{saving ? 'Saving…' : 'Save changes'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Right Rail */}
            <aside className="space-y-6">
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Record Summary
                  </h3>
                </div>
                <dl className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  <div className="px-5 py-3 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">Staff no.</dt>
                    <dd className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                      {staff.staffNumber}
                    </dd>
                  </div>
                  {staff.schoolName && (
                    <div className="px-5 py-3 flex items-center justify-between gap-3">
                      <dt className="text-slate-500 dark:text-slate-400">School</dt>
                      <dd className="font-medium text-slate-900 dark:text-slate-100 text-right truncate">
                        {staff.schoolName}
                      </dd>
                    </div>
                  )}
                  {staff.organizationName && (
                    <div className="px-5 py-3 flex items-center justify-between gap-3">
                      <dt className="text-slate-500 dark:text-slate-400">Organization</dt>
                      <dd className="text-slate-700 dark:text-slate-300 text-right truncate">
                        {staff.organizationName}
                      </dd>
                    </div>
                  )}
                  <div className="px-5 py-3 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">Created</dt>
                    <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300 text-right">
                      {formatDateTime(staff.createdAt)}
                    </dd>
                  </div>
                  <div className="px-5 py-3 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">Updated</dt>
                    <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300 text-right">
                      {formatDateTime(staff.updatedAt)}
                    </dd>
                  </div>
                </dl>
              </section>

              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Manage Related Records
                  </h3>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  <button
                    type="button"
                    onClick={() => navigate(`${detailPath}?tab=assignments`)}
                    className="w-full px-5 py-3 flex items-center justify-between gap-2 text-left text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <span>Teaching Assignments</span>
                    <BookOpen className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`${detailPath}?tab=medical`)}
                    className="w-full px-5 py-3 flex items-center justify-between gap-2 text-left text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <span>Medical History</span>
                    <HeartPulse className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`${detailPath}?tab=leave`)}
                    className="w-full px-5 py-3 flex items-center justify-between gap-2 text-left text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <span>Sick Off &amp; Leave</span>
                    <CalendarOff className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                </div>
              </section>
            </aside>
          </form>
        </div>
      )}
    </AppShell>
  );
}
