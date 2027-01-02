import React, { useMemo, useState } from 'react';
import {
  Archive,
  Building2,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Lock,
  Loader2,
  TriangleAlert,
} from 'lucide-react';
import { apiFetchBlob, downloadBlob } from '../../lib/api.ts';
import { useToast } from '../ToastProvider.tsx';

export interface ExportPanelRun {
  id: string;
  runNumber: string;
  periodYear: number;
  periodMonth: number;
  status: 'DRAFT' | 'SUBMITTED' | 'RETURNED' | 'APPROVED' | 'PAID' | 'VOIDED';
  entryCount: number;
  totalGrossCents: number;
  totalPayeCents: number;
  totalNssfEmployeeCents: number;
  totalNssfEmployerCents: number;
  totalShifCents: number;
  totalAhlEmployeeCents: number;
  totalAhlEmployerCents: number;
  totalNitaCents: number;
  totalNetCents: number;
}

export interface ExportPanelEntry {
  id: string;
  paymentChannel: 'BANK' | 'MPESA';
  netPayCents: number;
  payslipStatus: 'NOT_GENERATED' | 'QUEUED' | 'GENERATED' | 'FAILED' | 'REVOKED';
  nssfTier1EmployeeCents?: number;
  nssfTier1EmployerCents?: number;
  nssfTier2EmployeeCents?: number;
  nssfTier2EmployerCents?: number;
  nssfTier2Destination?: 'NSSF' | 'RBA_SCHEME';
  voluntaryPensionCents?: number;
  employerRbaMatchCents?: number;
  helbDeductionCents?: number;
  saccoDeductionCents?: number;
  advanceRecoveryCents: number;
}

export interface ExportPanelSettings {
  nssfTier2ContractedOut: boolean;
  rbaSchemeName: string;
  rbaSchemeRegNumber: string;
  defaultBankCode: string;
}

interface PayrollExportsPanelProps {
  run: ExportPanelRun;
  entries: ExportPanelEntry[];
  settings: ExportPanelSettings | null;
  rtgsThresholdCents?: number;
  onOpenP9a: () => void;
}

const EFT_OPTIONS: Array<{
  template: 'KCB_IBANK' | 'EQUITY_EAZZYBIZ' | 'COOP_NET' | 'CBK_GENERIC';
  label: string;
  bankCodes: string[];
  description: string;
  filenamePrefix: string;
}> = [
  {
    template: 'KCB_IBANK',
    label: 'KCB iBank EFT / RTGS',
    bankCodes: ['01'],
    description: 'Formatted for KCB corporate iBank bulk upload with automatic RTGS flagging.',
    filenamePrefix: 'EFT_KCB',
  },
  {
    template: 'EQUITY_EAZZYBIZ',
    label: 'Equity EazzyBiz',
    bankCodes: ['68'],
    description: 'Formatted for Equity Bank EazzyBiz batch salary disbursement upload.',
    filenamePrefix: 'EFT_EQUITY',
  },
  {
    template: 'COOP_NET',
    label: 'Co-operative Bank Co-opNet',
    bankCodes: ['11'],
    description: 'Formatted for Co-opNet corporate bulk salary transfer upload.',
    filenamePrefix: 'EFT_COOP',
  },
  {
    template: 'CBK_GENERIC',
    label: 'CBK Generic EFT / RTGS',
    bankCodes: [],
    description: 'Standard interbank CSV compatible with other Kenyan commercial banks.',
    filenamePrefix: 'EFT_CBK',
  },
];

