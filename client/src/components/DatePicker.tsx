import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';

export type DatePickerDisplayFormat = 'DD/MM/YYYY' | 'YYYY-MM-DD' | 'DD MMM YYYY';

export interface DatePickerProps {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  name?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  min?: string;
  max?: string;
  clearable?: boolean;
  displayFormat?: DatePickerDisplayFormat;
  size?: 'sm' | 'md';
  ariaLabel?: string;
  className?: string;
  yearRange?: { start: number; end: number };
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toIsoDate(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

function parseIsoDate(raw: string): { year: number; month: number; day: number } | null {
  if (!raw) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const check = new Date(year, month, day);
  if (check.getFullYear() !== year || check.getMonth() !== month || check.getDate() !== day) {
    return null;
  }
  return { year, month, day };
}

function getTodayIso(): string {
  const now = new Date();
  return toIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
}

function formatDisplayDate(value: string, format: DatePickerDisplayFormat): string {
  const parsed = parseIsoDate(value);
  if (!parsed) return value;
  const { year, month, day } = parsed;
  if (format === 'YYYY-MM-DD') {
    return `${year}-${pad2(month + 1)}-${pad2(day)}`;
  }
  if (format === 'DD/MM/YYYY') {
    return `${pad2(day)}/${pad2(month + 1)}/${year}`;
  }
  return `${pad2(day)} ${SHORT_MONTHS[month]} ${year}`;
}

export function DatePicker({
  value,
  onChange,
  id,
  name,
  placeholder = 'Select date',
  disabled = false,
  required = false,
  min,
  max,
  clearable,
  displayFormat = 'DD MMM YYYY',
  size = 'md',
  ariaLabel,
  className = '',
  yearRange,
}: DatePickerProps) {
  const canClear = clearable ?? !required;
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 288,
  });

  const todayIso = useMemo(() => getTodayIso(), []);
  const parsedValue = useMemo(() => parseIsoDate(value), [value]);

  const [viewYear, setViewYear] = useState<number>(() => {
    if (parsedValue) return parsedValue.year;
    return new Date().getFullYear();
  });
  const [viewMonth, setViewMonth] = useState<number>(() => {
    if (parsedValue) return parsedValue.month;
    return new Date().getMonth();
  });

  useEffect(() => {
    if (open) {
      const target = parsedValue ?? parseIsoDate(todayIso);
      if (target) {
        setViewYear(target.year);
        setViewMonth(target.month);
      }
    }
  }, [open, parsedValue, todayIso]);

