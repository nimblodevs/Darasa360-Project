import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Inbox,
  Loader2,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { apiFetchBlob, downloadBlob } from '../lib/api.ts';
import { useDefaultExportFormat } from '../lib/authContext.tsx';
import { LoadingState, TableSkeletonRows } from './LoadingState.tsx';
import { useToast } from './ToastProvider.tsx';

export type ExportFormat = 'csv' | 'xlsx';

export interface ColumnDef<T> {
  key: string;
  header: React.ReactNode;
  align?: 'left' | 'center' | 'right';
  className?: string;
  headerClassName?: string;
  sticky?: boolean;
  sortable?: boolean;
  sortValue?: (row: T) => string | number | boolean | null | undefined;
  /** Override whether this column is included in built-in table exports (action columns are skipped by default). */
  exportable?: boolean;
  /** Optional plain-text header label for built-in table exports. */
  exportHeader?: string;
  /** Optional explicit cell value extractor for built-in table exports. */
  exportValue?: (row: T) => string | number | boolean | null | undefined;
  render: (row: T) => React.ReactNode;
}

export interface DataTableGroup<T> {
  key: string;
  label: string;
  rows: T[];
}

export interface DataTableExportConfig {
  onExport: (format: ExportFormat) => Promise<void> | void;
  exporting?: boolean;
  exportingFormat?: ExportFormat | null;
  disabled?: boolean;
  label?: string;
  /** Optional override for visible formats; defaults to active org's defaultExportFormat setting. */
  allowedFormats?: ExportFormat[];
}

export interface DataTableProps<T> {
  columns: ColumnDef<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  refreshing?: boolean;
  refreshingLabel?: string;
  onRefresh?: () => void | Promise<unknown>;
  skeletonRows?: number;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  onRowClick?: (row: T) => void;
  rowClassName?: (row: T) => string;
  /** Optional grouped sections (e.g., matrix views organized by category). */
  groups?: DataTableGroup<T>[];
  /** Integrated header metadata */
  title?: string;
  description?: string;
  showCount?: boolean;
  countLabel?: string;
  totalUnfilteredCount?: number;
  /** Built-in search bar (uncontrolled or controlled) */
  searchable?: boolean;
  searchPlaceholder?: string;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchFilter?: (row: T, query: string) => boolean;
  /** Optional filter controls & right-aligned actions inside the header */
  toolbar?: React.ReactNode;
  actions?: React.ReactNode;
  /** Optional server-backed CSV & Excel export override; when omitted, DataTable auto-exports visible columns & filtered rows. */
  exportConfig?: DataTableExportConfig;
  /** Optional filename base for built-in automatic exports. */
  exportFilename?: string;
  /** Optional report title for built-in Excel exports (defaults to table title). */
  exportTitle?: string;
  /** Optional report subtitle for built-in Excel exports (defaults to table description). */
  exportSubtitle?: string;
  /** Opt out of the built-in export button on this table. */
  disableExport?: boolean;
  /** Default sorting state */
  defaultSortKey?: string;
  defaultSortDirection?: 'asc' | 'desc';
  /** Layout controls */
  dense?: boolean;
  stickyHeader?: boolean;
  /** Optional client-side pagination */
  pageSize?: number;
  /** Choices for rows-per-page dropdown (defaults to [25, 50, 100, 150, 200, 250, 300]) */
  pageSizeOptions?: number[];
  /** Show pagination controls bar on non-grouped tables (defaults to true) */
  showPagination?: boolean;
  className?: string;
}

const DEFAULT_PAGE_SIZE_OPTIONS = [25, 50, 100, 150, 200, 250, 300];

function getPaginationItems(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const items: Array<number | 'ellipsis'> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) items.push('ellipsis');
  for (let i = start; i <= end; i += 1) {
    items.push(i);
  }
  if (end < total - 1) items.push('ellipsis');
  items.push(total);
  return items;
}

type SortDirection = 'asc' | 'desc';

function compareValues(a: unknown, b: unknown, dir: SortDirection): number {
  const mult = dir === 'asc' ? 1 : -1;
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return (a - b) * mult;
  if (typeof a === 'boolean' && typeof b === 'boolean') return (Number(a) - Number(b)) * mult;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' }) * mult;
}

