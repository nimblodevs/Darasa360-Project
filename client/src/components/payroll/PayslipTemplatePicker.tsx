import React, { useEffect, useState } from 'react';
import { Check, Download, Eye, Loader2, X } from 'lucide-react';
import { apiFetch, apiFetchBlob, downloadBlob } from '../../lib/api.ts';
import { useToast } from '../ToastProvider.tsx';

export type PayslipTemplateKey =
  | 'EXECUTIVE_GRID'
  | 'CLASSIC_STATEMENT'
  | 'COMPACT_SLIP'
  | 'MODERN_SPLIT'
  | 'FORMAL_VOUCHER';

interface TemplateMeta {
  key: PayslipTemplateKey;
  name: string;
  tagline: string;
  bestFor: string;
}

const TEMPLATES: TemplateMeta[] = [
  {
    key: 'EXECUTIVE_GRID',
    name: 'Executive Grid',
    tagline: 'Employee details, Earnings (incl. Taxable Pay), Deductions (incl. PAYE) & Net Pay',
    bestFor: 'Digital statements',
  },
  {
    key: 'CLASSIC_STATEMENT',
    name: 'Classic Statement',
    tagline: 'Centered institutional header with single-column sequential ledger',
    bestFor: 'B&W office print',
  },
  {
    key: 'COMPACT_SLIP',
    name: 'Compact Slip',
    tagline: 'Narrow continuous-style column with dashed rules & right QR',
    bestFor: 'Low-ink / quick view',
  },
  {
    key: 'MODERN_SPLIT',
    name: 'Modern Split',
    tagline: 'Airy minimalist split masthead with hairline ledger & waterfall',
    bestFor: 'Minimalist digital',
  },
  {
    key: 'FORMAL_VOUCHER',
    name: 'Formal Voucher',
    tagline: 'Double-bordered voucher frame with dual signature blocks',
    bestFor: 'Signed archive copies',
  },
];

