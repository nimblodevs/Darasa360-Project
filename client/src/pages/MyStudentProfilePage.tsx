import React, { useEffect, useState } from 'react';
import {
  CalendarCheck2,
  Download,
  Eye,
  FileImage,
  FileText,
  GraduationCap,
  Receipt,
} from 'lucide-react';
import type { StudentWithGuardians } from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import {
  DOCUMENT_FORMAT_LABELS,
  DocumentPreviewModal,
  formatDocumentSize,
  safeDocumentDataUrl,
  type DocumentPreviewItem,
} from '../components/DocumentPreviewModal.tsx';
import { LoadingState } from '../components/LoadingState.tsx';
import { PageHeader } from '../components/PageHeader.tsx';
import { APPLICANT_DOCUMENT_TYPES, formatShortDate } from '../components/admissions/applicantUtils.ts';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

interface SelfStudentResponse {
  student: (StudentWithGuardians & { schoolName?: string | null }) | null;
}

export function MyStudentProfilePage() {
  const { user } = useAuth();
  const { navigate } = useRouter();
  const [student, setStudent] = useState<SelfStudentResponse['student']>(null);
  const [loading, setLoading] = useState(true);
  const [previewDoc, setPreviewDoc] = useState<DocumentPreviewItem | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch<SelfStudentResponse>('/students/me')
      .then((res) => {
        if (active) setStudent(res.student ?? null);
      })
      .catch(() => {
        if (active) setStudent(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const docTypeLabel = (type: string) =>
    APPLICANT_DOCUMENT_TYPES.find((o) => o.value === type)?.label ?? type;

  if (loading) {
    return (
      <AppShell title="My Student Profile">
        <div className="space-y-6">
          <PageHeader
            title="My Student Profile"
            subtitle="Student portal profile and attached admission documents"
            icon={GraduationCap}
          />
          <LoadingState label="Loading your student profile…" />
        </div>
      </AppShell>
    );
  }

  if (!student) {
    return (
      <AppShell title="My Student Profile">
        <div className="space-y-6">
          <PageHeader
            title="My Student Profile"
            subtitle="Student portal profile and attached admission documents"
            icon={GraduationCap}
          />
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center max-w-xl mx-auto">
            <GraduationCap className="w-8 h-8 mx-auto text-slate-400" />
            <h2 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              No student profile linked yet
            </h2>
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
              Signed in as {user?.email}. Once an application is approved and enrolled, your student
              profile and attached documents will appear here.
            </p>
            <button
              type="button"
              onClick={() => navigate('/app/my-applications')}
              className="mt-5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white"
            >
              View My Applications
            </button>
          </div>
        </div>
      </AppShell>
    );
  }

  const fullName = [student.firstName, student.middleName, student.lastName]
    .filter(Boolean)
    .join(' ');
  const studentInitials = fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
  const docs = student.documents ?? [];

  return (
    <AppShell
      title="My Student Profile"
      breadcrumb={student.schoolName ?? 'Student'}
    >
      <div className="space-y-6">
        <PageHeader
          title={fullName}
          initials={studentInitials || 'ST'}
          mediaSize="lg"
          meta={[
            <span key="adm" className="font-mono tabular-nums">{student.admissionNumber}</span>,
            `${student.gradeLevel}${student.stream ? ` ${student.stream}` : ''}`,
            student.campusName,
            <span key="st" className="font-medium text-white">Active Student</span>,
          ]}
          actions={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => navigate('/app/my-attendance')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-semibold transition-colors"
              >
                <CalendarCheck2 className="w-3.5 h-3.5" /> My Attendance Calendar
              </button>
              <button
                type="button"
                onClick={() => navigate('/app/my-fees')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-semibold transition-colors"
              >
                <Receipt className="w-3.5 h-3.5" /> View My Fees &amp; Receipts
              </button>
            </div>
          }
          footer={
            <dl className="grid grid-cols-2 lg:grid-cols-4 divide-x divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              <div className="px-5 py-3.5">
                <dt className="text-slate-500 dark:text-slate-400">Admission No.</dt>
                <dd className="mt-1 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {student.admissionNumber}
                </dd>
              </div>
              <div className="px-5 py-3.5">
                <dt className="text-slate-500 dark:text-slate-400">Admission Date</dt>
                <dd className="mt-1 font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {formatShortDate(student.admissionDate)}
                </dd>
              </div>
              <div className="px-5 py-3.5">
                <dt className="text-slate-500 dark:text-slate-400">Date of Birth</dt>
                <dd className="mt-1 font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {formatShortDate(student.dateOfBirth)}
                </dd>
              </div>
              <div className="px-5 py-3.5">
                <dt className="text-slate-500 dark:text-slate-400">Source Application</dt>
                <dd className="mt-1 font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {student.sourceApplicationNumber ?? '—'}
                </dd>
              </div>
            </dl>
          }
        />

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                My Documents
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Documents carried forward from your admission application and on file with the school
              </p>
            </div>
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {docs.length} file{docs.length === 1 ? '' : 's'}
            </span>
          </div>

          {docs.length === 0 ? (
            <div className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No documents are currently attached to your student profile.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {docs.map((doc) => {
                const isPdf = doc.mimeType === 'application/pdf';
                const href = safeDocumentDataUrl(doc.dataUrl);
                return (
                  <li
                    key={doc.id}
                    className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        aria-hidden="true"
                        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                          isPdf
                            ? 'bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400'
                            : 'bg-emerald-50 dark:bg-emerald-950/40 text-[#1B6E1B] dark:text-[#4ade80]'
                        }`}
                      >
                        {isPdf ? <FileText className="w-4 h-4" /> : <FileImage className="w-4 h-4" />}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {docTypeLabel(doc.type)}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {doc.name} · {DOCUMENT_FORMAT_LABELS[doc.mimeType] ?? 'File'} ·{' '}
                          <span className="font-mono tabular-nums">
                            {formatDocumentSize(doc.sizeBytes)}
                          </span>
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewDoc({
                            title: docTypeLabel(doc.type),
                            name: doc.name,
                            mimeType: doc.mimeType,
                            sizeBytes: doc.sizeBytes,
                            dataUrl: doc.dataUrl,
                          })
                        }
                        aria-label={`Preview ${doc.name}`}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      {href && (
                        <a
                          href={href}
                          download={doc.name}
                          aria-label={`Download ${doc.name}`}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Download className="w-4 h-4" />
                        </a>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <DocumentPreviewModal document={previewDoc} onClose={() => setPreviewDoc(null)} />
    </AppShell>
  );
}