  const years = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const minParsed = min ? parseIsoDate(min) : null;
    const maxParsed = max ? parseIsoDate(max) : null;
    const start = yearRange?.start ?? minParsed?.year ?? currentYear - 100;
    const end = yearRange?.end ?? maxParsed?.year ?? currentYear + 15;
    const list: number[] = [];
    for (let y = end; y >= start; y--) {
      list.push(y);
    }
    if (!list.includes(viewYear)) {
      list.push(viewYear);
      list.sort((a, b) => b - a);
    }
    return list;
  }, [min, max, yearRange, viewYear]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    const startWeekday = (firstDay.getDay() + 6) % 7; // Mon = 0 .. Sun = 6
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();

    const cells: Array<{
      iso: string;
      day: number;
      inCurrentMonth: boolean;
      isDisabled: boolean;
    }> = [];

    for (let i = startWeekday - 1; i >= 0; i--) {
      const day = daysInPrevMonth - i;
      const prevDate = new Date(viewYear, viewMonth - 1, day);
      const iso = toIsoDate(prevDate.getFullYear(), prevDate.getMonth(), prevDate.getDate());
      const isDisabled = Boolean((min && iso < min) || (max && iso > max));
      cells.push({ iso, day, inCurrentMonth: false, isDisabled });
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const iso = toIsoDate(viewYear, viewMonth, day);
      const isDisabled = Boolean((min && iso < min) || (max && iso > max));
      cells.push({ iso, day, inCurrentMonth: true, isDisabled });
    }

    const remaining = 42 - cells.length;
    for (let day = 1; day <= remaining; day++) {
      const nextDate = new Date(viewYear, viewMonth + 1, day);
      const iso = toIsoDate(nextDate.getFullYear(), nextDate.getMonth(), nextDate.getDate());
      const isDisabled = Boolean((min && iso < min) || (max && iso > max));
      cells.push({ iso, day, inCurrentMonth: false, isDisabled });
    }

    return cells;
  }, [viewYear, viewMonth, min, max]);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popoverWidth = 288;
    const estimatedHeight = 338;
    const margin = 8;

    let top = rect.bottom + 6;
    if (top + estimatedHeight > window.innerHeight - margin && rect.top - estimatedHeight - 6 > margin) {
      top = rect.top - estimatedHeight - 6;
    } else if (top + estimatedHeight > window.innerHeight - margin) {
      top = Math.max(margin, window.innerHeight - estimatedHeight - margin);
    }

    let left = rect.left;
    if (left + popoverWidth > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - popoverWidth - margin);
    }

    setPosition({ top, left, width: popoverWidth });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const handleReposition = (e: Event) => {
      if (popoverRef.current && e.target instanceof Node && popoverRef.current.contains(e.target)) {
        return;
      }
      updatePosition();
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, updatePosition]);

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleSelectDay = (iso: string) => {
    onChange(iso);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const todayDisabled = Boolean((min && todayIso < min) || (max && todayIso > max));
  const sizeClass = size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-xs';

  return (
    <div className={`relative w-full ${className}`}>
      {required && (
        <input
          type="text"
          tabIndex={-1}
          required
          aria-hidden="true"
          name={name}
          value={value}
          onChange={() => {}}
          className="sr-only pointer-events-none"
        />
      )}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-required={required || undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        className={`w-full ${sizeClass} inline-flex items-center justify-between gap-2 rounded-lg border bg-white dark:bg-slate-950 text-left transition-colors focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22] disabled:bg-slate-50 disabled:dark:bg-slate-900/60 disabled:text-slate-500 disabled:cursor-not-allowed ${
          open
            ? 'border-[#228B22] ring-2 ring-[#228B22]/25'
            : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
        }`}
      >
        <span className="inline-flex items-center gap-2 min-w-0">
          <Calendar className="w-3.5 h-3.5 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
          <span
            className={`truncate font-mono ${
              value
                ? 'text-slate-900 dark:text-slate-100'
                : 'text-slate-400 dark:text-slate-500 font-sans'
            }`}
          >
            {value ? formatDisplayDate(value, displayFormat) : placeholder}
          </span>
        </span>
        <span className="inline-flex items-center gap-1 shrink-0">
          {canClear && value && !disabled && (
            <span
              role="button"
              tabIndex={0}
              aria-label="Clear date"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  onChange('');
                }
              }}
              className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-3 h-3" aria-hidden="true" />
            </span>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </span>
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Date picker"
            style={{ top: position.top, left: position.left, width: position.width }}
            className="fixed z-[90] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-3 text-slate-900 dark:text-slate-100 select-none"
          >
            {/* Header: Month/Year selectors + arrows */}
            <div className="flex items-center justify-between gap-1.5 mb-3">
              <button
                type="button"
                aria-label="Previous month"
                onClick={goPrevMonth}
                className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              <div className="flex items-center gap-1.5 min-w-0">
                <select
                  aria-label="Month"
                  value={viewMonth}
                  onChange={(e) => setViewMonth(Number(e.target.value))}
                  className="h-7 px-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30"
                >
                  {MONTH_NAMES.map((m, idx) => (
                    <option key={m} value={idx}>
                      {m}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Year"
                  value={viewYear}
                  onChange={(e) => setViewYear(Number(e.target.value))}
                  className="h-7 px-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30"
                >
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                aria-label="Next month"
                onClick={goNextMonth}
                className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            {/* Weekday labels */}
            <div className="grid grid-cols-7 gap-1 mb-1">
              {WEEKDAYS.map((wd) => (
                <div
                  key={wd}
                  className="h-6 flex items-center justify-center text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500"
                >
                  {wd}
                </div>
              ))}
            </div>

            {/* Day grid */}
            <div className="grid grid-cols-7 gap-1">
              {calendarCells.map((cell) => {
                const isSelected = value === cell.iso;
                const isToday = todayIso === cell.iso;
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    disabled={cell.isDisabled}
                    onClick={() => handleSelectDay(cell.iso)}
                    className={`h-8 rounded-lg text-xs font-mono transition-colors flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed ${
                      isSelected
                        ? 'bg-[#228B22] text-white font-semibold hover:bg-[#1B6E1B]'
                        : isToday
                        ? 'ring-1 ring-[#228B22] text-[#1B6E1B] dark:text-emerald-300 font-semibold hover:bg-[#228B22]/10'
                        : cell.inCurrentMonth
                        ? 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                        : 'text-slate-400 dark:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>

            {/* Footer */}
            <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={todayDisabled}
                onClick={() => handleSelectDay(todayIso)}
                className="text-xs font-medium text-[#1B6E1B] dark:text-emerald-400 hover:underline disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Today
              </button>
              <div className="flex items-center gap-3">
                {canClear && value && (
                  <button
                    type="button"
                    onClick={() => {
                      onChange('');
                      setOpen(false);
                    }}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                >
                  Close
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
