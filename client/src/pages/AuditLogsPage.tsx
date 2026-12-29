import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Database,
  Download,
  FileCode2,
  KeyRound,
  List,
  Settings2,
  Shield,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { AuditLogRecord } from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import {
  DataTable,
  type ColumnDef,
  type ExportFormat,
} from '../components/DataTable.tsx';
import { DatePicker } from '../components/DatePicker.tsx';
import { PageHeader } from '../components/PageHeader.tsx';
import { Tooltip } from '../components/Tooltip.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch, apiFetchBlob, downloadBlob } from '../lib/api.ts';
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
    'membership.organization.created': 'Organization member added',
    'membership.created': 'Member added',
    'organization.created': 'Organization created',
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

const nairobiExportFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: NAIROBI_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function formatExportNairobiTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const parts = nairobiExportFormatter.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')} ${hour}:${get('minute')}:${get('second')}`;
}

function getCategoryLabel(cat: Exclude<CategoryFilter, 'ALL'>): string {
  switch (cat) {
    case 'AUTH':
      return 'Auth';
    case 'SETTINGS':
      return 'Settings';
    case 'ACCESS':
      return 'Access';
    default:
      return 'Records';
  }
}

function getToneLabel(tone: ReturnType<typeof getActionTone>): string {
  switch (tone) {
    case 'danger':
      return 'Alert';
    case 'warn':
      return 'Warning';
    case 'accent':
      return 'Change';
    default:
      return 'Info';
  }
}

function getToneBadgeClass(tone: ReturnType<typeof getActionTone>): string {
  switch (tone) {
    case 'danger':
      return 'bg-red-50 text-red-700 border-red-200/80 dark:bg-red-950/50 dark:text-red-400 dark:border-red-900/60';
    case 'warn':
      return 'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-400 dark:border-amber-900/60';
    case 'accent':
      return 'bg-[#228B22]/10 text-[#1B6E1B] border-[#228B22]/25 dark:bg-emerald-950/50 dark:text-emerald-400 dark:border-emerald-900/60';
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  }
}

function getCategoryIcon(cat: Exclude<CategoryFilter, 'ALL'>, tone: ReturnType<typeof getActionTone>) {
  if (tone === 'danger') return ShieldAlert;
  if (cat === 'AUTH') return KeyRound;
  if (cat === 'SETTINGS') return Settings2;
  if (cat === 'ACCESS') return Shield;
  return Database;
}

function humanizeMetadataKey(key: string): string {
  const spaced = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_.-]+/g, ' ')
    .trim()
    .toLowerCase();
  if (!spaced) return key;
  return spaced
    .replace(/\bid\b/g, 'ID')
    .replace(/\bip\b/g, 'IP')
    .replace(/\b2fa\b/g, '2FA')
    .replace(/\btotp\b/g, 'TOTP')
    .replace(/\botp\b/g, 'OTP')
    .replace(/\burl\b/g, 'URL')
    .replace(/^./, (c) => c.toUpperCase());
}

function isComplexValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return !value.every((v) => ['string', 'number', 'boolean'].includes(typeof v));
  }
  return true;
}

interface MetadataDiffItem {
  key: string;
  label: string;
  previous: unknown;
  next: unknown;
}

interface MetadataEntryItem {
  key: string;
  label: string;
  value: unknown;
}

function parseMetadataSections(metadata: Record<string, unknown> | null | undefined): {
  diffs: MetadataDiffItem[];
  fields: MetadataEntryItem[];
} {
  if (!metadata || typeof metadata !== 'object') {
    return { diffs: [], fields: [] };
  }
  const entries = Object.entries(metadata);
  const keyMap = new Map(entries.map(([k, v]) => [k, v]));
  const consumed = new Set<string>();
  const diffs: MetadataDiffItem[] = [];

  for (const [key, prevValue] of entries) {
    if (!key.startsWith('previous') || key.length <= 8) continue;
    const suffix = key.slice(8);
    const targetKey = suffix.charAt(0).toLowerCase() + suffix.slice(1);
    if (keyMap.has(targetKey)) {
      diffs.push({
        key: targetKey,
        label: humanizeMetadataKey(targetKey),
        previous: prevValue,
        next: keyMap.get(targetKey),
      });
      consumed.add(key);
      consumed.add(targetKey);
    }
  }

  const fields: MetadataEntryItem[] = entries
    .filter(([key]) => !consumed.has(key))
    .map(([key, value]) => ({
      key,
      label: humanizeMetadataKey(key),
      value,
    }));

  return { diffs, fields };
}

