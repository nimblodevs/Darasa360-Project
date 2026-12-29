import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity as ActivityIcon,
  ArrowLeft,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Edit3,
  ExternalLink,
  FileText,
  GitBranch,
  GraduationCap,
  Mail,
  MapPin,
  MessageSquarePlus,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type {
  ApplicantStatus,
  ApplicantWithDetails,
  ApplicantWorkflowEvent,
  BoardingPreference,
  CampusRecord,
  Gender,
  GuardianRelationship,
  IntakeTerm,
  InterviewFacilitatorOption,
  InterviewFacilitatorRef,
  MealPlanPreference,
} from '@shared/types.ts';
import { KENYA_COUNTIES, getSubCountiesForCounty } from '@shared/kenyaLocations.ts';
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
import { TimePicker, type TimePickerPreset } from '../components/TimePicker.tsx';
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
  formatInterviewDateTime,
  formatShortDate,
  getApplicantInitials,
} from '../components/admissions/applicantUtils.ts';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

const INTERVIEW_TIME_PRESETS: TimePickerPreset[] = [
  { label: '08:30', value: '08:30' },
  { label: '09:00', value: '09:00' },
  { label: '10:00', value: '10:00' },
  { label: '11:00', value: '11:00' },
  { label: '14:00', value: '14:00' },
  { label: '15:00', value: '15:00' },
];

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

const INTAKE_TERM_LABEL: Record<IntakeTerm, string> = {
  TERM_1: 'Term 1',
  TERM_2: 'Term 2',
  TERM_3: 'Term 3',
};

const BOARDING_LABEL: Record<BoardingPreference, string> = {
  DAY: 'Day scholar',
  BOARDING: 'Boarding',
  FLEXIBLE: 'Day or boarding (flexible)',
};

