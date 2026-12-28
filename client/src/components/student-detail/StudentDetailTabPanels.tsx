import React, { useMemo, useState } from 'react';
import {
  Activity as ActivityIcon,
  AlertCircle,
  BookOpen,
  Bus,
  CheckCircle2,
  CreditCard,
  FileText,
  Mail,
  Phone,
  Search,
  Trophy,
  UserCheck,
} from 'lucide-react';
import type {
  AcademicYearRecord,
  ClassRecord,
  GuardianRelationship,
  StudentEnrollmentRecord,
  StudentWithGuardians,
  SubjectRecord,
  TermRecord,
} from '@shared/types.ts';

export interface StudentActivityItem {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown>;
  actorEmail: string | null;
  actorName: string | null;
  createdAt: string;
}

export interface StudentAcademicContext {
  academicYears: AcademicYearRecord[];
  terms: TermRecord[];
  classes: ClassRecord[];
  subjects: SubjectRecord[];
  enrollments: StudentEnrollmentRecord[];
}

const RELATIONSHIP_LABEL: Record<GuardianRelationship, string> = {
  MOTHER: 'Mother',
  FATHER: 'Father',
  GUARDIAN: 'Guardian',
  SPONSOR: 'Sponsor',
  OTHER: 'Other',
};

const ACTIVITY_ACTION_LABEL: Record<string, string> = {
  'student.enrolled': 'Student record created',
  'student.updated': 'Student profile updated',
  'student.deleted': 'Student archived',
  'student.restored': 'Student reactivated',
  'student.guardian_linked': 'Guardian linked',
  'student.guardian_unlinked': 'Guardian removed',
  'student.medical_notes_updated': 'Medical notes updated',
  'student.medical_history_added': 'Medical history entry added',
  'student.medical_history_updated': 'Medical history entry updated',
  'student.medical_history_removed': 'Medical history entry removed',
  'student.leave_recorded': 'Sick off / leave recorded',
  'student.leave_updated': 'Sick off / leave updated',
  'student.leave_removed': 'Sick off / leave removed',
  'student.document_added': 'Document uploaded',
  'student.document_removed': 'Document removed',
  'enrollment.placed': 'Placed in class',
  'enrollment.transitioned': 'Enrollment status changed',
  'staff.created': 'Staff profile created',
  'staff.updated': 'Staff profile updated',
  'staff.deleted': 'Staff archived',
  'staff.restored': 'Staff reactivated',
  'staff.assigned': 'Teacher assigned',
  'staff.assignment_removed': 'Teaching assignment removed',
  'staff.medical_notes_updated': 'Medical notes updated',
  'staff.medical_history_added': 'Medical history entry added',
  'staff.medical_history_updated': 'Medical history entry updated',
  'staff.medical_history_removed': 'Medical history entry removed',
  'staff.leave_recorded': 'Sick off / leave recorded',
  'staff.leave_updated': 'Sick off / leave updated',
  'staff.leave_removed': 'Sick off / leave removed',
  'staff.document_added': 'Document uploaded',
  'staff.document_removed': 'Document removed',
};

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

function formatEnrollmentStatus(status: StudentEnrollmentRecord['status']): string {
  return status.charAt(0) + status.slice(1).toLowerCase();
}

function enrollmentStatusClass(status: StudentEnrollmentRecord['status']): string {
  if (status === 'ENROLLED' || status === 'PROMOTED') {
    return 'text-[#228B22] dark:text-[#4ade80] font-medium';
  }
  if (status === 'TRANSFERRED') {
    return 'text-amber-700 dark:text-amber-400 font-medium';
  }
  if (status === 'WITHDRAWN') {
    return 'text-red-600 dark:text-red-400 font-medium';
  }
  return 'text-slate-700 dark:text-slate-300 font-medium';
}

type ActivityCategory = 'profile' | 'status' | 'guardians' | 'enrollment' | 'assignments' | 'medical';

