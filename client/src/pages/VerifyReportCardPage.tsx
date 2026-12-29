import React, { useEffect, useState } from 'react';
import { CheckCircle2, ShieldAlert, Loader2, ArrowLeft } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo.tsx';

interface PublicReportVerification {
  verified: true;
  verificationHash: string;
  schoolName: string;
  studentName: string;
  admissionNumber: string;
  examCycle: string;
  term: string;
  overallGrade: string;
  publishedDate: string | null;
}

export function VerifyReportCardPage({ verificationHash }: { verificationHash: string }) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PublicReportVerification | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const hash = verificationHash.trim();
    if (!hash) {
      setError('No verification code was provided.');
      setLoading(false);
      return;
    }

    fetch(`/api/v1/public/verify-report/${encodeURIComponent(hash)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as
          | PublicReportVerification
          | { error?: { message?: string }; message?: string }
          | null;
        if (!res.ok) {
          const msg =
            (body && 'error' in body && body.error?.message) ||
            (body && 'message' in body && body.message) ||
            'No published official report card matched this verification code.';
          throw new Error(msg);
        }
        return body as PublicReportVerification;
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
          setError(err instanceof Error ? err.message : 'Unable to verify report card.');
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
        <div className="bg-[#228B22] px-6 py-5 flex items-center justify-between text-white">
          <div className="flex items-center gap-3">
            <BrandLogo tone="light" />
          </div>
          <span className="text-[11px] font-mono uppercase tracking-wider bg-white/15 px-2.5 py-1 rounded-md">
            Official Verification
          </span>
        </div>

        <div className="p-6 space-y-5">
          {loading ? (
            <div className="py-10 flex flex-col items-center gap-3 text-slate-500">
              <Loader2 className="w-7 h-7 animate-spin text-[#228B22]" />
              <p className="text-sm font-medium">Checking school transcript registry...</p>
            </div>
          ) : data ? (
            <>
              <div className="flex items-start gap-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-4">
                <CheckCircle2 className="w-6 h-6 text-[#1B6E1B] dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <h1 className="text-base font-display font-bold text-[#14532d] dark:text-emerald-300">
                    Authentic Official Report Card
                  </h1>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    This verification hash matches a published academic transcript issued by{' '}
                    <strong>{data.schoolName}</strong>.
                  </p>
                </div>
              </div>

              <dl className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40">
                {[
                  ['School Name', data.schoolName],
                  ['Student Name', data.studentName],
                  ['Admission No', data.admissionNumber],
                  ['Exam Cycle', data.examCycle],
                  ['Term', data.term],
                  ['Overall Grade', data.overallGrade],
                  [
                    'Published Date',
                    data.publishedDate
                      ? new Date(data.publishedDate).toLocaleDateString(undefined, {
                          year: 'numeric',
                          month: 'long',
                          day: 'numeric',
                        })
                      : '—',
                  ],
                  ['Verification Hash', data.verificationHash],
                ].map(([label, value]) => (
                  <div key={label} className="px-4 py-3 flex items-center justify-between gap-4 text-xs">
                    <dt className="text-slate-500 dark:text-slate-400 font-medium">{label}</dt>
                    <dd
                      className={`font-semibold text-right ${
                        label === 'Verification Hash' || label === 'Admission No'
                          ? 'font-mono'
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
              <div>
                <h1 className="text-base font-display font-bold text-rose-800 dark:text-rose-300">
                  Verification Failed
                </h1>
                <p className="text-xs text-slate-700 dark:text-slate-300 mt-1">{error}</p>
                <p className="text-[11px] font-mono text-slate-500 mt-2">
                  Code checked: {verificationHash}
                </p>
              </div>
            </div>
          )}

          <div className="pt-2 flex items-center justify-between text-xs text-slate-500">
            <a
              href="/login"
              className="inline-flex items-center gap-1.5 font-medium text-[#1B6E1B] hover:underline"
            >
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
