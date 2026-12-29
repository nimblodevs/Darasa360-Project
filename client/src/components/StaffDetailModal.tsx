import React, { useEffect, useState } from 'react';
import {
  Archive,
  Check,
  Copy,
  Eye,
  Pencil,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AcademicYearRecord,
  ClassRecord,
  EmploymentType,
  StaffStatus,
  StaffWithAssignments,
  SubjectRecord,
  TeacherAssignmentRole,
} from '@shared/types.ts';
import { FormFieldLabel } from './FormFieldLabel.tsx';
import { VerifiedBadgeIcon } from './VerifiedBadgeIcon.tsx';
import { VerifiedContactField } from './VerifiedContactField.tsx';
import type {
  ContactVerificationPolicy,
  useContactOtpVerification,
} from '../lib/useContactVerification.ts';

type ContactOtpController = ReturnType<typeof useContactOtpVerification>;

export type StaffDetailRecord = StaffWithAssignments & {
  organizationName?: string;
  schoolName?: string;
};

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

function staffStatusClass(status: StaffStatus): string {
  if (status === 'ACTIVE') return 'text-[#228B22] dark:text-[#4ade80] font-medium';
  if (status === 'ON_LEAVE') return 'text-[#FF6347] dark:text-[#FF8A75] font-medium';
  if (status === 'SUSPENDED') return 'text-amber-700 dark:text-amber-400 font-medium';
  return 'text-slate-400 dark:text-slate-500 font-medium';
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

interface StaffEditFormState {
  fullName: string;
  phone: string;
  department: string;
  designation: string;
  employmentType: EmploymentType;
  status: StaffStatus;
}

interface AssignFormState {
  academicYearId: string;
  classId: string;
  subjectId: string;
  roleType: TeacherAssignmentRole;
}

export interface StaffDetailModalProps {
  staff: StaffDetailRecord;
  isStandalone: boolean;
  isAllSchools: boolean;
  canManage: boolean;
  canRestore: boolean;
  canManageAssignments?: boolean;
  suppressEscape?: boolean;
  classes: ClassRecord[];
  subjects: SubjectRecord[];
  academicYears: AcademicYearRecord[];
  submitting: boolean;
  editForm: StaffEditFormState;
  setEditForm: React.Dispatch<React.SetStateAction<StaffEditFormState>>;
  assignForm: AssignFormState;
  setAssignForm: React.Dispatch<React.SetStateAction<AssignFormState>>;
  verificationPolicy: ContactVerificationPolicy;
  editPhoneOtp: ContactOtpController;
  editPhoneAlreadyVerified: boolean;
  onUpdateStaff: (e: React.FormEvent) => Promise<boolean | void>;
  onAssignTeacher: (e: React.FormEvent) => void;
  onRemoveAssignment: (assignmentId: string) => void;
  onArchiveClick: (staff: StaffDetailRecord) => void;
  onRestoreClick: (staff: StaffDetailRecord) => void;
  onClose: () => void;
}

export function StaffDetailModal({
  staff,
  isStandalone,
  isAllSchools,
  canManage,
  canRestore,
  canManageAssignments = canManage,
  suppressEscape = false,
  classes,
  subjects,
  academicYears,
  submitting,
  editForm,
  setEditForm,
  assignForm,
  setAssignForm,
  verificationPolicy,
  editPhoneOtp,
  editPhoneAlreadyVerified,
  onUpdateStaff,
  onAssignTeacher,
  onRemoveAssignment,
  onArchiveClick,
  onRestoreClick,
  onClose,
}: StaffDetailModalProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const isArchived = Boolean(staff.deletedAt);
  const effectiveCanManage = canManage && !isArchived;
  const effectiveCanManageAssignments = canManageAssignments && !isArchived;

  useEffect(() => {
    setIsEditing(false);
  }, [staff.id, isArchived]);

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
      // ignore clipboard errors
    }
  };

  const resetEditForm = () => {
    editPhoneOtp.reset();
    setEditForm({
      fullName: staff.fullName,
      phone: staff.phone ?? '',
      department: staff.department ?? '',
      designation: staff.designation,
      employmentType: staff.employmentType,
      status: staff.status,
    });
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    const ok = await onUpdateStaff(e);
    if (ok !== false) {
      setIsEditing(false);
    }
  };

  const campusClasses = classes.filter((c) => c.campusId === staff.campusId);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="staff-detail-title"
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
              {getInitials(staff.fullName)}
            </div>
            <div className="min-w-0">
              <h2
                id="staff-detail-title"
                className="font-display text-lg font-semibold text-white truncate"
              >
                {staff.fullName}
              </h2>
              <p className="mt-0.5 text-xs text-white/85 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span className="font-mono tabular-nums text-white">{staff.staffNumber}</span>
                <span className="text-white/50">·</span>
                <span>{staff.designation}</span>
                {staff.department && (
                  <>
                    <span className="text-white/50">·</span>
                    <span>{staff.department}</span>
                  </>
                )}
                <span className="text-white/50">·</span>
                <span className="font-medium text-white">
                  {STATUS_LABEL[staff.status]}
                  {isArchived ? ' · Archived' : ''}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close staff profile"
              className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors focus-visible:outline-2 focus-visible:outline-white shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Archived read-only banner */}
        {isArchived && (
          <div className="px-6 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-300 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <Archive className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
              <span>
                Archived on{' '}
                <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                  {formatDateTime(staff.deletedAt)}
                </span>
                . This profile is read-only and preserved for audit history.
              </span>
            </div>
            {canRestore && (
              <button
                type="button"
                onClick={() => onRestoreClick(staff)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reactivate staff</span>
              </button>
            )}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 lg:divide-x divide-slate-200 dark:divide-slate-800">
          {/* Left Column: View or Edit Profile */}
          <div className="lg:col-span-7 p-6 flex flex-col justify-between gap-6">
            {isEditing && effectiveCanManage ? (
              <form onSubmit={handleFormSubmit} className="space-y-4">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Edit staff profile
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <FormFieldLabel htmlFor="staff-edit-name" label="Full Name" required tone="muted" />
                    <input
                      id="staff-edit-name"
                      type="text"
                      required
                      aria-required="true"
                      value={editForm.fullName}
                      onChange={(e) => setEditForm((f) => ({ ...f, fullName: e.target.value }))}
                      className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    />
                  </div>
                  <VerifiedContactField
                    id="staff-edit-phone"
                    label="Phone"
                    type="tel"
                    value={editForm.phone}
                    placeholder="+254 712 345 678"
                    maxLength={32}
                    required={false}
                    showVerify={
                      verificationPolicy.requirePhone &&
                      Boolean(editForm.phone.trim()) &&
                      !editPhoneAlreadyVerified
                    }
                    canVerify={editPhoneOtp.canVerify}
                    verified={editPhoneAlreadyVerified || editPhoneOtp.verified}
                    checking={editPhoneOtp.checking}
                    otpSent={editPhoneOtp.otpSent}
                    otp={editPhoneOtp.otp}
                    otpSending={editPhoneOtp.otpSending}
                    otpVerifying={editPhoneOtp.otpVerifying}
                    otpError={editPhoneOtp.otpError}
                    otpPreview={editPhoneOtp.otpPreview}
                    previewHint="Enter the 6-digit SMS code sent to this phone."
                    cooldownRemaining={editPhoneOtp.cooldownRemaining}
                    inputClassName="font-mono tabular-nums"
                    otpAriaLabel="Updated staff phone verification code"
                    verifiedLabel="Verified phone number"
                    onChange={(val) => {
                      editPhoneOtp.handleValueChange(val);
                      setEditForm((f) => ({ ...f, phone: val }));
                    }}
                    onSendOtp={editPhoneOtp.sendOtp}
                    onOtpChange={editPhoneOtp.setOtp}
                    onConfirmOtp={editPhoneOtp.confirmOtp}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <FormFieldLabel htmlFor="staff-edit-designation" label="Designation" required tone="muted" />
                    <input
                      id="staff-edit-designation"
                      type="text"
                      required
                      aria-required="true"
                      value={editForm.designation}
                      onChange={(e) => setEditForm((f) => ({ ...f, designation: e.target.value }))}
                      className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    />
                  </div>
                  <div>
                    <FormFieldLabel htmlFor="staff-edit-department" label="Department" optional tone="muted" />
                    <input
                      id="staff-edit-department"
                      type="text"
                      value={editForm.department}
                      onChange={(e) => setEditForm((f) => ({ ...f, department: e.target.value }))}
                      className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <FormFieldLabel htmlFor="staff-edit-contract" label="Contract" required tone="muted" />
                    <select
                      id="staff-edit-contract"
                      required
                      aria-required="true"
                      value={editForm.employmentType}
                      onChange={(e) =>
                        setEditForm((f) => ({ ...f, employmentType: e.target.value as EmploymentType }))
                      }
                      className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    >
                      <option value="PERMANENT">Permanent</option>
                      <option value="CONTRACT">Contract</option>
                      <option value="PART_TIME">Part-Time</option>
                      <option value="INTERN">Intern</option>
                    </select>
                  </div>
                  <div>
                    <FormFieldLabel htmlFor="staff-edit-status" label="Status" required tone="muted" />
                    <select
                      id="staff-edit-status"
                      required
                      aria-required="true"
                      value={editForm.status}
                      onChange={(e) =>
                        setEditForm((f) => ({ ...f, status: e.target.value as StaffStatus }))
                      }
                      className="w-full h-9.5 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    >
                      <option value="ACTIVE">Active</option>
                      <option value="ON_LEAVE">On Leave</option>
                      <option value="SUSPENDED">Suspended</option>
                      <option value="INACTIVE">Inactive</option>
                    </select>
                  </div>
                </div>
                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      resetEditForm();
                      setIsEditing(false);
                    }}
                    className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={
                      submitting ||
                      (verificationPolicy.requirePhone &&
                        Boolean(editForm.phone.trim()) &&
                        !editPhoneAlreadyVerified &&
                        !editPhoneOtp.verified)
                    }
                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                  >
                    {submitting ? 'Saving…' : 'Save changes'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Profile details
                </h3>

                <dl className="divide-y divide-slate-100 dark:divide-slate-800/80 border-t border-b border-slate-200 dark:border-slate-800 text-xs">
                  <div className="grid grid-cols-3 gap-3 py-2.5 items-center">
                    <dt className="text-slate-500 dark:text-slate-400 font-medium">Staff Number</dt>
                    <dd className="col-span-2 flex items-center gap-1.5 min-w-0">
                      <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 truncate">
                        {staff.staffNumber}
                      </span>
                      <CopyButton
                        value={staff.staffNumber}
                        label="staff number"
                        copiedKey={copiedKey}
                        copyKey="staffNumber"
                        onCopy={handleCopy}
                      />
                    </dd>
                  </div>

                  <div className="grid grid-cols-3 gap-3 py-2.5 items-center">
                    <dt className="text-slate-500 dark:text-slate-400 font-medium">Email</dt>
                    <dd className="col-span-2 flex items-center gap-1.5 min-w-0">
                      <span className="text-slate-900 dark:text-slate-100 truncate">{staff.email}</span>
                      {staff.emailVerifiedAt && (
                        <VerifiedBadgeIcon
                          label="Verified email address"
                          verifiedAt={staff.emailVerifiedAt}
                          className="w-3.5 h-3.5 shrink-0"
                        />
                      )}
                      <CopyButton
                        value={staff.email}
                        label="email address"
                        copiedKey={copiedKey}
                        copyKey="email"
                        onCopy={handleCopy}
                      />
                    </dd>
                  </div>

                  <div className="grid grid-cols-3 gap-3 py-2.5 items-center">
                    <dt className="text-slate-500 dark:text-slate-400 font-medium">Phone</dt>
                    <dd className="col-span-2 flex items-center gap-1.5 min-w-0">
                      {staff.phone ? (
                        <>
                          <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 truncate">
                            {staff.phone}
                          </span>
                          {staff.phoneVerifiedAt && (
                            <VerifiedBadgeIcon
                              label="Verified phone number"
                              verifiedAt={staff.phoneVerifiedAt}
                              className="w-3.5 h-3.5 shrink-0"
                            />
                          )}
                          <CopyButton
                            value={staff.phone}
                            label="phone number"
                            copiedKey={copiedKey}
                            copyKey="phone"
                            onCopy={handleCopy}
                          />
                        </>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">—</span>
                      )}
                    </dd>
                  </div>

                  <div className="grid grid-cols-3 gap-3 py-2.5 items-center">
                    <dt className="text-slate-500 dark:text-slate-400 font-medium">Designation</dt>
                    <dd className="col-span-2 text-slate-900 dark:text-slate-100">{staff.designation}</dd>
                  </div>

                  <div className="grid grid-cols-3 gap-3 py-2.5 items-center">
                    <dt className="text-slate-500 dark:text-slate-400 font-medium">Department</dt>
                    <dd className="col-span-2 text-slate-900 dark:text-slate-100">
                      {staff.department || 'General'}
                    </dd>
                  </div>

                  <div className="grid grid-cols-3 gap-3 py-2.5 items-center">
                    <dt className="text-slate-500 dark:text-slate-400 font-medium">Employment Type</dt>
                    <dd className="col-span-2 text-slate-900 dark:text-slate-100">
                      {EMPLOYMENT_LABEL[staff.employmentType]}
                    </dd>
                  </div>

                  {(!isStandalone || isAllSchools || staff.campusName) && (
                    <div className="grid grid-cols-3 gap-3 py-2.5 items-center">
                      <dt className="text-slate-500 dark:text-slate-400 font-medium">Campus</dt>
                      <dd className="col-span-2 text-slate-900 dark:text-slate-100">
                        {staff.campusName ?? '—'}
                      </dd>
                    </div>
                  )}

                  {staff.schoolName && (
                    <div className="grid grid-cols-3 gap-3 py-2.5 items-center">
                      <dt className="text-slate-500 dark:text-slate-400 font-medium">School</dt>
                      <dd className="col-span-2 text-slate-900 dark:text-slate-100">
                        {staff.schoolName}
                      </dd>
                    </div>
                  )}

                  {staff.organizationName && (
                    <div className="grid grid-cols-3 gap-3 py-2.5 items-center">
                      <dt className="text-slate-500 dark:text-slate-400 font-medium">Organization</dt>
                      <dd className="col-span-2 text-slate-900 dark:text-slate-100">
                        {staff.organizationName}
                      </dd>
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-3 py-2.5 items-center">
                    <dt className="text-slate-500 dark:text-slate-400 font-medium">Status</dt>
                    <dd className="col-span-2">
                      <span className={staffStatusClass(staff.status)}>
                        {STATUS_LABEL[staff.status]}
                      </span>
                      {isArchived && (
                        <span className="ml-1.5 text-slate-500 dark:text-slate-400">
                          · Archived
                        </span>
                      )}
                    </dd>
                  </div>
                </dl>
              </div>
            )}

            {effectiveCanManage && (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Archive staff record
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Ends active assignments while preserving audit history.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onArchiveClick(staff)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Archive staff</span>
                </button>
              </div>
            )}
          </div>

          {/* Right Column: Teacher Assignments */}
          <div className="lg:col-span-5 p-6 border-t lg:border-t-0 border-slate-200 dark:border-slate-800 space-y-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Class &amp; subject assignments
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {staff.assignments.length} assigned
              </p>
            </div>

            {staff.assignments.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isArchived
                  ? 'Active teaching assignments are ended when a staff profile is archived.'
                  : 'No active teaching assignments linked yet.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
                {staff.assignments.map((a) => (
                  <div key={a.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {a.className ?? 'Class'}
                        {a.subjectName ? ` · ${a.subjectName}` : ''}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400">
                        {a.roleType === 'CLASS_TEACHER' ? 'Class Teacher' : 'Subject Teacher'} ·{' '}
                        {a.academicYearName}
                      </p>
                    </div>
                    {effectiveCanManageAssignments && (
                      <button
                        type="button"
                        onClick={() => onRemoveAssignment(a.id)}
                        className="text-slate-400 hover:text-red-600 dark:hover:text-red-400 p-1 shrink-0 transition-colors"
                        aria-label="Remove assignment"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {effectiveCanManageAssignments && campusClasses.length > 0 && academicYears.length > 0 && (
              <form onSubmit={onAssignTeacher} className="space-y-3 pt-2">
                <h4 className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Add assignment
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <FormFieldLabel htmlFor="assign-academic-year" label="Academic Year" required tone="muted" />
                    <select
                      id="assign-academic-year"
                      required
                      aria-required="true"
                      value={assignForm.academicYearId}
                      onChange={(e) => setAssignForm((f) => ({ ...f, academicYearId: e.target.value }))}
                      className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    >
                      {academicYears.map((y) => (
                        <option key={y.id} value={y.id}>
                          {y.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <FormFieldLabel htmlFor="assign-role-type" label="Role Type" required tone="muted" />
                    <select
                      id="assign-role-type"
                      required
                      aria-required="true"
                      value={assignForm.roleType}
                      onChange={(e) =>
                        setAssignForm((f) => ({
                          ...f,
                          roleType: e.target.value as TeacherAssignmentRole,
                        }))
                      }
                      className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    >
                      <option value="CLASS_TEACHER">Class Teacher</option>
                      <option value="SUBJECT_TEACHER">Subject Teacher</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <FormFieldLabel htmlFor="assign-class" label="Class" required tone="muted" />
                    <select
                      id="assign-class"
                      required
                      aria-required="true"
                      value={assignForm.classId}
                      onChange={(e) => setAssignForm((f) => ({ ...f, classId: e.target.value }))}
                      className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    >
                      {campusClasses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  {assignForm.roleType === 'SUBJECT_TEACHER' && (
                    <div>
                      <FormFieldLabel htmlFor="assign-subject" label="Subject" required tone="muted" />
                      <select
                        id="assign-subject"
                        required
                        aria-required="true"
                        value={assignForm.subjectId}
                        onChange={(e) => setAssignForm((f) => ({ ...f, subjectId: e.target.value }))}
                        className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      >
                        {subjects.map((sub) => (
                          <option key={sub.id} value={sub.id}>
                            {sub.name} ({sub.curriculumCode})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-3.5 py-1.5 text-xs font-semibold rounded-lg border border-[#228B22]/50 text-[#228B22] dark:text-[#4ade80] hover:bg-[#228B22]/5 whitespace-nowrap shrink-0"
                >
                  Assign teacher
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-slate-50 dark:bg-slate-900/80 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Created {formatDateTime(staff.createdAt)} · Updated {formatDateTime(staff.updatedAt)}
            {isArchived ? ` · Archived ${formatDateTime(staff.deletedAt)}` : ''}
          </p>
          <div className="flex items-center gap-2 shrink-0">
            {effectiveCanManage && (
              <button
                type="button"
                onClick={() => {
                  resetEditForm();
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
