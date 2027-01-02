import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  BookOpenCheck,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileSignature,
  FileText,
  Globe,
  GraduationCap,
  HeartPulse,
  Lock,
  Mail,
  Phone,
  Plus,
  Receipt,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';
import type {
  ParentAnnouncementItem,
  ParentAttendancePayload,
  ParentAuthorizedPickup,
  ParentChildOverviewPayload,
  ParentChildSummary,
  ParentDashboardPayload,
  ParentLanguage,
  ParentLeaveRequestRecord,
  ParentLeaveType,
  ParentNotificationItem,
  ParentPendingClaimSummary,
  ParentProfileSummary,
  ParentRelationship,
  ParentReportCard,
} from '@shared/types.ts';
import { AppShell } from '../../components/AppShell.tsx';
import { PageHeader, PAGE_HEADER_PRIMARY_BTN, PAGE_HEADER_SECONDARY_BTN } from '../../components/PageHeader.tsx';
import { InfoCard } from '../../components/InfoCard.tsx';
import { FormModal } from '../../components/FormModal.tsx';
import { FormFieldLabel } from '../../components/FormFieldLabel.tsx';
import { LoadingState } from '../../components/LoadingState.tsx';
import { useToast } from '../../components/ToastProvider.tsx';
import { DatePicker } from '../../components/ui/index.ts';
import { useRouter } from '../../lib/router.tsx';
import { useAuth } from '../../lib/authContext.tsx';
import { FamilyAssignmentsPanel } from '../../components/assignments/v2/FamilyAssignmentsPanel.tsx';
import { FamilyFeesPanel } from '../../components/finance/FamilyFeesPanel.tsx';
import {
  acknowledgeParentAnnouncement,
  claimParentChild,
  createChildAuthorizedPickup,
  downloadReportCardPdf,
  fetchChildAttendance,
  fetchChildAuthorizedPickups,
  fetchChildLeaveRequests,
  fetchChildOverview,
  fetchChildReportCards,
  fetchParentAnnouncements,
  fetchParentChildren,
  fetchParentDashboard,
  fetchParentNotifications,
  fetchParentProfile,
  formatAnnouncementCategory,
  formatLeaveTypeLabel,
  formatMoney,
  getParentBadgeTone,
  submitChildLeaveRequest,
  updateChildAuthorizedPickup,
  updateParentProfile,
} from './parentApi.ts';

export type ParentPortalSection = 'overview' | 'children' | 'leave-pickups' | 'circulars';
type ChildDeepTab = 'overview' | 'attendance' | 'report-cards' | 'homework' | 'fees';

const INPUT_CLASS =
  'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]';

