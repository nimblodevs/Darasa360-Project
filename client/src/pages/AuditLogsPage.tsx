import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileCode2,
  List,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { AuditLogRecord } from '../../../shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { DataTable, type ColumnDef } from '../components/DataTable.tsx';
import { DatePicker } from '../components/DatePicker.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';

type CategoryFilter = 'ALL' | 'AUTH' | 'SETTINGS' | 'ACCESS' | 'RECORDS';

const NAIROBI_TZ = 'Africa/Nairobi';

const CATEGORY_TABS: Array<{ value: CategoryFilter; label: string }> = [
  { value: 'ALL', label: 'All' },
  { value: 'AUTH', label: 'Auth' },
  { value: 'SETTINGS', label: 'Settings' },
  { value: 'ACCESS', label: 'Access' },
  { value: 'RECORDS', label: 'Records' },
];

const nairobiDateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: NAIROBI_TZ,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const nairobiIsoFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: NAIROBI_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function formatNairobiTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return nairobiDateFormatter.format(date).replace(',', '');
}

function toNairobiDateKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return nairobiIsoFormatter.format(date);
}

function formatRelativeTime(iso: string): string {
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return '';
  const diffSec = Math.round((Date.now() - time) / 1000);
  if (diffSec < 60) return diffSec <= 5 ? 'Just now' : `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  const diffMo = Math.floor(diffDay / 30);
  return `${diffMo}mo ago`;
}

function classifyAction(action: string): Exclude<CategoryFilter, 'ALL'> {
  const key = action.toLowerCase();
  if (key.startsWith('auth.') || key.includes('login') || key.includes('2fa') || key.includes('password')) {
    return 'AUTH';
  }
  if (key.startsWith('settings.') || key.startsWith('curriculum.')) {
    return 'SETTINGS';
  }
  if (
    key.startsWith('context.') ||
    key.startsWith('membership.') ||
    key.startsWith('role.') ||
    key.startsWith('permission.')
  ) {
    return 'ACCESS';
  }
  return 'RECORDS';
}

function getActionTone(action: string): 'danger' | 'warn' | 'accent' | 'neutral' {
  const key = action.toLowerCase();
  if (
    key.includes('failed') ||
    key.includes('deleted') ||
    key.includes('revoked') ||
    key.includes('suspended') ||
    key.includes('error')
  ) {
    return 'danger';
  }
  if (key.includes('settings.updated') || key.includes('override') || key.includes('disabled')) {
    return 'warn';
  }
  if (key.includes('created') || key.includes('enrolled') || key.includes('verified') || key.includes('activated')) {
    return 'accent';
  }
  return 'neutral';
}

function humanizeAction(action: string): string {
  const known: Record<string, string> = {
    'auth.login': 'Signed in',
    'auth.login_failed': 'Failed sign-in',
    'auth.logout': 'Signed out',
    'auth.register': 'Account registered',
    'auth.email_verified': 'Email verified',
    'auth.two_factor_enabled': '2FA enabled',
    'auth.two_factor_disabled': '2FA disabled',
    'context.switched': 'Context switched',
    'settings.updated': 'Settings updated',
    'membership.role.assigned': 'Role assigned',
    'membership.tenant.created': 'Organization member added',
    'membership.created': 'Member added',
    'tenant.created': 'Organization created',
    'school.created': 'School created',
    'campus.created': 'Branch created',
    'student.enrolled': 'Student enrolled',
    'student.batch_enrolled': 'Students batch enrolled',
    'student.guardian_linked': 'Guardian linked',
    'curriculum.school_updated': 'School curriculum updated',
    'academic.year.activated': 'Academic year activated',
    'term.created': 'Term created',
    'subject.created': 'Subject created',
    'grade_level.created': 'Grade level created',
    'class.created': 'Class created',
  };
  if (known[action]) return known[action];
  return action
    .split(/[._]+/)
    .filter(Boolean)
    .map((part, idx) => (idx === 0 ? part.charAt(0).toUpperCase() + part.slice(1) : part))
    .join(' ');
}

function humanizeEntityType(entityType: string): string {
  return entityType
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part, idx) => (idx === 0 ? part.charAt(0).toUpperCase() + part.slice(1) : part))
    .join(' ');
}

function shortId(value: string | null | undefined): string {
  if (!value) return '—';
  if (value.length <= 14) return value;
  return `${value.slice(0, 6)}…${value.slice(-4)}`;
}

function parseUserAgentSummary(ua: string | null): string {
  if (!ua) return 'Unknown client';
  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';
  else if (/curl/i.test(ua)) browser = 'cURL';
  else if (/node|undici/i.test(ua)) browser = 'API client';

  let os = '';
  if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iOS/i.test(ua)) os = 'iOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return os ? `${browser} · ${os}` : browser;
}

function formatMetadataValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) {
    const simple = value.every((v) => ['string', 'number', 'boolean'].includes(typeof v));
    return simple ? value.join(', ') : JSON.stringify(value);
  }
  return JSON.stringify(value);
}

function toneTextClass(tone: ReturnType<typeof getActionTone>): string {
  if (tone === 'danger') return 'text-red-700 dark:text-red-400';
  if (tone === 'warn') return 'text-amber-700 dark:text-amber-400';
  if (tone === 'accent') return 'text-[#1B6E1B] dark:text-emerald-400';
  return 'text-slate-900 dark:text-slate-100';
}

function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard API unavailable in restricted iframe
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      aria-label={label}
      className="h-7 px-2 inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
    >
      {copied ? (
        <>
          <Check className="w-3 h-3 text-[#228B22] dark:text-emerald-400" aria-hidden="true" />
          <span>Copied</span>
        </>
      ) : (
        <>
          <Copy className="w-3 h-3" aria-hidden="true" />
          <span>{label}</span>
        </>
      )}
    </button>
  );
}

export function AuditLogsPage() {
  const { activeContext, hasPermission } = useAuth();
  const { notify } = useToast();

  const [items, setItems] = useState<AuditLogRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('ALL');
  const [entityFilter, setEntityFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [metadataView, setMetadataView] = useState<'formatted' | 'json'>('formatted');
  const [showRawUa, setShowRawUa] = useState(false);

  const canRead = !activeContext || hasPermission('audit.read');

  const loadLogs = useCallback(
    async (mode: 'initial' | 'refresh' = 'refresh') => {
      if (!canRead) {
        setInitialLoading(false);
        return;
      }
      if (mode === 'initial') setInitialLoading(true);
      else setRefreshing(true);

      try {
        const qs = new URLSearchParams({ limit: '200', offset: '0' });
        const res = await apiFetch<{ items: AuditLogRecord[]; total: number }>(
          `/audit-logs?${qs.toString()}`
        );
        setItems(res.items);
        setTotal(res.total);
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Unable to load audit logs.');
      } finally {
        setInitialLoading(false);
        setRefreshing(false);
      }
    },
    [canRead, notify]
  );

  useEffect(() => {
    setSelectedId(null);
    void loadLogs('initial');
  }, [loadLogs, activeContext?.tenantId, activeContext?.schoolId, activeContext?.campusId]);

  const entityOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of items) {
      counts.set(row.entityType, (counts.get(row.entityType) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((row) => {
      if (category !== 'ALL' && classifyAction(row.action) !== category) return false;
      if (entityFilter !== 'ALL' && row.entityType !== entityFilter) return false;
      if (dateFrom || dateTo) {
        const dayKey = toNairobiDateKey(row.createdAt);
        if (dateFrom && dayKey < dateFrom) return false;
        if (dateTo && dayKey > dateTo) return false;
      }
      if (q) {
        const haystack = [
          row.action,
          humanizeAction(row.action),
          row.entityType,
          humanizeEntityType(row.entityType),
          row.entityId ?? '',
          row.actorEmail ?? 'system',
          row.ip ?? '',
          row.correlationId,
          JSON.stringify(row.metadata ?? {}),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [items, search, category, entityFilter, dateFrom, dateTo]);

  const summary = useMemo(() => {
    let authCount = 0;
    let failedLogins = 0;
    let configCount = 0;
    const actors = new Set<string>();

    for (const row of items) {
      const cat = classifyAction(row.action);
      if (cat === 'AUTH') authCount += 1;
      if (row.action === 'auth.login_failed') failedLogins += 1;
      if (cat === 'SETTINGS' || cat === 'ACCESS') configCount += 1;
      if (row.actorEmail) actors.add(row.actorEmail.toLowerCase());
      else if (row.actorUserId) actors.add(row.actorUserId);
    }

    return {
      totalEvents: total || items.length,
      authCount,
      failedLogins,
      configCount,
      uniqueActors: actors.size,
    };
  }, [items, total]);

  const hasActiveFilters =
    Boolean(search.trim()) ||
    category !== 'ALL' ||
    entityFilter !== 'ALL' ||
    Boolean(dateFrom) ||
    Boolean(dateTo);

  const resetFilters = () => {
    setSearch('');
    setCategory('ALL');
    setEntityFilter('ALL');
    setDateFrom('');
    setDateTo('');
  };

  const selectedIndex = useMemo(
    () => (selectedId ? filteredItems.findIndex((r) => r.id === selectedId) : -1),
    [filteredItems, selectedId]
  );
  const selected = selectedIndex >= 0 ? filteredItems[selectedIndex] : null;

  useEffect(() => {
    if (!selected) return;
    setMetadataView('formatted');
    setShowRawUa(false);
  }, [selected?.id]);

  useEffect(() => {
    if (!selected) return;
    const handleKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.key === 'Escape') {
        setSelectedId(null);
        return;
      }
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowDown' || e.key === 'j') {
        if (selectedIndex < filteredItems.length - 1) {
          setSelectedId(filteredItems[selectedIndex + 1].id);
        }
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        if (selectedIndex > 0) {
          setSelectedId(filteredItems[selectedIndex - 1].id);
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [selected, selectedIndex, filteredItems]);

  const columns: ColumnDef<AuditLogRecord>[] = useMemo(
    () => [
      {
        key: 'createdAt',
        header: 'Timestamp (EAT)',
        sortable: true,
        sortValue: (r) => new Date(r.createdAt).getTime(),
        render: (r) => (
          <div className="whitespace-nowrap">
            <p className="font-mono text-xs text-slate-900 dark:text-slate-100 tabular-nums leading-tight">
              {formatNairobiTimestamp(r.createdAt)}
            </p>
            <p className="text-[11px] text-slate-400 dark:text-slate-500 leading-tight mt-0.5">
              {formatRelativeTime(r.createdAt)}
            </p>
          </div>
        ),
      },
      {
        key: 'action',
        header: 'Event',
        sortable: true,
        sortValue: (r) => humanizeAction(r.action),
        render: (r) => {
          const tone = getActionTone(r.action);
          return (
            <div className="min-w-[180px]">
              <p className={`text-xs font-medium leading-tight ${toneTextClass(tone)}`}>
                {humanizeAction(r.action)}
              </p>
              <p className="font-mono text-[11px] text-slate-400 dark:text-slate-500 leading-tight mt-0.5">
                {r.action}
                <span aria-hidden="true"> · </span>
                <span className="font-sans">{classifyAction(r.action).toLowerCase()}</span>
              </p>
            </div>
          );
        },
      },
      {
        key: 'actor',
        header: 'Actor',
        sortable: true,
        sortValue: (r) => r.actorEmail ?? 'System',
        render: (r) => (
          <div className="min-w-[160px] max-w-[240px]">
            <p className="text-xs text-slate-800 dark:text-slate-200 truncate leading-tight">
              {r.actorEmail ?? 'System'}
            </p>
            <p className="font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums truncate leading-tight mt-0.5">
              {r.ip ?? 'Internal'}
            </p>
          </div>
        ),
      },
      {
        key: 'entity',
        header: 'Target',
        sortable: true,
        sortValue: (r) => r.entityType,
        render: (r) => (
          <div className="min-w-[140px]">
            <p className="text-xs text-slate-700 dark:text-slate-300 leading-tight">
              {humanizeEntityType(r.entityType)}
            </p>
            <p className="font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums leading-tight mt-0.5">
              {shortId(r.entityId)}
            </p>
          </div>
        ),
      },
      {
        key: 'inspect',
        header: '',
        align: 'right',
        headerClassName: 'w-10',
        className: 'w-10',
        render: (r) => {
          const isSelected = r.id === selectedId;
          return (
            <ChevronRight
              aria-hidden="true"
              className={`w-4 h-4 ml-auto transition-transform ${
                isSelected
                  ? 'text-[#228B22] dark:text-emerald-400 translate-x-0.5'
                  : 'text-slate-300 dark:text-slate-600'
              }`}
            />
          );
        },
      },
    ],
    [selectedId]
  );

  return (
    <AppShell title="Audit Logs">
      {!canRead ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-8 sm:p-10 text-center max-w-lg mx-auto my-8">
          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto mb-3">
            <ShieldAlert className="w-5 h-5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
          </div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Permission required
          </h2>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Viewing immutable audit history requires the{' '}
            <code className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
              audit.read
            </code>{' '}
            permission in your active context.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Summary strip: single-elevation hairline layout, zero nested cards */}
          <section
            aria-label="Audit activity summary"
            className="grid grid-cols-2 lg:grid-cols-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y lg:divide-y-0 lg:divide-x divide-slate-100 dark:divide-slate-800 overflow-hidden"
          >
            <div className="p-4 sm:px-5 sm:py-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Recorded events</p>
              <p className="mt-1 font-mono text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
                {summary.totalEvents.toLocaleString()}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                Immutable scope log
                {items.length < total ? ` · latest ${items.length} loaded` : ''}
              </p>
            </div>

            <div className="p-4 sm:px-5 sm:py-4 border-l border-slate-100 dark:border-slate-800 lg:border-l-0">
              <p className="text-xs text-slate-500 dark:text-slate-400">Auth & sign-ins</p>
              <p className="mt-1 font-mono text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
                {summary.authCount.toLocaleString()}
              </p>
              <p
                className={`mt-0.5 text-[11px] tabular-nums ${
                  summary.failedLogins > 0
                    ? 'text-red-700 dark:text-red-400'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {summary.failedLogins > 0
                  ? `${summary.failedLogins} failed sign-in${summary.failedLogins === 1 ? '' : 's'}`
                  : 'No failed sign-ins'}
              </p>
            </div>

            <div className="p-4 sm:px-5 sm:py-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Settings & access</p>
              <p className="mt-1 font-mono text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
                {summary.configCount.toLocaleString()}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                Policy, role & context changes
              </p>
            </div>

            <div className="p-4 sm:px-5 sm:py-4 border-l border-slate-100 dark:border-slate-800 lg:border-l-0">
              <p className="text-xs text-slate-500 dark:text-slate-400">Unique actors</p>
              <p className="mt-1 font-mono text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
                {summary.uniqueActors.toLocaleString()}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                Times shown in Africa/Nairobi
              </p>
            </div>
          </section>

          {/* Main Audit Log Table */}
          <DataTable
            title="Event history"
            description="Select any row to inspect metadata, correlation ID, and client details."
            countLabel="events"
            totalUnfilteredCount={items.length}
            loading={initialLoading}
            refreshing={refreshing}
            refreshingLabel="Refreshing audit events…"
            onRefresh={() => loadLogs('refresh')}
            rows={filteredItems}
            rowKey={(r) => r.id}
            pageSize={25}
            defaultSortKey="createdAt"
            defaultSortDirection="desc"
            searchable
            searchPlaceholder="Search action, actor, target, IP, or ID…"
            searchValue={search}
            onSearchChange={setSearch}
            onRowClick={(r) => setSelectedId(r.id)}
            rowClassName={(r) =>
              r.id === selectedId
                ? 'bg-[#228B22]/[0.06] dark:bg-emerald-500/10'
                : ''
            }
            emptyTitle={hasActiveFilters ? 'No matching events' : 'No audit events yet'}
            emptyDescription={
              hasActiveFilters
                ? 'Try adjusting your search query, category, entity type, or date range.'
                : 'Sensitive actions such as sign-ins, settings updates, role changes, and enrollments appear here automatically.'
            }
            emptyAction={
              hasActiveFilters ? (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="h-9 px-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  Clear filters
                </button>
              ) : undefined
            }
            toolbar={
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="tablist"
                  aria-label="Filter by event category"
                  className="inline-flex items-center gap-0.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
                >
                  {CATEGORY_TABS.map((tab) => {
                    const active = category === tab.value;
                    return (
                      <button
                        key={tab.value}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setCategory(tab.value)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22] ${
                          active
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {entityOptions.length > 0 && (
                  <select
                    aria-label="Filter by target entity"
                    value={entityFilter}
                    onChange={(e) => setEntityFilter(e.target.value)}
                    className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]"
                  >
                    <option value="ALL">All targets</option>
                    {entityOptions.map(([entityType, count]) => (
                      <option key={entityType} value={entityType}>
                        {humanizeEntityType(entityType)} ({count})
                      </option>
                    ))}
                  </select>
                )}

                <div className="flex items-center gap-1.5">
                  <div className="w-[146px]">
                    <DatePicker
                      size="sm"
                      value={dateFrom}
                      max={dateTo || undefined}
                      placeholder="From date"
                      displayFormat="DD MMM YYYY"
                      ariaLabel="Filter events from date"
                      onChange={setDateFrom}
                    />
                  </div>
                  <span className="text-xs text-slate-400" aria-hidden="true">
                    –
                  </span>
                  <div className="w-[146px]">
                    <DatePicker
                      size="sm"
                      value={dateTo}
                      min={dateFrom || undefined}
                      placeholder="To date"
                      displayFormat="DD MMM YYYY"
                      ariaLabel="Filter events to date"
                      onChange={setDateTo}
                    />
                  </div>
                </div>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="h-8 px-2.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 whitespace-nowrap shrink-0 transition-colors"
                  >
                    Reset
                  </button>
                )}
              </div>
            }
            columns={columns}
          />
        </div>
      )}

      {/* Slide-over event inspector drawer */}
      {selected && (
        <div className="fixed inset-0 z-[70] flex justify-end" role="dialog" aria-modal="true" aria-label="Audit event details">
          <div
            className="fixed inset-0 bg-slate-950/35 dark:bg-slate-950/60 transition-opacity"
            onClick={() => setSelectedId(null)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-full max-w-lg h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col">
            {/* Drawer Header */}
            <header className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4 shrink-0">
              <div className="min-w-0">
                <p className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                  {selected.action}
                  <span aria-hidden="true"> · </span>
                  <span className="font-sans">{classifyAction(selected.action)}</span>
                </p>
                <h2
                  className={`mt-1 font-display text-base font-semibold leading-snug ${toneTextClass(
                    getActionTone(selected.action)
                  )}`}
                >
                  {humanizeAction(selected.action)}
                </h2>
                <p className="mt-1 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {formatNairobiTimestamp(selected.createdAt)} EAT
                  <span aria-hidden="true"> · </span>
                  <span className="font-sans">{formatRelativeTime(selected.createdAt)}</span>
                </p>
              </div>
              <button
                type="button"
                aria-label="Close event inspector"
                onClick={() => setSelectedId(null)}
                className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </header>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
              {/* Details list */}
              <section aria-label="Event summary">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  Summary
                </h3>
                <dl className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-b border-slate-100 dark:border-slate-800">
                  <div className="py-2.5 flex items-start justify-between gap-4">
                    <dt className="text-xs text-slate-500 dark:text-slate-400 shrink-0">Actor</dt>
                    <dd className="text-xs text-slate-900 dark:text-slate-100 text-right break-all">
                      {selected.actorEmail ?? 'System'}
                    </dd>
                  </div>

                  <div className="py-2.5 flex items-start justify-between gap-4">
                    <dt className="text-xs text-slate-500 dark:text-slate-400 shrink-0">Target</dt>
                    <dd className="text-xs text-slate-900 dark:text-slate-100 text-right">
                      {humanizeEntityType(selected.entityType)}
                    </dd>
                  </div>

                  {selected.entityId && (
                    <div className="py-2.5 flex items-center justify-between gap-3">
                      <dt className="text-xs text-slate-500 dark:text-slate-400 shrink-0">Target ID</dt>
                      <dd className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate max-w-[210px] tabular-nums">
                          {selected.entityId}
                        </span>
                        <CopyButton value={selected.entityId} label="Copy" />
                      </dd>
                    </div>
                  )}

                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <dt className="text-xs text-slate-500 dark:text-slate-400 shrink-0">Correlation ID</dt>
                    <dd className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate max-w-[210px] tabular-nums">
                        {selected.correlationId}
                      </span>
                      <CopyButton value={selected.correlationId} label="Copy" />
                    </dd>
                  </div>

                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <dt className="text-xs text-slate-500 dark:text-slate-400 shrink-0">Event ID</dt>
                    <dd className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate max-w-[210px] tabular-nums">
                        {selected.id}
                      </span>
                      <CopyButton value={selected.id} label="Copy" />
                    </dd>
                  </div>

                  <div className="py-2.5 flex items-start justify-between gap-4">
                    <dt className="text-xs text-slate-500 dark:text-slate-400 shrink-0">IP address</dt>
                    <dd className="font-mono text-xs text-slate-800 dark:text-slate-200 tabular-nums text-right">
                      {selected.ip ?? 'Internal'}
                    </dd>
                  </div>

                  <div className="py-2.5 space-y-1.5">
                    <div className="flex items-start justify-between gap-4">
                      <dt className="text-xs text-slate-500 dark:text-slate-400 shrink-0">Client</dt>
                      <dd className="text-xs text-slate-800 dark:text-slate-200 text-right">
                        {parseUserAgentSummary(selected.userAgent)}
                        {selected.userAgent && (
                          <button
                            type="button"
                            onClick={() => setShowRawUa((prev) => !prev)}
                            className="ml-2 text-[11px] text-[#1B6E1B] dark:text-emerald-400 hover:underline"
                          >
                            {showRawUa ? 'Hide agent' : 'Details'}
                          </button>
                        )}
                      </dd>
                    </div>
                    {showRawUa && selected.userAgent && (
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 break-all leading-relaxed">
                        {selected.userAgent}
                      </p>
                    )}
                  </div>
                </dl>
              </section>

              {/* Metadata section */}
              <section aria-label="Event metadata">
                <div className="flex items-center justify-between gap-3 mb-2">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Metadata
                  </h3>
                  <div className="flex items-center gap-2">
                    <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => setMetadataView('formatted')}
                        className={`px-2 py-1 text-[11px] font-medium rounded-md inline-flex items-center gap-1 transition-colors ${
                          metadataView === 'formatted'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        <List className="w-3 h-3" aria-hidden="true" />
                        <span>Fields</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMetadataView('json')}
                        className={`px-2 py-1 text-[11px] font-medium rounded-md inline-flex items-center gap-1 transition-colors ${
                          metadataView === 'json'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        <FileCode2 className="w-3 h-3" aria-hidden="true" />
                        <span>JSON</span>
                      </button>
                    </div>
                    <CopyButton
                      value={JSON.stringify(selected.metadata ?? {}, null, 2)}
                      label="Copy JSON"
                    />
                  </div>
                </div>

                {metadataView === 'json' || !selected.metadata || Object.keys(selected.metadata).length === 0 ? (
                  <pre className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-700 dark:text-slate-300 overflow-x-auto leading-relaxed">
                    {JSON.stringify(selected.metadata ?? {}, null, 2)}
                  </pre>
                ) : (
                  <dl className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-b border-slate-100 dark:border-slate-800">
                    {Object.entries(selected.metadata).map(([key, value]) => (
                      <div key={key} className="py-2.5 flex items-start justify-between gap-4">
                        <dt className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                          {key}
                        </dt>
                        <dd className="font-mono text-[11px] text-slate-800 dark:text-slate-200 text-right break-all">
                          {formatMetadataValue(value)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </section>
            </div>

            {/* Drawer Footer: Step through events */}
            <footer className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-between gap-3 shrink-0">
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                Event {selectedIndex + 1} of {filteredItems.length}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={selectedIndex <= 0}
                  onClick={() => {
                    if (selectedIndex > 0) setSelectedId(filteredItems[selectedIndex - 1].id);
                  }}
                  className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1"
                >
                  <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Previous</span>
                </button>
                <button
                  type="button"
                  disabled={selectedIndex >= filteredItems.length - 1}
                  onClick={() => {
                    if (selectedIndex < filteredItems.length - 1) {
                      setSelectedId(filteredItems[selectedIndex + 1].id);
                    }
                  }}
                  className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </footer>
          </aside>
        </div>
      )}
    </AppShell>
  );
}
