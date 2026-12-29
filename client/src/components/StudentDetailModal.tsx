import React, { useEffect, useState } from 'react';
import {
  Archive,
  Check,
  Copy,
  Eye,
  Mail,
  Pencil,
  Phone,
  RotateCcw,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  STUDENT_STATUS_TRANSITIONS,
  type CampusRecord,
  type Gender,
  type GuardianRelationship,
  type StudentStatus,
  type StudentWithGuardians,
} from '@shared/types.ts';
import { DatePicker } from './DatePicker.tsx';
import { FormFieldLabel } from './FormFieldLabel.tsx';
import { VerifiedBadgeIcon } from './VerifiedBadgeIcon.tsx';
import { VerifiedContactField } from './VerifiedContactField.tsx';
import type {
  ContactVerificationPolicy,
  useContactOtpVerification,
} from '../lib/useContactVerification.ts';

type ContactOtpController = ReturnType<typeof useContactOtpVerification>;

export type StudentDetailRecord = StudentWithGuardians & {
  organizationName?: string;
  schoolName?: string;
};

const STATUS_LABEL: Record<StudentStatus, string> = {
  PENDING: 'Pending',
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
  INACTIVE: 'Inactive',
  GRADUATED: 'Graduated',
  TRANSFERRED: 'Transferred',
  WITHDRAWN: 'Withdrawn',
};

const RELATIONSHIP_LABEL: Record<GuardianRelationship, string> = {
  MOTHER: 'Mother',
  FATHER: 'Father',
  GUARDIAN: 'Guardian',
  SPONSOR: 'Sponsor',
  OTHER: 'Other',
};

const GENDER_LABEL: Record<Gender, string> = {
  FEMALE: 'Female',
  MALE: 'Male',
  OTHER: 'Other',
};

function statusTextClass(status: StudentStatus): string {
  switch (status) {
    case 'ACTIVE':
      return 'text-[#228B22] dark:text-[#4ade80] font-medium';
    case 'PENDING':
    case 'SUSPENDED':
    case 'TRANSFERRED':
      return 'text-amber-700 dark:text-amber-400 font-medium';
    case 'INACTIVE':
      return 'text-slate-400 dark:text-slate-500 font-medium';
    case 'GRADUATED':
      return 'text-slate-700 dark:text-slate-300 font-medium';
    case 'WITHDRAWN':
      return 'text-slate-500 dark:text-slate-400 font-medium';
  }
}