const BLOCK_TAGS = new Set(['p', 'div', 'li', 'tr', 'br', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

function extractNodeText(node: React.ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') {
    const t = String(node).trim();
    return t === '×' || t === '✕' ? '' : t;
  }
  if (Array.isArray(node)) {
    return node.map(extractNodeText).filter(Boolean).join(' ');
  }
  if (!React.isValidElement(node)) return '';

  const props = node.props as Record<string, unknown> | undefined;
  if (!props) return '';
  if (props['aria-hidden'] === true || props['aria-hidden'] === 'true') return '';
  if (props['data-export-ignore'] !== undefined) return '';

  // Skip intrinsic UI chrome elements (icons, inputs, selects)
  if (typeof node.type === 'string') {
    const tag = node.type.toLowerCase();
    if (tag === 'svg' || tag === 'path' || tag === 'input' || tag === 'select' || tag === 'option') {
      return '';
    }
    const childText = extractNodeText(props.children as React.ReactNode);
    if (!childText) return '';
    if (BLOCK_TAGS.has(tag)) {
      return ` ${childText} `;
    }
    return childText;
  }

  // Skip custom React components (e.g. UserAvatar, VerifiedBadgeIcon) unless they wrap children
  return extractNodeText(props.children as React.ReactNode);
}

function normalizeExportCell(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/\s*·\s*/g, ' · ')
    .replace(/^(·\s*)+|(\s*·)+$/g, '')
    .trim();
}

function isColumnExportable<T>(col: ColumnDef<T>): boolean {
  if (col.exportable === false) return false;
  if (col.exportable === true) return true;
  const key = col.key.toLowerCase();
  if (key === 'action' || key === 'actions' || key === 'assign' || key === 'select') {
    return false;
  }
  const headerText =
    typeof col.header === 'string'
      ? col.header.trim().toLowerCase()
      : normalizeExportCell(extractNodeText(col.header)).toLowerCase();
  if (headerText === 'action' || headerText === 'actions') {
    return false;
  }
  return true;
}

function resolveColumnHeader<T>(col: ColumnDef<T>): string {
  if (col.exportHeader && col.exportHeader.trim()) return col.exportHeader.trim();
  if (typeof col.header === 'string' && col.header.trim()) return col.header.trim();
  const extracted = normalizeExportCell(extractNodeText(col.header));
  return extracted || col.key;
}

