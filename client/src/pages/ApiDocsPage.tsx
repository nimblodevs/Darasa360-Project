import React, { useEffect, useState } from 'react';
import { Download, FileCode2 } from 'lucide-react';
import { AppShell } from '../components/AppShell.tsx';
import { PAGE_HEADER_PRIMARY_BTN, PageHeader } from '../components/PageHeader.tsx';
import { apiFetch } from '../lib/api.ts';
import { useToast } from '../components/ToastProvider.tsx';

interface OpenApiSpec {
  openapi: string;
  info: { title: string; version: string; description: string };
  paths: Record<string, Record<string, { tags?: string[]; summary?: string }>>;
}

export function ApiDocsPage() {
  const { notify } = useToast();
  const [spec, setSpec] = useState<OpenApiSpec | null>(null);
  const [sql, setSql] = useState<string>('');
  const [tab, setTab] = useState<'swagger' | 'openapi' | 'sql'>('swagger');

  useEffect(() => {
    void apiFetch<OpenApiSpec>('/openapi.json', { skipAuth: true })
      .then(setSpec)
      .catch(() => notify('error', 'Unable to load OpenAPI spec.'));
    void apiFetch<string>('/migrations/0001_foundation.sql', { skipAuth: true })
      .then(setSql)
      .catch(() => notify('error', 'Unable to load SQL migration blueprint.'));
  }, [notify]);

  const handleDownloadSpec = () => {
    if (!spec) return;
    const blob = new Blob([JSON.stringify(spec, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'darasa360-openapi.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadSql = () => {
    if (!sql) return;
    const blob = new Blob([sql], { type: 'text/sql;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '0001_foundation.sql';
    a.click();
    URL.revokeObjectURL(url);
  };

  const rows: Array<{ method: string; path: string; tag: string; summary: string }> = [];
  if (spec) {
    for (const [p, methods] of Object.entries(spec.paths)) {
      for (const [m, info] of Object.entries(methods)) {
        rows.push({
          method: m.toUpperCase(),
          path: `/api${p}`,
          tag: info.tags?.[0] ?? 'General',
          summary: info.summary ?? '',
        });
      }
    }
  }

  return (
    <AppShell title="API Docs">
      <div className="space-y-6">
        <PageHeader
          icon={FileCode2}
          title="API & Schema Documentation"
          subtitle="Interactive OpenAPI specification, REST endpoints, and foundational PostgreSQL schema."
          meta={[
            spec ? `OpenAPI ${spec.openapi}` : 'OpenAPI',
            `${rows.length} documented endpoints`,
          ]}
          actions={
            tab === 'sql' ? (
              <button
                type="button"
                onClick={handleDownloadSql}
                className={PAGE_HEADER_PRIMARY_BTN}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download SQL</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleDownloadSpec}
                disabled={!spec}
                className={PAGE_HEADER_PRIMARY_BTN}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download OpenAPI JSON</span>
              </button>
            )
          }
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="API documentation views"
          className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/70 rounded-lg w-fit"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'swagger'}
            onClick={() => setTab('swagger')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'swagger'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Swagger UI
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'openapi'}
            onClick={() => setTab('openapi')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'openapi'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Endpoint Index
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'sql'}
            onClick={() => setTab('sql')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'sql'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            0001_foundation.sql
          </button>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
          <span>/api/docs</span>
          <span aria-hidden="true" className="mx-1.5">·</span>
          <span>/api/openapi.json</span>
        </p>
      </div>

      {tab === 'swagger' ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white overflow-hidden">
          <iframe
            src="/api/docs/"
            title="Darasa360° Swagger UI API Documentation"
            className="w-full h-[calc(100vh-210px)] min-h-[640px] border-0 bg-white"
          />
        </div>
      ) : tab === 'openapi' ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map((r) => (
            <div
              key={`${r.method}-${r.path}`}
              className="px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4"
            >
              <span
                className={`font-mono text-xs font-semibold w-16 shrink-0 ${
                  r.method === 'GET'
                    ? 'text-[#00A8A8]'
                    : r.method === 'POST'
                    ? 'text-[#228B22] dark:text-[#4ade80]'
                    : r.method === 'DELETE'
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-[#FF8C00]'
                }`}
              >
                {r.method}
              </span>
              <span className="font-mono text-xs text-slate-900 dark:text-slate-100 sm:w-72 shrink-0 break-all">
                {r.path}
              </span>
              <span className="text-xs text-slate-600 dark:text-slate-400 flex-1">{r.summary}</span>
              <span className="text-[11px] text-slate-400 whitespace-nowrap">{r.tag}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
            server/docs/0001_foundation.sql · PostgreSQL migration with composite FKs, partial unique index, and RLS policies
          </div>
          <pre className="p-4 text-xs font-mono text-slate-700 dark:text-slate-300 overflow-x-auto leading-relaxed max-h-[600px]">
            {sql || 'Loading migration SQL…'}
          </pre>
        </div>
      )}
      </div>
    </AppShell>
  );
}
