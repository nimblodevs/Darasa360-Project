import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface DepartmentGroup {
  label: string;
  items: string[];
}

export const DEPARTMENT_GROUPS: DepartmentGroup[] = [
  {
    label: 'Academic Departments',
    items: [
      'Mathematics',
      'Languages & Literature',
      'Integrated Sciences',
      'Biology',
      'Chemistry',
      'Physics',
      'Humanities & Social Studies',
      'ICT & Computer Studies',
      'Creative Arts & Music',
      'Business & Economics',
      'Technical & Pre-Technical Studies',
      'Early Years / Pre-Primary',
    ],
  },
  {
    label: 'School Leadership & Operations',
    items: [
      'Administration & Leadership',
      'Academics & Curriculum',
      'Finance & Accounts',
      'Admissions & Registry',
      'Examinations & Assessment',
      'Human Resources',
    ],
  },
  {
    label: 'Student Welfare & Campus',
    items: [
      'Guidance & Counselling',
      'Boarding & Hostel',
      'Sports & Co-curricular',
      'Library & Resources',
      'Health & Clinic',
      'Transport & Security',
      'Catering & Hospitality',
      'Maintenance & Facilities',
    ],
  },
];

interface FlatOption {
  value: string;
  group: string;
  isCustom?: boolean;
}

interface DepartmentComboboxProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  groups?: DepartmentGroup[];
}

