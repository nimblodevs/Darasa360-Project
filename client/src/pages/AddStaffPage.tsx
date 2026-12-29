import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Briefcase,
  Building2,
  Loader2,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import type { CampusRecord, EmploymentType, SchoolRecord } from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { VerifiedContactField } from '../components/VerifiedContactField.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import {
  useContactOtpVerification,
  useContactVerificationPolicy,
} from '../lib/useContactVerification.ts';

const EMPLOYMENT_OPTIONS: Array<{ value: EmploymentType; label: string; hint: string }> = [
  { value: 'PERMANENT', label: 'Permanent', hint: 'Full-time ongoing contract' },
  { value: 'CONTRACT', label: 'Contract', hint: 'Fixed-term engagement' },
  { value: 'PART_TIME', label: 'Part-time', hint: 'Reduced weekly hours' },
  { value: 'INTERN', label: 'Intern', hint: 'Training or teaching attachment' },
];

const DEPARTMENT_SUGGESTIONS = [
  'Languages',
  'Mathematics',
  'Sciences',
  'Humanities',
  'ICT & Innovation',
  'Administration',
  'Finance & Accounts',
  'Student Welfare',
  'Sports & Co-curricular',
];

export function AddStaffPage() {
  const { user, activeContext, contexts } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();
  const verificationPolicy = useContactVerificationPolicy();

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const organizationId = activeContext?.organizationId ?? contexts[0]?.organizationId ?? null;

  const [schools, setSchools] = useState<SchoolRecord[]>([]);
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);
  const [loadingSchools, setLoadingSchools] = useState(true);

  const [selectedSchoolId, setSelectedSchoolId] = useState('');
  const [campusId, setCampusId] = useState('');
  const [staffNumber, setStaffNumber] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [department, setDepartment] = useState('');
  const [designation, setDesignation] = useState('');
  const [employmentType, setEmploymentType] = useState<EmploymentType>('PERMANENT');

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const emailOtp = useContactOtpVerification({
    kind: 'email',
    value: email,
    contextLabel: fullName.trim() || undefined,
    enabled: true,
    onNotify: notify,
  });

  const phoneOtp = useContactOtpVerification({
    kind: 'phone',
    value: phone,
    contextLabel: fullName.trim() || undefined,
    enabled: true,
    onNotify: notify,
  });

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

  useEffect(() => {
    if (!selectedSchoolId) {
      setCampuses([]);
      setCampusId('');
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch<{ campuses: CampusRecord[] }>(
          `/schools/${selectedSchoolId}/campuses`
        );
        if (cancelled) return;
        const list = (res.campuses ?? []).filter((c) => c.status === 'ACTIVE');
        setCampuses(list);
        const preferred =
          (activeContext?.campusId && list.some((c) => c.id === activeContext.campusId)
            ? activeContext.campusId
            : list[0]?.id) ?? '';
        setCampusId(preferred);
      } catch {
        if (!cancelled) {
          setCampuses([]);
          setCampusId('');
        }
      }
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
  const initials = useMemo(() => {
    const parts = fullName.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'ST';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }, [fullName]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!selectedSchoolId) {
      setFormError('Select a school for this staff member.');
      return;
    }
    if (staffNumber.trim().length < 2) {
      setFormError('Staff number must be at least 2 characters.');
      return;
    }
    if (fullName.trim().length < 2) {
      setFormError('Full name is required.');
      return;
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFormError('Enter a valid email address.');
      return;
    }
    if (verificationPolicy.requireEmail && !emailOtp.verified) {
      setFormError('Please verify the staff email address before saving.');
      return;
    }
    if (verificationPolicy.requirePhone && phone.trim() && !phoneOtp.verified) {
      setFormError('Please verify the staff phone number before saving.');
      return;
    }
    if (designation.trim().length < 2) {
      setFormError('Designation / role title is required.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ staff?: { id: string; fullName: string; staffNumber: string } }>(
        `/schools/${selectedSchoolId}/staff`,
        {
          method: 'POST',
          body: JSON.stringify({
            ...(campuses.length > 1 && campusId ? { campusId } : {}),
            staffNumber: staffNumber.trim().toUpperCase(),
            fullName: fullName.trim(),
            email: email.trim().toLowerCase(),
            phone: phone.trim() || null,
            department: department.trim() || null,
            designation: designation.trim(),
            employmentType,
            ...(verificationPolicy.requireEmail && emailOtp.verificationToken
              ? { emailVerificationToken: emailOtp.verificationToken }
              : {}),
            ...(phoneOtp.verificationToken
              ? { phoneVerificationToken: phoneOtp.verificationToken }
              : {}),
          }),
        }
      );
      notify(
        'success',
        `Added ${fullName.trim()} (${staffNumber.trim().toUpperCase()}) to staff directory.`
      );
      if (res.staff?.id) {
        navigate(`/app/staff/${encodeURIComponent(res.staff.id)}`);
      } else {
        navigate('/app/staff/list');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to add staff profile.';
      setFormError(msg);
      notify('error', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell
      title="Add Staff"
      breadcrumb="Staff / Add Staff"
      actions={
        <button
          type="button"
          onClick={() => navigate('/app/staff/list')}
          className="h-9 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Staff list</span>
        </button>
      }
    >
      {loadingSchools ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-14 text-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#228B22] mx-auto mb-2" />
          <p className="text-sm text-slate-500 dark:text-slate-400">Loading staff form…</p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-6">
          <section className="rounded-xl bg-[#1B6E1B] dark:bg-[#143d1d] px-6 py-5 text-white flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                <Briefcase className="w-5 h-5 text-white" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-lg font-semibold tracking-tight text-white">
                  Add a staff member
                </h2>
                <p className="text-xs sm:text-sm text-emerald-100/90 mt-0.5">
                  Create a teaching or non-teaching staff profile ready for class and subject assignments.
                </p>
              </div>
            </div>
            <div className="hidden sm:flex items-center gap-2 text-xs text-emerald-100/90">
              <Building2 className="w-4 h-4" />
              <span>{selectedSchool?.name ?? 'Select a school'}</span>
            </div>
          </section>

          {formError && (
            <div
              role="alert"
              className="px-4 py-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300"
            >
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 space-y-6">
              {/* Placement & Identity */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    School assignment &amp; identity
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Assign the staff member to a school and branch, and record their staff number.
                  </p>
                </div>
                <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <FormFieldLabel htmlFor="stf-school" label="School" required />
                    <select
                      id="stf-school"
                      value={selectedSchoolId}
                      onChange={(e) => setSelectedSchoolId(e.target.value)}
                      required
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                    >
                      {schools.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.code})
                        </option>
                      ))}
                    </select>
                  </div>

                  {campuses.length > 1 && (
                    <div>
                      <FormFieldLabel htmlFor="stf-campus" label="Branch" required />
                      <select
                        id="stf-campus"
                        value={campusId}
                        onChange={(e) => setCampusId(e.target.value)}
                        required
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                      >
                        {campuses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <FormFieldLabel htmlFor="stf-number" label="Staff number" required />
                    <input
                      id="stf-number"
                      required
                      value={staffNumber}
                      onChange={(e) => setStaffNumber(e.target.value.toUpperCase())}
                      placeholder="e.g. STF-104"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                    />
                  </div>

                  <div className={campuses.length > 1 ? 'sm:col-span-1' : 'sm:col-span-2'}>
                    <FormFieldLabel htmlFor="stf-name" label="Full name" required />
                    <input
                      id="stf-name"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Grace Muthoni"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                    />
                  </div>
                </div>
              </div>

              {/* Contact Verification */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Contact information
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Official email and phone number used for school communication and login linking.
                  </p>
                </div>
                <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <VerifiedContactField
                    id="stf-email"
                    label="Work email"
                    type="email"
                    value={email}
                    placeholder="grace.muthoni@school.ac.ke"
                    maxLength={255}
                    required
                    showVerify={verificationPolicy.requireEmail}
                    canVerify={emailOtp.canVerify}
                    verified={emailOtp.verified}
                    checking={emailOtp.checking}
                    otpSent={emailOtp.otpSent}
                    otp={emailOtp.otp}
                    otpSending={emailOtp.otpSending}
                    otpVerifying={emailOtp.otpVerifying}
                    otpError={emailOtp.otpError}
                    otpPreview={emailOtp.otpPreview}
                    previewHint="Enter the 6-digit code sent to this email."
                    cooldownRemaining={emailOtp.cooldownRemaining}
                    otpAriaLabel="Staff email verification code"
                    verifiedLabel="Verified staff email"
                    onChange={(val) => {
                      emailOtp.handleValueChange(val);
                      setEmail(val);
                    }}
                    onSendOtp={emailOtp.sendOtp}
                    onOtpChange={emailOtp.setOtp}
                    onConfirmOtp={emailOtp.confirmOtp}
                  />

                  <VerifiedContactField
                    id="stf-phone"
                    label="Phone number"
                    type="tel"
                    value={phone}
                    placeholder="0712 345 678"
                    maxLength={30}
                    required={false}
                    showVerify={verificationPolicy.requirePhone && phone.trim().length > 0}
                    canVerify={phoneOtp.canVerify}
                    verified={phoneOtp.verified}
                    checking={phoneOtp.checking}
                    otpSent={phoneOtp.otpSent}
                    otp={phoneOtp.otp}
                    otpSending={phoneOtp.otpSending}
                    otpVerifying={phoneOtp.otpVerifying}
                    otpError={phoneOtp.otpError}
                    otpPreview={phoneOtp.otpPreview}
                    previewHint="Enter the 6-digit SMS code sent to this phone."
                    cooldownRemaining={phoneOtp.cooldownRemaining}
                    otpAriaLabel="Staff phone verification code"
                    verifiedLabel="Verified staff phone"
                    onChange={(val) => {
                      phoneOtp.handleValueChange(val);
                      setPhone(val);
                    }}
                    onSendOtp={phoneOtp.sendOtp}
                    onOtpChange={phoneOtp.setOtp}
                    onConfirmOtp={phoneOtp.confirmOtp}
                  />
                </div>
              </div>

              {/* Role & Employment */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Role &amp; employment terms
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Define department, designation title, and employment arrangement.
                  </p>
                </div>
                <div className="p-6 space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <FormFieldLabel htmlFor="stf-designation" label="Designation / title" required />
                      <input
                        id="stf-designation"
                        required
                        value={designation}
                        onChange={(e) => setDesignation(e.target.value)}
                        placeholder="e.g. Senior Mathematics Teacher"
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                      />
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="stf-department" label="Department" optional />
                      <input
                        id="stf-department"
                        list="darasa-department-suggestions"
                        value={department}
                        onChange={(e) => setDepartment(e.target.value)}
                        placeholder="e.g. Mathematics"
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                      />
                      <datalist id="darasa-department-suggestions">
                        {DEPARTMENT_SUGGESTIONS.map((d) => (
                          <option key={d} value={d} />
                        ))}
                      </datalist>
                    </div>
                  </div>

                  <div>
                    <FormFieldLabel label="Employment type" required />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-1">
                      {EMPLOYMENT_OPTIONS.map((opt) => {
                        const active = employmentType === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => setEmploymentType(opt.value)}
                            className={`text-left px-4 py-3 rounded-xl border transition-colors ${
                              active
                                ? 'border-[#228B22] bg-[#228B22]/5 dark:bg-[#4ade80]/10'
                                : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                            }`}
                          >
                            <p
                              className={`text-xs font-semibold ${
                                active
                                  ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                                  : 'text-slate-900 dark:text-slate-100'
                              }`}
                            >
                              {opt.label}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {opt.hint}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Sticky Preview Sidebar */}
            <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-6">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
                <div className="flex items-center gap-3.5">
                  <div className="w-12 h-12 rounded-xl bg-[#1B6E1B]/10 dark:bg-[#4ade80]/15 text-[#1B6E1B] dark:text-[#4ade80] font-display font-bold text-base flex items-center justify-center shrink-0">
                    {initials}
                  </div>
                  <div className="min-w-0">
                    <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {fullName.trim() || 'New Staff Member'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {designation.trim() || 'Designation pending'}
                    </p>
                  </div>
                </div>

                <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <dt className="text-slate-500">Staff #</dt>
                    <dd className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {staffNumber.trim() || '—'}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <dt className="text-slate-500">School</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 text-right truncate">
                      {selectedSchool?.name ?? '—'}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <dt className="text-slate-500">Branch</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 text-right truncate">
                      {selectedCampus?.name ?? 'Main'}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <dt className="text-slate-500">Department</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100">
                      {department.trim() || '—'}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <dt className="text-slate-500">Contract</dt>
                    <dd className="font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                      {EMPLOYMENT_OPTIONS.find((o) => o.value === employmentType)?.label}
                    </dd>
                  </div>
                </dl>

                <div className="flex items-start gap-2.5 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  <ShieldCheck className="w-4 h-4 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                  <span>
                    Once added, you can assign classes and subjects or create a linked login account from the Add User page.
                  </span>
                </div>

                <div className="space-y-2 pt-1">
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
                    <span>{submitting ? 'Adding staff…' : 'Save staff profile'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/app/staff/list')}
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
