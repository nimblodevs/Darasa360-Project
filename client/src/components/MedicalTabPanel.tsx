import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  HeartPulse,
  Pencil,
  Plus,
  Stethoscope,
  Trash2,
} from 'lucide-react';
import type {
  LeaveRecordStatus,
  LeaveRecordType,
  MedicalHistoryEntry,
  MedicalHistoryStatus,
  MedicalLeaveRecord,
  MedicalRecordCategory,
  MedicalRecordSeverity,
  MedicalSubjectType,
  MedicalSummaryResponse,
} from '@shared/types.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { DatePicker } from './DatePicker.tsx';
import { FormFieldLabel } from './FormFieldLabel.tsx';
import { FormModal } from './FormModal.tsx';
import { useToast } from './ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';

const CATEGORY_LABEL: Record<MedicalRecordCategory, string> = {
  ALLERGY: 'Allergy',
  CHRONIC_CONDITION: 'Chronic condition',
  MEDICATION: 'Medication',
  VACCINATION: 'Vaccination',
  INJURY: 'Injury',
  CLINIC_VISIT: 'Clinic visit',
  SURGERY: 'Surgery',
  OTHER: 'Other',
};

const SEVERITY_LABEL: Record<MedicalRecordSeverity, string> = {
  LOW: 'Low',
  MODERATE: 'Moderate',
  HIGH: 'High',
  CRITICAL: 'Critical',
};

const HISTORY_STATUS_LABEL: Record<MedicalHistoryStatus, string> = {
  ACTIVE: 'Active',
  MONITORING: 'Monitoring',
  RESOLVED: 'Resolved',
};

const LEAVE_TYPE_LABEL: Record<LeaveRecordType, string> = {
  SICK_OFF: 'Sick off',
  MEDICAL_LEAVE: 'Medical leave',
  INJURY_RECOVERY: 'Injury recovery',
  COMPASSIONATE: 'Compassionate',
  PERSONAL_LEAVE: 'Personal leave',
  MATERNITY_PATERNITY: 'Maternity / Paternity',
  OTHER: 'Other',
};

