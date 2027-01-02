import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Loader2, ShieldAlert } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo.tsx';

interface PublicLpoVerificationResponse {
  verified: boolean;
  lpo: {
    lpoNumber: string;
    schoolName: string;
    vendorName: string;
    vendorKraPin: string;
    voteheadCode: string;
    subtotalCents: number;
    vatCents: number;
    totalCents: number;
    status: string;
    approvedAt: string | null;
    expectedDeliveryDate: string;
    verificationHash: string;
    lineCount: number;
  } | null;
}

function fmtKes(cents: number): string {
  return `KES ${(cents / 100).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function VerifyLpoPage({ verificationHash }: { verificationHash: string }) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PublicLpoVerificationResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const hash = verificationHash.trim();
    if (!hash) {
      setError('No LPO verification code was provided.');
      setLoading(false);
      return;
    }

    fetch(`/api/v1/public/verify-lpo/${encodeURIComponent(hash)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as
          | PublicLpoVerificationResponse
          | { error?: { message?: string }; message?: string }
          | null;
        if (!res.ok) {
          const msg =
            (body && 'error' in body && body.error?.message) ||
            (body && 'message' in body && body.message) ||
            'No approved Local Purchase Order matched this verification hash.';
          throw new Error(msg);
        }
        return body as PublicLpoVerificationResponse;
      })
      .then((payload) => {
        if (active) {
          setData(payload);
          setError(payload.verified ? null : 'No approved LPO matched this verification code.');
        }
      })
      .catch((err) => {
        if (active) {
          setData(null);
          setError(err instanceof Error ? err.message : 'Unable to verify Local Purchase Order.');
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
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="bg-[#228B22] px-6 py-5 flex items-center justify-between gap-4 text-white">
          <BrandLogo tone="light" />
          <span className="text-[11px] font-mono uppercase tracking-wider bg-white/15 px-2.5 py-1 rounded-md whitespace-nowrap shrink-0">
            LPO Verification
          </span>
        </div>

        <div className="p-6 space-y-5">
          {loading ? (
            <div className="py-10 flex flex-col items-center gap-3 text-slate-500">
              <Loader2 className="w-7 h-7 animate-spin text-[#228B22]" />
              <p className="text-sm font-medium">Checking Local Purchase Order signature...</p>
            </div>
          ) : data?.verified && data.lpo ? (
            <>
              <div className="flex items-start gap-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-4">
                <CheckCircle2 className="w-6 h-6 text-[#1B6E1B] dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <h1 className="text-base font-display font-bold text-[#14532d] dark:text-emerald-300">
                    Authentic Approved LPO
                  </h1>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    This SHA-256 verification code matches an approved Local Purchase Order issued by{' '}
                    <strong>{data.lpo.schoolName}</strong>.
                  </p>
                </div>
              </div>

              <dl className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40">
                {[
                  ['LPO Number', data.lpo.lpoNumber],
                  ['Issuing School', data.lpo.schoolName],
                  ['Supplier / Vendor', data.lpo.vendorName],
                  ['Vendor KRA PIN', data.lpo.vendorKraPin],
                  ['Votehead', data.lpo.voteheadCode],
                  ['Status', data.lpo.status.replace(/_/g, ' ')],
                  ['Line Items', String(data.lpo.lineCount)],
                  ['Total Value (Incl. VAT)', fmtKes(data.lpo.totalCents)],
                  ['Expected Delivery', data.lpo.expectedDeliveryDate],
                  [
                    'Approved Date',
                    data.lpo.approvedAt
                      ? new Date(data.lpo.approvedAt).toLocaleDateString('en-KE', {
                          year: 'numeric',
                          month: 'long',
                          day: 'numeric',
                        })
                      : '—',
                  ],
                  ['SHA-256 Hash', data.lpo.verificationHash],
                ].map(([label, value]) => (
                  <div key={label} className="px-4 py-3 flex items-start justify-between gap-4 text-xs">
                    <dt className="text-slate-500 dark:text-slate-400 font-medium shrink-0">{label}</dt>
                    <dd
                      className={`font-semibold text-right min-w-0 ${
                        label === 'SHA-256 Hash'
                          ? 'font-mono break-all text-[11px]'
                          : ['LPO Number', 'Vendor KRA PIN', 'Total Value (Incl. VAT)', 'Line Items'].includes(label)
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
          ) : (
            <div className="flex items-start gap-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 p-4">
              <ShieldAlert className="w-6 h-6 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <h1 className="text-base font-display font-bold text-rose-800 dark:text-rose-300">
                  LPO Not Verified
                </h1>
                <p className="text-xs text-slate-700 dark:text-slate-300 mt-1">{error}</p>
                <p className="text-[11px] font-mono text-slate-500 mt-2 break-all">
                  Hash checked: {verificationHash}
                </p>
              </div>
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <a
              href="/login"
              className="inline-flex items-center gap-1.5 font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]/50 rounded"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Darasa360° Portal
            </a>
            <span>Public supplier authenticity check</span>
          </div>
        </div>
      </div>
    </div>
  );
}
