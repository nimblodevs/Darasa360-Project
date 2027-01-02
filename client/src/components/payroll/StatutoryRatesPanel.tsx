import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Calculator,
  CalendarClock,
  Copy,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '../ConfirmDialog.tsx';
import { FormModal } from '../FormModal.tsx';
import { InfoCardStrip } from '../InfoCard.tsx';
import { useToast } from '../ToastProvider.tsx';
import { DatePicker } from '../ui/index.ts';
import { apiFetch } from '../../lib/api.ts';

export interface StatutoryPayeBand {
  bandWidthCents: number | null;
  rateBps: number;
}

export interface StatutoryConfigRecord {
  id: string;
  schoolId: string | null;
  label: string;
  effectiveFrom: string;
  nssf: {
    tier1LimitCents: number;
    tier2LimitCents: number;
    employeeRateBps: number;
    employerRateBps: number;
    effectiveFrom?: string;
  };
  shif: {
    employeeRateBps: number;
    minimumCents: number;
    effectiveFrom?: string;
  };
  housingLevy: {
    employeeRateBps: number;
    employerRateBps: number;
    effectiveFrom?: string;
  };
  paye: {
    bands: StatutoryPayeBand[];
    effectiveFrom?: string;
    reliefsEffectiveFrom?: string;
    monthlyPersonalReliefCents: number;
    insuranceReliefRateBps: number;
    maxMonthlyInsuranceReliefCents: number;
    maxAllowablePensionCents: number;
    maxPensionPercentBps: number;
    maxPostRetirementMedicalFundCents: number;
    maxAllowableMortgageInterestCents: number;
    disabilityExemptionCents: number;
  };
  nitaEmployerLevyCents: number;
  nitaEffectiveFrom?: string;
  rtgsThresholdCents: number;
  rtgsEffectiveFrom?: string;
  createdAt?: string;
}

export interface OpenPayrollRunSummary {
  id: string;
  runNumber: string;
  periodYear: number;
  periodMonth: number;
  status: 'DRAFT' | 'SUBMITTED' | 'RETURNED' | 'APPROVED' | 'PAID' | 'VOIDED';
  rateConfigId: string;
  entryCount: number;
  totalGrossCents: number;
  totalPayeCents: number;
  totalNetCents: number;
}

interface StatutoryRatesPanelProps {
  configs: StatutoryConfigRecord[];
  runs: OpenPayrollRunSummary[];
  canApprove: boolean;
  canPrepare: boolean;
  onRefresh: () => Promise<void>;
}

const INPUT_CLASS =
  'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22] disabled:opacity-60';
const NUM_INPUT_CLASS = `${INPUT_CLASS} font-mono tabular-nums text-right`;
const LABEL_CLASS = 'block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1';
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function fmtKes(cents: number): string {
  return `KES ${(cents / 100).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtSignedKes(cents: number): string {
  if (cents === 0) return 'No change';
  const sign = cents > 0 ? '+' : '-';
  return `${sign}KES ${(Math.abs(cents) / 100).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtPct(bps: number): string {
  const val = bps / 100;
  return `${Number.isInteger(val) ? val.toFixed(0) : val.toString()}%`;
}

function centsToInput(cents: number): string {
  const val = cents / 100;
  return Number.isInteger(val) ? String(val) : val.toFixed(2);
}

function bpsToPctInput(bps: number): string {
  const val = bps / 100;
  return String(val);
}

function toCents(val: string): number {
  const num = Number(String(val).replace(/,/g, '').trim());
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100);
}

function toBps(pctVal: string): number {
  const num = Number(String(pctVal).trim());
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100);
}

function applyBps(amountCents: number, bps: number): number {
  if (amountCents <= 0 || bps <= 0) return 0;
  return Math.round((amountCents * bps) / 10_000);
}

function formatBandRanges(bands: StatutoryPayeBand[]) {
  let cursor = 0;
  return bands.map((band, idx) => {
    const start = cursor;
    const end = band.bandWidthCents !== null ? cursor + band.bandWidthCents : null;
    if (end !== null) cursor = end;
    const label =
      end === null
        ? `Above ${fmtKes(start)}`
        : idx === 0
          ? `First ${fmtKes(end)}`
          : `Next ${fmtKes(band.bandWidthCents ?? 0)} (${fmtKes(start)} – ${fmtKes(end)})`;
    return { label, ratePct: `${(band.rateBps / 100).toFixed(band.rateBps % 100 === 0 ? 0 : 1)}%` };
  });
}

function simulateKenyaPayroll(
  grossPayCents: number,
  config: StatutoryConfigRecord,
  options: { isResident: boolean; hasDisabilityExemption: boolean }
) {
  const safeGross = Math.max(0, Math.round(grossPayCents));
  const tier1Earnings = Math.min(safeGross, config.nssf.tier1LimitCents);
  const tier2Earnings = Math.max(
    0,
    Math.min(safeGross, config.nssf.tier2LimitCents) - config.nssf.tier1LimitCents
  );
  const nssfEmployeeCents =
    applyBps(tier1Earnings, config.nssf.employeeRateBps) +
    applyBps(tier2Earnings, config.nssf.employeeRateBps);
  const nssfEmployerCents =
    applyBps(tier1Earnings, config.nssf.employerRateBps) +
    applyBps(tier2Earnings, config.nssf.employerRateBps);

  const shifCents =
    safeGross > 0
      ? Math.max(config.shif.minimumCents, applyBps(safeGross, config.shif.employeeRateBps))
      : 0;
  const ahlEmployeeCents = applyBps(safeGross, config.housingLevy.employeeRateBps);
  const ahlEmployerCents = applyBps(safeGross, config.housingLevy.employerRateBps);

  const allowablePensionCents = Math.min(
    nssfEmployeeCents,
    applyBps(safeGross, config.paye.maxPensionPercentBps ?? 3000),
    config.paye.maxAllowablePensionCents
  );
  const disabilityExemptionCents = options.hasDisabilityExemption
    ? Math.min(safeGross, config.paye.disabilityExemptionCents)
    : 0;

  const taxablePayCents = Math.max(
    0,
    safeGross -
      (allowablePensionCents + shifCents + ahlEmployeeCents + disabilityExemptionCents)
  );

  let remaining = taxablePayCents;
  let grossPayeCents = 0;
  for (const band of config.paye.bands) {
    if (remaining <= 0) break;
    const slice = band.bandWidthCents === null ? remaining : Math.min(remaining, band.bandWidthCents);
    grossPayeCents += applyBps(slice, band.rateBps);
    remaining -= slice;
  }

  const personalReliefCents =
    safeGross > 0 && options.isResident ? config.paye.monthlyPersonalReliefCents : 0;
  const payeCents = Math.max(0, grossPayeCents - personalReliefCents);
  const totalDeductionsCents = nssfEmployeeCents + shifCents + ahlEmployeeCents + payeCents;
  const netPayCents = safeGross - totalDeductionsCents;
  const nitaCents = safeGross > 0 ? config.nitaEmployerLevyCents : 0;
  const employerCostCents = safeGross + nssfEmployerCents + ahlEmployerCents + nitaCents;

  return {
    grossPayCents: safeGross,
    nssfEmployeeCents,
    shifCents,
    ahlEmployeeCents,
    taxablePayCents,
    grossPayeCents,
    personalReliefCents,
    payeCents,
    totalDeductionsCents,
    netPayCents,
    employerContribCents: nssfEmployerCents + ahlEmployerCents + nitaCents,
    employerCostCents,
  };
}

function isValidIsoDate(val: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(val.trim());
}

function getComponentDates(config: StatutoryConfigRecord) {
  return {
    nssf: config.nssf.effectiveFrom ?? config.effectiveFrom,
    shif: config.shif.effectiveFrom ?? config.effectiveFrom,
    housingLevy: config.housingLevy.effectiveFrom ?? config.effectiveFrom,
    paye: config.paye.effectiveFrom ?? config.effectiveFrom,
    reliefs:
      config.paye.reliefsEffectiveFrom ??
      config.paye.effectiveFrom ??
      config.effectiveFrom,
    nita: config.nitaEffectiveFrom ?? config.effectiveFrom,
    rtgs: config.rtgsEffectiveFrom ?? config.effectiveFrom,
  };
}

