import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  FileUp,
  Landmark,
  Receipt,
  RefreshCw,
  Send,
  ShieldAlert,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { AppShell } from '../components/AppShell.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { LoadingState } from '../components/LoadingState.tsx';
import { PAGE_HEADER_SECONDARY_BTN, PageHeader } from '../components/PageHeader.tsx';
import {
  RoleStaffSwitcher,
  appendPreviewStaffQuery,
  useRoleStaffPreview,
} from '../components/RoleStaffSwitcher.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch, apiFetchBlob, downloadBlob } from '../lib/api.ts';
import { useRouter } from '../lib/router.tsx';

type PortalTab = 'contract' | 'compliance' | 'leave' | 'bank';

interface SelfProfileDoc {
  id: string;
  type: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  expiresAt: string | null;
  daysRemaining: number | null;
  expiryStatus: 'NO_EXPIRY' | 'VALID' | 'EXPIRING_SOON' | 'EXPIRED';
  uploadedAt: string;
}

interface SelfChecklistItem {
  type: string;
  label: string;
  required: boolean;
  uploaded: boolean;
  documentId: string | null;
  expiresAt: string | null;
  daysRemaining: number | null;
  expiryStatus: 'NO_EXPIRY' | 'VALID' | 'EXPIRING_SOON' | 'EXPIRED' | 'MISSING';
}

interface SelfStaffProfile {
  id: string;
  staffNumber: string;
  fullName: string;
  email: string;
  phone: string | null;
  schoolName: string;
  campusId: string;
  campusName: string;
  authorizedCampusNames: string[];
  campusAllocations: Array<{ campusId: string; campusName: string; percentage: number }>;
  staffCategory: string | null;
  staffEmployerType: 'BOM' | 'TSC_SECONDED';
  department: string | null;
  designation: string;
  employmentType: string;
  tscNumber: string | null;
  kraPin: string | null;
  hireDate: string | null;
  probationEndDate: string | null;
  probationDaysRemaining: number | null;
  contractEndDate: string | null;
  contractDaysRemaining: number | null;
  reportingTo: string | null;
  status: string;
  documents: SelfProfileDoc[];
  complianceChecklist: SelfChecklistItem[];
}

interface LeaveBalanceItem {
  category: 'ANNUAL' | 'SICK' | 'COMPASSIONATE';
  entitledDays: number;
  usedDays: number;
  pendingDays: number;
  remainingDays: number;
}

interface LeaveRequestView {
  id: string;
  category: string;
  startDate: string;
  endDate: string;
  daysCount: number;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  hasAttachment: boolean;
  attachmentName: string | null;
  reviewedByName: string | null;
  reviewNote: string | null;
  createdAt: string;
}

interface KenyaBankOption {
  code: string;
  shortName: string;
  name: string;
  defaultBranchCode: string;
}

interface BankChangeRequestView {
  id: string;
  paymentChannel: 'BANK' | 'MPESA';
  bankCode: string | null;
  bankName: string | null;
  bankBranchCode: string | null;
  bankAccountMasked: string | null;
  mpesaPhoneMasked: string | null;
  previousChannel: 'BANK' | 'MPESA' | null;
  previousAccountMasked: string | null;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewedByName: string | null;
  reviewNote: string | null;
  createdAt: string;
}

const LEAVE_LABELS: Record<string, string> = {
  ANNUAL: 'Annual Leave',
  SICK: 'Sick Leave',
  COMPASSIONATE: 'Compassionate',
  MATERNITY: 'Maternity',
  PATERNITY: 'Paternity',
  UNPAID: 'Unpaid Leave',
};

const ALLOWED_FILE_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