export const DepartmentCombobox: React.FC<DepartmentComboboxProps> = ({
  id = 'staff-department',
  value,
  onChange,
  placeholder = 'Select or search department',
  disabled = false,
  invalid = false,
  groups = DEPARTMENT_GROUPS,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const allItems = useMemo(
    () => groups.flatMap((g) => g.items.map((item) => ({ value: item, group: g.label }))),
    [groups],
  );

  const trimmedQuery = query.trim();

  const filteredGroups = useMemo(() => {
    const q = trimmedQuery.toLowerCase();
    if (!q) return groups;
    return groups
      .map((group) => {
        const groupMatches = group.label.toLowerCase().includes(q);
        const items = groupMatches
          ? group.items
          : group.items.filter((item) => item.toLowerCase().includes(q));
        return { label: group.label, items };
      })
      .filter((group) => group.items.length > 0);
  }, [groups, trimmedQuery]);

  const hasExactMatch = useMemo(() => {
    if (!trimmedQuery) return true;
    const q = trimmedQuery.toLowerCase();
    return allItems.some((item) => item.value.toLowerCase() === q);
  }, [allItems, trimmedQuery]);

  const flatOptions = useMemo<FlatOption[]>(() => {
    const items: FlatOption[] = [];
    for (const group of filteredGroups) {
      for (const item of group.items) {
        items.push({ value: item, group: group.label });
      }
    }
    if (trimmedQuery && !hasExactMatch) {
      items.push({ value: trimmedQuery, group: 'Custom', isCustom: true });
    }
    return items;
  }, [filteredGroups, trimmedQuery, hasExactMatch]);

  const selectedGroup = useMemo(() => {
    if (!value) return null;
    const found = allItems.find((item) => item.value.toLowerCase() === value.toLowerCase());
    return found ? found.group : 'Custom';
  }, [allItems, value]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  useEffect(() => {
    if (open) {
      setActiveIndex(0);
      const timer = window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 10);
      return () => window.clearTimeout(timer);
    }
  }, [open]);

  useEffect(() => {
    if (activeIndex >= flatOptions.length) {
      setActiveIndex(Math.max(0, flatOptions.length - 1));
    }
  }, [flatOptions.length, activeIndex]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(`[data-option-index="${activeIndex}"]`);
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, open]);

  const handleSelect = (nextValue: string) => {
    onChange(nextValue);
    setOpen(false);
    setQuery('');
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange('');
    setQuery('');
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!disabled) setOpen(true);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setQuery('');
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (flatOptions.length > 0) {
        setActiveIndex((prev) => (prev + 1) % flatOptions.length);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (flatOptions.length > 0) {
        setActiveIndex((prev) => (prev - 1 + flatOptions.length) % flatOptions.length);
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      const chosen = flatOptions[activeIndex];
      if (chosen) {
        handleSelect(chosen.value);
      }
    }
  };

  let runningIndex = -1;

  return (
    <div ref={containerRef} className="relative" onKeyDown={handleKeyDown}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        className={`flex h-10 w-full items-center justify-between gap-2 rounded-lg border bg-white px-3 text-left text-sm transition-colors outline-none dark:bg-zinc-950 ${
          invalid
            ? 'border-red-400 focus:border-red-500 focus:ring-2 focus:ring-red-500/20 dark:border-red-700'
            : open
              ? 'border-[#228B22] ring-2 ring-[#228B22]/20 dark:border-emerald-500 dark:ring-emerald-500/20'
              : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-700 dark:hover:border-zinc-600'
        } ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
      >
        <div className="min-w-0 flex-1 truncate">
          {value ? (
            <span className="flex items-center gap-2 truncate">
              <span className="truncate font-medium text-zinc-900 dark:text-zinc-100">{value}</span>
              {selectedGroup && (
                <span className="hidden truncate text-xs text-zinc-400 sm:inline dark:text-zinc-500">
                  · {selectedGroup}
                </span>
              )}
            </span>
          ) : (
            <span className="text-zinc-400 dark:text-zinc-500">{placeholder}</span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {value && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              aria-label="Clear department"
              onClick={handleClear}
              className="rounded p-0.5 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
            >
              <X className="h-3.5 w-3.5" />
            </span>
          )}
          <ChevronDown
            className={`h-4 w-4 text-zinc-400 transition-transform dark:text-zinc-500 ${
              open ? 'rotate-180 text-[#1B6E1B] dark:text-emerald-400' : ''
            }`}
          />
        </div>
      </button>

      {open && (
        <div
          role="listbox"
          aria-labelledby={id}
          className="absolute left-0 right-0 z-50 mt-1.5 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-lg shadow-zinc-950/10 dark:border-zinc-700 dark:bg-zinc-900 dark:shadow-black/40"
        >
          <div className="flex items-center gap-2 border-b border-zinc-100 px-3 py-2 dark:border-zinc-800">
            <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400 dark:text-zinc-500" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIndex(0);
              }}
              placeholder="Search or type a custom department…"
              className="w-full bg-transparent text-sm text-zinc-900 placeholder:text-zinc-400 outline-none dark:text-zinc-100 dark:placeholder:text-zinc-500"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setQuery('');
                  searchInputRef.current?.focus();
                }}
                className="rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div ref={listRef} className="max-h-64 overflow-y-auto py-1">
            {filteredGroups.map((group) => (
              <div key={group.label} className="py-1">
                <div className="px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-zinc-400 dark:text-zinc-500">
                  {group.label}
                </div>
                {group.items.map((item) => {
                  runningIndex += 1;
                  const idx = runningIndex;
                  const isActive = idx === activeIndex;
                  const isSelected = value.toLowerCase() === item.toLowerCase();
                  return (
                    <button
                      key={item}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      data-option-index={idx}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleSelect(item)}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors ${
                        isActive
                          ? 'bg-emerald-50 text-[#165916] dark:bg-emerald-950/50 dark:text-emerald-200'
                          : isSelected
                            ? 'text-[#1B6E1B] dark:text-emerald-300'
                            : 'text-zinc-700 hover:bg-zinc-50 dark:text-zinc-200 dark:hover:bg-zinc-800/70'
                      }`}
                    >
                      <span className={isSelected ? 'font-semibold' : 'font-normal'}>{item}</span>
                      {isSelected && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[#1B6E1B] dark:text-emerald-400" />
                      )}
                    </button>
                  );
                })}
              </div>
            ))}

            {trimmedQuery && !hasExactMatch && (() => {
              runningIndex += 1;
              const idx = runningIndex;
              const isActive = idx === activeIndex;
              return (
                <div className="border-t border-zinc-100 py-1 dark:border-zinc-800">
                  <button
                    type="button"
                    role="option"
                    aria-selected={false}
                    data-option-index={idx}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleSelect(trimmedQuery)}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors ${
                      isActive
                        ? 'bg-emerald-50 text-[#165916] dark:bg-emerald-950/50 dark:text-emerald-200'
                        : 'text-zinc-700 dark:text-zinc-200'
                    }`}
                  >
                    <span className="truncate">
                      Use <span className="font-semibold">&ldquo;{trimmedQuery}&rdquo;</span>
                    </span>
                    <span className="shrink-0 text-xs text-zinc-400 dark:text-zinc-500">Custom</span>
                  </button>
                </div>
              );
            })()}

            {flatOptions.length === 0 && (
              <div className="px-3 py-6 text-center text-sm text-zinc-400 dark:text-zinc-500">
                No matching department found.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