function formatMetadataSummary(metadata: Record<string, unknown> | null | undefined): string {
  const { diffs, fields } = parseMetadataSections(metadata);
  const parts: string[] = [];
  for (const diff of diffs) {
    parts.push(`${diff.label}: ${formatMetadataValue(diff.previous)} -> ${formatMetadataValue(diff.next)}`);
  }
  for (const field of fields) {
    parts.push(`${field.label}: ${formatMetadataValue(field.value)}`);
  }
  return parts.join('; ').slice(0, 4000);
}

function buildAuditSummaryText(row: AuditLogRecord): string {
  const category = getCategoryLabel(classifyAction(row.action));
  const tone = getToneLabel(getActionTone(row.action));
  const lines = [
    `Event: ${humanizeAction(row.action)} (${row.action})`,
    `Category / Severity: ${category} · ${tone}`,
    `Timestamp (EAT): ${formatNairobiTimestamp(row.createdAt)} EAT`,
    `Timestamp (UTC): ${row.createdAt}`,
    `Actor: ${row.actorEmail ?? 'System'}${row.actorUserId ? ` (${row.actorUserId})` : ''}`,
    `IP Address: ${row.ip ?? 'Internal'}`,
    `Client: ${parseUserAgentSummary(row.userAgent)}`,
    `Target: ${humanizeEntityType(row.entityType)}${row.entityId ? ` (${row.entityId})` : ''}`,
    `Event ID: ${row.id}`,
    `Request ID: ${row.requestId}`,
  ];
  if (row.organizationId) lines.push(`Organization ID: ${row.organizationId}`);
  if (row.schoolId) lines.push(`School ID: ${row.schoolId}`);
  if (row.campusId) lines.push(`Branch ID: ${row.campusId}`);
  const metaSummary = formatMetadataSummary(row.metadata);
  if (metaSummary) lines.push(`Metadata: ${metaSummary}`);
  return lines.join('\n');
}

