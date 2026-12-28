import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  BookOpen,
  CalendarOff,
  Eye,
  HeartPulse,
  Save,
  Users,
} from 'lucide-react';
import type {
  CampusRecord,
  Gender,
  StudentStatus,
  StudentWithGuardians,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { DatePicker } from '../components/DatePicker.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

type StudentDetailRecord = StudentWithGuardians & {
  organizationName?: string;
  schoolName?: string;
};

interface StudentEditFormState {
  firstName: string;
  middleName: string;
  lastName: string;
  dateOfBirth: string;
  gender: Gender;
  gradeLevel: string;
  stream: string;
  campusId: string;
  status: StudentStatus;
  nationalNemisUpi: string;
  medicalNotes: string;
}

const STATUS_LABEL: Record<StudentStatus, string> = {
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
  INACTIVE: 'Inactive',
  GRADUATED: 'Graduated',
  TRANSFERRED: 'Transferred',
  WITHDRAWN: 'Withdrawn',
};

const MEDICAL_NOTES_MAX = 500;

function formatFullName(s: StudentDetailRecord): string {
  return [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ');
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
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

function toFormState(record: StudentDetailRecord): StudentEditFormState {
  return {
    firstName: record.firstName,
    middleName: record.middleName ?? '',
    lastName: record.lastName,
    dateOfBirth: record.dateOfBirth,
    gender: record.gender,
    gradeLevel: record.gradeLevel,
    stream: record.stream ?? '',
    campusId: record.campusId,
    status: record.status,
    nationalNemisUpi: record.nationalNemisUpi ?? '',
    medicalNotes: record.medicalNotes ?? '',
  };
}

export function StudentEditPage({ studentId }: { studentId: string }) {
  const { user, activeContext, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [student, setStudent] = useState<StudentDetailRecord | null>(null);
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState<StudentEditFormState>({
    firstName: '',
    middleName: '',
    lastName: '',
    dateOfBirth: '',
    gender: 'FEMALE',
    gradeLevel: '',
    stream: '',
    campusId: '',
    status: 'ACTIVE',
    nationalNemisUpi: '',
    medicalNotes: '',
  });
  const [initialForm, setInitialForm] = useState<StudentEditFormState | null>(null);

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const canUpdate = isPlatformAdmin || !activeContext || hasPermission('student.update');

  const detailPath = `/app/students/${encodeURIComponent(studentId)}`;

  const loadStudent = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ student: StudentDetailRecord }>(
        `/students/${encodeURIComponent(studentId)}`
      );
      setStudent(res.student);
      const hydrated = toFormState(res.student);
      setForm(hydrated);
      setInitialForm(hydrated);

      const campusRes = await apiFetch<{ campuses: CampusRecord[] }>(
        `/schools/${res.student.schoolId}/campuses`
      ).catch(() => ({ campuses: [] as CampusRecord[] }));
      setCampuses(campusRes.campuses.filter((c) => c.status === 'ACTIVE'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load student profile.');
      setStudent(null);
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    void loadStudent();
  }, [loadStudent]);

  const isArchived = Boolean(student?.deletedAt);
  const isMultiCampus = campuses.length > 1;
  const readOnly = isArchived || !canUpdate;

  const isDirty = useMemo(() => {
    if (!initialForm) return false;
    return JSON.stringify(form) !== JSON.stringify(initialForm);
  }, [form, initialForm]);

  const fullName = student ? formatFullName(student) : 'Student';
  const todayIso = new Date().toISOString().slice(0, 10);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!student || readOnly) return;
    if (!form.firstName.trim() || !form.lastName.trim()) {
      notify('error', 'First name and last name are required.');
      return;
    }
    if (!form.dateOfBirth) {
      notify('error', 'Date of birth is required.');
      return;
    }
    if (!form.gradeLevel.trim()) {
      notify('error', 'Grade level is required.');
      return;
    }
    if (!form.stream.trim()) {
      notify('error', 'Stream is required.');
      return;
    }

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        firstName: form.firstName.trim(),
        middleName: form.middleName.trim() || null,
        lastName: form.lastName.trim(),
        dateOfBirth: form.dateOfBirth,
        gender: form.gender,
        gradeLevel: form.gradeLevel.trim(),
        stream: form.stream.trim(),
        status: form.status,
        nationalNemisUpi: form.nationalNemisUpi.trim() || null,
        medicalNotes: form.medicalNotes.trim() || null,
      };
      if (isMultiCampus && form.campusId) {
        payload.campusId = form.campusId;
      }

      await apiFetch<{ student: StudentDetailRecord }>(
        `/students/${encodeURIComponent(student.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }
      );

      notify('success', 'Student record updated.');
      navigate(detailPath);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update student.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell title="Edit Student" flushTop>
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
      ) : error || !student ? (
        <div className="px-4 sm:px-5 lg:px-6 pt-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
            <Users className="w-8 h-8 text-slate-400 mx-auto" />
            <h2 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Student record unavailable
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              {error ?? 'This student profile could not be found or is outside your current scope.'}
            </p>
            <button
              type="button"
              onClick={() => navigate('/app/students')}
              className="mt-5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors"
            >
              Return to Students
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
                  onClick={() => navigate('/app/students')}
                  className="inline-flex items-center gap-1 font-medium text-white/95 hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Students</span>
                </button>
                <span aria-hidden="true" className="text-emerald-200/60">
                  /
                </span>
                <button
                  type="button"
                  onClick={() => navigate(detailPath)}
                  className="text-white/90 hover:text-white hover:underline underline-offset-4 truncate max-w-[200px] sm:max-w-xs"
                >
                  {fullName}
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
                      {getInitials(fullName)}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white truncate">
                      Edit {fullName}
                    </h2>
                    <p className="mt-1 text-xs text-emerald-100/90 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-mono tabular-nums">{student.admissionNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {student.gradeLevel}
                        {student.stream ? ` ${student.stream}` : ''}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{isArchived ? 'Archived' : STATUS_LABEL[student.status]}</span>
                      {student.campusName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{student.campusName}</span>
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
                    This student record was archived on{' '}
                    <span className="font-mono tabular-nums">{formatDateTime(student.deletedAt)}</span>{' '}
                    and is read-only. Reactivate the record from the profile page to make edits.
                  </span>
                </div>
              </div>
            )}
          </section>

          <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            <div className="lg:col-span-2 space-y-6">
              {/* Personal Information */}
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Personal Information
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Core identity details displayed across student rosters and records
                  </p>
                </div>
                <div className="p-5 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <FormFieldLabel htmlFor="se-first" label="First name" required />
                      <input
                        id="se-first"
                        type="text"
                        required
                        disabled={readOnly}
                        maxLength={80}
                        value={form.firstName}
                        onChange={(e) => setForm((f) => ({ ...f, firstName: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="se-middle" label="Middle name" optional />
                      <input
                        id="se-middle"
                        type="text"
                        disabled={readOnly}
                        maxLength={80}
                        value={form.middleName}
                        onChange={(e) => setForm((f) => ({ ...f, middleName: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="se-last" label="Last name" required />
                      <input
                        id="se-last"
                        type="text"
                        required
                        disabled={readOnly}
                        maxLength={80}
                        value={form.lastName}
                        onChange={(e) => setForm((f) => ({ ...f, lastName: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <FormFieldLabel label="Date of birth" required />
                      <DatePicker
                        required
                        disabled={readOnly}
                        max={todayIso}
                        value={form.dateOfBirth}
                        ariaLabel="Date of birth"
                        onChange={(val) => setForm((f) => ({ ...f, dateOfBirth: val }))}
                      />
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="se-gender" label="Gender" required />
                      <select
                        id="se-gender"
                        disabled={readOnly}
                        value={form.gender}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, gender: e.target.value as Gender }))
                        }
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      >
                        <option value="FEMALE">Female</option>
                        <option value="MALE">Male</option>
                        <option value="OTHER">Other</option>
                      </select>
                    </div>
                  </div>
                </div>
              </section>

              {/* Enrollment & Placement */}
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Enrollment &amp; Placement
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Class assignment, campus placement, official identifiers, and enrolment status
                  </p>
                </div>
                <div className="p-5 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <FormFieldLabel htmlFor="se-grade" label="Grade level" required />
                      <input
                        id="se-grade"
                        type="text"
                        required
                        disabled={readOnly}
                        maxLength={40}
                        value={form.gradeLevel}
                        onChange={(e) => setForm((f) => ({ ...f, gradeLevel: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="se-stream" label="Stream" required />
                      <input
                        id="se-stream"
                        type="text"
                        required
                        disabled={readOnly}
                        maxLength={40}
                        value={form.stream}
                        onChange={(e) => setForm((f) => ({ ...f, stream: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="se-status" label="Status" required />
                      <select
                        id="se-status"
                        disabled={readOnly}
                        value={form.status}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, status: e.target.value as StudentStatus }))
                        }
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      >
                        {(Object.keys(STATUS_LABEL) as StudentStatus[]).map((key) => (
                          <option key={key} value={key}>
                            {STATUS_LABEL[key]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <FormFieldLabel htmlFor="se-nemis" label="NEMIS UPI" optional />
                      <input
                        id="se-nemis"
                        type="text"
                        disabled={readOnly}
                        maxLength={32}
                        value={form.nationalNemisUpi}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, nationalNemisUpi: e.target.value }))
                        }
                        placeholder="e.g. A1B2C3D4"
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      />
                    </div>
                    {isMultiCampus ? (
                      <div>
                        <FormFieldLabel htmlFor="se-campus" label="Campus" required />
                        <select
                          id="se-campus"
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
                        <FormFieldLabel htmlFor="se-adm-no" label="Admission number" />
                        <input
                          id="se-adm-no"
                          type="text"
                          disabled
                          readOnly
                          value={student.admissionNumber}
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
                      Allergies, accessibility considerations, or emergency care guidance
                    </p>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                    {form.medicalNotes.length}/{MEDICAL_NOTES_MAX}
                  </span>
                </div>
                <div className="p-5">
                  <FormFieldLabel htmlFor="se-medical" label="Summary notes" optional />
                  <textarea
                    id="se-medical"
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
                      disabled={saving || !isDirty}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{saving ? 'Saving…' : 'Save changes'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Right Rail: Immutable Record Summary & Related Sections */}
            <aside className="space-y-6">
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Record Summary
                  </h3>
                </div>
                <dl className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  <div className="px-5 py-3 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">Admission no.</dt>
                    <dd className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                      {student.admissionNumber}
                    </dd>
                  </div>
                  <div className="px-5 py-3 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">Admission date</dt>
                    <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatDate(student.admissionDate)}
                    </dd>
                  </div>
                  {student.schoolName && (
                    <div className="px-5 py-3 flex items-center justify-between gap-3">
                      <dt className="text-slate-500 dark:text-slate-400">School</dt>
                      <dd className="font-medium text-slate-900 dark:text-slate-100 text-right truncate">
                        {student.schoolName}
                      </dd>
                    </div>
                  )}
                  {student.organizationName && (
                    <div className="px-5 py-3 flex items-center justify-between gap-3">
                      <dt className="text-slate-500 dark:text-slate-400">Organization</dt>
                      <dd className="text-slate-700 dark:text-slate-300 text-right truncate">
                        {student.organizationName}
                      </dd>
                    </div>
                  )}
                  <div className="px-5 py-3 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">Created</dt>
                    <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300 text-right">
                      {formatDateTime(student.createdAt)}
                    </dd>
                  </div>
                  <div className="px-5 py-3 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">Updated</dt>
                    <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300 text-right">
                      {formatDateTime(student.updatedAt)}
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
                    onClick={() => navigate(`${detailPath}?tab=guardians`)}
                    className="w-full px-5 py-3 flex items-center justify-between gap-2 text-left text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <span>Parent / Guardian Contacts</span>
                    <Users className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`${detailPath}?tab=academic`)}
                    className="w-full px-5 py-3 flex items-center justify-between gap-2 text-left text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <span>Academic Placements</span>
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