const LEAVE_STATUS_LABEL: Record<LeaveRecordStatus, string> = {
  PENDING: 'Pending',
  APPROVED: 'Approved',
  ACTIVE: 'Active',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function computeInclusiveDays(startDate: string, endDate: string): number | null {
  if (!startDate || !endDate) return null;
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  if (end < start) return null;
  return Math.max(1, Math.floor((end.getTime() - start.getTime()) / 86_400_000) + 1);
}

function severityTextClass(severity: MedicalRecordSeverity): string {
  if (severity === 'CRITICAL') return 'text-red-600 dark:text-red-400 font-semibold';
  if (severity === 'HIGH') return 'text-[#FF6347] dark:text-[#FF8A75] font-medium';
  if (severity === 'MODERATE') return 'text-amber-700 dark:text-amber-400 font-medium';
  return 'text-slate-600 dark:text-slate-400';
}

function historyStatusTextClass(status: MedicalHistoryStatus): string {
  if (status === 'ACTIVE') return 'text-[#FF6347] dark:text-[#FF8A75] font-medium';
  if (status === 'MONITORING') return 'text-amber-700 dark:text-amber-400 font-medium';
  return 'text-[#228B22] dark:text-[#4ade80] font-medium';
}

function leaveStatusTextClass(status: LeaveRecordStatus): string {
  if (status === 'ACTIVE') return 'text-[#FF6347] dark:text-[#FF8A75] font-medium';
  if (status === 'APPROVED') return 'text-[#228B22] dark:text-[#4ade80] font-medium';
  if (status === 'PENDING') return 'text-amber-700 dark:text-amber-400 font-medium';
  if (status === 'COMPLETED') return 'text-slate-700 dark:text-slate-300 font-medium';
  return 'text-slate-400 dark:text-slate-500';
}

export function summarizeMedical(medical: MedicalSummaryResponse) {
  const hasNotes = Boolean(medical.medicalNotes && medical.medicalNotes.trim());
  const historyTotal = medical.history.length;
  const activeHistoryCount = medical.history.filter(
    (entry) => entry.status === 'ACTIVE' || entry.status === 'MONITORING'
  ).length;
  const criticalHistoryCount = medical.history.filter(
    (entry) =>
      entry.status !== 'RESOLVED' && (entry.severity === 'HIGH' || entry.severity === 'CRITICAL')
  ).length;
  const activeLeavesCount = medical.leaves.filter((leave) => leave.status === 'ACTIVE').length;
  const approvedLeavesCount = medical.leaves.filter((leave) => leave.status === 'APPROVED').length;
  const pendingLeavesCount = medical.leaves.filter((leave) => leave.status === 'PENDING').length;
  const nonCancelledLeaves = medical.leaves.filter((leave) => leave.status !== 'CANCELLED');
  const totalLeaveDays = nonCancelledLeaves.reduce((sum, leave) => sum + (leave.daysCount || 0), 0);

  return {
    hasNotes,
    historyTotal,
    activeHistoryCount,
    criticalHistoryCount,
    activeLeavesCount,
    approvedLeavesCount,
    pendingLeavesCount,
    nonCancelledLeaveCount: nonCancelledLeaves.length,
    totalLeaveDays,
  };
}

interface HistoryFormState {
  category: MedicalRecordCategory;
  title: string;
  recordedDate: string;
  severity: MedicalRecordSeverity;
  status: MedicalHistoryStatus;
  providerName: string;
  details: string;
}

interface LeaveFormState {
  leaveType: LeaveRecordType;
  startDate: string;
  endDate: string;
  status: LeaveRecordStatus;
  reason: string;
  facilityOrDoctor: string;
  referenceNumber: string;
  approvedByName: string;
  notes: string;
}

function defaultHistoryForm(): HistoryFormState {
  return {
    category: 'ALLERGY',
    title: '',
    recordedDate: todayIso(),
    severity: 'LOW',
    status: 'ACTIVE',
    providerName: '',
    details: '',
  };
}

function defaultLeaveForm(subjectType: MedicalSubjectType): LeaveFormState {
  const today = todayIso();
  return {
    leaveType: subjectType === 'STAFF' ? 'MEDICAL_LEAVE' : 'SICK_OFF',
    startDate: today,
    endDate: today,
    status: 'ACTIVE',
    reason: '',
    facilityOrDoctor: '',
    referenceNumber: '',
    approvedByName: '',
    notes: '',
  };
}

export function MedicalTabPanel({
  subjectType,
  subjectId,
  subjectName,
  medical,
  loading,
  canEdit,
  sections = 'all',
  onMedicalChange,
  onActivityChanged,
}: {
  subjectType: MedicalSubjectType;
  subjectId: string;
  subjectName: string;
  medical: MedicalSummaryResponse;
  loading: boolean;
  canEdit: boolean;
  sections?: 'all' | 'medical' | 'leave';
  onMedicalChange: (next: MedicalSummaryResponse) => void;
  onActivityChanged?: () => void;
}) {
  const showMedical = sections === 'all' || sections === 'medical';
  const showLeave = sections === 'all' || sections === 'leave';
  const { notify } = useToast();
  const basePath =
    subjectType === 'STUDENT'
      ? `/students/${subjectId}/medical`
      : `/staff/${subjectId}/medical`;
  const subjectLabel = subjectType === 'STUDENT' ? 'student' : 'staff member';

  // Notes state
  const [editingNotes, setEditingNotes] = useState(false);
  const [notesDraft, setNotesDraft] = useState(medical.medicalNotes ?? '');
  const [savingNotes, setSavingNotes] = useState(false);

  useEffect(() => {
    if (!editingNotes) {
      setNotesDraft(medical.medicalNotes ?? '');
    }
  }, [medical.medicalNotes, editingNotes]);

  // History state
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'ALL' | MedicalHistoryStatus>('ALL');
  const [historyCategoryFilter, setHistoryCategoryFilter] = useState<'ALL' | MedicalRecordCategory>('ALL');
  const [historyFormOpen, setHistoryFormOpen] = useState(false);
  const [editingHistoryId, setEditingHistoryId] = useState<string | null>(null);
  const [historyForm, setHistoryForm] = useState<HistoryFormState>(defaultHistoryForm);
  const [savingHistory, setSavingHistory] = useState(false);
  const [updatingHistoryId, setUpdatingHistoryId] = useState<string | null>(null);
  const [deleteHistoryTarget, setDeleteHistoryTarget] = useState<MedicalHistoryEntry | null>(null);
  const [deletingHistory, setDeletingHistory] = useState(false);

  // Leave state
  const [leaveStatusFilter, setLeaveStatusFilter] = useState<'ALL' | LeaveRecordStatus>('ALL');
  const [leaveFormOpen, setLeaveFormOpen] = useState(false);
  const [editingLeaveId, setEditingLeaveId] = useState<string | null>(null);
  const [leaveForm, setLeaveForm] = useState<LeaveFormState>(() => defaultLeaveForm(subjectType));
  const [savingLeave, setSavingLeave] = useState(false);
  const [updatingLeaveId, setUpdatingLeaveId] = useState<string | null>(null);
  const [deleteLeaveTarget, setDeleteLeaveTarget] = useState<MedicalLeaveRecord | null>(null);
  const [deletingLeave, setDeletingLeave] = useState(false);

  const summary = useMemo(() => summarizeMedical(medical), [medical]);

  const filteredHistory = useMemo(() => {
    return medical.history.filter((entry) => {
      if (historyStatusFilter !== 'ALL' && entry.status !== historyStatusFilter) return false;
      if (historyCategoryFilter !== 'ALL' && entry.category !== historyCategoryFilter) return false;
      return true;
    });
  }, [medical.history, historyStatusFilter, historyCategoryFilter]);

  const filteredLeaves = useMemo(() => {
    if (leaveStatusFilter === 'ALL') return medical.leaves;
    return medical.leaves.filter((leave) => leave.status === leaveStatusFilter);
  }, [medical.leaves, leaveStatusFilter]);

  const leaveDaysPreview = useMemo(
    () => computeInclusiveDays(leaveForm.startDate, leaveForm.endDate),
    [leaveForm.startDate, leaveForm.endDate]
  );

  const handleSaveNotes = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingNotes(true);
    try {
      const cleaned = notesDraft.trim() || null;
      const res = await apiFetch<{ medicalNotes: string | null }>(`${basePath}/notes`, {
        method: 'PATCH',
        body: JSON.stringify({ medicalNotes: cleaned }),
      });
      onMedicalChange({
        ...medical,
        medicalNotes: res.medicalNotes,
      });
      setEditingNotes(false);
      onActivityChanged?.();
      notify('success', 'Medical notes updated.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save medical notes.');
    } finally {
      setSavingNotes(false);
    }
  };

  const openNewHistoryForm = () => {
    setEditingHistoryId(null);
    setHistoryForm(defaultHistoryForm());
    setHistoryFormOpen(true);
  };

  const openEditHistoryForm = (entry: MedicalHistoryEntry) => {
    setEditingHistoryId(entry.id);
    setHistoryForm({
      category: entry.category,
      title: entry.title,
      recordedDate: entry.recordedDate,
      severity: entry.severity,
      status: entry.status,
      providerName: entry.providerName ?? '',
      details: entry.details ?? '',
    });
    setHistoryFormOpen(true);
  };

  const closeHistoryForm = () => {
    setHistoryFormOpen(false);
    setEditingHistoryId(null);
    setHistoryForm(defaultHistoryForm());
  };

  const handleSubmitHistory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (historyForm.title.trim().length < 2) {
      notify('error', 'Please enter a short title (at least 2 characters).');
      return;
    }
    setSavingHistory(true);
    try {
      const payload = {
        category: historyForm.category,
        title: historyForm.title.trim(),
        recordedDate: historyForm.recordedDate,
        severity: historyForm.severity,
        status: historyForm.status,
        providerName: historyForm.providerName.trim() || null,
        details: historyForm.details.trim() || null,
      };
      if (editingHistoryId) {
        const res = await apiFetch<{ entry: MedicalHistoryEntry }>(
          `${basePath}/history/${editingHistoryId}`,
          {
            method: 'PATCH',
            body: JSON.stringify(payload),
          }
        );
        onMedicalChange({
          ...medical,
          history: medical.history.map((item) => (item.id === res.entry.id ? res.entry : item)),
        });
        notify('success', 'Medical history entry updated.');
      } else {
        const res = await apiFetch<{ entry: MedicalHistoryEntry }>(`${basePath}/history`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onMedicalChange({
          ...medical,
          history: [res.entry, ...medical.history],
        });
        notify('success', 'Medical history entry added.');
      }
      closeHistoryForm();
      onActivityChanged?.();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save medical history entry.');
    } finally {
      setSavingHistory(false);
    }
  };

  const handleInlineHistoryStatus = async (entry: MedicalHistoryEntry, status: MedicalHistoryStatus) => {
    if (entry.status === status) return;
    setUpdatingHistoryId(entry.id);
    try {
      const res = await apiFetch<{ entry: MedicalHistoryEntry }>(`${basePath}/history/${entry.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      onMedicalChange({
        ...medical,
        history: medical.history.map((item) => (item.id === res.entry.id ? res.entry : item)),
      });
      onActivityChanged?.();
      notify('success', `Marked "${entry.title}" as ${HISTORY_STATUS_LABEL[status]}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update entry status.');
    } finally {
      setUpdatingHistoryId(null);
    }
  };

  const handleConfirmDeleteHistory = async () => {
    if (!deleteHistoryTarget) return;
    setDeletingHistory(true);
    try {
      await apiFetch(`${basePath}/history/${deleteHistoryTarget.id}`, { method: 'DELETE' });
      onMedicalChange({
        ...medical,
        history: medical.history.filter((item) => item.id !== deleteHistoryTarget.id),
      });
      setDeleteHistoryTarget(null);
      onActivityChanged?.();
      notify('success', 'Medical history entry removed.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to remove medical history entry.');
    } finally {
      setDeletingHistory(false);
    }
  };

  const openNewLeaveForm = () => {
    setEditingLeaveId(null);
    setLeaveForm(defaultLeaveForm(subjectType));
    setLeaveFormOpen(true);
  };

  const openEditLeaveForm = (leave: MedicalLeaveRecord) => {
    setEditingLeaveId(leave.id);
    setLeaveForm({
      leaveType: leave.leaveType,
      startDate: leave.startDate,
      endDate: leave.endDate,
      status: leave.status,
      reason: leave.reason,
      facilityOrDoctor: leave.facilityOrDoctor ?? '',
      referenceNumber: leave.referenceNumber ?? '',
      approvedByName: leave.approvedByName ?? '',
      notes: leave.notes ?? '',
    });
    setLeaveFormOpen(true);
  };

  const closeLeaveForm = () => {
    setLeaveFormOpen(false);
    setEditingLeaveId(null);
    setLeaveForm(defaultLeaveForm(subjectType));
  };

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (leaveForm.reason.trim().length < 2) {
      notify('error', 'Please enter a reason for the sick off or leave record.');
      return;
    }
    if (leaveForm.endDate < leaveForm.startDate) {
      notify('error', 'End date cannot be earlier than start date.');
      return;
    }
    setSavingLeave(true);
    try {
      const payload = {
        leaveType: leaveForm.leaveType,
        startDate: leaveForm.startDate,
        endDate: leaveForm.endDate,
        status: leaveForm.status,
        reason: leaveForm.reason.trim(),
        facilityOrDoctor: leaveForm.facilityOrDoctor.trim() || null,
        referenceNumber: leaveForm.referenceNumber.trim() || null,
        approvedByName: leaveForm.approvedByName.trim() || null,
        notes: leaveForm.notes.trim() || null,
      };
      if (editingLeaveId) {
        const res = await apiFetch<{ leave: MedicalLeaveRecord }>(
          `${basePath}/leaves/${editingLeaveId}`,
          {
            method: 'PATCH',
            body: JSON.stringify(payload),
          }
        );
        onMedicalChange({
          ...medical,
          leaves: medical.leaves.map((item) => (item.id === res.leave.id ? res.leave : item)),
        });
        notify('success', 'Sick off / leave record updated.');
      } else {
        const res = await apiFetch<{ leave: MedicalLeaveRecord }>(`${basePath}/leaves`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onMedicalChange({
          ...medical,
          leaves: [res.leave, ...medical.leaves],
        });
        notify('success', 'Sick off / leave record added.');
      }
      closeLeaveForm();
      onActivityChanged?.();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save leave record.');
    } finally {
      setSavingLeave(false);
    }
  };

  const handleInlineLeaveStatus = async (leave: MedicalLeaveRecord, status: LeaveRecordStatus) => {
    if (leave.status === status) return;
    setUpdatingLeaveId(leave.id);
    try {
      const res = await apiFetch<{ leave: MedicalLeaveRecord }>(`${basePath}/leaves/${leave.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      onMedicalChange({
        ...medical,
        leaves: medical.leaves.map((item) => (item.id === res.leave.id ? res.leave : item)),
      });
      onActivityChanged?.();
      notify('success', `Leave status updated to ${LEAVE_STATUS_LABEL[status]}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update leave status.');
    } finally {
      setUpdatingLeaveId(null);
    }
  };

  const handleConfirmDeleteLeave = async () => {
    if (!deleteLeaveTarget) return;
    setDeletingLeave(true);
    try {
      await apiFetch(`${basePath}/leaves/${deleteLeaveTarget.id}`, { method: 'DELETE' });
      onMedicalChange({
        ...medical,
        leaves: medical.leaves.filter((item) => item.id !== deleteLeaveTarget.id),
      });
      setDeleteLeaveTarget(null);
      onActivityChanged?.();
      notify('success', 'Sick off / leave record removed.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to remove leave record.');
    } finally {
      setDeletingLeave(false);
    }
  };

  if (loading) {
    const kpiCount = sections === 'medical' ? 2 : 4;
    return (
      <div className="space-y-6 animate-pulse">
        <div
          className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid ${
            sections === 'medical' ? 'grid-cols-2' : 'grid-cols-2 lg:grid-cols-4'
          } divide-x divide-slate-200 dark:divide-slate-800`}
        >
          {Array.from({ length: kpiCount }).map((_, i) => (
            <div key={i} className="px-5 py-4 space-y-2">
              <div className="h-3 w-20 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-5 w-16 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-3 w-24 rounded bg-slate-100 dark:bg-slate-800/60" />
            </div>
          ))}
        </div>
        {showMedical && (
          <div className="h-36 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
        )}
        <div className="h-52 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {sections === 'medical' ? (
          <div className="grid grid-cols-2 divide-x divide-slate-200 dark:divide-slate-800">
            <div className="px-5 py-4">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Medical notes
              </p>
              <p className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                {summary.hasNotes ? 'Recorded' : 'None noted'}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {summary.hasNotes ? 'Summary on file' : 'Add emergency guidance'}
              </p>
            </div>
            <div className="px-5 py-4">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Medical history
              </p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {summary.historyTotal}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {summary.historyTotal === 0
                  ? 'No entries recorded'
                  : `${summary.activeHistoryCount} active/monitoring${
                      summary.criticalHistoryCount > 0
                        ? ` · ${summary.criticalHistoryCount} high`
                        : ''
                    }`}
              </p>
            </div>
          </div>
        ) : sections === 'leave' ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
            <div className="px-5 py-4">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Active sick off / leave
              </p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {summary.activeLeavesCount}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {summary.activeLeavesCount === 0
                  ? subjectType === 'STAFF'
                    ? 'Currently on duty'
                    : 'No active absence'
                  : 'Currently away'}
              </p>
            </div>
            <div className="px-5 py-4 border-l border-slate-200 dark:border-slate-800 lg:border-l-0">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Approved
              </p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {summary.approvedLeavesCount}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Authorized absences
              </p>
            </div>
            <div className="px-5 py-4">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Pending
              </p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {summary.pendingLeavesCount}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Awaiting review
              </p>
            </div>
            <div className="px-5 py-4 border-l border-slate-200 dark:border-slate-800 lg:border-l-0">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Total leave days
              </p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {summary.totalLeaveDays}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {summary.nonCancelledLeaveCount} record{summary.nonCancelledLeaveCount === 1 ? '' : 's'} (excl. cancelled)
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
            <div className="px-5 py-4">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Medical notes
              </p>
              <p className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                {summary.hasNotes ? 'Recorded' : 'None noted'}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {summary.hasNotes ? 'Summary on file' : 'Add emergency guidance'}
              </p>
            </div>
            <div className="px-5 py-4 border-l border-slate-200 dark:border-slate-800 lg:border-l-0">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Medical history
              </p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {summary.historyTotal}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {summary.historyTotal === 0
                  ? 'No entries recorded'
                  : `${summary.activeHistoryCount} active/monitoring${
                      summary.criticalHistoryCount > 0
                        ? ` · ${summary.criticalHistoryCount} high`
                        : ''
                    }`}
              </p>
            </div>
            <div className="px-5 py-4">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Active sick off / leave
              </p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {summary.activeLeavesCount}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {summary.approvedLeavesCount} approved · {summary.pendingLeavesCount} pending
              </p>
            </div>
            <div className="px-5 py-4 border-l border-slate-200 dark:border-slate-800 lg:border-l-0">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Total leave days
              </p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {summary.totalLeaveDays}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {summary.nonCancelledLeaveCount} record{summary.nonCancelledLeaveCount === 1 ? '' : 's'} (excl. cancelled)
              </p>
            </div>
          </div>
        )}
      </section>

      {showMedical && (
      <>
      {/* Section 1: Medical & Support Notes */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <HeartPulse className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
            <div className="min-w-0">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Medical & Support Notes
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Key allergies, accessibility needs, ongoing medication reminders, or emergency guidance for {subjectName}
              </p>
            </div>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                setNotesDraft(medical.medicalNotes ?? '');
                setEditingNotes(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              {summary.hasNotes ? <Pencil className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              <span>{summary.hasNotes ? 'Edit notes' : 'Add notes'}</span>
            </button>
          )}
        </div>

        <div className="px-5 py-4">
          {summary.hasNotes ? (
            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
              {medical.medicalNotes}
            </p>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No medical or support notes recorded for this {subjectLabel} yet.
            </p>
          )}
        </div>
      </section>

      {/* Section 2: Medical History */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Stethoscope className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
            <div className="min-w-0">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Medical History
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Diagnoses, allergies, vaccinations, clinic visits, injuries, and ongoing medications
              </p>
            </div>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={openNewHistoryForm}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/5 transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add history record</span>
            </button>
          )}
        </div>

        {/* History Filter Bar */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/20 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 overflow-x-auto">
            {(['ALL', 'ACTIVE', 'MONITORING', 'RESOLVED'] as const).map((statusKey) => (
              <button
                key={statusKey}
                type="button"
                onClick={() => setHistoryStatusFilter(statusKey)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  historyStatusFilter === statusKey
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {statusKey === 'ALL' ? 'All' : HISTORY_STATUS_LABEL[statusKey]}
              </button>
            ))}
          </div>
          <select
            aria-label="Filter medical history by category"
            value={historyCategoryFilter}
            onChange={(e) =>
              setHistoryCategoryFilter(e.target.value as 'ALL' | MedicalRecordCategory)
            }
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300"
          >
            <option value="ALL">All categories</option>
            {(Object.keys(CATEGORY_LABEL) as MedicalRecordCategory[]).map((cat) => (
              <option key={cat} value={cat}>
                {CATEGORY_LABEL[cat]}
              </option>
            ))}
          </select>
        </div>



        {/* History List */}
        {filteredHistory.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <Stethoscope className="w-7 h-7 text-slate-400 mx-auto" />
            <p className="mt-2.5 text-sm font-medium text-slate-900 dark:text-slate-100">
              {medical.history.length === 0
                ? 'No medical history recorded'
                : 'No matching medical history entries'}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {medical.history.length === 0
                ? `Track allergies, chronic conditions, vaccinations, and clinic visits for this ${subjectLabel}.`
                : 'Try adjusting the status or category filter above.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {filteredHistory.map((entry) => (
              <div
                key={entry.id}
                className="px-5 py-4 flex flex-wrap items-start justify-between gap-4 hover:bg-slate-50/50 dark:hover:bg-slate-800/20 transition-colors"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {entry.title}
                    </p>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      · {CATEGORY_LABEL[entry.category]}
                    </span>
                    <span className={`text-xs ${severityTextClass(entry.severity)}`}>
                      · {SEVERITY_LABEL[entry.severity]} severity
                    </span>
                  </div>
                  {entry.details && (
                    <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap max-w-3xl">
                      {entry.details}
                    </p>
                  )}
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-mono tabular-nums">{formatDate(entry.recordedDate)}</span>
                    {entry.providerName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{entry.providerName}</span>
                      </>
                    )}
                    {entry.recordedByName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Recorded by {entry.recordedByName}</span>
                      </>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {canEdit ? (
                    <select
                      aria-label={`Status for ${entry.title}`}
                      disabled={updatingHistoryId === entry.id}
                      value={entry.status}
                      onChange={(e) =>
                        void handleInlineHistoryStatus(entry, e.target.value as MedicalHistoryStatus)
                      }
                      className={`px-2 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-50 ${historyStatusTextClass(
                        entry.status
                      )}`}
                    >
                      {(Object.keys(HISTORY_STATUS_LABEL) as MedicalHistoryStatus[]).map((st) => (
                        <option
                          key={st}
                          value={st}
                          className="text-slate-900 dark:text-slate-100 font-normal"
                        >
                          {HISTORY_STATUS_LABEL[st]}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className={`text-xs whitespace-nowrap ${historyStatusTextClass(entry.status)}`}>
                      {HISTORY_STATUS_LABEL[entry.status]}
                    </span>
                  )}

                  {canEdit && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditHistoryForm(entry)}
                        aria-label={`Edit ${entry.title}`}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteHistoryTarget(entry)}
                        aria-label={`Remove ${entry.title}`}
                        className="p-1.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      </>
      )}

      {showLeave && (
      <>
      {/* Section 3: Sick Off & Leave Records */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <CalendarClock className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
            <div className="min-w-0">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Sick Off & Leave Records
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Sick offs, medical recovery periods, compassionate leave, and approved absences with clinic references
              </p>
            </div>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={openNewLeaveForm}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/5 transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Record sick off / leave</span>
            </button>
          )}
        </div>

        {/* Leave Filter Bar */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/20 flex items-center gap-1 overflow-x-auto">
          <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
            {(['ALL', 'ACTIVE', 'APPROVED', 'PENDING', 'COMPLETED', 'CANCELLED'] as const).map(
              (statusKey) => (
                <button
                  key={statusKey}
                  type="button"
                  onClick={() => setLeaveStatusFilter(statusKey)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    leaveStatusFilter === statusKey
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {statusKey === 'ALL' ? 'All' : LEAVE_STATUS_LABEL[statusKey]}
                </button>
              )
            )}
          </div>
        </div>



        {/* Leave Table */}
        {filteredLeaves.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <CalendarClock className="w-7 h-7 text-slate-400 mx-auto" />
            <p className="mt-2.5 text-sm font-medium text-slate-900 dark:text-slate-100">
              {medical.leaves.length === 0
                ? 'No sick off or leave records yet'
                : 'No leave records match this filter'}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {medical.leaves.length === 0
                ? `Log sick offs, medical leave, and recovery periods for this ${subjectLabel}.`
                : 'Select another status tab to see more records.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-2.5">Type & reason</th>
                  <th className="px-5 py-2.5 whitespace-nowrap">Dates & duration</th>
                  <th className="px-5 py-2.5">Facility / reference</th>
                  <th className="px-5 py-2.5">Status</th>
                  {canEdit && <th className="px-5 py-2.5 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredLeaves.map((leave) => (
                  <tr
                    key={leave.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors align-top"
                  >
                    <td className="px-5 py-3.5 min-w-[210px]">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {LEAVE_TYPE_LABEL[leave.leaveType]}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300">
                        {leave.reason}
                      </p>
                      {leave.notes && (
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 whitespace-pre-wrap max-w-md">
                          {leave.notes}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <p className="font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100">
                        {formatDate(leave.startDate)} – {formatDate(leave.endDate)}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                        {leave.daysCount} day{leave.daysCount === 1 ? '' : 's'}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600 dark:text-slate-400 min-w-[160px]">
                      {leave.facilityOrDoctor ? (
                        <p className="text-slate-800 dark:text-slate-200">{leave.facilityOrDoctor}</p>
                      ) : (
                        <p className="text-slate-400 dark:text-slate-500">No facility noted</p>
                      )}
                      {leave.referenceNumber && (
                        <p className="mt-0.5 font-mono tabular-nums text-[11px]">
                          Ref: {leave.referenceNumber}
                        </p>
                      )}
                      {leave.approvedByName && (
                        <p className="mt-0.5 text-[11px]">Approved by {leave.approvedByName}</p>
                      )}
                    </td>
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      {canEdit ? (
                        <select
                          aria-label={`Leave status for ${leave.reason}`}
                          disabled={updatingLeaveId === leave.id}
                          value={leave.status}
                          onChange={(e) =>
                            void handleInlineLeaveStatus(leave, e.target.value as LeaveRecordStatus)
                          }
                          className={`px-2 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-50 ${leaveStatusTextClass(
                            leave.status
                          )}`}
                        >
                          {(Object.keys(LEAVE_STATUS_LABEL) as LeaveRecordStatus[]).map((st) => (
                            <option
                              key={st}
                              value={st}
                              className="text-slate-900 dark:text-slate-100 font-normal"
                            >
                              {LEAVE_STATUS_LABEL[st]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className={`text-xs ${leaveStatusTextClass(leave.status)}`}>
                          {LEAVE_STATUS_LABEL[leave.status]}
                        </span>
                      )}
                    </td>
                    {canEdit && (
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditLeaveForm(leave)}
                            aria-label={`Edit leave record ${leave.reason}`}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteLeaveTarget(leave)}
                            aria-label={`Remove leave record ${leave.reason}`}
                            className="p-1.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      </>
      )}

      {showMedical && (
      <>
      <FormModal
        open={editingNotes}
        title={summary.hasNotes ? 'Edit medical & support notes' : 'Add medical & support notes'}
        subtitle={subjectName}
        maxWidthClass="max-w-lg"
        busy={savingNotes}
        onClose={() => {
          setNotesDraft(medical.medicalNotes ?? '');
          setEditingNotes(false);
        }}
      >
        <form onSubmit={handleSaveNotes} className="space-y-4">
          <div>
            <FormFieldLabel htmlFor="med-notes-input" label="Summary notes" optional />
            <textarea
              id="med-notes-input"
              rows={5}
              maxLength={2000}
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              placeholder={`Record allergies, emergency procedures, dietary notes, or support guidance for this ${subjectLabel}...`}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
            />
            <p className="mt-1 text-right font-mono text-[11px] tabular-nums text-slate-400">
              {notesDraft.length}/2000
            </p>
          </div>
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={savingNotes}
              onClick={() => {
                setNotesDraft(medical.medicalNotes ?? '');
                setEditingNotes(false);
              }}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingNotes}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60"
            >
              {savingNotes ? 'Saving…' : 'Save notes'}
            </button>
          </div>
        </form>
      </FormModal>

      <FormModal
        open={historyFormOpen}
        title={editingHistoryId ? 'Edit medical history entry' : 'Add medical history entry'}
        subtitle={subjectName}
        maxWidthClass="max-w-2xl"
        busy={savingHistory}
        onClose={closeHistoryForm}
      >
        <form onSubmit={handleSubmitHistory} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <FormFieldLabel htmlFor="mh-title" label="Title / condition" required />
              <input
                id="mh-title"
                type="text"
                required
                maxLength={140}
                value={historyForm.title}
                onChange={(e) => setHistoryForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="e.g. Peanut allergy, Asthma, Tetanus booster"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="mh-category" label="Category" required />
              <select
                id="mh-category"
                value={historyForm.category}
                onChange={(e) =>
                  setHistoryForm((f) => ({
                    ...f,
                    category: e.target.value as MedicalRecordCategory,
                  }))
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {(Object.keys(CATEGORY_LABEL) as MedicalRecordCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABEL[cat]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FormFieldLabel label="Recorded date" required />
              <DatePicker
                required
                value={historyForm.recordedDate}
                ariaLabel="Recorded date"
                onChange={(val) => setHistoryForm((f) => ({ ...f, recordedDate: val }))}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <FormFieldLabel htmlFor="mh-severity" label="Severity" required />
              <select
                id="mh-severity"
                value={historyForm.severity}
                onChange={(e) =>
                  setHistoryForm((f) => ({
                    ...f,
                    severity: e.target.value as MedicalRecordSeverity,
                  }))
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {(Object.keys(SEVERITY_LABEL) as MedicalRecordSeverity[]).map((sev) => (
                  <option key={sev} value={sev}>
                    {SEVERITY_LABEL[sev]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FormFieldLabel htmlFor="mh-status" label="Status" required />
              <select
                id="mh-status"
                value={historyForm.status}
                onChange={(e) =>
                  setHistoryForm((f) => ({
                    ...f,
                    status: e.target.value as MedicalHistoryStatus,
                  }))
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {(Object.keys(HISTORY_STATUS_LABEL) as MedicalHistoryStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {HISTORY_STATUS_LABEL[st]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FormFieldLabel htmlFor="mh-provider" label="Clinic / provider" optional />
              <input
                id="mh-provider"
                type="text"
                maxLength={120}
                value={historyForm.providerName}
                onChange={(e) => setHistoryForm((f) => ({ ...f, providerName: e.target.value }))}
                placeholder="Hospital, clinic, or doctor"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <FormFieldLabel htmlFor="mh-details" label="Clinical details / follow-up" optional />
            <textarea
              id="mh-details"
              rows={3}
              maxLength={1500}
              value={historyForm.details}
              onChange={(e) => setHistoryForm((f) => ({ ...f, details: e.target.value }))}
              placeholder="Symptoms, prescribed medication, triggers, or school care instructions..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={savingHistory}
              onClick={closeHistoryForm}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingHistory}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60"
            >
              {savingHistory
                ? 'Saving…'
                : editingHistoryId
                  ? 'Update entry'
                  : 'Save entry'}
            </button>
          </div>
        </form>
      </FormModal>
      </>
      )}

      {showLeave && (
      <>
      <FormModal
        open={leaveFormOpen}
        title={editingLeaveId ? 'Edit sick off / leave record' : 'Record sick off / leave'}
        subtitle={
          leaveDaysPreview !== null
            ? `${subjectName} · ${leaveDaysPreview} day${leaveDaysPreview === 1 ? '' : 's'} inclusive`
            : subjectName
        }
        maxWidthClass="max-w-2xl"
        busy={savingLeave}
        onClose={closeLeaveForm}
      >
        <form onSubmit={handleSubmitLeave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FormFieldLabel htmlFor="lv-type" label="Leave type" required />
              <select
                id="lv-type"
                value={leaveForm.leaveType}
                onChange={(e) =>
                  setLeaveForm((f) => ({
                    ...f,
                    leaveType: e.target.value as LeaveRecordType,
                  }))
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {(Object.keys(LEAVE_TYPE_LABEL) as LeaveRecordType[]).map((t) => (
                  <option key={t} value={t}>
                    {LEAVE_TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FormFieldLabel htmlFor="lv-status" label="Status" required />
              <select
                id="lv-status"
                value={leaveForm.status}
                onChange={(e) =>
                  setLeaveForm((f) => ({
                    ...f,
                    status: e.target.value as LeaveRecordStatus,
                  }))
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {(Object.keys(LEAVE_STATUS_LABEL) as LeaveRecordStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {LEAVE_STATUS_LABEL[st]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FormFieldLabel label="Start date" required />
              <DatePicker
                required
                value={leaveForm.startDate}
                ariaLabel="Leave start date"
                onChange={(val) =>
                  setLeaveForm((f) => ({
                    ...f,
                    startDate: val,
                    endDate: f.endDate && val && f.endDate < val ? val : f.endDate,
                  }))
                }
              />
            </div>
            <div>
              <FormFieldLabel label="End date" required />
              <DatePicker
                required
                value={leaveForm.endDate}
                ariaLabel="Leave end date"
                onChange={(val) => setLeaveForm((f) => ({ ...f, endDate: val }))}
              />
            </div>
          </div>

          <div>
            <FormFieldLabel htmlFor="lv-reason" label="Reason" required />
            <input
              id="lv-reason"
              type="text"
              required
              maxLength={300}
              value={leaveForm.reason}
              onChange={(e) => setLeaveForm((f) => ({ ...f, reason: e.target.value }))}
              placeholder="e.g. Outpatient treatment, fever recovery, dental procedure"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <FormFieldLabel htmlFor="lv-facility" label="Hospital / doctor" optional />
              <input
                id="lv-facility"
                type="text"
                maxLength={160}
                value={leaveForm.facilityOrDoctor}
                onChange={(e) =>
                  setLeaveForm((f) => ({ ...f, facilityOrDoctor: e.target.value }))
                }
                placeholder="Clinic or attending doctor"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="lv-ref" label="Reference / sick-note no." optional />
              <input
                id="lv-ref"
                type="text"
                maxLength={64}
                value={leaveForm.referenceNumber}
                onChange={(e) =>
                  setLeaveForm((f) => ({ ...f, referenceNumber: e.target.value }))
                }
                placeholder="e.g. SK-2026-041"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="lv-approver" label="Approved by" optional />
              <input
                id="lv-approver"
                type="text"
                maxLength={120}
                value={leaveForm.approvedByName}
                onChange={(e) =>
                  setLeaveForm((f) => ({ ...f, approvedByName: e.target.value }))
                }
                placeholder="Administrator or head teacher"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <FormFieldLabel htmlFor="lv-notes" label="Additional notes" optional />
            <textarea
              id="lv-notes"
              rows={2}
              maxLength={1200}
              value={leaveForm.notes}
              onChange={(e) => setLeaveForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Return-to-campus instructions, handover details, or follow-up check date..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={savingLeave}
              onClick={closeLeaveForm}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingLeave}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60"
            >
              {savingLeave
                ? 'Saving…'
                : editingLeaveId
                  ? 'Update record'
                  : 'Save record'}
            </button>
          </div>
        </form>
      </FormModal>
      </>
      )}

      {showMedical && (
      <ConfirmDialog
        open={Boolean(deleteHistoryTarget)}
        title={`Remove "${deleteHistoryTarget?.title ?? 'entry'}"?`}
        description="This removes the entry from the active medical history while keeping the action recorded in the audit trail."
        confirmLabel="Remove entry"
        destructive
        busy={deletingHistory}
        onConfirm={() => void handleConfirmDeleteHistory()}
        onCancel={() => setDeleteHistoryTarget(null)}
      />
      )}

      {showLeave && (
      <ConfirmDialog
        open={Boolean(deleteLeaveTarget)}
        title="Remove sick off / leave record?"
        description={
          deleteLeaveTarget
            ? `Remove "${deleteLeaveTarget.reason}" (${formatDate(deleteLeaveTarget.startDate)} – ${formatDate(deleteLeaveTarget.endDate)}) from this profile. This action is recorded in the audit trail.`
            : ''
        }
        confirmLabel="Remove record"
        destructive
        busy={deletingLeave}
        onConfirm={() => void handleConfirmDeleteLeave()}
        onCancel={() => setDeleteLeaveTarget(null)}
      />
      )}
    </div>
  );
}