function getEffectiveRange(dates: string[]): { earliest: string; latest: string; isMixed: boolean } {
  const valid = dates.filter(isValidIsoDate).sort();
  if (valid.length === 0) return { earliest: '', latest: '', isMixed: false };
  const earliest = valid[0];
  const latest = valid[valid.length - 1];
  return { earliest, latest, isMixed: earliest !== latest };
}

function formatEffectiveLabel(config: StatutoryConfigRecord): string {
  const d = getComponentDates(config);
  const { earliest, latest, isMixed } = getEffectiveRange(Object.values(d));
  if (!earliest) return config.effectiveFrom;
  return isMixed ? `${earliest} – ${latest}` : earliest;
}

interface EditorFormState {
  label: string;
  nssfEffectiveFrom: string;
  shifEffectiveFrom: string;
  ahlEffectiveFrom: string;
  nitaEffectiveFrom: string;
  rtgsEffectiveFrom: string;
  payeEffectiveFrom: string;
  reliefsEffectiveFrom: string;
  nssfTier1Limit: string;
  nssfTier2Limit: string;
  nssfEmployeePct: string;
  nssfEmployerPct: string;
  shifPct: string;
  shifMin: string;
  ahlEmployeePct: string;
  ahlEmployerPct: string;
  nitaLevy: string;
  rtgsThreshold: string;
  personalRelief: string;
  insuranceReliefPct: string;
  maxInsuranceRelief: string;
  maxPensionCap: string;
  maxPensionPct: string;
  maxPrmf: string;
  maxMortgage: string;
  disabilityExemption: string;
  bands: Array<{ width: string; ratePct: string; unbounded: boolean }>;
}

function configToForm(
  config: StatutoryConfigRecord,
  overrides?: Partial<{ label: string; allEffectiveFrom: string }>
): EditorFormState {
  const dates = getComponentDates(config);
  const forced = overrides?.allEffectiveFrom;
  return {
    label: overrides?.label ?? config.label,
    nssfEffectiveFrom: forced ?? dates.nssf,
    shifEffectiveFrom: forced ?? dates.shif,
    ahlEffectiveFrom: forced ?? dates.housingLevy,
    nitaEffectiveFrom: forced ?? dates.nita,
    rtgsEffectiveFrom: forced ?? dates.rtgs,
    payeEffectiveFrom: forced ?? dates.paye,
    reliefsEffectiveFrom: forced ?? dates.reliefs,
    nssfTier1Limit: centsToInput(config.nssf.tier1LimitCents),
    nssfTier2Limit: centsToInput(config.nssf.tier2LimitCents),
    nssfEmployeePct: bpsToPctInput(config.nssf.employeeRateBps),
    nssfEmployerPct: bpsToPctInput(config.nssf.employerRateBps),
    shifPct: bpsToPctInput(config.shif.employeeRateBps),
    shifMin: centsToInput(config.shif.minimumCents),
    ahlEmployeePct: bpsToPctInput(config.housingLevy.employeeRateBps),
    ahlEmployerPct: bpsToPctInput(config.housingLevy.employerRateBps),
    nitaLevy: centsToInput(config.nitaEmployerLevyCents),
    rtgsThreshold: centsToInput(config.rtgsThresholdCents),
    personalRelief: centsToInput(config.paye.monthlyPersonalReliefCents),
    insuranceReliefPct: bpsToPctInput(config.paye.insuranceReliefRateBps ?? 1500),
    maxInsuranceRelief: centsToInput(config.paye.maxMonthlyInsuranceReliefCents ?? 500_000),
    maxPensionCap: centsToInput(config.paye.maxAllowablePensionCents),
    maxPensionPct: bpsToPctInput(config.paye.maxPensionPercentBps ?? 3000),
    maxPrmf: centsToInput(config.paye.maxPostRetirementMedicalFundCents),
    maxMortgage: centsToInput(config.paye.maxAllowableMortgageInterestCents),
    disabilityExemption: centsToInput(config.paye.disabilityExemptionCents),
    bands: config.paye.bands.map((b, idx, arr) => ({
      width: b.bandWidthCents === null ? '' : centsToInput(b.bandWidthCents),
      ratePct: bpsToPctInput(b.rateBps),
      unbounded: b.bandWidthCents === null || idx === arr.length - 1,
    })),
  };
}

function formToPayload(form: EditorFormState) {
  const nssfEffectiveFrom = form.nssfEffectiveFrom.trim();
  const shifEffectiveFrom = form.shifEffectiveFrom.trim();
  const ahlEffectiveFrom = form.ahlEffectiveFrom.trim();
  const nitaEffectiveFrom = form.nitaEffectiveFrom.trim();
  const rtgsEffectiveFrom = form.rtgsEffectiveFrom.trim();
  const payeEffectiveFrom = form.payeEffectiveFrom.trim();
  const reliefsEffectiveFrom = form.reliefsEffectiveFrom.trim();
  const { earliest } = getEffectiveRange([
    nssfEffectiveFrom,
    shifEffectiveFrom,
    ahlEffectiveFrom,
    nitaEffectiveFrom,
    rtgsEffectiveFrom,
    payeEffectiveFrom,
    reliefsEffectiveFrom,
  ]);

  return {
    label: form.label.trim(),
    effectiveFrom: earliest || payeEffectiveFrom || nssfEffectiveFrom,
    nssf: {
      effectiveFrom: nssfEffectiveFrom,
      tier1LimitCents: toCents(form.nssfTier1Limit),
      tier2LimitCents: toCents(form.nssfTier2Limit),
      employeeRateBps: toBps(form.nssfEmployeePct),
      employerRateBps: toBps(form.nssfEmployerPct),
    },
    shif: {
      effectiveFrom: shifEffectiveFrom,
      employeeRateBps: toBps(form.shifPct),
      minimumCents: toCents(form.shifMin),
    },
    housingLevy: {
      effectiveFrom: ahlEffectiveFrom,
      employeeRateBps: toBps(form.ahlEmployeePct),
      employerRateBps: toBps(form.ahlEmployerPct),
    },
    paye: {
      effectiveFrom: payeEffectiveFrom,
      reliefsEffectiveFrom,
      bands: form.bands.map((b, idx) => ({
        bandWidthCents:
          idx === form.bands.length - 1 ? null : Math.max(100, toCents(b.width)),
        rateBps: toBps(b.ratePct),
      })),
      monthlyPersonalReliefCents: toCents(form.personalRelief),
      insuranceReliefRateBps: toBps(form.insuranceReliefPct),
      maxMonthlyInsuranceReliefCents: toCents(form.maxInsuranceRelief),
      maxAllowablePensionCents: toCents(form.maxPensionCap),
      maxPensionPercentBps: toBps(form.maxPensionPct),
      maxPostRetirementMedicalFundCents: toCents(form.maxPrmf),
      maxAllowableMortgageInterestCents: toCents(form.maxMortgage),
      disabilityExemptionCents: toCents(form.disabilityExemption),
    },
    nitaEmployerLevyCents: toCents(form.nitaLevy),
    nitaEffectiveFrom,
    rtgsThresholdCents: Math.max(100, toCents(form.rtgsThreshold)),
    rtgsEffectiveFrom,
  };
}

function nextMonthFirstDate(fromDate?: string): string {
  const base = fromDate ? new Date(`${fromDate}T00:00:00Z`) : new Date();
  const y = Number.isNaN(base.getTime()) ? new Date().getUTCFullYear() : base.getUTCFullYear();
  const m = Number.isNaN(base.getTime()) ? new Date().getUTCMonth() : base.getUTCMonth();
  const next = new Date(Date.UTC(y, m + 1, 1));
  return next.toISOString().slice(0, 10);
}