function MiniWireframe({ templateKey }: { templateKey: PayslipTemplateKey }) {
  if (templateKey === 'CLASSIC_STATEMENT') {
    return (
      <div className="h-32 w-full rounded-md bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2.5 flex flex-col gap-1.5">
        <div className="mx-auto h-1.5 w-16 rounded-sm bg-slate-700 dark:bg-slate-300" />
        <div className="mx-auto h-1 w-12 rounded-sm bg-slate-300 dark:bg-slate-600" />
        <div className="h-px bg-slate-400 dark:bg-slate-600" />
        <div className="mx-auto h-1 w-10 rounded-sm bg-slate-600 dark:bg-slate-400" />
        <div className="h-px bg-slate-400 dark:bg-slate-600" />
        <div className="space-y-1 pt-0.5">
          <div className="h-1 w-14 bg-slate-400 dark:bg-slate-500 rounded-sm" />
          <div className="flex justify-between"><div className="h-1 w-12 bg-slate-200 dark:bg-slate-700" /><div className="h-1 w-7 bg-slate-300 dark:bg-slate-600" /></div>
          <div className="flex justify-between"><div className="h-1 w-10 bg-slate-200 dark:bg-slate-700" /><div className="h-1 w-7 bg-slate-300 dark:bg-slate-600" /></div>
          <div className="flex justify-end"><div className="h-px w-8 bg-slate-500" /></div>
          <div className="flex justify-between"><div className="h-1 w-11 bg-slate-200 dark:bg-slate-700" /><div className="h-1 w-7 bg-slate-300 dark:bg-slate-600" /></div>
          <div className="flex justify-between"><div className="h-1 w-9 bg-slate-600 dark:bg-slate-300" /><div className="h-1 w-8 bg-slate-700 dark:bg-slate-200" /></div>
        </div>
        <div className="mt-auto pt-1 border-t border-slate-400 dark:border-slate-600 flex justify-between items-center">
          <div className="h-1 w-8 bg-slate-300 dark:bg-slate-600" />
          <div className="h-3.5 w-3.5 bg-slate-200 dark:bg-slate-700" />
        </div>
      </div>
    );
  }
  if (templateKey === 'COMPACT_SLIP') {
    return (
      <div className="h-32 w-full rounded-md bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2.5 flex gap-2">
        <div className="w-[62%] flex flex-col gap-1 pr-1.5 border-r border-dashed border-slate-300 dark:border-slate-700">
          <div className="mx-auto h-3.5 w-3.5 rounded-sm bg-[#1B6E1B]/85" />
          <div className="h-1.5 w-14 bg-slate-700 dark:bg-slate-300 rounded-sm" />
          <div className="h-px border-t border-dashed border-slate-400 my-0.5" />
          <div className="flex justify-between"><div className="h-1 w-7 bg-slate-300 dark:bg-slate-600" /><div className="h-1 w-8 bg-slate-500 dark:bg-slate-400" /></div>
          <div className="flex justify-between"><div className="h-1 w-8 bg-slate-300 dark:bg-slate-600" /><div className="h-1 w-6 bg-slate-500 dark:bg-slate-400" /></div>
          <div className="h-px border-t border-dashed border-slate-400 my-0.5" />
          <div className="flex justify-between"><div className="h-1 w-9 bg-slate-300 dark:bg-slate-600" /><div className="h-1 w-5 bg-slate-500 dark:bg-slate-400" /></div>
          <div className="flex justify-between"><div className="h-1 w-7 bg-slate-300 dark:bg-slate-600" /><div className="h-1 w-6 bg-slate-500 dark:bg-slate-400" /></div>
          <div className="h-px border-t border-dashed border-slate-500 my-0.5" />
          <div className="flex justify-between"><div className="h-1.5 w-7 bg-slate-800 dark:bg-slate-200" /><div className="h-1.5 w-6 bg-slate-800 dark:bg-slate-200" /></div>
          <div className="mt-auto h-1 w-10 bg-slate-300 dark:bg-slate-600" />
        </div>
        <div className="flex-1 flex flex-col items-start pt-2 gap-1.5">
          <div className="h-7 w-7 bg-slate-200 dark:bg-slate-700 rounded-sm" />
          <div className="h-1 w-8 bg-[#1B6E1B]/70 rounded-sm" />
          <div className="h-1 w-10 bg-slate-200 dark:bg-slate-700 rounded-sm" />
        </div>
      </div>
    );
  }
  if (templateKey === 'MODERN_SPLIT') {
    return (
      <div className="h-32 w-full rounded-md bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2.5 flex flex-col gap-1.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <div className="h-4 w-4 rounded-sm bg-slate-900 dark:bg-slate-200" />
            <div className="space-y-1">
              <div className="h-1.5 w-12 bg-slate-800 dark:bg-slate-200 rounded-sm" />
              <div className="h-1 w-9 bg-slate-300 dark:bg-slate-600 rounded-sm" />
            </div>
          </div>
          <div className="text-right space-y-1">
            <div className="ml-auto h-1 w-6 bg-slate-300 dark:bg-slate-600" />
            <div className="h-2 w-12 bg-[#1B6E1B] rounded-sm" />
          </div>
        </div>
        <div className="h-px bg-slate-800 dark:bg-slate-300 mt-0.5" />
        <div className="grid grid-cols-4 gap-1 py-0.5">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-1.5 rounded-sm bg-slate-200 dark:bg-slate-700" />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2.5 pt-0.5">
          <div className="space-y-1">
            <div className="h-px bg-slate-700 dark:bg-slate-400" />
            <div className="h-1 w-full bg-slate-100 dark:bg-slate-800" />
            <div className="h-1 w-full bg-slate-100 dark:bg-slate-800" />
          </div>
          <div className="space-y-1">
            <div className="h-px bg-slate-700 dark:bg-slate-400" />
            <div className="h-1 w-full bg-slate-100 dark:bg-slate-800" />
            <div className="h-1 w-full bg-slate-100 dark:bg-slate-800" />
          </div>
        </div>
        <div className="h-3 rounded-sm bg-slate-100 dark:bg-slate-800/80" />
        <div className="mt-auto flex justify-between items-center">
          <div className="h-px w-10 bg-slate-400" />
          <div className="h-3.5 w-3.5 bg-slate-200 dark:bg-slate-700" />
        </div>
      </div>
    );
  }
  if (templateKey === 'FORMAL_VOUCHER') {
    return (
      <div className="h-32 w-full rounded-md bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-1.5">
        <div className="h-full w-full border border-slate-500 dark:border-slate-500 p-1.5 flex flex-col gap-1">
          <div className="flex justify-between gap-1">
            <div className="flex items-center gap-1">
              <div className="h-4 w-4 bg-[#1B6E1B]" />
              <div className="h-1.5 w-11 bg-slate-700 dark:bg-slate-300" />
            </div>
            <div className="h-4 w-12 border border-slate-500 bg-[#1B6E1B]/10" />
          </div>
          <div className="h-4 border border-slate-400 dark:border-slate-600 grid grid-cols-2">
            <div className="border-r border-slate-300 dark:border-slate-700" />
          </div>
          <div className="flex-1 border border-slate-400 dark:border-slate-600 grid grid-cols-[2fr_1fr_1fr]">
            <div className="border-r border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/50" />
            <div className="border-r border-slate-300 dark:border-slate-700" />
            <div />
          </div>
          <div className="h-3 border border-[#1B6E1B] bg-[#1B6E1B]/10" />
          <div className="flex justify-between items-end pt-0.5">
            <div className="h-px w-8 bg-slate-500" />
            <div className="h-px w-8 bg-slate-500" />
            <div className="h-3 w-3 bg-slate-200 dark:bg-slate-700" />
          </div>
        </div>
      </div>
    );
  }
  // EXECUTIVE_GRID default (stacked Earnings+Taxable -> Deductions+PAYE -> Net Pay -> Footer)
  return (
    <div className="h-32 w-full rounded-md bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
      <div className="h-1.5 bg-[#1B6E1B]" />
      <div className="p-2 flex-1 flex flex-col gap-1">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <div className="h-3.5 w-3.5 bg-[#1B6E1B]" />
            <div className="h-1.5 w-12 bg-slate-800 dark:bg-slate-200 rounded-sm" />
          </div>
          <div className="h-1.5 w-8 bg-[#1B6E1B]/80 rounded-sm" />
        </div>
        <div className="h-4 rounded-[2px] border border-slate-200 dark:border-slate-700 grid grid-cols-2">
          <div className="border-r border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50" />
          <div className="bg-slate-50/70 dark:bg-slate-900/50" />
        </div>
        <div className="h-6 rounded-[2px] border border-slate-200 dark:border-slate-700 border-t-[#1B6E1B] flex flex-col justify-end overflow-hidden">
          <div className="h-2.5 border-t border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900/60" />
        </div>
        <div className="h-6 rounded-[2px] border border-slate-200 dark:border-slate-700 border-t-red-600/80 flex flex-col justify-end overflow-hidden">
          <div className="h-2.5 border-t border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900/60" />
        </div>
        <div className="h-3 rounded-[2px] bg-[#1B6E1B]/12 border border-[#1B6E1B]/35" />
        <div className="mt-auto flex justify-between items-center pt-0.5">
          <div className="h-px w-10 bg-slate-400" />
          <div className="h-2.5 w-2.5 bg-slate-200 dark:bg-slate-700" />
        </div>
      </div>
    </div>
  );
}