function describeActivity(item: StudentActivityItem): {
  title: string;
  category: ActivityCategory;
  detail?: string;
  reason?: string;
} {
  const meta = item.metadata ?? {};
  const reason = typeof meta.reason === 'string' && meta.reason.trim() ? meta.reason.trim() : undefined;

  if (
    item.action === 'student.medical_notes_updated' ||
    item.action === 'staff.medical_notes_updated'
  ) {
    return {
      title: 'Medical & support notes updated',
      category: 'medical',
      detail: meta.hasNotes === false ? 'Notes cleared' : undefined,
    };
  }

  if (item.action.includes('.medical_history_')) {
    const titleText = typeof meta.title === 'string' ? meta.title : undefined;
    const cat =
      typeof meta.category === 'string' ? meta.category.toLowerCase().replace(/_/g, ' ') : undefined;
    const st = typeof meta.status === 'string' ? meta.status.toLowerCase() : undefined;
    return {
      title: ACTIVITY_ACTION_LABEL[item.action] ?? 'Medical history updated',
      category: 'medical',
      detail: [titleText, cat, st].filter(Boolean).join(' · ') || undefined,
    };
  }

  if (item.action.includes('.leave_')) {
    const lType =
      typeof meta.leaveType === 'string'
        ? meta.leaveType.toLowerCase().replace(/_/g, ' ')
        : undefined;
    const dateRange =
      typeof meta.startDate === 'string' && typeof meta.endDate === 'string'
        ? `${formatDate(meta.startDate)} – ${formatDate(meta.endDate)}`
        : undefined;
    const days =
      typeof meta.daysCount === 'number'
        ? `${meta.daysCount} day${meta.daysCount === 1 ? '' : 's'}`
        : undefined;
    const st = typeof meta.status === 'string' ? meta.status.toLowerCase() : undefined;
    return {
      title: ACTIVITY_ACTION_LABEL[item.action] ?? 'Sick off / leave updated',
      category: 'medical',
      detail: [lType, dateRange, days, st].filter(Boolean).join(' · ') || undefined,
      reason,
    };
  }

  if (item.action === 'student.updated' || item.action === 'staff.updated') {
    const isStaff = item.action === 'staff.updated';
    const subject = isStaff ? 'Staff' : 'Student';
    const newStatus = typeof meta.status === 'string' ? meta.status : undefined;
    if (reason || (typeof meta.previousStatus === 'string' && newStatus && meta.previousStatus !== newStatus)) {
      const from = typeof meta.previousStatus === 'string' ? meta.previousStatus : undefined;
      const to = newStatus;
      const statusTitle =
        to === 'SUSPENDED'
          ? `${subject} suspended`
          : to === 'INACTIVE'
            ? `${subject} deactivated`
            : to === 'ON_LEAVE'
              ? `${subject} marked on leave`
              : to === 'ACTIVE'
                ? `${subject} activated`
                : `${subject} status updated`;
      return {
        title: statusTitle,
        category: 'status',
        detail: from && to ? `${from.toLowerCase().replace(/_/g, ' ')} to ${to.toLowerCase().replace(/_/g, ' ')}` : undefined,
        reason,
      };
    }
    const changedKeys = Array.isArray(meta.changedFields)
      ? meta.changedFields.map(String).join(', ')
      : typeof meta.updatedFields === 'string'
        ? meta.updatedFields
        : undefined;
    return {
      title: `${subject} profile updated`,
      category: 'profile',
      detail: changedKeys ? `Fields updated: ${changedKeys}` : undefined,
      reason,
    };
  }

  if (item.action === 'student.deleted' || item.action === 'staff.deleted') {
    return {
      title: item.action === 'staff.deleted' ? 'Staff archived' : 'Student archived',
      category: 'status',
      detail:
        typeof meta.staffNumber === 'string'
          ? `Staff no. ${meta.staffNumber}`
          : typeof meta.admissionNumber === 'string'
            ? `Admission ${meta.admissionNumber}`
            : undefined,
      reason,
    };
  }

  if (item.action === 'student.restored' || item.action === 'staff.restored') {
    return {
      title: item.action === 'staff.restored' ? 'Staff reactivated' : 'Student reactivated',
      category: 'status',
      detail: 'Returned to active directory',
      reason,
    };
  }

  if (item.action === 'student.guardian_linked') {
    const gName = typeof meta.guardianName === 'string' ? meta.guardianName : undefined;
    const rel = typeof meta.relationship === 'string' ? meta.relationship.toLowerCase() : undefined;
    return {
      title: 'Guardian linked',
      category: 'guardians',
      detail: [gName, rel].filter(Boolean).join(' · ') || undefined,
    };
  }

  if (item.action === 'student.guardian_unlinked') {
    const gName = typeof meta.guardianName === 'string' ? meta.guardianName : undefined;
    return {
      title: 'Guardian removed',
      category: 'guardians',
      detail: gName,
    };
  }

  if (
    item.action === 'staff.document_added' ||
    item.action === 'staff.document_removed' ||
    item.action === 'student.document_added' ||
    item.action === 'student.document_removed'
  ) {
    const docName = typeof meta.name === 'string' ? meta.name : undefined;
    const docType =
      typeof meta.documentType === 'string'
        ? meta.documentType.toLowerCase().replace(/_/g, ' ')
        : undefined;
    return {
      title: ACTIVITY_ACTION_LABEL[item.action] ?? 'Document updated',
      category: 'profile',
      detail: [docType, docName].filter(Boolean).join(' · ') || undefined,
    };
  }

  if (item.entityType === 'teacher_assignment' || item.action.startsWith('staff.assign')) {
    const cls = typeof meta.className === 'string' ? meta.className : undefined;
    const subj = typeof meta.subjectName === 'string' ? meta.subjectName : undefined;
    const role =
      typeof meta.roleType === 'string'
        ? meta.roleType.toLowerCase().replace(/_/g, ' ')
        : undefined;
    return {
      title: ACTIVITY_ACTION_LABEL[item.action] ?? 'Teaching assignment updated',
      category: 'assignments',
      detail: [cls, subj, role].filter(Boolean).join(' · ') || undefined,
    };
  }

  if (item.entityType === 'student_enrollment') {
    const cls = typeof meta.className === 'string' ? meta.className : undefined;
    const yr = typeof meta.academicYearName === 'string' ? meta.academicYearName : undefined;
    const toStatus = typeof meta.status === 'string' ? meta.status.toLowerCase() : undefined;
    return {
      title: ACTIVITY_ACTION_LABEL[item.action] ?? 'Enrollment updated',
      category: 'enrollment',
      detail: [cls, yr, toStatus].filter(Boolean).join(' · ') || undefined,
      reason,
    };
  }

  return {
    title: ACTIVITY_ACTION_LABEL[item.action] ?? item.action.replace(/[._]/g, ' '),
    category: 'profile',
    detail:
      typeof meta.staffNumber === 'string'
        ? `Staff no. ${meta.staffNumber}`
        : typeof meta.admissionNumber === 'string'
          ? `Admission ${meta.admissionNumber}`
          : undefined,
    reason,
  };
}