function ExportMenu({ config, rowCount }: { config: DataTableExportConfig; rowCount: number }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const orgExportFormat = useDefaultExportFormat();

  const availableFormats: ExportFormat[] = useMemo(() => {
    if (config.allowedFormats && config.allowedFormats.length > 0) {
      return config.allowedFormats;
    }
    if (orgExportFormat === 'xlsx') return ['xlsx'];
    if (orgExportFormat === 'csv') return ['csv'];
    return ['xlsx', 'csv'];
  }, [config.allowedFormats, orgExportFormat]);

  const showExcel = availableFormats.includes('xlsx');
  const showCsv = availableFormats.includes('csv');
  const isSingleFormat = availableFormats.length === 1;

  const isBusy = Boolean(config.exporting);
  const isDisabled = Boolean(config.disabled) || isBusy || rowCount === 0;

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const triggerExport = (format: ExportFormat) => {
    setOpen(false);
    void config.onExport(format);
  };

  return (
    <div ref={containerRef} className="relative inline-flex shrink-0">
      <button
        type="button"
        disabled={isDisabled}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
      >
        {isBusy ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1B6E1B] dark:text-[#4ade80]" />
        ) : (
          <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
        )}
        <span>
          {isBusy
            ? config.exportingFormat === 'xlsx'
              ? 'Exporting Excel…'
              : config.exportingFormat === 'csv'
                ? 'Exporting CSV…'
                : 'Exporting…'
            : config.label ?? 'Export'}
        </span>
        {!isBusy && (
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-150 ${
              open ? 'rotate-180' : ''
            }`}
          />
        )}
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Export table data"
          className="absolute right-0 top-full mt-1.5 w-52 z-40 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1.5 animate-modal-in"
        >
          {showExcel && (
            <button
              type="button"
              role="menuitem"
              onClick={() => triggerExport('xlsx')}
              className="w-full px-3 py-2 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center gap-2.5 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#228B22]"
            >
              <FileSpreadsheet className="w-4 h-4 text-[#1B6E1B] dark:text-[#4ade80] shrink-0" />
              <div className="min-w-0">
                <p className="font-medium leading-tight">Excel (.xlsx)</p>
                <p className="text-[11px] text-slate-400 dark:text-slate-500 leading-tight mt-0.5">
                  Formatted workbook
                </p>
              </div>
            </button>
          )}
          {showCsv && (
            <button
              type="button"
              role="menuitem"
              onClick={() => triggerExport('csv')}
              className="w-full px-3 py-2 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center gap-2.5 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#228B22]"
            >
              <FileText className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
              <div className="min-w-0">
                <p className="font-medium leading-tight">CSV (.csv)</p>
                <p className="text-[11px] text-slate-400 dark:text-slate-500 leading-tight mt-0.5">
                  Plain UTF-8 spreadsheet
                </p>
              </div>
            </button>
          )}
          {isSingleFormat && (
            <p className="mx-3 mt-1 pt-1.5 border-t border-slate-100 dark:border-slate-800 text-[10px] text-slate-400 dark:text-slate-500">
              Org default: {showExcel ? 'Excel only' : 'CSV only'}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  refreshing = false,
  refreshingLabel = 'Refreshing records…',
  onRefresh,
  skeletonRows = 5,
  emptyTitle = 'No records found',
  emptyDescription = 'Records matching your current scope and filters will appear here.',
  emptyAction,
  onRowClick,
  rowClassName,
  groups,
  title,
  description,
  showCount = false,
  countLabel = 'records',
  totalUnfilteredCount,
  searchable = false,
  searchPlaceholder = 'Search table…',
  searchValue,
  onSearchChange,
  searchFilter,
  toolbar,
  actions,
  exportConfig,
  exportFilename,
  exportTitle,
  exportSubtitle,
  disableExport = false,
  defaultSortKey,
  defaultSortDirection = 'asc',
  dense = false,
  stickyHeader = false,
  pageSize = 0,
  pageSizeOptions,
  showPagination = true,
  className = '',
}: DataTableProps<T>) {
  const { notify } = useToast();
  const [builtInExporting, setBuiltInExporting] = useState(false);
  const [builtInExportFormat, setBuiltInExportFormat] = useState<ExportFormat | null>(null);
  const resolvedPageSizeOptions = useMemo(() => {
    const base =
      pageSizeOptions && pageSizeOptions.length > 0 ? pageSizeOptions : DEFAULT_PAGE_SIZE_OPTIONS;
    const merged = new Set(base.filter((n) => n > 0));
    if (pageSize > 0) merged.add(pageSize);
    return Array.from(merged).sort((a, b) => a - b);
  }, [pageSizeOptions, pageSize]);

  const rowsPerPageSelectId = useId();
  const [internalSearch, setInternalSearch] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(defaultSortKey ?? null);
  const [sortDir, setSortDir] = useState<SortDirection>(defaultSortDirection);
  const [page, setPage] = useState(1);
  const [selectedPageSize, setSelectedPageSize] = useState<number>(() =>
    pageSize > 0 ? pageSize : resolvedPageSizeOptions[0] ?? 25
  );

  useEffect(() => {
    if (pageSize > 0) {
      setSelectedPageSize(pageSize);
      setPage(1);
    }
  }, [pageSize]);

  const isControlledSearch = searchValue !== undefined && onSearchChange !== undefined;
  const activeSearch = isControlledSearch ? searchValue : internalSearch;

  const setSearch = (next: string) => {
    if (isControlledSearch) {
      onSearchChange(next);
    } else {
      setInternalSearch(next);
    }
    setPage(1);
  };

  const activeSortColumn = useMemo(
    () => (sortKey ? columns.find((c) => c.key === sortKey && c.sortable) ?? null : null),
    [columns, sortKey]
  );

  const filteredRows = useMemo(() => {
    if (groups) return rows;
    const q = activeSearch.trim().toLowerCase();
    if (!q || isControlledSearch) return rows;
    if (searchFilter) {
      return rows.filter((row) => searchFilter(row, q));
    }
    return rows.filter((row) => {
      try {
        return JSON.stringify(row).toLowerCase().includes(q);
      } catch {
        return true;
      }
    });
  }, [rows, groups, activeSearch, isControlledSearch, searchFilter]);

  const sortedRows = useMemo(() => {
    if (groups || !activeSortColumn || !activeSortColumn.sortValue) return filteredRows;
    const getter = activeSortColumn.sortValue;
    return filteredRows.slice().sort((a, b) => compareValues(getter(a), getter(b), sortDir));
  }, [filteredRows, groups, activeSortColumn, sortDir]);

  const totalRows = groups
    ? groups.reduce((sum, g) => sum + g.rows.length, 0)
    : sortedRows.length;

  const effectivePageSize = selectedPageSize > 0 ? selectedPageSize : resolvedPageSizeOptions[0] ?? 25;
  const paginationEnabled = !groups && (showPagination || (pageSize > 0 && totalRows > effectivePageSize));
  const totalPages = paginationEnabled ? Math.max(1, Math.ceil(totalRows / effectivePageSize)) : 1;
  const currentPage = Math.min(page, totalPages);
  const startIdx = paginationEnabled ? (currentPage - 1) * effectivePageSize : 0;
  const endIdx = Math.min(startIdx + effectivePageSize, totalRows);
  const visibleRows = paginationEnabled
    ? sortedRows.slice(startIdx, startIdx + effectivePageSize)
    : sortedRows;

  const handleSort = (col: ColumnDef<T>) => {
    if (!col.sortable) return;
    if (sortKey === col.key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(col.key);
      setSortDir('asc');
    }
    setPage(1);
  };

  const [manualRefreshing, setManualRefreshing] = useState(false);
  const refreshTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
      }
    };
  }, []);

  const isRefreshing = Boolean(refreshing) || manualRefreshing;

  const handleRefreshClick = () => {
    if (!onRefresh || loading || isRefreshing) return;
    if (refreshTimerRef.current !== null) {
      window.clearTimeout(refreshTimerRef.current);
    }
    setManualRefreshing(true);
    const minVisible = new Promise<void>((resolve) => {
      refreshTimerRef.current = window.setTimeout(() => {
        refreshTimerRef.current = null;
        resolve();
      }, 350);
    });
    const maybePromise = Promise.resolve()
      .then(() => onRefresh())
      .catch(() => undefined);
    void Promise.all([minVisible, maybePromise]).finally(() => {
      if (isMountedRef.current) {
        setManualRefreshing(false);
      }
    });
  };

  const exportColumns = useMemo(
    () => columns.filter((c) => isColumnExportable(c)),
    [columns]
  );

  const builtInExportConfig: DataTableExportConfig | null = useMemo(() => {
    if (exportConfig || disableExport || exportColumns.length === 0) return null;
    return {
      exporting: builtInExporting,
      exportingFormat: builtInExportFormat,
      onExport: async (format: ExportFormat) => {
        const exportRowsSource = groups ? groups.flatMap((g) => g.rows) : sortedRows;
        if (exportRowsSource.length === 0) return;

        const headers = exportColumns.map((col) => resolveColumnHeader(col));
        const bodyRows = exportRowsSource.map((row) =>
          exportColumns.map((col) => {
            if (col.exportValue) {
              const explicit = col.exportValue(row);
              return explicit === undefined ? '' : explicit;
            }
            const rendered = col.render(row);
            const text = normalizeExportCell(extractNodeText(rendered));
            if (text) return text.slice(0, 4000);
            if (col.sortValue) {
              const fallback = col.sortValue(row);
              return fallback === undefined ? '' : fallback;
            }
            return '';
          })
        );

        const resolvedTitle =
          exportTitle || title || (typeof document !== 'undefined' ? document.title.split('—')[0].trim() : 'Export') || 'Table Export';
        const resolvedBaseName = exportFilename || resolvedTitle || 'darasa360-export';

        setBuiltInExporting(true);
        setBuiltInExportFormat(format);
        try {
          const { blob, filename } = await apiFetchBlob('/exports/table', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              format,
              filename: resolvedBaseName,
              title: resolvedTitle,
              subtitle: exportSubtitle || description || undefined,
              headers,
              rows: bodyRows,
            }),
          });
          downloadBlob(blob, filename ?? `${resolvedBaseName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${format}`);
          notify(
            'success',
            format === 'xlsx' ? 'Table exported to Excel.' : 'Table exported to CSV.'
          );
        } catch (err) {
          notify('error', err instanceof Error ? err.message : 'Unable to export table.');
        } finally {
          setBuiltInExporting(false);
          setBuiltInExportFormat(null);
        }
      },
    };
  }, [
    exportConfig,
    disableExport,
    exportColumns,
    builtInExporting,
    builtInExportFormat,
    groups,
    sortedRows,
    exportTitle,
    title,
    exportFilename,
    exportSubtitle,
    description,
    notify,
  ]);

  const activeExportConfig = exportConfig ?? builtInExportConfig;

  const hasHeader = Boolean(
    title ||
      description ||
      showCount ||
      searchable ||
      toolbar ||
      actions ||
      activeExportConfig ||
      onRefresh
  );
  const hasFooter = Boolean(
    !loading && (paginationEnabled || (showCount && totalRows > 0))
  );
  const hasTitleBlock = Boolean(title || description || showCount);
  const hasActionControls = Boolean(onRefresh || activeExportConfig || actions);
  const showTopMetaRow = hasTitleBlock;
  const showToolbarRow = Boolean(searchable || toolbar || (!hasTitleBlock && hasActionControls));

  const renderActionControls = () =>
    hasActionControls ? (
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {onRefresh && (
          <button
            type="button"
            onClick={handleRefreshClick}
            disabled={loading || isRefreshing}
            aria-label={isRefreshing ? 'Refreshing table' : 'Refresh table'}
            aria-busy={isRefreshing}
            title="Refresh"
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 disabled:cursor-not-allowed transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#228B22] dark:text-[#4ade80]' : ''}`} />
          </button>
        )}
        {activeExportConfig && <ExportMenu config={activeExportConfig} rowCount={totalRows} />}
        {actions}
      </div>
    ) : null;

  const cellPad = dense ? 'px-3.5 py-2' : 'px-4 py-3';
  const headerPad = dense ? 'px-3.5 py-2' : 'px-4 py-2.5';
  const rowHeight = dense ? 'h-9' : 'h-12';

  const alignClass = (align?: 'left' | 'center' | 'right') => {
    if (align === 'right') return 'text-right';
    if (align === 'center') return 'text-center';
    return 'text-left';
  };

  const formattedCountLabel =
    totalRows === 1 && countLabel.endsWith('s') ? countLabel.slice(0, -1) : countLabel;

  const renderDataRow = (row: T) => {
    const clickable = Boolean(onRowClick);
    const customRowClass = rowClassName ? rowClassName(row) : '';
    return (
      <tr
        key={rowKey(row)}
        onClick={clickable ? () => onRowClick?.(row) : undefined}
        onKeyDown={
          clickable
            ? (e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onRowClick?.(row);
                }
              }
            : undefined
        }
        tabIndex={clickable ? 0 : undefined}
        role={clickable ? 'button' : undefined}
        className={`group ${rowHeight} transition-colors duration-150 ${
          clickable
            ? 'cursor-pointer hover:bg-[#228B22]/[0.035] dark:hover:bg-[#4ade80]/[0.05] focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#228B22]'
            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
        } ${customRowClass}`}
      >
        {columns.map((col) => (
          <td
            key={col.key}
            className={`${cellPad} text-slate-700 dark:text-slate-300 ${alignClass(col.align)} ${
              col.align === 'right' ? 'tabular-nums' : ''
            } ${
              col.sticky
                ? `sticky left-0 z-10 bg-white dark:bg-slate-900 border-r border-slate-100 dark:border-slate-800/80 ${
                    clickable
                      ? 'group-hover:bg-[#f7fbf7] dark:group-hover:bg-[#131e19]'
                      : 'group-hover:bg-slate-50 dark:group-hover:bg-slate-800/70'
                  } transition-colors duration-150`
                : ''
            } ${col.className ?? ''}`}
          >
            {col.render(row)}
          </td>
        ))}
      </tr>
    );
  };

  return (
    <div
      className={`w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${className}`}
    >
      {hasHeader && (
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-col gap-3 rounded-t-xl bg-white dark:bg-slate-900">
          {showTopMetaRow && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="min-w-0">
                <div className="flex items-baseline gap-2.5 min-w-0">
                  {title && (
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {title}
                    </h3>
                  )}
                  {showCount && !loading && (
                    <span className="font-mono text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                      {totalRows} {formattedCountLabel}
                    </span>
                  )}
                </div>
                {description && (
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 leading-snug">
                    {description}
                  </p>
                )}
              </div>

              {renderActionControls()}
            </div>
          )}

          {showToolbarRow && (
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
              {searchable ? (
                <div className="relative w-full lg:flex-1 lg:min-w-[220px] lg:max-w-md">
                  <Search
                    className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    role="searchbox"
                    value={activeSearch}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={searchPlaceholder}
                    aria-label={searchPlaceholder}
                    className="h-9 w-full pl-8 pr-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22] transition-colors"
                  />
                  {activeSearch && (
                    <button
                      type="button"
                      onClick={() => setSearch('')}
                      aria-label="Clear search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ) : (
                <div />
              )}
              {(toolbar || (!hasTitleBlock && hasActionControls)) && (
                <div className="flex flex-wrap items-center lg:justify-end gap-2 min-w-0">
                  {toolbar}
                  {!hasTitleBlock && renderActionControls()}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div
        aria-busy={loading || isRefreshing}
        className={`relative w-full ${!hasHeader ? 'rounded-t-xl' : ''} ${!hasFooter ? 'rounded-b-xl' : ''}`}
      >
        {isRefreshing && !loading && (
          <LoadingState variant="overlay" label={refreshingLabel} />
        )}
        <div className={`w-full overflow-x-auto ${!hasHeader ? 'rounded-t-xl' : ''} ${!hasFooter ? 'rounded-b-xl' : ''}`}>
          <table className="w-full text-left border-collapse">
          <thead className={stickyHeader ? 'sticky top-0 z-20' : undefined}>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/50">
              {columns.map((col) => {
                const isSorted = activeSortColumn?.key === col.key;
                const ariaSort = col.sortable
                  ? isSorted
                    ? sortDir === 'asc'
                      ? 'ascending'
                      : 'descending'
                    : 'none'
                  : undefined;

                return (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={ariaSort}
                    className={`${headerPad} text-[11px] font-semibold tracking-[0.02em] text-slate-500 dark:text-slate-400 whitespace-nowrap ${alignClass(col.align)} ${
                      col.sticky
                        ? 'sticky left-0 z-20 bg-slate-50 dark:bg-slate-950 border-r border-slate-200/80 dark:border-slate-800'
                        : ''
                    } ${col.headerClassName ?? col.className ?? ''}`}
                  >
                    {col.sortable ? (
                      <button
                        type="button"
                        onClick={() => handleSort(col)}
                        className={`inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] rounded ${
                          col.align === 'right'
                            ? 'flex-row-reverse'
                            : col.align === 'center'
                              ? 'justify-center'
                              : ''
                        }`}
                      >
                        <span>{col.header}</span>
                        {isSorted ? (
                          sortDir === 'asc' ? (
                            <ArrowUp className="w-3 h-3 text-[#228B22] dark:text-[#4ade80] shrink-0" aria-hidden="true" />
                          ) : (
                            <ArrowDown className="w-3 h-3 text-[#228B22] dark:text-[#4ade80] shrink-0" aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-slate-300 dark:text-slate-600 shrink-0" aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
            {loading ? (
              <TableSkeletonRows
                columns={columns}
                rows={skeletonRows}
                cellPad={cellPad}
                rowHeight={rowHeight}
              />
            ) : groups ? (
              totalRows === 0 ? (
                <tr>
                  <td colSpan={columns.length} className="px-6 py-12 text-center">
                    <div className="mx-auto mb-3 w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 dark:text-slate-500">
                      <Inbox className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {emptyTitle}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                      {emptyDescription}
                    </p>
                    {emptyAction && <div className="mt-4">{emptyAction}</div>}
                  </td>
                </tr>
              ) : (
                groups.map((group) => (
                  <React.Fragment key={group.key}>
                    <tr className="bg-slate-50/70 dark:bg-slate-800/40">
                      <td
                        colSpan={columns.length}
                        className="px-4 py-2 font-display text-xs font-semibold text-slate-600 dark:text-slate-300"
                      >
                        {group.label}
                      </td>
                    </tr>
                    {group.rows.map(renderDataRow)}
                  </React.Fragment>
                ))
              )
            ) : visibleRows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-6 py-12 text-center">
                  <div className="mx-auto mb-3 w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 dark:text-slate-500">
                    <Inbox className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {emptyTitle}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                    {emptyDescription}
                  </p>
                  {emptyAction && <div className="mt-4">{emptyAction}</div>}
                </td>
              </tr>
            ) : (
              visibleRows.map(renderDataRow)
            )}
          </tbody>
          </table>
        </div>
      </div>

      {hasFooter && (
        <div className="px-4 sm:px-5 py-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/45 dark:bg-slate-950/30 rounded-b-xl flex flex-col sm:grid sm:grid-cols-[1fr_auto_1fr] sm:items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
          {paginationEnabled ? (
            <div className="flex flex-wrap items-center gap-3 sm:justify-self-start min-w-0">
              <div className="inline-flex items-center gap-2">
                <label
                  htmlFor={rowsPerPageSelectId}
                  className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap"
                >
                  Rows per page
                </label>
                <div className="relative inline-flex items-center">
                  <select
                    id={rowsPerPageSelectId}
                    aria-label="Rows per page"
                    value={effectivePageSize}
                    onChange={(e) => {
                      const nextSize = Number(e.target.value);
                      if (Number.isFinite(nextSize) && nextSize > 0) {
                        setSelectedPageSize(nextSize);
                        setPage(1);
                      }
                    }}
                    className="h-8 pl-2.5 pr-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium tabular-nums text-slate-800 dark:text-slate-200 appearance-none cursor-pointer hover:border-slate-300 dark:hover:border-slate-600 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22] transition-colors"
                  >
                    {resolvedPageSizeOptions.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2"
                    aria-hidden="true"
                  />
                </div>
              </div>

              <span
                className="hidden sm:inline-block h-4 w-px bg-slate-200 dark:bg-slate-700/80"
                aria-hidden="true"
              />

              <p className="tabular-nums whitespace-nowrap">
                {totalRows === 0 ? (
                  <>
                    Showing{' '}
                    <span className="font-medium text-slate-800 dark:text-slate-200">0</span>{' '}
                    {formattedCountLabel}
                  </>
                ) : (
                  <>
                    Showing{' '}
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {startIdx + 1}–{endIdx}
                    </span>{' '}
                    of{' '}
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {totalRows}
                    </span>{' '}
                    {formattedCountLabel}
                  </>
                )}
                {typeof totalUnfilteredCount === 'number' && totalUnfilteredCount > totalRows && (
                  <>
                    {' '}
                    <span className="text-slate-400 dark:text-slate-500">
                      (filtered from {totalUnfilteredCount})
                    </span>
                  </>
                )}
              </p>
            </div>
          ) : (
            <p className="tabular-nums sm:col-span-3">
              Showing{' '}
              <span className="font-medium text-slate-800 dark:text-slate-200">{totalRows}</span>{' '}
              {formattedCountLabel}
              {typeof totalUnfilteredCount === 'number' && totalUnfilteredCount > totalRows && (
                <>
                  {' '}
                  <span className="text-slate-400 dark:text-slate-500">
                    (filtered from {totalUnfilteredCount})
                  </span>
                </>
              )}
            </p>
          )}

          {paginationEnabled && (
            <>
              <nav
                aria-label="Table pagination"
                className="inline-flex flex-wrap items-center justify-center gap-1 sm:justify-self-center"
              >
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1}
                  aria-label="Previous page"
                  title="Previous page"
                  className="h-8 px-2.5 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white disabled:dark:hover:bg-slate-900 disabled:hover:border-slate-200 disabled:dark:hover:border-slate-700 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] whitespace-nowrap shrink-0"
                >
                  <ChevronLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Previous</span>
                </button>
                {getPaginationItems(currentPage, totalPages).map((item, idx) =>
                  item === 'ellipsis' ? (
                    <span
                      key={`ellipsis-${idx}`}
                      aria-hidden="true"
                      className="h-8 min-w-6 px-1 inline-flex items-center justify-center text-xs text-slate-400 dark:text-slate-500 select-none"
                    >
                      …
                    </span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setPage(item)}
                      aria-label={`Page ${item}`}
                      aria-current={item === currentPage ? 'page' : undefined}
                      className={`h-8 min-w-8 px-2 inline-flex items-center justify-center rounded-lg border text-xs font-medium tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] whitespace-nowrap shrink-0 ${
                        item === currentPage
                          ? 'bg-[#228B22] border-[#228B22] text-white'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      {item}
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages}
                  aria-label="Next page"
                  title="Next page"
                  className="h-8 px-2.5 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white disabled:dark:hover:bg-slate-900 disabled:hover:border-slate-200 disabled:dark:hover:border-slate-700 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] whitespace-nowrap shrink-0"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                </button>
              </nav>

              <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap text-center sm:text-right sm:justify-self-end">
                Page{' '}
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {currentPage}
                </span>{' '}
                of{' '}
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {totalPages}
                </span>
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
}
