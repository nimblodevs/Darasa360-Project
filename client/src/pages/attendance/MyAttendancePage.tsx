import React, { useEffect, useState } from 'react';
import { CalendarCheck2, Clock, RefreshCw } from 'lucide-react';
import type { ParentAttendancePayload } from '@shared/types.ts';
import { AppShell } from '../../components/AppShell.tsx';
import { InfoCardStrip } from '../../components/InfoCard.tsx';
import { LoadingState } from '../../components/LoadingState.tsx';
import { PAGE_HEADER_SECONDARY_BTN, PageHeader } from '../../components/PageHeader.tsx';
import { useToast } from '../../components/ToastProvider.tsx';
import { fetchStudentOwnAttendance, getStatusBadgeClass, getStatusLabel } from './attendanceApi.ts';

function currentYmdMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

export function MyAttendancePage() {
  const { notify } = useToast();
  const [month, setMonth] = useState<string>(currentYmdMonth);
  const [data, setData] = useState<ParentAttendancePayload | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAttendance = async () => {
    setLoading(true);
    try {
      const res = await fetchStudentOwnAttendance(month);
      setData(res);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load your attendance calendar.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAttendance();
  }, [month]);

  const termSummary = data?.termSummary ?? data?.summary;

  return (
    <AppShell title="My Attendance" breadcrumb="Student Portal">
      <div className="space-y-6">
        <PageHeader
          eyebrow="Student Portal"
          title="My Attendance Calendar"
          subtitle="Read-only record of your daily roll-call attendance, gate late arrivals, approved excuses, and term holidays."
          icon={CalendarCheck2}
          actions={
            <button
              type="button"
              onClick={() => void loadAttendance()}
              className={PAGE_HEADER_SECONDARY_BTN}
              aria-label="Refresh attendance"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          }
          footer={
            <InfoCardStrip
              embedded
              loading={loading}
              items={[
                {
                  label: 'Term Rate',
                  value: `${termSummary?.attendanceRate ?? 100}%`,
                  hint: `${termSummary?.total ?? 0} instructional days`,
                  tone: (termSummary?.attendanceRate ?? 100) >= 80 ? 'positive' : 'warning',
                },
                {
                  label: 'Present (Month)',
                  value: data?.summary.present ?? 0,
                  hint: data?.month ?? month,
                  tone: 'positive',
                },
                {
                  label: 'Late (Month)',
                  value: data?.summary.late ?? 0,
                  hint: 'Gate or class late marks',
                  tone: (data?.summary.late ?? 0) > 0 ? 'warning' : 'default',
                },
                {
                  label: 'Absent / Excused',
                  value: `${data?.summary.absent ?? 0} / ${data?.summary.excused ?? 0}`,
                  hint: 'Unexcused vs approved leave',
                  tone: (data?.summary.absent ?? 0) > 0 ? 'danger' : 'default',
                },
              ]}
            />
          }
        />

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                Daily Register Entries
              </h3>
              <p className="text-xs text-slate-500">
                Non-instructional public holidays and scheduled breaks are excluded automatically.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="student-att-month" className="text-xs font-medium text-slate-500">
                Month
              </label>
              <input
                id="student-att-month"
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-mono"
              />
            </div>
          </div>

          {data?.calendarExceptions && data.calendarExceptions.length > 0 && (
            <div className="rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 p-3 text-xs text-sky-900 dark:text-sky-200 space-y-1">
              <div className="font-semibold">School Calendar Exceptions in {data.month}</div>
              <div className="flex flex-wrap gap-3">
                {data.calendarExceptions.map((ex) => (
                  <span key={ex.id} className="font-mono">
                    {ex.exceptionDate}: {ex.title}
                  </span>
                ))}
              </div>
            </div>
          )}

          {loading ? (
            <LoadingState label="Loading monthly attendance..." />
          ) : !data || data.records.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              No roll-call entries recorded for {month}.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Arrival Time</th>
                    <th className="py-2.5 px-3">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {data.records.map((rec) => (
                    <tr key={rec.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {rec.attendanceDate}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-medium ${getStatusBadgeClass(
                            rec.status
                          )}`}
                        >
                          {getStatusLabel(rec.status)}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {rec.arrivalTime ? (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3 text-slate-400" />
                            {rec.arrivalTime} EAT
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                        {rec.remarks ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