export function ParentPortalPage({ section }: { section: ParentPortalSection }) {
  const { user } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [loading, setLoading] = useState(true);
  const [dashboard, setDashboard] = useState<ParentDashboardPayload | null>(null);
  const [childrenList, setChildrenList] = useState<ParentChildSummary[]>([]);
  const [pendingClaims, setPendingClaims] = useState<ParentPendingClaimSummary[]>([]);
  const [profile, setProfile] = useState<ParentProfileSummary | null>(null);
  const [notifications, setNotifications] = useState<ParentNotificationItem[]>([]);
  const [announcements, setAnnouncements] = useState<ParentAnnouncementItem[]>([]);

  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [childTab, setChildTab] = useState<ChildDeepTab>('overview');

  // Child deep-dive state
  const [childLoading, setChildLoading] = useState(false);
  const [childOverview, setChildOverview] = useState<ParentChildOverviewPayload | null>(null);
  const [attendanceMonth, setAttendanceMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [attendance, setAttendance] = useState<ParentAttendancePayload | null>(null);
  const [reportCards, setReportCards] = useState<ParentReportCard[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<ParentLeaveRequestRecord[]>([]);
  const [pickups, setPickups] = useState<ParentAuthorizedPickup[]>([]);

  // Claim a child modal
  const [claimModalOpen, setClaimModalOpen] = useState(false);
  const [claimAdmissionNumber, setClaimAdmissionNumber] = useState('');
  const [claimPhone, setClaimPhone] = useState('');
  const [claimRelationship, setClaimRelationship] = useState<ParentRelationship>('guardian');
  const [claimBusy, setClaimBusy] = useState(false);

  // Preferences modal
  const [prefsModalOpen, setPrefsModalOpen] = useState(false);
  const [prefLang, setPrefLang] = useState<ParentLanguage>('en');
  const [prefSms, setPrefSms] = useState(true);
  const [prefPush, setPrefPush] = useState(true);
  const [prefEmail, setPrefEmail] = useState(false);
  const [prefQuietHours, setPrefQuietHours] = useState(true);
  const [prefNationalId, setPrefNationalId] = useState('');
  const [prefsBusy, setPrefsBusy] = useState(false);

  // Leave request modal/form
  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [leaveType, setLeaveType] = useState<ParentLeaveType>('sick_leave');
  const [leaveStart, setLeaveStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [leaveEnd, setLeaveEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [leaveReason, setLeaveReason] = useState('');
  const [leaveBusy, setLeaveBusy] = useState(false);

  // Pickup modal
  const [pickupModalOpen, setPickupModalOpen] = useState(false);
  const [editingPickup, setEditingPickup] = useState<ParentAuthorizedPickup | null>(null);
  const [pickupName, setPickupName] = useState('');
  const [pickupRel, setPickupRel] = useState('Aunt / Uncle');
  const [pickupPhone, setPickupPhone] = useState('');
  const [pickupNationalId, setPickupNationalId] = useState('');
  const [pickupValidUntil, setPickupValidUntil] = useState('');
  const [pickupBusy, setPickupBusy] = useState(false);

  // Consent acknowledgment modal
  const [consentTarget, setConsentTarget] = useState<{
    announcement: ParentAnnouncementItem;
    studentId: string;
    studentName: string;
  } | null>(null);
  const [consentGranted, setConsentGranted] = useState<boolean>(true);
  const [signedByName, setSignedByName] = useState('');
  const [consentBusy, setConsentBusy] = useState(false);

  const loadCore = useCallback(async () => {
    setLoading(true);
    try {
      const [dashRes, childrenRes, profileRes, annRes, notifRes] = await Promise.all([
        fetchParentDashboard(),
        fetchParentChildren(),
        fetchParentProfile(),
        fetchParentAnnouncements(),
        fetchParentNotifications().catch(() => ({ notifications: [] })),
      ]);
      setDashboard(dashRes);
      setChildrenList(childrenRes.children);
      setPendingClaims(childrenRes.pendingClaims ?? []);
      setProfile(profileRes.profile);
      setPrefLang(profileRes.profile.preferredLanguage);
      setPrefSms(profileRes.profile.notificationPreferences.sms);
      setPrefPush(profileRes.profile.notificationPreferences.push);
      setPrefEmail(profileRes.profile.notificationPreferences.email);
      setPrefQuietHours(profileRes.profile.notificationPreferences.quietHours);
      setAnnouncements(annRes.announcements);
      setNotifications(notifRes.notifications);
      setSelectedStudentId((prev) =>
        prev && childrenRes.children.some((c) => c.id === prev)
          ? prev
          : childrenRes.children[0]?.id ?? ''
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load family portal.');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadCore();
  }, [loadCore]);

  const activeChild = useMemo(
    () => childrenList.find((c) => c.id === selectedStudentId) ?? null,
    [childrenList, selectedStudentId]
  );

  const loadSelectedChildDetails = useCallback(async () => {
    if (!selectedStudentId || !activeChild) return;
    if (section !== 'children' && section !== 'leave-pickups') return;

    setChildLoading(true);
    try {
      if (section === 'children') {
        const [ovRes, attRes, rcRes] = await Promise.all([
          fetchChildOverview(selectedStudentId),
          fetchChildAttendance(selectedStudentId, attendanceMonth),
          activeChild.canViewAcademics
            ? fetchChildReportCards(selectedStudentId)
            : Promise.resolve({ reportCards: [] }),
        ]);
        setChildOverview(ovRes);
        setAttendance(attRes);
        setReportCards(rcRes.reportCards);
      } else if (section === 'leave-pickups') {
        const [lvRes, pkRes] = await Promise.all([
          fetchChildLeaveRequests(selectedStudentId),
          activeChild.isAuthorizedPickup
            ? fetchChildAuthorizedPickups(selectedStudentId)
            : Promise.resolve({ pickups: [] }),
        ]);
        setLeaveRequests(lvRes.leaveRequests);
        setPickups(pkRes.pickups);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load student records.');
    } finally {
      setChildLoading(false);
    }
  }, [selectedStudentId, activeChild, section, attendanceMonth, notify]);

  useEffect(() => {
    void loadSelectedChildDetails();
  }, [loadSelectedChildDetails]);

  const handleClaimChild = async (e: React.FormEvent) => {
    e.preventDefault();
    setClaimBusy(true);
    try {
      const res = await claimParentChild({
        admissionNumber: claimAdmissionNumber.trim(),
        phone: claimPhone.trim() || undefined,
        relationship: claimRelationship,
      });
      notify('success', res.message);
      setClaimModalOpen(false);
      setClaimAdmissionNumber('');
      setClaimPhone('');
      await loadCore();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to submit child claim.');
    } finally {
      setClaimBusy(false);
    }
  };

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setPrefsBusy(true);
    try {
      const res = await updateParentProfile({
        preferredLanguage: prefLang,
        ...(prefNationalId.trim() ? { nationalId: prefNationalId.trim() } : {}),
        notificationPreferences: {
          sms: prefSms,
          push: prefPush,
          email: prefEmail,
          quietHours: prefQuietHours,
        },
      });
      setProfile((prev) => (prev ? { ...prev, ...res.profile } : res.profile));
      setPrefsModalOpen(false);
      setPrefNationalId('');
      notify(
        'success',
        prefLang === 'sw'
          ? 'Mipangilio ya lugha na arifa imehifadhiwa.'
          : 'Language and notification preferences saved.'
      );
      void loadCore();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save preferences.');
    } finally {
      setPrefsBusy(false);
    }
  };

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudentId) return;
    setLeaveBusy(true);
    try {
      const res = await submitChildLeaveRequest(selectedStudentId, {
        leaveType,
        startDate: leaveStart,
        endDate: leaveEnd,
        reason: leaveReason.trim(),
      });
      notify(
        'success',
        `Leave request submitted (${res.alertsDispatched} staff alert${res.alertsDispatched === 1 ? '' : 's'} dispatched).`
      );
      setLeaveModalOpen(false);
      setLeaveReason('');
      await loadSelectedChildDetails();
      await loadCore();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to submit leave request.');
    } finally {
      setLeaveBusy(false);
    }
  };

  const openCreatePickup = () => {
    setEditingPickup(null);
    setPickupName('');
    setPickupRel('Aunt / Uncle');
    setPickupPhone('');
    setPickupNationalId('');
    setPickupValidUntil('');
    setPickupModalOpen(true);
  };

  const openEditPickup = (pk: ParentAuthorizedPickup) => {
    setEditingPickup(pk);
    setPickupName(pk.fullName);
    setPickupRel(pk.relationship);
    setPickupPhone(pk.phone);
    setPickupNationalId('');
    setPickupValidUntil(pk.validUntil ? pk.validUntil.slice(0, 10) : '');
    setPickupModalOpen(true);
  };

  const handleSavePickup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudentId) return;
    setPickupBusy(true);
    try {
      const validIso = pickupValidUntil
        ? new Date(`${pickupValidUntil}T23:59:59.000Z`).toISOString()
        : null;
      if (editingPickup) {
        await updateChildAuthorizedPickup(selectedStudentId, editingPickup.id, {
          fullName: pickupName.trim(),
          relationship: pickupRel.trim(),
          phone: pickupPhone.trim(),
          ...(pickupNationalId.trim() ? { nationalId: pickupNationalId.trim() } : {}),
          validUntil: validIso,
        });
        notify('success', 'Authorized pickup contact updated.');
      } else {
        await createChildAuthorizedPickup(selectedStudentId, {
          fullName: pickupName.trim(),
          relationship: pickupRel.trim(),
          phone: pickupPhone.trim(),
          nationalId: pickupNationalId.trim() || null,
          validUntil: validIso,
        });
        notify('success', 'Authorized gate pickup contact registered.');
      }
      setPickupModalOpen(false);
      await loadSelectedChildDetails();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save authorized pickup.');
    } finally {
      setPickupBusy(false);
    }
  };

  const handleTogglePickupActive = async (pk: ParentAuthorizedPickup) => {
    if (!selectedStudentId) return;
    try {
      await updateChildAuthorizedPickup(selectedStudentId, pk.id, { isActive: !pk.isActive });
      notify('success', pk.isActive ? `${pk.fullName} deactivated from gate pickup list.` : `${pk.fullName} reactivated.`);
      await loadSelectedChildDetails();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update pickup status.');
    }
  };

  const openConsentModal = (
    announcement: ParentAnnouncementItem,
    studentId: string,
    studentName: string
  ) => {
    setConsentTarget({ announcement, studentId, studentName });
    setConsentGranted(true);
    setSignedByName(user?.fullName ?? profile?.fullName ?? '');
  };

  const handleSubmitConsent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consentTarget) return;
    setConsentBusy(true);
    try {
      await acknowledgeParentAnnouncement(consentTarget.announcement.id, {
        studentId: consentTarget.studentId,
        consentGranted:
          consentTarget.announcement.category === 'trip_consent' ? consentGranted : null,
        signedByName: signedByName.trim(),
      });
      notify('success', `Digital signature recorded for ${consentTarget.studentName}.`);
      setConsentTarget(null);
      await loadCore();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to submit acknowledgment.');
    } finally {
      setConsentBusy(false);
    }
  };

  const handleDownloadPdf = async (studentId: string, rc: ParentReportCard) => {
    try {
      await downloadReportCardPdf(studentId, rc.id, `report-card-${rc.termLabel}.pdf`);
      notify('success', 'Signed report card PDF downloaded.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to download report card PDF.');
    }
  };

  const headerMeta: Record<ParentPortalSection, { title: string; subtitle: string; eyebrow: string }> = {
    overview: {
      eyebrow: 'Parent & Guardian Portal',
      title: profile?.preferredLanguage === 'sw' ? 'Dashibodi ya Familia' : 'Family Overview',
      subtitle:
        profile?.preferredLanguage === 'sw'
          ? 'Fuatilia masomo, mahudhurio, karo na matangazo ya watoto wako katika kampasi zote.'
          : 'Monitor academics, attendance, fees, leave notes, and circulars across all linked children and campuses.',
    },
    children: {
      eyebrow: 'Linked Children',
      title: activeChild ? activeChild.fullName : 'Child Deep-Dive',
      subtitle: 'Inspect attendance calendars, report cards, assignments, CBC portfolio, and fee statements per child.',
    },
    'leave-pickups': {
      eyebrow: 'Attendance & Gate Safety',
      title: 'Leave Notes & Gate Pickups',
      subtitle: 'Send sick or early-pickup notes to class teachers and manage authorized persons at campus gates.',
    },
    circulars: {
      eyebrow: 'School Communications',
      title: 'Circulars & Digital Consent',
      subtitle: 'Review campus and grade-targeted circulars and submit signed consent forms.',
    },
  };

  const meta = headerMeta[section];

  return (
    <AppShell title={meta.title}>
      <div className="space-y-6">
        <PageHeader
          eyebrow={meta.eyebrow}
          title={meta.title}
          subtitle={meta.subtitle}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setPrefsModalOpen(true)}
                className={PAGE_HEADER_SECONDARY_BTN}
              >
                <Globe className="w-4 h-4" />
                <span>{profile?.preferredLanguage === 'sw' ? 'Kiswahili (SW)' : 'English (EN)'}</span>
              </button>
              <button
                type="button"
                onClick={() => setClaimModalOpen(true)}
                className={PAGE_HEADER_PRIMARY_BTN}
              >
                <UserPlus className="w-4 h-4" />
                <span>Claim Child</span>
              </button>
            </div>
          }
        />

        {/* Quick Section Tabs */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
          {(
            [
              { id: 'overview', label: 'Family Overview', path: '/app/family', icon: GraduationCap },
              { id: 'children', label: 'Child Deep-Dive', path: '/app/family/children', icon: BookOpenCheck },
              { id: 'leave-pickups', label: 'Leave & Gate Pickups', path: '/app/family/leave-pickups', icon: ShieldCheck },
              { id: 'circulars', label: 'Circulars & Consent', path: '/app/family/circulars', icon: FileSignature },
            ] as const
          ).map((nav) => {
            const Icon = nav.icon;
            const active = section === nav.id;
            const unread = nav.id === 'circulars' ? dashboard?.summaryTotals.unreadCircularsCount ?? 0 : 0;
            return (
              <button
                key={nav.id}
                type="button"
                onClick={() => navigate(nav.path)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#228B22] text-white'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{nav.label}</span>
                {unread > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-[#FF8C00] text-white">
                    {unread}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {loading ? (
          <LoadingState label="Loading family portal..." />
        ) : childrenList.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center max-w-2xl mx-auto space-y-4">
            <GraduationCap className="w-10 h-10 text-[#228B22] mx-auto" />
            <h2 className="text-lg font-display font-semibold text-slate-900 dark:text-slate-100">
              Link Your First Child
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Use your child&apos;s Admission Number and registered guardian phone number to activate instant access, or submit a verification request to the Campus Admin.
            </p>
            <div>
              <button
                type="button"
                onClick={() => setClaimModalOpen(true)}
                className={PAGE_HEADER_PRIMARY_BTN}
              >
                <UserPlus className="w-4 h-4" />
                <span>Claim a Child by Admission No</span>
              </button>
            </div>
            {pendingClaims.length > 0 && (
              <div className="mt-6 text-left border-t border-slate-100 dark:border-slate-800 pt-4 space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Pending Verification Claims
                </p>
                {pendingClaims.map((claim) => (
                  <div
                    key={claim.linkId}
                    className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-800 px-3 py-2 text-xs"
                  >
                    <span>
                      <strong>{claim.studentName}</strong> ({claim.admissionNumber})
                    </span>
                    <span className="font-semibold text-amber-700 dark:text-amber-300">
                      Pending Campus Admin Approval
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Multi-Child Switcher for Deep-Dive & Leave/Pickups */}
            {(section === 'children' || section === 'leave-pickups') && (
              <div className="flex flex-wrap items-center gap-2.5">
                {childrenList.map((child) => {
                  const selected = child.id === selectedStudentId;
                  return (
                    <button
                      key={child.id}
                      type="button"
                      onClick={() => setSelectedStudentId(child.id)}
                      className={`px-4 py-2.5 rounded-xl border text-left transition-all ${
                        selected
                          ? 'border-[#228B22] bg-[#228B22]/10 text-[#1B6E1B] dark:text-[#4ade80] shadow-xs'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="text-sm font-semibold">{child.fullName}</div>
                      <div className="text-[11px] font-mono opacity-80">
                        {child.admissionNumber} · {child.gradeLevel}
                        {child.stream ? ` ${child.stream}` : ''} · {child.campusName}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* ================= SECTION 1: OVERVIEW ================= */}
            {section === 'overview' && dashboard && (
              <div className="space-y-6">
                {/* Summary KPI Grid */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <InfoCard
                    label="Linked Children"
                    value={dashboard.summaryTotals.totalChildren}
                    hint={dashboard.schoolName}
                    icon={GraduationCap}
                  />
                  <InfoCard
                    label="Pending Homework"
                    value={dashboard.summaryTotals.totalPendingAssignments}
                    hint={
                      dashboard.summaryTotals.totalOverdueAssignments > 0
                        ? `${dashboard.summaryTotals.totalOverdueAssignments} overdue`
                        : 'All on track'
                    }
                    icon={BookOpenCheck}
                    tone={dashboard.summaryTotals.totalOverdueAssignments > 0 ? 'warning' : 'positive'}
                  />
                  <InfoCard
                    label="Consolidated Balance"
                    value={formatMoney(
                      dashboard.children.find((c) => !c.finance.restricted)?.finance.currency ?? 'KES',
                      dashboard.summaryTotals.totalOutstandingBalance
                    )}
                    hint="Across permitted accounts"
                    icon={Receipt}
                    tone={dashboard.summaryTotals.totalOutstandingBalance > 0 ? 'warning' : 'positive'}
                  />
                  <InfoCard
                    label="Consent / Circulars"
                    value={dashboard.summaryTotals.unreadCircularsCount}
                    hint={`${dashboard.summaryTotals.pendingLeaveRequestsCount} pending leave notes`}
                    icon={FileSignature}
                    tone={dashboard.summaryTotals.unreadCircularsCount > 0 ? 'warning' : 'default'}
                  />
                </div>

                {/* Multi-Campus Child Cards */}
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                  {dashboard.children.map((card) => (
                    <article
                      key={card.studentId}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
                              {card.fullName}
                            </h3>
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-teal-50 text-teal-700 border border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800">
                              {card.campusName}
                            </span>
                          </div>
                          <p className="mt-1 text-xs font-mono text-slate-500 dark:text-slate-400">
                            {card.admissionNumber} · {card.gradeLevel}
                            {card.stream ? ` ${card.stream}` : ''} · {card.boardingPreference}
                          </p>
                        </div>
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-md border text-[11px] font-semibold capitalize ${getParentBadgeTone(
                            card.attendance.todayStatus
                          )}`}
                        >
                          Today: {card.attendance.todayStatus.replace(/_/g, ' ')}
                        </span>
                      </div>

                      {/* Permission Chips */}
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 capitalize">
                          {card.permissions.relationship}
                          {card.permissions.isPrimaryContact ? ' (Primary)' : ''}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded border ${
                            card.permissions.canViewAcademics
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300'
                              : 'bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300'
                          }`}
                        >
                          {card.permissions.canViewAcademics ? 'Academics Permitted' : 'Academics Restricted'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded border ${
                            card.permissions.canViewFinance
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300'
                              : 'bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300'
                          }`}
                        >
                          {card.permissions.canViewFinance ? 'Finance Permitted' : 'Finance Restricted'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded border ${
                            card.permissions.isAuthorizedPickup
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300'
                              : 'bg-slate-100 border-slate-200 text-slate-600 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-400'
                          }`}
                        >
                          {card.permissions.isAuthorizedPickup ? 'Gate Pickup Active' : 'No Gate Pickup'}
                        </span>
                      </div>

                      {/* Domain Summary */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 p-3 space-y-1">
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                            Academics & Report Card
                          </div>
                          {card.academics.restricted ? (
                            <div className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">
                              <Lock className="w-3.5 h-3.5" />
                              <span>Restricted by school link permissions</span>
                            </div>
                          ) : (
                            <>
                              <div className="text-xs text-slate-700 dark:text-slate-200">
                                <strong>{card.academics.pendingAssignments}</strong> pending tasks
                                {card.academics.overdueAssignments > 0 && (
                                  <span className="text-rose-600 font-semibold ml-1">
                                    ({card.academics.overdueAssignments} overdue)
                                  </span>
                                )}
                              </div>
                              {card.academics.latestReportCard ? (
                                <div className="text-[11px] text-slate-500">
                                  Latest: {card.academics.latestReportCard.termLabel} — Grade{' '}
                                  <strong>{card.academics.latestReportCard.overallGrade}</strong>
                                </div>
                              ) : (
                                <div className="text-[11px] text-slate-500">No term report published yet</div>
                              )}
                            </>
                          )}
                        </div>

                        <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 p-3 space-y-1">
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                            Fees & M-Pesa
                          </div>
                          {card.finance.restricted ? (
                            <div className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">
                              <Lock className="w-3.5 h-3.5" />
                              <span>Restricted by school link permissions</span>
                            </div>
                          ) : (
                            <>
                              <div className="text-sm font-semibold font-mono text-slate-900 dark:text-slate-100">
                                {formatMoney(card.finance.currency, card.finance.outstandingBalance)}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {card.finance.lastReceiptNumber
                                  ? `Last receipt: ${card.finance.lastReceiptNumber}`
                                  : 'No payments recorded this term'}
                                {card.finance.ratibaStatus ? ` · Ratiba ${card.finance.ratibaStatus}` : ''}
                              </div>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <span className="text-xs text-slate-500">
                          Month attendance: {card.attendance.presentDaysThisMonth}/{card.attendance.totalDaysThisMonth} days present
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedStudentId(card.studentId);
                              setChildTab('overview');
                              navigate('/app/family/children');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold"
                          >
                            Open Child Portal
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedStudentId(card.studentId);
                              navigate('/app/family/leave-pickups');
                            }}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            Leave / Gate
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>

                {/* Pending Claims & Recent Bilingual Notifications */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <Bell className="w-4 h-4 text-[#FF8C00]" />
                        <span>Family Notifications & Weekly Digests</span>
                      </h3>
                      <span className="text-[11px] font-mono text-slate-500">
                        Lang: {profile?.preferredLanguage.toUpperCase()}
                      </span>
                    </div>
                    {notifications.length === 0 ? (
                      <p className="text-xs text-slate-500 py-4">
                        No digest or alert notifications dispatched yet.
                      </p>
                    ) : (
                      <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                        {notifications.map((n) => (
                          <div
                            key={n.id}
                            className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {n.title}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded border text-[10px] font-semibold uppercase ${getParentBadgeTone(
                                  n.status
                                )}`}
                              >
                                {n.language} · {n.status.replace(/_/g, ' ')}
                              </span>
                            </div>
                            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{n.body}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <SlidersHorizontal className="w-4 h-4 text-[#228B22]" />
                        <span>Self-Claim Requests & Account Security</span>
                      </h3>
                      <button
                        type="button"
                        onClick={() => setPrefsModalOpen(true)}
                        className="text-xs font-medium text-[#228B22] hover:underline"
                      >
                        Edit Preferences
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 p-2.5">
                        <span className="text-slate-500">Language</span>
                        <div className="font-semibold mt-0.5">
                          {profile?.preferredLanguage === 'sw' ? 'Kiswahili (SW)' : 'English (EN)'}
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 p-2.5">
                        <span className="text-slate-500">Quiet Hours (EAT)</span>
                        <div className="font-semibold mt-0.5">
                          {profile?.notificationPreferences.quietHours
                            ? 'Active (20:00 – 06:30)'
                            : 'Disabled'}
                        </div>
                      </div>
                    </div>
                    {pendingClaims.length > 0 ? (
                      <div className="space-y-2 pt-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          Awaiting Campus Admin Verification
                        </p>
                        {pendingClaims.map((claim) => (
                          <div
                            key={claim.linkId}
                            className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/30 px-3 py-2 text-xs"
                          >
                            <span>
                              {claim.studentName} ({claim.admissionNumber})
                            </span>
                            <span className="font-semibold text-amber-700 dark:text-amber-300">
                              Pending Verification
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 pt-1">
                        Have another child enrolled? Click <strong>Claim Child</strong> above to link siblings to this same login.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* ================= SECTION 2: CHILD DEEP-DIVE ================= */}
            {section === 'children' && activeChild && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      { id: 'overview', label: 'Overview', icon: GraduationCap },
                      { id: 'attendance', label: 'Attendance', icon: CalendarDays },
                      { id: 'report-cards', label: 'Report Cards', icon: FileText },
                      { id: 'homework', label: 'Homework & CBC', icon: BookOpenCheck },
                      { id: 'fees', label: 'Fees & M-Pesa', icon: Receipt },
                    ] as const
                  ).map((tab) => {
                    const Icon = tab.icon;
                    const active = childTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setChildTab(tab.id)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                          active
                            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-transparent'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                {childTab === 'overview' && (
                  childLoading || !childOverview ? (
                    <LoadingState label="Loading child profile..." />
                  ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                      <div className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                        <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                          Student & Campus Profile
                        </h3>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
                          <div>
                            <div className="text-slate-500">Admission Number</div>
                            <div className="font-mono font-semibold mt-0.5">{childOverview.student.admissionNumber}</div>
                          </div>
                          <div>
                            <div className="text-slate-500">Campus</div>
                            <div className="font-semibold mt-0.5">{childOverview.student.campusName}</div>
                          </div>
                          <div>
                            <div className="text-slate-500">Grade & Class</div>
                            <div className="font-semibold mt-0.5">
                              {childOverview.student.gradeLevel}
                              {childOverview.student.className ? ` · ${childOverview.student.className}` : ''}
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-500">Boarding Type</div>
                            <div className="font-semibold mt-0.5">{childOverview.student.boardingPreference}</div>
                          </div>
                          <div>
                            <div className="text-slate-500">Attendance Rate</div>
                            <div className="font-semibold mt-0.5 text-[#1B6E1B]">
                              {childOverview.attendanceSummary.attendanceRate}% ({childOverview.attendanceSummary.present} present / {childOverview.attendanceSummary.total} days)
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-500">Active Gate Pickups</div>
                            <div className="font-semibold mt-0.5">{childOverview.activePickupsCount} authorized</div>
                          </div>
                        </div>
                        {childOverview.student.allergies && (
                          <div className="rounded-xl border border-amber-200 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-800 p-3 flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300">
                            <HeartPulse className="w-4 h-4 shrink-0 mt-0.5" />
                            <div>
                              <strong>Medical / Allergy Note:</strong> {childOverview.student.allergies}
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                        <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                          Class Teacher Contact
                        </h3>
                        {childOverview.classTeacher ? (
                          <div className="space-y-2 text-xs">
                            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {childOverview.classTeacher.fullName}
                            </div>
                            {childOverview.classTeacher.email && (
                              <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                                <Mail className="w-3.5 h-3.5 text-slate-400" />
                                <span>{childOverview.classTeacher.email}</span>
                              </div>
                            )}
                            {childOverview.classTeacher.phone && (
                              <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                                <Phone className="w-3.5 h-3.5 text-slate-400" />
                                <span>{childOverview.classTeacher.phone}</span>
                              </div>
                            )}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-500">
                            Class teacher assignment pending for this section.
                          </p>
                        )}
                      </div>
                    </div>
                  )
                )}

                {childTab === 'attendance' && (
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                        Monthly Attendance Register
                      </h3>
                      <div className="flex items-center gap-2">
                        <label htmlFor="att-month" className="text-xs text-slate-500">
                          Month:
                        </label>
                        <input
                          id="att-month"
                          type="month"
                          value={attendanceMonth}
                          onChange={(e) => setAttendanceMonth(e.target.value)}
                          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    </div>

                    {attendance && (
                      <>
                        {attendance.termSummary && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-3.5 py-2 text-xs">
                            <span className="text-slate-600 dark:text-slate-300">
                              Term Overall Attendance:{' '}
                              <strong className="font-mono text-[#1B6E1B] dark:text-[#4ade80]">
                                {attendance.termSummary.attendanceRate}%
                              </strong>{' '}
                              ({attendance.termSummary.present + attendance.termSummary.late} attended / {attendance.termSummary.total} instructional days)
                            </span>
                            {((attendance.summary.sickBay ?? 0) > 0 || (attendance.summary.sentHome ?? 0) > 0) && (
                              <span className="font-mono text-[11px] text-purple-700 dark:text-purple-300">
                                Sick Bay: {attendance.summary.sickBay ?? 0} · Sent Home: {attendance.summary.sentHome ?? 0}
                              </span>
                            )}
                          </div>
                        )}

                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-center">
                          <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 p-3">
                            <div className="text-[11px] text-emerald-700 dark:text-emerald-300">Present</div>
                            <div className="text-xl font-mono font-semibold text-emerald-800 dark:text-emerald-200">
                              {attendance.summary.present}
                            </div>
                          </div>
                          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 p-3">
                            <div className="text-[11px] text-amber-700 dark:text-amber-300">Late</div>
                            <div className="text-xl font-mono font-semibold text-amber-800 dark:text-amber-200">
                              {attendance.summary.late}
                            </div>
                          </div>
                          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 p-3">
                            <div className="text-[11px] text-rose-700 dark:text-rose-300">Absent</div>
                            <div className="text-xl font-mono font-semibold text-rose-800 dark:text-rose-200">
                              {attendance.summary.absent}
                            </div>
                          </div>
                          <div className="rounded-xl bg-sky-50 dark:bg-sky-950/40 p-3">
                            <div className="text-[11px] text-sky-700 dark:text-sky-300">Excused</div>
                            <div className="text-xl font-mono font-semibold text-sky-800 dark:text-sky-200">
                              {attendance.summary.excused}
                            </div>
                          </div>
                          <div className="rounded-xl bg-slate-100 dark:bg-slate-800 p-3">
                            <div className="text-[11px] text-slate-600 dark:text-slate-300">Rate</div>
                            <div className="text-xl font-mono font-semibold">{attendance.summary.attendanceRate}%</div>
                          </div>
                        </div>

                        {attendance.calendarExceptions && attendance.calendarExceptions.length > 0 && (
                          <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 px-3.5 py-2 text-xs text-sky-900 dark:text-sky-200">
                            <span className="font-semibold mr-2">Calendar Exceptions ({attendance.month}):</span>
                            {attendance.calendarExceptions.map((ex) => `${ex.exceptionDate} ${ex.title}`).join(' · ')}
                          </div>
                        )}

                        {attendance.records.length === 0 ? (
                          <p className="text-xs text-slate-500 py-4 text-center">
                            No attendance records logged for {attendance.month}.
                          </p>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse">
                              <thead>
                                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
                                  <th className="py-2 px-3">Date</th>
                                  <th className="py-2 px-3">Status</th>
                                  <th className="py-2 px-3">Time</th>
                                  <th className="py-2 px-3">Remarks</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                                {attendance.records.map((rec) => (
                                  <tr key={rec.id}>
                                    <td className="py-2.5 px-3 font-mono">{rec.attendanceDate}</td>
                                    <td className="py-2.5 px-3">
                                      <span
                                        className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-medium capitalize ${getParentBadgeTone(
                                          rec.status
                                        )}`}
                                      >
                                        {rec.status.replace(/_/g, ' ')}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-3 font-mono text-slate-500">
                                      {rec.arrivalTime ? `${rec.arrivalTime} EAT` : '—'}
                                    </td>
                                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                                      {rec.remarks ?? '—'}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {childTab === 'report-cards' && (
                  !activeChild.canViewAcademics ? (
                    <div className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-8 text-center">
                      <Lock className="w-8 h-8 text-amber-600 mx-auto" />
                      <h3 className="mt-2 text-sm font-semibold">Report Cards Restricted</h3>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                        Your link does not include academic viewing permission for {activeChild.fullName}.
                      </p>
                    </div>
                  ) : reportCards.length === 0 ? (
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
                      No published report cards yet for {activeChild.fullName}.
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {reportCards.map((rc) => (
                        <article
                          key={rc.id}
                          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <h4 className="text-base font-display font-semibold">
                                {rc.termLabel} · {rc.academicYearLabel}
                              </h4>
                              <p className="text-xs text-slate-500">
                                Overall: <strong>{rc.overallGrade}</strong>
                                {rc.overallScore !== null ? ` (${rc.overallScore}%)` : ''} · Signature{' '}
                                {rc.verificationHash ? (
                                  <a
                                    href={`/verify-report/${encodeURIComponent(rc.verificationHash)}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="font-mono text-[#1B6E1B] hover:underline"
                                  >
                                    {rc.verificationHash}
                                  </a>
                                ) : (
                                  <span className="font-mono">—</span>
                                )}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleDownloadPdf(activeChild.id, rc)}
                              className={PAGE_HEADER_PRIMARY_BTN}
                            >
                              <Download className="w-4 h-4" />
                              <span>Download Signed PDF</span>
                            </button>
                          </div>

                          <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead>
                                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
                                  <th className="py-2 px-3">Subject / Learning Area</th>
                                  <th className="py-2 px-3">Score</th>
                                  <th className="py-2 px-3">Grade / CBC Rubric</th>
                                  <th className="py-2 px-3">Remarks</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {rc.subjectGrades.map((sg, idx) => (
                                  <tr key={`${rc.id}-sub-${idx}`}>
                                    <td className="py-2.5 px-3 font-medium">{sg.subjectName}</td>
                                    <td className="py-2.5 px-3 font-mono">{sg.score ?? '—'}</td>
                                    <td className="py-2.5 px-3 font-semibold text-[#1B6E1B]">
                                      {sg.grade} {sg.cbcRubric ? `(${sg.cbcRubric})` : ''}
                                    </td>
                                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                                      {sg.remarks ?? '—'}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 dark:bg-slate-950/60 p-3.5 rounded-xl">
                            <div>
                              <span className="font-semibold text-slate-700 dark:text-slate-200">
                                Class Teacher Remarks:
                              </span>{' '}
                              <span className="text-slate-600 dark:text-slate-300">{rc.classTeacherRemarks}</span>
                            </div>
                            <div>
                              <span className="font-semibold text-slate-700 dark:text-slate-200">
                                Principal Remarks:
                              </span>{' '}
                              <span className="text-slate-600 dark:text-slate-300">{rc.principalRemarks}</span>
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>
                  )
                )}

                {childTab === 'homework' && (
                  <FamilyAssignmentsPanel mode="parent" forcedChildId={activeChild.id} />
                )}

                {childTab === 'fees' && (
                  <FamilyFeesPanel mode="parent" forcedChildId={activeChild.id} />
                )}
              </div>
            )}

            {/* ================= SECTION 3: LEAVE & GATE PICKUPS ================= */}
            {section === 'leave-pickups' && activeChild && (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                {/* Leave & Sick Notes */}
                <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-display font-semibold">Absence & Sick Notes</h3>
                      <p className="text-xs text-slate-500">
                        Class teacher and Campus Admin receive an immediate alert when submitted.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLeaveModalOpen(true)}
                      className={PAGE_HEADER_PRIMARY_BTN}
                    >
                      <Plus className="w-4 h-4" />
                      <span>Submit Note</span>
                    </button>
                  </div>

                  {childLoading ? (
                    <LoadingState label="Loading leave notes..." />
                  ) : leaveRequests.length === 0 ? (
                    <p className="text-xs text-slate-500 py-8 text-center">
                      No leave or sick notes submitted for {activeChild.fullName}.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {leaveRequests.map((lv) => (
                        <div
                          key={lv.id}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {formatLeaveTypeLabel(lv.leaveType)}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded border text-[11px] font-semibold capitalize ${getParentBadgeTone(
                                lv.status
                              )}`}
                            >
                              {lv.status}
                            </span>
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {lv.startDate} to {lv.endDate}
                          </div>
                          <p className="text-slate-700 dark:text-slate-300">{lv.reason}</p>
                          {lv.reviewNotes && (
                            <p className="text-[11px] text-[#1B6E1B] dark:text-[#4ade80] bg-emerald-50 dark:bg-emerald-950/40 rounded px-2.5 py-1.5">
                              <strong>Staff Note:</strong> {lv.reviewNotes}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Authorized Gate Pickups */}
                <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-display font-semibold">Authorized Gate Pickups</h3>
                      <p className="text-xs text-slate-500">
                        Verified by Campus Gate Security when collecting {activeChild.firstName ?? activeChild.fullName}.
                      </p>
                    </div>
                    {activeChild.isAuthorizedPickup && (
                      <button
                        type="button"
                        onClick={openCreatePickup}
                        className={PAGE_HEADER_PRIMARY_BTN}
                      >
                        <UserCheck className="w-4 h-4" />
                        <span>Add Person</span>
                      </button>
                    )}
                  </div>

                  {!activeChild.isAuthorizedPickup ? (
                    <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-6 text-center space-y-2">
                      <Lock className="w-7 h-7 text-amber-600 mx-auto" />
                      <p className="text-sm font-semibold">Gate Pickup Management Restricted</p>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        Your guardian link for {activeChild.fullName} is not authorized for gate pickup registration. Contact the Campus Admin to enable pickup delegation.
                      </p>
                    </div>
                  ) : childLoading ? (
                    <LoadingState label="Loading authorized pickups..." />
                  ) : pickups.length === 0 ? (
                    <p className="text-xs text-slate-500 py-8 text-center">
                      No additional delegated pickup persons registered yet.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {pickups.map((pk) => (
                        <div
                          key={pk.id}
                          className={`rounded-xl border p-3.5 text-xs space-y-2 ${
                            pk.isActive
                              ? 'border-slate-200 dark:border-slate-800'
                              : 'border-slate-200 dark:border-slate-800 opacity-65 bg-slate-50 dark:bg-slate-950/40'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {pk.fullName}
                              </div>
                              <div className="text-slate-500">
                                {pk.relationship} · <span className="font-mono">{pk.phone}</span>
                                {pk.nationalIdLast4 ? ` · ID ••••${pk.nationalIdLast4}` : ''}
                              </div>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${getParentBadgeTone(
                                pk.isActive ? 'active' : 'revoked'
                              )}`}
                            >
                              {pk.isActive ? 'Active' : 'Deactivated'}
                            </span>
                          </div>
                          {pk.validUntil && (
                            <div className="text-[11px] text-slate-500">
                              Valid until: {pk.validUntil.slice(0, 10)}
                            </div>
                          )}
                          <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => openEditPickup(pk)}
                              className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleTogglePickupActive(pk)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border ${
                                pk.isActive
                                  ? 'border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300'
                                  : 'border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300'
                              }`}
                            >
                              {pk.isActive ? (
                                <>
                                  <UserX className="w-3.5 h-3.5" /> Deactivate
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5" /> Reactivate
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {/* ================= SECTION 4: CIRCULARS & DIGITAL CONSENT ================= */}
            {section === 'circulars' && (
              <div className="space-y-4">
                {announcements.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
                    No circulars or trip consent forms targeted to your children right now.
                  </div>
                ) : (
                  announcements.map((ann) => (
                    <article
                      key={ann.id}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                              {formatAnnouncementCategory(ann.category)}
                            </span>
                            <span className="px-2 py-0.5 rounded-md text-[11px] bg-teal-50 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300">
                              {ann.campusName} · {ann.targetGradeName}
                            </span>
                            {ann.requiresAcknowledgment && (
                              <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                                Signature Required
                              </span>
                            )}
                          </div>
                          <h3 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
                            {ann.title}
                          </h3>
                        </div>
                        <div className="text-right text-[11px] text-slate-500">
                          <div>Published: {ann.publishedAt.slice(0, 10)}</div>
                          {ann.consentDeadline && (
                            <div className="text-amber-600 dark:text-amber-400 font-medium">
                              Deadline: {ann.consentDeadline.slice(0, 10)}
                            </div>
                          )}
                        </div>
                      </div>

                      <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-line">
                        {ann.body}
                      </p>

                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                        {ann.childrenStatus.map((cs) => (
                          <div
                            key={`${ann.id}-${cs.studentId}`}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-950/60 px-3.5 py-2.5 text-xs"
                          >
                            <div>
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {cs.studentName}
                              </span>
                              {cs.acknowledged && (
                                <span className="ml-2 text-emerald-700 dark:text-emerald-300">
                                  · Signed by {cs.signedByName}
                                  {cs.consentGranted === true
                                    ? ' (Consent Granted)'
                                    : cs.consentGranted === false
                                      ? ' (Consent Declined)'
                                      : ' (Acknowledged)'}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => openConsentModal(ann, cs.studentId, cs.studentName)}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                                cs.acknowledged
                                  ? 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                                  : 'bg-[#228B22] hover:bg-[#1B6E1B] text-white'
                              }`}
                            >
                              <FileSignature className="w-3.5 h-3.5" />
                              <span>{cs.acknowledged ? 'Update Signature' : 'Sign & Acknowledge'}</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    </article>
                  ))
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* ================= MODALS ================= */}

      {/* Claim Child Modal */}
      <FormModal
        open={claimModalOpen}
        title="Claim a Child"
        subtitle="Link an enrolled student to your family portal using their Admission Number and Kenyan phone."
        busy={claimBusy}
        onClose={() => setClaimModalOpen(false)}
      >
        <form onSubmit={handleClaimChild} className="space-y-4">
          <div>
            <FormFieldLabel htmlFor="claim-adm" label="Student Admission Number" required />
            <input
              id="claim-adm"
              required
              value={claimAdmissionNumber}
              onChange={(e) => setClaimAdmissionNumber(e.target.value)}
              placeholder="e.g. ADM-2026-001"
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <FormFieldLabel
              htmlFor="claim-phone"
              label="Registered Guardian Mobile (Kenya 07... or +254...)"
              optional
            />
            <input
              id="claim-phone"
              value={claimPhone}
              onChange={(e) => setClaimPhone(e.target.value)}
              placeholder="0722 000 000"
              className={INPUT_CLASS}
            />
            <p className="mt-1 text-[11px] text-slate-500">
              If your phone matches the school&apos;s admission record, access activates immediately; otherwise Campus Admin reviews the request.
            </p>
          </div>
          <div>
            <FormFieldLabel htmlFor="claim-rel" label="Relationship" required />
            <select
              id="claim-rel"
              value={claimRelationship}
              onChange={(e) => setClaimRelationship(e.target.value as ParentRelationship)}
              className={INPUT_CLASS}
            >
              <option value="mother">Mother</option>
              <option value="father">Father</option>
              <option value="guardian">Guardian</option>
              <option value="sponsor">Sponsor</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setClaimModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={claimBusy}
              className="px-4 py-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-50"
            >
              {claimBusy ? 'Submitting…' : 'Verify & Link Child'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Bilingual & Notification Preferences Modal */}
      <FormModal
        open={prefsModalOpen}
        title="Language & Notification Preferences"
        subtitle="Choose your preferred digest language (English / Kiswahili) and East Africa Time quiet hours."
        busy={prefsBusy}
        onClose={() => setPrefsModalOpen(false)}
      >
        <form onSubmit={handleSavePrefs} className="space-y-4">
          <div>
            <FormFieldLabel htmlFor="pref-lang" label="Preferred Language" required />
            <select
              id="pref-lang"
              value={prefLang}
              onChange={(e) => setPrefLang(e.target.value as ParentLanguage)}
              className={INPUT_CLASS}
            >
              <option value="en">English (EN)</option>
              <option value="sw">Kiswahili (SW)</option>
            </select>
          </div>
          <div className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 text-xs">
            <label className="flex items-center justify-between gap-2">
              <span>SMS Alerts (M-Pesa receipts, urgent circulars)</span>
              <input type="checkbox" checked={prefSms} onChange={(e) => setPrefSms(e.target.checked)} />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span>In-App / Push Alerts</span>
              <input type="checkbox" checked={prefPush} onChange={(e) => setPrefPush(e.target.checked)} />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span>Email Digests</span>
              <input type="checkbox" checked={prefEmail} onChange={(e) => setPrefEmail(e.target.checked)} />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span>Respect Quiet Hours (20:00 – 06:30 EAT)</span>
              <input
                type="checkbox"
                checked={prefQuietHours}
                onChange={(e) => setPrefQuietHours(e.target.checked)}
              />
            </label>
          </div>
          <div>
            <FormFieldLabel
              htmlFor="pref-nid"
              label={profile?.hasNationalId ? 'Update National ID / Passport (Encrypted)' : 'National ID / Passport for Gate Verification'}
              optional
            />
            <input
              id="pref-nid"
              value={prefNationalId}
              onChange={(e) => setPrefNationalId(e.target.value)}
              placeholder={profile?.hasNationalId ? 'Leave blank to keep stored ID' : 'e.g. 28491032'}
              className={INPUT_CLASS}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPrefsModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={prefsBusy}
              className="px-4 py-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-50"
            >
              {prefsBusy ? 'Saving…' : 'Save Preferences'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Submit Leave Request Modal */}
      <FormModal
        open={leaveModalOpen}
        title={`Submit Leave Note · ${activeChild?.fullName ?? ''}`}
        subtitle="Class teacher and Campus Admin will be alerted immediately."
        busy={leaveBusy}
        onClose={() => setLeaveModalOpen(false)}
      >
        <form onSubmit={handleSubmitLeave} className="space-y-4">
          <div>
            <FormFieldLabel htmlFor="lv-type" label="Leave / Note Type" required />
            <select
              id="lv-type"
              value={leaveType}
              onChange={(e) => setLeaveType(e.target.value as ParentLeaveType)}
              className={INPUT_CLASS}
            >
              <option value="sick_leave">Sick Note / Medical</option>
              <option value="early_pickup">Early Pickup Request</option>
              <option value="family_event">Family Event</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FormFieldLabel htmlFor="lv-start" label="Start Date" required />
              <DatePicker
                id="lv-start"
                size="lg"
                required
                value={leaveStart}
                onChange={(val) => {
                  setLeaveStart(val);
                  if (val && (!leaveEnd || leaveEnd < val)) setLeaveEnd(val);
                }}
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="lv-end" label="End Date" required />
              <DatePicker
                id="lv-end"
                size="lg"
                required
                min={leaveStart || undefined}
                value={leaveEnd}
                onChange={setLeaveEnd}
              />
            </div>
          </div>
          <div>
            <FormFieldLabel htmlFor="lv-reason" label="Details for Class Teacher" required />
            <textarea
              id="lv-reason"
              required
              minLength={4}
              rows={3}
              value={leaveReason}
              onChange={(e) => setLeaveReason(e.target.value)}
              placeholder="Explain reason for absence or early pickup time..."
              className={INPUT_CLASS}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setLeaveModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={leaveBusy}
              className="px-4 py-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-50"
            >
              {leaveBusy ? 'Sending…' : 'Send Leave Note'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Add / Edit Authorized Gate Pickup Modal */}
      <FormModal
        open={pickupModalOpen}
        title={editingPickup ? 'Edit Authorized Pickup' : 'Add Authorized Gate Pickup'}
        subtitle="Gate security verifies National ID last 4 digits & phone before releasing the student."
        busy={pickupBusy}
        onClose={() => setPickupModalOpen(false)}
      >
        <form onSubmit={handleSavePickup} className="space-y-4">
          <div>
            <FormFieldLabel htmlFor="pk-name" label="Full Name (as on National ID)" required />
            <input
              id="pk-name"
              required
              value={pickupName}
              onChange={(e) => setPickupName(e.target.value)}
              placeholder="e.g. Grace Wanjiru Mwangi"
              className={INPUT_CLASS}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FormFieldLabel htmlFor="pk-rel" label="Relationship" required />
              <input
                id="pk-rel"
                required
                value={pickupRel}
                onChange={(e) => setPickupRel(e.target.value)}
                placeholder="Aunt, Driver, Uncle"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="pk-phone" label="Kenyan Phone" required />
              <input
                id="pk-phone"
                required
                value={pickupPhone}
                onChange={(e) => setPickupPhone(e.target.value)}
                placeholder="0712 345 678"
                className={INPUT_CLASS}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FormFieldLabel htmlFor="pk-nid" label="National ID Number" optional />
              <input
                id="pk-nid"
                value={pickupNationalId}
                onChange={(e) => setPickupNationalId(e.target.value)}
                placeholder={editingPickup ? 'Leave blank to keep existing' : 'e.g. 29481726'}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="pk-exp" label="Valid Until" optional />
              <DatePicker
                id="pk-exp"
                size="lg"
                clearable
                value={pickupValidUntil}
                onChange={setPickupValidUntil}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPickupModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={pickupBusy}
              className="px-4 py-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-50"
            >
              {pickupBusy ? 'Saving…' : editingPickup ? 'Update Pickup' : 'Register Pickup'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Digital Consent Modal */}
      <FormModal
        open={Boolean(consentTarget)}
        title={consentTarget ? `Digital Consent · ${consentTarget.studentName}` : 'Acknowledge Circular'}
        subtitle={consentTarget?.announcement.title}
        busy={consentBusy}
        onClose={() => setConsentTarget(null)}
      >
        <form onSubmit={handleSubmitConsent} className="space-y-4">
          {consentTarget?.announcement.category === 'trip_consent' && (
            <div className="space-y-2">
              <FormFieldLabel label="Parent / Guardian Consent Decision" required />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setConsentGranted(true)}
                  className={`p-3 rounded-xl border text-xs font-semibold ${
                    consentGranted
                      ? 'border-[#228B22] bg-[#228B22]/10 text-[#1B6E1B] dark:text-[#4ade80]'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Grant Consent
                </button>
                <button
                  type="button"
                  onClick={() => setConsentGranted(false)}
                  className={`p-3 rounded-xl border text-xs font-semibold ${
                    !consentGranted
                      ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Decline Consent
                </button>
              </div>
            </div>
          )}
          <div>
            <FormFieldLabel htmlFor="sig-name" label="Type Full Legal Name as Digital Signature" required />
            <input
              id="sig-name"
              required
              minLength={2}
              value={signedByName}
              onChange={(e) => setSignedByName(e.target.value)}
              placeholder="e.g. Mary Wanjiku Kamau"
              className={INPUT_CLASS}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setConsentTarget(null)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={consentBusy}
              className="px-4 py-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-50"
            >
              {consentBusy ? 'Signing…' : 'Confirm Digital Signature'}
            </button>
          </div>
        </form>
      </FormModal>
    </AppShell>
  );
}