const MEAL_PLAN_LABEL: Record<MealPlanPreference, string> = {
  SCHOOL_LUNCH: 'School lunch program',
  PACKED_LUNCH: 'Packed lunch from home',
  NOT_APPLICABLE: 'Not applicable',
};

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Unknown'] as const;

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
    subtitle: 'Set a date, time, location, and facilitator for the applicant assessment.',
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
    intakeYear: '',
    intakeTerm: '' as IntakeTerm | '',
    boardingPreference: '' as BoardingPreference | '',
    targetGradeLevel: '',
    preferredStream: '',
    alternateCampusId: '',
    previousSchool: '',
    previousGradeCompleted: '',
    reasonForTransfer: '',
    transportRequired: false,
    mealPlanPreference: '' as MealPlanPreference | '',
    coCurricularInterests: '',
    nationalNemisUpi: '',
    nationality: '',
    placeOfBirth: '',
    birthCertificateNumber: '',
    religion: '',
    county: '',
    subCounty: '',
    homeAddress: '',
    languagesSpoken: '',
    bloodGroup: '',
    allergies: '',
    specialNeeds: '',
    medicalNotes: '',
  });

  // Workflow modal
  const [workflowAction, setWorkflowAction] = useState<WorkflowModalAction | null>(null);
  const [workflowComment, setWorkflowComment] = useState('');
  const [interviewDate, setInterviewDate] = useState('');
  const [interviewTime, setInterviewTime] = useState('09:00');
  const [interviewLocation, setInterviewLocation] = useState('');
  const [selectedFacilitators, setSelectedFacilitators] = useState<InterviewFacilitatorRef[]>([]);
  const [facilitatorSearch, setFacilitatorSearch] = useState('');
  const [facilitatorResults, setFacilitatorResults] = useState<InterviewFacilitatorOption[]>([]);
  const [facilitatorLoading, setFacilitatorLoading] = useState(false);
  const [facilitatorError, setFacilitatorError] = useState<string | null>(null);
  const [facilitatorOpen, setFacilitatorOpen] = useState(false);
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
    nationalId: '',
    address: '',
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
    campusId: '',
    gradeLevel: '',
    stream: 'East',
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
      intakeYear: applicant.intakeYear ?? '',
      intakeTerm: applicant.intakeTerm ?? '',
      boardingPreference: applicant.boardingPreference ?? '',
      targetGradeLevel: applicant.targetGradeLevel,
      preferredStream: applicant.preferredStream ?? '',
      alternateCampusId: applicant.alternateCampusId ?? '',
      previousSchool: applicant.previousSchool ?? '',
      previousGradeCompleted: applicant.previousGradeCompleted ?? '',
      reasonForTransfer: applicant.reasonForTransfer ?? '',
      transportRequired: Boolean(applicant.transportRequired),
      mealPlanPreference: applicant.mealPlanPreference ?? '',
      coCurricularInterests: applicant.coCurricularInterests ?? '',
      nationalNemisUpi: applicant.nationalNemisUpi ?? '',
      nationality: applicant.nationality ?? '',
      placeOfBirth: applicant.placeOfBirth ?? '',
      birthCertificateNumber: applicant.birthCertificateNumber ?? '',
      religion: applicant.religion ?? '',
      county: applicant.county ?? '',
      subCounty: applicant.subCounty ?? '',
      homeAddress: applicant.homeAddress ?? '',
      languagesSpoken: applicant.languagesSpoken ?? '',
      bloodGroup: applicant.bloodGroup ?? '',
      allergies: applicant.allergies ?? '',
      specialNeeds: applicant.specialNeeds ?? '',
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
            intakeYear: editForm.intakeYear.trim() || null,
            intakeTerm: editForm.intakeTerm || null,
            boardingPreference: editForm.boardingPreference || null,
            targetGradeLevel: editForm.targetGradeLevel.trim(),
            preferredStream: editForm.preferredStream.trim() || null,
            alternateCampusId: isMultiCampus ? editForm.alternateCampusId || null : null,
            previousSchool: editForm.previousSchool.trim() || null,
            previousGradeCompleted: editForm.previousGradeCompleted.trim() || null,
            reasonForTransfer: editForm.reasonForTransfer.trim() || null,
            transportRequired: editForm.transportRequired,
            mealPlanPreference: editForm.mealPlanPreference || null,
            coCurricularInterests: editForm.coCurricularInterests.trim() || null,
            nationalNemisUpi: editForm.nationalNemisUpi.trim() || null,
            nationality: editForm.nationality.trim() || null,
            placeOfBirth: editForm.placeOfBirth.trim() || null,
            birthCertificateNumber: editForm.birthCertificateNumber.trim() || null,
            religion: editForm.religion.trim() || null,
            county: editForm.county.trim() || null,
            subCounty: editForm.subCounty.trim() || null,
            homeAddress: editForm.homeAddress.trim() || null,
            languagesSpoken: editForm.languagesSpoken.trim() || null,
            bloodGroup: editForm.bloodGroup.trim() || null,
            allergies: editForm.allergies.trim() || null,
            specialNeeds: editForm.specialNeeds.trim() || null,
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
    const existingInterview = applicant?.interviewDate ?? '';
    setInterviewDate(existingInterview.slice(0, 10));
    const timeMatch = /T(\d{2}:\d{2})/.exec(existingInterview);
    setInterviewTime(timeMatch ? timeMatch[1] : '09:00');
    setInterviewLocation(applicant?.interviewLocation ?? '');
    if (
      Array.isArray(applicant?.interviewFacilitators) &&
      applicant.interviewFacilitators.length > 0
    ) {
      setSelectedFacilitators(applicant.interviewFacilitators);
    } else if (applicant?.interviewFacilitatorId && applicant.interviewFacilitatorName) {
      setSelectedFacilitators([
        {
          id: applicant.interviewFacilitatorId,
          fullName: applicant.interviewFacilitatorName,
          roleLabel: applicant.interviewFacilitatorRole ?? 'Facilitator',
        },
      ]);
    } else {
      setSelectedFacilitators([]);
    }
    setFacilitatorSearch('');
    setFacilitatorOpen(false);
    setFacilitatorError(null);
  };

  useEffect(() => {
    if (workflowAction !== 'SCHEDULE_INTERVIEW' || !applicant) return;
    let cancelled = false;
    const delay = facilitatorSearch.trim() ? 200 : 0;
    const timer = window.setTimeout(async () => {
      setFacilitatorLoading(true);
      setFacilitatorError(null);
      try {
        const params = new URLSearchParams();
        if (applicant.campusId) params.set('campusId', applicant.campusId);
        if (facilitatorSearch.trim()) params.set('search', facilitatorSearch.trim());
        const res = await apiFetch<{ facilitators: InterviewFacilitatorOption[] }>(
          `/schools/${encodeURIComponent(applicant.schoolId)}/interview-facilitators?${params.toString()}`
        );
        if (!cancelled) {
          setFacilitatorResults(res.facilitators ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          setFacilitatorResults([]);
          setFacilitatorError(
            err instanceof Error ? err.message : 'Unable to load eligible facilitators.'
          );
        }
      } finally {
        if (!cancelled) setFacilitatorLoading(false);
      }
    }, delay);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [workflowAction, applicant?.schoolId, applicant?.campusId, facilitatorSearch]);

  const handleSubmitWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!applicant || !workflowAction) return;
    if (workflowAction === 'ADD_NOTE' && !workflowComment.trim()) {
      notify('error', 'Enter a note before saving.');
      return;
    }
    if (workflowAction === 'SCHEDULE_INTERVIEW' && !interviewDate) {
      notify('error', 'Select an interview date.');
      return;
    }
    if (workflowAction === 'SCHEDULE_INTERVIEW' && !interviewLocation.trim()) {
      notify('error', 'Enter the interview location or room.');
      return;
    }
    if (workflowAction === 'SCHEDULE_INTERVIEW' && selectedFacilitators.length === 0) {
      notify('error', 'Select at least one interview facilitator.');
      return;
    }
    const combinedInterviewDate =
      interviewDate && interviewTime
        ? `${interviewDate}T${interviewTime}`
        : interviewDate || null;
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
                interviewDate: combinedInterviewDate,
                interviewLocation: interviewLocation.trim() || null,
                interviewFacilitatorIds: selectedFacilitators.map((f) => f.id),
                interviewFacilitatorId: selectedFacilitators[0]?.id ?? null,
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
            nationalId: guardianForm.nationalId.trim() || null,
            address: guardianForm.address.trim() || null,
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
        nationalId: '',
        address: '',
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
    setEnrollForm({
      campusId: applicant.campusId,
      gradeLevel: applicant.targetGradeLevel,
      stream: applicant.preferredStream || 'East',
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
          campusId: isMultiCampus ? enrollForm.campusId || applicant.campusId : applicant.campusId,
          gradeLevel: enrollForm.gradeLevel.trim(),
          stream: enrollForm.stream.trim(),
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
      <AppShell title="Applicant Details">
        <LoadingState label="Loading applicant profile…" />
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
    >
      <div className="space-y-6">
        {/* Emerald Hero Banner & Metadata Grid */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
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
        {activeTab === 'overview' && (() => {
          const checklist = buildApplicantDocumentChecklist(applicant);
          const checklistDone = checklist.filter((i) => i.complete).length;
          const checklistTotal = checklist.length;
          const checklistPct =
            checklistTotal > 0 ? Math.round((checklistDone / checklistTotal) * 100) : 0;
          const missingChecklistCount = Math.max(0, checklistTotal - checklistDone);
          const primaryCount = applicant.guardians.filter((g) => g.isPrimary).length;
          const emergencyCount = applicant.guardians.filter((g) => g.isEmergencyContact).length;
          const addressLine = [applicant.homeAddress, applicant.subCounty, applicant.county]
            .filter(Boolean)
            .join(', ');
          const hasHealthDetails = Boolean(
            applicant.allergies || applicant.specialNeeds || applicant.medicalNotes
          );
          const facilitators =
            applicant.interviewFacilitators && applicant.interviewFacilitators.length > 0
              ? applicant.interviewFacilitators
              : applicant.interviewFacilitatorName
                ? [
                    {
                      id: applicant.interviewFacilitatorId ?? 'legacy',
                      fullName: applicant.interviewFacilitatorName,
                      roleLabel: applicant.interviewFacilitatorRole ?? '',
                    },
                  ]
                : [];
          const canScheduleInterview =
            canReview &&
            !isTerminal &&
            (applicant.status === 'UNDER_REVIEW' ||
              applicant.status === 'WAITLISTED' ||
              applicant.status === 'INTERVIEW_SCHEDULED');

          const renderField = (
            label: string,
            value: string | null | undefined,
            options?: { mono?: boolean; colSpan?: string; mutedFallback?: string }
          ) => {
            const hasValue = Boolean(value && value.trim() && value.trim() !== '—');
            return (
              <div className={options?.colSpan ?? ''}>
                <dt className="text-[11px] font-medium tracking-wide uppercase text-slate-500 dark:text-slate-400">
                  {label}
                </dt>
                <dd
                  className={`mt-1 text-sm leading-relaxed ${
                    hasValue
                      ? `text-slate-900 dark:text-slate-100 ${options?.mono ? 'font-mono tabular-nums' : ''}`
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {hasValue ? value : (options?.mutedFallback ?? 'Not provided')}
                </dd>
              </div>
            );
          };

          return (
            <div className="space-y-6">
              {/* Top Interactive Summary Strip */}
              <section
                aria-label="Applicant overview summary"
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 lg:divide-x divide-slate-200/80 dark:divide-slate-800 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setActiveTab('workflow')}
                  className="group px-5 py-4 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors sm:border-r sm:border-b lg:border-b-0 lg:border-r-0 border-slate-200/80 dark:border-slate-800"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Current stage
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 group-hover:text-slate-500 dark:group-hover:text-slate-400 transition-colors" />
                  </div>
                  <p
                    className={`mt-1.5 font-display text-lg font-semibold leading-tight ${applicantStatusTextClass(
                      applicant.status
                    )}`}
                  >
                    {APPLICANT_STATUS_LABEL[applicant.status]}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono tabular-nums">{workflow.length}</span> workflow{' '}
                    {workflow.length === 1 ? 'event' : 'events'}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('documents')}
                  className="group px-5 py-4 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors sm:border-b lg:border-b-0 border-slate-200/80 dark:border-slate-800"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Documents
                    </span>
                    <span className="font-mono text-xs font-medium tabular-nums text-slate-500 dark:text-slate-400">
                      {checklistPct}%
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <p className="font-mono text-xl font-semibold tabular-nums leading-tight text-slate-900 dark:text-slate-100">
                      {checklistDone}/{checklistTotal}
                    </p>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {applicant.documents?.length ?? 0}{' '}
                      {(applicant.documents?.length ?? 0) === 1 ? 'file' : 'files'}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#228B22] transition-all"
                      style={{ width: `${checklistPct}%` }}
                    />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('guardians')}
                  className="group px-5 py-4 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors sm:border-r lg:border-r-0 border-slate-200/80 dark:border-slate-800"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Guardians
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 group-hover:text-slate-500 dark:group-hover:text-slate-400 transition-colors" />
                  </div>
                  <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums leading-tight text-slate-900 dark:text-slate-100">
                    {applicant.guardians.length}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
                    {applicant.guardians.length === 0
                      ? 'Add a primary contact'
                      : [
                          `${primaryCount} primary`,
                          emergencyCount > 0 ? `${emergencyCount} emergency` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                  </p>
                </button>

                <div className="px-5 py-4 text-left flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      {applicant.decidedAt && !applicant.interviewDate ? 'Decision' : 'Interview'}
                    </span>
                    {canScheduleInterview && (
                      <button
                        type="button"
                        onClick={() => openWorkflowModal('SCHEDULE_INTERVIEW')}
                        className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap shrink-0"
                      >
                        {applicant.interviewDate ? 'Reschedule' : 'Schedule'}
                      </button>
                    )}
                  </div>
                  {applicant.interviewDate ? (
                    <>
                      <p className="mt-1.5 font-mono text-sm font-semibold tabular-nums leading-snug text-slate-900 dark:text-slate-100 truncate">
                        {formatInterviewDateTime(applicant.interviewDate)}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
                        {applicant.interviewLocation || 'Location pending'}
                      </p>
                    </>
                  ) : applicant.decidedAt ? (
                    <>
                      <p className="mt-1.5 font-mono text-sm font-semibold tabular-nums leading-snug text-slate-900 dark:text-slate-100 truncate">
                        {formatShortDate(applicant.decidedAt)}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
                        By {applicant.reviewedByName ?? 'Reviewer'}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="mt-1.5 font-display text-base font-medium text-slate-400 dark:text-slate-500">
                        Not scheduled
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {isTerminal ? 'Application closed' : 'Pending assessment slot'}
                      </p>
                    </>
                  )}
                </div>
              </section>

              {/* Main 2-Column Editorial Dossier */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-8 space-y-6">
                  {/* Scheduled Interview Focus Surface */}
                  {applicant.interviewDate && (
                    <section className="rounded-xl border border-sky-200/80 dark:border-sky-900/60 bg-sky-50/40 dark:bg-sky-950/20 px-5 sm:px-6 py-5">
                      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-sky-100 dark:bg-sky-900/50 flex items-center justify-center shrink-0">
                            <Calendar className="w-4 h-4 text-sky-700 dark:text-sky-400" />
                          </div>
                          <div>
                            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                              Scheduled Interview / Assessment
                            </h2>
                            <p className="text-xs text-slate-600 dark:text-slate-400">
                              Upcoming evaluation session details
                            </p>
                          </div>
                        </div>
                        {canReview && !isTerminal && (
                          <button
                            type="button"
                            onClick={() => openWorkflowModal('SCHEDULE_INTERVIEW')}
                            className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border border-sky-200 dark:border-sky-800/80 bg-white dark:bg-slate-900 text-xs font-medium text-sky-800 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-900/30 transition-colors whitespace-nowrap shrink-0"
                          >
                            Reschedule
                          </button>
                        )}
                      </div>

                      <dl className="grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-4">
                        <div>
                          <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            Date &amp; time
                          </dt>
                          <dd className="mt-1 text-sm font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                            {formatInterviewDateTime(applicant.interviewDate)}
                          </dd>
                        </div>

                        <div>
                          <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            Location / room
                          </dt>
                          <dd className="mt-1 text-sm text-slate-900 dark:text-slate-100 flex items-start gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-slate-400 mt-1 shrink-0" />
                            <span>{applicant.interviewLocation || 'Not specified'}</span>
                          </dd>
                        </div>

                        <div>
                          <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            {facilitators.length === 1 ? 'Facilitator' : 'Facilitators'}
                          </dt>
                          <dd className="mt-1 space-y-1">
                            {facilitators.length === 0 ? (
                              <span className="text-sm text-slate-400 dark:text-slate-500">
                                None assigned
                              </span>
                            ) : (
                              facilitators.map((f) => (
                                <div key={f.id} className="text-sm leading-snug">
                                  <span className="font-medium text-slate-900 dark:text-slate-100">
                                    {f.fullName}
                                  </span>
                                  {f.roleLabel && (
                                    <span className="block text-xs text-slate-500 dark:text-slate-400">
                                      {f.roleLabel.split(' · ')[0]}
                                    </span>
                                  )}
                                </div>
                              ))
                            )}
                          </dd>
                        </div>
                      </dl>
                    </section>
                  )}

                  {/* Latest Decision Surface (when decided) */}
                  {applicant.decidedAt && (
                    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 sm:px-6 py-5">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                        <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Latest Decision
                        </h2>
                        <span className={`text-xs ${applicantStatusTextClass(applicant.status)}`}>
                          {APPLICANT_STATUS_LABEL[applicant.status]}
                        </span>
                      </div>
                      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4">
                        {renderField('Decision date', formatDateTime(applicant.decidedAt), {
                          mono: true,
                        })}
                        {renderField('Decided by', applicant.reviewedByName ?? 'Reviewer')}
                        {applicant.decisionReason && (
                          <div className="sm:col-span-2 pt-3 border-t border-slate-100 dark:border-slate-800/80">
                            <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                              Remarks
                            </dt>
                            <dd className="mt-1 text-sm leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-wrap max-w-prose">
                              {applicant.decisionReason}
                            </dd>
                          </div>
                        )}
                      </dl>
                    </section>
                  )}

                  {/* Unified Application Dossier */}
                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800/80">
                    {/* Placement Request */}
                    <div className="px-5 sm:px-6 py-5 sm:py-6">
                      <div className="flex items-start justify-between gap-3 mb-5">
                        <div>
                          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                            Placement Request
                          </h2>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            Intake schedule, service preferences, and prior schooling
                          </p>
                        </div>
                        {canReview && !isEnrolled && (
                          <button
                            type="button"
                            onClick={openEditModal}
                            className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit Details</span>
                          </button>
                        )}
                      </div>

                      <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-5">
                        {renderField(
                          'Intake period',
                          [
                            applicant.intakeTerm ? INTAKE_TERM_LABEL[applicant.intakeTerm] : '',
                            applicant.intakeYear ?? '',
                          ]
                            .filter(Boolean)
                            .join(' · ')
                        )}
                        {renderField(
                          'Day / boarding',
                          applicant.boardingPreference
                            ? BOARDING_LABEL[applicant.boardingPreference]
                            : ''
                        )}
                        {renderField(
                          'Meal plan',
                          applicant.mealPlanPreference
                            ? MEAL_PLAN_LABEL[applicant.mealPlanPreference]
                            : ''
                        )}
                        {renderField(
                          'School transport',
                          applicant.transportRequired === true
                            ? 'School bus required'
                            : applicant.transportRequired === false
                              ? 'Not required'
                              : ''
                        )}
                        {renderField(
                          'Previous school',
                          applicant.previousSchool
                            ? `${applicant.previousSchool}${
                                applicant.previousGradeCompleted
                                  ? ` (${applicant.previousGradeCompleted})`
                                  : ''
                              }`
                            : ''
                        )}
                        {renderField('Co-curricular interests', applicant.coCurricularInterests)}
                        {applicant.reasonForTransfer &&
                          renderField('Reason for transfer', applicant.reasonForTransfer, {
                            colSpan: 'sm:col-span-2 lg:col-span-3',
                          })}
                      </dl>
                    </div>

                    {/* Identity & Background */}
                    <div className="px-5 sm:px-6 py-5 sm:py-6">
                      <div className="mb-5">
                        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                          Identity &amp; Background
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          Personal identifiers, birth details, and home address
                        </p>
                      </div>

                      <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-5">
                        {renderField('Date of birth', formatShortDate(applicant.dateOfBirth), {
                          mono: true,
                        })}
                        {renderField('Gender', GENDER_LABEL[applicant.gender])}
                        {renderField('Blood group', applicant.bloodGroup, { mono: true })}
                        {renderField('NEMIS / UPI', applicant.nationalNemisUpi, { mono: true })}
                        {renderField('Birth certificate no.', applicant.birthCertificateNumber, {
                          mono: true,
                        })}
                        {renderField(
                          'Nationality & birth place',
                          [applicant.nationality, applicant.placeOfBirth]
                            .filter(Boolean)
                            .join(' · ')
                        )}
                        {renderField(
                          'Religion & languages',
                          [applicant.religion, applicant.languagesSpoken]
                            .filter(Boolean)
                            .join(' · ')
                        )}
                        {renderField('Residential address', addressLine, {
                          colSpan: 'sm:col-span-2',
                        })}
                      </dl>
                    </div>

                    {/* Health & Support Needs */}
                    <div className="px-5 sm:px-6 py-5 sm:py-6">
                      <div className="mb-4">
                        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                          Health &amp; Support Needs
                        </h2>
                      </div>
                      {!hasHealthDetails ? (
                        <div className="flex items-center gap-2.5 text-xs text-slate-500 dark:text-slate-400">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600/80 dark:text-emerald-400/80 shrink-0" />
                          <span>
                            No allergies, accommodations, or medical notes declared on this
                            application.
                          </span>
                        </div>
                      ) : (
                        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-5">
                          {applicant.allergies &&
                            renderField('Known allergies', applicant.allergies)}
                          {applicant.specialNeeds &&
                            renderField(
                              'Special needs / accommodations',
                              applicant.specialNeeds
                            )}
                          {applicant.medicalNotes && (
                            <div className="sm:col-span-2">
                              <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                Medical / support notes
                              </dt>
                              <dd className="mt-1 text-sm leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap max-w-prose">
                                {applicant.medicalNotes}
                              </dd>
                            </div>
                          )}
                        </dl>
                      )}
                    </div>
                  </section>
                </div>

                {/* Right Rail */}
                <aside className="lg:col-span-4 space-y-6 lg:sticky lg:top-6">
                  {/* Document Checklist */}
                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
                      <div>
                        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Document Checklist
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {missingChecklistCount === 0
                            ? 'All items ready'
                            : `${missingChecklistCount} ${missingChecklistCount === 1 ? 'item' : 'items'} pending`}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('documents')}
                        className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap shrink-0"
                      >
                        Manage
                      </button>
                    </div>
                    <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800/80 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-600 dark:text-slate-400">
                          <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                            {checklistDone}
                          </span>{' '}
                          of <span className="font-mono tabular-nums">{checklistTotal}</span> complete
                        </span>
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {checklistPct}%
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#228B22] transition-all"
                          style={{ width: `${checklistPct}%` }}
                        />
                      </div>
                    </div>
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {checklist.map((item) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => setActiveTab('documents')}
                            className="w-full px-5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                          >
                            <span className="flex items-center gap-2.5 min-w-0">
                              {item.complete ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                              ) : (
                                <span
                                  aria-hidden="true"
                                  className="w-3.5 h-3.5 rounded-full border border-slate-300 dark:border-slate-600 shrink-0"
                                />
                              )}
                              <span
                                className={`text-xs truncate ${
                                  item.complete
                                    ? 'text-slate-700 dark:text-slate-300'
                                    : 'text-slate-900 dark:text-slate-100 font-medium'
                                }`}
                              >
                                {item.label}
                              </span>
                            </span>
                            <span
                              className={`text-[11px] shrink-0 ${
                                item.complete
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              {item.status}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>

                  {/* Guardians & Emergency Contacts */}
                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Guardians
                      </h3>
                      <button
                        type="button"
                        onClick={() => setActiveTab('guardians')}
                        className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap shrink-0"
                      >
                        Manage all
                      </button>
                    </div>
                    {applicant.guardians.length === 0 ? (
                      <div className="px-5 py-5 space-y-2">
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          No guardians recorded on this application.
                        </p>
                        <button
                          type="button"
                          onClick={() => setActiveTab('guardians')}
                          className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                        >
                          Add guardian contact
                        </button>
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {applicant.guardians.map((g) => (
                          <div key={g.id} className="px-5 py-3.5 flex items-start gap-3">
                            <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center text-[11px] font-semibold shrink-0 mt-0.5">
                              {getApplicantInitials(g.fullName)}
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <div>
                                <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                  {g.fullName}
                                </p>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                  {[
                                    RELATIONSHIP_LABEL[g.relationship],
                                    g.isPrimary ? 'Primary' : '',
                                    g.isEmergencyContact ? 'Emergency' : '',
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </p>
                              </div>
                              <div className="space-y-0.5 pt-0.5">
                                <a
                                  href={`tel:${g.phone}`}
                                  className="inline-flex items-center gap-1.5 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] transition-colors"
                                >
                                  <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                                  {g.phone}
                                </a>
                                {g.email && (
                                  <a
                                    href={`mailto:${g.email}`}
                                    className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] transition-colors truncate"
                                  >
                                    <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                                    <span className="truncate">{g.email}</span>
                                  </a>
                                )}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* Record Summary & Quick Actions */}
                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800/80">
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Record &amp; Actions
                      </h3>
                    </div>
                    <dl className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                      {isMultiCampus && (
                        <>
                          <div className="px-5 py-2.5 flex items-center justify-between gap-3">
                            <dt className="text-slate-500 dark:text-slate-400">School</dt>
                            <dd className="font-medium text-slate-900 dark:text-slate-100 text-right truncate">
                              {applicant.schoolName}
                            </dd>
                          </div>
                          <div className="px-5 py-2.5 flex items-center justify-between gap-3">
                            <dt className="text-slate-500 dark:text-slate-400">Branch</dt>
                            <dd className="text-slate-700 dark:text-slate-300 text-right truncate">
                              {applicant.campusName}
                            </dd>
                          </div>
                        </>
                      )}
                      <div className="px-5 py-2.5 flex items-center justify-between gap-3">
                        <dt className="text-slate-500 dark:text-slate-400">Model</dt>
                        <dd className="text-slate-700 dark:text-slate-300 text-right">
                          {isMultiCampus ? 'Multi-Branch' : 'Standalone'}
                        </dd>
                      </div>
                      <div className="px-5 py-2.5 flex items-center justify-between gap-3">
                        <dt className="text-slate-500 dark:text-slate-400">Submitted</dt>
                        <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300 text-right">
                          {formatDateTime(applicant.createdAt)}
                        </dd>
                      </div>
                      <div className="px-5 py-2.5 flex items-center justify-between gap-3">
                        <dt className="text-slate-500 dark:text-slate-400">Last updated</dt>
                        <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300 text-right">
                          {formatDateTime(applicant.updatedAt)}
                        </dd>
                      </div>
                      {applicant.convertedStudentId && (
                        <div className="px-5 py-2.5 flex items-center justify-between gap-3">
                          <dt className="text-slate-500 dark:text-slate-400">Student record</dt>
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
                              {applicant.convertedAdmissionNumber ?? 'Open Student'}
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          </dd>
                        </div>
                      )}
                    </dl>
                    <div className="border-t border-slate-100 dark:border-slate-800/80 divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                      {canReview && (
                        <button
                          type="button"
                          onClick={() => openWorkflowModal('ADD_NOTE')}
                          className="w-full px-5 py-3 flex items-center justify-between gap-2 text-left text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                        >
                          <span className="inline-flex items-center gap-2">
                            <MessageSquarePlus className="w-3.5 h-3.5 text-slate-400" />
                            Add reviewer note
                          </span>
                          <ChevronRight className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600" />
                        </button>
                      )}
                      {!isTerminal && canApprove && (
                        <button
                          type="button"
                          onClick={() => openWorkflowModal('WITHDRAW')}
                          className="w-full px-5 py-3 flex items-center justify-between gap-2 text-left text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                        >
                          <span className="inline-flex items-center gap-2">
                            <XCircle className="w-3.5 h-3.5 text-slate-400" />
                            Withdraw application
                          </span>
                          <ChevronRight className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setActiveTab('workflow')}
                        className="w-full px-5 py-3 flex items-center justify-between gap-2 text-left text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                      >
                        <span className="inline-flex items-center gap-2">
                          <ClipboardCheck className="w-3.5 h-3.5 text-slate-400" />
                          View approval timeline
                        </span>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600" />
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate('/app/applicants')}
                        className="w-full px-5 py-3 flex items-center justify-between gap-2 text-left text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Building2 className="w-3.5 h-3.5 text-slate-400" />
                          Back to Applicants list
                        </span>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600" />
                      </button>
                    </div>
                  </section>
                </aside>
              </div>
            </div>
          );
        })()}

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
                        {g.nationalId && (
                          <span className="font-mono tabular-nums">ID: {g.nationalId}</span>
                        )}
                        {g.address && <span>Address: {g.address}</span>}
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
            <div>
              <FormFieldLabel htmlFor="edit-prev-grade" label="Previous Grade" optional />
              <input
                id="edit-prev-grade"
                value={editForm.previousGradeCompleted}
                onChange={(e) =>
                  setEditForm((p) => ({ ...p, previousGradeCompleted: e.target.value }))
                }
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="edit-intake-year" label="Intake Year" optional />
              <input
                id="edit-intake-year"
                value={editForm.intakeYear}
                onChange={(e) => setEditForm((p) => ({ ...p, intakeYear: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="edit-intake-term" label="Intake Term" optional />
              <select
                id="edit-intake-term"
                value={editForm.intakeTerm}
                onChange={(e) =>
                  setEditForm((p) => ({ ...p, intakeTerm: e.target.value as IntakeTerm | '' }))
                }
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="">Not specified</option>
                <option value="TERM_1">Term 1</option>
                <option value="TERM_2">Term 2</option>
                <option value="TERM_3">Term 3</option>
              </select>
            </div>
            <div>
              <FormFieldLabel htmlFor="edit-boarding" label="Day / Boarding" optional />
              <select
                id="edit-boarding"
                value={editForm.boardingPreference}
                onChange={(e) =>
                  setEditForm((p) => ({
                    ...p,
                    boardingPreference: e.target.value as BoardingPreference | '',
                  }))
                }
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="">Not specified</option>
                <option value="DAY">Day scholar</option>
                <option value="BOARDING">Boarding</option>
                <option value="FLEXIBLE">Day or boarding (flexible)</option>
              </select>
            </div>
            <div>
              <FormFieldLabel htmlFor="edit-meal" label="Meal Plan" optional />
              <select
                id="edit-meal"
                value={editForm.mealPlanPreference}
                onChange={(e) =>
                  setEditForm((p) => ({
                    ...p,
                    mealPlanPreference: e.target.value as MealPlanPreference | '',
                  }))
                }
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="">Not specified</option>
                <option value="SCHOOL_LUNCH">School lunch program</option>
                <option value="PACKED_LUNCH">Packed lunch</option>
                <option value="NOT_APPLICABLE">Not applicable</option>
              </select>
            </div>
            <div>
              <FormFieldLabel htmlFor="edit-birth-cert" label="Birth Cert. No." optional />
              <input
                id="edit-birth-cert"
                value={editForm.birthCertificateNumber}
                onChange={(e) =>
                  setEditForm((p) => ({ ...p, birthCertificateNumber: e.target.value }))
                }
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="edit-nationality" label="Nationality" optional />
              <input
                id="edit-nationality"
                value={editForm.nationality}
                onChange={(e) => setEditForm((p) => ({ ...p, nationality: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="edit-pob" label="Place of Birth" optional />
              <input
                id="edit-pob"
                value={editForm.placeOfBirth}
                onChange={(e) => setEditForm((p) => ({ ...p, placeOfBirth: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="edit-blood" label="Blood Group" optional />
              <select
                id="edit-blood"
                value={editForm.bloodGroup}
                onChange={(e) => setEditForm((p) => ({ ...p, bloodGroup: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="">Not specified</option>
                {BLOOD_GROUPS.map((bg) => (
                  <option key={bg} value={bg}>
                    {bg}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FormFieldLabel htmlFor="edit-religion" label="Religion" optional />
              <input
                id="edit-religion"
                value={editForm.religion}
                onChange={(e) => setEditForm((p) => ({ ...p, religion: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="edit-county" label="County" optional />
              <select
                id="edit-county"
                value={editForm.county}
                onChange={(e) =>
                  setEditForm((p) => ({ ...p, county: e.target.value, subCounty: '' }))
                }
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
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
              <FormFieldLabel htmlFor="edit-sub-county" label="Sub-county" optional />
              <select
                id="edit-sub-county"
                value={editForm.subCounty}
                disabled={!editForm.county}
                onChange={(e) => setEditForm((p) => ({ ...p, subCounty: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 disabled:opacity-60"
              >
                <option value="">
                  {editForm.county ? 'Select sub-county' : 'Select county first'}
                </option>
                {(editForm.county ? getSubCountiesForCounty(editForm.county) : []).map((sc) => (
                  <option key={sc} value={sc}>
                    {sc}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <FormFieldLabel htmlFor="edit-address" label="Home Address" optional />
              <input
                id="edit-address"
                value={editForm.homeAddress}
                onChange={(e) => setEditForm((p) => ({ ...p, homeAddress: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="edit-languages" label="Languages Spoken" optional />
              <input
                id="edit-languages"
                value={editForm.languagesSpoken}
                onChange={(e) => setEditForm((p) => ({ ...p, languagesSpoken: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="sm:col-span-2">
              <FormFieldLabel htmlFor="edit-cocurricular" label="Co-curricular Interests" optional />
              <input
                id="edit-cocurricular"
                value={editForm.coCurricularInterests}
                onChange={(e) =>
                  setEditForm((p) => ({ ...p, coCurricularInterests: e.target.value }))
                }
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editForm.transportRequired}
                  onChange={(e) =>
                    setEditForm((p) => ({ ...p, transportRequired: e.target.checked }))
                  }
                />
                Transport required
              </label>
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
              <FormFieldLabel htmlFor="edit-transfer-reason" label="Reason for Transfer" optional />
              <input
                id="edit-transfer-reason"
                value={editForm.reasonForTransfer}
                onChange={(e) => setEditForm((p) => ({ ...p, reasonForTransfer: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="sm:col-span-3 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FormFieldLabel htmlFor="edit-allergies" label="Known Allergies" optional />
                <input
                  id="edit-allergies"
                  value={editForm.allergies}
                  onChange={(e) => setEditForm((p) => ({ ...p, allergies: e.target.value }))}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <FormFieldLabel
                  htmlFor="edit-special-needs"
                  label="Special Needs / Accommodations"
                  optional
                />
                <input
                  id="edit-special-needs"
                  value={editForm.specialNeeds}
                  onChange={(e) => setEditForm((p) => ({ ...p, specialNeeds: e.target.value }))}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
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
        title={
          workflowAction === 'SCHEDULE_INTERVIEW' && applicant.status === 'INTERVIEW_SCHEDULED'
            ? 'Reschedule Interview / Assessment'
            : workflowAction
              ? ACTION_DIALOG_META[workflowAction].title
              : ''
        }
        subtitle={
          workflowAction === 'SCHEDULE_INTERVIEW' && applicant.status === 'INTERVIEW_SCHEDULED'
            ? 'Update the scheduled date, time, location, facilitator, or notes for this assessment.'
            : workflowAction
              ? ACTION_DIALOG_META[workflowAction].subtitle
              : undefined
        }
        maxWidthClass={workflowAction === 'SCHEDULE_INTERVIEW' ? 'max-w-2xl' : 'max-w-lg'}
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
                  required
                />
              </div>
              <div>
                <FormFieldLabel htmlFor="wf-interview-time" label="Interview Time" required />
                <TimePicker
                  id="wf-interview-time"
                  value={interviewTime}
                  onChange={setInterviewTime}
                  minuteStep={15}
                  presets={INTERVIEW_TIME_PRESETS}
                  required
                  clearable
                  placeholder="Select time"
                />
              </div>
              <div>
                <FormFieldLabel htmlFor="wf-interview-loc" label="Location / Room" required />
                <input
                  id="wf-interview-loc"
                  required
                  placeholder="e.g. Admissions Office, Room 2"
                  value={interviewLocation}
                  onChange={(e) => setInterviewLocation(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22]"
                />
              </div>
              <div>
                <FormFieldLabel htmlFor="wf-interview-facilitator" label="Facilitators" required />
                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="wf-interview-facilitator"
                    type="search"
                    autoComplete="off"
                    value={facilitatorSearch}
                    onFocus={() => setFacilitatorOpen(true)}
                    onBlur={() => setFacilitatorOpen(false)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setFacilitatorOpen(false);
                      }
                    }}
                    onChange={(e) => {
                      setFacilitatorSearch(e.target.value);
                      setFacilitatorOpen(true);
                    }}
                    placeholder={
                      selectedFacilitators.length > 0
                        ? 'Add another facilitator…'
                        : 'Search eligible staff…'
                    }
                    className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22]"
                  />
                  {facilitatorOpen && (
                    <div
                      role="listbox"
                      aria-multiselectable="true"
                      aria-label="Eligible interview facilitators"
                      className="absolute left-0 right-0 mt-1 z-30 max-h-56 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg divide-y divide-slate-100 dark:divide-slate-800"
                    >
                      {facilitatorLoading ? (
                        <p className="px-3 py-3 text-xs text-slate-500 dark:text-slate-400">
                          Searching eligible staff…
                        </p>
                      ) : facilitatorError ? (
                        <p className="px-3 py-3 text-xs text-red-600 dark:text-red-400">
                          {facilitatorError}
                        </p>
                      ) : facilitatorResults.length === 0 ? (
                        <p className="px-3 py-3 text-xs text-slate-500 dark:text-slate-400">
                          No matching eligible staff found.
                        </p>
                      ) : (
                        facilitatorResults.map((item) => {
                          const isSelected = selectedFacilitators.some((f) => f.id === item.id);
                          const roleText = item.designation
                            ? `${item.roleLabel} · ${item.designation}`
                            : item.roleLabel;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setSelectedFacilitators((prev) =>
                                  prev.some((f) => f.id === item.id)
                                    ? prev.filter((f) => f.id !== item.id)
                                    : [
                                        ...prev,
                                        {
                                          id: item.id,
                                          fullName: item.fullName,
                                          roleLabel: roleText,
                                        },
                                      ]
                                );
                                setFacilitatorSearch('');
                              }}
                              className={`w-full px-3 py-2.5 text-left transition-colors flex items-start justify-between gap-2 ${
                                isSelected
                                  ? 'bg-[#228B22]/[0.08] hover:bg-[#228B22]/[0.12]'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                                    {item.fullName}
                                  </span>
                                  {item.campusName && (
                                    <span className="text-[10px] text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
                                      {item.campusName}
                                    </span>
                                  )}
                                </div>
                                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                  {roleText} · {item.email}
                                </p>
                              </div>
                              {isSelected && (
                                <CheckCircle2
                                  className="w-4 h-4 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5"
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              </div>
              {selectedFacilitators.length > 0 && (
                <div className="sm:col-span-2 flex flex-wrap gap-2">
                  {selectedFacilitators.map((f) => (
                    <div
                      key={f.id}
                      className="inline-flex items-center gap-2 rounded-lg border border-[#228B22]/35 bg-[#228B22]/[0.05] dark:bg-[#228B22]/[0.12] px-2.5 py-1.5 text-xs max-w-full"
                    >
                      <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {f.fullName}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {f.roleLabel.split(' · ')[0]}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedFacilitators((prev) => prev.filter((item) => item.id !== f.id))
                        }
                        aria-label={`Remove ${f.fullName}`}
                        className="p-0.5 rounded text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 transition-colors shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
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
                : workflowAction === 'SCHEDULE_INTERVIEW' &&
                    applicant.status === 'INTERVIEW_SCHEDULED'
                  ? 'Save new schedule'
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
            <div>
              <FormFieldLabel htmlFor="g-id" label="National ID / Passport" optional />
              <input
                id="g-id"
                value={guardianForm.nationalId}
                onChange={(e) => setGuardianForm((p) => ({ ...p, nationalId: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="sm:col-span-2">
              <FormFieldLabel htmlFor="g-addr" label="Address" optional />
              <input
                id="g-addr"
                placeholder="Optional if same as applicant"
                value={guardianForm.address}
                onChange={(e) => setGuardianForm((p) => ({ ...p, address: e.target.value }))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={guardianForm.isPrimary}
                onChange={(e) => setGuardianForm((p) => ({ ...p, isPrimary: e.target.checked }))}
              />
              Primary guardian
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
            <div className="sm:col-span-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  Admission Number
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Automatically generated by the system using this school&apos;s numbering prefix.
                </p>
              </div>
              <span className="font-mono text-[11px] font-medium text-[#1B6E1B] dark:text-[#4ade80] whitespace-nowrap shrink-0">
                Auto-assigned
              </span>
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
              <FormFieldLabel htmlFor="enr-date" label="Admission Date" />
              <div
                id="enr-date"
                className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 flex items-center justify-between gap-3 text-xs"
              >
                <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  {new Date().toISOString().slice(0, 10)}
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  System-generated on enroll
                </span>
              </div>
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
