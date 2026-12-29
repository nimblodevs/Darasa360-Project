import React, { useCallback, useEffect, useState } from 'react';
import {
  Calendar,
  FilePlus2,
  GraduationCap,
  Inbox,
} from 'lucide-react';
import type {
  ApplicantStatus,
  ApplicantWithDetails,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import {
  DocumentPreviewModal,
  type DocumentPreviewItem,
} from '../components/DocumentPreviewModal.tsx';
import { LoadingState } from '../components/LoadingState.tsx';
import { PAGE_HEADER_PRIMARY_BTN, PageHeader } from '../components/PageHeader.tsx';
import { RecordDocumentsPanel } from '../components/RecordDocumentsPanel.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import {
  APPLICANT_DOCUMENT_CATEGORIES,
  APPLICANT_DOCUMENT_TYPES,
  APPLICANT_STATUS_LABEL,
  APPLICATION_SOURCE_LABEL,
  applicantStatusTextClass,
  buildApplicantDocumentChecklist,
  formatApplicantName,
  formatInterviewDateTime,
  formatShortDate,
} from '../components/admissions/applicantUtils.ts';
import { apiFetch } from '../lib/api.ts';
import { useRouter } from '../lib/router.tsx';

const PIPELINE: Array<{ status: ApplicantStatus; label: string }> = [
  { status: 'SUBMITTED', label: 'Submitted' },
  { status: 'UNDER_REVIEW', label: 'Under Review' },
  { status: 'INTERVIEW_SCHEDULED', label: 'Interview' },
  { status: 'APPROVED', label: 'Approved' },
  { status: 'ENROLLED', label: 'Enrolled' },
];

function pipelineStep(status: ApplicantStatus): number {
  if (status === 'SUBMITTED') return 0;
  if (status === 'UNDER_REVIEW' || status === 'WAITLISTED') return 1;
  if (status === 'INTERVIEW_SCHEDULED') return 2;
  if (status === 'APPROVED') return 3;
  if (status === 'ENROLLED') return 4;
  return -1;
}