function formatFullName(s: StudentDetailRecord): string {
  return [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ');
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'S';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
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

function computeAgeLabel(dob: string): string | null {
  const parsed = new Date(`${dob}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - parsed.getFullYear();
  const monthDiff = now.getMonth() - parsed.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < parsed.getDate())) {
    age -= 1;
  }
  if (age < 0 || age > 120) return null;
  return `${age} yr${age === 1 ? '' : 's'}`;
}

interface CopyButtonProps {
  value: string;
  label: string;
  copiedKey: string | null;
  copyKey: string;
  onCopy: (key: string, value: string) => void;
}

function CopyButton({ value, label, copiedKey, copyKey, onCopy }: CopyButtonProps) {
  const copied = copiedKey === copyKey;
  return (
    <button
      type="button"
      onClick={() => onCopy(copyKey, value)}
      aria-label={copied ? `${label} copied` : `Copy ${label}`}
      title={copied ? 'Copied' : `Copy ${label}`}
      className="inline-flex items-center justify-center p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
    >
      {copied ? (
        <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80]" />
      ) : (
        <Copy className="w-3.5 h-3.5" />
      )}
    </button>
  );
}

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

interface GuardianFormState {
  fullName: string;
  phone: string;
  email: string;
  occupation: string;
  relationship: GuardianRelationship;
  isPrimary: boolean;
  isEmergencyContact: boolean;
}

export interface StudentDetailModalProps {
  student: StudentDetailRecord;
  isMultiCampus: boolean;
  isAllSchools: boolean;
  campuses: CampusRecord[];
  canUpdate: boolean;
  canDelete: boolean;
  canRestore: boolean;
  canManageGuardians?: boolean;
  canViewMedical?: boolean;
  suppressEscape?: boolean;
  editForm: StudentEditFormState;
  setEditForm: React.Dispatch<React.SetStateAction<StudentEditFormState>>;
  editSaving: boolean;
  onSaveEdit: (e: React.FormEvent) => Promise<boolean | void>;
  onArchiveClick: (student: StudentDetailRecord) => void;
  onRestoreClick: (student: StudentDetailRecord) => void;
  guardianFormOpen: boolean;
  setGuardianFormOpen: React.Dispatch<React.SetStateAction<boolean>>;
  guardianForm: GuardianFormState;
  setGuardianForm: React.Dispatch<React.SetStateAction<GuardianFormState>>;
  linkingGuardian: boolean;
  unlinkingGuardianId: string | null;
  onLinkGuardian: (e: React.FormEvent) => void;
  onUnlinkGuardian: (guardianId: string) => void;
  verificationPolicy: ContactVerificationPolicy;
  guardianPhoneOtp: ContactOtpController;
  guardianEmailOtp: ContactOtpController;
  onClose: () => void;
}

export function StudentDetailModal({
  student,
  isMultiCampus,
  isAllSchools,
  campuses,
  canUpdate,
  canDelete,
  canRestore,
  canManageGuardians = canUpdate,
  canViewMedical = true,
  suppressEscape = false,
  editForm,
  setEditForm,
  editSaving,
  onSaveEdit,
  onArchiveClick,
  onRestoreClick,
  guardianFormOpen,
  setGuardianFormOpen,
  guardianForm,
  setGuardianForm,
  linkingGuardian,
  unlinkingGuardianId,
  onLinkGuardian,
  onUnlinkGuardian,
  verificationPolicy,
  guardianPhoneOtp,
  guardianEmailOtp,
  onClose,
}: StudentDetailModalProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const isArchived = Boolean(student.deletedAt);
  const effectiveCanUpdate = canUpdate && !isArchived;
  const effectiveCanDelete = canDelete && !isArchived;
  const effectiveCanManageGuardians = canManageGuardians && !isArchived;
  const fullName = formatFullName(student);
  const ageLabel = computeAgeLabel(student.dateOfBirth);

  // Reset to View Mode whenever a different student record is opened or archived
  useEffect(() => {
    setIsEditing(false);
  }, [student.id, isArchived]);

  // Close on Escape unless a confirmation dialog is open on top
  useEffect(() => {
    if (suppressEscape) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [suppressEscape, onClose]);

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1500);
    } catch {
      // ignore clipboard errors in restricted contexts
    }
  };

  const resetEditFormFromStudent = () => {
    setEditForm({
      firstName: student.firstName,
      middleName: student.middleName ?? '',
      lastName: student.lastName,
      dateOfBirth: student.dateOfBirth,
      gender: student.gender,
      gradeLevel: student.gradeLevel,
      stream: student.stream ?? '',
      campusId: student.campusId,
      status: student.status,
      nationalNemisUpi: student.nationalNemisUpi ?? '',
      medicalNotes: student.medicalNotes ?? '',
    });
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    const ok = await onSaveEdit(e);
    if (ok !== false) {
      setIsEditing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-detail-title"
    >
      <div
        className="fixed inset-0 bg-slate-950/45 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-4xl max-h-[88vh] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl flex flex-col overflow-hidden animate-modal-in">
        {/* Header */}
        <div
          className={`px-6 py-4 border-b flex items-center justify-between gap-4 shrink-0 ${
            isArchived
              ? 'bg-slate-700 dark:bg-slate-800 border-slate-600 dark:border-slate-700'
              : 'bg-[#1B6E1B] dark:bg-[#143d1d] border-[#165916] dark:border-[#1e5229]'
          }`}
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-white/15 border border-white/20 text-white font-display font-semibold text-sm flex items-center justify-center shrink-0">
              {getInitials(fullName)}
            </div>
            <div className="min-w-0">
              <h3
                id="student-detail-title"
                className="font-display text-lg font-semibold text-white truncate"
              >
                {fullName}
              </h3>
              <p className="mt-0.5 text-xs text-white/85 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span className="font-mono tabular-nums text-white">{student.admissionNumber}</span>
                {student.nationalNemisUpi && (
                  <>
                    <span className="text-white/50">·</span>
                    <span className="font-mono tabular-nums">{student.nationalNemisUpi}</span>
                  </>
                )}
                <span className="text-white/50">·</span>
                <span>
                  {student.gradeLevel}
                  {student.stream ? ` ${student.stream}` : ''}
                </span>
                <span className="text-white/50">·</span>
                <span className="font-medium text-white">
                  {STATUS_LABEL[student.status]}
                  {isArchived ? ' · Archived' : ''}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close student profile"
              className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors focus-visible:outline-2 focus-visible:outline-white shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Read-only archived notice */}
        {isArchived && (
          <div className="px-6 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-300 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <Archive className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
              <span>
                Archived on{' '}
                <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                  {formatDateTime(student.deletedAt)}
                </span>
                . This record is read-only and preserved for audit history.
              </span>
            </div>
            {canRestore && (
              <button
                type="button"
                onClick={() => onRestoreClick(student)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reactivate student</span>
              </button>
            )}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 lg:divide-x divide-slate-200 dark:divide-slate-800">
          {/* Left Column: View or Edit Profile */}
          <div className="lg:col-span-7 p-6 flex flex-col justify-between gap-6">
            {isEditing && effectiveCanUpdate ? (
              <form onSubmit={handleFormSubmit} className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Edit student profile
                  </h4>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    Admitted {student.admissionDate}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <FormFieldLabel htmlFor="edit-first-name" label="First Name" required tone="muted" />
                    <input
                      id="edit-first-name"
                      required
                      aria-required="true"
                      value={editForm.firstName}
                      onChange={(e) => setEditForm((p) => ({ ...p, firstName: e.target.value }))}
                      className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    />
                  </div>
                  <div>
                    <FormFieldLabel htmlFor="edit-middle-name" label="Middle Name" optional tone="muted" />
                    <input
                      id="edit-middle-name"
                      value={editForm.middleName}
                      onChange={(e) => setEditForm((p) => ({ ...p, middleName: e.target.value }))}
                      className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    />
                  </div>
                  <div>
                    <FormFieldLabel htmlFor="edit-last-name" label="Last Name" required tone="muted" />
                    <input
                      id="edit-last-name"
                      required
                      aria-required="true"
                      value={editForm.lastName}
                      onChange={(e) => setEditForm((p) => ({ ...p, lastName: e.target.value }))}
                      className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <FormFieldLabel htmlFor="edit-grade-level" label="Grade Level" required tone="muted" />
                    <input
                      id="edit-grade-level"
                      required
                      aria-required="true"
                      value={editForm.gradeLevel}
                      onChange={(e) => setEditForm((p) => ({ ...p, gradeLevel: e.target.value }))}
                      className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    />
                  </div>
                  <div>
                    <FormFieldLabel htmlFor="edit-stream" label="Stream" required tone="muted" />
                    <input
                      id="edit-stream"
                      required
                      aria-required="true"
                      value={editForm.stream}
                      onChange={(e) => setEditForm((p) => ({ ...p, stream: e.target.value }))}
                      className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    />
                  </div>
                  <div>
                    <FormFieldLabel htmlFor="edit-status" label="Status" required tone="muted" />
                    <select
                      id="edit-status"
                      required
                      aria-required="true"
                      disabled={(STUDENT_STATUS_TRANSITIONS[student.status] ?? []).length === 0}
                      value={editForm.status}
                      onChange={(e) =>
                        setEditForm((p) => ({ ...p, status: e.target.value as StudentStatus }))
                      }
                      className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    >
                      {[
                        student.status,
                        ...(STUDENT_STATUS_TRANSITIONS[student.status] ?? []),
                      ].map((key) => (
                        <option key={key} value={key}>
                          {STATUS_LABEL[key]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <FormFieldLabel htmlFor="edit-nemis-upi" label="NEMIS UPI" optional tone="muted" />
                    <input
                      id="edit-nemis-upi"
                      value={editForm.nationalNemisUpi}
                      onChange={(e) =>
                        setEditForm((p) => ({ ...p, nationalNemisUpi: e.target.value }))
                      }
                      className="w-full h-9.5 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    />
                  </div>
                  <div>
                    <FormFieldLabel label="Date of Birth" required tone="muted" />
                    <DatePicker
                      size="sm"
                      required
                      value={editForm.dateOfBirth}
                      max={new Date().toISOString().slice(0, 10)}
                      placeholder="Select date of birth"
                      ariaLabel="Date of Birth"
                      onChange={(next) => setEditForm((p) => ({ ...p, dateOfBirth: next }))}
                    />
                  </div>
                  <div>
                    <FormFieldLabel htmlFor="edit-gender" label="Gender" required tone="muted" />
                    <select
                      id="edit-gender"
                      required
                      aria-required="true"
                      value={editForm.gender}
                      onChange={(e) =>
                        setEditForm((p) => ({ ...p, gender: e.target.value as Gender }))
                      }
                      className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    >
                      <option value="FEMALE">Female</option>
                      <option value="MALE">Male</option>
                      <option value="OTHER">Other</option>
                    </select>
                  </div>
                </div>

                {isMultiCampus && campuses.length > 0 && (
                  <div>
                    <FormFieldLabel htmlFor="edit-campus" label="Campus" required tone="muted" />
                    <select
                      id="edit-campus"
                      required
                      aria-required="true"
                      value={editForm.campusId}
                      onChange={(e) => setEditForm((p) => ({ ...p, campusId: e.target.value }))}
                      className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    >
                      {campuses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <FormFieldLabel htmlFor="edit-medical-notes" label="Medical Notes" optional tone="muted" />
                  <textarea
                    id="edit-medical-notes"
                    rows={3}
                    value={editForm.medicalNotes}
                    onChange={(e) => setEditForm((p) => ({ ...p, medicalNotes: e.target.value }))}
                    placeholder="No medical notes recorded"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      resetEditFormFromStudent();
                      setIsEditing(false);
                    }}
                    className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={editSaving}
                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    {editSaving ? 'Saving…' : 'Save changes'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Student profile
                  </h4>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    Admitted {student.admissionDate}
                  </span>
                </div>

                <dl className="divide-y divide-slate-100 dark:divide-slate-800/80 border-t border-b border-slate-200 dark:border-slate-800 text-xs">
                  <div className="grid grid-cols-3 gap-3 py-2.5 items-center">
                    <dt className="text-slate-500 dark:text-slate-400 font-medium">Admission No.</dt>
                    <dd className="col-span-2 flex items-center gap-1.5 min-w-0">
                      <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 truncate">
                        {student.admissionNumber}
                      </span>
                      <CopyButton
                        value={student.admissionNumber}
                        label="admission number"
                        copiedKey={copiedKey}
                        copyKey="admissionNumber"
                        onCopy={handleCopy}
                      />
                    </dd>
                  </div>

                  <div className="grid grid-cols-3 gap-3 py-2.5 items-center">
                    <dt className="text-slate-500 dark:text-slate-400 font-medium">NEMIS UPI</dt>
                    <dd className="col-span-2 flex items-center gap-1.5 min-w-0">
                      {student.nationalNemisUpi ? (
                        <>
                          <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 truncate">
                            {student.nationalNemisUpi}
                          </span>
                          <CopyButton
                            value={student.nationalNemisUpi}
                            label="NEMIS UPI"
                            copiedKey={copiedKey}
                            copyKey="nemis"
                            onCopy={handleCopy}
                          />
                        </>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">—</span>
                      )}
                    </dd>
                  </div>

                  <div className="grid grid-cols-3 gap-3 py-2.5 items-center">
                    <dt className="text-slate-500 dark:text-slate-400 font-medium">Date of Birth</dt>
                    <dd className="col-span-2 text-slate-900 dark:text-slate-100">
                      <span className="font-mono tabular-nums">{student.dateOfBirth}</span>
                      {ageLabel && (
                        <span className="ml-1.5 text-slate-500 dark:text-slate-400 tabular-nums">
                          · {ageLabel}
                        </span>
                      )}
                    </dd>
                  </div>

                  <div className="grid grid-cols-3 gap-3 py-2.5 items-center">
                    <dt className="text-slate-500 dark:text-slate-400 font-medium">Gender</dt>
                    <dd className="col-span-2 text-slate-900 dark:text-slate-100">
                      {GENDER_LABEL[student.gender]}
                    </dd>
                  </div>

                  <div className="grid grid-cols-3 gap-3 py-2.5 items-center">
                    <dt className="text-slate-500 dark:text-slate-400 font-medium">Grade &amp; Stream</dt>
                    <dd className="col-span-2 text-slate-900 dark:text-slate-100">
                      {student.gradeLevel}
                      {student.stream ? ` · ${student.stream}` : ''}
                    </dd>
                  </div>

                  {(isMultiCampus || isAllSchools || student.campusName) && (
                    <div className="grid grid-cols-3 gap-3 py-2.5 items-center">
                      <dt className="text-slate-500 dark:text-slate-400 font-medium">Campus</dt>
                      <dd className="col-span-2 text-slate-900 dark:text-slate-100">
                        {student.campusName ?? 'Default'}
                      </dd>
                    </div>
                  )}

                  {student.schoolName && (
                    <div className="grid grid-cols-3 gap-3 py-2.5 items-center">
                      <dt className="text-slate-500 dark:text-slate-400 font-medium">School</dt>
                      <dd className="col-span-2 text-slate-900 dark:text-slate-100">
                        {student.schoolName}
                      </dd>
                    </div>
                  )}

                  {student.organizationName && (
                    <div className="grid grid-cols-3 gap-3 py-2.5 items-center">
                      <dt className="text-slate-500 dark:text-slate-400 font-medium">Organization</dt>
                      <dd className="col-span-2 text-slate-900 dark:text-slate-100">
                        {student.organizationName}
                      </dd>
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-3 py-2.5 items-center">
                    <dt className="text-slate-500 dark:text-slate-400 font-medium">Status</dt>
                    <dd className="col-span-2">
                      <span className={statusTextClass(student.status)}>
                        {STATUS_LABEL[student.status]}
                      </span>
                      {isArchived && (
                        <span className="ml-1.5 text-slate-500 dark:text-slate-400">
                          · Archived
                        </span>
                      )}
                    </dd>
                  </div>

                  {canViewMedical && (
                    <div className="grid grid-cols-3 gap-3 py-2.5 items-start">
                      <dt className="text-slate-500 dark:text-slate-400 font-medium">Medical Notes</dt>
                      <dd className="col-span-2 text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words leading-relaxed">
                        {student.medicalNotes?.trim() || (
                          <span className="text-slate-400 dark:text-slate-500">None recorded</span>
                        )}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>
            )}

            {/* Archive action */}
            {effectiveCanDelete && (
              <section className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Archive student record
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Soft-deletes from active rosters while preserving audit history.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onArchiveClick(student)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors whitespace-nowrap shrink-0"
                >
                  Archive student
                </button>
              </section>
            )}
          </div>

          {/* Right Column: Guardians Section */}
          <section className="lg:col-span-5 p-6 border-t lg:border-t-0 border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Guardians &amp; emergency contacts
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  {student.guardians.length} linked
                </p>
              </div>
              {effectiveCanManageGuardians && !guardianFormOpen && (
                <button
                  type="button"
                  onClick={() => setGuardianFormOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Link guardian</span>
                </button>
              )}
            </div>

            {effectiveCanManageGuardians && guardianFormOpen && (
              <form
                onSubmit={onLinkGuardian}
                className="pb-4 border-b border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="space-y-3">
                  <div>
                    <FormFieldLabel htmlFor="guardian-full-name" label="Full Name" required />
                    <input
                      id="guardian-full-name"
                      required
                      aria-required="true"
                      value={guardianForm.fullName}
                      onChange={(e) =>
                        setGuardianForm((p) => ({ ...p, fullName: e.target.value }))
                      }
                      className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                    />
                  </div>
                  <VerifiedContactField
                    id="guardian-phone"
                    label="Phone"
                    type="tel"
                    value={guardianForm.phone}
                    placeholder="+254 712 345 678"
                    maxLength={32}
                    required
                    showVerify={verificationPolicy.requirePhone}
                    canVerify={guardianPhoneOtp.canVerify}
                    verified={guardianPhoneOtp.verified}
                    checking={guardianPhoneOtp.checking}
                    otpSent={guardianPhoneOtp.otpSent}
                    otp={guardianPhoneOtp.otp}
                    otpSending={guardianPhoneOtp.otpSending}
                    otpVerifying={guardianPhoneOtp.otpVerifying}
                    otpError={guardianPhoneOtp.otpError}
                    otpPreview={guardianPhoneOtp.otpPreview}
                    previewHint="SMS verification code (preview):"
                    cooldownRemaining={guardianPhoneOtp.cooldownRemaining}
                    inputClassName="font-mono"
                    otpAriaLabel="Guardian phone verification code"
                    verifiedLabel="Guardian phone number verified"
                    onChange={(val) => {
                      guardianPhoneOtp.handleValueChange(val);
                      setGuardianForm((p) => ({ ...p, phone: val }));
                    }}
                    onSendOtp={guardianPhoneOtp.sendOtp}
                    onOtpChange={guardianPhoneOtp.setOtp}
                    onConfirmOtp={guardianPhoneOtp.confirmOtp}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <FormFieldLabel htmlFor="guardian-relationship" label="Relationship" required />
                    <select
                      id="guardian-relationship"
                      required
                      aria-required="true"
                      value={guardianForm.relationship}
                      onChange={(e) =>
                        setGuardianForm((p) => ({
                          ...p,
                          relationship: e.target.value as GuardianRelationship,
                        }))
                      }
                      className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    >
                      <option value="MOTHER">Mother</option>
                      <option value="FATHER">Father</option>
                      <option value="GUARDIAN">Guardian</option>
                      <option value="SPONSOR">Sponsor</option>
                      <option value="OTHER">Other</option>
                    </select>
                  </div>
                  <div>
                    <FormFieldLabel htmlFor="guardian-occupation" label="Occupation" optional />
                    <input
                      id="guardian-occupation"
                      value={guardianForm.occupation}
                      onChange={(e) =>
                        setGuardianForm((p) => ({ ...p, occupation: e.target.value }))
                      }
                      className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    />
                  </div>
                </div>

                <VerifiedContactField
                  id="guardian-email"
                  label="Email"
                  type="email"
                  value={guardianForm.email}
                  placeholder="guardian@example.com"
                  maxLength={160}
                  required={false}
                  showVerify={verificationPolicy.requireEmail && Boolean(guardianForm.email.trim())}
                  canVerify={guardianEmailOtp.canVerify}
                  verified={guardianEmailOtp.verified}
                  checking={guardianEmailOtp.checking}
                  otpSent={guardianEmailOtp.otpSent}
                  otp={guardianEmailOtp.otp}
                  otpSending={guardianEmailOtp.otpSending}
                  otpVerifying={guardianEmailOtp.otpVerifying}
                  otpError={guardianEmailOtp.otpError}
                  otpPreview={guardianEmailOtp.otpPreview}
                  previewHint="Enter the 6-digit code sent to this email."
                  cooldownRemaining={guardianEmailOtp.cooldownRemaining}
                  otpAriaLabel="Guardian email verification code"
                  verifiedLabel="Verified email address"
                  onChange={(val) => {
                    guardianEmailOtp.handleValueChange(val);
                    setGuardianForm((p) => ({ ...p, email: val }));
                  }}
                  onSendOtp={guardianEmailOtp.sendOtp}
                  onOtpChange={guardianEmailOtp.setOtp}
                  onConfirmOtp={guardianEmailOtp.confirmOtp}
                />

                <div className="flex flex-wrap items-center gap-5 pt-1 text-xs text-slate-700 dark:text-slate-300">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={guardianForm.isPrimary}
                      onChange={(e) =>
                        setGuardianForm((p) => ({ ...p, isPrimary: e.target.checked }))
                      }
                      className="accent-[#228B22]"
                    />
                    Primary guardian
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={guardianForm.isEmergencyContact}
                      onChange={(e) =>
                        setGuardianForm((p) => ({
                          ...p,
                          isEmergencyContact: e.target.checked,
                        }))
                      }
                      className="accent-[#228B22]"
                    />
                    Emergency contact
                  </label>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setGuardianFormOpen(false);
                      guardianPhoneOtp.reset();
                      guardianEmailOtp.reset();
                    }}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={
                      linkingGuardian ||
                      (verificationPolicy.requirePhone && !guardianPhoneOtp.verified) ||
                      (verificationPolicy.requireEmail &&
                        Boolean(guardianForm.email.trim()) &&
                        !guardianEmailOtp.verified)
                    }
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                  >
                    {linkingGuardian ? 'Linking…' : 'Add guardian'}
                  </button>
                </div>
              </form>
            )}

            {student.guardians.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No guardians linked to this student yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
                {student.guardians.map((g) => (
                  <div key={g.linkId} className="py-3.5 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-display text-[11px] font-semibold flex items-center justify-center shrink-0">
                        {getInitials(g.fullName)}
                      </div>
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {g.fullName}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {RELATIONSHIP_LABEL[g.relationship]}
                          {g.isPrimary ? ' · Primary' : ''}
                          {g.isEmergencyContact ? ' · Emergency' : ''}
                          {g.occupation ? ` · ${g.occupation}` : ''}
                        </p>
                        <div className="space-y-0.5 text-xs text-slate-600 dark:text-slate-400">
                          <div className="flex items-center gap-1.5">
                            <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="font-mono tabular-nums truncate">{g.phone}</span>
                            {g.phoneVerifiedAt && (
                              <VerifiedBadgeIcon
                                label="Verified phone number"
                                verifiedAt={g.phoneVerifiedAt}
                                className="w-3.5 h-3.5 shrink-0"
                              />
                            )}
                            <CopyButton
                              value={g.phone}
                              label="guardian phone"
                              copiedKey={copiedKey}
                              copyKey={`gphone-${g.linkId}`}
                              onCopy={handleCopy}
                            />
                          </div>
                          {g.email && (
                            <div className="flex items-center gap-1.5 min-w-0">
                              <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                              <span className="truncate">{g.email}</span>
                              {g.emailVerifiedAt && (
                                <VerifiedBadgeIcon
                                  label="Verified email address"
                                  verifiedAt={g.emailVerifiedAt}
                                  className="w-3.5 h-3.5 shrink-0"
                                />
                              )}
                              <CopyButton
                                value={g.email}
                                label="guardian email"
                                copiedKey={copiedKey}
                                copyKey={`gemail-${g.linkId}`}
                                onCopy={handleCopy}
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                    {effectiveCanManageGuardians && (
                      <button
                        type="button"
                        disabled={unlinkingGuardianId === g.guardianId}
                        onClick={() => onUnlinkGuardian(g.guardianId)}
                        aria-label={`Remove guardian ${g.fullName}`}
                        className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-colors disabled:opacity-50 shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-slate-50 dark:bg-slate-900/80 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Created {formatDateTime(student.createdAt)} · Updated {formatDateTime(student.updatedAt)}
            {isArchived ? ` · Archived ${formatDateTime(student.deletedAt)}` : ''}
          </p>
          <div className="flex items-center gap-2 shrink-0">
            {effectiveCanUpdate && (
              <button
                type="button"
                onClick={() => {
                  resetEditFormFromStudent();
                  setIsEditing((prev) => !prev);
                }}
                className={
                  isEditing
                    ? 'inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]'
                    : 'inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]'
                }
              >
                {isEditing ? (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    <span>View</span>
                  </>
                ) : (
                  <>
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
