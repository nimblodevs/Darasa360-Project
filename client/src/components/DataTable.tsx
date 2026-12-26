import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Search,
  X,
} from 'lucide-react';

export interface ColumnDef<T> {
  key: string;
  header: React.ReactNode;
  align?: 'left' | 'center' | 'right';
  className?: string;
  headerClassName?: string;
  sticky?: boolean;
  sortable?: boolean;
  sortValue?: (row: T) => string | number | boolean | null | undefined;
  render: (row: T) => React.ReactNode;
}

export interface DataTableGroup<T> {
  key: string;
  label: string;
  rows: T[];
}

export interface DataTableProps<T> {
  columns: ColumnDef<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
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
  /** Built-in search bar (uncontrolled or controlled) */
  searchable?: boolean;
  searchPlaceholder?: string;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchFilter?: (row: T, query: string) => boolean;
  /** Optional filter controls & right-aligned actions inside the header */
  toolbar?: React.ReactNode;
  actions?: React.ReactNode;
  /** Default sorting state */
  defaultSortKey?: string;
  defaultSortDirection?: 'asc' | 'desc';
  /** Layout controls */
  dense?: boolean;
  stickyHeader?: boolean;
  /** Optional client-side pagination (disabled when omitted or 0) */
  pageSize?: number;
  className?: string;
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

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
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
  searchable = false,
  searchPlaceholder = 'Search table…',
  searchValue,
  onSearchChange,
  searchFilter,
  toolbar,
  actions,
  defaultSortKey,
  defaultSortDirection = 'asc',
  dense = false,
  stickyHeader = false,
  pageSize = 0,
  className = '',
}: DataTableProps<T>) {
  const [internalSearch, setInternalSearch] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(defaultSortKey ?? null);
  const [sortDir, setSortDir] = useState<SortDirection>(defaultSortDirection);
  const [page, setPage] = useState(1);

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

  const paginationEnabled = !groups && pageSize > 0 && totalRows > pageSize;
  const totalPages = paginationEnabled ? Math.max(1, Math.ceil(totalRows / pageSize)) : 1;
  const currentPage = Math.min(page, totalPages);
  const startIdx = paginationEnabled ? (currentPage - 1) * pageSize : 0;
  const visibleRows = paginationEnabled
    ? sortedRows.slice(startIdx, startIdx + pageSize)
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

  const hasHeader = Boolean(title || description || showCount || searchable || toolbar || actions);
  const cellPad = dense ? 'px-3.5 py-2' : 'px-4 py-3';
  const headerPad = dense ? 'px-3.5 py-2' : 'px-4 py-2.5';
  const rowHeight = dense ? 'h-9' : 'h-11';

  const alignClass = (align?: 'left' | 'center' | 'right') => {
    if (align === 'right') return 'text-right';
    if (align === 'center') return 'text-center';
    return 'text-left';
  };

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
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onRowClick?.(row);
                }
              }
            : undefined
        }
        tabIndex={clickable ? 0 : undefined}
        role={clickable ? 'button' : undefined}
        className={`${rowHeight} transition-colors duration-150 ${
          clickable
            ? 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#228B22]'
            : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
        } ${customRowClass}`}
      >
        {columns.map((col) => (
          <td
            key={col.key}
            className={`${cellPad} text-slate-700 dark:text-slate-300 ${alignClass(col.align)} ${
              col.align === 'right' ? 'tabular-nums' : ''
            } ${
              col.sticky
                ? 'sticky left-0 z-10 bg-white dark:bg-slate-900'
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
      className={`w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden ${className}`}
    >
      {hasHeader && (
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-col gap-3">
          {(title || description || actions || showCount) && (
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
                      {totalRows} {totalRows === 1 && countLabel.endsWith('s') ? countLabel.slice(0, -1) : countLabel}
                    </span>
                  )}
                </div>
                {description && (
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 leading-snug">
                    {description}
                  </p>
                )}
              </div>
              {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
            </div>
          )}

          {(searchable || toolbar) && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              {searchable ? (
                <div className="relative flex-1 sm:max-w-xs">
                  <Search
                    className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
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
              {toolbar && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">{toolbar}</div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="w-full overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead className={stickyHeader ? 'sticky top-0 z-20' : undefined}>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900">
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
                    className={`${headerPad} text-xs font-semibold text-slate-600 dark:text-slate-400 whitespace-nowrap ${alignClass(col.align)} ${
                      col.sticky
                        ? 'sticky left-0 z-20 bg-slate-50 dark:bg-slate-900'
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
              Array.from({ length: skeletonRows }).map((_, idx) => (
                <tr key={`skeleton-${idx}`} className={rowHeight}>
                  {columns.map((col, colIdx) => (
                    <td key={col.key} className={cellPad}>
                      <div
                        className={`h-3.5 rounded bg-slate-100 dark:bg-slate-800 animate-pulse ${
                          col.align === 'right'
                            ? 'ml-auto w-14'
                            : colIdx === 0
                              ? 'w-3/4'
                              : 'w-2/3'
                        }`}
                      />
                    </td>
                  ))}
                </tr>
              ))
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

      {paginationEnabled && !loading && (
        <div className="px-4 sm:px-5 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <p className="tabular-nums">
            Showing <span className="font-medium text-slate-800 dark:text-slate-200">{startIdx + 1}</span>
            –
            <span className="font-medium text-slate-800 dark:text-slate-200">
              {Math.min(startIdx + pageSize, totalRows)}
            </span>{' '}
            of <span className="font-medium text-slate-800 dark:text-slate-200">{totalRows}</span>
          </p>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={currentPage <= 1}
              aria-label="Previous page"
              className="h-8 px-2.5 inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Prev</span>
            </button>
            <span className="px-2 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
              {currentPage} / {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage >= totalPages}
              aria-label="Next page"
              className="h-8 px-2.5 inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
