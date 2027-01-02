import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Download,
  FileSpreadsheet,
  FileText,
  Receipt,
  RefreshCw,
} from 'lucide-react';
import { AppShell } from '../components/AppShell.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { LoadingState, TableSkeletonRows } from '../components/LoadingState.tsx';
import { PAGE_HEADER_SECONDARY_BTN, PageHeader } from '../components/PageHeader.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch, apiFetchBlob, downloadBlob } from '../lib/api.ts';

interface MyPayslipRow {
  entryId: string;
  runId: string;
  runNumber: string;
  periodYear: number;
  periodMonth: number;
  grossPayCents: number;
  totalDeductionsCents: number;
  netPayCents: number;
  disbursementStatus: string;
  payslipStatus: string;
  payslipGeneratedAt: string | null;
  verificationHash: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function fmtKes(cents: number): string {
  return `KES ${(cents / 100).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function MyPayslipsPage() {
  const { notify } = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [payslips, setPayslips] = useState<MyPayslipRow[]>([]);
  const [p9Years, setP9Years] = useState<number[]>([]);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [slips, years] = await Promise.all([
        apiFetch<MyPayslipRow[]>('/v1/payroll/me/payslips'),
        apiFetch<number[]>('/v1/payroll/me/p9a-years'),
      ]);
      setPayslips(slips);
      setP9Years(years);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load your payslips.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleDownloadPayslip = async (entryId: string, label: string) => {
    setDownloadingId(entryId);
    try {
      const { blob, filename } = await apiFetchBlob(`/v1/payroll/entries/${entryId}/payslip-pdf`);
      downloadBlob(blob, filename ?? `Payslip_${label}.pdf`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not download payslip.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadP9 = async (year: number) => {
    setDownloadingId(`p9-${year}`);
    try {
      const { blob, filename } = await apiFetchBlob(`/v1/payroll/me/p9a/${year}/pdf`);
      downloadBlob(blob, filename ?? `KRA_P9A_${year}.pdf`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not download Form P9A.');
    } finally {
      setDownloadingId(null);
    }
  };

  const latestSlip = payslips[0] ?? null;

  return (
    <AppShell title="My Payslips & P9A" breadcrumb="My Payslips">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        <PageHeader
          title="My Payslips & P9A"
          subtitle="Secure self-service access to your verified monthly payslips and annual KRA Form P9A tax deduction cards."
          icon={Receipt}
          actions={
            <button
              type="button"
              onClick={() => void loadData()}
              title="Refresh payslips"
              aria-label="Refresh payslips"
              className={PAGE_HEADER_SECONDARY_BTN}
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          }
          footer={
            <InfoCardStrip
              embedded
              loading={loading}
              items={[
                {
                  label: 'Latest Net Pay',
                  value: latestSlip ? fmtKes(latestSlip.netPayCents) : '—',
                  tone: latestSlip ? 'positive' : 'default',
                },
                {
                  label: 'Latest Period',
                  value: latestSlip
                    ? `${MONTHS[latestSlip.periodMonth - 1] ?? latestSlip.periodMonth} ${latestSlip.periodYear}`
                    : '—',
                  valueVariant: 'text',
                },
                {
                  label: 'Payslips Available',
                  value: payslips.length,
                },
                {
                  label: 'Form P9A Tax Years',
                  value: p9Years.length,
                },
              ]}
            />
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

        {/* Annual KRA P9A Tax Cards */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center gap-2 mb-3">
            <FileSpreadsheet className="h-4 w-4 text-[#1B6E1B] dark:text-[#4ade80]" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Annual KRA Form P9A Tax Deduction Cards
            </h2>
          </div>
          {loading ? (
            <LoadingState variant="inline" label="Loading tax years…" />
          ) : p9Years.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No tax years are available yet. Form P9A appears once at least one payroll run linked to your staff profile is marked paid.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2.5">
              {p9Years.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  disabled={downloadingId === `p9-${yr}`}
                  onClick={() => void handleDownloadP9(yr)}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:border-[#228B22] disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Download className="h-3.5 w-3.5 text-[#1B6E1B] dark:text-[#4ade80]" />
                  {downloadingId === `p9-${yr}` ? 'Downloading…' : `${yr} Form P9A (PDF)`}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Monthly Payslips */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
            <FileText className="h-4 w-4 text-[#1B6E1B] dark:text-[#4ade80]" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Monthly Payslips
            </h2>
          </div>
          {loading ? (
            <div className="overflow-x-auto">
              <table className="w-full">
                <tbody>
                  <TableSkeletonRows
                    rows={4}
                    columns={[
                      { key: 'period' },
                      { key: 'run' },
                      { key: 'gross', align: 'right' },
                      { key: 'ded', align: 'right' },
                      { key: 'net', align: 'right' },
                      { key: 'hash' },
                      { key: 'pdf', align: 'right' },
                    ]}
                  />
                </tbody>
              </table>
            </div>
          ) : payslips.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-1.5">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No payslips available yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Payslips appear here once your user account is linked to an active staff profile and a payroll run has been paid.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-5 py-3 font-semibold whitespace-nowrap">Period</th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Run #</th>
                    <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Gross Pay</th>
                    <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Deductions</th>
                    <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Net Pay</th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Verification</th>
                    <th className="px-5 py-3 font-semibold text-right whitespace-nowrap">PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {payslips.map((p) => {
                    const label = `${MONTHS[p.periodMonth - 1] ?? p.periodMonth}_${p.periodYear}`;
                    return (
                      <tr
                        key={p.entryId}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="px-5 py-3 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {MONTHS[p.periodMonth - 1] ?? p.periodMonth} {p.periodYear}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {p.runNumber}
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-right whitespace-nowrap">
                          {fmtKes(p.grossPayCents)}
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {fmtKes(p.totalDeductionsCents)}
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-right font-semibold text-[#1B6E1B] dark:text-[#4ade80] whitespace-nowrap">
                          {fmtKes(p.netPayCents)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <a
                            href={`/verify-payslip/${encodeURIComponent(p.verificationHash)}`}
                            className="font-mono text-[11px] text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                          >
                            {p.verificationHash.slice(0, 12)}…
                          </a>
                        </td>
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={downloadingId === p.entryId}
                            onClick={() => void handleDownloadPayslip(p.entryId, label)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
                          >
                            <Download className="h-3 w-3" />
                            {downloadingId === p.entryId ? 'Downloading…' : 'PDF'}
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
    </AppShell>
  );
}
