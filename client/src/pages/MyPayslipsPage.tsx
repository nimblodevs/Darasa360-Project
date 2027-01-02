import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileSpreadsheet,
  Receipt,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { AppShell } from '../components/AppShell.tsx';
import { LoadingState, TableSkeletonRows } from '../components/LoadingState.tsx';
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
  payableDays?: number;
  totalPeriodDays?: number;
  unpaidLeaveDays?: number;
  halfPaySickDays?: number;
  annualLeaveBalanceDays?: number | null;
  leaveEncashmentDays?: number;
  leaveEncashmentCents?: number;
  proratedBasicSalaryCents?: number;
  proratedHousingAllowanceCents?: number;
  proratedTransportAllowanceCents?: number;
  proratedOtherAllowancesCents?: number;
  overtimeCents?: number;
  bonusCents?: number;
  leavePayCents?: number;
  nonCashBenefitsCents?: number;
  excessEmployerPensionBenefitCents?: number;
  lineItems?: Array<{
    id: string;
    code?: string;
    label: string;
    type: 'ALLOWANCE' | 'DEDUCTION';
    amountCents: number;
    isTaxable: boolean;
    isPensionable: boolean;
    isProratable: boolean;
    isPreTax: boolean;
    note?: string | null;
  }>;
  grossPayCents: number;
  taxableIncomeCents?: number;
  grossPayeCents?: number;
  personalReliefCents?: number;
  insuranceReliefCents?: number;
  netPayeCents?: number;
  nssfTotalEmployeeCents?: number;
  shifEmployeeCents?: number;
  housingLevyEmployeeCents?: number;
  totalStatutoryDeductionsCents?: number;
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

