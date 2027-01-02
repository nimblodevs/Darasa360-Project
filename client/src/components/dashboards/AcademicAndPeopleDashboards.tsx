import React, { useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  BookOpenCheck,
  Briefcase,
  CalendarCheck2,
  ClipboardCheck,
  ClipboardList,
  GraduationCap,
  HeartPulse,
  Receipt,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { useAuth } from '../../lib/authContext.tsx';
import { useRouter } from '../../lib/router.tsx';
import { PAGE_HEADER_PRIMARY_BTN, PAGE_HEADER_SECONDARY_BTN, PageHeader } from '../PageHeader.tsx';
import {
  ActionListPanel,
  KpiStrip,
  QuickModuleGrid,
  formatKes,
  formatShortDate,
  formatShortTime,
  getEntityInitials,
  getGreeting,
  humanizeLabel,
  type DashboardActionRow,
  type DashboardKpi,
} from './RoleDashboardParts.tsx';

interface CbaAssessmentItem {
  id: string;
  title: string | null;
  learningArea: string;
  gradeLevel: string;
  term: string;
  distribution: { EE: number; ME: number; AE: number; BE: number; totalScored: number; averagePercentage: number };
}

interface AttendanceOverview {
  overallAttendanceRate: number;
  chronicFlaggedCount: number;
  studentsTrackedCount: number;
  totals: { present: number; absent: number; late: number; sickBay: number; sentHome: number };
  classBreakdown: Array<{ classSectionId: string; className: string; attendanceRate: number; absentCount: number }>;
}

interface AssignmentOverview {
  totalPublishedAssignments: number;
  overallCompletionRate: number;
  overdueRate: number;
  pendingTeacherReviewsCount: number;
}

interface AcademicsResponse {
  academicYears: Array<{ id: string; name: string; isActive?: boolean; status?: string }>;
  classes: Array<{ id: string; name: string; gradeLevelName?: string; studentCount?: number }>;
  subjects: unknown[];
}

interface ApplicantStats {
  total: number;
  submitted: number;
  underReview: number;
  interviewScheduled: number;
  waitlisted: number;
  approved: number;
  enrolled?: number;
}

interface ApplicantRow {
  id: string;
  applicationNumber?: string;
  fullName?: string;
  firstName?: string;
  lastName?: string;
  targetGradeLevel?: string;
  status: string;
  createdAt?: string;
}

interface StaffAlertRow {
  id?: string;
  staffName?: string;
  documentType?: string;
  severity: 'EXPIRED' | 'EXPIRING_SOON' | string;
  expiryDate?: string;
}

interface StaffLeaveRow {
  id: string;
  staffName?: string;
  leaveType?: string;
  status: string;
  startDate?: string;
  daysRequested?: number;
}

interface GateReleaseRow {
  id: string;
  passCode?: string;
  studentName?: string;
  reason?: string;
  status: string;
  createdAt?: string;
}

function getFirstName(fullName?: string | null): string {
  const raw = (fullName ?? '').trim();
  return raw ? raw.split(/\s+/)[0] : 'there';
}

export function AcademicHeadDashboard({ logoUrl }: { logoUrl?: string | null }) {
  const { user, activeContext } = useAuth();
  const { navigate } = useRouter();
  const schoolId = activeContext?.schoolId ?? null;
  const entityName = activeContext?.schoolName ?? activeContext?.organizationName ?? 'Darasa360°';

  const [loading, setLoading] = useState(true);
  const [academics, setAcademics] = useState<AcademicsResponse | null>(null);
  const [cbaList, setCbaList] = useState<CbaAssessmentItem[]>([]);
  const [attendance, setAttendance] = useState<AttendanceOverview | null>(null);
  const [assignments, setAssignments] = useState<AssignmentOverview | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!schoolId) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const [acadRes, cbaRes, attRes, asgRes] = await Promise.all([
          apiFetch<AcademicsResponse>(`/schools/${schoolId}/academics`).catch(() => null),
          apiFetch<{ assessments: CbaAssessmentItem[] }>(`/v1/academics/cba/schools/${schoolId}`).catch(() => null),
          apiFetch<AttendanceOverview>('/v1/attendance/analytics/overview').catch(() => null),
          apiFetch<AssignmentOverview>('/v1/assignments/analytics/overview').catch(() => null),
        ]);
        if (cancelled) return;
        setAcademics(acadRes);
        setCbaList(cbaRes?.assessments ?? []);
        setAttendance(attRes);
        setAssignments(asgRes);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [schoolId]);

  const kpis: DashboardKpi[] = [
    {
      label: 'Attendance rate',
      value: attendance ? `${attendance.overallAttendanceRate}%` : loading ? null : '—',
      hint: attendance ? `${attendance.chronicFlaggedCount} chronic alerts` : 'Term roll-call monitor',
      path: '/app/attendance/monitor',
    },
    {
      label: 'Coursework completion',
      value: assignments ? `${assignments.overallCompletionRate}%` : loading ? null : '—',
      hint: assignments ? `${assignments.pendingTeacherReviewsCount} pending reviews` : 'Published assignments',
      path: '/app/assignments/analytics',
    },
    {
      label: 'KNEC CBA assessments',
      value: loading ? null : cbaList.length,
      hint: `${cbaList.reduce((acc, a) => acc + (a.distribution?.totalScored ?? 0), 0)} learner scores logged`,
      path: '/app/academics/cba',
    },
    {
      label: 'Classes & subjects',
      value: academics ? academics.classes.length : loading ? null : '—',
      hint: academics ? `${academics.subjects.length} subjects configured` : 'Academic structure',
      path: '/app/academics/classes',
    },
  ];

  const cbaRows: DashboardActionRow[] = cbaList.slice(0, 6).map((a) => ({
    id: a.id,
    title: a.title || a.learningArea,
    meta: `${a.gradeLevel} · ${a.learningArea} · ${a.term}`,
    rightText: a.distribution.totalScored > 0 ? `${a.distribution.averagePercentage}% avg` : 'Not scored',
    rightTone: a.distribution.totalScored > 0 ? (a.distribution.averagePercentage >= 60 ? 'good' : 'warn') : 'neutral',
    progressRatio: a.distribution.totalScored > 0 ? a.distribution.averagePercentage / 100 : undefined,
    path: '/app/academics/cba',
  }));

  const attRows: DashboardActionRow[] = (attendance?.classBreakdown ?? []).slice(0, 6).map((c) => ({
    id: c.classSectionId,
    title: c.className,
    meta: `${c.absentCount} absences recorded this term`,
    rightText: `${c.attendanceRate}%`,
    rightTone: c.attendanceRate >= 90 ? 'good' : c.attendanceRate >= 80 ? 'warn' : 'bad',
    progressRatio: c.attendanceRate / 100,
    path: '/app/attendance/monitor',
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        logoUrl={logoUrl ?? undefined}
        logoAlt={entityName}
        initials={getEntityInitials(entityName)}
        mediaSize="lg"
        eyebrow={`${getGreeting()}, ${getFirstName(user?.fullName)} · Academic oversight`}
        title={entityName}
        meta={['Academic Dean / HOD', activeContext?.campusName ?? 'School-wide']}
        actions={
          <>
            <button type="button" onClick={() => navigate('/app/academics/cba')} className={PAGE_HEADER_PRIMARY_BTN}>
              <Award className="w-3.5 h-3.5" />
              <span>KNEC CBA</span>
            </button>
            <button type="button" onClick={() => navigate('/app/exams')} className={PAGE_HEADER_SECONDARY_BTN}>
              <ClipboardList className="w-3.5 h-3.5" />
              <span>Exams & marks</span>
            </button>
          </>
        }
      />

      <KpiStrip items={kpis} loading={loading} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <ActionListPanel
          className="lg:col-span-7"
          title="KNEC CBA progress"
          subtitle="School-Based Assessments and average performance levels."
          viewAllPath="/app/academics/cba"
          rows={cbaRows}
          loading={loading}
          emptyTitle="No CBA assessments created"
          emptyBody="Create an assessment to record CBC project, practical, or portfolio scores."
          emptyActionLabel="Open KNEC CBA"
          emptyActionPath="/app/academics/cba"
        />
        <ActionListPanel
          className="lg:col-span-5"
          title="Attendance watch by class"
          subtitle="Classes ordered from lowest to highest attendance rate."
          viewAllPath="/app/attendance/monitor"
          rows={attRows}
          loading={loading}
          emptyTitle="No attendance records yet"
          emptyBody="Daily register submissions will populate class attendance insights here."
        />
      </div>

      <QuickModuleGrid
        title="Academic management"
        items={[
          { title: 'Academics Structure', description: 'Years, terms, curricula, grade levels, classes, and streams.', path: '/app/academics', icon: BookOpen },
          { title: 'KNEC CBA Assessments', description: 'Record EE/ME/AE/BE levels and export KNEC CSV registers.', path: '/app/academics/cba', icon: Award },
          { title: 'Coursework & Workload', description: 'Review published homework and class workload balance.', path: '/app/assignments/analytics', icon: BookOpenCheck },
          { title: 'Campus Attendance Monitor', description: 'Track daily cutoffs, overrides, and chronic absenteeism.', path: '/app/attendance/monitor', icon: CalendarCheck2 },
          { title: 'Exams & Marks', description: 'Moderate term marks and exam cycle readiness.', path: '/app/exams', icon: ClipboardList },
          { title: 'Staff Assignments', description: 'Manage teacher allocations across subjects and streams.', path: '/app/staff/assignments', icon: Users },
        ]}
      />
    </div>
  );
}

export function TeacherDashboard({ logoUrl }: { logoUrl?: string | null }) {
  const { user, activeContext } = useAuth();
  const { navigate } = useRouter();
  const schoolId = activeContext?.schoolId ?? null;
  const entityName = activeContext?.schoolName ?? activeContext?.organizationName ?? 'Darasa360°';

  const [loading, setLoading] = useState(true);
  const [classes, setClasses] = useState<Array<{ id: string; name: string; gradeLevelName?: string; studentCount?: number }>>([]);
  const [cbaList, setCbaList] = useState<CbaAssessmentItem[]>([]);
  const [assignments, setAssignments] = useState<AssignmentOverview | null>(null);
  const [studentTotal, setStudentTotal] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!schoolId) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const [acadRes, cbaRes, asgRes, stuRes] = await Promise.all([
          apiFetch<AcademicsResponse>(`/schools/${schoolId}/academics`).catch(() => null),
          apiFetch<{ assessments: CbaAssessmentItem[] }>(`/v1/academics/cba/schools/${schoolId}`).catch(() => null),
          apiFetch<AssignmentOverview>('/v1/assignments/analytics/overview').catch(() => null),
          apiFetch<{ total: number }>(`/schools/${schoolId}/students?limit=1`).catch(() => null),
        ]);
        if (cancelled) return;
        setClasses(acadRes?.classes ?? []);
        setCbaList(cbaRes?.assessments ?? []);
        setAssignments(asgRes);
        setStudentTotal(stuRes?.total ?? null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [schoolId]);

  const kpis: DashboardKpi[] = [
    { label: 'Pending reviews', value: assignments ? assignments.pendingTeacherReviewsCount : loading ? null : 0, hint: 'Student submissions awaiting feedback', path: '/app/assignments' },
    { label: 'Active assignments', value: assignments ? assignments.totalPublishedAssignments : loading ? null : 0, hint: assignments ? `${assignments.overallCompletionRate}% completed` : 'Coursework hub', path: '/app/assignments' },
    { label: 'CBA assessments', value: loading ? null : cbaList.length, hint: 'CBC projects & practicals', path: '/app/academics/cba' },
    { label: 'Learners in scope', value: studentTotal === null ? (loading ? null : '—') : studentTotal, hint: `${classes.length} classes in school`, path: '/app/students/list' },
  ];

  const maxStudents = classes.reduce((m, c) => Math.max(m, c.studentCount ?? 0), 1);
  const classRows: DashboardActionRow[] = classes.slice(0, 6).map((c) => ({
    id: c.id,
    title: c.name,
    meta: c.gradeLevelName || 'Class stream',
    rightText: `${c.studentCount ?? 0} learners`,
    progressRatio: (c.studentCount ?? 0) / maxStudents,
    path: '/app/attendance',
  }));

  const cbaRows: DashboardActionRow[] = cbaList.slice(0, 5).map((a) => ({
    id: a.id,
    title: a.title || a.learningArea,
    meta: `${a.gradeLevel} · ${a.term}`,
    rightText: `${a.distribution.totalScored} scored`,
    rightTone: a.distribution.totalScored > 0 ? 'good' : 'warn',
    path: '/app/academics/cba',
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        logoUrl={logoUrl ?? undefined}
        logoAlt={entityName}
        initials={getEntityInitials(entityName)}
        mediaSize="lg"
        eyebrow={`${getGreeting()}, ${getFirstName(user?.fullName)} · Teaching desk`}
        title={entityName}
        meta={['Teacher', activeContext?.campusName ?? 'Campus scope']}
        actions={
          <>
            <button type="button" onClick={() => navigate('/app/attendance')} className={PAGE_HEADER_PRIMARY_BTN}>
              <CalendarCheck2 className="w-3.5 h-3.5" />
              <span>Take attendance</span>
            </button>
            <button type="button" onClick={() => navigate('/app/assignments')} className={PAGE_HEADER_SECONDARY_BTN}>
              <BookOpenCheck className="w-3.5 h-3.5" />
              <span>Coursework</span>
            </button>
          </>
        }
      />

      <KpiStrip items={kpis} loading={loading} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <ActionListPanel
          className="lg:col-span-7"
          title="Classes & daily roll-call"
          subtitle="Jump straight into attendance or learner rosters."
          viewAllPath="/app/attendance"
          rows={classRows}
          loading={loading}
          emptyTitle="No classes available"
          emptyBody="Classes configured in Academics will appear here for roll-call."
        />
        <ActionListPanel
          className="lg:col-span-5"
          title="KNEC CBA scorecards"
          subtitle="Open an assessment to enter scores or download CSV."
          viewAllPath="/app/academics/cba"
          rows={cbaRows}
          loading={loading}
          emptyTitle="No CBA assessments yet"
          emptyBody="Your school's School-Based Assessments will appear here."
        />
      </div>

      <QuickModuleGrid
        title="Classroom tools"
        items={[
          { title: 'Attendance Register', description: 'Record morning and afternoon roll-call sessions.', path: '/app/attendance', icon: CalendarCheck2 },
          { title: 'Coursework', description: 'Assign homework, review submissions, and track late work.', path: '/app/assignments', icon: BookOpenCheck },
          { title: 'KNEC CBA', description: 'Capture CBC project and practical scores with EE–BE bands.', path: '/app/academics/cba', icon: Award },
          { title: 'Exams & Marks', description: 'Enter exam cycle marks and remarks.', path: '/app/exams', icon: ClipboardList },
          { title: 'Leave Notes Queue', description: 'Review guardian absence and early-pickup notes.', path: '/app/leave-requests', icon: UserCheck },
          { title: 'My Payslips', description: 'View monthly payslips and KRA P9A statements.', path: '/app/my-payslips', icon: Receipt },
        ]}
      />
    </div>
  );
}

export function AdmissionsDashboard({ logoUrl }: { logoUrl?: string | null }) {
  const { user, activeContext } = useAuth();
  const { navigate } = useRouter();
  const schoolId = activeContext?.schoolId ?? null;
  const entityName = activeContext?.schoolName ?? activeContext?.organizationName ?? 'Darasa360°';

  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<ApplicantStats | null>(null);
  const [applicants, setApplicants] = useState<ApplicantRow[]>([]);
  const [studentTotal, setStudentTotal] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!schoolId) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const [appRes, stuRes] = await Promise.all([
          apiFetch<{ items: ApplicantRow[]; stats: ApplicantStats }>(`/schools/${schoolId}/applicants?limit=8`).catch(() => null),
          apiFetch<{ total: number }>(`/schools/${schoolId}/students?limit=1`).catch(() => null),
        ]);
        if (cancelled) return;
        setStats(appRes?.stats ?? null);
        setApplicants(appRes?.items ?? []);
        setStudentTotal(stuRes?.total ?? null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [schoolId]);

  const kpis: DashboardKpi[] = [
    { label: 'Total applicants', value: stats ? stats.total : loading ? null : '—', hint: `${stats?.submitted ?? 0} newly submitted`, path: '/app/applicants' },
    { label: 'Under review', value: stats ? stats.underReview + stats.interviewScheduled : loading ? null : '—', hint: `${stats?.interviewScheduled ?? 0} interviews scheduled`, path: '/app/applicants' },
    { label: 'Approved & waitlisted', value: stats ? stats.approved + stats.waitlisted : loading ? null : '—', hint: `${stats?.approved ?? 0} ready to enroll`, path: '/app/applicants' },
    { label: 'Enrolled learners', value: studentTotal === null ? (loading ? null : '—') : studentTotal, hint: 'Active student directory', path: '/app/students/list' },
  ];

  const appRows: DashboardActionRow[] = applicants.map((a) => {
    const name = a.fullName || [a.firstName, a.lastName].filter(Boolean).join(' ') || 'Applicant';
    return {
      id: a.id,
      title: name,
      meta: [a.applicationNumber, a.targetGradeLevel, formatShortTime(a.createdAt)].filter(Boolean).join(' · '),
      rightText: humanizeLabel(a.status),
      rightTone: a.status === 'APPROVED' || a.status === 'ENROLLED' ? 'good' : a.status === 'REJECTED' || a.status === 'WITHDRAWN' ? 'bad' : 'warn',
      path: `/app/applicants/${encodeURIComponent(a.id)}`,
    };
  });

  const pipelineRows: DashboardActionRow[] = stats
    ? [
        { id: 'submitted', title: 'Submitted', meta: 'Awaiting initial review', rightText: String(stats.submitted), progressRatio: stats.total ? stats.submitted / stats.total : 0, path: '/app/applicants' },
        { id: 'review', title: 'Under review', meta: 'Document and slot checks', rightText: String(stats.underReview), progressRatio: stats.total ? stats.underReview / stats.total : 0, path: '/app/applicants' },
        { id: 'interview', title: 'Interview scheduled', meta: 'Upcoming assessment slots', rightText: String(stats.interviewScheduled), progressRatio: stats.total ? stats.interviewScheduled / stats.total : 0, path: '/app/applicants' },
        { id: 'approved', title: 'Approved', meta: 'Ready to convert to enrolled students', rightText: String(stats.approved), rightTone: 'good', progressRatio: stats.total ? stats.approved / stats.total : 0, path: '/app/applicants' },
      ]
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        logoUrl={logoUrl ?? undefined}
        logoAlt={entityName}
        initials={getEntityInitials(entityName)}
        mediaSize="lg"
        eyebrow={`${getGreeting()}, ${getFirstName(user?.fullName)} · Admissions desk`}
        title={entityName}
        meta={['Admissions Officer', activeContext?.campusName ?? 'School-wide']}
        actions={
          <>
            <button type="button" onClick={() => navigate('/app/applicants')} className={PAGE_HEADER_PRIMARY_BTN}>
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>Review applicants</span>
            </button>
            <button type="button" onClick={() => navigate('/app/students/new')} className={PAGE_HEADER_SECONDARY_BTN}>
              <UserPlus className="w-3.5 h-3.5" />
              <span>Add student</span>
            </button>
          </>
        }
      />

      <KpiStrip items={kpis} loading={loading} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <ActionListPanel
          className="lg:col-span-7"
          title="Recent applications"
          subtitle="Click an applicant to review documents, schedule interviews, or enroll."
          viewAllPath="/app/applicants"
          rows={appRows}
          loading={loading}
          emptyTitle="No applications received yet"
          emptyBody="Share the application form link to start receiving new learner submissions."
          emptyActionLabel="Open application form"
          emptyActionPath="/app/apply"
        />
        <ActionListPanel
          className="lg:col-span-5"
          title="Pipeline stages"
          subtitle="Applicant volume by workflow stage."
          viewAllPath="/app/applicants"
          rows={pipelineRows}
          loading={loading}
          emptyTitle="Pipeline empty"
          emptyBody="Stages populate automatically as applications arrive."
        />
      </div>

      <QuickModuleGrid
        title="Admissions & records"
        items={[
          { title: 'Applicants', description: 'Process applications, interviews, waitlists, and enrollment.', path: '/app/applicants', icon: ClipboardCheck },
          { title: 'Student List', description: 'Browse enrolled learners and campus placements.', path: '/app/students/list', icon: GraduationCap },
          { title: 'Parents & Guardians', description: 'Maintain guardian records and linked student accounts.', path: '/app/guardians', icon: Users },
        ]}
      />
    </div>
  );
}