function StatusBadge({ status }: { status: string }) {
  const s = status.toUpperCase();
  const cls =
    s === 'APPROVED' || s === 'VALID' || s === 'ACTIVE' || s === 'NO_EXPIRY'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
      : s === 'PENDING' || s === 'EXPIRING_SOON' || s === 'ON_LEAVE'
        ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
        : s === 'EXPIRED' || s === 'REJECTED' || s === 'MISSING'
          ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800'
          : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${cls}`}>
      {status.replace(/_/g, ' ')}
    </span>
  );
}

export function MyStaffPortalPage() {
  const { notify } = useToast();
  const { navigate } = useRouter();
  const preview = useRoleStaffPreview();
  const isReadOnlyPreview = Boolean(preview.selectedStaffId);
  const [tab, setTab] = useState<PortalTab>('contract');
  const [loading, setLoading] = useState(true);
  const [linked, setLinked] = useState(true);
  const [profile, setProfile] = useState<SelfStaffProfile | null>(null);
  const [leaveYear] = useState(new Date().getFullYear());
  const [balances, setBalances] = useState<LeaveBalanceItem[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequestView[]>([]);
  const [banks, setBanks] = useState<KenyaBankOption[]>([]);
  const [currentPayment, setCurrentPayment] = useState<{
    paymentChannel: 'BANK' | 'MPESA';
    bankName: string | null;
    bankBranchCode: string | null;
    bankAccountMasked: string | null;
    mpesaPhoneMasked: string | null;
  } | null>(null);
  const [bankRequests, setBankRequests] = useState<BankChangeRequestView[]>([]);

  // Leave form
  const [leaveCategory, setLeaveCategory] = useState<'ANNUAL' | 'SICK' | 'COMPASSIONATE' | 'MATERNITY' | 'PATERNITY' | 'UNPAID'>('ANNUAL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [leaveReason, setLeaveReason] = useState('');
  const [medicalFile, setMedicalFile] = useState<{
    name: string;
    mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
    sizeBytes: number;
    dataUrl: string;
  } | null>(null);
  const [submittingLeave, setSubmittingLeave] = useState(false);

  // Bank form
  const [payChannel, setPayChannel] = useState<'BANK' | 'MPESA'>('BANK');
  const [bankCode, setBankCode] = useState('01');
  const [bankBranchCode, setBankBranchCode] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [mpesaPhone, setMpesaPhone] = useState('');
  const [bankReason, setBankReason] = useState('');
  const [submittingBank, setSubmittingBank] = useState(false);

  const loadAll = useCallback(async () => {
    if (!preview.isPreviewReady) {
      setLoading(true);
      return;
    }
    setLoading(true);
    try {
      const [profRes, leaveRes, bankRes, bankList] = await Promise.all([
        apiFetch<{ linked: boolean; profile: SelfStaffProfile | null }>(
          appendPreviewStaffQuery('/staff/me/profile', preview.selectedStaffId)
        ),
        apiFetch<{ linked: boolean; balances: LeaveBalanceItem[]; requests: LeaveRequestView[] }>(
          appendPreviewStaffQuery(`/staff/me/leave-summary?year=${leaveYear}`, preview.selectedStaffId)
        ),
        apiFetch<{
          linked: boolean;
          currentPayment: {
            paymentChannel: 'BANK' | 'MPESA';
            bankName: string | null;
            bankBranchCode: string | null;
            bankAccountMasked: string | null;
            mpesaPhoneMasked: string | null;
          } | null;
          requests: BankChangeRequestView[];
        }>(appendPreviewStaffQuery('/v1/payroll/me/bank-change-requests', preview.selectedStaffId)),
        apiFetch<KenyaBankOption[]>('/v1/payroll/banks').catch(() => []),
      ]);
      setLinked(profRes.linked);
      setProfile(profRes.profile);
      setBalances(leaveRes.balances ?? []);
      setLeaveRequests(leaveRes.requests ?? []);
      setCurrentPayment(bankRes.currentPayment ?? null);
      setBankRequests(bankRes.requests ?? []);
      setBanks(bankList);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load staff self-service portal.');
    } finally {
      setLoading(false);
    }
  }, [leaveYear, notify, preview.isPreviewReady, preview.selectedStaffId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleDownloadOwnDoc = async (docId: string, filename: string) => {
    try {
      const { blob, filename: serverFilename } = await apiFetchBlob(
        appendPreviewStaffQuery(`/staff/me/documents/${encodeURIComponent(docId)}`, preview.selectedStaffId)
      );
      downloadBlob(blob, serverFilename ?? filename);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to download document.');
    }
  };

  const handleDownloadLeaveNote = async (reqId: string, filename: string) => {
    try {
      const { blob, filename: serverFilename } = await apiFetchBlob(
        appendPreviewStaffQuery(
          `/staff/leave-requests/${encodeURIComponent(reqId)}/attachment`,
          preview.selectedStaffId
        )
      );
      downloadBlob(blob, serverFilename ?? filename);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to download medical note.');
    }
  };

  const handleMedicalFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      setMedicalFile(null);
      return;
    }
    if (!ALLOWED_FILE_TYPES.has(file.type)) {
      notify('error', 'Upload a PDF, PNG, JPG, or WebP medical note.');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      notify('error', 'Medical note must be 2 MB or smaller.');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      setMedicalFile({
        name: file.name,
        mimeType: file.type as 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp',
        sizeBytes: file.size,
        dataUrl,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!startDate || !endDate || !leaveReason.trim()) {
      notify('error', 'Select start/end dates and enter a brief reason.');
      return;
    }
    setSubmittingLeave(true);
    try {
      await apiFetch('/staff/me/leave-requests', {
        method: 'POST',
        body: JSON.stringify({
          category: leaveCategory,
          startDate,
          endDate,
          reason: leaveReason.trim(),
          attachment: medicalFile ?? undefined,
        }),
      });
      notify('success', 'Leave request submitted for HR review.');
      setStartDate('');
      setEndDate('');
      setLeaveReason('');
      setMedicalFile(null);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to submit leave request.');
    } finally {
      setSubmittingLeave(false);
    }
  };

  const handleSubmitBankChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bankReason.trim()) {
      notify('error', 'Provide a reason for updating your payment details.');
      return;
    }
    setSubmittingBank(true);
    try {
      await apiFetch('/v1/payroll/me/bank-change-requests', {
        method: 'POST',
        body: JSON.stringify({
          paymentChannel: payChannel,
          bankCode: payChannel === 'BANK' ? bankCode : undefined,
          bankBranchCode: payChannel === 'BANK' ? bankBranchCode || undefined : undefined,
          bankAccountNumber: payChannel === 'BANK' ? bankAccountNumber.trim() : undefined,
          mpesaPhone: payChannel === 'MPESA' ? mpesaPhone.trim() : undefined,
          reason: bankReason.trim(),
        }),
      });
      notify('success', 'Bank account update request submitted for Bursar/HR approval.');
      setBankAccountNumber('');
      setBankBranchCode('');
      setMpesaPhone('');
      setBankReason('');
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to submit bank update request.');
    } finally {
      setSubmittingBank(false);
    }
  };

  const annualBal = balances.find((b) => b.category === 'ANNUAL');
  const sickBal = balances.find((b) => b.category === 'SICK');
  const missingDocsCount = profile
    ? profile.complianceChecklist.filter((c) => c.required && !c.uploaded).length
    : 0;
  const expiringDocsCount = profile
    ? profile.complianceChecklist.filter((c) => c.expiryStatus === 'EXPIRED' || c.expiryStatus === 'EXPIRING_SOON').length
    : 0;

  return (
    <AppShell title="My Staff Profile" breadcrumb="Self-Service">
      <div className="space-y-5">
        <RoleStaffSwitcher preview={preview} />
        <PageHeader
          title="My Staff Profile"
          subtitle="Contract summary, compliance documents, leave balances, and bank update requests."
          icon={UserCheck}
          actions={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => navigate('/app/my-payslips')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-3 py-2 text-xs font-semibold text-white transition"
              >
                <Receipt className="h-3.5 w-3.5" />
                My Payslips & P9A
              </button>
              <button
                type="button"
                onClick={() => void loadAll()}
                className={PAGE_HEADER_SECONDARY_BTN}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </button>
            </div>
          }
        />

        {loading ? (
          <LoadingState label="Loading your staff profile..." />
        ) : !linked || !profile ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
            <ShieldAlert className="h-10 w-10 text-amber-500 mx-auto mb-3" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Staff Profile Not Linked Yet
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
              Your account is not yet linked to a staff record in this school. Ask HR or your School Admin to link your user account to view your contract, compliance documents, and leave balances.
            </p>
          </div>
        ) : (
          <>
            <InfoCardStrip
              items={[
                {
                  label: 'Employment Type',
                  value: profile.staffEmployerType === 'TSC_SECONDED' ? 'TSC Seconded' : 'BOM Staff',
                  tone: 'default',
                },
                {
                  label: 'Annual Leave Left',
                  value: `${annualBal?.remainingDays ?? 21} days`,
                  tone: 'positive',
                },
                {
                  label: 'Sick Leave Left',
                  value: `${sickBal?.remainingDays ?? 14} days`,
                  tone: 'default',
                },
                {
                  label: 'Compliance Alerts',
                  value: `${missingDocsCount + expiringDocsCount}`,
                  tone: missingDocsCount + expiringDocsCount > 0 ? 'warning' : 'positive',
                },
              ]}
            />

            <div className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800">
              {(
                [
                  { id: 'contract', label: 'Contract & Campuses', icon: Building2 },
                  { id: 'compliance', label: 'Compliance Documents', icon: FileCheck2 },
                  { id: 'leave', label: 'Leave & Balances', icon: CalendarDays },
                  { id: 'bank', label: 'Bank & M-Pesa', icon: Landmark },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border-b-2 transition ${
                      active
                        ? 'border-[#228B22] text-[#228B22] dark:text-emerald-400'
                        : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </div>

            {tab === 'contract' && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{profile.fullName}</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {profile.designation} · {profile.department || 'General'} · {profile.staffNumber}
                      </p>
                    </div>
                    <StatusBadge status={profile.status} />
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                    {[
                      { label: 'Employer Classification', value: profile.staffEmployerType === 'TSC_SECONDED' ? 'TSC Seconded' : 'BOM Employee' },
                      { label: 'Contract Type', value: profile.employmentType.replace(/_/g, ' ') },
                      { label: 'Primary Campus', value: profile.campusName },
                      { label: 'Hire Date', value: profile.hireDate || '—' },
                      {
                        label: 'Probation End',
                        value: profile.probationEndDate
                          ? `${profile.probationEndDate}${profile.probationDaysRemaining !== null && profile.probationDaysRemaining >= 0 ? ` (${profile.probationDaysRemaining}d left)` : ''}`
                          : 'N/A',
                      },
                      {
                        label: 'Contract End',
                        value: profile.contractEndDate
                          ? `${profile.contractEndDate}${profile.contractDaysRemaining !== null && profile.contractDaysRemaining >= 0 ? ` (${profile.contractDaysRemaining}d left)` : ''}`
                          : 'Open-ended',
                      },
                      { label: 'TSC Number', value: profile.tscNumber || '—' },
                      { label: 'KRA PIN', value: profile.kraPin || '—' },
                      { label: 'Reporting To', value: profile.reportingTo || '—' },
                    ].map((f) => (
                      <div key={f.label} className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-3">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">{f.label}</div>
                        <div className="font-semibold text-slate-900 dark:text-white mt-0.5">{f.value}</div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Multi-Campus Assignment</h3>
                  <div className="space-y-2 text-xs">
                    {profile.campusAllocations.map((alloc) => (
                      <div
                        key={alloc.campusId}
                        className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2"
                      >
                        <span className="font-medium text-slate-800 dark:text-slate-200">{alloc.campusName}</span>
                        <span className="font-semibold text-[#228B22] dark:text-emerald-400">{alloc.percentage}%</span>
                      </div>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Authorized campuses: {profile.authorizedCampusNames.join(', ')}
                  </p>
                </div>
              </div>
            )}

            {tab === 'compliance' && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Compliance Document Status</h3>
                  {(missingDocsCount > 0 || expiringDocsCount > 0) && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {missingDocsCount} missing · {expiringDocsCount} expiring/expired
                    </span>
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Document</th>
                        <th className="px-4 py-2.5 font-medium">Requirement</th>
                        <th className="px-4 py-2.5 font-medium">Expiry Date</th>
                        <th className="px-4 py-2.5 font-medium">Status</th>
                        <th className="px-4 py-2.5 font-medium text-right">File</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {profile.complianceChecklist.map((item) => (
                        <tr key={item.type}>
                          <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{item.label}</td>
                          <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                            {item.required ? 'Required' : 'Conditional'}
                          </td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                            {item.expiresAt
                              ? `${item.expiresAt}${item.daysRemaining !== null ? ` (${item.daysRemaining < 0 ? `${Math.abs(item.daysRemaining)}d overdue` : `${item.daysRemaining}d left`})` : ''}`
                              : '—'}
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge status={item.expiryStatus} />
                          </td>
                          <td className="px-4 py-3 text-right">
                            {item.documentId ? (
                              <button
                                type="button"
                                onClick={() => void handleDownloadOwnDoc(item.documentId!, `${item.type}.pdf`)}
                                className="inline-flex items-center gap-1 text-[#228B22] hover:underline font-medium"
                              >
                                <Download className="h-3.5 w-3.5" />
                                Download
                              </button>
                            ) : (
                              <span className="text-slate-400">Contact HR</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {tab === 'leave' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {balances.map((b) => (
                    <div
                      key={b.category}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          {LEAVE_LABELS[b.category] ?? b.category} ({leaveYear})
                        </span>
                        <span className="text-xs font-semibold text-[#228B22] dark:text-emerald-400">
                          {b.remainingDays} / {b.entitledDays} days
                        </span>
                      </div>
                      <div className="mt-2 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-[#228B22] rounded-full transition-all"
                          style={{
                            width: `${b.entitledDays > 0 ? Math.min(100, Math.round((b.remainingDays / b.entitledDays) * 100)) : 0}%`,
                          }}
                        />
                      </div>
                      <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                        Used: {b.usedDays}d · Pending: {b.pendingDays}d
                      </div>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
                  <form
                    onSubmit={(e) => void handleSubmitLeave(e)}
                    className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
                  >
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Apply for Leave</h3>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Leave Category
                      </label>
                      <select
                        value={leaveCategory}
                        onChange={(e) => setLeaveCategory(e.target.value as typeof leaveCategory)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                      >
                        <option value="ANNUAL">Annual Leave</option>
                        <option value="SICK">Sick Leave</option>
                        <option value="COMPASSIONATE">Compassionate Leave</option>
                        <option value="MATERNITY">Maternity Leave</option>
                        <option value="PATERNITY">Paternity Leave</option>
                        <option value="UNPAID">Unpaid Leave</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Start Date
                        </label>
                        <input
                          type="date"
                          required
                          value={startDate}
                          onChange={(e) => setStartDate(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                          End Date
                        </label>
                        <input
                          type="date"
                          required
                          value={endDate}
                          onChange={(e) => setEndDate(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Reason
                      </label>
                      <textarea
                        rows={3}
                        required
                        value={leaveReason}
                        onChange={(e) => setLeaveReason(e.target.value)}
                        placeholder="State your leave reason and handover plan..."
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Medical Note / Supporting Doc (PDF, PNG, JPG, max 2 MB)
                      </label>
                      <label className="flex items-center gap-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 px-3 py-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer hover:border-[#228B22]">
                        <FileUp className="h-4 w-4 text-slate-400" />
                        <span className="truncate">{medicalFile ? medicalFile.name : 'Choose file (optional)'}</span>
                        <input
                          type="file"
                          accept=".pdf,image/png,image/jpeg,image/webp"
                          onChange={handleMedicalFileChange}
                          className="hidden"
                        />
                      </label>
                    </div>
                    {isReadOnlyPreview && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2">
                        Preview mode is read-only. Leave applications can only be submitted by the signed-in staff member.
                      </p>
                    )}
                    <button
                      type="submit"
                      disabled={submittingLeave || isReadOnlyPreview}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white transition"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {submittingLeave ? 'Submitting...' : 'Submit Leave Application'}
                    </button>
                  </form>

                  <div className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">My Leave Applications</h3>
                    </div>
                    {leaveRequests.length === 0 ? (
                      <div className="p-8 text-center text-xs text-slate-500">No leave requests submitted yet.</div>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {leaveRequests.map((r) => (
                          <div key={r.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-slate-900 dark:text-white">
                                  {LEAVE_LABELS[r.category] ?? r.category}
                                </span>
                                <StatusBadge status={r.status} />
                              </div>
                              <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                                {r.startDate} to {r.endDate} ({r.daysCount} day{r.daysCount === 1 ? '' : 's'})
                              </div>
                              <div className="text-slate-600 dark:text-slate-300 mt-1">{r.reason}</div>
                              {r.reviewNote && (
                                <div className="text-[11px] text-slate-500 mt-1">
                                  HR Note ({r.reviewedByName}): {r.reviewNote}
                                </div>
                              )}
                            </div>
                            {r.hasAttachment && (
                              <button
                                type="button"
                                onClick={() => void handleDownloadLeaveNote(r.id, r.attachmentName || 'medical-note.pdf')}
                                className="inline-flex items-center gap-1 text-[#228B22] hover:underline font-medium shrink-0"
                              >
                                <Download className="h-3.5 w-3.5" />
                                Attachment
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {tab === 'bank' && (
              <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
                <form
                  onSubmit={(e) => void handleSubmitBankChange(e)}
                  className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
                >
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Request Bank / M-Pesa Update</h3>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-3 text-xs">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Current Payout Account</div>
                    <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                      {currentPayment
                        ? currentPayment.paymentChannel === 'MPESA'
                          ? `M-Pesa · ${currentPayment.mpesaPhoneMasked ?? 'Not set'}`
                          : `${currentPayment.bankName || 'Bank'} · ${currentPayment.bankAccountMasked ?? 'Not set'}`
                        : 'Not configured yet'}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Payment Channel
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {(['BANK', 'MPESA'] as const).map((ch) => (
                        <button
                          key={ch}
                          type="button"
                          onClick={() => setPayChannel(ch)}
                          className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                            payChannel === ch
                              ? 'border-[#228B22] bg-emerald-50 text-[#228B22] dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {ch === 'BANK' ? 'Bank Transfer' : 'M-Pesa'}
                        </button>
                      ))}
                    </div>
                  </div>

                  {payChannel === 'BANK' ? (
                    <>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Bank
                        </label>
                        <select
                          value={bankCode}
                          onChange={(e) => setBankCode(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                        >
                          {banks.length > 0 ? (
                            banks.map((b) => (
                              <option key={b.code} value={b.code}>
                                {b.shortName} ({b.code})
                              </option>
                            ))
                          ) : (
                            <>
                              <option value="01">KCB Bank (01)</option>
                              <option value="68">Equity Bank (68)</option>
                              <option value="11">Co-operative Bank (11)</option>
                            </>
                          )}
                        </select>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                            Branch Code
                          </label>
                          <input
                            type="text"
                            value={bankBranchCode}
                            onChange={(e) => setBankBranchCode(e.target.value)}
                            placeholder="Optional"
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                          />
                        </div>
                        <div className="col-span-2">
                          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                            Account Number
                          </label>
                          <input
                            type="text"
                            required
                            value={bankAccountNumber}
                            onChange={(e) => setBankAccountNumber(e.target.value)}
                            placeholder="Enter new account number"
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                          />
                        </div>
                      </div>
                    </>
                  ) : (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        M-Pesa Phone Number
                      </label>
                      <input
                        type="tel"
                        required
                        value={mpesaPhone}
                        onChange={(e) => setMpesaPhone(e.target.value)}
                        placeholder="07XX XXX XXX"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Reason for Change
                    </label>
                    <textarea
                      rows={2}
                      required
                      value={bankReason}
                      onChange={(e) => setBankReason(e.target.value)}
                      placeholder="e.g. Closed old account, switched salary bank..."
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Account numbers are encrypted immediately and masked in views. Changes take effect only after Bursar/Admin approval.
                  </p>
                  {isReadOnlyPreview && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2">
                      Preview mode is read-only. Bank updates can only be requested by the signed-in staff member.
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={submittingBank || isReadOnlyPreview}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white transition"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {submittingBank ? 'Submitting...' : 'Submit Update Request'}
                  </button>
                </form>

                <div className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Bank Update History</h3>
                  </div>
                  {bankRequests.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">No bank update requests submitted yet.</div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {bankRequests.map((r) => (
                        <div key={r.id} className="px-5 py-3.5 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {r.paymentChannel === 'MPESA'
                                ? `M-Pesa · ${r.mpesaPhoneMasked}`
                                : `${r.bankName || r.bankCode} · ${r.bankAccountMasked}`}
                            </span>
                            <StatusBadge status={r.status} />
                          </div>
                          <div className="text-slate-600 dark:text-slate-300">{r.reason}</div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                            {r.status === 'APPROVED' ? (
                              <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                            ) : r.status === 'REJECTED' ? (
                              <XCircle className="h-3 w-3 text-rose-600" />
                            ) : (
                              <Clock className="h-3 w-3 text-amber-600" />
                            )}
                            Submitted {r.createdAt.slice(0, 10)}
                            {r.reviewedByName ? ` · Reviewed by ${r.reviewedByName}` : ''}
                            {r.reviewNote ? ` — "${r.reviewNote}"` : ''}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
