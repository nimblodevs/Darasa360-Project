import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  LogOut,
  Plus,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { AppShell } from '../components/AppShell.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { DatePicker, TimePicker } from '../components/ui/index.ts';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

type VisitorsTab = 'active' | 'pre-invited' | 'releases' | 'log';

interface VisitorPass {
  id: string;
  kind: 'PRE_INVITED' | 'WALK_IN';
  fullName: string;
  phoneMasked: string;
  idOrPassportMasked: string | null;
  idAnonymizedAt: string | null;
  vehicleRegistration: string | null;
  purpose: 'PARENT_MEETING' | 'SUPPLIER' | 'INSPECTOR_MOE' | 'CONTRACTOR' | 'INTERVIEW' | 'OTHER';
  hostStaffId: string | null;
  hostStaffName: string | null;
  expectedAt: string | null;
  otpCode: string | null;
  passCode: string;
  badgeNumber: string | null;
  status: 'SCHEDULED' | 'CHECKED_IN' | 'CHECKED_OUT' | 'CANCELLED' | 'FLAGGED';
  checkedInAt: string | null;
  checkedOutAt: string | null;
  notes: string | null;
}

interface StudentGateRelease {
  id: string;
  studentId: string;
  studentName: string;
  admissionNumber: string;
  gatePassCode: string;
  delegatedPin: string | null;
  reason: string;
  validUntil: string;
  status: 'ISSUED' | 'RELEASED' | 'CANCELLED' | 'EXPIRED';
  collectedByName: string | null;
  collectedByRelationship: string | null;
  collectedByNationalIdMasked: string | null;
  verificationMethod: string | null;
  releasedAt: string | null;
}

interface RetentionPolicy {
  schoolId: string;
  retentionDays: number;
  overstayHoursThreshold: number;
}

interface StudentOption {
  id: string;
  firstName: string;
  lastName: string;
  admissionNumber: string;
}

interface StaffOption {
  id: string;
  fullName: string;
}

const VALID_TABS: VisitorsTab[] = ['active', 'pre-invited', 'releases', 'log'];

