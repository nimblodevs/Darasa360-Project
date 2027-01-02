import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Loader2, ShieldAlert, ShieldX } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo.tsx';

interface PublicPayslipVerification {
  status: 'VALID' | 'REVOKED';
  verificationHash: string;
  schoolName: string;
  staffName: string;
  staffNumber: string;
  period: string;
  runNumber: string;
  issuedAt: string | null;
}

export function VerifyPayslipPage({ verificationHash }: { verificationHash: string }) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PublicPayslipVerification | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const hash = verificationHash.trim();
    if (!hash) {
      setError('No verification code was provided.');
      setLoading(false);
      return;
    }

    fetch(`/api/v1/public/verify-payslip/${encodeURIComponent(hash)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as
          | PublicPayslipVerification
          | { error?: { message?: string }; message?: string }
          | null;
        if (!res.ok) {
          const msg =
            (body && 'error' in body && body.error?.message) ||
            (body && 'message' in body && body.message) ||
            'No official payslip matched this verification code.';
          throw new Error(msg);
        }
        return body as PublicPayslipVerification;
      })
      .then((payload) => {
        if (active) {
          setData(payload);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setData(null);
          setError(err instanceof Error ? err.message : 'Unable to verify payslip.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [verificationHash]);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
        <div className="bg-[#228B22] px-6 py-5 flex items-center justify-between gap-4 text-white">
          <BrandLogo tone="light" />
          <span className="text-[11px] font-mono uppercase tracking-wider bg-white/15 px-2.5 py-1 rounded-md whitespace-nowrap shrink-0">
            Official Verification
          </span>
        </div>

        <div className="p-6 space-y-5">
          {loading ? (
            <div className="py-10 flex flex-col items-center gap-3 text-slate-500">
              <Loader2 className="w-7 h-7 animate-spin text-[#228B22]" />
              <p className="text-sm font-medium">Verifying payslip authenticity...</p>
            </div>
          ) : data && data.status === 'VALID' ? (
            <>
              <div className="flex items-start gap-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-4">
                <CheckCircle2 className="w-6 h-6 text-[#1B6E1B] dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <h1 className="text-base font-display font-bold text-[#14532d] dark:text-emerald-300">
                    Authentic Official Payslip
                  </h1>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    This verification code matches a paid payroll record issued by{' '}
                    <strong>{data.schoolName}</strong>. No salary or bank details are exposed publicly.
                  </p>
                </div>
              </div>

              <dl className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40">
                {[
                  ['School', data.schoolName],
                  ['Employee', data.staffName],
                  ['Staff Number', data.staffNumber],
                  ['Pay Period', data.period],
                  ['Payroll Run', data.runNumber],
                  [
                    'Issued Date',
                    data.issuedAt
                      ? new Date(data.issuedAt).toLocaleDateString(undefined, {
                          year: 'numeric',
                          month: 'long',
                          day: 'numeric',
                        })
                      : '—',
                  ],
                  ['Verification Code', data.verificationHash],
                ].map(([label, value]) => (
                  <div key={label} className="px-4 py-3 flex items-start justify-between gap-4 text-xs">
                    <dt className="text-slate-500 dark:text-slate-400 font-medium shrink-0">{label}</dt>
                    <dd
                      className={`font-semibold text-right min-w-0 ${
                        label === 'Verification Code'
                          ? 'font-mono break-all'
                          : label === 'Staff Number' || label === 'Payroll Run'
                            ? 'font-mono tabular-nums'
                            : ''
                      }`}
                    >
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </>
          ) : data && data.status === 'REVOKED' ? (
            <div className="flex items-start gap-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 p-4">
              <ShieldX className="w-6 h-6 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <h1 className="text-base font-display font-bold text-amber-900 dark:text-amber-300">
                  Payslip Revoked / Superseded
                </h1>
                <p className="text-xs text-slate-700 dark:text-slate-300 mt-1">
                  This payslip for <strong>{data.staffName}</strong> ({data.period}) was revoked due to a voided run or returned/reissued transfer. Request the latest copy from HR.
                </p>
                <p className="text-[11px] font-mono text-slate-500 mt-2 break-all">
                  Code checked: {verificationHash}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 p-4">
              <ShieldAlert className="w-6 h-6 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <h1 className="text-base font-display font-bold text-rose-800 dark:text-rose-300">
                  Verification Failed
                </h1>
                <p className="text-xs text-slate-700 dark:text-slate-300 mt-1">{error}</p>
                <p className="text-[11px] font-mono text-slate-500 mt-2 break-all">
                  Code checked: {verificationHash}
                </p>
              </div>
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <a href="/login" className="inline-flex items-center gap-1.5 font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline">
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Darasa360° Portal
            </a>
            <span>Read-only authenticity summary</span>
          </div>
        </div>
      </div>
    </div>
  );
}