export function MyApplicationsPage() {
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [applications, setApplications] = useState<ApplicantWithDetails[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [previewDoc, setPreviewDoc] = useState<DocumentPreviewItem | null>(null);

  const loadApplications = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ items: ApplicantWithDetails[] }>('/admissions/my-applications');
      const items = res.items ?? [];
      setApplications(items);
      setSelectedId((prev) =>
        prev && items.some((a) => a.id === prev) ? prev : (items[0]?.id ?? '')
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load your applications.');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadApplications();
  }, [loadApplications]);

  const selected = applications.find((a) => a.id === selectedId) ?? applications[0] ?? null;

  const handleUpload = async (payload: {
    type: string;
    name: string;
    mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
    sizeBytes: number;
    dataUrl: string;
  }) => {
    if (!selected) return;
    const res = await apiFetch<{ applicant: ApplicantWithDetails }>(
      `/admissions/my-applications/${encodeURIComponent(selected.id)}/documents`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
    setApplications((prev) =>
      prev.map((item) => (item.id === res.applicant.id ? res.applicant : item))
    );
    notify('success', 'Document uploaded.');
  };

  const handleDelete = async (documentId: string) => {
    if (!selected) return;
    const res = await apiFetch<{ applicant: ApplicantWithDetails }>(
      `/admissions/my-applications/${encodeURIComponent(selected.id)}/documents/${encodeURIComponent(documentId)}`,
      { method: 'DELETE' }
    );
    setApplications((prev) =>
      prev.map((item) => (item.id === res.applicant.id ? res.applicant : item))
    );
    notify('success', 'Document removed.');
  };

  if (loading) {
    return (
      <AppShell title="My Applications" breadcrumb="Admissions">
        <div className="space-y-6">
          <PageHeader
            icon={GraduationCap}
            title="My Applications"
            subtitle="Track submitted admission applications, interview schedules, and supporting documents."
          />
          <LoadingState label="Loading your applications…" />
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title="My Applications" breadcrumb="Admissions">
      <div className="space-y-6">
        <PageHeader
          icon={GraduationCap}
          title="My Applications"
          subtitle="Track admission status, scheduled interviews, and supporting documents in one place."
          meta={[
            `${applications.length} ${applications.length === 1 ? 'application' : 'applications'}`,
            selected ? selected.applicationNumber : undefined,
          ]}
          actions={
            <button
              type="button"
              onClick={() => navigate('/app/apply')}
              className={PAGE_HEADER_PRIMARY_BTN}
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>New application</span>
            </button>
          }
        />

        {applications.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center max-w-xl mx-auto">
            <Inbox className="w-8 h-8 mx-auto text-slate-400" />
            <h2 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              No applications submitted yet
          </h2>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
            Complete the Application Form and attach your supporting documents to apply for a
            student slot.
          </p>
          <button
            type="button"
            onClick={() => navigate('/app/apply')}
            className="mt-5 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>Open Application Form</span>
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {applications.length > 1 && (
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 overflow-x-auto max-w-full">
              {applications.map((app) => (
                <button
                  key={app.id}
                  type="button"
                  onClick={() => setSelectedId(app.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    selected?.id === app.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <span className="font-mono tabular-nums">{app.applicationNumber}</span>
                  <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                  <span>{app.schoolName ?? 'School'}</span>
                </button>
              ))}
            </div>
          )}

          {selected && (
            <>
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {formatApplicantName(selected)}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2">
                      <span className="font-mono tabular-nums">{selected.applicationNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span>{selected.schoolName ?? 'School'}</span>
                      {selected.campusName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{selected.campusName}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>
                        {selected.targetGradeLevel}
                        {selected.preferredStream ? ` ${selected.preferredStream}` : ''}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{APPLICATION_SOURCE_LABEL[selected.source]}</span>
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className={`text-sm ${applicantStatusTextClass(selected.status)}`}>
                      {APPLICANT_STATUS_LABEL[selected.status]}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                      Submitted {formatShortDate(selected.createdAt)}
                    </p>
                  </div>
                </div>

                {/* Stage progress */}
                <div className="px-5 py-4">
                  <div className="grid grid-cols-5 gap-2">
                    {PIPELINE.map((stage, idx) => {
                      const current = pipelineStep(selected.status);
                      const reached = current >= idx;
                      return (
                        <div key={stage.status} className="space-y-1.5">
                          <div
                            className={`h-1.5 rounded-full transition-colors ${
                              reached ? 'bg-[#228B22]' : 'bg-slate-200 dark:bg-slate-800'
                            }`}
                          />
                          <p
                            className={`text-[11px] truncate ${
                              reached
                                ? 'font-medium text-slate-900 dark:text-slate-100'
                                : 'text-slate-400 dark:text-slate-500'
                            }`}
                          >
                            {stage.label}
                          </p>
                        </div>
                      );
                    })}
                  </div>

                  {selected.status === 'ENROLLED' && (
                    <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 text-sm text-[#1B6E1B] dark:text-[#4ade80]">
                        <GraduationCap className="w-4 h-4 shrink-0" />
                        <span>
                          Enrolled as student{' '}
                          <span className="font-mono font-semibold tabular-nums">
                            {selected.convertedAdmissionNumber}
                          </span>
                          . Your account role is now Student.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate('/app/my-profile')}
                        className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white whitespace-nowrap shrink-0"
                      >
                        Open Student Profile
                      </button>
                    </div>
                  )}

                  {selected.interviewDate && selected.status !== 'ENROLLED' && (
                    <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300">
                      <Calendar className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                      <div>
                        <p>
                          Interview scheduled for{' '}
                          <span className="font-mono tabular-nums font-medium">
                            {formatInterviewDateTime(selected.interviewDate)}
                          </span>
                          {selected.interviewLocation ? ` · ${selected.interviewLocation}` : ''}
                        </p>
                        {(() => {
                          const facilitators =
                            selected.interviewFacilitators &&
                            selected.interviewFacilitators.length > 0
                              ? selected.interviewFacilitators
                              : selected.interviewFacilitatorName
                                ? [
                                    {
                                      id: selected.interviewFacilitatorId ?? 'legacy',
                                      fullName: selected.interviewFacilitatorName,
                                      roleLabel: selected.interviewFacilitatorRole ?? '',
                                    },
                                  ]
                                : [];
                          if (facilitators.length === 0) return null;
                          return (
                            <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                              {facilitators.length === 1 ? 'Facilitator:' : 'Facilitators:'}{' '}
                              {facilitators.map((f, idx) => (
                                <React.Fragment key={f.id}>
                                  {idx > 0 && ', '}
                                  <span className="font-medium text-slate-700 dark:text-slate-200">
                                    {f.fullName}
                                  </span>
                                  {f.roleLabel ? ` (${f.roleLabel.split(' · ')[0]})` : ''}
                                </React.Fragment>
                              ))}
                            </p>
                          );
                        })()}
                      </div>
                    </div>
                  )}

                  {selected.decisionReason && (
                    <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        Admissions note:
                      </span>{' '}
                      {selected.decisionReason}
                    </div>
                  )}
                </div>
              </section>

              <RecordDocumentsPanel
                title="Application documents"
                subtitle={
                  selected.status === 'ENROLLED'
                    ? 'These documents have been transferred to your student profile'
                    : 'Upload missing supporting documents before your application is enrolled'
                }
                documents={selected.documents ?? []}
                typeOptions={APPLICANT_DOCUMENT_TYPES}
                categories={APPLICANT_DOCUMENT_CATEGORIES}
                checklist={buildApplicantDocumentChecklist(selected)}
                checklistTitle="Application readiness"
                checklistSubtitle="Supporting files & key details"
                emptyTitle="No documents attached yet"
                emptyDescription="Attach your birth certificate, passport photo, report card, or guardian ID to speed up review."
                canManage={selected.status !== 'ENROLLED'}
                onPreview={(doc) => setPreviewDoc(doc)}
                onUpload={handleUpload}
                onDelete={handleDelete}
              />
            </>
          )}
        </div>
      )}

      <DocumentPreviewModal document={previewDoc} onClose={() => setPreviewDoc(null)} />
      </div>
    </AppShell>
  );
}