function fmtKesShort(cents: number): string {
  const val = cents / 100;
  if (val >= 1_000_000) return `KES ${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `KES ${Math.round(val / 1_000).toLocaleString('en-KE')}k`;
  return `KES ${Math.round(val)}`;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatChannel(slip: MyPayslipRow): string {
  if (slip.paymentChannel === 'MPESA') {
    return slip.mpesaPhoneMasked ? `M-Pesa · ${slip.mpesaPhoneMasked}` : 'M-Pesa';
  }
  return slip.bankAccountMasked ? `Bank EFT · ${slip.bankAccountMasked}` : 'Bank EFT';
}

function LedgerRow({
  label,
  valueCents,
  sublabel,
  tone = 'default',
}: {
  label: string;
  valueCents: number;
  sublabel?: string;
  tone?: 'default' | 'deduction' | 'highlight';
}) {
  const valCls =
    tone === 'highlight'
      ? 'text-[#1B6E1B] dark:text-[#4ade80] font-semibold'
      : tone === 'deduction'
        ? 'text-slate-700 dark:text-slate-300'
        : 'text-slate-900 dark:text-slate-100';

  return (
    <div className="flex items-baseline justify-between gap-4 py-2 text-[13px]">
      <div className="min-w-0">
        <span className="text-slate-700 dark:text-slate-300">{label}</span>
        {sublabel && (
          <span className="ml-2 text-xs text-slate-400 dark:text-slate-500">{sublabel}</span>
        )}
      </div>
      <span className={`font-mono tabular-nums whitespace-nowrap shrink-0 ${valCls}`}>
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
  const [hoveredEntryId, setHoveredEntryId] = useState<string | null>(null);
  const [copiedHash, setCopiedHash] = useState(false);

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
    const currentYear = new Date().getFullYear();
    const yrs = new Set<number>(p9Years);
    for (const s of payslips) yrs.add(s.periodYear);
    for (let y = currentYear; y >= currentYear - 4; y -= 1) {
      yrs.add(y);
    }
    return Array.from(yrs).sort((a, b) => b - a);
  }, [p9Years, payslips]);

  const payslipCountByYear = useMemo(() => {
    const counts = new Map<number, number>();
    for (const s of payslips) {
      counts.set(s.periodYear, (counts.get(s.periodYear) ?? 0) + 1);
    }
    return counts;
  }, [payslips]);

  const latestYearWithData = useMemo(() => {
    if (payslips.length === 0) return null;
    return payslips.reduce((max, s) => Math.max(max, s.periodYear), payslips[0].periodYear);
  }, [payslips]);

  const canStepOlder = useMemo(() => {
    if (availableYears.length === 0) return false;
    if (selectedYear === 'ALL') return availableYears.length > 0;
    const idx = availableYears.indexOf(selectedYear);
    return idx >= 0 && idx < availableYears.length - 1;
  }, [availableYears, selectedYear]);

  const canStepNewer = useMemo(() => {
    if (selectedYear === 'ALL') return false;
    const idx = availableYears.indexOf(selectedYear);
    return idx > 0;
  }, [availableYears, selectedYear]);

  const handleStepYear = useCallback(
    (direction: 'older' | 'newer') => {
      if (availableYears.length === 0) return;
      setHoveredEntryId(null);
      if (selectedYear === 'ALL') {
        const currentYear = new Date().getFullYear();
        const fallbackIdx =
          direction === 'older' && availableYears[0] === currentYear && availableYears.length > 1
            ? 1
            : 0;
        setSelectedYear(availableYears[fallbackIdx]);
        return;
      }
      const idx = availableYears.indexOf(selectedYear);
      if (idx === -1) {
        setSelectedYear(availableYears[0]);
        return;
      }
      const nextIdx = direction === 'older' ? idx + 1 : idx - 1;
      if (nextIdx >= 0 && nextIdx < availableYears.length) {
        setSelectedYear(availableYears[nextIdx]);
      }
    },
    [availableYears, selectedYear]
  );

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
      return (
        monthFull.includes(q) ||
        monthShort.includes(q) ||
        s.runNumber.toLowerCase().includes(q) ||
        String(s.periodYear).includes(q)
      );
    });
  }, [yearScopedPayslips, searchQuery]);

  const selectedSlip = useMemo(() => {
    if (yearScopedPayslips.length === 0) return null;
    if (!selectedEntryId) return filteredPayslips[0] ?? yearScopedPayslips[0] ?? null;
    return (
      filteredPayslips.find((s) => s.entryId === selectedEntryId) ??
      yearScopedPayslips.find((s) => s.entryId === selectedEntryId) ??
      filteredPayslips[0] ??
      yearScopedPayslips[0] ??
      null
    );
  }, [yearScopedPayslips, filteredPayslips, selectedEntryId]);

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

  const chartData = useMemo(() => {
    const sorted = [...yearScopedPayslips]
      .sort((a, b) => a.periodYear - b.periodYear || a.periodMonth - b.periodMonth)
      .slice(-12);
    const maxGross = sorted.reduce((m, s) => Math.max(m, s.grossPayCents), 0);
    const avgNet =
      sorted.length > 0
        ? Math.round(sorted.reduce((a, r) => a + r.netPayCents, 0) / sorted.length)
        : 0;
    return {
      rows: sorted,
      maxGross: maxGross > 0 ? maxGross : 1,
      avgNet,
      avgNetPct: maxGross > 0 ? Math.min(96, Math.max(4, (avgNet / maxGross) * 100)) : 0,
    };
  }, [yearScopedPayslips]);

  const focusedChartSlip = useMemo(() => {
    if (hoveredEntryId) {
      return chartData.rows.find((r) => r.entryId === hoveredEntryId) ?? selectedSlip;
    }
    return chartData.rows.find((r) => r.entryId === selectedSlip?.entryId) ?? chartData.rows[chartData.rows.length - 1] ?? null;
  }, [chartData.rows, hoveredEntryId, selectedSlip]);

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

  const handleCopyHash = async (hash: string) => {
    try {
      await navigator.clipboard.writeText(hash);
      setCopiedHash(true);
      notify('success', 'Verification hash copied.');
      window.setTimeout(() => setCopiedHash(false), 1800);
    } catch {
      notify('error', 'Could not copy verification hash.');
    }
  };

  const latestSlip = payslips[0] ?? null;

  const employeeMetaParts = useMemo(() => {
    if (!latestSlip) return [];
    const parts: string[] = [];
    if (latestSlip.staffNumber) parts.push(latestSlip.staffNumber);
    if (latestSlip.designation) parts.push(latestSlip.designation);
    if (latestSlip.department) parts.push(latestSlip.department);
    if (latestSlip.staffEmployerType) {
      parts.push(latestSlip.staffEmployerType === 'TSC_SECONDED' ? 'TSC-Seconded' : 'BOM Staff');
    }
    if (latestSlip.isPrimaryEmployee === false) parts.push('Secondary PAYE');
    return parts;
  }, [latestSlip]);

  const periodScopeLabel = selectedYear === 'ALL' ? 'All years' : `${selectedYear} YTD`;

  const earningLines = useMemo(() => {
    if (!selectedSlip) return [];
    const s = selectedSlip;
    const scaleLine = (amountCents: number, isProratable: boolean) => {
      if (!isProratable || !s.totalPeriodDays || s.totalPeriodDays <= 0 || s.payableDays === undefined) {
        return amountCents;
      }
      return Math.round((amountCents * s.payableDays) / s.totalPeriodDays);
    };
    const items: Array<{ label: string; valueCents: number; sublabel?: string }> = [];
    if (s.proratedBasicSalaryCents !== undefined) {
      items.push({ label: 'Basic salary', valueCents: s.proratedBasicSalaryCents });
      if ((s.proratedHousingAllowanceCents ?? 0) > 0) {
        items.push({ label: 'Housing allowance', valueCents: s.proratedHousingAllowanceCents! });
      }
      if ((s.proratedTransportAllowanceCents ?? 0) > 0) {
        items.push({ label: 'Transport allowance', valueCents: s.proratedTransportAllowanceCents! });
      }
      if ((s.proratedOtherAllowancesCents ?? 0) > 0) {
        items.push({ label: 'Other allowances', valueCents: s.proratedOtherAllowancesCents! });
      }
      if ((s.overtimeCents ?? 0) > 0) {
        items.push({ label: 'Overtime & extra duties', valueCents: s.overtimeCents! });
      }
      if ((s.leavePayCents ?? 0) > 0) {
        items.push({ label: 'Leave allowance', valueCents: s.leavePayCents! });
      }
      if ((s.bonusCents ?? 0) > 0) {
        items.push({ label: 'Bonus', valueCents: s.bonusCents! });
      }
      for (const li of s.lineItems ?? []) {
        if (li.type !== 'ALLOWANCE') continue;
        const scaled = scaleLine(li.amountCents, li.isProratable);
        if (scaled > 0) {
          items.push({
            label: li.label,
            valueCents: scaled,
            sublabel: li.isTaxable ? undefined : 'Non-taxable',
          });
        }
      }
      const totalBenefits = (s.nonCashBenefitsCents ?? 0) + (s.excessEmployerPensionBenefitCents ?? 0);
      if (totalBenefits > 0) {
        items.push({
          label:
            (s.excessEmployerPensionBenefitCents ?? 0) > 0 && (s.nonCashBenefitsCents ?? 0) === 0
              ? 'Excess employer pension benefit'
              : 'Non-cash benefits',
          valueCents: totalBenefits,
          sublabel: 'Taxable benefit',
        });
      }
    } else {
      items.push({ label: 'Gross earnings', valueCents: s.grossPayCents });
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
        label: 'PAYE income tax',
        valueCents: s.netPayeCents,
        sublabel: totalRelief > 0 ? `After ${fmtKes(totalRelief)} relief` : undefined,
      });
    }
    if ((s.nssfTotalEmployeeCents ?? 0) > 0) {
      items.push({ label: 'NSSF contribution', valueCents: s.nssfTotalEmployeeCents! });
    }
    if ((s.shifEmployeeCents ?? 0) > 0) {
      items.push({ label: 'SHIF (SHA) health fund', valueCents: s.shifEmployeeCents! });
    }
    if ((s.housingLevyEmployeeCents ?? 0) > 0) {
      items.push({ label: 'Affordable housing levy', valueCents: s.housingLevyEmployeeCents! });
    }
    return items;
  }, [selectedSlip]);

  const voluntaryLines = useMemo(() => {
    if (!selectedSlip) return [];
    const s = selectedSlip;
    const items: Array<{ label: string; valueCents: number }> = [];
    if ((s.voluntaryPensionCents ?? 0) > 0) {
      items.push({ label: 'Voluntary pension (RBA)', valueCents: s.voluntaryPensionCents! });
    }
    if ((s.saccoDeductionCents ?? 0) > 0) {
      items.push({ label: 'SACCO savings', valueCents: s.saccoDeductionCents! });
    }
    if ((s.helbDeductionCents ?? 0) > 0) {
      items.push({ label: 'HELB loan repayment', valueCents: s.helbDeductionCents! });
    }
    if ((s.advanceRecoveryCents ?? 0) > 0) {
      items.push({ label: 'Salary advance recovery', valueCents: s.advanceRecoveryCents! });
    }
    if ((s.unpaidLeaveDeductionCents ?? 0) > 0) {
      items.push({ label: 'Unpaid leave deduction', valueCents: s.unpaidLeaveDeductionCents! });
    }
    let postTaxCustomSum = 0;
    for (const li of s.lineItems ?? []) {
      if (li.type !== 'DEDUCTION') continue;
      if (li.amountCents > 0) {
        if (!li.isPreTax) postTaxCustomSum += li.amountCents;
        items.push({
          label: li.isPreTax ? `${li.label} (pre-tax)` : li.label,
          valueCents: li.amountCents,
        });
      }
    }
    const residualOther = Math.max(0, (s.otherPostTaxDeductionsCents ?? 0) - postTaxCustomSum);
    if (residualOther > 0) {
      items.push({ label: 'Other deductions', valueCents: residualOther });
    }
    return items;
  }, [selectedSlip]);

  const selectedAllocation = useMemo(() => {
    if (!selectedSlip || selectedSlip.grossPayCents <= 0) {
      return { netPct: 0, statPct: 0, otherPct: 0, statutoryCents: 0, otherCents: 0 };
    }
    const gross = selectedSlip.grossPayCents;
    const statutoryCents = Math.max(
      0,
      selectedSlip.totalStatutoryDeductionsCents ??
        (selectedSlip.netPayeCents ?? 0) +
          (selectedSlip.nssfTotalEmployeeCents ?? 0) +
          (selectedSlip.shifEmployeeCents ?? 0) +
          (selectedSlip.housingLevyEmployeeCents ?? 0)
    );
    const otherCents = Math.max(0, selectedSlip.totalDeductionsCents - statutoryCents);
    const netPct = Math.max(0, Math.min(100, Math.round((selectedSlip.netPayCents / gross) * 100)));
    const statPct = Math.max(0, Math.min(100 - netPct, Math.round((statutoryCents / gross) * 100)));
    const otherPct = Math.max(0, 100 - netPct - statPct);
    return { netPct, statPct, otherPct, statutoryCents, otherCents };
  }, [selectedSlip]);

  const selectedLabel = selectedSlip
    ? `${MONTHS_SHORT[selectedSlip.periodMonth - 1] ?? selectedSlip.periodMonth}_${selectedSlip.periodYear}`
    : '';

  const hasAttendanceDetails = Boolean(
    selectedSlip &&
      (selectedSlip.taxableIncomeCents !== undefined ||
        selectedSlip.annualLeaveBalanceDays != null ||
        (selectedSlip.unpaidLeaveDays ?? 0) > 0 ||
        (selectedSlip.halfPaySickDays ?? 0) > 0 ||
        (selectedSlip.leaveEncashmentDays ?? 0) > 0 ||
        (selectedSlip.payableDays !== undefined && selectedSlip.totalPeriodDays !== undefined))
  );

  return (
    <AppShell title="My Payslips" breadcrumb="My Payslips">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        <RoleStaffSwitcher preview={preview} />

        {/* Page Title & Primary Actions */}
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-slate-900 dark:text-slate-100">
              My Payslips
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {employeeMetaParts.length > 0
                ? employeeMetaParts.join(' · ')
                : 'Verified monthly compensation statements and annual KRA Form P9A tax cards.'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {p9Years.includes(activeTaxYear) && (
              <button
                type="button"
                disabled={downloadingId === `p9-${activeTaxYear}`}
                onClick={() => void handleDownloadP9(activeTaxYear)}
                className="h-10 inline-flex items-center gap-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-4 text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
              >
                <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {downloadingId === `p9-${activeTaxYear}`
                    ? 'Preparing PDF…'
                    : `Download ${activeTaxYear} P9A`}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadData()}
              aria-label="Refresh payslips"
              title="Refresh payslips"
              className="h-10 w-10 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          </div>
        </header>

        {error && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-sm text-rose-800 dark:text-rose-200">
            <div className="flex items-center gap-2.5 min-w-0">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadData()}
              className="font-semibold text-rose-700 dark:text-rose-300 hover:underline whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600"
            >
              Try again
            </button>
          </div>
        )}

        {/* Executive Compensation Summary Strip — Single Elevation */}
        <section
          aria-label="Compensation summary"
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
            {/* Focal Anchor: Latest Net Pay */}
            <div className="lg:col-span-5 p-6 flex flex-col justify-between gap-3">
              <div>
                <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
                  Latest net pay
                </p>
                <p className="mt-1.5 font-mono tabular-nums text-3xl sm:text-[34px] leading-tight font-bold tracking-tight text-[#1B6E1B] dark:text-[#4ade80]">
                  {loading ? '—' : latestSlip ? fmtKes(latestSlip.netPayCents) : '—'}
                </p>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                {loading ? (
                  <span>Loading latest payment…</span>
                ) : latestSlip ? (
                  <>
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {MONTHS_FULL[latestSlip.periodMonth - 1] ?? latestSlip.periodMonth}{' '}
                      {latestSlip.periodYear}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Paid {formatDate(latestSlip.paidAt ?? latestSlip.payslipGeneratedAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatChannel(latestSlip)}</span>
                  </>
                ) : (
                  <span>No disbursed payroll run yet</span>
                )}
              </p>
            </div>

            {/* Secondary YTD Metrics */}
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
              <div className="p-5 sm:p-6 flex flex-col justify-between gap-2">
                <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
                  {periodScopeLabel} gross
                </p>
                <div>
                  <p className="font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-slate-100">
                    {loading ? '—' : fmtKes(yearTotals.grossCents)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {loading
                      ? '—'
                      : `${yearTotals.count} paid ${yearTotals.count === 1 ? 'month' : 'months'}`}
                  </p>
                </div>
              </div>

              <div className="p-5 sm:p-6 flex flex-col justify-between gap-2">
                <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
                  {periodScopeLabel} net take-home
                </p>
                <div>
                  <p className="font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-slate-100">
                    {loading ? '—' : fmtKes(yearTotals.netCents)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {loading
                      ? '—'
                      : yearTotals.grossCents > 0
                        ? `${yearTotals.takeHomePct}% of gross retained`
                        : '—'}
                  </p>
                </div>
              </div>

              <div className="p-5 sm:p-6 flex flex-col justify-between gap-2">
                <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
                  {periodScopeLabel} PAYE &amp; statutory
                </p>
                <div>
                  <p className="font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-slate-100">
                    {loading ? '—' : fmtKes(yearTotals.statutoryCents)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {loading
                      ? '—'
                      : yearTotals.grossCents > 0
                        ? `${yearTotals.effectiveTaxPct}% effective PAYE`
                        : 'PAYE · NSSF · SHIF · AHL'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Filter & Search Toolbar */}
        {!loading && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              {/* Year Selector Stepper + Dropdown */}
              <div
                className="inline-flex items-center h-10 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
                role="group"
                aria-label="Tax year selector"
              >
                <button
                  type="button"
                  disabled={!canStepOlder}
                  onClick={() => handleStepYear('older')}
                  aria-label="Previous year"
                  title="Previous year"
                  className="h-full w-9 inline-flex items-center justify-center border-r border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors disabled:opacity-35 disabled:hover:bg-transparent disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#228B22]"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>

                <div className="relative h-full flex items-center">
                  <Calendar
                    className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400"
                    aria-hidden="true"
                  />
                  <select
                    value={selectedYear === 'ALL' ? 'ALL' : String(selectedYear)}
                    onChange={(e) => {
                      const val = e.target.value;
                      setHoveredEntryId(null);
                      setSelectedYear(val === 'ALL' ? 'ALL' : Number(val));
                    }}
                    aria-label="Select year"
                    className="h-full appearance-none bg-transparent pl-9 pr-8 text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#228B22]/40"
                  >
                    {availableYears.map((yr) => {
                      const count = payslipCountByYear.get(yr) ?? 0;
                      return (
                        <option
                          key={yr}
                          value={String(yr)}
                          className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                        >
                          {count > 0 ? `${yr} (${count})` : `${yr}`}
                        </option>
                      );
                    })}
                    <option
                      value="ALL"
                      className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    >
                      {payslips.length > 0 ? `All years (${payslips.length})` : 'All years'}
                    </option>
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute right-2.5 h-4 w-4 text-slate-400"
                    aria-hidden="true"
                  />
                </div>

                <button
                  type="button"
                  disabled={!canStepNewer}
                  onClick={() => handleStepYear('newer')}
                  aria-label="Next year"
                  title="Next year"
                  className="h-full w-9 inline-flex items-center justify-center border-l border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors disabled:opacity-35 disabled:hover:bg-transparent disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#228B22]"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {filteredPayslips.length} {filteredPayslips.length === 1 ? 'statement' : 'statements'}
              </span>
            </div>

            {payslips.length > 0 && (
              <div className="relative w-full sm:w-72">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  disabled={yearScopedPayslips.length === 0}
                  placeholder="Search month or run number"
                  aria-label="Search payslips by month or run number"
                  className="h-10 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22]"
                />
              </div>
            )}
          </div>
        )}

        {/* Loading, Empty, or Main Compensation Workspace */}
        {loading ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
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
            </div>
            <aside className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
              <LoadingState variant="inline" label="Preparing statement breakdown…" />
            </aside>
          </div>
        ) : payslips.length === 0 ? (
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-16 text-center space-y-4">
            <div className="mx-auto h-12 w-12 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 dark:text-slate-500">
              <Receipt className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                {selectedYear === 'ALL'
                  ? 'No payslips available yet'
                  : `No payslips found for ${selectedYear}`}
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Your monthly statements and annual KRA Form P9A tax cards appear here automatically once your account is linked to an active staff record and payroll is disbursed.
              </p>
            </div>
            <div className="pt-1">
              <button
                type="button"
                onClick={() => void loadData()}
                className="h-10 inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-4 text-sm font-medium text-slate-700 dark:text-slate-200 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Check again
              </button>
            </div>
          </section>
        ) : yearScopedPayslips.length === 0 ? (
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-16 text-center space-y-4">
            <div className="mx-auto h-12 w-12 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 dark:text-slate-500">
              <Calendar className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                No payslips found for {selectedYear}
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                No payroll statements were disbursed for {selectedYear}. Select another year above to review your compensation history.
              </p>
            </div>
            <div className="pt-1 flex flex-wrap items-center justify-center gap-2.5">
              {latestYearWithData !== null && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setHoveredEntryId(null);
                    setSelectedYear(latestYearWithData);
                  }}
                  className="h-10 inline-flex items-center gap-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-4 text-sm font-semibold text-white transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
                >
                  View {latestYearWithData} payslips
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setHoveredEntryId(null);
                  setSelectedYear('ALL');
                }}
                className="h-10 inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-4 text-sm font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
              >
                View all years
              </button>
            </div>
          </section>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Pay Breakdown Trend + Ledger Table */}
            <div className="lg:col-span-7 space-y-6 min-w-0">
              {/* Interactive Monthly Stacked Compensation Chart */}
              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      Monthly pay breakdown
                    </h2>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {focusedChartSlip ? (
                        <>
                          <span className="font-sans font-medium text-slate-700 dark:text-slate-300">
                            {MONTHS_SHORT[focusedChartSlip.periodMonth - 1] ?? focusedChartSlip.periodMonth}{' '}
                            {focusedChartSlip.periodYear}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span>Gross {fmtKesShort(focusedChartSlip.grossPayCents)}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="text-[#1B6E1B] dark:text-[#4ade80]">
                            Net {fmtKesShort(focusedChartSlip.netPayCents)}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span>Ded {fmtKesShort(focusedChartSlip.totalDeductionsCents)}</span>
                        </>
                      ) : (
                        'Select a month to inspect its breakdown'
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400 shrink-0">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-[#228B22]" aria-hidden="true" />
                      Net pay
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-slate-500 dark:bg-slate-400" aria-hidden="true" />
                      Statutory
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-slate-200 dark:bg-slate-700" aria-hidden="true" />
                      Other
                    </span>
                  </div>
                </div>

                {/* Stacked Bar Canvas */}
                <div className="mt-6">
                  <div className="relative h-36 border-b border-slate-200 dark:border-slate-800">
                    {/* Pixel-accurate horizontal average net pay reference rule */}
                    {chartData.avgNet > 0 && (
                      <div
                        className="pointer-events-none absolute inset-x-0 border-t border-dashed border-slate-300 dark:border-slate-700 flex justify-end"
                        style={{ bottom: `${chartData.avgNetPct}%` }}
                      >
                        <span className="-mt-4 bg-white dark:bg-slate-900 pl-1.5 text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                          Avg net {fmtKesShort(chartData.avgNet)}
                        </span>
                      </div>
                    )}

                    <div className="relative z-10 grid grid-flow-col auto-cols-fr gap-2 sm:gap-3 items-end h-full">
                      {chartData.rows.map((row) => {
                        const grossH = Math.max(10, (row.grossPayCents / chartData.maxGross) * 100);
                        const statCents = Math.max(
                          0,
                          row.totalStatutoryDeductionsCents ??
                            (row.netPayeCents ?? 0) +
                              (row.nssfTotalEmployeeCents ?? 0) +
                              (row.shifEmployeeCents ?? 0) +
                              (row.housingLevyEmployeeCents ?? 0)
                        );
                        const otherCents = Math.max(0, row.totalDeductionsCents - statCents);
                        const totalParts = Math.max(1, row.netPayCents + statCents + otherCents);
                        const netShare = (row.netPayCents / totalParts) * 100;
                        const statShare = (statCents / totalParts) * 100;
                        const otherShare = Math.max(0, 100 - netShare - statShare);
                        const isActive = selectedSlip?.entryId === row.entryId;

                        return (
                          <button
                            key={row.entryId}
                            type="button"
                            onClick={() => setSelectedEntryId(row.entryId)}
                            onMouseEnter={() => setHoveredEntryId(row.entryId)}
                            onMouseLeave={() => setHoveredEntryId(null)}
                            onFocus={() => setHoveredEntryId(row.entryId)}
                            onBlur={() => setHoveredEntryId(null)}
                            aria-label={`${MONTHS_FULL[row.periodMonth - 1] ?? row.periodMonth} ${row.periodYear}: Net ${fmtKes(row.netPayCents)}, Gross ${fmtKes(row.grossPayCents)}`}
                            aria-pressed={isActive}
                            className="group flex items-end justify-center w-full h-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]/40 rounded-t-sm"
                          >
                            <div
                              className={`w-full max-w-[34px] flex flex-col overflow-hidden rounded-t-sm transition-opacity duration-150 ${
                                isActive
                                  ? 'opacity-100 ring-2 ring-[#228B22]/30 ring-offset-1 ring-offset-white dark:ring-offset-slate-900'
                                  : 'opacity-75 group-hover:opacity-100'
                              }`}
                              style={{ height: `${grossH}%` }}
                            >
                              {otherShare > 0 && (
                                <div
                                  className="w-full bg-slate-200 dark:bg-slate-700"
                                  style={{ height: `${otherShare}%` }}
                                />
                              )}
                              {statShare > 0 && (
                                <div
                                  className="w-full bg-slate-500 dark:bg-slate-400"
                                  style={{ height: `${statShare}%` }}
                                />
                              )}
                              <div
                                className={`w-full ${
                                  isActive
                                    ? 'bg-[#1B6E1B] dark:bg-[#4ade80]'
                                    : 'bg-[#228B22]'
                                }`}
                                style={{ height: `${netShare}%` }}
                              />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Aligned Month Labels Row */}
                  <div className="mt-2 grid grid-flow-col auto-cols-fr gap-2 sm:gap-3">
                    {chartData.rows.map((row) => {
                      const isActive = selectedSlip?.entryId === row.entryId;
                      const monthShort = MONTHS_SHORT[row.periodMonth - 1] ?? String(row.periodMonth);
                      return (
                        <button
                          key={`lbl-${row.entryId}`}
                          type="button"
                          onClick={() => setSelectedEntryId(row.entryId)}
                          className={`text-center text-[11px] leading-none py-0.5 whitespace-nowrap focus:outline-none focus-visible:underline ${
                            isActive
                              ? 'font-semibold text-[#1B6E1B] dark:text-[#4ade80]'
                              : 'font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          {monthShort}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>

              {/* High-Density Monthly Statements Ledger */}
              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    Monthly statements
                  </h2>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Click a row to view breakdown
                  </span>
                </div>

                {filteredPayslips.length === 0 ? (
                  <div className="px-6 py-12 text-center space-y-2">
                    <p className="text-sm text-slate-600 dark:text-slate-300">
                      No payslips match &ldquo;{searchQuery}&rdquo;.
                    </p>
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                    >
                      Clear search
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-xs font-medium text-slate-500 dark:text-slate-400">
                          <th className="py-3 pl-6 pr-3 whitespace-nowrap">Period</th>
                          <th className="py-3 px-3 text-right whitespace-nowrap">Gross pay</th>
                          <th className="py-3 px-3 text-right whitespace-nowrap">Deductions</th>
                          <th className="py-3 px-3 text-right whitespace-nowrap">Net pay</th>
                          <th className="py-3 pl-3 pr-6 text-right whitespace-nowrap">Document</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-[13px]">
                        {filteredPayslips.map((p) => {
                          const label = `${MONTHS_SHORT[p.periodMonth - 1] ?? p.periodMonth}_${p.periodYear}`;
                          const isSelected = selectedSlip?.entryId === p.entryId;
                          return (
                            <tr
                              key={p.entryId}
                              tabIndex={0}
                              onClick={() => setSelectedEntryId(p.entryId)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  setSelectedEntryId(p.entryId);
                                }
                              }}
                              aria-selected={isSelected}
                              className={`cursor-pointer transition-colors duration-150 focus:outline-none focus-visible:bg-emerald-50/70 dark:focus-visible:bg-[#228B22]/20 ${
                                isSelected
                                  ? 'bg-emerald-50/60 dark:bg-[#228B22]/15'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                              }`}
                            >
                              <td className="py-3 pl-6 pr-3 whitespace-nowrap">
                                <div className="font-semibold text-slate-900 dark:text-slate-100">
                                  {MONTHS_FULL[p.periodMonth - 1] ?? p.periodMonth} {p.periodYear}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                  {p.runNumber}
                                </div>
                              </td>
                              <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                {fmtKes(p.grossPayCents)}
                              </td>
                              <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                {fmtKes(p.totalDeductionsCents)}
                              </td>
                              <td
                                className={`py-3 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                                  isSelected
                                    ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                                    : 'text-slate-900 dark:text-slate-100'
                                }`}
                              >
                                {fmtKes(p.netPayCents)}
                              </td>
                              <td className="py-3 pl-3 pr-6 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  disabled={downloadingId === p.entryId}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleDownloadPayslip(p.entryId, label);
                                  }}
                                  aria-label={`Download PDF for ${MONTHS_FULL[p.periodMonth - 1] ?? p.periodMonth} ${p.periodYear}`}
                                  className="h-8 inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#228B22] hover:text-[#1B6E1B] dark:hover:text-[#4ade80] transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
                                >
                                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>{downloadingId === p.entryId ? 'Saving…' : 'PDF'}</span>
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

            {/* Right Column: Sticky Statement Sheet */}
            <aside className="lg:col-span-5 lg:sticky lg:top-6 min-w-0">
              {selectedSlip && (
                <section
                  aria-label="Selected payslip statement"
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
                >
                  {/* Statement Masthead */}
                  <div className="p-6 border-b border-slate-200 dark:border-slate-800">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                          {MONTHS_FULL[selectedSlip.periodMonth - 1] ?? selectedSlip.periodMonth}{' '}
                          {selectedSlip.periodYear} statement
                        </h3>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono">{selectedSlip.runNumber}</span>
                          <span aria-hidden="true"> · </span>
                          <span>Paid {formatDate(selectedSlip.paidAt ?? selectedSlip.payslipGeneratedAt)}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{formatChannel(selectedSlip)}</span>
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80] whitespace-nowrap shrink-0">
                        Paid
                      </span>
                    </div>

                    {/* Take-Home Allocation */}
                    <div className="mt-5 pt-5 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
                          Net take-home pay
                        </span>
                        <span className="font-mono tabular-nums text-2xl font-bold text-[#1B6E1B] dark:text-[#4ade80]">
                          {fmtKes(selectedSlip.netPayCents)}
                        </span>
                      </div>

                      <div
                        className="mt-3.5 h-2 w-full rounded-sm overflow-hidden flex bg-slate-100 dark:bg-slate-800"
                        role="img"
                        aria-label={`Net pay ${selectedAllocation.netPct}%, statutory deductions ${selectedAllocation.statPct}%, other deductions ${selectedAllocation.otherPct}%`}
                      >
                        <div
                          className="h-full bg-[#228B22]"
                          style={{ width: `${selectedAllocation.netPct}%` }}
                        />
                        {selectedAllocation.statPct > 0 && (
                          <div
                            className="h-full bg-slate-500 dark:bg-slate-400"
                            style={{ width: `${selectedAllocation.statPct}%` }}
                          />
                        )}
                        {selectedAllocation.otherPct > 0 && (
                          <div
                            className="h-full bg-slate-200 dark:bg-slate-700"
                            style={{ width: `${selectedAllocation.otherPct}%` }}
                          />
                        )}
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-[2px] bg-[#228B22]" aria-hidden="true" />
                          Net {selectedAllocation.netPct}%
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-[2px] bg-slate-500 dark:bg-slate-400" aria-hidden="true" />
                          Statutory {selectedAllocation.statPct}%
                        </span>
                        {selectedAllocation.otherCents > 0 && (
                          <span className="inline-flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-[2px] bg-slate-200 dark:bg-slate-700" aria-hidden="true" />
                            Other {selectedAllocation.otherPct}%
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Itemized Statement Body */}
                  <div className="p-6 space-y-6">
                    {/* Earnings */}
                    <div>
                      <h4 className="text-[13px] font-semibold text-slate-900 dark:text-slate-100 pb-2 border-b border-slate-200 dark:border-slate-800">
                        Earnings
                      </h4>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                        {earningLines.map((line) => (
                          <LedgerRow
                            key={line.label}
                            label={line.label}
                            valueCents={line.valueCents}
                            sublabel={line.sublabel}
                          />
                        ))}
                      </div>
                      <div className="flex items-baseline justify-between gap-4 pt-2.5 border-t border-slate-200 dark:border-slate-800 text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                        <span>Gross pay</span>
                        <span className="font-mono tabular-nums">
                          {fmtKes(selectedSlip.grossPayCents)}
                        </span>
                      </div>
                      {selectedSlip.adjustmentNote && (
                        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                          Adjustment note: {selectedSlip.adjustmentNote}
                        </p>
                      )}
                    </div>

                    {/* Statutory & Voluntary Deductions */}
                    {(statutoryLines.length > 0 || voluntaryLines.length > 0) && (
                      <div>
                        <h4 className="text-[13px] font-semibold text-slate-900 dark:text-slate-100 pb-2 border-b border-slate-200 dark:border-slate-800">
                          Deductions
                        </h4>
                        {statutoryLines.length > 0 && (
                          <div className="pt-1">
                            <p className="py-1 text-xs font-medium text-slate-400 dark:text-slate-500">
                              Statutory contributions
                            </p>
                            <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                              {statutoryLines.map((line) => (
                                <LedgerRow
                                  key={line.label}
                                  label={line.label}
                                  valueCents={line.valueCents}
                                  sublabel={line.sublabel}
                                  tone="deduction"
                                />
                              ))}
                            </div>
                          </div>
                        )}
                        {voluntaryLines.length > 0 && (
                          <div className="pt-2">
                            <p className="py-1 text-xs font-medium text-slate-400 dark:text-slate-500">
                              Voluntary &amp; other
                            </p>
                            <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                              {voluntaryLines.map((line) => (
                                <LedgerRow
                                  key={line.label}
                                  label={line.label}
                                  valueCents={line.valueCents}
                                  tone="deduction"
                                />
                              ))}
                            </div>
                          </div>
                        )}
                        <div className="flex items-baseline justify-between gap-4 pt-2.5 border-t border-slate-200 dark:border-slate-800 text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                          <span>Total deductions</span>
                          <span className="font-mono tabular-nums">
                            −{fmtKes(selectedSlip.totalDeductionsCents)}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Tax & Leave Summary — flat hairline definition list (zero nested boxes) */}
                    {hasAttendanceDetails && (
                      <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                        <h4 className="text-[13px] font-semibold text-slate-900 dark:text-slate-100 mb-2.5">
                          Tax &amp; attendance details
                        </h4>
                        <dl className="grid grid-cols-2 gap-x-6 gap-y-2.5 text-xs">
                          {selectedSlip.taxableIncomeCents !== undefined && (
                            <div>
                              <dt className="text-slate-500 dark:text-slate-400">Taxable pay</dt>
                              <dd className="mt-0.5 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                                {fmtKes(selectedSlip.taxableIncomeCents)}
                              </dd>
                            </div>
                          )}
                          {selectedSlip.payableDays !== undefined &&
                            selectedSlip.totalPeriodDays !== undefined && (
                              <div>
                                <dt className="text-slate-500 dark:text-slate-400">Paid days</dt>
                                <dd className="mt-0.5 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                                  {selectedSlip.payableDays} / {selectedSlip.totalPeriodDays} days
                                </dd>
                              </div>
                            )}
                          {selectedSlip.annualLeaveBalanceDays != null && (
                            <div>
                              <dt className="text-slate-500 dark:text-slate-400">
                                Annual leave balance
                              </dt>
                              <dd className="mt-0.5 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                                {selectedSlip.annualLeaveBalanceDays} days
                              </dd>
                            </div>
                          )}
                          {(selectedSlip.unpaidLeaveDays ?? 0) > 0 && (
                            <div>
                              <dt className="text-slate-500 dark:text-slate-400">
                                Unpaid leave eq.
                              </dt>
                              <dd className="mt-0.5 font-mono tabular-nums font-medium text-amber-700 dark:text-amber-400">
                                {selectedSlip.unpaidLeaveDays} days
                              </dd>
                            </div>
                          )}
                          {(selectedSlip.halfPaySickDays ?? 0) > 0 && (
                            <div>
                              <dt className="text-slate-500 dark:text-slate-400">
                                Half-pay sick leave
                              </dt>
                              <dd className="mt-0.5 font-mono tabular-nums font-medium text-amber-700 dark:text-amber-400">
                                {selectedSlip.halfPaySickDays} days
                              </dd>
                            </div>
                          )}
                          {(selectedSlip.leaveEncashmentDays ?? 0) > 0 && (
                            <div>
                              <dt className="text-slate-500 dark:text-slate-400">
                                Leave encashment
                              </dt>
                              <dd className="mt-0.5 font-mono tabular-nums font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                                {selectedSlip.leaveEncashmentDays} days
                                {selectedSlip.leaveEncashmentCents
                                  ? ` · ${fmtKes(selectedSlip.leaveEncashmentCents)}`
                                  : ''}
                              </dd>
                            </div>
                          )}
                        </dl>
                      </div>
                    )}
                  </div>

                  {/* Statement Action Footer */}
                  <div className="p-6 bg-slate-50/70 dark:bg-slate-950/40 border-t border-slate-200 dark:border-slate-800 space-y-3.5">
                    <button
                      type="button"
                      disabled={downloadingId === selectedSlip.entryId}
                      onClick={() => void handleDownloadPayslip(selectedSlip.entryId, selectedLabel)}
                      className="h-10 w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-4 text-sm font-semibold text-white transition-colors disabled:opacity-50 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
                    >
                      <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        {downloadingId === selectedSlip.entryId
                          ? 'Preparing PDF…'
                          : `Download ${MONTHS_SHORT[selectedSlip.periodMonth - 1] ?? selectedSlip.periodMonth} ${selectedSlip.periodYear} PDF`}
                      </span>
                    </button>

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="inline-flex items-center gap-1.5 min-w-0 text-slate-500 dark:text-slate-400">
                        <ShieldCheck
                          className="h-4 w-4 text-[#1B6E1B] dark:text-[#4ade80] shrink-0"
                          aria-hidden="true"
                        />
                        <span className="font-mono truncate">
                          {selectedSlip.verificationHash.slice(0, 14)}…
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyHash(selectedSlip.verificationHash)}
                          aria-label="Copy verification hash"
                          title="Copy verification hash"
                          className="inline-flex items-center justify-center h-6 w-6 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                        >
                          {copiedHash ? (
                            <Check className="h-3.5 w-3.5 text-[#1B6E1B] dark:text-[#4ade80]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>

                      <a
                        href={`/verify-payslip/${encodeURIComponent(selectedSlip.verificationHash)}`}
                        className="inline-flex items-center gap-1 font-semibold text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
                      >
                        Verify document
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                </section>
              )}
            </aside>
          </div>
        )}

        {/* Annual KRA Form P9A Tax Deduction Cards */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <FileSpreadsheet
                className="h-5 w-5 text-[#1B6E1B] dark:text-[#4ade80] shrink-0"
                aria-hidden="true"
              />
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Annual KRA Form P9A tax cards
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Official annual tax deduction card formatted for iTax filing
                </p>
              </div>
            </div>
          </div>

          {loading ? (
            <div className="px-6 py-5">
              <LoadingState variant="inline" label="Loading tax years…" />
            </div>
          ) : p9Cards.length === 0 ? (
            <div className="px-6 py-8 text-sm text-slate-500 dark:text-slate-400">
              No annual tax cards are available yet. Form P9A is generated automatically once at least one payroll run linked to your staff profile is disbursed.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-3 pl-6 pr-3 whitespace-nowrap">Tax year</th>
                    <th className="py-3 px-3 whitespace-nowrap">Months paid</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Annual gross</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Total PAYE</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Annual net</th>
                    <th className="py-3 pl-3 pr-6 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-[13px]">
                  {p9Cards.map((card) => (
                    <tr
                      key={card.year}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors duration-150"
                    >
                      <td className="py-3.5 pl-6 pr-3 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {card.year} tax year
                      </td>
                      <td className="py-3.5 px-3 text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                        {card.months} paid {card.months === 1 ? 'month' : 'months'}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {fmtKes(card.grossCents)}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {fmtKes(card.payeCents)}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-[#1B6E1B] dark:text-[#4ade80] whitespace-nowrap">
                        {fmtKes(card.netCents)}
                      </td>
                      <td className="py-3.5 pl-3 pr-6 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={downloadingId === `p9-${card.year}`}
                          onClick={() => void handleDownloadP9(card.year)}
                          className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#228B22] hover:text-[#1B6E1B] dark:hover:text-[#4ade80] transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {downloadingId === `p9-${card.year}` ? 'Preparing…' : 'Download P9A'}
                          </span>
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
