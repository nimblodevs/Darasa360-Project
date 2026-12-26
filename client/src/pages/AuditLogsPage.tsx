import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import type { AuditLogRecord } from '../../../shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { DataTable } from '../components/DataTable.tsx';
import { useAuth } from '../lib/authContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { useToast } from '../components/ToastProvider.tsx';

export function AuditLogsPage() {
  const { activeContext, hasPermission } = useAuth();
  const { notify } = useToast();

  const [items, setItems] = useState<AuditLogRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<AuditLogRecord | null>(null);

  const canRead = !activeContext || hasPermission('audit.read');

  const loadLogs = useCallback(async () => {
    if (!canRead) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: '50', offset: '0' });
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiFetch<{ items: AuditLogRecord[]; total: number }>(
        `/audit-logs?${qs.toString()}`
      );
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load audit logs.');
    } finally {
      setLoading(false);
    }
  }, [canRead, search, notify]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <AppShell
      title="Audit Logs"
      actions={
        <button
          type="button"
          onClick={() => void loadLogs()}
          disabled={loading}
          className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      }
    >
      {!canRead ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-8 text-center">
          <p className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Permission required
          </p>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
            Viewing audit logs requires the <code className="font-mono text-xs">audit.read</code> permission in your active context.
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div className="relative w-full sm:max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search action, entity, or actor…"
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#228B22]/40 focus:border-[#228B22]"
              />
            </div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              {total} immutable records
            </span>
          </div>

          <DataTable
            loading={loading}
            rows={items}
            rowKey={(r) => r.id}
            onRowClick={(r) => setSelected(r)}
            emptyTitle="No audit events yet"
            emptyDescription="Sensitive actions such as logins, organization creation, role assignments, and context switches appear here transactionally."
            columns={[
              {
                key: 'time',
                header: 'Timestamp',
                render: (r) => (
                  <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                    {new Date(r.createdAt).toLocaleString()}
                  </span>
                ),
              },
              {
                key: 'action',
                header: 'Action',
                render: (r) => (
                  <span className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100">
                    {r.action}
                  </span>
                ),
              },
              {
                key: 'actor',
                header: 'Actor',
                render: (r) => (
                  <span className="text-xs text-slate-600 dark:text-slate-400 truncate max-w-[180px] block">
                    {r.actorEmail ?? 'System'}
                  </span>
                ),
              },
              {
                key: 'entity',
                header: 'Entity',
                render: (r) => (
                  <span className="text-xs text-slate-600 dark:text-slate-400">
                    {r.entityType}
                  </span>
                ),
              },
            ]}
          />

          {selected && (
            <div className="mt-5 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
                    Correlation ID: {selected.correlationId}
                  </p>
                  <h3 className="mt-1 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {selected.action} · {selected.entityType}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                >
                  Close
                </button>
              </div>
              <pre className="mt-3 p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-700 dark:text-slate-300 overflow-x-auto">
                {JSON.stringify(selected.metadata, null, 2)}
              </pre>
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}