/** Mirrors backend getStatutoryConfigForPeriod: resolves each statutory law independently. */
function resolveConfigForDate(
  configs: StatutoryConfigRecord[],
  targetDate: string
): (StatutoryConfigRecord & { sourceIds: string[] }) | undefined {
  if (configs.length === 0) return undefined;
  const fallback = configs[configs.length - 1];
  const pickLatest = (getDate: (c: StatutoryConfigRecord) => string): StatutoryConfigRecord => {
    const eligible = configs
      .filter((c) => getDate(c) <= targetDate)
      .sort(
        (a, b) =>
          getDate(b).localeCompare(getDate(a)) ||
          (b.createdAt ?? '').localeCompare(a.createdAt ?? '')
      );
    return eligible[0] ?? fallback;
  };

  const base = pickLatest((c) => c.effectiveFrom);
  const nssfSrc = pickLatest((c) => c.nssf.effectiveFrom ?? c.effectiveFrom);
  const shifSrc = pickLatest((c) => c.shif.effectiveFrom ?? c.effectiveFrom);
  const ahlSrc = pickLatest((c) => c.housingLevy.effectiveFrom ?? c.effectiveFrom);
  const payeBandsSrc = pickLatest((c) => c.paye.effectiveFrom ?? c.effectiveFrom);
  const reliefsSrc = pickLatest(
    (c) => c.paye.reliefsEffectiveFrom ?? c.paye.effectiveFrom ?? c.effectiveFrom
  );
  const nitaSrc = pickLatest((c) => c.nitaEffectiveFrom ?? c.effectiveFrom);
  const rtgsSrc = pickLatest((c) => c.rtgsEffectiveFrom ?? c.effectiveFrom);
  const sourceIds = Array.from(
    new Set([nssfSrc.id, shifSrc.id, ahlSrc.id, payeBandsSrc.id, reliefsSrc.id, nitaSrc.id, rtgsSrc.id])
  );

  return {
    ...base,
    nssf: nssfSrc.nssf,
    shif: shifSrc.shif,
    housingLevy: ahlSrc.housingLevy,
    paye: {
      effectiveFrom: payeBandsSrc.paye.effectiveFrom ?? payeBandsSrc.effectiveFrom,
      reliefsEffectiveFrom:
        reliefsSrc.paye.reliefsEffectiveFrom ??
        reliefsSrc.paye.effectiveFrom ??
        reliefsSrc.effectiveFrom,
      bands: payeBandsSrc.paye.bands,
      monthlyPersonalReliefCents: reliefsSrc.paye.monthlyPersonalReliefCents,
      insuranceReliefRateBps: reliefsSrc.paye.insuranceReliefRateBps,
      maxMonthlyInsuranceReliefCents: reliefsSrc.paye.maxMonthlyInsuranceReliefCents,
      maxAllowablePensionCents: reliefsSrc.paye.maxAllowablePensionCents,
      maxPensionPercentBps: reliefsSrc.paye.maxPensionPercentBps,
      maxPostRetirementMedicalFundCents: reliefsSrc.paye.maxPostRetirementMedicalFundCents,
      maxAllowableMortgageInterestCents: reliefsSrc.paye.maxAllowableMortgageInterestCents,
      disabilityExemptionCents: reliefsSrc.paye.disabilityExemptionCents,
    },
    nitaEmployerLevyCents: nitaSrc.nitaEmployerLevyCents,
    nitaEffectiveFrom: nitaSrc.nitaEffectiveFrom ?? nitaSrc.effectiveFrom,
    rtgsThresholdCents: rtgsSrc.rtgsThresholdCents,
    rtgsEffectiveFrom: rtgsSrc.rtgsEffectiveFrom ?? rtgsSrc.effectiveFrom,
    sourceIds,
  };
}

function configsDifferInRates(a: StatutoryConfigRecord, b: StatutoryConfigRecord): boolean {
  if (
    a.nssf.tier1LimitCents !== b.nssf.tier1LimitCents ||
    a.nssf.tier2LimitCents !== b.nssf.tier2LimitCents ||
    a.nssf.employeeRateBps !== b.nssf.employeeRateBps ||
    a.nssf.employerRateBps !== b.nssf.employerRateBps
  ) return true;
  if (
    a.shif.employeeRateBps !== b.shif.employeeRateBps ||
    a.shif.minimumCents !== b.shif.minimumCents
  ) return true;
  if (
    a.housingLevy.employeeRateBps !== b.housingLevy.employeeRateBps ||
    a.housingLevy.employerRateBps !== b.housingLevy.employerRateBps
  ) return true;
  if (
    a.nitaEmployerLevyCents !== b.nitaEmployerLevyCents ||
    a.rtgsThresholdCents !== b.rtgsThresholdCents
  ) return true;
  if (
    a.paye.monthlyPersonalReliefCents !== b.paye.monthlyPersonalReliefCents ||
    (a.paye.insuranceReliefRateBps ?? 1500) !== (b.paye.insuranceReliefRateBps ?? 1500) ||
    (a.paye.maxMonthlyInsuranceReliefCents ?? 500_000) !== (b.paye.maxMonthlyInsuranceReliefCents ?? 500_000) ||
    a.paye.maxAllowablePensionCents !== b.paye.maxAllowablePensionCents ||
    (a.paye.maxPensionPercentBps ?? 3000) !== (b.paye.maxPensionPercentBps ?? 3000) ||
    a.paye.maxPostRetirementMedicalFundCents !== b.paye.maxPostRetirementMedicalFundCents ||
    a.paye.maxAllowableMortgageInterestCents !== b.paye.maxAllowableMortgageInterestCents ||
    a.paye.disabilityExemptionCents !== b.paye.disabilityExemptionCents
  ) return true;
  if (a.paye.bands.length !== b.paye.bands.length) return true;
  for (let i = 0; i < a.paye.bands.length; i += 1) {
    if (
      a.paye.bands[i].bandWidthCents !== b.paye.bands[i].bandWidthCents ||
      a.paye.bands[i].rateBps !== b.paye.bands[i].rateBps
    ) {
      return true;
    }
  }
  return false;
}

