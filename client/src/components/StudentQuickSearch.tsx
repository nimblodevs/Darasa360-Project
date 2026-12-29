import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Loader2,
  RotateCcw,
  Search,
  Users,
  X,
} from 'lucide-react';
import type { StudentStatus, StudentWithGuardians } from '@shared/types.ts';
import { apiFetch } from '../lib/api.ts';
import { useRouter } from '../lib/router.tsx';

export type QuickSearchStudent = StudentWithGuardians & {
  organizationName?: string;
  schoolName?: string;
};

export interface RecentStudentEntry {
  id: string;
  schoolId: string;
  fullName: string;
  admissionNumber: string;
  gradeLevel: string;
  stream: string | null;
  schoolName?: string;
  campusName?: string;
  status: StudentStatus;
  viewedAt: number;
}

const RECENT_STUDENTS_KEY = 'darasa360:recentStudents';
const MAX_RECENT_STUDENTS = 6;
const DEBOUNCE_MS = 180;
const SEARCH_LIMIT = 8;

const STATUS_LABEL: Record<StudentStatus, string> = {
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
  INACTIVE: 'Inactive',
  GRADUATED: 'Graduated',
  TRANSFERRED: 'Transferred',
  WITHDRAWN: 'Withdrawn',
};

function statusTextClass(status: StudentStatus): string {
  switch (status) {
    case 'ACTIVE':
      return 'text-[#228B22] dark:text-[#4ade80]';
    case 'SUSPENDED':
    case 'TRANSFERRED':
      return 'text-amber-700 dark:text-amber-400';
    case 'GRADUATED':
      return 'text-slate-700 dark:text-slate-300';
    case 'INACTIVE':
    case 'WITHDRAWN':
      return 'text-slate-500 dark:text-slate-400';
  }
}

export function formatSearchStudentName(
  student: Pick<StudentWithGuardians, 'firstName' | 'middleName' | 'lastName'>
): string {
  return [student.firstName, student.middleName, student.lastName]
    .filter(Boolean)
    .join(' ');
}

export function getSearchStudentInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function readRecentStudents(schoolId?: string | null): RecentStudentEntry[] {
  try {
    const raw = localStorage.getItem(RECENT_STUDENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (item): item is RecentStudentEntry =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as RecentStudentEntry).id === 'string' &&
        typeof (item as RecentStudentEntry).schoolId === 'string' &&
        typeof (item as RecentStudentEntry).fullName === 'string'
    );
    if (!schoolId) return valid.slice(0, MAX_RECENT_STUDENTS);
    return valid.filter((item) => item.schoolId === schoolId).slice(0, MAX_RECENT_STUDENTS);
  } catch {
    return [];
  }
}