export function HrDashboard({ logoUrl }: { logoUrl?: string | null }) {
  const { user, activeContext } = useAuth();
  const { navigate } = useRouter();
  const schoolId = activeContext?.schoolId ?? null;
  const entityName = activeContext?.schoolName ?? activeContext?.organizationName ?? 'Darasa360°';

  const [loading, setLoading] = useState(true);
  const [staffCount, setStaffCount] = useState<number | null>(null);
  const [alerts, setAlerts] = useState<{ expiredCount: number; expiringSoonCount: number; alerts: StaffAlertRow[] } | null>(null);
  const [leaves, setLeaves] = useState<StaffLeaveRow[]>([]);
  const [exitCount, setExitCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!schoolId) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const [stRes, alRes, lvRes, exRes] = await Promise.all([
          apiFetch<{ staff: unknown[] }>(`/schools/${schoolId}/staff`).catch(() => null),
          apiFetch<{ expiredCount: number; expiringSoonCount: number; alerts: StaffAlertRow[] }>(
            `/schools/${schoolId}/staff/compliance-alerts?days=30`
          ).catch(() => null),
          apiFetch<{ requests: StaffLeaveRow[] }>(`/schools/${schoolId}/staff/leave-requests`).catch(() => null),
          apiFetch<{ exitCases: unknown[] }>(`/schools/${schoolId}/hr/exit-cases`).catch(() => null),
        ]);
        if (cancelled) return;
        setStaffCount(stRes?.staff?.length ?? null);
        setAlerts(alRes);
        setLeaves(lvRes?.requests ?? []);
        setExitCount(exRes?.exitCases?.length ?? 0);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [schoolId]);

  const pendingLeaves = leaves.filter((l) => l.status === 'PENDING' || l.status === 'SUBMITTED');

  const kpis: DashboardKpi[] = [
    { label: 'Staff members', value: staffCount === null ? (loading ? null : '—') : staffCount, hint: 'Active directory headcount', path: '/app/staff/list' },
    { label: 'Compliance alerts', value: alerts ? alerts.expiredCount + alerts.expiringSoonCount : loading ? null : '—', hint: alerts ? `${alerts.expiredCount} expired · ${alerts.expiringSoonCount} soon` : 'TSC, ID, and contract renewals', path: '/app/staff/list?tab=alerts' },
    { label: 'Pending leave requests', value: loading ? null : pendingLeaves.length, hint: `${leaves.length} total requests`, path: '/app/staff/list?tab=leaves' },
    { label: 'Exit clearances', value: loading ? null : exitCount, hint: 'Active offboarding cases', path: '/app/staff/list?tab=offboarding' },
  ];

  const leaveRows: DashboardActionRow[] = leaves.slice(0, 6).map((l) => ({
    id: l.id,
    title: l.staffName || 'Staff member',
    meta: `${humanizeLabel(l.leaveType)} · ${formatShortDate(l.startDate)}${l.daysRequested ? ` · ${l.daysRequested}d` : ''}`,
    rightText: humanizeLabel(l.status),
    rightTone: l.status === 'APPROVED' ? 'good' : l.status === 'REJECTED' ? 'bad' : 'warn',
    path: '/app/staff/list?tab=leaves',
  }));

  const alertRows: DashboardActionRow[] = (alerts?.alerts ?? []).slice(0, 6).map((a, idx) => ({
    id: a.id ?? `alert-${idx}`,
    title: a.staffName || 'Staff document',
    meta: `${humanizeLabel(a.documentType)} · ${formatShortDate(a.expiryDate)}`,
    rightText: a.severity === 'EXPIRED' ? 'Expired' : 'Expiring',
    rightTone: a.severity === 'EXPIRED' ? 'bad' : 'warn',
    path: '/app/staff/list?tab=alerts',
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        logoUrl={logoUrl ?? undefined}
        logoAlt={entityName}
        initials={getEntityInitials(entityName)}
        mediaSize="lg"
        eyebrow={`${getGreeting()}, ${getFirstName(user?.fullName)} · Human Resources`}
        title={entityName}
        meta={['HR Officer', activeContext?.campusName ?? 'School-wide']}
        actions={
          <>
            <button type="button" onClick={() => navigate('/app/staff/new')} className={PAGE_HEADER_PRIMARY_BTN}>
              <UserPlus className="w-3.5 h-3.5" />
              <span>Add staff</span>
            </button>
            <button type="button" onClick={() => navigate('/app/payroll')} className={PAGE_HEADER_SECONDARY_BTN}>
              <Wallet className="w-3.5 h-3.5" />
              <span>Payroll</span>
            </button>
          </>
        }
      />

      <KpiStrip items={kpis} loading={loading} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <ActionListPanel
          className="lg:col-span-7"
          title="Staff leave requests"
          subtitle="Review pending annual, sick, and compassionate leave."
          viewAllPath="/app/staff/list?tab=leaves"
          rows={leaveRows}
          loading={loading}
          emptyTitle="No leave requests"
          emptyBody="Staff leave applications will appear here for HR review."
        />
        <ActionListPanel
          className="lg:col-span-5"
          title="Compliance renewals"
          subtitle="Expired or expiring contracts and credentials (30d window)."
          viewAllPath="/app/staff/list?tab=alerts"
          rows={alertRows}
          loading={loading}
          emptyTitle="No compliance alerts"
          emptyBody="All tracked staff credentials and contracts are up to date."
        />
      </div>

      <QuickModuleGrid
        title="HR & payroll workspace"
        items={[
          { title: 'Staff Directory', description: 'Profiles, contracts, documents, and status management.', path: '/app/staff/list', icon: Briefcase },
          { title: 'Compliance Alerts', description: 'Track expiring IDs, TSC numbers, and contract dates.', path: '/app/staff/list?tab=alerts', icon: ShieldAlert },
          { title: 'Leave & Holidays', description: 'Manage leave policies, public holidays, and approvals.', path: '/app/staff/list?tab=policies', icon: CalendarCheck2 },
          { title: 'Exit Clearances', description: 'Coordinate library, asset, and payroll offboarding.', path: '/app/staff/list?tab=offboarding', icon: ShieldCheck },
          { title: 'Payroll Runs', description: 'Prepare statutory deductions and monthly disbursement.', path: '/app/payroll/runs', icon: Wallet },
          { title: 'Staff Profiles (Payroll)', description: 'Maintain bank, NSSF, SHIF, and loan recovery setups.', path: '/app/payroll/profiles', icon: Users },
        ]}
      />
    </div>
  );
}

export function NurseDashboard({ logoUrl }: { logoUrl?: string | null }) {
  const { user, activeContext } = useAuth();
  const { navigate } = useRouter();
  const schoolId = activeContext?.schoolId ?? null;
  const entityName = activeContext?.schoolName ?? activeContext?.organizationName ?? 'Darasa360°';

  const [loading, setLoading] = useState(true);
  const [studentTotal, setStudentTotal] = useState<number | null>(null);
  const [pendingLeaveCount, setPendingLeaveCount] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!schoolId) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const [stuRes, leaveRes] = await Promise.all([
          apiFetch<{ total: number }>(`/schools/${schoolId}/students?limit=1`).catch(() => null),
          apiFetch<{ leaveRequests: unknown[] }>('/v1/leave-requests?status=pending').catch(() => null),
        ]);
        if (cancelled) return;
        setStudentTotal(stuRes?.total ?? null);
        setPendingLeaveCount(leaveRes?.leaveRequests?.length ?? null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [schoolId]);

  const kpis: DashboardKpi[] = [
    { label: 'Learners in care', value: studentTotal === null ? (loading ? null : '—') : studentTotal, hint: 'Student directory & medical records', path: '/app/students/list' },
    { label: 'Pending sick/leave notes', value: pendingLeaveCount === null ? (loading ? null : '—') : pendingLeaveCount, hint: 'Parent leave & sick-bay requests', path: '/app/leave-requests' },
    { label: 'Gate & welfare desk', value: 'Open', hint: 'Log sick-bay & sent-home overrides', path: '/app/attendance/gate' },
    { label: 'My payslips', value: 'Self', hint: 'Personal salary & P9A statements', path: '/app/my-payslips' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        logoUrl={logoUrl ?? undefined}
        logoAlt={entityName}
        initials={getEntityInitials(entityName)}
        mediaSize="lg"
        eyebrow={`${getGreeting()}, ${getFirstName(user?.fullName)} · Health & welfare`}
        title={entityName}
        meta={['School Nurse / Matron', activeContext?.campusName ?? 'Campus scope']}
        actions={
          <>
            <button type="button" onClick={() => navigate('/app/attendance/gate')} className={PAGE_HEADER_PRIMARY_BTN}>
              <HeartPulse className="w-3.5 h-3.5" />
              <span>Gate & welfare</span>
            </button>
            <button type="button" onClick={() => navigate('/app/leave-requests')} className={PAGE_HEADER_SECONDARY_BTN}>
              <CalendarCheck2 className="w-3.5 h-3.5" />
              <span>Sick & leave notes</span>
            </button>
          </>
        }
      />

      <KpiStrip items={kpis} loading={loading} />

      <QuickModuleGrid
        title="Health & welfare tools"
        items={[
          { title: 'Gate & Welfare Overrides', description: 'Record sick-bay admissions, medical departures, and check-ins.', path: '/app/attendance/gate', icon: HeartPulse },
          { title: 'Sick Notes & Leave Queue', description: 'Review parent-submitted medical and leave requests for learners.', path: '/app/leave-requests', icon: CalendarCheck2 },
          { title: 'Student Medical Directory', description: 'Access learner profiles, allergies, and emergency contacts.', path: '/app/students/list', icon: GraduationCap },
          { title: 'Medical Store & Requisitions', description: 'Check infirmary supplies and request medical stock replenishment.', path: '/app/procurement?tab=requisitions', icon: ClipboardList },
          { title: 'My Staff Portal', description: 'Manage personal leave requests and payslips.', path: '/app/my-staff', icon: Briefcase },
        ]}
      />
    </div>
  );
}

export function StaffSelfDashboard({ logoUrl }: { logoUrl?: string | null }) {
  const { user, activeContext } = useAuth();
  const { navigate } = useRouter();
  const entityName = activeContext?.schoolName ?? activeContext?.organizationName ?? 'Darasa360°';

  const [loading, setLoading] = useState(true);
  const [leaveBalances, setLeaveBalances] = useState<Array<{ leaveType: string; remainingDays?: number; availableDays?: number; entitledDays?: number }>>([]);
  const [leaveRequests, setLeaveRequests] = useState<StaffLeaveRow[]>([]);
  const [payslips, setPayslips] = useState<Array<{ entryId: string; periodMonth?: number; periodYear?: number; netPay?: number; netPayCents?: number; status?: string }>>([]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const [lvRes, psRes] = await Promise.all([
          apiFetch<{ balances: Array<{ leaveType: string; remainingDays?: number; availableDays?: number; entitledDays?: number }>; requests: StaffLeaveRow[] }>(
            '/staff/me/leave-summary'
          ).catch(() => null),
          apiFetch<Array<{ entryId: string; periodMonth?: number; periodYear?: number; netPay?: number; netPayCents?: number; status?: string }>>(
            '/v1/payroll/me/payslips'
          ).catch(() => []),
        ]);
        if (cancelled) return;
        setLeaveBalances(lvRes?.balances ?? []);
        setLeaveRequests(lvRes?.requests ?? []);
        setPayslips(Array.isArray(psRes) ? psRes : []);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const annual = leaveBalances.find((b) => b.leaveType.toLowerCase().includes('annual')) ?? leaveBalances[0];
  const latestSlip = payslips[0];
  const latestNet =
    latestSlip && typeof latestSlip.netPayCents === 'number'
      ? formatKes(latestSlip.netPayCents / 100)
      : latestSlip && typeof latestSlip.netPay === 'number'
        ? formatKes(latestSlip.netPay)
        : null;

  const kpis: DashboardKpi[] = [
    {
      label: 'Leave balance',
      value: annual ? `${annual.remainingDays ?? annual.availableDays ?? 0} days` : loading ? null : '—',
      hint: annual ? humanizeLabel(annual.leaveType) : 'Available leave days',
      path: '/app/my-staff',
    },
    {
      label: 'Leave requests',
      value: loading ? null : leaveRequests.length,
      hint: `${leaveRequests.filter((r) => r.status === 'PENDING' || r.status === 'SUBMITTED').length} pending review`,
      path: '/app/my-staff',
    },
    {
      label: 'Latest net pay',
      value: latestNet ?? (loading ? null : '—'),
      hint: latestSlip ? `${latestSlip.periodMonth ?? ''}/${latestSlip.periodYear ?? ''}` : 'No payslips yet',
      path: '/app/my-payslips',
    },
    {
      label: 'Total payslips',
      value: loading ? null : payslips.length,
      hint: 'Download PDF & P9A forms',
      path: '/app/my-payslips',
    },
  ];

  const reqRows: DashboardActionRow[] = leaveRequests.slice(0, 5).map((r) => ({
    id: r.id,
    title: humanizeLabel(r.leaveType),
    meta: `From ${formatShortDate(r.startDate)}${r.daysRequested ? ` · ${r.daysRequested} days` : ''}`,
    rightText: humanizeLabel(r.status),
    rightTone: r.status === 'APPROVED' ? 'good' : r.status === 'REJECTED' ? 'bad' : 'warn',
    path: '/app/my-staff',
  }));

  const slipRows: DashboardActionRow[] = payslips.slice(0, 5).map((s) => ({
    id: s.entryId,
    title: `Payslip ${s.periodMonth ?? ''}/${s.periodYear ?? ''}`.trim(),
    meta: humanizeLabel(s.status || 'Issued'),
    rightText:
      typeof s.netPayCents === 'number'
        ? formatKes(s.netPayCents / 100)
        : typeof s.netPay === 'number'
          ? formatKes(s.netPay)
          : 'View',
    rightTone: 'good',
    path: '/app/my-payslips',
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        logoUrl={logoUrl ?? undefined}
        logoAlt={entityName}
        initials={getEntityInitials(entityName)}
        mediaSize="lg"
        eyebrow={`${getGreeting()}, ${getFirstName(user?.fullName)} · Self-service`}
        title={entityName}
        meta={['Staff Member', activeContext?.campusName ?? 'Campus scope']}
        actions={
          <>
            <button type="button" onClick={() => navigate('/app/my-payslips')} className={PAGE_HEADER_PRIMARY_BTN}>
              <Receipt className="w-3.5 h-3.5" />
              <span>My payslips</span>
            </button>
            <button type="button" onClick={() => navigate('/app/my-staff')} className={PAGE_HEADER_SECONDARY_BTN}>
              <Briefcase className="w-3.5 h-3.5" />
              <span>My staff profile</span>
            </button>
          </>
        }
      />

      <KpiStrip items={kpis} loading={loading} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <ActionListPanel
          className="lg:col-span-6"
          title="My leave requests"
          subtitle="Track approval status for your leave applications."
          viewAllPath="/app/my-staff"
          rows={reqRows}
          loading={loading}
          emptyTitle="No leave requests submitted"
          emptyBody="Open your staff profile to request annual, sick, or compassionate leave."
          emptyActionLabel="Request leave"
          emptyActionPath="/app/my-staff"
        />
        <ActionListPanel
          className="lg:col-span-6"
          title="Recent payslips"
          subtitle="View and download verified PDF payslips."
          viewAllPath="/app/my-payslips"
          rows={slipRows}
          loading={loading}
          emptyTitle="No payslips available yet"
          emptyBody="Issued payslips will appear here once payroll is finalized."
        />
      </div>
    </div>
  );
}
