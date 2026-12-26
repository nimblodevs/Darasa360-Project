import React, { useState } from 'react';
import { CheckCircle2, Play, XCircle } from 'lucide-react';
import type { IsolationSuiteReport } from '../../../shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { DataTable } from '../components/DataTable.tsx';
import { apiFetch } from '../lib/api.ts';
import { useToast } from '../components/ToastProvider.tsx';

export function IsolationSuitePage() {
  const { notify } = useToast();
  const [report, setReport] = useState<IsolationSuiteReport | null>(null);
  const [running, setRunning] = useState(false);

  const handleRun = async () => {
    setRunning(true);
    try {
      const data = await apiFetch<IsolationSuiteReport>('/verification/isolation-suite', {
        method: 'POST',
      });
      setReport(data);
      if (data.failed === 0) {
        notify('success', `All ${data.passed} isolation and security checks passed.`);
      } else {
        notify('error', `${data.failed} check(s) failed out of ${data.total}.`);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to execute isolation suite.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <AppShell
      title="Isolation Tests"
      actions={
        <button
          type="button"
          onClick={() => void handleRun()}
          disabled={running}
          className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-60"
        >
          <Play className="w-3.5 h-3.5" />
          <span>{running ? 'Running suite…' : report ? 'Run again' : 'Run suite'}</span>
        </button>
      }
    >
      <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-6">
        <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
          Phase 1 Isolation & Architecture Verification
        </h2>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
          Spins up an isolated ephemeral test database with two tenants, three schools (standalone and multi-campus), and overlapping user memberships. Executes positive and negative tests across authentication, scope guards, composite foreign keys, row-level security, transactional audit rollback, and module import boundaries.
        </p>

        {report && (
          <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Total Checks</p>
              <p className="mt-1 font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {report.total}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Passed</p>
              <p className="mt-1 font-mono text-xl font-semibold text-[#1B6E1B] dark:text-[#4ade80] tabular-nums">
                {report.passed}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Failed</p>
              <p
                className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
                  report.failed > 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {report.failed}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Boundary Violations</p>
              <p className="mt-1 font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {report.boundaryViolations.length}
              </p>
            </div>
          </div>
        )}
      </div>

      <div className="mt-6">
        <DataTable
          loading={running}
          rows={report?.results ?? []}
          rowKey={(r) => r.id}
          emptyTitle="Suite has not run yet"
          emptyDescription="Click Run suite to verify cross-tenant isolation, composite FKs, RLS policies, refresh token reuse revocation, rate limiting, and public.ts boundaries."
          emptyAction={
            <button
              type="button"
              onClick={() => void handleRun()}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white"
            >
              Run suite
            </button>
          }
          columns={[
            {
              key: 'criterion',
              header: 'Criterion',
              render: (r) => (
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  {r.criterion}
                </span>
              ),
            },
            {
              key: 'name',
              header: 'Test Case',
              render: (r) => (
                <div>
                  <p className="font-medium text-slate-900 dark:text-slate-100">{r.name}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{r.actual}</p>
                </div>
              ),
            },
            {
              key: 'category',
              header: 'Category',
              render: (r) => (
                <span className="text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                  {r.category}
                </span>
              ),
            },
            {
              key: 'duration',
              header: 'Time',
              align: 'right',
              render: (r) => (
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                  {r.durationMs.toFixed(1)} ms
                </span>
              ),
            },
            {
              key: 'status',
              header: 'Result',
              align: 'right',
              render: (r) =>
                r.status === 'PASSED' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80] whitespace-nowrap">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Passed
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 dark:text-red-400 whitespace-nowrap">
                    <XCircle className="w-3.5 h-3.5" />
                    Failed
                  </span>
                ),
            },
          ]}
        />
      </div>

      {report && report.boundaryViolations.length > 0 && (
        <div className="mt-6 border border-red-300 dark:border-red-800 rounded-lg bg-red-50 dark:bg-red-950/30 p-4">
          <h3 className="text-sm font-semibold text-red-800 dark:text-red-300">
            Module Boundary Violations
          </h3>
          <ul className="mt-2 space-y-1 text-xs font-mono text-red-700 dark:text-red-300">
            {report.boundaryViolations.map((v, i) => (
              <li key={i}>
                {v.file} → {v.importedPath}: {v.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
    </AppShell>
  );
}
