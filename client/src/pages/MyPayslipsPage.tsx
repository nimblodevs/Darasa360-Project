import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Download,
  FileSpreadsheet,
  FileText,
  Receipt,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { AppShell } from '../components/AppShell.tsx';
import { LoadingState, TableSkeletonRows } from '../components/LoadingState.tsx';
import {
  PAGE_HEADER_PRIMARY_BTN,
  PAGE_HEADER_SECONDARY_BTN,
  PageHeader,
} from '../components/PageHeader.tsx';
import {
  RoleStaffSwitcher,
  appendPreviewStaffQuery,
  useRoleStaffPreview,
} from '../components/RoleStaffSwitcher.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch, apiFetchBlob, downloadBlob } from '../lib/api.ts';

interface MyPayslipRow {
  entryId: string;
  runId: string;
  runNumber: string;
  periodYear: number;
  periodMonth: number;
  paidAt?: string | null;
  staffNumber?: string;
  fullName?: string;
  designation?: string | null;
  department?: string | null;
  staffEmployerType?: 'BOM' | 'TSC_SECONDED';
  isPrimaryEmployee?: boolean;
  paymentChannel?: 'BANK' | 'MPESA';
  bankAccountMasked?: string | null;
  mpesaPhoneMasked?: string | null;
  // Earnings breakdown
  proratedBasicSalaryCents?: number;
  proratedHousingAllowanceCents?: number;
  proratedTransportAllowanceCents?: number;
  proratedOtherAllowancesCents?: number;
  overtimeCents?: number;
  bonusCents?: number;
  leavePayCents?: number;
  nonCashBenefitsCents?: number;
  grossPayCents: number;
  // Tax & statutory breakdown
  taxableIncomeCents?: number;
  grossPayeCents?: number;
  personalReliefCents?: number;
  insuranceReliefCents?: number;
  netPayeCents?: number;
  nssfTotalEmployeeCents?: number;
  shifEmployeeCents?: number;
  housingLevyEmployeeCents?: number;
  totalStatutoryDeductionsCents?: number;
  // Voluntary & other deductions
  voluntaryPensionCents?: number;
  helbDeductionCents?: number;
  saccoDeductionCents?: number;
  advanceRecoveryCents?: number;
  unpaidLeaveDeductionCents?: number;
  otherPostTaxDeductionsCents?: number;
  totalDeductionsCents: number;
  netPayCents: number;
  adjustmentNote?: string | null;
  disbursementStatus: string;
  payslipStatus: string;
  payslipGeneratedAt: string | null;
  verificationHash: string;
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_FULL = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function fmtKes(cents: number): string {
  return `KES ${(cents / 100).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtKesCompact(cents: number): string {
  const val = cents / 100;
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `${Math.round(val / 1_000)}k`;
  return `${Math.round(val)}`;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' });
}

function channelSummary(slip: MyPayslipRow): string {
  if (slip.paymentChannel === 'MPESA') {
    return slip.mpesaPhoneMasked ? `M-Pesa · ${slip.mpesaPhoneMasked}` : 'M-Pesa';
  }
  return slip.bankAccountMasked ? `Bank · ${slip.bankAccountMasked}` : 'Bank EFT';
}

function StatementLine({
  label,
  valueCents,
  muted,
  tone = 'default',
  sublabel,
}: {
  label: string;
  valueCents: number;
  muted?: boolean;
  tone?: 'default' | 'deduction' | 'credit';
  sublabel?: string;
}) {
  const valueClass =
    tone === 'deduction'
      ? 'text-slate-700 dark:text-slate-300'
      : tone === 'credit'
        ? 'text-[#1B6E1B] dark:text-[#4ade80]'
        : 'text-slate-900 dark:text-slate-100';

  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-xs">
      <div className="min-w-0">
        <span className={muted ? 'text-slate-500 dark:text-slate-400' : 'text-slate-700 dark:text-slate-300'}>
          {label}
        </span>
        {sublabel && (
          <span className="ml-1.5 text-[11px] text-slate-400 dark:text-slate-500">{sublabel}</span>
        )}
      </div>
      <span className={`font-mono tabular-nums whitespace-nowrap shrink-0 ${valueClass}`}>
        {tone === 'deduction' && valueCents > 0 ? `−${fmtKes(valueCents)}` : fmtKes(valueCents)}
      </span>
    </div>
  );
}

export function MyPayslipsPage() {
  const { notify } = useToast();
  const preview = useRoleStaffPreview();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [payslips, setPayslips] = useState<MyPayslipRow[]>([]);
  const [p9Years, setP9Years] = useState<number[]>([]);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [selectedYear, setSelectedYear] = useState<number | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!preview.isPreviewReady) {
      setLoading(true);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [slips, years] = await Promise.all([
        apiFetch<MyPayslipRow[]>(
          appendPreviewStaffQuery('/v1/payroll/me/payslips', preview.selectedStaffId)
        ),
        apiFetch<number[]>(
          appendPreviewStaffQuery('/v1/payroll/me/p9a-years', preview.selectedStaffId)
        ),
      ]);
      setPayslips(slips);
      setP9Years(years);
      if (slips.length > 0) {
        const latestYear = slips[0].periodYear;
        setSelectedYear((prev) => (prev === 'ALL' ? latestYear : prev));
        setSelectedEntryId((prev) =>
          prev && slips.some((s) => s.entryId === prev) ? prev : slips[0].entryId
        );
      } else {
        setSelectedEntryId(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load your payslips.');
    } finally {
      setLoading(false);
    }
  }, [preview.isPreviewReady, preview.selectedStaffId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const availableYears = useMemo(() => {
    const yrs = new Set<number>(p9Years);
    for (const s of payslips) yrs.add(s.periodYear);
    return Array.from(yrs).sort((a, b) => b - a);
  }, [p9Years, payslips]);

  const yearScopedPayslips = useMemo(() => {
    if (selectedYear === 'ALL') return payslips;
    return payslips.filter((s) => s.periodYear === selectedYear);
  }, [payslips, selectedYear]);

  const filteredPayslips = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return yearScopedPayslips;
    return yearScopedPayslips.filter((s) => {
      const monthFull = (MONTHS_FULL[s.periodMonth - 1] ?? '').toLowerCase();
      const monthShort = (MONTHS_SHORT[s.periodMonth - 1] ?? '').toLowerCase();
      const run = s.runNumber.toLowerCase();
      const yr = String(s.periodYear);
      return monthFull.includes(q) || monthShort.includes(q) || run.includes(q) || yr.includes(q);
    });
  }, [yearScopedPayslips, searchQuery]);

  const selectedSlip = useMemo(() => {
    if (!selectedEntryId) return filteredPayslips[0] ?? payslips[0] ?? null;
    return (
      payslips.find((s) => s.entryId === selectedEntryId) ??
      filteredPayslips[0] ??
      payslips[0] ??
      null
    );
  }, [payslips, filteredPayslips, selectedEntryId]);

  const activeTaxYear = useMemo(() => {
    if (selectedYear !== 'ALL') return selectedYear;
    return p9Years[0] ?? availableYears[0] ?? new Date().getFullYear();
  }, [selectedYear, p9Years, availableYears]);

  const yearTotals = useMemo(() => {
    const source = yearScopedPayslips;
    const grossCents = source.reduce((a, s) => a + s.grossPayCents, 0);
    const dedCents = source.reduce((a, s) => a + s.totalDeductionsCents, 0);
    const netCents = source.reduce((a, s) => a + s.netPayCents, 0);
    const payeCents = source.reduce((a, s) => a + (s.netPayeCents ?? 0), 0);
    const statutoryCents = source.reduce(
      (a, s) => a + (s.totalStatutoryDeductionsCents ?? s.totalDeductionsCents),
      0
    );
    const takeHomePct = grossCents > 0 ? Math.round((netCents / grossCents) * 100) : 0;
    const effectiveTaxPct = grossCents > 0 ? ((payeCents / grossCents) * 100).toFixed(1) : '0.0';
    return {
      count: source.length,
      grossCents,
      dedCents,
      netCents,
      payeCents,
      statutoryCents,
      takeHomePct,
      effectiveTaxPct,
    };
  }, [yearScopedPayslips]);

  // Chronological monthly chart rows (Jan → Dec for selected year, or latest 12 slips)
  const chartRows = useMemo(() => {
    const sorted = [...yearScopedPayslips]
      .sort((a, b) => a.periodYear - b.periodYear || a.periodMonth - b.periodMonth)
      .slice(-12);
    const maxGross = sorted.reduce((m, s) => Math.max(m, s.grossPayCents), 0);
    return { rows: sorted, maxGross: maxGross > 0 ? maxGross : 1 };
  }, [yearScopedPayslips]);

  const p9Cards = useMemo(() => {
    const years = Array.from(new Set(p9Years)).sort((a, b) => b - a);
    return years.map((yr) => {
      const items = payslips.filter((p) => p.periodYear === yr);
      return {
        year: yr,
        months: items.length,
        grossCents: items.reduce((a, s) => a + s.grossPayCents, 0),
        payeCents: items.reduce((a, s) => a + (s.netPayeCents ?? 0), 0),
        netCents: items.reduce((a, s) => a + s.netPayCents, 0),
      };
    });
  }, [p9Years, payslips]);

  const handleDownloadPayslip = async (entryId: string, label: string) => {
    setDownloadingId(entryId);
    try {
      const { blob, filename } = await apiFetchBlob(
        appendPreviewStaffQuery(`/v1/payroll/entries/${entryId}/payslip-pdf`, preview.selectedStaffId)
      );
      downloadBlob(blob, filename ?? `Payslip_${label}.pdf`);
      notify('success', `Downloaded payslip for ${label.replace('_', ' ')}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not download payslip.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadP9 = async (year: number) => {
    setDownloadingId(`p9-${year}`);
    try {
      const { blob, filename } = await apiFetchBlob(
        appendPreviewStaffQuery(`/v1/payroll/me/p9a/${year}/pdf`, preview.selectedStaffId)
      );
      downloadBlob(blob, filename ?? `KRA_P9A_${year}.pdf`);
      notify('success', `Downloaded ${year} KRA Form P9A tax card.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not download Form P9A.');
    } finally {
      setDownloadingId(null);
    }
  };

  const latestSlip = payslips[0] ?? null;
  const employeeMetaParts = useMemo(() => {
    if (!latestSlip) return [];
    const parts: string[] = [];
    if (latestSlip.staffNumber) parts.push(latestSlip.staffNumber);
    if (latestSlip.designation) parts.push(latestSlip.designation);
    if (latestSlip.staffEmployerType) {
      parts.push(latestSlip.staffEmployerType === 'TSC_SECONDED' ? 'TSC-Seconded' : 'BOM Staff');
    }
    if (latestSlip.isPrimaryEmployee === false) parts.push('Secondary PAYE');
    return parts;
  }, [latestSlip]);

  const periodScopeLabel = selectedYear === 'ALL' ? 'All Years' : `${selectedYear} YTD`;

  // Compute statement earnings & deductions arrays cleanly (hide zero optional lines)
  const earningLines = useMemo(() => {
    if (!selectedSlip) return [];
    const s = selectedSlip;
    const items: Array<{ label: string; valueCents: number; sublabel?: string }> = [];
    if (s.proratedBasicSalaryCents !== undefined) {
      items.push({ label: 'Basic Salary', valueCents: s.proratedBasicSalaryCents });
      if ((s.proratedHousingAllowanceCents ?? 0) > 0) {
        items.push({ label: 'Housing Allowance', valueCents: s.proratedHousingAllowanceCents! });
      }
      if ((s.proratedTransportAllowanceCents ?? 0) > 0) {
        items.push({ label: 'Transport Allowance', valueCents: s.proratedTransportAllowanceCents! });
      }
      if ((s.proratedOtherAllowancesCents ?? 0) > 0) {
        items.push({ label: 'Other Allowances', valueCents: s.proratedOtherAllowancesCents! });
      }
      if ((s.overtimeCents ?? 0) > 0) {
        items.push({ label: 'Overtime / Extra Duties', valueCents: s.overtimeCents! });
      }
      if ((s.leavePayCents ?? 0) > 0) {
        items.push({ label: 'Leave Allowance', valueCents: s.leavePayCents! });
      }
      if ((s.bonusCents ?? 0) > 0) {
        items.push({ label: 'Bonus', valueCents: s.bonusCents! });
      }
      if ((s.nonCashBenefitsCents ?? 0) > 0) {
        items.push({
          label: 'Non-Cash Benefits',
          valueCents: s.nonCashBenefitsCents!,
          sublabel: 'taxable',
        });
      }
    } else {
      items.push({ label: 'Gross Earnings', valueCents: s.grossPayCents });
    }
    return items;
  }, [selectedSlip]);

  const statutoryLines = useMemo(() => {
    if (!selectedSlip) return [];
    const s = selectedSlip;
    const items: Array<{ label: string; valueCents: number; sublabel?: string }> = [];
    if (s.netPayeCents !== undefined) {
      const totalRelief = (s.personalReliefCents ?? 0) + (s.insuranceReliefCents ?? 0);
      items.push({
        label: 'PAYE Income Tax',
        valueCents: s.netPayeCents,
        sublabel: totalRelief > 0 ? `after ${fmtKes(totalRelief)} relief` : undefined,
      });
    }
    if ((s.nssfTotalEmployeeCents ?? 0) > 0) {
      items.push({ label: 'NSSF Contribution', valueCents: s.nssfTotalEmployeeCents! });
    }
    if ((s.shifEmployeeCents ?? 0) > 0) {
      items.push({ label: 'SHIF (SHA) Health Fund', valueCents: s.shifEmployeeCents! });
    }
    if ((s.housingLevyEmployeeCents ?? 0) > 0) {
      items.push({ label: 'Affordable Housing Levy', valueCents: s.housingLevyEmployeeCents! });
    }
    return items;
  }, [selectedSlip]);

  const voluntaryLines = useMemo(() => {
    if (!selectedSlip) return [];
    const s = selectedSlip;
    const items: Array<{ label: string; valueCents: number }> = [];
    if ((s.voluntaryPensionCents ?? 0) > 0) {
      items.push({ label: 'Voluntary Pension (RBA)', valueCents: s.voluntaryPensionCents! });
    }
    if ((s.saccoDeductionCents ?? 0) > 0) {
      items.push({ label: 'SACCO Savings', valueCents: s.saccoDeductionCents! });
    }
    if ((s.helbDeductionCents ?? 0) > 0) {
      items.push({ label: 'HELB Loan Repayment', valueCents: s.helbDeductionCents! });
    }
    if ((s.advanceRecoveryCents ?? 0) > 0) {
      items.push({ label: 'Salary Advance Recovery', valueCents: s.advanceRecoveryCents! });
    }
    if ((s.unpaidLeaveDeductionCents ?? 0) > 0) {
      items.push({ label: 'Unpaid Leave Deduction', valueCents: s.unpaidLeaveDeductionCents! });
    }
    if ((s.otherPostTaxDeductionsCents ?? 0) > 0) {
      items.push({ label: 'Other Deductions', valueCents: s.otherPostTaxDeductionsCents! });
    }
    return items;
  }, [selectedSlip]);

  const selectedLabel = selectedSlip
    ? `${MONTHS_SHORT[selectedSlip.periodMonth - 1] ?? selectedSlip.periodMonth}_${selectedSlip.periodYear}`
    : '';

  const selectedNetPct =
    selectedSlip && selectedSlip.grossPayCents > 0
      ? Math.max(0, Math.min(100, Math.round((selectedSlip.netPayCents / selectedSlip.grossPayCents) * 100)))
      : 0;

  return (
    <AppShell title="My Payslips & P9A" breadcrumb="My Payslips">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        <RoleStaffSwitcher preview={preview} />
        <PageHeader
          title="My Payslips & P9A"
          subtitle={
            employeeMetaParts.length > 0
              ? employeeMetaParts.join(' · ')
              : 'Verified monthly payslips and annual KRA Form P9A tax deduction cards.'
          }
          icon={Receipt}
          actions={
            <div className="flex items-center gap-2">
              {p9Years.includes(activeTaxYear) && (
                <button
                  type="button"
                  disabled={downloadingId === `p9-${activeTaxYear}`}
                  onClick={() => void handleDownloadP9(activeTaxYear)}
                  className={PAGE_HEADER_PRIMARY_BTN}
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>
                    {downloadingId === `p9-${activeTaxYear}`
                      ? 'Preparing…'
                      : `${activeTaxYear} Form P9A`}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void loadData()}
                title="Refresh payslips"
                aria-label="Refresh payslips"
                className={PAGE_HEADER_SECONDARY_BTN}
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          }
          footer={
            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800 -mx-5 -mb-5 sm:-mx-6 sm:-mb-6">
              <div className="px-5 py-4 sm:px-6">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Latest Net Pay
                </p>
                <p className="mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums text-[#1B6E1B] dark:text-[#4ade80]">
                  {loading ? '—' : latestSlip ? fmtKes(latestSlip.netPayCents) : '—'}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {latestSlip
                    ? `${MONTHS_FULL[latestSlip.periodMonth - 1] ?? latestSlip.periodMonth} ${latestSlip.periodYear}`
                    : 'No paid run yet'}
                </p>
              </div>
              <div className="px-5 py-4 sm:px-6">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {periodScopeLabel} Gross
                </p>
                <p className="mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {loading ? '—' : fmtKes(yearTotals.grossCents)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {yearTotals.count} paid {yearTotals.count === 1 ? 'month' : 'months'}
                </p>
              </div>
              <div className="px-5 py-4 sm:px-6">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {periodScopeLabel} Net Take-Home
                </p>
                <p className="mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {loading ? '—' : fmtKes(yearTotals.netCents)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {yearTotals.grossCents > 0 ? `${yearTotals.takeHomePct}% of gross pay` : '—'}
                </p>
              </div>
              <div className="px-5 py-4 sm:px-6">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {periodScopeLabel} PAYE &amp; Statutory
                </p>
                <p className="mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {loading ? '—' : fmtKes(yearTotals.statutoryCents)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {yearTotals.grossCents > 0
                    ? `${yearTotals.effectiveTaxPct}% effective PAYE`
                    : 'PAYE · NSSF · SHIF · AHL'}
                </p>
              </div>
            </div>
          }
        />

        {error && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-800 dark:text-rose-200">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadData()}
              className="whitespace-nowrap shrink-0 font-semibold text-rose-700 dark:text-rose-300 hover:underline"
            >
              Retry
            </button>
          </div>
        )}

        {/* Filter & Search Toolbar */}
        {!loading && payslips.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 w-fit"
              role="tablist"
              aria-label="Filter by tax year"
            >
              {availableYears.map((yr) => {
                const active = selectedYear === yr;
                return (
                  <button
                    key={yr}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedYear(yr)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#228B22] text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {yr}
                  </button>
                );
              })}
              {availableYears.length > 1 && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={selectedYear === 'ALL'}
                  onClick={() => setSelectedYear('ALL')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    selectedYear === 'ALL'
                      ? 'bg-[#228B22] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  All Years
                </button>
              )}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search month or run #"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-8 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]"
              />
            </div>
          </div>
        )}

        {/* Loading state */}
        {loading ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
                <LoadingState variant="inline" label="Loading monthly payslips…" />
              </div>
              <table className="w-full">
                <tbody>
                  <TableSkeletonRows
                    rows={6}
                    columns={[
                      { key: 'period' },
                      { key: 'gross', align: 'right' },
                      { key: 'ded', align: 'right' },
                      { key: 'net', align: 'right' },
                      { key: 'pdf', align: 'right' },
                    ]}
                  />
                </tbody>
              </table>
            </section>
            <aside className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <LoadingState variant="inline" label="Preparing statement preview…" />
            </aside>
          </div>
        ) : payslips.length === 0 ? (
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-14 text-center space-y-2">
            <Receipt className="h-8 w-8 mx-auto text-slate-300 dark:text-slate-600" />
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              No payslips available yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Verified payslips and annual KRA Form P9A tax cards appear here automatically once your account is linked to an active staff record and payroll is disbursed.
            </p>
          </section>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left column: Trend Chart + Payslip Ledger */}
            <div className="lg:col-span-7 space-y-6 min-w-0">
              {/* Gross vs Net Trend */}
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Gross vs. Net Compensation
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Click any month to inspect its itemized statement
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-slate-200 dark:bg-slate-700" />
                      Gross
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-[#228B22]" />
                      Net Pay
                    </span>
                  </div>
                </div>

                <div className="grid grid-flow-col auto-cols-fr gap-1.5 sm:gap-2 items-end h-36 pt-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                  {chartRows.rows.map((row) => {
                    const grossPct = Math.max(8, Math.round((row.grossPayCents / chartRows.maxGross) * 100));
                    const netPct = Math.max(6, Math.round((row.netPayCents / chartRows.maxGross) * 100));
                    const isActive = selectedSlip?.entryId === row.entryId;
                    const monthShort = MONTHS_SHORT[row.periodMonth - 1] ?? String(row.periodMonth);
                    return (
                      <button
                        key={row.entryId}
                        type="button"
                        onClick={() => setSelectedEntryId(row.entryId)}
                        title={`${monthShort} ${row.periodYear} — Gross ${fmtKes(row.grossPayCents)} · Net ${fmtKes(row.netPayCents)}`}
                        className="group flex flex-col items-center justify-end h-full gap-1.5 focus:outline-none"
                      >
                        <div className="relative flex items-end justify-center gap-0.5 w-full h-full">
                          <div
                            className={`w-2 sm:w-2.5 rounded-t-[2px] transition-colors ${
                              isActive
                                ? 'bg-slate-400 dark:bg-slate-500'
                                : 'bg-slate-200 dark:bg-slate-700 group-hover:bg-slate-300 dark:group-hover:bg-slate-600'
                            }`}
                            style={{ height: `${grossPct}%` }}
                          />
                          <div
                            className={`w-2 sm:w-2.5 rounded-t-[2px] transition-colors ${
                              isActive
                                ? 'bg-[#1B6E1B] dark:bg-[#4ade80]'
                                : 'bg-[#228B22]/80 group-hover:bg-[#1B6E1B]'
                            }`}
                            style={{ height: `${netPct}%` }}
                          />
                        </div>
                        <span
                          className={`text-[10px] font-medium whitespace-nowrap ${
                            isActive
                              ? 'text-[#1B6E1B] dark:text-[#4ade80] font-semibold'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {monthShort}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-2 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                  <span>Peak month gross: {fmtKesCompact(chartRows.maxGross)} KES</span>
                  <span>
                    Avg net:{' '}
                    {chartRows.rows.length > 0
                      ? fmtKes(
                          Math.round(
                            chartRows.rows.reduce((a, r) => a + r.netPayCents, 0) /
                              chartRows.rows.length
                          )
                        )
                      : '—'}
                  </span>
                </div>
              </section>

              {/* Monthly Payslips Table */}
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-[#1B6E1B] dark:text-[#4ade80]" />
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Monthly Payslips
                    </h2>
                  </div>
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                    {filteredPayslips.length} {filteredPayslips.length === 1 ? 'statement' : 'statements'}
                  </span>
                </div>

                {filteredPayslips.length === 0 ? (
                  <div className="px-6 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    No payslips match &ldquo;{searchQuery}&rdquo;.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        <tr>
                          <th className="px-5 py-2.5 font-medium whitespace-nowrap">Period</th>
                          <th className="px-4 py-2.5 font-medium text-right whitespace-nowrap">Gross Pay</th>
                          <th className="px-4 py-2.5 font-medium text-right whitespace-nowrap">Deductions</th>
                          <th className="px-4 py-2.5 font-medium text-right whitespace-nowrap">Net Pay</th>
                          <th className="px-5 py-2.5 font-medium text-right whitespace-nowrap">PDF</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredPayslips.map((p) => {
                          const label = `${MONTHS_SHORT[p.periodMonth - 1] ?? p.periodMonth}_${p.periodYear}`;
                          const isSelected = selectedSlip?.entryId === p.entryId;
                          return (
                            <tr
                              key={p.entryId}
                              onClick={() => setSelectedEntryId(p.entryId)}
                              aria-selected={isSelected}
                              className={`cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-[#228B22]/[0.06] dark:bg-[#228B22]/15'
                                  : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                              }`}
                            >
                              <td className="px-5 py-3 whitespace-nowrap">
                                <div className="font-semibold text-slate-900 dark:text-slate-100">
                                  {MONTHS_FULL[p.periodMonth - 1] ?? p.periodMonth} {p.periodYear}
                                </div>
                                <div className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                                  {p.runNumber}
                                </div>
                              </td>
                              <td className="px-4 py-3 font-mono tabular-nums text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                {fmtKes(p.grossPayCents)}
                              </td>
                              <td className="px-4 py-3 font-mono tabular-nums text-right text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                {fmtKes(p.totalDeductionsCents)}
                              </td>
                              <td
                                className={`px-4 py-3 font-mono tabular-nums text-right font-semibold whitespace-nowrap ${
                                  isSelected
                                    ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                                    : 'text-slate-900 dark:text-slate-100'
                                }`}
                              >
                                {fmtKes(p.netPayCents)}
                              </td>
                              <td className="px-5 py-3 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  disabled={downloadingId === p.entryId}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleDownloadPayslip(p.entryId, label);
                                  }}
                                  aria-label={`Download PDF for ${MONTHS_FULL[p.periodMonth - 1] ?? p.periodMonth} ${p.periodYear}`}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#228B22] hover:text-[#1B6E1B] dark:hover:text-[#4ade80] px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50 transition-colors"
                                >
                                  <Download className="h-3 w-3" />
                                  {downloadingId === p.entryId ? '…' : 'PDF'}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>

            {/* Right column: Sticky Itemized Statement Preview */}
            <aside className="lg:col-span-5 lg:sticky lg:top-6 min-w-0">
              {selectedSlip && (
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                  {/* Statement Header */}
                  <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Statement Preview
                        </p>
                        <h3 className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">
                          {MONTHS_FULL[selectedSlip.periodMonth - 1] ?? selectedSlip.periodMonth}{' '}
                          {selectedSlip.periodYear}
                        </h3>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {selectedSlip.runNumber} · Paid {formatDate(selectedSlip.paidAt ?? selectedSlip.payslipGeneratedAt)}
                        </p>
                      </div>
                      <span className="text-[11px] font-semibold text-[#1B6E1B] dark:text-[#4ade80] whitespace-nowrap shrink-0">
                        Paid
                      </span>
                    </div>

                    {/* Focal Net Take-Home & Allocation Bar */}
                    <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Net Take-Home Pay
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {channelSummary(selectedSlip)}
                        </span>
                      </div>
                      <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#1B6E1B] dark:text-[#4ade80]">
                        {fmtKes(selectedSlip.netPayCents)}
                      </p>

                      <div className="mt-3 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                        <div
                          className="h-full bg-[#228B22] transition-all"
                          style={{ width: `${selectedNetPct}%` }}
                        />
                        <div
                          className="h-full bg-slate-300 dark:bg-slate-600 transition-all"
                          style={{ width: `${100 - selectedNetPct}%` }}
                        />
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        <span>Net {selectedNetPct}%</span>
                        <span>Deductions {100 - selectedNetPct}%</span>
                      </div>
                    </div>
                  </div>

                  {/* Itemized Breakdown */}
                  <div className="px-5 py-4 space-y-5">
                    {/* Earnings */}
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                        Earnings
                      </p>
                      <div className="divide-y divide-slate-100/80 dark:divide-slate-800/80">
                        {earningLines.map((line) => (
                          <StatementLine
                            key={line.label}
                            label={line.label}
                            valueCents={line.valueCents}
                            sublabel={line.sublabel}
                          />
                        ))}
                        <div className="flex items-baseline justify-between gap-3 pt-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                          <span>Gross Pay</span>
                          <span className="font-mono tabular-nums">
                            {fmtKes(selectedSlip.grossPayCents)}
                          </span>
                        </div>
                      </div>
                      {selectedSlip.adjustmentNote && (
                        <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                          Note: {selectedSlip.adjustmentNote}
                        </p>
                      )}
                    </div>

                    {/* Statutory & Tax Deductions */}
                    {(statutoryLines.length > 0 || voluntaryLines.length > 0) && (
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                          Statutory &amp; Deductions
                        </p>
                        <div className="divide-y divide-slate-100/80 dark:divide-slate-800/80">
                          {statutoryLines.map((line) => (
                            <StatementLine
                              key={line.label}
                              label={line.label}
                              valueCents={line.valueCents}
                              sublabel={line.sublabel}
                              tone="deduction"
                            />
                          ))}
                          {voluntaryLines.map((line) => (
                            <StatementLine
                              key={line.label}
                              label={line.label}
                              valueCents={line.valueCents}
                              tone="deduction"
                            />
                          ))}
                          <div className="flex items-baseline justify-between gap-3 pt-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                            <span>Total Deductions</span>
                            <span className="font-mono tabular-nums">
                              −{fmtKes(selectedSlip.totalDeductionsCents)}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Taxable Pay Reference */}
                    {selectedSlip.taxableIncomeCents !== undefined && (
                      <div className="flex items-baseline justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>Chargeable / Taxable Pay</span>
                        <span className="font-mono tabular-nums">
                          {fmtKes(selectedSlip.taxableIncomeCents)}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Actions Footer */}
                  <div className="px-5 py-4 bg-slate-50/70 dark:bg-slate-950/50 border-t border-slate-100 dark:border-slate-800 space-y-3">
                    <button
                      type="button"
                      disabled={downloadingId === selectedSlip.entryId}
                      onClick={() => void handleDownloadPayslip(selectedSlip.entryId, selectedLabel)}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50 transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {downloadingId === selectedSlip.entryId
                        ? 'Downloading PDF…'
                        : `Download ${MONTHS_SHORT[selectedSlip.periodMonth - 1] ?? selectedSlip.periodMonth} ${selectedSlip.periodYear} Payslip (PDF)`}
                    </button>

                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-mono truncate">
                        <ShieldCheck className="h-3.5 w-3.5 text-[#1B6E1B] dark:text-[#4ade80] shrink-0" />
                        {selectedSlip.verificationHash.slice(0, 14)}…
                      </span>
                      <a
                        href={`/verify-payslip/${encodeURIComponent(selectedSlip.verificationHash)}`}
                        className="inline-flex items-center gap-0.5 font-semibold text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap shrink-0"
                      >
                        Verify QR
                        <ArrowUpRight className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                </section>
              )}
            </aside>
          </div>
        )}

        {/* Annual KRA Form P9A Tax Deduction Cards */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-[#1B6E1B] dark:text-[#4ade80]" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Annual KRA Form P9A Tax Deduction Cards
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Official annual tax return summary for iTax filing
                </p>
              </div>
            </div>
          </div>

          {loading ? (
            <div className="px-5 py-4">
              <LoadingState variant="inline" label="Loading tax years…" />
            </div>
          ) : p9Cards.length === 0 ? (
            <div className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400">
              No tax years are available yet. Form P9A appears once at least one payroll run linked to your staff profile is marked paid.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-5 py-2.5 font-medium whitespace-nowrap">Tax Year</th>
                    <th className="px-4 py-2.5 font-medium whitespace-nowrap">Months</th>
                    <th className="px-4 py-2.5 font-medium text-right whitespace-nowrap">Annual Gross</th>
                    <th className="px-4 py-2.5 font-medium text-right whitespace-nowrap">Total PAYE</th>
                    <th className="px-4 py-2.5 font-medium text-right whitespace-nowrap">Annual Net</th>
                    <th className="px-5 py-2.5 font-medium text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {p9Cards.map((card) => (
                    <tr
                      key={card.year}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-5 py-3 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {card.year} Tax Year
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                        {card.months} paid {card.months === 1 ? 'month' : 'months'}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {fmtKes(card.grossCents)}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {fmtKes(card.payeCents)}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-right font-semibold text-[#1B6E1B] dark:text-[#4ade80] whitespace-nowrap">
                        {fmtKes(card.netCents)}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={downloadingId === `p9-${card.year}`}
                          onClick={() => void handleDownloadP9(card.year)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
                        >
                          <Download className="h-3 w-3" />
                          {downloadingId === `p9-${card.year}` ? 'Downloading…' : 'Download P9A'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
