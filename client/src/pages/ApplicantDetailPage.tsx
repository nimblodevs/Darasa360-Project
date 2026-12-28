import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity as ActivityIcon,
  ArrowLeft,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Edit3,
  ExternalLink,
  FileText,
  GitBranch,
  GraduationCap,
  Mail,
  MessageSquarePlus,
  Phone,
  Plus,
  RotateCcw,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import type {
  ApplicantStatus,
  ApplicantWithDetails,
  ApplicantWorkflowEvent,
  CampusRecord,
  Gender,
  GuardianRelationship,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { DatePicker } from '../components/DatePicker.tsx';
import {
  DocumentPreviewModal,
  type DocumentPreviewItem,
} from '../components/DocumentPreviewModal.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { FormModal } from '../components/FormModal.tsx';
import { LoadingState } from '../components/LoadingState.tsx';
import { RecordDocumentsPanel } from '../components/RecordDocumentsPanel.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import {
  APPLICANT_DOCUMENT_CATEGORIES,
  APPLICANT_DOCUMENT_TYPES,
  APPLICANT_STATUS_LABEL,
  APPLICATION_SOURCE_LABEL,
  WORKFLOW_ACTION_LABEL,
  applicantStatusTextClass,
  buildApplicantDocumentChecklist,
  formatApplicantName,
  formatDateTime,
  formatShortDate,
  getApplicantInitials,
} from '../components/admissions/applicantUtils.ts';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

type ApplicantTab = 'overview' | 'workflow' | 'documents' | 'guardians' | 'activity';

type WorkflowModalAction =
  | 'START_REVIEW'
  | 'SCHEDULE_INTERVIEW'
  | 'RECOMMEND'
  | 'WAITLIST'
  | 'APPROVE'
  | 'REJECT'
  | 'WITHDRAW'
  | 'REOPEN'
  | 'ADD_NOTE';

interface ActivityItem {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown>;
  actorEmail: string | null;
  actorName: string | null;
  createdAt: string;
}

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

const ACTION_DIALOG_META: Record<
  WorkflowModalAction,
  { title: string; subtitle: string; submitLabel: string; danger?: boolean; placeholder: string }
> = {
  START_REVIEW: {
    title: 'Start Application Review',
    subtitle: 'Move this applicant into active review so reviewers can assess readiness.',
    submitLabel: 'Start review',
    placeholder: 'Optional intake notes or missing documents to check…',
  },
  SCHEDULE_INTERVIEW: {
    title: 'Schedule Interview / Assessment',
    subtitle: 'Set a date and location for the applicant assessment.',
    submitLabel: 'Schedule interview',
    placeholder: 'Optional notes for the parent or reviewer…',
  },
  RECOMMEND: {
    title: 'Recommend for Approval',
    subtitle: 'Record your recommendation for an approver to make the final decision.',
    submitLabel: 'Record recommendation',
    placeholder: 'Summary of assessment or slot readiness…',
  },
  WAITLIST: {
    title: 'Place on Waitlist',
    subtitle: 'Keep this application active while waiting for an available slot.',
    submitLabel: 'Move to waitlist',
    placeholder: 'Reason for waitlisting or expected availability window…',
  },
  APPROVE: {
    title: 'Approve Application Slot',
    subtitle: 'Approve this applicant for enrollment at the target branch.',
    submitLabel: 'Approve slot',
    placeholder: 'Optional approval remarks or offer conditions…',
  },
  REJECT: {
    title: 'Reject Application',
    subtitle: 'Close this application as rejected. You can reopen it later if needed.',
    submitLabel: 'Reject application',
    danger: true,
    placeholder: 'Reason for rejection…',
  },
  WITHDRAW: {
    title: 'Withdraw Application',
    subtitle: 'Mark this application as withdrawn by the family or school.',
    submitLabel: 'Withdraw application',
    danger: true,
    placeholder: 'Reason for withdrawal…',
  },
  REOPEN: {
    title: 'Reopen Application',
    subtitle: 'Return this application to review so it can be reconsidered.',
    submitLabel: 'Reopen application',
    placeholder: 'Reason for reopening…',
  },
  ADD_NOTE: {
    title: 'Add Reviewer Note',
    subtitle: 'Append a timestamped note to this applicant’s workflow log.',
    submitLabel: 'Save note',
    placeholder: 'Enter reviewer notes, call summary, or document check…',
  },
};

const ACTIVITY_LABELS: Record<string, string> = {
  'application.created': 'Application submitted',
  'application.updated': 'Applicant profile updated',
  'application.started_review': 'Review started',
  'application.scheduled_interview': 'Interview scheduled',
  'application.recommended': 'Recommended for approval',
  'application.waitlisted': 'Placed on waitlist',
  'application.approved': 'Slot approved',
  'application.rejected': 'Application rejected',
  'application.withdrawn': 'Application withdrawn',
  'application.reopened': 'Application reopened',
  'application.note_added': 'Reviewer note added',
  'application.branch_reassigned': 'Target branch reassigned',
  'application.enrolled': 'Enrolled as student',
  'application.guardian_added': 'Guardian added',
  'application.guardian_removed': 'Guardian removed',
  'applicant.created': 'Application submitted',
  'applicant.updated': 'Applicant profile updated',
  'applicant.document_added': 'Document attached',
  'applicant.document_removed': 'Document removed',
  'applicant.guardian_added': 'Guardian added',
  'applicant.guardian_removed': 'Guardian removed',
  'applicant.branch_reassigned': 'Target branch reassigned',
  'applicant.enrolled': 'Enrolled as student',
  'user.role_transitioned': 'Account role changed (User → Student)',
};

const PIPELINE_STEPS: Array<{ status: ApplicantStatus; label: string }> = [
  { status: 'SUBMITTED', label: 'Submitted' },
  { status: 'UNDER_REVIEW', label: 'Under Review' },
  { status: 'INTERVIEW_SCHEDULED', label: 'Interview' },
  { status: 'APPROVED', label: 'Approved' },
  { status: 'ENROLLED', label: 'Enrolled' },
];

function getPipelineIndex(status: ApplicantStatus): number {
  if (status === 'SUBMITTED') return 0;
  if (status === 'UNDER_REVIEW' || status === 'WAITLISTED') return 1;
  if (status === 'INTERVIEW_SCHEDULED') return 2;
  if (status === 'APPROVED') return 3;
  if (status === 'ENROLLED') return 4;
  return -1;
}