export function recordRecentStudent(student: QuickSearchStudent): void {
  try {
    const existing = readRecentStudents();
    const entry: RecentStudentEntry = {
      id: student.id,
      schoolId: student.schoolId,
      fullName: formatSearchStudentName(student),
      admissionNumber: student.admissionNumber,
      gradeLevel: student.gradeLevel,
      stream: student.stream ?? null,
      schoolName: student.schoolName,
      campusName: student.campusName,
      status: student.status,
      viewedAt: Date.now(),
    };
    const next = [entry, ...existing.filter((item) => item.id !== entry.id)].slice(
      0,
      MAX_RECENT_STUDENTS
    );
    localStorage.setItem(RECENT_STUDENTS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

interface StudentQuickSearchProps {
  schoolId: string;
  isAllSchools?: boolean;
  isMultiCampus?: boolean;
  currentStudentId?: string;
  placeholder?: string;
  enableSlashShortcut?: boolean;
  onRecentChange?: (entries: RecentStudentEntry[]) => void;
  onBrowseAll?: () => void;
  className?: string;
}

export function StudentQuickSearch({
  schoolId,
  isAllSchools = false,
  isMultiCampus = false,
  currentStudentId,
  placeholder = 'Search by name, admission no., NEMIS UPI, grade, stream, or guardian…',
  enableSlashShortcut = false,
  onRecentChange,
  onBrowseAll,
  className = '',
}: StudentQuickSearchProps) {
  const { navigate } = useRouter();
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<QuickSearchStudent[]>([]);
  const [totalMatches, setTotalMatches] = useState(0);
  const [recent, setRecent] = useState<RecentStudentEntry[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const trimmedQuery = query.trim();
  const canSearch = isAllSchools || Boolean(schoolId);
  const showSchoolOrCampus = isAllSchools || isMultiCampus;

  const refreshRecent = useCallback(() => {
    const next = readRecentStudents(isAllSchools ? null : schoolId || null).filter(
      (item) => item.id !== currentStudentId
    );
    setRecent(next);
    onRecentChange?.(next);
  }, [isAllSchools, schoolId, currentStudentId, onRecentChange]);

  useEffect(() => {
    refreshRecent();
  }, [refreshRecent]);

  // Reset search results when school scope changes
  useEffect(() => {
    abortRef.current?.abort();
    setResults([]);
    setTotalMatches(0);
    setError(null);
    setHasSearched(false);
    setActiveIndex(-1);
  }, [schoolId, isAllSchools]);

  const executeSearch = useCallback(
    async (term: string) => {
      const cleaned = term.trim();
      if (!cleaned || !canSearch) {
        abortRef.current?.abort();
        setResults([]);
        setTotalMatches(0);
        setLoading(false);
        setError(null);
        setHasSearched(false);
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const seq = ++requestSeqRef.current;

      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          search: cleaned,
          limit: String(SEARCH_LIMIT),
        });
        const endpoint = isAllSchools
          ? `/platform/students?${params.toString()}`
          : `/schools/${encodeURIComponent(schoolId)}/students?${params.toString()}`;

        const data = await apiFetch<{
          items?: QuickSearchStudent[];
          students?: QuickSearchStudent[];
          total?: number;
        }>(endpoint, { signal: controller.signal });

        if (seq !== requestSeqRef.current) return;
        const rows = (data.items ?? data.students ?? []).filter(
          (item) => item.id !== currentStudentId
        );
        setResults(rows);
        setTotalMatches(typeof data.total === 'number' ? data.total : rows.length);
        setHasSearched(true);
        setActiveIndex(rows.length > 0 ? 0 : -1);
      } catch (err) {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return;
        setError(err instanceof Error ? err.message : 'Unable to search students right now.');
        setResults([]);
        setTotalMatches(0);
        setHasSearched(true);
        setActiveIndex(-1);
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [canSearch, isAllSchools, schoolId, currentStudentId]
  );

  // Debounced live search
  useEffect(() => {
    if (!trimmedQuery) {
      abortRef.current?.abort();
      setResults([]);
      setTotalMatches(0);
      setLoading(false);
      setError(null);
      setHasSearched(false);
      setActiveIndex(recent.length > 0 ? 0 : -1);
      return;
    }

    const timer = window.setTimeout(() => {
      void executeSearch(trimmedQuery);
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [trimmedQuery, executeSearch, recent.length]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  // Optional '/' global shortcut to focus search
  useEffect(() => {
    if (!enableSlashShortcut) return;
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      event.preventDefault();
      inputRef.current?.focus();
      setIsOpen(true);
    };
    document.addEventListener('keydown', handleGlobalKeyDown);
    return () => document.removeEventListener('keydown', handleGlobalKeyDown);
  }, [enableSlashShortcut]);

  // Dismiss dropdown on outside click
  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  const visibleItems = trimmedQuery ? results : recent;

  const openStudent = useCallback(
    (entry: QuickSearchStudent | RecentStudentEntry) => {
      if ('firstName' in entry) {
        recordRecentStudent(entry);
      } else {
        try {
          const existing = readRecentStudents();
          const updated: RecentStudentEntry = { ...entry, viewedAt: Date.now() };
          localStorage.setItem(
            RECENT_STUDENTS_KEY,
            JSON.stringify([updated, ...existing.filter((i) => i.id !== updated.id)].slice(0, MAX_RECENT_STUDENTS))
          );
        } catch {
          // ignore storage errors
        }
      }
      setIsOpen(false);
      setQuery('');
      setResults([]);
      setHasSearched(false);
      navigate(`/app/students/${encodeURIComponent(entry.id)}`);
    },
    [navigate]
  );

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      if (isOpen) {
        event.preventDefault();
        setIsOpen(false);
      } else if (query) {
        event.preventDefault();
        setQuery('');
      } else {
        inputRef.current?.blur();
      }
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!isOpen) setIsOpen(true);
      if (visibleItems.length > 0) {
        setActiveIndex((prev) => (prev + 1) % visibleItems.length);
      }
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!isOpen) setIsOpen(true);
      if (visibleItems.length > 0) {
        setActiveIndex((prev) => (prev <= 0 ? visibleItems.length - 1 : prev - 1));
      }
      return;
    }

    if (event.key === 'Enter' && isOpen && activeIndex >= 0 && activeIndex < visibleItems.length) {
      event.preventDefault();
      openStudent(visibleItems[activeIndex]);
    }
  };

  const handleClear = () => {
    abortRef.current?.abort();
    setQuery('');
    setResults([]);
    setTotalMatches(0);
    setError(null);
    setHasSearched(false);
    setActiveIndex(-1);
    inputRef.current?.focus();
    setIsOpen(true);
  };

  const showDropdown = isOpen && (Boolean(trimmedQuery) || recent.length > 0);
  const activeOptionId =
    showDropdown && activeIndex >= 0 && activeIndex < visibleItems.length
      ? `${listboxId}-opt-${activeIndex}`
      : undefined;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 pointer-events-none absolute left-3.5" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={showDropdown}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={activeOptionId}
          aria-label="Search students"
          disabled={!canSearch}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder={canSearch ? placeholder : 'Select a school to search students…'}
          className="w-full h-11 pl-10 pr-20 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-[#228B22] focus:ring-2 focus:ring-[#228B22]/20 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
        />
        <div className="absolute right-3 flex items-center gap-1.5">
          {loading && (
            <Loader2
              className="w-4 h-4 text-[#228B22] dark:text-[#4ade80] animate-spin"
              aria-label="Searching"
            />
          )}
          {query && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear search"
              className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          {enableSlashShortcut && !query && (
            <kbd className="hidden sm:inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10px] font-mono font-semibold text-slate-400 dark:text-slate-500">
              /
            </kbd>
          )}
        </div>
      </div>

      {showDropdown && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={trimmedQuery ? 'Matching students' : 'Recently viewed students'}
          className="absolute left-0 right-0 top-full mt-2 z-40 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg shadow-slate-900/10 dark:shadow-black/40 overflow-hidden"
        >
          {trimmedQuery ? (
            <>
              <div className="px-3.5 py-2 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/40">
                <span>
                  {loading
                    ? `Searching for "${trimmedQuery}"…`
                    : error
                      ? 'Search failed'
                      : results.length > 0
                        ? `Showing ${results.length}${totalMatches > results.length ? ` of ${totalMatches}` : ''} match${totalMatches === 1 ? '' : 'es'}`
                        : hasSearched
                          ? 'No matching students'
                          : 'Search results'}
                </span>
                <span className="hidden sm:inline text-slate-400 dark:text-slate-500">
                  ↑↓ to navigate · Enter to open
                </span>
              </div>

              {error ? (
                <div className="px-4 py-6 text-center">
                  <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>
                  <button
                    type="button"
                    onClick={() => void executeSearch(trimmedQuery)}
                    className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Try again
                  </button>
                </div>
              ) : results.length > 0 ? (
                <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {results.map((student, idx) => {
                    const fullName = formatSearchStudentName(student);
                    const primaryGuardian =
                      student.guardians?.find((g) => g.isPrimary) ?? student.guardians?.[0];
                    const isActive = idx === activeIndex;
                    const locationLabel = showSchoolOrCampus
                      ? [
                          isAllSchools ? student.schoolName : null,
                          student.campusName,
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      : '';
                    return (
                      <button
                        key={student.id}
                        id={`${listboxId}-opt-${idx}`}
                        role="option"
                        aria-selected={isActive}
                        type="button"
                        onMouseEnter={() => setActiveIndex(idx)}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => openStudent(student)}
                        className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition-colors ${
                          isActive
                            ? 'bg-[#228B22]/8 dark:bg-[#228B22]/15'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-9 h-9 rounded-lg bg-[#228B22]/10 dark:bg-[#228B22]/20 text-[#1B6E1B] dark:text-[#4ade80] font-display text-xs font-bold inline-flex items-center justify-center shrink-0">
                            {getSearchStudentInitials(fullName)}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {fullName}
                              </span>
                              <span className="font-mono text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                {student.admissionNumber}
                              </span>
                            </div>
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                              {[
                                student.gradeLevel,
                                student.stream ? `Stream ${student.stream}` : null,
                                locationLabel || null,
                                primaryGuardian ? `Guardian: ${primaryGuardian.fullName}` : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className={`text-[11px] font-medium ${statusTextClass(student.status)}`}>
                            {STATUS_LABEL[student.status]}
                          </span>
                          <ArrowRight
                            className={`w-3.5 h-3.5 transition-transform ${
                              isActive
                                ? 'text-[#1B6E1B] dark:text-[#4ade80] translate-x-0.5'
                                : 'text-slate-300 dark:text-slate-600'
                            }`}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : hasSearched && !loading ? (
                <div className="px-4 py-6 text-center">
                  <Users className="w-6 h-6 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-300">
                    No students found for "{trimmedQuery}"
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Try a name, admission number, NEMIS UPI, grade, stream, or guardian contact.
                  </p>
                  {onBrowseAll && (
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setIsOpen(false);
                        onBrowseAll();
                      }}
                      className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                    >
                      <span>Browse full Student List</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ) : null}

              {onBrowseAll && results.length > 0 && (
                <div className="px-3.5 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Click any student to open their full profile.
                  </span>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setIsOpen(false);
                      onBrowseAll();
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                  >
                    <span>Open Student List</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="px-3.5 py-2 border-b border-slate-100 dark:border-slate-800 flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/40">
                <Clock className="w-3.5 h-3.5" />
                <span>Recently viewed</span>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {recent.map((entry, idx) => {
                  const isActive = idx === activeIndex;
                  const meta = [
                    entry.gradeLevel,
                    entry.stream ? `Stream ${entry.stream}` : null,
                    showSchoolOrCampus
                      ? [isAllSchools ? entry.schoolName : null, entry.campusName]
                          .filter(Boolean)
                          .join(' · ')
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <button
                      key={entry.id}
                      id={`${listboxId}-opt-${idx}`}
                      role="option"
                      aria-selected={isActive}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => openStudent(entry)}
                      className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition-colors ${
                        isActive
                          ? 'bg-[#228B22]/8 dark:bg-[#228B22]/15'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-display text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                          {getSearchStudentInitials(entry.fullName)}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2">
                            <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                              {entry.fullName}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {entry.admissionNumber}
                            </span>
                          </div>
                          {meta && (
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                              {meta}
                            </p>
                          )}
                        </div>
                      </div>
                      <ArrowRight
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isActive
                            ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                            : 'text-slate-300 dark:text-slate-600'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