const PURPOSES = [
  { value: 'PARENT_MEETING', label: 'Parent meeting' },
  { value: 'SUPPLIER', label: 'Supplier' },
  { value: 'INSPECTOR_MOE', label: 'MoE inspector' },
  { value: 'CONTRACTOR', label: 'Contractor' },
  { value: 'INTERVIEW', label: 'Interview' },
  { value: 'OTHER', label: 'Other' },
] as const;

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-KE', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function VisitorsPage() {
  const { activeContext, hasPermission } = useAuth();
  const { search, navigate } = useRouter();
  const { notify } = useToast();
  const schoolId = activeContext?.schoolId ?? '';

  const canManage = hasPermission('visitors.manage');
  const canManageCompliance = hasPermission('settings.compliance.manage');
  const canOperate = hasPermission('visitors.gate.operate') || canManage;

  const currentTab = useMemo<VisitorsTab>(() => {
    const raw = new URLSearchParams(search).get('tab') as VisitorsTab | null;
    return raw && VALID_TABS.includes(raw) ? raw : 'active';
  }, [search]);

  const setTab = (tab: VisitorsTab) => navigate(`/app/visitors?tab=${tab}`, true);

  const [passes, setPasses] = useState<VisitorPass[]>([]);
  const [releases, setReleases] = useState<StudentGateRelease[]>([]);
  const [policy, setPolicy] = useState<RetentionPolicy>({
    schoolId,
    retentionDays: 90,
    overstayHoursThreshold: 4,
  });
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [staff, setStaff] = useState<StaffOption[]>([]);

  const [showWalkInModal, setShowWalkInModal] = useState(false);
  const [showPreInviteModal, setShowPreInviteModal] = useState(false);
  const [showOtpCheckInModal, setShowOtpCheckInModal] = useState(false);
  const [showIssueReleaseModal, setShowIssueReleaseModal] = useState(false);
  const [executeReleaseTarget, setExecuteReleaseTarget] = useState<StudentGateRelease | null>(null);

  const [walkInForm, setWalkInForm] = useState({
    fullName: '',
    phone: '',
    idOrPassportNumber: '',
    vehicleRegistration: '',
    purpose: 'PARENT_MEETING' as VisitorPass['purpose'],
    hostStaffId: '',
    badgeNumber: 'B-105',
    notes: '',
  });
  const [preInviteForm, setPreInviteForm] = useState({
    fullName: '',
    phone: '',
    purpose: 'PARENT_MEETING' as VisitorPass['purpose'],
    hostStaffId: '',
    expectedAt: new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 16),
    vehicleRegistration: '',
    notes: '',
  });
  const [otpCheckInForm, setOtpCheckInForm] = useState({
    otpOrPassCode: '',
    idOrPassportNumber: '',
    badgeNumber: 'B-108',
    vehicleRegistration: '',
  });
  const [issueReleaseForm, setIssueReleaseForm] = useState({
    studentId: '',
    reason: '',
    validHours: 6,
    generateDelegatedPin: true,
  });
  const [execReleaseForm, setExecReleaseForm] = useState({
    collectedByName: '',
    collectedByRelationship: 'Parent / Guardian',
    collectedByNationalId: '',
    delegatedPin: '',
  });

  const loadAll = useCallback(async () => {
    if (!schoolId) return;
    try {
      const [pRes, rRes, polRes, stRes, sfRes] = await Promise.all([
        apiFetch<{ passes: VisitorPass[] }>(`/v1/visitors/schools/${schoolId}/passes`),
        apiFetch<{ releases: StudentGateRelease[] }>(`/v1/visitors/schools/${schoolId}/student-releases`),
        apiFetch<{ policy: RetentionPolicy }>(`/v1/visitors/schools/${schoolId}/policy`),
        apiFetch<{ items: StudentOption[] }>(`/schools/${schoolId}/students`).catch(() => ({ items: [] as StudentOption[] })),
        apiFetch<{ staff: StaffOption[] }>(`/schools/${schoolId}/staff`).catch(() => ({ staff: [] as StaffOption[] })),
      ]);
      setPasses(Array.isArray(pRes.passes) ? pRes.passes : []);
      setReleases(Array.isArray(rRes.releases) ? rRes.releases : []);
      if (polRes.policy) setPolicy(polRes.policy);
      setStudents(Array.isArray(stRes.items) ? stRes.items : []);
      setStaff(Array.isArray(sfRes.staff) ? sfRes.staff : []);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load visitor records.');
    }
  }, [schoolId, notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activeOnCampus = useMemo(
    () => passes.filter((p) => p.status === 'CHECKED_IN' && !p.checkedOutAt),
    [passes]
  );
  const preInvited = useMemo(
    () => passes.filter((p) => p.kind === 'PRE_INVITED' && p.status === 'SCHEDULED'),
    [passes]
  );
  const overstaying = useMemo(() => {
    const thresholdMs = (policy.overstayHoursThreshold || 4) * 3600 * 1000;
    return activeOnCampus.filter(
      (p) => p.checkedInAt && Date.now() - new Date(p.checkedInAt).getTime() > thresholdMs
    );
  }, [activeOnCampus, policy.overstayHoursThreshold]);

  const handleWalkIn = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(`/v1/visitors/schools/${schoolId}/check-in/walk-in`, {
        method: 'POST',
        body: JSON.stringify({
          ...walkInForm,
          hostStaffId: walkInForm.hostStaffId || null,
          vehicleRegistration: walkInForm.vehicleRegistration || null,
          notes: walkInForm.notes || null,
        }),
      });
      notify('success', 'Walk-in visitor checked in with KDPA-masked ID.');
      setShowWalkInModal(false);
      setWalkInForm({ ...walkInForm, fullName: '', phone: '', idOrPassportNumber: '', vehicleRegistration: '', notes: '' });
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Walk-in check-in failed.');
    }
  };

  const handlePreInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ pass: VisitorPass }>(`/v1/visitors/schools/${schoolId}/pre-invite`, {
        method: 'POST',
        body: JSON.stringify({
          ...preInviteForm,
          hostStaffId: preInviteForm.hostStaffId || null,
          vehicleRegistration: preInviteForm.vehicleRegistration || null,
          notes: preInviteForm.notes || null,
        }),
      });
      notify('success', `Pre-invite created. OTP: ${res.pass.otpCode} (${res.pass.passCode})`);
      setShowPreInviteModal(false);
      setTab('pre-invited');
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not pre-invite visitor.');
    }
  };

  const handleOtpCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(`/v1/visitors/schools/${schoolId}/check-in/pre-invited`, {
        method: 'POST',
        body: JSON.stringify({
          otpOrPassCode: otpCheckInForm.otpOrPassCode,
          idOrPassportNumber: otpCheckInForm.idOrPassportNumber || null,
          badgeNumber: otpCheckInForm.badgeNumber,
          vehicleRegistration: otpCheckInForm.vehicleRegistration || null,
        }),
      });
      notify('success', 'Pre-invited visitor checked in.');
      setShowOtpCheckInModal(false);
      setTab('active');
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'OTP verification failed.');
    }
  };

  const handleCheckOut = async (passId: string) => {
    try {
      await apiFetch(`/v1/visitors/schools/${schoolId}/passes/${passId}/check-out`, { method: 'POST' });
      notify('success', 'Visitor checked out.');
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not check out visitor.');
    }
  };

  const handleIssueRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ release: StudentGateRelease }>(
        `/v1/visitors/schools/${schoolId}/student-releases/issue`,
        { method: 'POST', body: JSON.stringify(issueReleaseForm) }
      );
      notify('success', `Gate pass ${res.release.gatePassCode} issued.`);
      setShowIssueReleaseModal(false);
      setIssueReleaseForm({ studentId: '', reason: '', validHours: 6, generateDelegatedPin: true });
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not issue gate pass.');
    }
  };

  const handleExecuteRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!executeReleaseTarget) return;
    try {
      await apiFetch(`/v1/visitors/schools/${schoolId}/student-releases/execute`, {
        method: 'POST',
        body: JSON.stringify({
          gatePassCode: executeReleaseTarget.gatePassCode,
          collectedByName: execReleaseForm.collectedByName,
          collectedByRelationship: execReleaseForm.collectedByRelationship || null,
          collectedByNationalId: execReleaseForm.collectedByNationalId,
          delegatedPin: execReleaseForm.delegatedPin || null,
        }),
      });
      notify('success', 'Student released and guardian notified.');
      setExecuteReleaseTarget(null);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Release verification failed.');
    }
  };

  const handleAnonymize = async () => {
    try {
      const res = await apiFetch<{ anonymizedCount: number }>(
        `/v1/visitors/schools/${schoolId}/privacy/anonymize`,
        { method: 'POST' }
      );
      notify('success', `Anonymized ${res.anonymizedCount} expired visitor ID record(s) under KDPA 2019.`);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Anonymization failed.');
    }
  };

  return (
    <AppShell title="Visitors & Gate Security" breadcrumb="Operations / Visitors & Gate">
      <div className="space-y-6">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Evacuation roll-call, pre-invited OTP passes, walk-in ID masking (KDPA 2019), and verified student gate releases.
        </p>
        {/* Metrics Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'On campus now (evacuation)', value: activeOnCampus.length, icon: Users },
            { label: 'Overstaying badges', value: overstaying.length, icon: AlertTriangle, warn: overstaying.length > 0 },
            { label: 'Pre-invited expected', value: preInvited.length, icon: KeyRound },
            { label: 'Pending student passes', value: releases.filter((r) => r.status === 'ISSUED').length, icon: ShieldCheck },
          ].map((stat) => (
            <div
              key={stat.label}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center justify-between"
            >
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">{stat.label}</p>
                <p
                  className={`mt-1 text-2xl font-semibold font-mono tabular-nums ${
                    stat.warn ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {stat.value}
                </p>
              </div>
              <stat.icon className={`h-5 w-5 ${stat.warn ? 'text-amber-600' : 'text-slate-400'}`} />
            </div>
          ))}
        </div>

        {/* Tabs & Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1 overflow-x-auto">
            {[
              { id: 'active', label: `On campus (${activeOnCampus.length})` },
              { id: 'pre-invited', label: `Pre-invited (${preInvited.length})` },
              { id: 'releases', label: 'Student gate releases' },
              { id: 'log', label: 'Gate log & KDPA' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as VisitorsTab)}
                className={`h-10 px-4 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
                  currentTab === t.id
                    ? 'border-[#228B22] text-[#228B22]'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 pb-1.5">
            {canOperate && (
              <>
                <button
                  type="button"
                  onClick={() => setShowOtpCheckInModal(true)}
                  className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Verify OTP
                </button>
                <button
                  type="button"
                  onClick={() => setShowWalkInModal(true)}
                  className="h-9 px-3 rounded-lg bg-[#228B22] hover:bg-[#1c731c] text-white text-sm font-medium inline-flex items-center gap-1.5"
                >
                  <UserCheck className="h-4 w-4" /> Walk-in check-in
                </button>
              </>
            )}
            {canManage && currentTab === 'pre-invited' && (
              <button
                type="button"
                onClick={() => setShowPreInviteModal(true)}
                className="h-9 px-3 rounded-lg border border-[#228B22] text-[#228B22] text-sm font-medium inline-flex items-center gap-1.5"
              >
                <Plus className="h-4 w-4" /> Pre-invite
              </button>
            )}
            {canManage && currentTab === 'releases' && (
              <button
                type="button"
                onClick={() => setShowIssueReleaseModal(true)}
                className="h-9 px-3 rounded-lg border border-[#228B22] text-[#228B22] text-sm font-medium inline-flex items-center gap-1.5"
              >
                <Plus className="h-4 w-4" /> Issue gate pass
              </button>
            )}
          </div>
        </div>

        {/* Active On Campus */}
        {currentTab === 'active' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-4 font-medium">Badge / pass</th>
                  <th className="py-3 px-4 font-medium">Visitor & masked ID</th>
                  <th className="py-3 px-4 font-medium">Purpose / host</th>
                  <th className="py-3 px-4 font-medium">Vehicle</th>
                  <th className="py-3 px-4 font-medium">Checked in</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {activeOnCampus.map((p) => {
                  const isOverstay =
                    p.checkedInAt &&
                    Date.now() - new Date(p.checkedInAt).getTime() >
                      (policy.overstayHoursThreshold || 4) * 3600 * 1000;
                  return (
                    <tr key={p.id}>
                      <td className="py-3 px-4 font-mono">
                        <div className="font-semibold text-slate-900 dark:text-white">{p.badgeNumber ?? '—'}</div>
                        <div className="text-xs text-slate-500">{p.passCode}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-white">{p.fullName}</div>
                        <div className="font-mono text-xs text-slate-500">
                          ID: {p.idOrPassportMasked ?? '—'} · {p.phoneMasked}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                        <div>{p.purpose.replace(/_/g, ' ')}</div>
                        <div className="text-xs text-slate-500">Host: {p.hostStaffName ?? 'Reception'}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">
                        {p.vehicleRegistration ?? '—'}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums">
                        <div className="text-slate-700 dark:text-slate-300">{formatDateTime(p.checkedInAt)}</div>
                        {isOverstay && <div className="text-amber-600 font-medium">Overstay alert</div>}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {canOperate && (
                          <button
                            type="button"
                            onClick={() => handleCheckOut(p.id)}
                            className="h-8 px-3 rounded border border-slate-300 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <LogOut className="h-3.5 w-3.5" /> Check out
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {activeOnCampus.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-sm text-slate-500">
                      No active visitors on campus right now.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Pre-Invited Tab */}
        {currentTab === 'pre-invited' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-4 font-medium">Pass & 6-digit OTP</th>
                  <th className="py-3 px-4 font-medium">Guest</th>
                  <th className="py-3 px-4 font-medium">Purpose / host</th>
                  <th className="py-3 px-4 font-medium">Expected arrival</th>
                  <th className="py-3 px-4 font-medium text-right">Gate action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {preInvited.map((p) => (
                  <tr key={p.id}>
                    <td className="py-3 px-4 font-mono">
                      <div className="font-semibold text-[#228B22]">{p.otpCode ?? '—'}</div>
                      <div className="text-xs text-slate-500">{p.passCode}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-white">{p.fullName}</div>
                      <div className="font-mono text-xs text-slate-500">{p.phoneMasked}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                      <div>{p.purpose.replace(/_/g, ' ')}</div>
                      <div className="text-xs text-slate-500">Host: {p.hostStaffName ?? 'Reception'}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">
                      {formatDateTime(p.expectedAt)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {canOperate && (
                        <button
                          type="button"
                          onClick={() => {
                            setOtpCheckInForm({ ...otpCheckInForm, otpOrPassCode: p.otpCode ?? p.passCode });
                            setShowOtpCheckInModal(true);
                          }}
                          className="h-8 px-3 rounded border border-[#228B22] text-xs font-medium text-[#228B22] hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                        >
                          Check in
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {preInvited.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-sm text-slate-500">
                      No upcoming pre-invited guests.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Student Gate Releases Tab */}
        {currentTab === 'releases' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-4 font-medium">Gate pass / PIN</th>
                  <th className="py-3 px-4 font-medium">Student</th>
                  <th className="py-3 px-4 font-medium">Reason</th>
                  <th className="py-3 px-4 font-medium">Collector / verification</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {releases.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3 px-4 font-mono">
                      <div className="font-semibold text-slate-900 dark:text-white">{r.gatePassCode}</div>
                      <div className="text-xs text-slate-500">PIN: {r.delegatedPin ?? '—'}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-white">{r.studentName}</div>
                      <div className="font-mono text-xs text-slate-500">{r.admissionNumber}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300 max-w-xs">{r.reason}</td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                      {r.collectedByName ? (
                        <>
                          <div className="font-medium text-slate-900 dark:text-white">{r.collectedByName}</div>
                          <div className="font-mono text-slate-500">ID: {r.collectedByNationalIdMasked ?? '—'} · {r.verificationMethod}</div>
                        </>
                      ) : (
                        <span className="text-slate-400">Valid until {formatDateTime(r.validUntil)}</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium">
                      <span className={r.status === 'RELEASED' ? 'text-[#228B22]' : 'text-amber-600'}>
                        {r.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {canOperate && r.status === 'ISSUED' && (
                        <button
                          type="button"
                          onClick={() => {
                            setExecuteReleaseTarget(r);
                            setExecReleaseForm({
                              collectedByName: '',
                              collectedByRelationship: 'Parent / Guardian',
                              collectedByNationalId: '',
                              delegatedPin: r.delegatedPin ?? '',
                            });
                          }}
                          className="h-8 px-3 rounded bg-[#228B22] text-white text-xs font-medium inline-flex items-center gap-1"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Verify & release
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Gate Log & KDPA Retention Tab */}
        {currentTab === 'log' && (
          <div className="space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Kenya Data Protection Act (2019) retention policy
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  ID numbers are masked in logs and dashboards. Retention window: <span className="font-mono">{policy.retentionDays} days</span> · Overstay threshold: <span className="font-mono">{policy.overstayHoursThreshold}h</span>.
                </p>
              </div>
              {canManageCompliance && (
                <button
                  type="button"
                  onClick={handleAnonymize}
                  className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Run KDPA anonymization
                </button>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-500">
                  <tr>
                    <th className="py-3 px-4 font-medium">Pass code</th>
                    <th className="py-3 px-4 font-medium">Visitor & ID</th>
                    <th className="py-3 px-4 font-medium">Kind / purpose</th>
                    <th className="py-3 px-4 font-medium">Checked in</th>
                    <th className="py-3 px-4 font-medium">Checked out</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {passes.map((p) => (
                    <tr key={p.id}>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300">{p.passCode}</td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-white">{p.fullName}</div>
                        <div className="font-mono text-xs text-slate-500">
                          {p.idAnonymizedAt ? 'ANONYMIZED' : p.idOrPassportMasked ?? '—'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                        {p.kind.replace('_', ' ')} · {p.purpose.replace(/_/g, ' ')}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">{formatDateTime(p.checkedInAt)}</td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">{formatDateTime(p.checkedOutAt)}</td>
                      <td className="py-3 px-4 text-xs font-medium text-slate-700 dark:text-slate-300">{p.status.replace('_', ' ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Walk-In Check-In Modal */}
      {showWalkInModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleWalkIn}
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Walk-in visitor check-in</h3>
              <button type="button" onClick={() => setShowWalkInModal(false)} className="text-slate-400">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="col-span-2 text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Full name</span>
                <input required value={walkInForm.fullName} onChange={(e) => setWalkInForm((p) => ({ ...p, fullName: e.target.value }))} className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>National ID / Passport (masked on save)</span>
                <input required value={walkInForm.idOrPassportNumber} onChange={(e) => setWalkInForm((p) => ({ ...p, idOrPassportNumber: e.target.value }))} className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm" />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Phone number</span>
                <input required value={walkInForm.phone} onChange={(e) => setWalkInForm((p) => ({ ...p, phone: e.target.value }))} className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm" />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Purpose</span>
                <select value={walkInForm.purpose} onChange={(e) => setWalkInForm((p) => ({ ...p, purpose: e.target.value as VisitorPass['purpose'] }))} className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm">
                  {PURPOSES.map((pr) => <option key={pr.value} value={pr.value}>{pr.label}</option>)}
                </select>
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Host staff member</span>
                <select value={walkInForm.hostStaffId} onChange={(e) => setWalkInForm((p) => ({ ...p, hostStaffId: e.target.value }))} className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm">
                  <option value="">Reception</option>
                  {staff.map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}
                </select>
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Badge number</span>
                <input required value={walkInForm.badgeNumber} onChange={(e) => setWalkInForm((p) => ({ ...p, badgeNumber: e.target.value }))} className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm" />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Vehicle reg (optional)</span>
                <input value={walkInForm.vehicleRegistration} onChange={(e) => setWalkInForm((p) => ({ ...p, vehicleRegistration: e.target.value }))} className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm" />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowWalkInModal(false)} className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm">Cancel</button>
              <button type="submit" className="h-10 px-4 rounded-lg bg-[#228B22] text-white text-sm font-medium">Check in visitor</button>
            </div>
          </form>
        </div>
      )}

      {/* Pre-Invite Modal */}
      {showPreInviteModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form onSubmit={handlePreInvite} className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Pre-invite guest</h3>
              <button type="button" onClick={() => setShowPreInviteModal(false)} className="text-slate-400"><X className="h-5 w-5" /></button>
            </div>
            <div className="space-y-3">
              <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Full name</span>
                <input required value={preInviteForm.fullName} onChange={(e) => setPreInviteForm((p) => ({ ...p, fullName: e.target.value }))} className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
              </label>
              <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Phone number</span>
                <input required value={preInviteForm.phone} onChange={(e) => setPreInviteForm((p) => ({ ...p, phone: e.target.value }))} className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm" />
              </label>
              <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Purpose</span>
                <select value={preInviteForm.purpose} onChange={(e) => setPreInviteForm((p) => ({ ...p, purpose: e.target.value as VisitorPass['purpose'] }))} className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm">
                  {PURPOSES.map((pr) => <option key={pr.value} value={pr.value}>{pr.label}</option>)}
                </select>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                  <label htmlFor="pre-invite-date" className="block">Expected date</label>
                  <DatePicker
                    id="pre-invite-date"
                    size="lg"
                    required
                    value={preInviteForm.expectedAt.slice(0, 10)}
                    onChange={(nextDate) =>
                      setPreInviteForm((p) => ({
                        ...p,
                        expectedAt: nextDate
                          ? `${nextDate}T${p.expectedAt.slice(11, 16) || '09:00'}`
                          : '',
                      }))
                    }
                  />
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                  <label htmlFor="pre-invite-time" className="block">Expected time</label>
                  <TimePicker
                    id="pre-invite-time"
                    size="lg"
                    required
                    hideSecondaryPreview
                    showTimezoneBadge="EAT"
                    value={preInviteForm.expectedAt.slice(11, 16)}
                    onChange={(nextTime) =>
                      setPreInviteForm((p) => ({
                        ...p,
                        expectedAt: `${p.expectedAt.slice(0, 10) || new Date().toISOString().slice(0, 10)}T${nextTime || '09:00'}`,
                      }))
                    }
                    presets={[
                      { label: '08:00', value: '08:00' },
                      { label: '09:00', value: '09:00' },
                      { label: '10:30', value: '10:30' },
                      { label: '14:00', value: '14:00' },
                      { label: '16:00', value: '16:00' },
                    ]}
                  />
                </div>
              </div>
              <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Host staff</span>
                <select value={preInviteForm.hostStaffId} onChange={(e) => setPreInviteForm((p) => ({ ...p, hostStaffId: e.target.value }))} className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm">
                  <option value="">Reception</option>
                  {staff.map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowPreInviteModal(false)} className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm">Cancel</button>
              <button type="submit" className="h-10 px-4 rounded-lg bg-[#228B22] text-white text-sm font-medium">Generate OTP pass</button>
            </div>
          </form>
        </div>
      )}

      {/* OTP Check-In Modal */}
      {showOtpCheckInModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form onSubmit={handleOtpCheckIn} className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Check in pre-invited guest</h3>
              <button type="button" onClick={() => setShowOtpCheckInModal(false)} className="text-slate-400"><X className="h-5 w-5" /></button>
            </div>
            <div className="space-y-3">
              <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>6-digit OTP or pass code</span>
                <input required value={otpCheckInForm.otpOrPassCode} onChange={(e) => setOtpCheckInForm((p) => ({ ...p, otpOrPassCode: e.target.value }))} className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm" />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                  <span>Badge number</span>
                  <input required value={otpCheckInForm.badgeNumber} onChange={(e) => setOtpCheckInForm((p) => ({ ...p, badgeNumber: e.target.value }))} className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm" />
                </label>
                <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                  <span>ID number (optional)</span>
                  <input value={otpCheckInForm.idOrPassportNumber} onChange={(e) => setOtpCheckInForm((p) => ({ ...p, idOrPassportNumber: e.target.value }))} className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm" />
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowOtpCheckInModal(false)} className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm">Cancel</button>
              <button type="submit" className="h-10 px-4 rounded-lg bg-[#228B22] text-white text-sm font-medium">Verify & check in</button>
            </div>
          </form>
        </div>
      )}

      {/* Issue Student Gate Pass Modal */}
      {showIssueReleaseModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form onSubmit={handleIssueRelease} className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Issue student gate pass</h3>
              <button type="button" onClick={() => setShowIssueReleaseModal(false)} className="text-slate-400"><X className="h-5 w-5" /></button>
            </div>
            <div className="space-y-3">
              <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Student</span>
                <select required value={issueReleaseForm.studentId} onChange={(e) => setIssueReleaseForm((p) => ({ ...p, studentId: e.target.value }))} className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm">
                  <option value="">Select student</option>
                  {students.map((s) => <option key={s.id} value={s.id}>{s.firstName} {s.lastName} ({s.admissionNumber})</option>)}
                </select>
              </label>
              <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Reason for early exit / exeunt</span>
                <textarea required rows={3} value={issueReleaseForm.reason} onChange={(e) => setIssueReleaseForm((p) => ({ ...p, reason: e.target.value }))} className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowIssueReleaseModal(false)} className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm">Cancel</button>
              <button type="submit" className="h-10 px-4 rounded-lg bg-[#228B22] text-white text-sm font-medium">Issue pass</button>
            </div>
          </form>
        </div>
      )}

      {/* Execute Release Verification Modal */}
      {executeReleaseTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form onSubmit={handleExecuteRelease} className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Verify & release {executeReleaseTarget.studentName}</h3>
              <button type="button" onClick={() => setExecuteReleaseTarget(null)} className="text-slate-400"><X className="h-5 w-5" /></button>
            </div>
            <div className="space-y-3">
              <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Collector full name</span>
                <input required value={execReleaseForm.collectedByName} onChange={(e) => setExecReleaseForm((p) => ({ ...p, collectedByName: e.target.value }))} className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
              </label>
              <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>National ID / Passport</span>
                <input required value={execReleaseForm.collectedByNationalId} onChange={(e) => setExecReleaseForm((p) => ({ ...p, collectedByNationalId: e.target.value }))} className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm" />
              </label>
              <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Delegated pickup PIN</span>
                <input value={execReleaseForm.delegatedPin} onChange={(e) => setExecReleaseForm((p) => ({ ...p, delegatedPin: e.target.value }))} className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm" />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setExecuteReleaseTarget(null)} className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm">Cancel</button>
              <button type="submit" className="h-10 px-4 rounded-lg bg-[#228B22] text-white text-sm font-medium">Release student</button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