export function ApplicantDetailPage({ applicantId }: { applicantId: string }) {
  const { user, activeContext, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [applicant, setApplicant] = useState<ApplicantWithDetails | null>(null);
  const [workflow, setWorkflow] = useState<ApplicantWorkflowEvent[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [activityLoading, setActivityLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ApplicantTab>('overview');

  // Edit profile modal
  const [editOpen, setEditOpen] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editForm, setEditForm] = useState({
    firstName: '',
    middleName: '',
    lastName: '',
    dateOfBirth: '',
    gender: 'FEMALE' as Gender,
    targetGradeLevel: '',
    preferredStream: '',
    alternateCampusId: '',
    previousSchool: '',
    nationalNemisUpi: '',
    medicalNotes: '',
  });

  // Workflow modal
  const [workflowAction, setWorkflowAction] = useState<WorkflowModalAction | null>(null);
  const [workflowComment, setWorkflowComment] = useState('');
  const [interviewDate, setInterviewDate] = useState('');
  const [interviewLocation, setInterviewLocation] = useState('');
  const [submittingWorkflow, setSubmittingWorkflow] = useState(false);

  // Reassign branch modal
  const [reassignOpen, setReassignOpen] = useState(false);
  const [reassignCampusId, setReassignCampusId] = useState('');
  const [reassignReason, setReassignReason] = useState('');
  const [reassigning, setReassigning] = useState(false);

  // Add guardian modal
  const [guardianOpen, setGuardianOpen] = useState(false);
  const [addingGuardian, setAddingGuardian] = useState(false);
  const [guardianForm, setGuardianForm] = useState({
    fullName: '',
    phone: '',
    email: '',
    occupation: '',
    relationship: 'MOTHER' as GuardianRelationship,
    isPrimary: true,
    isEmergencyContact: true,
  });
  const [removingGuardianId, setRemovingGuardianId] = useState<string | null>(null);
  const [deletingGuardian, setDeletingGuardian] = useState(false);

  // Document preview
  const [previewDoc, setPreviewDoc] = useState<DocumentPreviewItem | null>(null);

  // Enroll modal
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [enrollForm, setEnrollForm] = useState({
    admissionNumber: '',
    campusId: '',
    gradeLevel: '',
    stream: 'East',
    admissionDate: new Date().toISOString().slice(0, 10),
  });

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const canReview = isPlatformAdmin || hasPermission('application.review');
  const canApprove = isPlatformAdmin || hasPermission('application.approve');
  const canEnroll = isPlatformAdmin || hasPermission('application.enroll');

  const isMultiCampus = applicant?.operatingModel === 'MULTI_CAMPUS';
  const isEnrolled = applicant?.status === 'ENROLLED';
  const isTerminal =
    applicant?.status === 'ENROLLED' ||
    applicant?.status === 'REJECTED' ||
    applicant?.status === 'WITHDRAWN';

  const loadApplicant = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        applicant: ApplicantWithDetails;
        workflow: ApplicantWorkflowEvent[];
      }>(`/applicants/${encodeURIComponent(applicantId)}`);
      setApplicant(res.applicant);
      setWorkflow(res.workflow);
      try {
        const campusRes = await apiFetch<{ campuses: CampusRecord[] }>(
          `/schools/${encodeURIComponent(res.applicant.schoolId)}/campuses`
        );
        setCampuses(campusRes.campuses ?? []);
      } catch {
        setCampuses([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load applicant.');
    } finally {
      setLoading(false);
    }
  }, [applicantId]);

  const loadActivity = useCallback(async () => {
    setActivityLoading(true);
    try {
      const res = await apiFetch<{ items: ActivityItem[] }>(
        `/applicants/${encodeURIComponent(applicantId)}/activity`
      );
      setActivity(res.items ?? []);
    } catch {
      setActivity([]);
    } finally {
      setActivityLoading(false);
    }
  }, [applicantId]);

  useEffect(() => {
    void loadApplicant();
  }, [loadApplicant]);

  useEffect(() => {
    if (activeTab === 'activity') {
      void loadActivity();
    }
  }, [activeTab, loadActivity]);

  const openEditModal = () => {
    if (!applicant) return;
    setEditForm({
      firstName: applicant.firstName,
      middleName: applicant.middleName ?? '',
      lastName: applicant.lastName,
      dateOfBirth: applicant.dateOfBirth,
      gender: applicant.gender,
      targetGradeLevel: applicant.targetGradeLevel,
      preferredStream: applicant.preferredStream ?? '',
      alternateCampusId: applicant.alternateCampusId ?? '',
      previousSchool: applicant.previousSchool ?? '',
      nationalNemisUpi: applicant.nationalNemisUpi ?? '',
      medicalNotes: applicant.medicalNotes ?? '',
    });
    setEditOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!applicant) return;
    setSavingEdit(true);
    try {
      const res = await apiFetch<{ applicant: ApplicantWithDetails }>(
        `/applicants/${encodeURIComponent(applicant.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            firstName: editForm.firstName.trim(),
            middleName: editForm.middleName.trim() || null,
            lastName: editForm.lastName.trim(),
            dateOfBirth: editForm.dateOfBirth,
            gender: editForm.gender,
            targetGradeLevel: editForm.targetGradeLevel.trim(),
            preferredStream: editForm.preferredStream.trim() || null,
            alternateCampusId: isMultiCampus ? editForm.alternateCampusId || null : null,
            previousSchool: editForm.previousSchool.trim() || null,
            nationalNemisUpi: editForm.nationalNemisUpi.trim() || null,
            medicalNotes: editForm.medicalNotes.trim() || null,
          }),
        }
      );
      setApplicant(res.applicant);
      setEditOpen(false);
      notify('success', 'Applicant details updated.');
      if (activeTab === 'activity') void loadActivity();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update applicant.');
    } finally {
      setSavingEdit(false);
    }
  };

  const openWorkflowModal = (action: WorkflowModalAction) => {
    setWorkflowAction(action);
    setWorkflowComment('');
    setInterviewDate(applicant?.interviewDate?.slice(0, 10) ?? '');
    setInterviewLocation(applicant?.interviewLocation ?? '');
  };

  const handleSubmitWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!applicant || !workflowAction) return;
    if (workflowAction === 'ADD_NOTE' && !workflowComment.trim()) {
      notify('error', 'Enter a note before saving.');
      return;
    }
    setSubmittingWorkflow(true);
    try {
      const res = await apiFetch<{
        applicant: ApplicantWithDetails;
        workflow: ApplicantWorkflowEvent[];
      }>(`/applicants/${encodeURIComponent(applicant.id)}/transition`, {
        method: 'POST',
        body: JSON.stringify({
          action: workflowAction,
          comment: workflowComment.trim() || null,
          ...(workflowAction === 'SCHEDULE_INTERVIEW'
            ? {
                interviewDate: interviewDate || null,
                interviewLocation: interviewLocation.trim() || null,
              }
            : {}),
        }),
      });
      setApplicant(res.applicant);
      setWorkflow(res.workflow);
      setWorkflowAction(null);
      notify('success', ACTION_DIALOG_META[workflowAction].title + ' completed.');
      if (activeTab === 'activity') void loadActivity();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update workflow status.');
    } finally {
      setSubmittingWorkflow(false);
    }
  };

  const openReassignModal = () => {
    if (!applicant) return;
    const alternative = campuses.find((c) => c.id !== applicant.campusId);
    setReassignCampusId(alternative?.id ?? applicant.campusId);
    setReassignReason('');
    setReassignOpen(true);
  };

  const handleReassignBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!applicant) return;
    if (!reassignCampusId || reassignCampusId === applicant.campusId) {
      notify('error', 'Select a different branch.');
      return;
    }
    if (reassignReason.trim().length < 2) {
      notify('error', 'Please provide a reason for reassigning the branch.');
      return;
    }
    setReassigning(true);
    try {
      const res = await apiFetch<{
        applicant: ApplicantWithDetails;
        workflow: ApplicantWorkflowEvent[];
      }>(`/applicants/${encodeURIComponent(applicant.id)}/reassign-branch`, {
        method: 'POST',
        body: JSON.stringify({
          campusId: reassignCampusId,
          reason: reassignReason.trim(),
        }),
      });
      setApplicant(res.applicant);
      setWorkflow(res.workflow);
      setReassignOpen(false);
      notify('success', 'Target branch reassigned.');
      if (activeTab === 'activity') void loadActivity();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to reassign branch.');
    } finally {
      setReassigning(false);
    }
  };

  const handleAddGuardian = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!applicant) return;
    setAddingGuardian(true);
    try {
      const res = await apiFetch<{ applicant: ApplicantWithDetails }>(
        `/applicants/${encodeURIComponent(applicant.id)}/guardians`,
        {
          method: 'POST',
          body: JSON.stringify({
            fullName: guardianForm.fullName.trim(),
            phone: guardianForm.phone.trim(),
            email: guardianForm.email.trim() || '',
            occupation: guardianForm.occupation.trim() || null,
            relationship: guardianForm.relationship,
            isPrimary: guardianForm.isPrimary,
            isEmergencyContact: guardianForm.isEmergencyContact,
          }),
        }
      );
      setApplicant(res.applicant);
      setGuardianOpen(false);
      setGuardianForm({
        fullName: '',
        phone: '',
        email: '',
        occupation: '',
        relationship: 'MOTHER',
        isPrimary: false,
        isEmergencyContact: true,
      });
      notify('success', 'Guardian added to application.');
      if (activeTab === 'activity') void loadActivity();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to add guardian.');
    } finally {
      setAddingGuardian(false);
    }
  };

  const handleRemoveGuardian = async () => {
    if (!applicant || !removingGuardianId) return;
    setDeletingGuardian(true);
    try {
      const res = await apiFetch<{ applicant: ApplicantWithDetails }>(
        `/applicants/${encodeURIComponent(applicant.id)}/guardians/${encodeURIComponent(removingGuardianId)}`,
        { method: 'DELETE' }
      );
      setApplicant(res.applicant);
      setRemovingGuardianId(null);
      notify('success', 'Guardian removed from application.');
      if (activeTab === 'activity') void loadActivity();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to remove guardian.');
    } finally {
      setDeletingGuardian(false);
    }
  };

  const openEnrollModal = () => {
    if (!applicant) return;
    const year = new Date().getFullYear();
    const suffix = applicant.applicationNumber.split('-').pop() ?? '001';
    setEnrollForm({
      admissionNumber: `ADM-${year}-${suffix}`,
      campusId: applicant.campusId,
      gradeLevel: applicant.targetGradeLevel,
      stream: applicant.preferredStream || 'East',
      admissionDate: new Date().toISOString().slice(0, 10),
    });
    setEnrollOpen(true);
  };

  const handleUploadDocument = async (payload: {
    type: string;
    name: string;
    mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
    sizeBytes: number;
    dataUrl: string;
  }) => {
    if (!applicant) return;
    const res = await apiFetch<{ applicant: ApplicantWithDetails }>(
      `/applicants/${encodeURIComponent(applicant.id)}/documents`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    setApplicant(res.applicant);
    if (activeTab === 'activity') void loadActivity();
  };

  const handleDeleteDocument = async (documentId: string) => {
    if (!applicant) return;
    const res = await apiFetch<{ applicant: ApplicantWithDetails }>(
      `/applicants/${encodeURIComponent(applicant.id)}/documents/${encodeURIComponent(documentId)}`,
      { method: 'DELETE' }
    );
    setApplicant(res.applicant);
    if (activeTab === 'activity') void loadActivity();
  };

  const handleEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!applicant) return;
    setEnrolling(true);
    try {
      const res = await apiFetch<{
        student: { id: string; admissionNumber: string };
        roleTransitioned?: { userId: string; fromRole: string; toRole: string } | null;
      }>(`/applicants/${encodeURIComponent(applicant.id)}/enroll`, {
        method: 'POST',
        body: JSON.stringify({
          admissionNumber: enrollForm.admissionNumber.trim().toUpperCase(),
          campusId: isMultiCampus ? enrollForm.campusId || applicant.campusId : applicant.campusId,
          gradeLevel: enrollForm.gradeLevel.trim(),
          stream: enrollForm.stream.trim(),
          admissionDate: enrollForm.admissionDate || undefined,
        }),
      });
      setEnrollOpen(false);
      notify(
        'success',
        res.roleTransitioned
          ? `Enrolled as student ${res.student.admissionNumber}. Account role updated from User to Student.`
          : `Enrolled as student ${res.student.admissionNumber}.`
      );
      navigate(`/app/students/${encodeURIComponent(res.student.id)}`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to enroll applicant.');
    } finally {
      setEnrolling(false);
    }
  };

  const primaryGuardian = useMemo(
    () => applicant?.guardians.find((g) => g.isPrimary) ?? applicant?.guardians[0] ?? null,
    [applicant]
  );

  if (loading) {
    return (
      <AppShell title="Applicant Details" flushTop>
        <div className="p-6">
          <LoadingState label="Loading applicant profile…" />
        </div>
      </AppShell>
    );
  }

  if (error || !applicant) {
    return (
      <AppShell title="Applicant Details">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Applicant unavailable
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            {error ?? 'We could not find this application inside your current access scope.'}
          </p>
          <button
            type="button"
            onClick={() => navigate('/app/applicants')}
            className="mt-5 inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Applicants
          </button>
        </div>
      </AppShell>
    );
  }

  const fullName = formatApplicantName(applicant);
  const pipelineIndex = getPipelineIndex(applicant.status);
  const tabs: Array<{
    id: ApplicantTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'overview', label: 'Overview', icon: FileText },
    { id: 'workflow', label: 'Approval Workflow', icon: ClipboardCheck, count: workflow.length },
    {
      id: 'documents',
      label: 'Documents',
      icon: FileText,
      count: applicant.documents?.length ?? 0,
    },
    {
      id: 'guardians',
      label: 'Parent / Guardian',
      icon: Users,
      count: applicant.guardians.length,
    },
    { id: 'activity', label: 'Activity', icon: ActivityIcon },
  ];

  return (
    <AppShell
      title="Applicant Details"
      breadcrumb={activeContext?.schoolName ?? applicant.schoolName ?? undefined}
      flushTop
    >
      <div className="space-y-6">
        {/* Emerald Hero Banner & Metadata Grid */}
        <section className="rounded-b-xl sm:rounded-xl border-b sm:border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229] px-5 sm:px-6 py-5">
            <div className="flex items-center gap-2 text-xs text-emerald-100/90 mb-4">
              <button
                type="button"
                onClick={() => navigate('/app/applicants')}
                className="inline-flex items-center gap-1 hover:text-white transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Applicants
              </button>
              <span aria-hidden="true">/</span>
              <span className="truncate text-white font-medium">{fullName}</span>
            </div>

            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-14 h-14 rounded-xl bg-white/95 dark:bg-slate-900 ring-1 ring-white/25 flex items-center justify-center shrink-0">
                  <span className="font-display text-lg font-bold text-[#1B6E1B] dark:text-[#4ade80]">
                    {getApplicantInitials(fullName)}
                  </span>
                </div>
                <div className="min-w-0">
                  <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white truncate">
                    {fullName}
                  </h1>
                  <p className="mt-1 text-xs sm:text-sm text-emerald-100/90 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-mono tabular-nums">{applicant.applicationNumber}</span>
                    <span aria-hidden="true">·</span>
                    <span>{applicant.targetGradeLevel}</span>
                    <span aria-hidden="true">·</span>
                    <span>{applicant.campusName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-white">
                      {APPLICANT_STATUS_LABEL[applicant.status]}
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {applicant.status === 'ENROLLED' && applicant.convertedStudentId && (
                  <button
                    type="button"
                    onClick={() =>
                      navigate(`/app/students/${encodeURIComponent(applicant.convertedStudentId!)}`)
                    }
                    className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-white text-[#1B6E1B] hover:bg-emerald-50 text-xs font-semibold transition-colors"
                  >
                    <GraduationCap className="w-3.5 h-3.5" />
                    View Enrolled Student
                  </button>
                )}

                {applicant.status === 'APPROVED' && canEnroll && (
                  <button
                    type="button"
                    onClick={openEnrollModal}
                    className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-white text-[#1B6E1B] hover:bg-emerald-50 text-xs font-semibold transition-colors"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Enroll Student
                  </button>
                )}

                {applicant.status === 'SUBMITTED' && canReview && (
                  <button
                    type="button"
                    onClick={() => openWorkflowModal('START_REVIEW')}
                    className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-white text-[#1B6E1B] hover:bg-emerald-50 text-xs font-semibold transition-colors"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    Start Review
                  </button>
                )}

                {(applicant.status === 'UNDER_REVIEW' ||
                  applicant.status === 'WAITLISTED' ||
                  applicant.status === 'INTERVIEW_SCHEDULED') &&
                  canReview && (
                    <button
                      type="button"
                      onClick={() => openWorkflowModal('SCHEDULE_INTERVIEW')}
                      className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 text-xs font-medium text-white transition-colors"
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      {applicant.status === 'INTERVIEW_SCHEDULED'
                        ? 'Reschedule Interview'
                        : 'Schedule Interview'}
                    </button>
                  )}

                {(applicant.status === 'UNDER_REVIEW' ||
                  applicant.status === 'INTERVIEW_SCHEDULED') &&
                  canReview &&
                  !canApprove && (
                    <button
                      type="button"
                      onClick={() => openWorkflowModal('RECOMMEND')}
                      className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-white text-[#1B6E1B] hover:bg-emerald-50 text-xs font-semibold transition-colors"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      Recommend
                    </button>
                  )}

                {(applicant.status === 'UNDER_REVIEW' ||
                  applicant.status === 'INTERVIEW_SCHEDULED' ||
                  applicant.status === 'WAITLISTED') &&
                  canApprove && (
                    <button
                      type="button"
                      onClick={() => openWorkflowModal('APPROVE')}
                      className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-white text-[#1B6E1B] hover:bg-emerald-50 text-xs font-semibold transition-colors"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Approve Slot
                    </button>
                  )}

                {(applicant.status === 'SUBMITTED' ||
                  applicant.status === 'UNDER_REVIEW' ||
                  applicant.status === 'INTERVIEW_SCHEDULED') &&
                  canReview && (
                    <button
                      type="button"
                      onClick={() => openWorkflowModal('WAITLIST')}
                      className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 text-xs font-medium text-white transition-colors"
                    >
                      Waitlist
                    </button>
                  )}

                {!isTerminal && canApprove && (
                  <button
                    type="button"
                    onClick={() => openWorkflowModal('REJECT')}
                    className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 hover:bg-red-600/80 text-xs font-medium text-white transition-colors"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Reject
                  </button>
                )}

                {(applicant.status === 'REJECTED' || applicant.status === 'WITHDRAWN') &&
                  canApprove && (
                    <button
                      type="button"
                      onClick={() => openWorkflowModal('REOPEN')}
                      className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-white text-[#1B6E1B] hover:bg-emerald-50 text-xs font-semibold transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reopen
                    </button>
                  )}

                {isMultiCampus && !isEnrolled && canApprove && campuses.length > 1 && (
                  <button
                    type="button"
                    onClick={openReassignModal}
                    className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 text-xs font-medium text-white transition-colors"
                  >
                    <GitBranch className="w-3.5 h-3.5" />
                    Reassign Branch
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* 4×2 Metadata Grid */}
          <dl className="grid grid-cols-2 lg:grid-cols-4 divide-x divide-y divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800 text-xs">
            <div className="px-5 py-3.5">
              <dt className="text-slate-500 dark:text-slate-400">Application #</dt>
              <dd className="mt-1 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {applicant.applicationNumber}
              </dd>
            </div>
            <div className="px-5 py-3.5">
              <dt className="text-slate-500 dark:text-slate-400">
                {isMultiCampus ? 'Target Branch' : 'School'}
              </dt>
              <dd className="mt-1 font-medium text-slate-900 dark:text-slate-100 truncate">
                {isMultiCampus ? applicant.campusName : applicant.schoolName}
              </dd>
            </div>
            <div className="px-5 py-3.5">
              <dt className="text-slate-500 dark:text-slate-400">
                {isMultiCampus ? 'Alternate Branch' : 'Operating Model'}
              </dt>
              <dd className="mt-1 font-medium text-slate-900 dark:text-slate-100 truncate">
                {isMultiCampus
                  ? applicant.alternateCampusName ?? 'None selected'
                  : 'Standalone School'}
              </dd>
            </div>
            <div className="px-5 py-3.5">
              <dt className="text-slate-500 dark:text-slate-400">Target Grade & Stream</dt>
              <dd className="mt-1 font-medium text-slate-900 dark:text-slate-100 truncate">
                {applicant.targetGradeLevel}
                {applicant.preferredStream ? ` · ${applicant.preferredStream}` : ''}
              </dd>
            </div>
            <div className="px-5 py-3.5">
              <dt className="text-slate-500 dark:text-slate-400">Source</dt>
              <dd className="mt-1 font-medium text-slate-900 dark:text-slate-100">
                {APPLICATION_SOURCE_LABEL[applicant.source]}
              </dd>
            </div>
            <div className="px-5 py-3.5">
              <dt className="text-slate-500 dark:text-slate-400">Submitted</dt>
              <dd className="mt-1 font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatShortDate(applicant.createdAt)}
              </dd>
            </div>
            <div className="px-5 py-3.5">
              <dt className="text-slate-500 dark:text-slate-400">Primary Guardian</dt>
              <dd className="mt-1 font-medium text-slate-900 dark:text-slate-100 truncate">
                {primaryGuardian ? primaryGuardian.fullName : 'Not provided'}
              </dd>
            </div>
            <div className="px-5 py-3.5">
              <dt className="text-slate-500 dark:text-slate-400">Status</dt>
              <dd className={`mt-1 ${applicantStatusTextClass(applicant.status)}`}>
                {APPLICANT_STATUS_LABEL[applicant.status]}
              </dd>
            </div>
          </dl>

          {/* Embedded Tabs */}
          <div
            role="tablist"
            aria-label="Applicant detail tabs"
            className="px-4 sm:px-6 flex items-center gap-1 overflow-x-auto bg-white dark:bg-slate-900"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative px-3.5 py-3.5 text-xs sm:text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap border-b-2 transition-colors ${
                    active
                      ? 'border-[#228B22] text-[#1B6E1B] dark:text-[#4ade80]'
                      : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{tab.label}</span>
                  {typeof tab.count === 'number' && (
                    <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* TAB: Overview */}
        {activeTab === 'overview' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              {/* Applicant Information */}
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Applicant Details
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Biodata, academic placement request, and background information
                    </p>
                  </div>
                  {canReview && !isEnrolled && (
                    <button
                      type="button"
                      onClick={openEditModal}
                      className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit
                    </button>
                  )}
                </div>
                <dl className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:gap-x-6 sm:gap-y-4 sm:p-5 text-xs">
                  <div className="px-5 py-3 sm:p-0">
                    <dt className="text-slate-500 dark:text-slate-400">Full Name</dt>
                    <dd className="mt-1 font-medium text-slate-900 dark:text-slate-100">
                      {fullName}
                    </dd>
                  </div>
                  <div className="px-5 py-3 sm:p-0">
                    <dt className="text-slate-500 dark:text-slate-400">Gender</dt>
                    <dd className="mt-1 font-medium text-slate-900 dark:text-slate-100">
                      {GENDER_LABEL[applicant.gender]}
                    </dd>
                  </div>
                  <div className="px-5 py-3 sm:p-0">
                    <dt className="text-slate-500 dark:text-slate-400">Date of Birth</dt>
                    <dd className="mt-1 font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatShortDate(applicant.dateOfBirth)}
                    </dd>
                  </div>
                  <div className="px-5 py-3 sm:p-0">
                    <dt className="text-slate-500 dark:text-slate-400">NEMIS / UPI</dt>
                    <dd className="mt-1 font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {applicant.nationalNemisUpi || '—'}
                    </dd>
                  </div>
                  <div className="px-5 py-3 sm:p-0">
                    <dt className="text-slate-500 dark:text-slate-400">Previous School</dt>
                    <dd className="mt-1 text-slate-900 dark:text-slate-100">
                      {applicant.previousSchool || '—'}
                    </dd>
                  </div>
                  <div className="px-5 py-3 sm:p-0">
                    <dt className="text-slate-500 dark:text-slate-400">Preferred Stream</dt>
                    <dd className="mt-1 text-slate-900 dark:text-slate-100">
                      {applicant.preferredStream || 'Any available stream'}
                    </dd>
                  </div>
                  {applicant.medicalNotes && (
                    <div className="px-5 py-3 sm:p-0 sm:col-span-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                      <dt className="text-slate-500 dark:text-slate-400">
                        Medical / Support Notes
                      </dt>
                      <dd className="mt-1 text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                        {applicant.medicalNotes}
                      </dd>
                    </div>
                  )}
                </dl>
              </section>

              {/* Interview Card if scheduled */}
              {applicant.interviewDate && (
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className="w-9 h-9 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-400 flex items-center justify-center shrink-0">
                        <Calendar className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Scheduled Interview / Assessment
                        </h3>
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                          {formatShortDate(applicant.interviewDate)}
                          {applicant.interviewLocation ? ` · ${applicant.interviewLocation}` : ''}
                        </p>
                      </div>
                    </div>
                    {canReview && !isTerminal && (
                      <button
                        type="button"
                        onClick={() => openWorkflowModal('SCHEDULE_INTERVIEW')}
                        className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                      >
                        Reschedule
                      </button>
                    )}
                  </div>
                </section>
              )}

              {/* Decision Summary Card */}
              {applicant.decidedAt && (
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Latest Decision
                  </h3>
                  <dl className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Decision Date</dt>
                      <dd className="mt-0.5 font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {formatDateTime(applicant.decidedAt)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Decided By</dt>
                      <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                        {applicant.reviewedByName ?? 'Reviewer'}
                      </dd>
                    </div>
                    {applicant.decisionReason && (
                      <div className="sm:col-span-2">
                        <dt className="text-slate-500 dark:text-slate-400">Remarks</dt>
                        <dd className="mt-0.5 text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                          {applicant.decisionReason}
                        </dd>
                      </div>
                    )}
                  </dl>
                </section>
              )}
            </div>

            {/* Right Rail: Record Summary & Quick Actions */}
            <div className="space-y-6">
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Record Summary
                  </h3>
                </div>
                <dl className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  <div className="px-5 py-3 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">School</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 text-right truncate">
                      {applicant.schoolName}
                    </dd>
                  </div>
                  <div className="px-5 py-3 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">Model</dt>
                    <dd className="text-slate-700 dark:text-slate-300 text-right">
                      {isMultiCampus ? 'Multi-Branch' : 'Standalone'}
                    </dd>
                  </div>
                  {isMultiCampus && (
                    <div className="px-5 py-3 flex items-center justify-between gap-3">
                      <dt className="text-slate-500 dark:text-slate-400">Branch</dt>
                      <dd className="text-slate-700 dark:text-slate-300 text-right truncate">
                        {applicant.campusName}
                      </dd>
                    </div>
                  )}
                  <div className="px-5 py-3 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">Submitted</dt>
                    <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300 text-right">
                      {formatDateTime(applicant.createdAt)}
                    </dd>
                  </div>
                  <div className="px-5 py-3 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">Updated</dt>
                    <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300 text-right">
                      {formatDateTime(applicant.updatedAt)}
                    </dd>
                  </div>
                  {applicant.convertedStudentId && (
                    <div className="px-5 py-3 flex items-center justify-between gap-3">
                      <dt className="text-slate-500 dark:text-slate-400">Student Record</dt>
                      <dd>
                        <button
                          type="button"
                          onClick={() =>
                            navigate(
                              `/app/students/${encodeURIComponent(applicant.convertedStudentId!)}`
                            )
                          }
                          className="inline-flex items-center gap-1 font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                        >
                          Open Student
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </dd>
                    </div>
                  )}
                </dl>
              </section>

              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Quick Actions
                  </h3>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {canReview && (
                    <button
                      type="button"
                      onClick={() => openWorkflowModal('ADD_NOTE')}
                      className="w-full px-5 py-3 flex items-center justify-between gap-2 text-left text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <span>Add reviewer note</span>
                      <MessageSquarePlus className="w-3.5 h-3.5 text-slate-400" />
                    </button>
                  )}
                  {!isTerminal && canApprove && (
                    <button
                      type="button"
                      onClick={() => openWorkflowModal('WITHDRAW')}
                      className="w-full px-5 py-3 flex items-center justify-between gap-2 text-left text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <span>Withdraw application</span>
                      <XCircle className="w-3.5 h-3.5 text-slate-400" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTab('workflow')}
                    className="w-full px-5 py-3 flex items-center justify-between gap-2 text-left text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <span>View full approval timeline</span>
                    <ClipboardCheck className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/app/applicants')}
                    className="w-full px-5 py-3 flex items-center justify-between gap-2 text-left text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <span>Back to Applicants list</span>
                    <Building2 className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                </div>
              </section>
            </div>
          </div>
        )}

        {/* TAB: Approval Workflow */}
        {activeTab === 'workflow' && (
          <div className="space-y-6">
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Approval Progress
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Current stage:{' '}
                    <span className={applicantStatusTextClass(applicant.status)}>
                      {APPLICANT_STATUS_LABEL[applicant.status]}
                    </span>
                  </p>
                </div>
                {canReview && (
                  <button
                    type="button"
                    onClick={() => openWorkflowModal('ADD_NOTE')}
                    className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    <MessageSquarePlus className="w-3.5 h-3.5" />
                    Add Reviewer Note
                  </button>
                )}
              </div>

              <ol className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {PIPELINE_STEPS.map((step, idx) => {
                  const completed = pipelineIndex >= idx;
                  const isCurrent =
                    (step.status === applicant.status) ||
                    (applicant.status === 'WAITLISTED' && step.status === 'UNDER_REVIEW');
                  return (
                    <li
                      key={step.status}
                      className={`rounded-lg border px-3.5 py-3 text-xs transition-colors ${
                        isCurrent
                          ? 'border-[#228B22] bg-[#228B22]/5 dark:bg-[#228B22]/15 text-[#1B6E1B] dark:text-[#4ade80]'
                          : completed
                            ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-300'
                            : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-medium">
                        <span
                          className={`w-5 h-5 rounded-full text-[11px] font-mono inline-flex items-center justify-center shrink-0 ${
                            completed
                              ? 'bg-[#228B22] text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <span className="truncate">{step.label}</span>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>

            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Workflow History
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Append-only log of reviews, branch changes, notes, and approval decisions
                </p>
              </div>
              {workflow.length === 0 ? (
                <p className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No workflow events recorded yet.
                </p>
              ) : (
                <ol className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {workflow.map((evt) => (
                    <li key={evt.id} className="px-5 py-4 flex items-start gap-3.5 text-xs">
                      <div className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center shrink-0 mt-0.5">
                        <ClipboardCheck className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-medium text-slate-900 dark:text-slate-100">
                            {WORKFLOW_ACTION_LABEL[evt.action] ?? evt.action}
                          </p>
                          <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                            {formatDateTime(evt.createdAt)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                          {evt.fromStatus
                            ? `${APPLICANT_STATUS_LABEL[evt.fromStatus]} → ${APPLICANT_STATUS_LABEL[evt.toStatus]}`
                            : APPLICANT_STATUS_LABEL[evt.toStatus]}
                          {evt.actorName ? ` · by ${evt.actorName}` : ''}
                        </p>
                        {evt.comment && (
                          <p className="mt-1.5 text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                            {evt.comment}
                          </p>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        )}

        {/* TAB: Parent / Guardian */}
        {activeTab === 'guardians' && (
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Parent & Guardian Contacts
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Automatically carried over to the student profile upon enrollment
                </p>
              </div>
              {canReview && !isEnrolled && (
                <button
                  type="button"
                  onClick={() => setGuardianOpen(true)}
                  className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Guardian
                </button>
              )}
            </div>

            {applicant.guardians.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <Users className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  No guardians recorded yet
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Add at least one parent or guardian contact before approving enrollment.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {applicant.guardians.map((g) => (
                  <div
                    key={g.id}
                    className="px-5 py-4 flex flex-wrap items-start justify-between gap-4 text-xs"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {g.fullName}
                        <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                          {RELATIONSHIP_LABEL[g.relationship]}
                          {g.isPrimary ? ' · Primary' : ''}
                          {g.isEmergencyContact ? ' · Emergency' : ''}
                        </span>
                      </p>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                          <Phone className="w-3.5 h-3.5 text-slate-400" />
                          {g.phone}
                        </span>
                        {g.email && (
                          <span className="inline-flex items-center gap-1.5">
                            <Mail className="w-3.5 h-3.5 text-slate-400" />
                            {g.email}
                          </span>
                        )}
                        {g.occupation && <span>Occupation: {g.occupation}</span>}
                      </div>
                    </div>
                    {canReview && !isEnrolled && (
                      <button
                        type="button"
                        onClick={() => setRemovingGuardianId(g.id)}
                        className="h-8 px-2.5 inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-red-600 hover:border-red-200 dark:hover:border-red-900 transition-colors"
                        aria-label={`Remove ${g.fullName}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB: Documents */}
        {activeTab === 'documents' && (
          <RecordDocumentsPanel
            title="Applicant Documents"
            subtitle="Supporting files uploaded with this application and transferred automatically to the student profile upon enrollment"
            documents={applicant.documents ?? []}
            typeOptions={APPLICANT_DOCUMENT_TYPES}
            categories={APPLICANT_DOCUMENT_CATEGORIES}
            checklist={buildApplicantDocumentChecklist(applicant)}
            checklistTitle="Admissions readiness"
            checklistSubtitle="Recommended verification documents before enrollment"
            emptyTitle="No application documents uploaded"
            emptyDescription="Upload birth certificate, passport photo, guardian ID, report cards, or health records for admissions review."
            maxDocuments={12}
            canManage={canReview && !isEnrolled}
            onPreview={setPreviewDoc}
            onUpload={handleUploadDocument}
            onDelete={handleDeleteDocument}
          />
        )}

        {/* TAB: Activity */}
        {activeTab === 'activity' && (
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Activity & Audit Trail
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Chronological history of updates, reviews, guardian changes, and enrollment
              </p>
            </div>
            {activityLoading ? (
              <div className="p-6">
                <LoadingState label="Loading activity…" />
              </div>
            ) : activity.length === 0 ? (
              <p className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No audit entries recorded for this application yet.
              </p>
            ) : (
              <ol className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {activity.map((item) => (
                  <li key={item.id} className="px-5 py-3.5 flex items-start justify-between gap-4 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        {ACTIVITY_LABELS[item.action] ?? item.action}
                      </p>
                      <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                        {item.actorName ?? item.actorEmail ?? 'System'}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                      {formatDateTime(item.createdAt)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}
      </div>

      {/* Modal: Edit Applicant Details */}
      <FormModal
        open={editOpen}
        title="Edit Applicant Details"
        subtitle="Update pre-enrollment biodata and placement preferences."
        onClose={() => setEditOpen(false)}
        busy={savingEdit}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSaveEdit} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <FormFieldLabel htmlFor="edit-first" label="First Name" required />
              <input
                id="edit-first"
                required
                value={editForm.firstName}
                onChange={(e) => setEditForm((p) => ({ ...p, firstName: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="edit-middle" label="Middle Name" optional />
              <input
                id="edit-middle"
                value={editForm.middleName}
                onChange={(e) => setEditForm((p) => ({ ...p, middleName: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="edit-last" label="Last Name" required />
              <input
                id="edit-last"
                required
                value={editForm.lastName}
                onChange={(e) => setEditForm((p) => ({ ...p, lastName: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="edit-dob" label="Date of Birth" required />
              <DatePicker
                id="edit-dob"
                value={editForm.dateOfBirth}
                onChange={(val) => setEditForm((p) => ({ ...p, dateOfBirth: val }))}
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="edit-gender" label="Gender" required />
              <select
                id="edit-gender"
                value={editForm.gender}
                onChange={(e) => setEditForm((p) => ({ ...p, gender: e.target.value as Gender }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="FEMALE">Female</option>
                <option value="MALE">Male</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
            <div>
              <FormFieldLabel htmlFor="edit-nemis" label="NEMIS / UPI" optional />
              <input
                id="edit-nemis"
                value={editForm.nationalNemisUpi}
                onChange={(e) => setEditForm((p) => ({ ...p, nationalNemisUpi: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="edit-grade" label="Target Grade" required />
              <input
                id="edit-grade"
                required
                value={editForm.targetGradeLevel}
                onChange={(e) => setEditForm((p) => ({ ...p, targetGradeLevel: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="edit-stream" label="Preferred Stream" optional />
              <input
                id="edit-stream"
                value={editForm.preferredStream}
                onChange={(e) => setEditForm((p) => ({ ...p, preferredStream: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="edit-prev-school" label="Previous School" optional />
              <input
                id="edit-prev-school"
                value={editForm.previousSchool}
                onChange={(e) => setEditForm((p) => ({ ...p, previousSchool: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            {isMultiCampus && (
              <div className="sm:col-span-3">
                <FormFieldLabel
                  htmlFor="edit-alt-campus"
                  label="Alternate Branch Preference"
                  optional
                />
                <select
                  id="edit-alt-campus"
                  value={editForm.alternateCampusId}
                  onChange={(e) => setEditForm((p) => ({ ...p, alternateCampusId: e.target.value }))}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="">None</option>
                  {campuses
                    .filter((c) => c.id !== applicant.campusId)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                </select>
              </div>
            )}
            <div className="sm:col-span-3">
              <FormFieldLabel htmlFor="edit-medical" label="Medical / Support Notes" optional />
              <textarea
                id="edit-medical"
                rows={3}
                value={editForm.medicalNotes}
                onChange={(e) => setEditForm((p) => ({ ...p, medicalNotes: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={savingEdit}
              onClick={() => setEditOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="px-4 py-2 text-sm font-semibold text-white rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] transition-colors disabled:opacity-60"
            >
              {savingEdit ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Modal: Workflow Transition / Note */}
      <FormModal
        open={Boolean(workflowAction)}
        title={workflowAction ? ACTION_DIALOG_META[workflowAction].title : ''}
        subtitle={workflowAction ? ACTION_DIALOG_META[workflowAction].subtitle : undefined}
        onClose={() => setWorkflowAction(null)}
        busy={submittingWorkflow}
      >
        <form onSubmit={handleSubmitWorkflow} className="space-y-4">
          {workflowAction === 'SCHEDULE_INTERVIEW' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FormFieldLabel htmlFor="wf-interview-date" label="Interview Date" required />
                <DatePicker
                  id="wf-interview-date"
                  value={interviewDate}
                  onChange={setInterviewDate}
                />
              </div>
              <div>
                <FormFieldLabel htmlFor="wf-interview-loc" label="Location / Room" optional />
                <input
                  id="wf-interview-loc"
                  placeholder="e.g. Admissions Office, Room 2"
                  value={interviewLocation}
                  onChange={(e) => setInterviewLocation(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          )}
          <div>
            <FormFieldLabel
              htmlFor="wf-comment"
              label={workflowAction === 'ADD_NOTE' ? 'Note' : 'Comment / Remarks'}
              required={workflowAction === 'ADD_NOTE'}
              optional={workflowAction !== 'ADD_NOTE'}
            />
            <textarea
              id="wf-comment"
              rows={4}
              required={workflowAction === 'ADD_NOTE'}
              placeholder={workflowAction ? ACTION_DIALOG_META[workflowAction].placeholder : ''}
              value={workflowComment}
              onChange={(e) => setWorkflowComment(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={submittingWorkflow}
              onClick={() => setWorkflowAction(null)}
              className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingWorkflow}
              className={`px-4 py-2 text-sm font-semibold text-white rounded-lg transition-colors disabled:opacity-60 ${
                workflowAction && ACTION_DIALOG_META[workflowAction].danger
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-[#228B22] hover:bg-[#1B6E1B]'
              }`}
            >
              {submittingWorkflow
                ? 'Saving…'
                : workflowAction
                  ? ACTION_DIALOG_META[workflowAction].submitLabel
                  : 'Submit'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Modal: Reassign Branch (Multi-campus only) */}
      <FormModal
        open={reassignOpen}
        title="Reassign Target Branch"
        subtitle={`Currently assigned to ${applicant.campusName}.`}
        onClose={() => setReassignOpen(false)}
        busy={reassigning}
      >
        <form onSubmit={handleReassignBranch} className="space-y-4">
          <div>
            <FormFieldLabel htmlFor="reassign-campus" label="New Branch" required />
            <select
              id="reassign-campus"
              required
              value={reassignCampusId}
              onChange={(e) => setReassignCampusId(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            >
              {campuses
                .filter((c) => c.id !== applicant.campusId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code})
                  </option>
                ))}
            </select>
          </div>
          <div>
            <FormFieldLabel
              htmlFor="reassign-reason"
              label="Reason for Reassignment"
              required
            />
            <textarea
              id="reassign-reason"
              rows={3}
              required
              placeholder="e.g. Requested grade full at main branch; offered alternate slot"
              value={reassignReason}
              onChange={(e) => setReassignReason(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={reassigning}
              onClick={() => setReassignOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={reassigning}
              className="px-4 py-2 text-sm font-semibold text-white rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] transition-colors disabled:opacity-60"
            >
              {reassigning ? 'Reassigning…' : 'Reassign branch'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Modal: Add Guardian */}
      <FormModal
        open={guardianOpen}
        title="Add Parent / Guardian"
        subtitle="Guardian contacts carry over automatically when this applicant is enrolled."
        onClose={() => setGuardianOpen(false)}
        busy={addingGuardian}
      >
        <form onSubmit={handleAddGuardian} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <FormFieldLabel htmlFor="g-name" label="Full Name" required />
              <input
                id="g-name"
                required
                value={guardianForm.fullName}
                onChange={(e) => setGuardianForm((p) => ({ ...p, fullName: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="g-phone" label="Phone Number" required />
              <input
                id="g-phone"
                required
                placeholder="e.g. +254712345678"
                value={guardianForm.phone}
                onChange={(e) => setGuardianForm((p) => ({ ...p, phone: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="g-rel" label="Relationship" required />
              <select
                id="g-rel"
                value={guardianForm.relationship}
                onChange={(e) =>
                  setGuardianForm((p) => ({
                    ...p,
                    relationship: e.target.value as GuardianRelationship,
                  }))
                }
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="MOTHER">Mother</option>
                <option value="FATHER">Father</option>
                <option value="GUARDIAN">Guardian</option>
                <option value="SPONSOR">Sponsor</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
            <div>
              <FormFieldLabel htmlFor="g-email" label="Email Address" optional />
              <input
                id="g-email"
                type="email"
                value={guardianForm.email}
                onChange={(e) => setGuardianForm((p) => ({ ...p, email: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="g-occ" label="Occupation" optional />
              <input
                id="g-occ"
                value={guardianForm.occupation}
                onChange={(e) => setGuardianForm((p) => ({ ...p, occupation: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={guardianForm.isPrimary}
                onChange={(e) => setGuardianForm((p) => ({ ...p, isPrimary: e.target.checked }))}
              />
              Primary contact
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={guardianForm.isEmergencyContact}
                onChange={(e) =>
                  setGuardianForm((p) => ({ ...p, isEmergencyContact: e.target.checked }))
                }
              />
              Emergency contact
            </label>
          </div>
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={addingGuardian}
              onClick={() => setGuardianOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={addingGuardian}
              className="px-4 py-2 text-sm font-semibold text-white rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] transition-colors disabled:opacity-60"
            >
              {addingGuardian ? 'Adding…' : 'Add guardian'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Modal: Enroll Approved Applicant */}
      <FormModal
        open={enrollOpen}
        title="Enroll Applicant as Student"
        subtitle="Creates a permanent student record, carries over guardians, and marks this application as enrolled."
        onClose={() => setEnrollOpen(false)}
        busy={enrolling}
      >
        <form onSubmit={handleEnroll} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <FormFieldLabel htmlFor="enr-adm" label="Admission Number" required />
              <input
                id="enr-adm"
                required
                value={enrollForm.admissionNumber}
                onChange={(e) => setEnrollForm((p) => ({ ...p, admissionNumber: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono uppercase text-slate-900 dark:text-slate-100"
              />
            </div>
            {isMultiCampus && (
              <div className="sm:col-span-2">
                <FormFieldLabel htmlFor="enr-campus" label="Enrolling Branch" required />
                <select
                  id="enr-campus"
                  required
                  value={enrollForm.campusId}
                  onChange={(e) => setEnrollForm((p) => ({ ...p, campusId: e.target.value }))}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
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
              <FormFieldLabel htmlFor="enr-grade" label="Grade Level" required />
              <input
                id="enr-grade"
                required
                value={enrollForm.gradeLevel}
                onChange={(e) => setEnrollForm((p) => ({ ...p, gradeLevel: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="enr-stream" label="Stream" required />
              <input
                id="enr-stream"
                required
                value={enrollForm.stream}
                onChange={(e) => setEnrollForm((p) => ({ ...p, stream: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="sm:col-span-2">
              <FormFieldLabel htmlFor="enr-date" label="Admission Date" required />
              <DatePicker
                id="enr-date"
                value={enrollForm.admissionDate}
                onChange={(val) => setEnrollForm((p) => ({ ...p, admissionDate: val }))}
              />
            </div>
            {(applicant.applicantUserId || (applicant.documents?.length ?? 0) > 0) && (
              <div className="sm:col-span-2 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 px-3.5 py-2.5 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
                {applicant.applicantUserId && (
                  <p>
                    Linked account{' '}
                    <span className="font-medium">
                      {applicant.applicantUserEmail ?? applicant.applicantUserId}
                    </span>{' '}
                    will be promoted from <span className="font-semibold">User</span> to{' '}
                    <span className="font-semibold">Student</span> upon enrollment.
                  </p>
                )}
                {(applicant.documents?.length ?? 0) > 0 && (
                  <p className="font-mono tabular-nums text-[11px] text-emerald-800 dark:text-emerald-300">
                    {applicant.documents?.length} attached document
                    {applicant.documents?.length === 1 ? '' : 's'} will transfer to the student
                    record.
                  </p>
                )}
              </div>
            )}
          </div>
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={enrolling}
              onClick={() => setEnrollOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={enrolling}
              className="px-4 py-2 text-sm font-semibold text-white rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] transition-colors disabled:opacity-60"
            >
              {enrolling ? 'Enrolling…' : 'Confirm & enroll'}
            </button>
          </div>
        </form>
      </FormModal>

      <DocumentPreviewModal document={previewDoc} onClose={() => setPreviewDoc(null)} />

      {/* Confirm: Remove Guardian */}
      <ConfirmDialog
        open={Boolean(removingGuardianId)}
        title="Remove guardian contact?"
        description="This guardian will be removed from this application."
        confirmLabel="Remove guardian"
        destructive
        busy={deletingGuardian}
        onCancel={() => setRemovingGuardianId(null)}
        onConfirm={() => void handleRemoveGuardian()}
      />
    </AppShell>
  );
}