function fmtKes(cents: number): string {
  return `KES ${(cents / 100).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function PayrollExportsPanel({
  run,
  entries,
  settings,
  rtgsThresholdCents = 100_000_000,
  onOpenP9a,
}: PayrollExportsPanelProps) {
  const { notify } = useToast();
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [downloadedKeys, setDownloadedKeys] = useState<Record<string, boolean>>({});

  const eftUnlocked = run.status === 'APPROVED' || run.status === 'PAID';
  const defaultIsRba = Boolean(settings?.nssfTier2ContractedOut);

  const summary = useMemo(() => {
    const bankEntries = entries.filter((e) => e.paymentChannel === 'BANK' && e.netPayCents > 0);
    const mpesaEntries = entries.filter((e) => e.paymentChannel === 'MPESA' && e.netPayCents > 0);
    const bankNetCents = bankEntries.reduce((sum, e) => sum + e.netPayCents, 0);
    const mpesaNetCents = mpesaEntries.reduce((sum, e) => sum + e.netPayCents, 0);
    const rtgsEntries = entries.filter((e) => e.netPayCents >= rtgsThresholdCents);
    const generatedPayslips = entries.filter((e) => e.payslipStatus === 'GENERATED').length;

    let rbaTier2Count = 0;
    let nssfRemittedCents = 0;
    let rbaTotalCents = 0;
    let thirdPartyTotalCents = 0;

    for (const e of entries) {
      const isRba = (e.nssfTier2Destination ?? (defaultIsRba ? 'RBA_SCHEME' : 'NSSF')) === 'RBA_SCHEME';
      if (isRba) rbaTier2Count += 1;

      const t1Emp = e.nssfTier1EmployeeCents ?? 0;
      const t1Empr = e.nssfTier1EmployerCents ?? 0;
      const t2Emp = e.nssfTier2EmployeeCents ?? 0;
      const t2Empr = e.nssfTier2EmployerCents ?? 0;

      if (t1Emp + t1Empr + t2Emp + t2Empr > 0) {
        nssfRemittedCents += isRba ? t1Emp + t1Empr : t1Emp + t1Empr + t2Emp + t2Empr;
        if (isRba) rbaTotalCents += t2Emp + t2Empr;
      }
      rbaTotalCents += (e.voluntaryPensionCents ?? 0) + (e.employerRbaMatchCents ?? 0);
      thirdPartyTotalCents +=
        (e.helbDeductionCents ?? 0) + (e.saccoDeductionCents ?? 0) + e.advanceRecoveryCents;
    }

    const hasDetailedNssf = entries.some(
      (e) =>
        (e.nssfTier1EmployeeCents ?? 0) +
          (e.nssfTier1EmployerCents ?? 0) +
          (e.nssfTier2EmployeeCents ?? 0) +
          (e.nssfTier2EmployerCents ?? 0) >
        0
    );

    if (!hasDetailedNssf) {
      nssfRemittedCents = run.totalNssfEmployeeCents + run.totalNssfEmployerCents;
    }

    return {
      bankCount: bankEntries.length,
      mpesaCount: mpesaEntries.length,
      bankNetCents,
      mpesaNetCents,
      rtgsCount: rtgsEntries.length,
      generatedPayslips,
      rbaTier2Count,
      hasRbaFile: rbaTier2Count > 0 || rbaTotalCents > 0,
      nssfRemittedCents,
      rbaTotalCents,
      thirdPartyTotalCents,
    };
  }, [entries, defaultIsRba, rtgsThresholdCents, run.totalNssfEmployeeCents, run.totalNssfEmployerCents]);

  const handleDownload = async (key: string, path: string, fallbackName: string, label: string) => {
    setDownloadingKey(key);
    try {
      const { blob, filename } = await apiFetchBlob(path);
      downloadBlob(blob, filename ?? fallbackName);
      setDownloadedKeys((prev) => ({ ...prev, [key]: true }));
      notify('success', `${label} downloaded.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : `Could not download ${label}.`);
    } finally {
      setDownloadingKey(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Status / RTGS Notices */}
      {!eftUnlocked && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
          <Lock className="h-4 w-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
          <div>
            <span className="font-semibold">Bank EFT exports are locked until approval.</span>{' '}
            Approve this payroll run to unlock corporate bank disbursement files. You can still download the KRA P10 and statutory pack below for pre-approval review.
          </div>
        </div>
      )}

      {eftUnlocked && summary.rtgsCount > 0 && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
          <TriangleAlert className="h-4 w-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
          <div>
            <span className="font-semibold">
              {summary.rtgsCount} payment{summary.rtgsCount === 1 ? '' : 's'} flagged for RTGS.
            </span>{' '}
            Individual net transfers at or above{' '}
            <span className="font-mono tabular-nums">{fmtKes(rtgsThresholdCents)}</span> are automatically marked for RTGS inside exported bank CSVs.
          </div>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-3 items-start">
        {/* Main Column: Statutory Packs + Bank EFT Templates */}
        <div className="lg:col-span-2 space-y-5">
          {/* Statutory Filing Packs */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Statutory Filing Bundles
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Formula-safe CSV schedules packaged with control totals for Kenya statutory portals.
              </p>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {/* Full Statutory Pack */}
              <div className="p-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-2">
                  <div className="flex items-center gap-2">
                    <Archive className="h-4 w-4 text-[#1B6E1B] dark:text-[#4ade80] shrink-0" />
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Complete Statutory Compliance Pack
                    </h4>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    One ZIP containing every monthly return file for {run.runNumber}:
                  </p>
                  <ul className="grid gap-1 sm:grid-cols-2 text-xs text-slate-600 dark:text-slate-300">
                    <li>· KRA iTax P10 Sheet B &amp; Sheet M</li>
                    <li>· NSSF e-Portal SF24 CSV</li>
                    <li>· SHA / SHIF Employer Portal CSV</li>
                    <li>
                      ·{' '}
                      {summary.hasRbaFile
                        ? `RBA Tier II CSV (${summary.rbaTier2Count} routed)`
                        : 'RBA Tier II CSV (not needed)'}
                    </li>
                    <li>· HELB, Sacco &amp; Loan Schedule CSV</li>
                    <li>· Control Totals Manifest (.txt)</li>
                  </ul>
                  {summary.hasRbaFile && settings?.rbaSchemeName && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      RBA Fund: {settings.rbaSchemeName}
                      {settings.rbaSchemeRegNumber ? (
                        <>
                          {' '}
                          · Reg <span className="font-mono">{settings.rbaSchemeRegNumber}</span>
                        </>
                      ) : null}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={downloadingKey === 'statutory-pack'}
                  onClick={() =>
                    void handleDownload(
                      'statutory-pack',
                      `/v1/payroll/runs/${run.id}/exports/statutory-pack`,
                      `STATUTORY_PACK_${run.runNumber}.zip`,
                      'Statutory Compliance Pack'
                    )
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
                >
                  {downloadingKey === 'statutory-pack' ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Downloading…
                    </>
                  ) : (
                    <>
                      <Download className="h-3.5 w-3.5" /> Download ZIP
                    </>
                  )}
                </button>
              </div>

              {/* Standalone KRA P10 Bundle */}
              <div className="p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <FileSpreadsheet className="h-4 w-4 text-slate-500 dark:text-slate-400 shrink-0" />
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      KRA iTax P10 Macro Bundle
                    </h4>
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Headerless Sheet B (19 cols), Sheet M (6 cols), and control totals for direct Excel macro import.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={downloadingKey === 'kra-p10'}
                  onClick={() =>
                    void handleDownload(
                      'kra-p10',
                      `/v1/payroll/runs/${run.id}/exports/kra-p10-bundle`,
                      `KRA_P10_BUNDLE_${run.runNumber}.zip`,
                      'KRA iTax P10 Bundle'
                    )
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
                >
                  {downloadingKey === 'kra-p10' ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Downloading…
                    </>
                  ) : (
                    <>
                      <Download className="h-3.5 w-3.5" /> Download P10 ZIP
                    </>
                  )}
                </button>
              </div>

              {/* Annual P9A & Payslips Quick Link */}
              <div className="px-5 py-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between bg-slate-50/50 dark:bg-slate-950/30">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-slate-500 dark:text-slate-400 shrink-0" />
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Payslip PDFs &amp; Annual KRA Form P9A
                    </h4>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono tabular-nums">
                      {summary.generatedPayslips} / {entries.length}
                    </span>{' '}
                    payslips generated for this run. Download individual PDFs from the Staff Lines tab.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenP9a}
                  className="text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap shrink-0 text-left sm:text-right"
                >
                  Open KRA P9A Cards
                </button>
              </div>
            </div>
          </section>

          {/* Bank Disbursement EFT / RTGS Files */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Bank EFT / RTGS Disbursement Files
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {summary.bankCount} bank transfer{summary.bankCount === 1 ? '' : 's'} ({fmtKes(summary.bankNetCents)})
                  {summary.mpesaCount > 0 ? (
                    <>
                      {' '}
                      · {summary.mpesaCount} M-Pesa ({fmtKes(summary.mpesaNetCents)})
                    </>
                  ) : null}
                  {' '}· Includes separate and combined Bank+Branch code columns
                </p>
              </div>
              {!eftUnlocked && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  <Lock className="h-3.5 w-3.5" /> Approval required
                </span>
              )}
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {EFT_OPTIONS.map((opt) => {
                const key = `eft-${opt.template}`;
                const isDefault =
                  Boolean(settings?.defaultBankCode) &&
                  opt.bankCodes.includes(settings?.defaultBankCode ?? '');
                const isBusy = downloadingKey === key;
                const isDone = Boolean(downloadedKeys[key]);

                return (
                  <div
                    key={opt.template}
                    className="px-5 py-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <Building2 className="h-4 w-4 text-slate-400 shrink-0" />
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {opt.label}
                        </span>
                        {isDefault && (
                          <span className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                            · School default
                          </span>
                        )}
                        {isDone && (
                          <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                            <CheckCircle2 className="h-3.5 w-3.5 text-[#1B6E1B] dark:text-[#4ade80]" />
                            Downloaded
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 pl-6 text-xs text-slate-500 dark:text-slate-400">
                        {opt.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!eftUnlocked || isBusy}
                      onClick={() =>
                        void handleDownload(
                          key,
                          `/v1/payroll/runs/${run.id}/exports/eft?template=${opt.template}`,
                          `${opt.filenamePrefix}_${run.runNumber}.csv`,
                          opt.label
                        )
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                    >
                      {isBusy ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Downloading…
                        </>
                      ) : (
                        <>
                          <Download className="h-3.5 w-3.5" /> CSV
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Side Column: Control Totals */}
        <aside className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Export Control Totals
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Verify against portal totals after uploading.
            </p>
          </div>
          <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {[
              { label: 'Net Salaries (Bank + M-Pesa)', value: run.totalNetCents, highlight: true },
              { label: 'KRA PAYE (GL 2120)', value: run.totalPayeCents },
              {
                label: 'Housing Levy 3% (GL 2125)',
                value: run.totalAhlEmployeeCents + run.totalAhlEmployerCents,
              },
              { label: 'NSSF Remitted (GL 2130)', value: summary.nssfRemittedCents },
              { label: 'RBA Pension Fund (GL 2140)', value: summary.rbaTotalCents },
              { label: 'SHA / SHIF (GL 2135)', value: run.totalShifCents },
              { label: 'NITA Levy (GL 2145)', value: run.totalNitaCents },
              { label: 'HELB, Sacco & Loans (GL 2150)', value: summary.thirdPartyTotalCents },
            ].map((row) => (
              <div key={row.label} className="px-5 py-3 flex items-center justify-between gap-3">
                <dt className="text-slate-600 dark:text-slate-400">{row.label}</dt>
                <dd
                  className={`font-mono tabular-nums text-right font-semibold whitespace-nowrap ${
                    row.highlight
                      ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                      : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {fmtKes(row.value)}
                </dd>
              </div>
            ))}
          </dl>
        </aside>
      </div>
    </div>
  );
}