interface PayslipTemplatePickerProps {
  value: PayslipTemplateKey;
  disabled?: boolean;
  runs: Array<{ id: string; status: string; periodYear: number; periodMonth: number }>;
  onChange: (next: PayslipTemplateKey) => void;
}

export function PayslipTemplatePicker({
  value,
  disabled = false,
  runs,
  onChange,
}: PayslipTemplatePickerProps) {
  const { notify } = useToast();
  const [previewKey, setPreviewKey] = useState<PayslipTemplateKey | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);
  const [loadingPreview, setLoadingPreview] = useState<PayslipTemplateKey | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handlePreview = async (templateKey: PayslipTemplateKey) => {
    const paidRun =
      runs.find((r) => r.status === 'PAID') ??
      runs[0];
    if (!paidRun) {
      notify('error', 'Create at least one payroll run to preview a payslip PDF.');
      return;
    }
    setLoadingPreview(templateKey);
    try {
      const detail = await apiFetch<{ entries: Array<{ id: string; payslipStatus: string }> }>(
        `/v1/payroll/runs/${paidRun.id}`
      );
      const entry =
        detail.entries.find((e) => e.payslipStatus === 'GENERATED') ??
        detail.entries[0];
      if (!entry) {
        notify('error', 'This payroll run has no staff entries to preview.');
        return;
      }
      const { blob } = await apiFetchBlob(
        `/v1/payroll/entries/${entry.id}/payslip-pdf?template=${templateKey}`
      );
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      const url = URL.createObjectURL(blob);
      setPreviewBlob(blob);
      setPreviewUrl(url);
      setPreviewKey(templateKey);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to generate payslip preview.');
    } finally {
      setLoadingPreview(null);
    }
  };

  const activeMeta = TEMPLATES.find((t) => t.key === previewKey);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {TEMPLATES.map((tpl) => {
          const selected = value === tpl.key;
          return (
            <div
              key={tpl.key}
              className={`rounded-lg border p-3 flex flex-col gap-2.5 transition-colors ${
                selected
                  ? 'border-[#228B22] bg-[#228B22]/[0.04] dark:bg-[#228B22]/10'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <button
                type="button"
                disabled={disabled}
                onClick={() => onChange(tpl.key)}
                className="text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22] rounded-md disabled:cursor-default"
              >
                <MiniWireframe templateKey={tpl.key} />
                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {tpl.name}
                  </span>
                  {selected && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1B6E1B] dark:text-[#4ade80]">
                      <Check className="h-3 w-3" aria-hidden="true" />
                      Selected
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  {tpl.tagline}
                </p>
              </button>
              <div className="mt-auto pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                  {tpl.bestFor}
                </span>
                <button
                  type="button"
                  disabled={loadingPreview === tpl.key}
                  onClick={() => void handlePreview(tpl.key)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  {loadingPreview === tpl.key ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <Eye className="h-3 w-3" aria-hidden="true" />
                  )}
                  Preview
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Inline PDF Preview Modal (iframe-safe, zero window.open) */}
      {previewKey && previewUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${activeMeta?.name ?? 'Payslip'}`}
        >
          <div className="w-full max-w-4xl h-[86vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {activeMeta?.name} — Sample Payslip Preview
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {activeMeta?.tagline}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {!disabled && value !== previewKey && (
                  <button
                    type="button"
                    onClick={() => {
                      onChange(previewKey);
                      setPreviewKey(null);
                    }}
                    className="rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap"
                  >
                    Use This Template
                  </button>
                )}
                {previewBlob && (
                  <button
                    type="button"
                    onClick={() => downloadBlob(previewBlob, `sample_payslip_${previewKey.toLowerCase()}.pdf`)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewKey(null)}
                  aria-label="Close preview"
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
            <iframe
              title={`${activeMeta?.name ?? 'Payslip'} PDF preview`}
              src={previewUrl}
              className="flex-1 w-full bg-slate-100 dark:bg-slate-950"
            />
          </div>
        </div>
      )}
    </div>
  );
}