function CopyButton({
  value,
  label = 'Copy',
  className = '',
}: {
  value: string;
  label?: string;
  className?: string;
}) {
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
      aria-label={copied ? `${label} copied` : label}
      className={`h-7 px-2 inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22] ${className}`}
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

function CopyIconButton({ value, ariaLabel }: { value: string; ariaLabel: string }) {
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
      aria-label={copied ? 'Copied' : ariaLabel}
      title={copied ? 'Copied' : ariaLabel}
      className="w-6 h-6 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
    >
      {copied ? (
        <Check className="w-3 h-3 text-[#1B6E1B] dark:text-emerald-400" aria-hidden="true" />
      ) : (
        <Copy className="w-3 h-3" aria-hidden="true" />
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
  const [exporting, setExporting] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);

  const canRead = !activeContext || hasPermission('audit.read');
  const canExport = !activeContext || hasPermission('audit.export');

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
  }, [loadLogs, activeContext?.organizationId, activeContext?.schoolId, activeContext?.campusId]);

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
          row.requestId,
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
  const selectedCategory = selected ? classifyAction(selected.action) : null;
  const selectedTone = selected ? getActionTone(selected.action) : 'neutral';
  const selectedMetaSections = useMemo(
    () => parseMetadataSections(selected?.metadata),
    [selected?.metadata]
  );
  const selectedHasScopeIds = Boolean(
    selected && (selected.organizationId || selected.schoolId || selected.campusId)
  );

  const handleExportAuditLogs = useCallback(
    async (format: ExportFormat) => {
      if (filteredItems.length === 0) return;

      const sortedForExport = filteredItems
        .slice()
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      const headers = [
        'Event ID',
        'Timestamp (EAT)',
        'Timestamp (UTC ISO)',
        'Category',
        'Severity',
        'Event',
        'Action Key',
        'Actor',
        'Actor User ID',
        'Target Type',
        'Target ID',
        'Organization ID',
        'School ID',
        'Branch ID',
        'IP Address',
        'Client',
        'User Agent',
        'Request ID',
        'Metadata Summary',
        'Metadata (JSON)',
      ];

      const rows = sortedForExport.map((row) => {
        const cat = getCategoryLabel(classifyAction(row.action));
        const sev = getToneLabel(getActionTone(row.action));
        const metadataJson = (() => {
          try {
            return JSON.stringify(row.metadata ?? {}).slice(0, 4000);
          } catch {
            return '{}';
          }
        })();

        return [
          row.id,
          formatExportNairobiTimestamp(row.createdAt),
          row.createdAt,
          cat,
          sev,
          humanizeAction(row.action),
          row.action,
          row.actorEmail ?? 'System',
          row.actorUserId ?? '',
          humanizeEntityType(row.entityType),
          row.entityId ?? '',
          row.organizationId ?? '',
          row.schoolId ?? '',
          row.campusId ?? '',
          row.ip ?? 'Internal',
          parseUserAgentSummary(row.userAgent),
          (row.userAgent ?? '').slice(0, 4000),
          row.requestId,
          formatMetadataSummary(row.metadata),
          metadataJson,
        ];
      });

      const filterParts = [
        category !== 'ALL' ? `Category: ${getCategoryLabel(category)}` : 'All categories',
        entityFilter !== 'ALL' ? `Target: ${humanizeEntityType(entityFilter)}` : null,
        dateFrom || dateTo ? `Dates: ${dateFrom || 'Any'} to ${dateTo || 'Any'}` : null,
        search.trim() ? `Search: "${search.trim()}"` : null,
      ].filter((part): part is string => Boolean(part));

      const subtitle = `${filterParts.join(' · ')} (EAT timezone)`.slice(0, 160);

      setExporting(true);
      setExportingFormat(format);
      try {
        const { blob, filename } = await apiFetchBlob('/exports/table', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            format,
            filename: 'darasa360-audit-logs',
            title: 'Darasa360° Audit Logs',
            subtitle,
            headers,
            rows,
          }),
        });
        downloadBlob(blob, filename ?? `darasa360-audit-logs.${format}`);
        notify(
          'success',
          format === 'xlsx'
            ? `Exported ${rows.length} audit event${rows.length === 1 ? '' : 's'} to Excel.`
            : `Exported ${rows.length} audit event${rows.length === 1 ? '' : 's'} to CSV.`
        );
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Unable to export audit logs.');
      } finally {
        setExporting(false);
        setExportingFormat(null);
      }
    },
    [filteredItems, category, entityFilter, dateFrom, dateTo, search, notify]
  );

  const handleDownloadEventJson = useCallback((row: AuditLogRecord) => {
    const payload = JSON.stringify(
      {
        ...row,
        eventLabel: humanizeAction(row.action),
        category: getCategoryLabel(classifyAction(row.action)),
        severity: getToneLabel(getActionTone(row.action)),
        timestampEat: `${formatExportNairobiTimestamp(row.createdAt)} EAT`,
        clientSummary: parseUserAgentSummary(row.userAgent),
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const safeAction = row.action.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
    downloadBlob(blob, `audit-${safeAction}-${row.id.slice(0, 8)}.json`);
  }, []);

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
      <div className="space-y-6">
        <PageHeader
          icon={Shield}
          title="Audit Logs"
          subtitle="Immutable chronological record of authentication, access, policy, and record changes."
          meta={[
            'Timezone: Africa/Nairobi',
            canRead ? `${summary.totalEvents.toLocaleString()} events in log` : 'Permission required',
          ]}
          footer={
            canRead ? (
              <section
                aria-label="Audit activity summary"
                className="border-t border-slate-200/80 dark:border-slate-800 grid grid-cols-2 lg:grid-cols-4 bg-white dark:bg-slate-900 divide-y lg:divide-y-0 lg:divide-x divide-slate-100 dark:divide-slate-800"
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
                  <p className="text-xs text-slate-500 dark:text-slate-400">Auth &amp; sign-ins</p>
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
                  <p className="text-xs text-slate-500 dark:text-slate-400">Settings &amp; access</p>
                  <p className="mt-1 font-mono text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
                    {summary.configCount.toLocaleString()}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                    Policy, role &amp; context changes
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
            ) : undefined
          }
        />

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
            {/* Main Audit Log Table */}
          <DataTable
            title="Event history"
            description="Select any row to inspect metadata, request ID, and client details."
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
            exportConfig={
              canExport
                ? {
                    onExport: (format) => handleExportAuditLogs(format),
                    exporting,
                    exportingFormat,
                  }
                : undefined
            }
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

      {/* Centered audit event inspector modal */}
      {selected && selectedCategory && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="audit-modal-title"
        >
          <div
            className="fixed inset-0 bg-slate-950/45 dark:bg-slate-950/70 backdrop-blur-[1px] transition-opacity"
            onClick={() => setSelectedId(null)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-2xl max-h-[88vh] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden animate-modal-in">
            {/* Modal Header */}
            {(() => {
              const Icon = getCategoryIcon(selectedCategory, selectedTone);
              return (
                <header className="px-5 py-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-start justify-between gap-4 shrink-0">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${getToneBadgeClass(
                        selectedTone
                      )}`}
                    >
                      <Icon className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <h2
                          id="audit-modal-title"
                          className={`font-display text-base sm:text-lg font-semibold leading-tight ${toneTextClass(
                            selectedTone
                          )}`}
                        >
                          {humanizeAction(selected.action)}
                        </h2>
                        <span
                          className={`text-[11px] font-medium px-2 py-0.5 rounded-md border ${getToneBadgeClass(
                            selectedTone
                          )}`}
                        >
                          {getToneLabel(selectedTone)}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                          {selected.action}
                        </span>
                        <CopyIconButton value={selected.action} ariaLabel="Copy action key" />
                      </div>
                      <p
                        className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums"
                        title={`UTC: ${selected.createdAt}`}
                      >
                        {formatNairobiTimestamp(selected.createdAt)} EAT
                        <span aria-hidden="true"> · </span>
                        <span className="font-sans">{formatRelativeTime(selected.createdAt)}</span>
                      </p>
                    </div>
                  </div>
                  <Tooltip label="Close event details" placement="bottom">
                    <button
                      type="button"
                      aria-label="Close event details"
                      onClick={() => setSelectedId(null)}
                      className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </Tooltip>
                </header>
              );
            })()}

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6 space-y-6">
              {/* Compact Overview Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 rounded-xl border border-slate-200 dark:border-slate-800 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-slate-800 bg-slate-50/50 dark:bg-slate-950/30">
                <div className="px-3.5 py-2.5 min-w-0">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Category</p>
                  <p className="mt-0.5 text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                    {getCategoryLabel(selectedCategory)}
                  </p>
                </div>
                <div className="px-3.5 py-2.5 min-w-0">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Actor</p>
                  <p
                    className="mt-0.5 text-xs font-medium text-slate-900 dark:text-slate-100 truncate"
                    title={selected.actorEmail ?? 'System'}
                  >
                    {selected.actorEmail ?? 'System'}
                  </p>
                </div>
                <div className="px-3.5 py-2.5 min-w-0">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Target</p>
                  <p className="mt-0.5 text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                    {humanizeEntityType(selected.entityType)}
                  </p>
                </div>
              </div>

              {/* Actor & Origin */}
              <section aria-label="Actor and origin">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  Actor &amp; Origin
                </h3>
                <dl className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <dt className="text-xs text-slate-500 dark:text-slate-400 shrink-0">Email / Principal</dt>
                    <dd className="flex items-center gap-1.5 min-w-0">
                      <span className="text-xs text-slate-900 dark:text-slate-100 text-right truncate">
                        {selected.actorEmail ?? 'System'}
                      </span>
                      {selected.actorEmail && (
                        <CopyIconButton value={selected.actorEmail} ariaLabel="Copy actor email" />
                      )}
                    </dd>
                  </div>

                  {selected.actorUserId && (
                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                      <dt className="text-xs text-slate-500 dark:text-slate-400 shrink-0">Actor User ID</dt>
                      <dd className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate max-w-[260px] tabular-nums">
                          {selected.actorUserId}
                        </span>
                        <CopyIconButton value={selected.actorUserId} ariaLabel="Copy actor user ID" />
                      </dd>
                    </div>
                  )}

                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <dt className="text-xs text-slate-500 dark:text-slate-400 shrink-0">IP Address</dt>
                    <dd className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono text-xs text-slate-800 dark:text-slate-200 tabular-nums">
                        {selected.ip ?? 'Internal'}
                      </span>
                      {selected.ip && (
                        <CopyIconButton value={selected.ip} ariaLabel="Copy IP address" />
                      )}
                    </dd>
                  </div>

                  <div className="px-3.5 py-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-4">
                      <dt className="text-xs text-slate-500 dark:text-slate-400 shrink-0">Client</dt>
                      <dd className="text-xs text-slate-800 dark:text-slate-200 text-right">
                        {parseUserAgentSummary(selected.userAgent)}
                        {selected.userAgent && (
                          <button
                            type="button"
                            onClick={() => setShowRawUa((prev) => !prev)}
                            className="ml-2 text-[11px] font-medium text-[#1B6E1B] dark:text-emerald-400 hover:underline focus-visible:outline-2 focus-visible:outline-[#228B22] rounded"
                          >
                            {showRawUa ? 'Hide agent' : 'Raw agent'}
                          </button>
                        )}
                      </dd>
                    </div>
                    {showRawUa && selected.userAgent && (
                      <div className="flex items-start justify-between gap-2 font-mono text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5">
                        <p className="break-all leading-relaxed flex-1">{selected.userAgent}</p>
                        <CopyIconButton value={selected.userAgent} ariaLabel="Copy user agent" />
                      </div>
                    )}
                  </div>
                </dl>
              </section>

              {/* Target & Tracing */}
              <section aria-label="Target and tracing identifiers">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  Target &amp; Tracing
                </h3>
                <dl className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <dt className="text-xs text-slate-500 dark:text-slate-400 shrink-0">Target Type</dt>
                    <dd className="text-xs text-slate-900 dark:text-slate-100 text-right">
                      {humanizeEntityType(selected.entityType)}
                      <span className="ml-1.5 font-mono text-[11px] text-slate-400 dark:text-slate-500">
                        {selected.entityType}
                      </span>
                    </dd>
                  </div>

                  {selected.entityId && (
                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                      <dt className="text-xs text-slate-500 dark:text-slate-400 shrink-0">Target ID</dt>
                      <dd className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate max-w-[260px] tabular-nums">
                          {selected.entityId}
                        </span>
                        <CopyIconButton value={selected.entityId} ariaLabel="Copy target ID" />
                      </dd>
                    </div>
                  )}

                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <dt className="text-xs text-slate-500 dark:text-slate-400 shrink-0">Event ID</dt>
                    <dd className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate max-w-[260px] tabular-nums">
                        {selected.id}
                      </span>
                      <CopyIconButton value={selected.id} ariaLabel="Copy event ID" />
                    </dd>
                  </div>

                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <dt className="text-xs text-slate-500 dark:text-slate-400 shrink-0">Request ID</dt>
                    <dd className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate max-w-[260px] tabular-nums">
                        {selected.requestId}
                      </span>
                      <CopyIconButton value={selected.requestId} ariaLabel="Copy request ID" />
                    </dd>
                  </div>

                  {selectedHasScopeIds && (
                    <>
                      {selected.organizationId && (
                        <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                          <dt className="text-xs text-slate-500 dark:text-slate-400 shrink-0">Organization ID</dt>
                          <dd className="flex items-center gap-1.5 min-w-0">
                            <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate max-w-[260px] tabular-nums">
                              {selected.organizationId}
                            </span>
                            <CopyIconButton value={selected.organizationId} ariaLabel="Copy organization ID" />
                          </dd>
                        </div>
                      )}
                      {selected.schoolId && (
                        <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                          <dt className="text-xs text-slate-500 dark:text-slate-400 shrink-0">School ID</dt>
                          <dd className="flex items-center gap-1.5 min-w-0">
                            <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate max-w-[260px] tabular-nums">
                              {selected.schoolId}
                            </span>
                            <CopyIconButton value={selected.schoolId} ariaLabel="Copy school ID" />
                          </dd>
                        </div>
                      )}
                      {selected.campusId && (
                        <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                          <dt className="text-xs text-slate-500 dark:text-slate-400 shrink-0">Branch ID</dt>
                          <dd className="flex items-center gap-1.5 min-w-0">
                            <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate max-w-[260px] tabular-nums">
                              {selected.campusId}
                            </span>
                            <CopyIconButton value={selected.campusId} ariaLabel="Copy branch ID" />
                          </dd>
                        </div>
                      )}
                    </>
                  )}
                </dl>
              </section>

              {/* Metadata & Diffs */}
              <section aria-label="Event metadata">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Event Details &amp; Metadata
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

                {metadataView === 'json' ||
                !selected.metadata ||
                Object.keys(selected.metadata).length === 0 ? (
                  <pre className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-700 dark:text-slate-300 overflow-x-auto leading-relaxed">
                    {Object.keys(selected.metadata ?? {}).length === 0
                      ? 'No additional metadata recorded for this event.'
                      : JSON.stringify(selected.metadata, null, 2)}
                  </pre>
                ) : (
                  <div className="space-y-3">
                    {selectedMetaSections.diffs.length > 0 && (
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-900">
                        <p className="px-3.5 py-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/50 border-b border-slate-100 dark:border-slate-800">
                          Recorded changes
                        </p>
                        <div className="divide-y divide-slate-100 dark:divide-slate-800">
                          {selectedMetaSections.diffs.map((diff) => (
                            <div key={diff.key} className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                                  {diff.label}
                                </p>
                                <p className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                                  {diff.key}
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                                <span className="px-2 py-0.5 rounded bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400 line-through break-all">
                                  {formatMetadataValue(diff.previous)}
                                </span>
                                <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                                <span className="px-2 py-0.5 rounded bg-[#228B22]/10 text-[#1B6E1B] dark:bg-emerald-950/40 dark:text-emerald-400 break-all">
                                  {formatMetadataValue(diff.next)}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {selectedMetaSections.fields.length > 0 && (
                      <dl className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
                        {selectedMetaSections.fields.map((field) => (
                          <div key={field.key} className="px-3.5 py-2.5">
                            {isComplexValue(field.value) ? (
                              <div className="space-y-1.5">
                                <dt className="flex items-center justify-between gap-2">
                                  <span className="text-xs text-slate-500 dark:text-slate-400">
                                    {field.label}
                                  </span>
                                  <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                                    {field.key}
                                  </span>
                                </dt>
                                <dd>
                                  <pre className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] text-slate-700 dark:text-slate-300 overflow-x-auto leading-relaxed">
                                    {JSON.stringify(field.value, null, 2)}
                                  </pre>
                                </dd>
                              </div>
                            ) : (
                              <div className="flex items-start justify-between gap-4">
                                <dt className="shrink-0">
                                  <p className="text-xs text-slate-500 dark:text-slate-400">
                                    {field.label}
                                  </p>
                                  <p className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                                    {field.key}
                                  </p>
                                </dt>
                                <dd className="font-mono text-[11px] text-slate-800 dark:text-slate-200 text-right break-all pt-0.5">
                                  {formatMetadataValue(field.value)}
                                </dd>
                              </div>
                            )}
                          </div>
                        ))}
                      </dl>
                    )}
                  </div>
                )}
              </section>
            </div>

            {/* Modal Footer */}
            <footer className="px-5 py-3 sm:px-6 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  Event {selectedIndex + 1} of {filteredItems.length}
                </span>
                <span className="hidden sm:inline text-slate-300 dark:text-slate-700" aria-hidden="true">
                  |
                </span>
                <CopyButton
                  value={buildAuditSummaryText(selected)}
                  label="Copy summary"
                  className="h-8"
                />
                <button
                  type="button"
                  onClick={() => handleDownloadEventJson(selected)}
                  className="h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  <Download className="w-3 h-3" aria-hidden="true" />
                  <span>JSON</span>
                </button>
              </div>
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
          </div>
        </div>
      )}
      </div>
    </AppShell>
  );
}