export function AcademicTabPanel({
  student,
  academic,
  onOpenAcademics,
}: {
  student: StudentWithGuardians;
  academic: StudentAcademicContext;
  onOpenAcademics: () => void;
}) {
  const [subjectFilter, setSubjectFilter] = useState<'ALL' | 'CORE' | 'ELECTIVE'>('ALL');
  const [subjectQuery, setSubjectQuery] = useState('');

  const currentYear =
    academic.academicYears.find((y) => y.isCurrent) ?? academic.academicYears[0] ?? null;
  const currentTerm =
    academic.terms.find((t) => t.isCurrent) ??
    (currentYear ? academic.terms.find((t) => t.academicYearId === currentYear.id) : null) ??
    null;

  const activeEnrollment =
    academic.enrollments.find((e) => e.status === 'ENROLLED') ?? academic.enrollments[0] ?? null;
  const activeCurriculum = activeEnrollment?.curriculumCode ?? null;

  const relevantSubjects = useMemo(() => {
    const active = academic.subjects.filter((s) => s.status === 'ACTIVE' && !s.deletedAt);
    const scoped = activeCurriculum
      ? active.filter(
          (s) => s.curriculumCode === activeCurriculum || s.curriculumCode === 'SHARED'
        )
      : active;
    const byType = scoped.filter((s) => {
      if (subjectFilter === 'CORE') return !s.isElective;
      if (subjectFilter === 'ELECTIVE') return s.isElective;
      return true;
    });
    const q = subjectQuery.trim().toLowerCase();
    if (!q) return byType;
    return byType.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        s.curriculumCode.toLowerCase().includes(q)
    );
  }, [academic.subjects, activeCurriculum, subjectFilter, subjectQuery]);

  return (
    <div className="space-y-6">
      {/* Placement Summary Strip */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
          <div className="px-5 py-4">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Current academic year
            </p>
            <p className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              {currentYear?.name ?? 'Not configured'}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {currentYear
                ? `${formatDate(currentYear.startDate)} – ${formatDate(currentYear.endDate)}`
                : 'No year dates set'}
            </p>
          </div>
          <div className="px-5 py-4 border-l border-slate-200 dark:border-slate-800 lg:border-l-0">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Active term</p>
            <p className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              {currentTerm?.name ?? 'No active term'}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {currentTerm ? currentTerm.status.charAt(0) + currentTerm.status.slice(1).toLowerCase() : '—'}
            </p>
          </div>
          <div className="px-5 py-4">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Current class & stream
            </p>
            <p className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
              {activeEnrollment?.className ??
                `${student.gradeLevel}${student.stream ? ` · ${student.stream}` : ''}`}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {activeEnrollment?.gradeLevelName ?? student.campusName ?? 'Roster placement'}
            </p>
          </div>
          <div className="px-5 py-4 border-l border-slate-200 dark:border-slate-800 lg:border-l-0">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Curriculum</p>
            <p className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              {activeCurriculum ?? 'School default'}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {relevantSubjects.length} active subject{relevantSubjects.length === 1 ? '' : 's'}
            </p>
          </div>
        </div>
      </section>

      {/* Enrollment History */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Enrollment History
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Class placements, promotions, and transitions recorded across academic years
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAcademics}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Open Academics</span>
          </button>
        </div>

        {academic.enrollments.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <BookOpen className="w-7 h-7 text-slate-400 mx-auto" />
            <p className="mt-2.5 text-sm font-medium text-slate-900 dark:text-slate-100">
              No formal class placements yet
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              This student is listed in {student.gradeLevel}
              {student.stream ? ` ${student.stream}` : ''}. Place them in an academic year class
              inside Academics to build their enrollment transcript.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-2.5">Class & Grade</th>
                  <th className="px-5 py-2.5">Academic Year</th>
                  <th className="px-5 py-2.5">Curriculum</th>
                  <th className="px-5 py-2.5">Status</th>
                  <th className="px-5 py-2.5 text-right">Enrolled</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {academic.enrollments.map((enr) => (
                  <tr
                    key={enr.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="px-5 py-3">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        {enr.className ?? 'Assigned class'}
                      </p>
                      {(enr.gradeLevelName || enr.notes) && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {[enr.gradeLevelName, enr.notes].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-3 text-slate-700 dark:text-slate-300">
                      {enr.academicYearName ?? '—'}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-600 dark:text-slate-400">
                      {enr.curriculumCode ?? '—'}
                    </td>
                    <td className="px-5 py-3 text-xs">
                      <span className={enrollmentStatusClass(enr.status)}>
                        {formatEnrollmentStatus(enr.status)}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {formatDate(enr.enrolledAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Curriculum Subjects */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Curriculum Subjects
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {activeCurriculum
                ? `Active subjects mapped to ${activeCurriculum} and shared tracks`
                : 'Active subjects configured for this school'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={subjectQuery}
                onChange={(e) => setSubjectQuery(e.target.value)}
                placeholder="Filter subjects"
                aria-label="Filter curriculum subjects"
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 w-40 sm:w-48 focus-visible:outline-2 focus-visible:outline-[#228B22]"
              />
            </div>
            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
              {(['ALL', 'CORE', 'ELECTIVE'] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setSubjectFilter(opt)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    subjectFilter === opt
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {opt === 'ALL' ? 'All' : opt === 'CORE' ? 'Core' : 'Elective'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {relevantSubjects.length === 0 ? (
          <p className="px-5 py-8 text-sm text-slate-500 dark:text-slate-400 text-center">
            No matching subjects found for this student&apos;s curriculum.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-2.5">Subject</th>
                  <th className="px-5 py-2.5">Code</th>
                  <th className="px-5 py-2.5">Curriculum</th>
                  <th className="px-5 py-2.5">Type</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {relevantSubjects.map((subj) => (
                  <tr
                    key={subj.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="px-5 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                      {subj.name}
                    </td>
                    <td className="px-5 py-2.5 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                      {subj.code}
                    </td>
                    <td className="px-5 py-2.5 text-xs text-slate-600 dark:text-slate-400">
                      {subj.curriculumCode}
                    </td>
                    <td className="px-5 py-2.5 text-xs text-slate-600 dark:text-slate-400">
                      {subj.isElective ? 'Elective' : 'Core'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export function CocurricularTabPanel() {
  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
          Co-curricular & Activities
        </h3>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Clubs, sports teams, house membership, leadership roles, and student awards
        </p>
      </div>
      <div className="px-6 py-12 text-center">
        <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
          <Trophy className="w-5 h-5" />
        </div>
        <h4 className="mt-3.5 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
          No co-curricular records yet
        </h4>
        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
          The co-curricular module is not yet enabled for this school. Once activated, club
          memberships, sports rosters, competitions, and student leadership positions will appear
          here automatically.
        </p>
      </div>
      <div className="border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 bg-slate-50/50 dark:bg-slate-800/20">
        {[
          { label: 'Clubs & Societies', note: 'Debate, science, music, wildlife' },
          { label: 'Sports & Athletics', note: 'Team memberships & fixtures' },
          { label: 'House & Awards', note: 'House allocation & honours' },
        ].map((item) => (
          <div key={item.label} className="px-5 py-3.5">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">{item.label}</p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{item.note}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function TransportTabPanel({
  student,
  onOpenGuardians,
}: {
  student: StudentWithGuardians;
  onOpenGuardians: () => void;
}) {
  const emergencyContacts = student.guardians.filter((g) => g.isEmergencyContact || g.isPrimary);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
      <section className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            School Transport
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Assigned route, pickup & drop-off stop, vehicle details, and term pass status
          </p>
        </div>
        <div className="px-6 py-12 text-center">
          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
            <Bus className="w-5 h-5" />
          </div>
          <h4 className="mt-3.5 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            No transport route assigned
          </h4>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            School transport tracking is not yet enabled for this campus. When routes and fleet
            assignments are configured, pickup stops, driver contacts, and boarding logs will be
            displayed here.
          </p>
        </div>
      </section>

      <aside className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Pickup & Emergency Contacts
          </h3>
          <button
            type="button"
            onClick={onOpenGuardians}
            className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap"
          >
            Manage
          </button>
        </div>
        {emergencyContacts.length === 0 ? (
          <p className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400">
            No emergency contacts linked yet. Add a guardian in Parent/Guardian.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {emergencyContacts.map((g) => (
              <div key={g.linkId} className="px-5 py-3.5">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {g.fullName}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {RELATIONSHIP_LABEL[g.relationship]}
                  {g.isPrimary ? ' · Primary' : ''}
                  {g.isEmergencyContact ? ' · Emergency' : ''}
                </p>
                <p className="mt-1.5 inline-flex items-center gap-1.5 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                  <Phone className="w-3.5 h-3.5 text-slate-400" />
                  {g.phone}
                </p>
              </div>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
}

export function FeesTabPanel({
  student,
  onOpenGuardians,
}: {
  student: StudentWithGuardians;
  onOpenGuardians: () => void;
}) {
  const billingContact =
    student.guardians.find((g) => g.isPrimary) ?? student.guardians[0] ?? null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
      <section className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Fees & Billing
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Term invoices, M-Pesa & bank payments, bursaries, and balance statements
          </p>
        </div>
        <div className="px-6 py-12 text-center">
          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
            <CreditCard className="w-5 h-5" />
          </div>
          <h4 className="mt-3.5 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Finance ledger not connected yet
          </h4>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            No invoices or payment receipts are recorded because the school billing module is not
            yet active. Once connected, term fee balances, payment history, and printable receipts
            will appear here.
          </p>
        </div>
      </section>

      <aside className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Billing Contact
          </h3>
          <button
            type="button"
            onClick={onOpenGuardians}
            className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap"
          >
            View all
          </button>
        </div>
        {billingContact ? (
          <div className="px-5 py-4 space-y-2 text-xs">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {billingContact.fullName}
            </p>
            <p className="text-slate-500 dark:text-slate-400">
              {RELATIONSHIP_LABEL[billingContact.relationship]}
              {billingContact.isPrimary ? ' · Primary guardian' : ''}
            </p>
            <div className="pt-1 space-y-1.5 text-slate-700 dark:text-slate-300">
              <p className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                <Phone className="w-3.5 h-3.5 text-slate-400" />
                {billingContact.phone}
              </p>
              {billingContact.email && (
                <p className="flex items-center gap-1.5 break-all">
                  <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>{billingContact.email}</span>
                </p>
              )}
            </div>
          </div>
        ) : (
          <p className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400">
            Link a primary parent or sponsor to designate a billing contact.
          </p>
        )}
      </aside>
    </div>
  );
}

export function DocumentsTabPanel({ student }: { student: StudentWithGuardians }) {
  const hasVerifiedPhone = student.guardians.some((g) => Boolean(g.phoneVerifiedAt));
  const checklist = [
    {
      label: 'Admission record & number',
      status: 'On file',
      detail: student.admissionNumber,
      complete: Boolean(student.admissionNumber),
    },
    {
      label: 'Date of birth verified',
      status: student.dateOfBirth ? 'Recorded' : 'Missing',
      detail: student.dateOfBirth ? formatDate(student.dateOfBirth) : 'Add in Overview',
      complete: Boolean(student.dateOfBirth),
    },
    {
      label: 'NEMIS UPI identifier',
      status: student.nationalNemisUpi ? 'Recorded' : 'Not provided',
      detail: student.nationalNemisUpi ?? 'Optional national learner identifier',
      complete: Boolean(student.nationalNemisUpi),
    },
    {
      label: 'Guardian contact linked',
      status: student.guardians.length > 0 ? 'Linked' : 'Pending',
      detail:
        student.guardians.length > 0
          ? `${student.guardians.length} contact${student.guardians.length === 1 ? '' : 's'}${hasVerifiedPhone ? ' · phone verified' : ''}`
          : 'Add a guardian in Parent/Guardian',
      complete: student.guardians.length > 0,
    },
    {
      label: 'Medical & support notes',
      status: student.medicalNotes ? 'Recorded' : 'None noted',
      detail: student.medicalNotes ? 'On student profile' : 'No allergies or notes specified',
      complete: Boolean(student.medicalNotes),
    },
  ];

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Student Record Checklist
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Core identity and compliance fields derived from this student&apos;s profile
          </p>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
          {checklist.map((row) => (
            <div
              key={row.label}
              className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-start gap-3 min-w-0">
                {row.complete ? (
                  <CheckCircle2 className="w-4 h-4 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {row.label}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {row.detail}
                  </p>
                </div>
              </div>
              <span
                className={`text-xs whitespace-nowrap ${
                  row.complete
                    ? 'text-[#228B22] dark:text-[#4ade80] font-medium'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {row.status}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Uploaded Files
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Birth certificates, transfer letters, immunisation records, and term reports
          </p>
        </div>
        <div className="px-6 py-10 text-center">
          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
            <FileText className="w-5 h-5" />
          </div>
          <h4 className="mt-3 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Student file storage not enabled yet
          </h4>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Direct document uploads for individual students are coming once campus file storage is
            turned on.
          </p>
        </div>
      </section>
    </div>
  );
}

export function ActivityTabPanel({
  items,
  loading,
  variant = 'student',
}: {
  items: StudentActivityItem[];
  loading: boolean;
  variant?: 'student' | 'staff';
}) {
  const [filter, setFilter] = useState<'all' | ActivityCategory>('all');

  const filterOptions: ReadonlyArray<readonly ['all' | ActivityCategory, string]> =
    variant === 'staff'
      ? [
          ['all', 'All'],
          ['status', 'Status'],
          ['profile', 'Profile'],
          ['assignments', 'Assignments'],
          ['medical', 'Medical & Leave'],
        ]
      : [
          ['all', 'All'],
          ['status', 'Status'],
          ['profile', 'Profile'],
          ['guardians', 'Guardians'],
          ['enrollment', 'Enrollment'],
          ['medical', 'Medical & Leave'],
        ];

  const enriched = useMemo(
    () => items.map((item) => ({ item, ...describeActivity(item) })),
    [items]
  );

  const filtered = useMemo(
    () => (filter === 'all' ? enriched : enriched.filter((entry) => entry.category === filter)),
    [enriched, filter]
  );

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Activity & Audit Trail
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {variant === 'staff'
              ? 'Chronological history of profile updates, status changes, assignments, and medical or leave records'
              : 'Chronological history of profile updates, status changes, guardian links, placements, and medical records'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 overflow-x-auto">
          {filterOptions.map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filter === key
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="divide-y divide-slate-100 dark:divide-slate-800/80 animate-pulse">
          {[0, 1, 2].map((i) => (
            <div key={i} className="px-5 py-4 flex items-center justify-between gap-4">
              <div className="space-y-2">
                <div className="h-3.5 w-44 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-3 w-64 rounded bg-slate-100 dark:bg-slate-800/60" />
              </div>
              <div className="h-3 w-28 rounded bg-slate-200 dark:bg-slate-800" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="px-6 py-10 text-center">
          <ActivityIcon className="w-7 h-7 text-slate-400 mx-auto" />
          <p className="mt-2.5 text-sm font-medium text-slate-900 dark:text-slate-100">
            No activity recorded{filter !== 'all' ? ' for this category' : ''}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {variant === 'staff'
              ? 'Changes to this staff member’s profile, status, assignments, or medical records are logged automatically.'
              : 'Changes to this student’s profile, status, guardians, or medical records are logged automatically.'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
          {filtered.map(({ item, title, detail, reason }) => (
            <div
              key={item.id}
              className="px-5 py-4 flex flex-wrap items-start justify-between gap-4"
            >
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{title}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="inline-flex items-center gap-1">
                    <UserCheck className="w-3 h-3 text-slate-400" />
                    {item.actorName ?? item.actorEmail ?? 'System'}
                  </span>
                  {detail && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{detail}</span>
                    </>
                  )}
                </p>
                {reason && (
                  <p className="mt-1.5 text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 rounded-lg px-3 py-2 max-w-2xl">
                    <span className="font-medium text-slate-500 dark:text-slate-400">Reason: </span>
                    {reason}
                  </p>
                )}
              </div>
              <time
                dateTime={item.createdAt}
                className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0"
              >
                {formatDateTime(item.createdAt)}
              </time>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