export function StatutoryRatesPanel({
  configs,
  runs,
  canApprove,
  canPrepare,
  onRefresh,
}: StatutoryRatesPanelProps) {
  const { notify } = useToast();
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  // Resolve the effective blend of statutory rates in force today
  const activeConfig = useMemo(() => {
    return resolveConfigForDate(configs, todayIso) ?? configs[0] ?? null;
  }, [configs, todayIso]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedConfig = useMemo(() => {
    if (selectedId) {
      const found = configs.find((c) => c.id === selectedId);
      if (found) return found;
    }
    return activeConfig ?? configs[0] ?? null;
  }, [configs, selectedId, activeConfig]);

  // Interactive calculator state
  const [sampleSalary, setSampleSalary] = useState('120000');
  const [sampleResident, setSampleResident] = useState(true);
  const [sampleDisability, setSampleDisability] = useState(false);

  // Editor modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorMode, setEditorMode] = useState<'create' | 'edit'>('create');
  const [editingConfigId, setEditingConfigId] = useState<string | null>(null);
  const [form, setForm] = useState<EditorFormState | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [bulkEffectiveDate, setBulkEffectiveDate] = useState(() => nextMonthFirstDate(todayIso));

  // Delete & Recalculate states
  const [deleteTarget, setDeleteTarget] = useState<StatutoryConfigRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [recalcRunId, setRecalcRunId] = useState<string | null>(null);

  const openRuns = useMemo(
    () => runs.filter((r) => r.status === 'DRAFT' || r.status === 'RETURNED'),
    [runs]
  );

  const getScheduleStatus = (
    cfg: StatutoryConfigRecord
  ): 'ACTIVE' | 'SCHEDULED' | 'PARTIAL' | 'SUPERSEDED' => {
    const dates = Object.values(getComponentDates(cfg));
    const { earliest, latest } = getEffectiveRange(dates);
    if (activeConfig && cfg.id === activeConfig.id) return 'ACTIVE';
    if (earliest && earliest > todayIso) return 'SCHEDULED';
    if (latest && latest > todayIso) return 'PARTIAL';
    return 'SUPERSEDED';
  };

  const openCreateFrom = (source: StatutoryConfigRecord, isDuplicate: boolean) => {
    const { latest } = getEffectiveRange(Object.values(getComponentDates(source)));
    const quickDate = nextMonthFirstDate(todayIso > (latest || source.effectiveFrom) ? todayIso : (latest || source.effectiveFrom));
    setBulkEffectiveDate(quickDate);
    setEditorMode('create');
    setEditingConfigId(null);
    setForm(
      configToForm(source, {
        label: isDuplicate ? `${source.label} (Updated)` : '',
      })
    );
    setFormError(null);
    setEditorOpen(true);
  };

  const openEdit = (target: StatutoryConfigRecord) => {
    const { latest } = getEffectiveRange(Object.values(getComponentDates(target)));
    setBulkEffectiveDate(latest || target.effectiveFrom);
    setEditorMode('edit');
    setEditingConfigId(target.id);
    setForm(configToForm(target));
    setFormError(null);
    setEditorOpen(true);
  };

  const applyDateToAllLaws = () => {
    if (!isValidIsoDate(bulkEffectiveDate)) {
      setFormError('Enter a valid date (YYYY-MM-DD) before applying to all laws.');
      return;
    }
    setFormError(null);
    setForm((prev) =>
      prev
        ? {
            ...prev,
            nssfEffectiveFrom: bulkEffectiveDate,
            shifEffectiveFrom: bulkEffectiveDate,
            ahlEffectiveFrom: bulkEffectiveDate,
            nitaEffectiveFrom: bulkEffectiveDate,
            rtgsEffectiveFrom: bulkEffectiveDate,
            payeEffectiveFrom: bulkEffectiveDate,
            reliefsEffectiveFrom: bulkEffectiveDate,
          }
        : prev
    );
  };

  const handleBandChange = (idx: number, key: 'width' | 'ratePct', value: string) => {
    setForm((prev) => {
      if (!prev) return prev;
      const next = [...prev.bands];
      next[idx] = { ...next[idx], [key]: value };
      return { ...prev, bands: next };
    });
  };

  const handleAddBand = () => {
    setForm((prev) => {
      if (!prev || prev.bands.length >= 10) return prev;
      const next = [...prev.bands];
      const last = next[next.length - 1];
      // Turn the previous top band into a bounded band before appending a new top band
      next[next.length - 1] = {
        width: last.width || '200000',
        ratePct: last.ratePct,
        unbounded: false,
      };
      next.push({
        width: '',
        ratePct: String(Math.min(50, (Number(last.ratePct) || 30) + 2.5)),
        unbounded: true,
      });
      return { ...prev, bands: next };
    });
  };

  const handleRemoveBand = (idx: number) => {
    setForm((prev) => {
      if (!prev || prev.bands.length <= 1) return prev;
      const next = prev.bands.filter((_, i) => i !== idx);
      // Ensure final band is always unbounded
      next[next.length - 1] = { ...next[next.length - 1], width: '', unbounded: true };
      return { ...prev, bands: next };
    });
  };

  const validateForm = (current: EditorFormState): string | null => {
    if (current.label.trim().length < 3) {
      return 'Enter a clear schedule name (at least 3 characters).';
    }
    const dateChecks: Array<[string, string]> = [
      ['NSSF', current.nssfEffectiveFrom],
      ['SHA / SHIF', current.shifEffectiveFrom],
      ['Affordable Housing Levy', current.ahlEffectiveFrom],
      ['NITA Employer Levy', current.nitaEffectiveFrom],
      ['RTGS Threshold', current.rtgsEffectiveFrom],
      ['PAYE Tax Bands', current.payeEffectiveFrom],
      ['Tax Reliefs & Pre-Tax Caps', current.reliefsEffectiveFrom],
    ];
    for (const [lawName, dateVal] of dateChecks) {
      if (!isValidIsoDate(dateVal)) {
        return `Enter a valid Effective From date (YYYY-MM-DD) for ${lawName}.`;
      }
    }
    if (toCents(current.nssfTier2Limit) < toCents(current.nssfTier1Limit)) {
      return 'NSSF Tier II upper limit cannot be lower than Tier I.';
    }
    if (current.bands.length === 0) {
      return 'Add at least one PAYE tax band.';
    }
    for (let i = 0; i < current.bands.length - 1; i += 1) {
      if (toCents(current.bands[i].width) <= 0) {
        return `Enter a positive band width (KES) for tax band ${i + 1}.`;
      }
    }
    return null;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const validationError = validateForm(form);
    if (validationError) {
      setFormError(validationError);
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const payload = formToPayload(form);
      if (editorMode === 'edit' && editingConfigId) {
        const updated = await apiFetch<StatutoryConfigRecord>(
          `/v1/payroll/statutory-configs/${editingConfigId}`,
          { method: 'PUT', body: JSON.stringify(payload) }
        );
        setSelectedId(updated.id);
        notify('success', 'Statutory rate schedule updated.');
      } else {
        const created = await apiFetch<StatutoryConfigRecord>('/v1/payroll/statutory-configs', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setSelectedId(created.id);
        notify('success', 'New statutory rate schedule saved and ready to apply.');
      }
      setEditorOpen(false);
      setForm(null);
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save statutory rate schedule.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/v1/payroll/statutory-configs/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      notify('success', `Deleted "${deleteTarget.label}".`);
      if (selectedId === deleteTarget.id) setSelectedId(null);
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to delete schedule.');
    } finally {
      setDeleting(false);
    }
  };

  const handleRecalculateRun = async (run: OpenPayrollRunSummary) => {
    setRecalcRunId(run.id);
    try {
      const res = await apiFetch<{
        run: OpenPayrollRunSummary;
        rateConfig: StatutoryConfigRecord;
        updatedEntries: number;
      }>(`/v1/payroll/runs/${run.id}/recalculate-rates`, { method: 'POST' });
      notify(
        'success',
        `Applied "${res.rateConfig.label}" to ${run.runNumber} (${res.updatedEntries} staff recalculated).`
      );
      await onRefresh();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to recalculate payroll run.');
    } finally {
      setRecalcRunId(null);
    }
  };

  // Calculations for selected schedule preview
  const sampleGrossCents = toCents(sampleSalary);
  const selectedSim = useMemo(() => {
    if (!selectedConfig) return null;
    return simulateKenyaPayroll(sampleGrossCents, selectedConfig, {
      isResident: sampleResident,
      hasDisabilityExemption: sampleDisability,
    });
  }, [sampleGrossCents, selectedConfig, sampleResident, sampleDisability]);

  const activeSim = useMemo(() => {
    if (!activeConfig) return null;
    return simulateKenyaPayroll(sampleGrossCents, activeConfig, {
      isResident: sampleResident,
      hasDisabilityExemption: sampleDisability,
    });
  }, [sampleGrossCents, activeConfig, sampleResident, sampleDisability]);

  const isComparing = Boolean(
    selectedConfig && activeConfig && selectedConfig.id !== activeConfig.id && activeSim && selectedSim
  );

  // Live preview inside the editor modal
  const draftPreviewConfig = useMemo<StatutoryConfigRecord | null>(() => {
    if (!form) return null;
    return {
      id: 'draft-preview',
      schoolId: 'preview',
      ...formToPayload(form),
    };
  }, [form]);

  const draftSim = useMemo(() => {
    if (!draftPreviewConfig) return null;
    return simulateKenyaPayroll(sampleGrossCents, draftPreviewConfig, {
      isResident: sampleResident,
      hasDisabilityExemption: sampleDisability,
    });
  }, [draftPreviewConfig, sampleGrossCents, sampleResident, sampleDisability]);

  const editorBandRanges = useMemo(() => {
    if (!form) return [];
    let cursor = 0;
    return form.bands.map((b, idx) => {
      const start = cursor;
      const isLast = idx === form.bands.length - 1;
      const widthCents = isLast ? null : toCents(b.width);
      const end = widthCents !== null ? start + widthCents : null;
      if (end !== null) cursor = end;
      return end === null ? `Above ${fmtKes(start)}` : `${fmtKes(start)} – ${fmtKes(end)}`;
    });
  }, [form]);

  if (configs.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
        <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
          No statutory rate schedules available yet.
        </p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Refresh the page or contact your platform administrator to load the baseline tax rates.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Toolbar: Current Active Context + Primary Action */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-[#1B6E1B] dark:text-[#4ade80]">Active today</span>
            <span aria-hidden="true">·</span>
            <span>
              {activeConfig
                ? `Effective ${formatEffectiveLabel(activeConfig)}`
                : 'No active schedule'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {configs.length} {configs.length === 1 ? 'schedule' : 'schedules'}
            </span>
            {openRuns.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 dark:text-amber-400 font-medium tabular-nums">
                  {openRuns.length} open {openRuns.length === 1 ? 'run' : 'runs'} eligible for recalculation
                </span>
              </>
            )}
          </div>
          <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
            {activeConfig?.label ?? '—'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {canApprove && activeConfig ? (
            <button
              type="button"
              onClick={() => openCreateFrom(selectedConfig ?? activeConfig, true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              New Rate Schedule
            </button>
          ) : (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              View only — approval permission required to apply rate changes
            </span>
          )}
        </div>
      </div>

      {/* Main 2-Column Workbench: Timeline + Selected Schedule Detail */}
      <div className="grid gap-6 lg:grid-cols-[310px_1fr] items-start">
        {/* Left: Schedule Timeline */}
        <aside className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Rate Schedule History
            </h2>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Newest first
            </span>
          </div>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800" role="listbox" aria-label="Statutory rate schedules">
            {configs.map((cfg) => {
              const status = getScheduleStatus(cfg);
              const isSelected = selectedConfig?.id === cfg.id;
              const isBuiltin = cfg.schoolId === null;
              return (
                <li key={cfg.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => setSelectedId(cfg.id)}
                    className={`w-full text-left px-4 py-3.5 transition-colors ${
                      isSelected
                        ? 'bg-[#228B22]/[0.06] dark:bg-[#228B22]/15'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span
                        className={
                          status === 'ACTIVE'
                            ? 'font-semibold text-[#1B6E1B] dark:text-[#4ade80]'
                            : status === 'SCHEDULED' || status === 'PARTIAL'
                              ? 'font-semibold text-amber-700 dark:text-amber-400'
                              : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {status === 'ACTIVE'
                          ? 'Active'
                          : status === 'SCHEDULED'
                            ? 'Scheduled'
                            : status === 'PARTIAL'
                              ? 'Partly scheduled'
                              : 'Superseded'}
                      </span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                        {formatEffectiveLabel(cfg)}
                      </span>
                    </div>
                    <p
                      className={`mt-1 text-xs leading-snug line-clamp-2 ${
                        isSelected
                          ? 'font-semibold text-slate-900 dark:text-white'
                          : 'font-medium text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {cfg.label}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {isBuiltin ? 'Built-in baseline' : 'Custom override'}
                      <span aria-hidden="true"> · </span>
                      NSSF {fmtPct(cfg.nssf.employeeRateBps)}
                      <span aria-hidden="true"> · </span>
                      SHIF {fmtPct(cfg.shif.employeeRateBps)}
                      <span aria-hidden="true"> · </span>
                      AHL {fmtPct(cfg.housingLevy.employeeRateBps)}
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            New payroll runs automatically pick the latest schedule whose effective date is on or before the 28th of that payroll month.
          </div>
        </aside>

        {/* Right: Selected Schedule Detail */}
        {selectedConfig && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden min-w-0">
            {/* Detail Header */}
            <div className="flex flex-wrap items-start justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                  <span
                    className={
                      getScheduleStatus(selectedConfig) === 'ACTIVE'
                        ? 'font-semibold text-[#1B6E1B] dark:text-[#4ade80]'
                        : getScheduleStatus(selectedConfig) === 'SCHEDULED' ||
                            getScheduleStatus(selectedConfig) === 'PARTIAL'
                          ? 'font-semibold text-amber-700 dark:text-amber-400'
                          : 'font-medium text-slate-500 dark:text-slate-400'
                    }
                  >
                    {getScheduleStatus(selectedConfig) === 'ACTIVE'
                      ? 'Active today'
                      : getScheduleStatus(selectedConfig) === 'SCHEDULED'
                        ? 'Scheduled change'
                        : getScheduleStatus(selectedConfig) === 'PARTIAL'
                          ? 'Partially scheduled'
                          : 'Historical schedule'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Effective{' '}
                    <span className="font-mono tabular-nums">
                      {formatEffectiveLabel(selectedConfig)}
                    </span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {selectedConfig.schoolId === null ? 'Built-in baseline (protected)' : 'Custom school schedule'}
                  </span>
                </div>
                <h2 className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                  {selectedConfig.label}
                </h2>
              </div>

              {canApprove && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openCreateFrom(selectedConfig, true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    Duplicate &amp; Update
                  </button>
                  {selectedConfig.schoolId !== null && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEdit(selectedConfig)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0 transition-colors"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(selectedConfig)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900/70 bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-950/30 px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-400 whitespace-nowrap shrink-0 transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Delete
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Key Rate Strip */}
            {(() => {
              const selDates = getComponentDates(selectedConfig);
              return (
                <>
                  <InfoCardStrip
                    embedded
                    items={[
                      {
                        label: 'NSSF (Tier I / II)',
                        value: fmtKes(selectedConfig.nssf.tier1LimitCents),
                        hint: `Tier II ${fmtKes(selectedConfig.nssf.tier2LimitCents)} · ${fmtPct(selectedConfig.nssf.employeeRateBps)} + ${fmtPct(selectedConfig.nssf.employerRateBps)} · Eff. ${selDates.nssf}`,
                        valueVariant: 'numeric',
                      },
                      {
                        label: 'SHA / SHIF',
                        value: fmtPct(selectedConfig.shif.employeeRateBps),
                        hint: `Min ${fmtKes(selectedConfig.shif.minimumCents)} / mo · Eff. ${selDates.shif}`,
                      },
                      {
                        label: 'Housing Levy (AHL)',
                        value: fmtPct(selectedConfig.housingLevy.employeeRateBps),
                        hint: `Employer ${fmtPct(selectedConfig.housingLevy.employerRateBps)} · Eff. ${selDates.housingLevy}`,
                      },
                      {
                        label: 'Personal Relief',
                        value: fmtKes(selectedConfig.paye.monthlyPersonalReliefCents),
                        hint: `Eff. ${selDates.reliefs}`,
                        tone: 'positive',
                      },
                    ]}
                  />

                  {/* PAYE Tax Bands + Reliefs & Employer Levies */}
                  <div className="grid gap-8 md:grid-cols-2 px-5 py-5 border-t border-slate-200 dark:border-slate-800">
                    <div>
                      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
                        <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                          Monthly PAYE Tax Bands
                        </h3>
                        <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                          Eff. {selDates.paye}
                        </span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              <th className="pb-2 pr-4">Taxable Pay Band</th>
                              <th className="pb-2 text-right">Rate</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {formatBandRanges(selectedConfig.paye.bands).map((b, i) => (
                              <tr key={`${b.label}-${i}`}>
                                <td className="py-2.5 pr-4 text-slate-700 dark:text-slate-300 tabular-nums">
                                  {b.label}
                                </td>
                                <td className="py-2.5 font-mono tabular-nums text-right font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                  {b.ratePct}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    <div>
                      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
                        <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                          Reliefs, Pre-Tax Caps &amp; Employer Levies
                        </h3>
                        <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                          Reliefs eff. {selDates.reliefs}
                        </span>
                      </div>
                      <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                        <div className="py-2 flex justify-between gap-4">
                          <dt className="text-slate-600 dark:text-slate-400">Allowable Pension Cap</dt>
                          <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {fmtKes(selectedConfig.paye.maxAllowablePensionCents)} ({fmtPct(selectedConfig.paye.maxPensionPercentBps ?? 3000)})
                          </dd>
                        </div>
                        <div className="py-2 flex justify-between gap-4">
                          <dt className="text-slate-600 dark:text-slate-400">Post-Retirement Medical (PRMF)</dt>
                          <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {fmtKes(selectedConfig.paye.maxPostRetirementMedicalFundCents)}
                          </dd>
                        </div>
                        <div className="py-2 flex justify-between gap-4">
                          <dt className="text-slate-600 dark:text-slate-400">Owner-Occupier Mortgage Interest</dt>
                          <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {fmtKes(selectedConfig.paye.maxAllowableMortgageInterestCents)}
                          </dd>
                        </div>
                        <div className="py-2 flex justify-between gap-4">
                          <dt className="text-slate-600 dark:text-slate-400">Insurance Relief</dt>
                          <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {fmtPct(selectedConfig.paye.insuranceReliefRateBps ?? 1500)} up to {fmtKes(selectedConfig.paye.maxMonthlyInsuranceReliefCents ?? 500_000)}
                          </dd>
                        </div>
                        <div className="py-2 flex justify-between gap-4">
                          <dt className="text-slate-600 dark:text-slate-400">NCPWD Disability Exemption</dt>
                          <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {fmtKes(selectedConfig.paye.disabilityExemptionCents)}
                          </dd>
                        </div>
                        <div className="py-2 flex justify-between gap-4">
                          <dt className="text-slate-600 dark:text-slate-400">
                            NITA Employer Levy{' '}
                            <span className="font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500">
                              (eff. {selDates.nita})
                            </span>
                          </dt>
                          <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {fmtKes(selectedConfig.nitaEmployerLevyCents)}
                          </dd>
                        </div>
                        <div className="py-2 flex justify-between gap-4">
                          <dt className="text-slate-600 dark:text-slate-400">
                            RTGS Transfer Threshold{' '}
                            <span className="font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500">
                              (eff. {selDates.rtgs})
                            </span>
                          </dt>
                          <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {fmtKes(selectedConfig.rtgsThresholdCents)}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  </div>
                </>
              );
            })()}

            {/* Interactive Impact Simulator */}
            {selectedSim && (
              <div className="px-5 py-5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div>
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      <Calculator className="h-3.5 w-3.5 text-[#228B22] dark:text-[#4ade80]" aria-hidden="true" />
                      Take-Home Pay Impact Preview
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {isComparing
                        ? `Comparing this schedule against currently active "${activeConfig?.label}".`
                        : 'Test how this schedule calculates monthly deductions for any gross salary.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {[50000, 120000, 200000, 350000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setSampleSalary(String(amt))}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-mono tabular-nums transition-colors ${
                          toCents(sampleSalary) === amt * 100
                            ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-semibold'
                            : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-400'
                        }`}
                      >
                        {amt / 1000}k
                      </button>
                    ))}
                    <div className="flex items-center gap-1.5">
                      <label htmlFor="rate-sim-gross" className="sr-only">
                        Sample monthly gross pay in KES
                      </label>
                      <input
                        id="rate-sim-gross"
                        type="number"
                        min={0}
                        step={1000}
                        value={sampleSalary}
                        onChange={(e) => setSampleSalary(e.target.value)}
                        className="w-28 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-right font-mono text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-[#228B22]/30"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-5 mb-3 text-xs text-slate-600 dark:text-slate-400">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={sampleResident}
                      onChange={(e) => setSampleResident(e.target.checked)}
                      className="rounded border-slate-300 text-[#228B22] focus:ring-[#228B22]"
                    />
                    Kenyan resident (personal relief)
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={sampleDisability}
                      onChange={(e) => setSampleDisability(e.target.checked)}
                      className="rounded border-slate-300 text-[#228B22] focus:ring-[#228B22]"
                    />
                    NCPWD disability exemption
                  </label>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        <th className="py-2 pr-4">Line Item</th>
                        {isComparing && (
                          <th className="py-2 px-3 text-right">Current Active</th>
                        )}
                        <th className="py-2 px-3 text-right">
                          {isComparing ? 'This Schedule' : 'Monthly Amount'}
                        </th>
                        {isComparing && (
                          <th className="py-2 pl-3 text-right">Difference</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
                      {[
                        { label: 'NSSF (Employee)', val: selectedSim.nssfEmployeeCents, base: activeSim?.nssfEmployeeCents ?? 0 },
                        { label: 'SHA / SHIF', val: selectedSim.shifCents, base: activeSim?.shifCents ?? 0 },
                        { label: 'Affordable Housing Levy', val: selectedSim.ahlEmployeeCents, base: activeSim?.ahlEmployeeCents ?? 0 },
                        { label: 'Taxable (Chargeable) Pay', val: selectedSim.taxablePayCents, base: activeSim?.taxablePayCents ?? 0 },
                        { label: 'PAYE Income Tax', val: selectedSim.payeCents, base: activeSim?.payeCents ?? 0 },
                        { label: 'Net Take-Home Pay', val: selectedSim.netPayCents, base: activeSim?.netPayCents ?? 0, highlight: true },
                        { label: 'Total Cost to Company', val: selectedSim.employerCostCents, base: activeSim?.employerCostCents ?? 0 },
                      ].map((row) => {
                        const diff = row.val - row.base;
                        return (
                          <tr key={row.label} className={row.highlight ? 'font-semibold text-slate-900 dark:text-white' : ''}>
                            <td className="py-2 pr-4 text-slate-700 dark:text-slate-300">{row.label}</td>
                            {isComparing && (
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                {fmtKes(row.base)}
                              </td>
                            )}
                            <td
                              className={`py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                                row.highlight
                                  ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                                  : 'text-slate-900 dark:text-slate-100'
                              }`}
                            >
                              {fmtKes(row.val)}
                            </td>
                            {isComparing && (
                              <td
                                className={`py-2 pl-3 text-right font-mono tabular-nums whitespace-nowrap ${
                                  diff === 0
                                    ? 'text-slate-400 dark:text-slate-500'
                                    : row.label === 'Net Take-Home Pay'
                                      ? diff > 0
                                        ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                                        : 'text-red-600 dark:text-red-400'
                                      : diff > 0
                                        ? 'text-amber-700 dark:text-amber-400'
                                        : 'text-[#1B6E1B] dark:text-[#4ade80]'
                                }`}
                              >
                                {fmtSignedKes(diff)}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Apply to Open Draft / Returned Payroll Runs */}
      {openRuns.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <CalendarClock className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                Apply Rate Changes to Open Payroll Runs
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Paid, approved, and submitted runs remain locked for audit integrity. Recalculate any open draft or returned run to pick up updated rates for its period.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-2.5">Run</th>
                  <th className="px-4 py-2.5">Period</th>
                  <th className="px-4 py-2.5">Schedule Applied</th>
                  <th className="px-4 py-2.5">Latest Matching</th>
                  <th className="px-4 py-2.5 text-right">Staff</th>
                  <th className="px-5 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {openRuns.map((run) => {
                  const periodDate = `${run.periodYear}-${String(run.periodMonth).padStart(2, '0')}-28`;
                  const applied = configs.find((c) => c.id === run.rateConfigId);
                  const expected = resolveConfigForDate(configs, periodDate);
                  const needsUpdate = Boolean(
                    expected && (!applied || configsDifferInRates(applied, expected))
                  );
                  const isBlended = Boolean(expected && expected.sourceIds.length > 1);
                  return (
                    <tr key={run.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-5 py-3 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {run.runNumber}
                        <span className="ml-2 font-sans text-[11px] font-normal text-slate-500 dark:text-slate-400">
                          {run.status === 'DRAFT' ? 'Draft' : 'Returned'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {MONTH_NAMES[run.periodMonth - 1]} {run.periodYear}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-400 max-w-[200px] truncate">
                        {applied?.label ?? 'Baseline schedule'}
                      </td>
                      <td className="px-4 py-3 max-w-[220px] truncate">
                        {needsUpdate ? (
                          <span className="font-medium text-amber-700 dark:text-amber-400">
                            {isBlended
                              ? `Updated laws (${expected?.sourceIds.length} schedules)`
                              : expected?.label}
                          </span>
                        ) : (
                          <span className="text-[#1B6E1B] dark:text-[#4ade80]">Up to date</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {run.entryCount}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        {canPrepare && (
                          <button
                            type="button"
                            disabled={recalcRunId === run.id}
                            onClick={() => void handleRecalculateRun(run)}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-60 ${
                              needsUpdate
                                ? 'bg-[#228B22] hover:bg-[#1B6E1B] text-white'
                                : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            <RefreshCw
                              className={`h-3 w-3 ${recalcRunId === run.id ? 'animate-spin' : ''}`}
                              aria-hidden="true"
                            />
                            {needsUpdate ? 'Apply New Rates' : 'Recalculate'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Duplicate / Edit Statutory Rate Schedule Modal */}
      <FormModal
        open={editorOpen && Boolean(form)}
        title={editorMode === 'edit' ? 'Edit Statutory Rate Schedule' : 'New Statutory Rate Schedule'}
        subtitle={
          editorMode === 'edit'
            ? 'Updates apply immediately when recalculating open runs or creating new runs in this effective range.'
            : 'Define the effective date and updated Kenyan tax bands, contribution limits, and relief caps.'
        }
        maxWidthClass="max-w-4xl"
        busy={saving}
        onClose={() => {
          if (!saving) {
            setEditorOpen(false);
            setForm(null);
          }
        }}
      >
        {form && (
          <form onSubmit={handleSave} className="space-y-6">
            {formError && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-800 dark:text-red-200">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{formError}</span>
              </div>
            )}

            {/* Section 1: Schedule Metadata + Quick-fill all dates */}
            <div className="space-y-2.5">
              <div className="grid gap-4 sm:grid-cols-[1fr_auto] items-end">
                <div>
                  <label htmlFor="rate-label" className={LABEL_CLASS}>
                    Schedule Name
                  </label>
                  <input
                    id="rate-label"
                    type="text"
                    required
                    value={form.label}
                    onChange={(e) => setForm({ ...form, label: e.target.value })}
                    placeholder="e.g. Kenya Finance Act 2027 Statutory Rates"
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="rate-bulk-date" className={LABEL_CLASS}>
                    Quick-fill all dates
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="w-[160px]">
                      <DatePicker
                        id="rate-bulk-date"
                        size="md"
                        clearable
                        value={bulkEffectiveDate}
                        onChange={setBulkEffectiveDate}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={applyDateToAllLaws}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 transition-colors"
                    >
                      Set all
                    </button>
                  </div>
                </div>
              </div>
              {(() => {
                const { earliest, latest, isMixed } = getEffectiveRange([
                  form.nssfEffectiveFrom,
                  form.shifEffectiveFrom,
                  form.ahlEffectiveFrom,
                  form.nitaEffectiveFrom,
                  form.rtgsEffectiveFrom,
                  form.payeEffectiveFrom,
                  form.reliefsEffectiveFrom,
                ]);
                return (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Each statutory law has its own Effective From date and takes effect independently.
                    {earliest && (
                      <>
                        {' '}
                        <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {isMixed ? `Span: ${earliest} – ${latest}` : `All effective: ${earliest}`}
                        </span>
                      </>
                    )}
                  </p>
                );
              })()}
            </div>

            {/* Section 2: Contributions & Employer Levies (per-law Effective From) */}
            <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-5">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Statutory Contributions &amp; Employer Levies
              </h4>

              {/* NSSF */}
              <div className="rounded-lg border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    NSSF (Tier I &amp; II)
                  </span>
                  <div className="flex items-center gap-2">
                    <label htmlFor="nssf-effective" className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      Effective From
                    </label>
                    <div className="w-[156px]">
                      <DatePicker
                        id="nssf-effective"
                        size="sm"
                        required
                        value={form.nssfEffectiveFrom}
                        onChange={(val) => setForm({ ...form, nssfEffectiveFrom: val })}
                      />
                    </div>
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label htmlFor="nssf-t1" className={LABEL_CLASS}>Tier I Limit (KES)</label>
                    <input
                      id="nssf-t1"
                      type="number"
                      min={0}
                      step="0.01"
                      value={form.nssfTier1Limit}
                      onChange={(e) => setForm({ ...form, nssfTier1Limit: e.target.value })}
                      className={NUM_INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label htmlFor="nssf-t2" className={LABEL_CLASS}>Tier II Limit (KES)</label>
                    <input
                      id="nssf-t2"
                      type="number"
                      min={0}
                      step="0.01"
                      value={form.nssfTier2Limit}
                      onChange={(e) => setForm({ ...form, nssfTier2Limit: e.target.value })}
                      className={NUM_INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label htmlFor="nssf-emp" className={LABEL_CLASS}>Employee (%)</label>
                    <input
                      id="nssf-emp"
                      type="number"
                      min={0}
                      max={50}
                      step="0.01"
                      value={form.nssfEmployeePct}
                      onChange={(e) => setForm({ ...form, nssfEmployeePct: e.target.value })}
                      className={NUM_INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label htmlFor="nssf-empr" className={LABEL_CLASS}>Employer (%)</label>
                    <input
                      id="nssf-empr"
                      type="number"
                      min={0}
                      max={50}
                      step="0.01"
                      value={form.nssfEmployerPct}
                      onChange={(e) => setForm({ ...form, nssfEmployerPct: e.target.value })}
                      className={NUM_INPUT_CLASS}
                    />
                  </div>
                </div>
              </div>

              {/* SHA/SHIF & Housing Levy side-by-side */}
              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                      SHA / SHIF
                    </span>
                    <div className="flex items-center gap-2">
                      <label htmlFor="shif-effective" className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        Effective From
                      </label>
                      <div className="w-[152px]">
                        <DatePicker
                          id="shif-effective"
                          size="sm"
                          required
                          value={form.shifEffectiveFrom}
                          onChange={(val) => setForm({ ...form, shifEffectiveFrom: val })}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="grid gap-4 grid-cols-2">
                    <div>
                      <label htmlFor="shif-pct" className={LABEL_CLASS}>Rate (%)</label>
                      <input
                        id="shif-pct"
                        type="number"
                        min={0}
                        max={50}
                        step="0.01"
                        value={form.shifPct}
                        onChange={(e) => setForm({ ...form, shifPct: e.target.value })}
                        className={NUM_INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label htmlFor="shif-min" className={LABEL_CLASS}>Minimum (KES)</label>
                      <input
                        id="shif-min"
                        type="number"
                        min={0}
                        step="0.01"
                        value={form.shifMin}
                        onChange={(e) => setForm({ ...form, shifMin: e.target.value })}
                        className={NUM_INPUT_CLASS}
                      />
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                      Affordable Housing Levy
                    </span>
                    <div className="flex items-center gap-2">
                      <label htmlFor="ahl-effective" className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        Effective From
                      </label>
                      <div className="w-[152px]">
                        <DatePicker
                          id="ahl-effective"
                          size="sm"
                          required
                          value={form.ahlEffectiveFrom}
                          onChange={(val) => setForm({ ...form, ahlEffectiveFrom: val })}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="grid gap-4 grid-cols-2">
                    <div>
                      <label htmlFor="ahl-emp" className={LABEL_CLASS}>Employee (%)</label>
                      <input
                        id="ahl-emp"
                        type="number"
                        min={0}
                        max={50}
                        step="0.01"
                        value={form.ahlEmployeePct}
                        onChange={(e) => setForm({ ...form, ahlEmployeePct: e.target.value })}
                        className={NUM_INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label htmlFor="ahl-empr" className={LABEL_CLASS}>Employer (%)</label>
                      <input
                        id="ahl-empr"
                        type="number"
                        min={0}
                        max={50}
                        step="0.01"
                        value={form.ahlEmployerPct}
                        onChange={(e) => setForm({ ...form, ahlEmployerPct: e.target.value })}
                        className={NUM_INPUT_CLASS}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* NITA Levy & RTGS Threshold */}
              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                      NITA Employer Levy
                    </span>
                    <div className="flex items-center gap-2">
                      <label htmlFor="nita-effective" className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        Effective From
                      </label>
                      <div className="w-[152px]">
                        <DatePicker
                          id="nita-effective"
                          size="sm"
                          required
                          value={form.nitaEffectiveFrom}
                          onChange={(val) => setForm({ ...form, nitaEffectiveFrom: val })}
                        />
                      </div>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="nita-levy" className={LABEL_CLASS}>Levy per Staff (KES / month)</label>
                    <input
                      id="nita-levy"
                      type="number"
                      min={0}
                      step="0.01"
                      value={form.nitaLevy}
                      onChange={(e) => setForm({ ...form, nitaLevy: e.target.value })}
                      className={NUM_INPUT_CLASS}
                    />
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                      RTGS Transfer Threshold
                    </span>
                    <div className="flex items-center gap-2">
                      <label htmlFor="rtgs-effective" className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        Effective From
                      </label>
                      <div className="w-[152px]">
                        <DatePicker
                          id="rtgs-effective"
                          size="sm"
                          required
                          value={form.rtgsEffectiveFrom}
                          onChange={(val) => setForm({ ...form, rtgsEffectiveFrom: val })}
                        />
                      </div>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="rtgs-threshold" className={LABEL_CLASS}>Threshold (KES)</label>
                    <input
                      id="rtgs-threshold"
                      type="number"
                      min={1}
                      step="1"
                      value={form.rtgsThreshold}
                      onChange={(e) => setForm({ ...form, rtgsThreshold: e.target.value })}
                      className={NUM_INPUT_CLASS}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Section 3: Dynamic Monthly PAYE Tax Bands */}
            <div className="pt-5 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <div>
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Monthly PAYE Tax Bands
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Enter each band&apos;s taxable pay width. The final band automatically covers all income above the previous ceiling.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <div className="flex items-center gap-2">
                    <label htmlFor="paye-effective" className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      Effective From
                    </label>
                    <div className="w-[156px]">
                      <DatePicker
                        id="paye-effective"
                        size="sm"
                        required
                        value={form.payeEffectiveFrom}
                        onChange={(val) => setForm({ ...form, payeEffectiveFrom: val })}
                      />
                    </div>
                  </div>
                  {form.bands.length < 10 && (
                    <button
                      type="button"
                      onClick={handleAddBand}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Add Band
                    </button>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      <th className="pb-2 pr-3 w-12">Band</th>
                      <th className="pb-2 px-3">Calculated Range</th>
                      <th className="pb-2 px-3 w-40 text-right">Band Width (KES)</th>
                      <th className="pb-2 px-3 w-28 text-right">Tax Rate (%)</th>
                      <th className="pb-2 pl-3 w-12 text-right" aria-label="Remove" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {form.bands.map((band, idx) => {
                      const isLast = idx === form.bands.length - 1;
                      return (
                        <tr key={idx}>
                          <td className="py-2 pr-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {idx + 1}
                          </td>
                          <td className="py-2 px-3 text-slate-700 dark:text-slate-300 font-mono text-[11px] tabular-nums whitespace-nowrap">
                            {editorBandRanges[idx]}
                          </td>
                          <td className="py-2 px-3">
                            {isLast ? (
                              <div className="text-right text-[11px] text-slate-500 dark:text-slate-400 italic py-1.5">
                                No upper limit
                              </div>
                            ) : (
                              <input
                                type="number"
                                min={1}
                                step="0.01"
                                aria-label={`Band ${idx + 1} width in KES`}
                                value={band.width}
                                onChange={(e) => handleBandChange(idx, 'width', e.target.value)}
                                className={NUM_INPUT_CLASS}
                              />
                            )}
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="0.1"
                              aria-label={`Band ${idx + 1} tax rate percent`}
                              value={band.ratePct}
                              onChange={(e) => handleBandChange(idx, 'ratePct', e.target.value)}
                              className={NUM_INPUT_CLASS}
                            />
                          </td>
                          <td className="py-2 pl-3 text-right">
                            <button
                              type="button"
                              disabled={form.bands.length <= 1}
                              onClick={() => handleRemoveBand(idx)}
                              aria-label={`Remove band ${idx + 1}`}
                              className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-30"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Section 4: Reliefs & Pre-Tax Caps */}
            <div className="pt-5 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Monthly Tax Reliefs &amp; Pre-Tax Deduction Caps
                </h4>
                <div className="flex items-center gap-2">
                  <label htmlFor="reliefs-effective" className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    Effective From
                  </label>
                  <div className="w-[156px]">
                    <DatePicker
                      id="reliefs-effective"
                      size="sm"
                      required
                      value={form.reliefsEffectiveFrom}
                      onChange={(val) => setForm({ ...form, reliefsEffectiveFrom: val })}
                    />
                  </div>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label htmlFor="personal-relief" className={LABEL_CLASS}>Personal Relief (KES)</label>
                  <input
                    id="personal-relief"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.personalRelief}
                    onChange={(e) => setForm({ ...form, personalRelief: e.target.value })}
                    className={NUM_INPUT_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="ins-pct" className={LABEL_CLASS}>Insurance Relief (%)</label>
                  <input
                    id="ins-pct"
                    type="number"
                    min={0}
                    max={100}
                    step="0.1"
                    value={form.insuranceReliefPct}
                    onChange={(e) => setForm({ ...form, insuranceReliefPct: e.target.value })}
                    className={NUM_INPUT_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="ins-max" className={LABEL_CLASS}>Insurance Relief Cap (KES)</label>
                  <input
                    id="ins-max"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.maxInsuranceRelief}
                    onChange={(e) => setForm({ ...form, maxInsuranceRelief: e.target.value })}
                    className={NUM_INPUT_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="pension-cap" className={LABEL_CLASS}>Allowable Pension Cap (KES)</label>
                  <input
                    id="pension-cap"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.maxPensionCap}
                    onChange={(e) => setForm({ ...form, maxPensionCap: e.target.value })}
                    className={NUM_INPUT_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="pension-pct" className={LABEL_CLASS}>Max Pension (% of Pay)</label>
                  <input
                    id="pension-pct"
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={form.maxPensionPct}
                    onChange={(e) => setForm({ ...form, maxPensionPct: e.target.value })}
                    className={NUM_INPUT_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="prmf-cap" className={LABEL_CLASS}>PRMF Cap (KES)</label>
                  <input
                    id="prmf-cap"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.maxPrmf}
                    onChange={(e) => setForm({ ...form, maxPrmf: e.target.value })}
                    className={NUM_INPUT_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="mortgage-cap" className={LABEL_CLASS}>Mortgage Interest Cap (KES)</label>
                  <input
                    id="mortgage-cap"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.maxMortgage}
                    onChange={(e) => setForm({ ...form, maxMortgage: e.target.value })}
                    className={NUM_INPUT_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="disability-cap" className={LABEL_CLASS}>Disability Exemption (KES)</label>
                  <input
                    id="disability-cap"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.disabilityExemption}
                    onChange={(e) => setForm({ ...form, disabilityExemption: e.target.value })}
                    className={NUM_INPUT_CLASS}
                  />
                </div>
              </div>
            </div>

            {/* Live Impact Summary before saving */}
            {draftSim && activeSim && (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs bg-slate-50/70 dark:bg-slate-950/40 -mx-6 px-6 py-3.5">
                <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
                  <span>Impact at monthly gross</span>
                  <input
                    type="number"
                    min={0}
                    step={5000}
                    aria-label="Preview salary in KES"
                    value={sampleSalary}
                    onChange={(e) => setSampleSalary(e.target.value)}
                    className="w-24 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-right font-mono text-xs tabular-nums"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 tabular-nums font-mono">
                  <span className="text-slate-600 dark:text-slate-400">
                    PAYE: <strong className="text-slate-900 dark:text-slate-100">{fmtKes(draftSim.payeCents)}</strong>{' '}
                    ({fmtSignedKes(draftSim.payeCents - activeSim.payeCents)})
                  </span>
                  <span className="text-slate-600 dark:text-slate-400">
                    Net: <strong className="text-[#1B6E1B] dark:text-[#4ade80]">{fmtKes(draftSim.netPayCents)}</strong>{' '}
                    ({fmtSignedKes(draftSim.netPayCents - activeSim.netPayCents)})
                  </span>
                </div>
              </div>
            )}

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setEditorOpen(false);
                  setForm(null);
                }}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-5 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-60"
              >
                {saving
                  ? 'Saving…'
                  : editorMode === 'edit'
                    ? 'Save Changes'
                    : 'Save & Apply Schedule'}
              </button>
            </div>
          </form>
        )}
      </FormModal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Statutory Rate Schedule"
        description={
          deleteTarget
            ? `Delete "${deleteTarget.label}" (effective ${deleteTarget.effectiveFrom})? Schedules referenced by submitted, approved, or paid payroll runs cannot be deleted.`
            : ''
        }
        confirmLabel="Delete Schedule"
        destructive
        busy={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
