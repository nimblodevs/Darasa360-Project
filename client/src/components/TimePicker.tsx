import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Clock, X } from 'lucide-react';

export type TimePickerClockFormat = '24h' | '12h';

export interface TimePickerPreset {
  label: string;
  value: string;
}

export interface TimePickerProps {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  name?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  minuteStep?: number;
  presets?: TimePickerPreset[];
  showTimezoneBadge?: string;
  timezone?: string;
  clearable?: boolean;
  size?: 'sm' | 'md';
  defaultClockFormat?: TimePickerClockFormat;
  ariaLabel?: string;
  className?: string;
}

const CLOCK_FORMAT_STORAGE_KEY = 'darasa360-timepicker-format';
const CLOCK_FORMAT_EVENT = 'darasa:timepicker-format';

const DEFAULT_PRESETS: TimePickerPreset[] = [
  { label: '07:30', value: '07:30' },
  { label: '08:00', value: '08:00' },
  { label: '08:15', value: '08:15' },
  { label: '12:00', value: '12:00' },
  { label: '16:30', value: '16:30' },
  { label: '17:00', value: '17:00' },
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function parseTime(raw: string): { hour: number; minute: number } | null {
  if (!raw) return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(raw.trim());
  if (!match) return null;
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

function format12Hour(hour: number, minute: number): string {
  const period = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${pad2(minute)} ${period}`;
}

function formatPresetLabel(preset: TimePickerPreset, clockFormat: TimePickerClockFormat): string {
  if (clockFormat === '24h') return preset.label;
  const parsed = parseTime(preset.value);
  if (!parsed) return preset.label;
  return format12Hour(parsed.hour, parsed.minute);
}

function getCurrentTime(timezone?: string): string {
  try {
    if (timezone) {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: timezone,
        hourCycle: 'h23',
        hour: '2-digit',
        minute: '2-digit',
      }).formatToParts(new Date());
      const hh = parts.find((p) => p.type === 'hour')?.value ?? '08';
      const mm = parts.find((p) => p.type === 'minute')?.value ?? '00';
      return `${hh}:${mm}`;
    }
  } catch {
    // Fallback to browser local time
  }
  const now = new Date();
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
}

function readStoredClockFormat(fallback: TimePickerClockFormat): TimePickerClockFormat {
  try {
    const saved = window.localStorage.getItem(CLOCK_FORMAT_STORAGE_KEY);
    if (saved === '12h' || saved === '24h') return saved;
  } catch {
    // ignore storage access issues
  }
  return fallback;
}

export function TimePicker({
  value,
  onChange,
  id,
  name,
  placeholder = 'Select time',
  disabled = false,
  required = false,
  minuteStep = 5,
  presets = DEFAULT_PRESETS,
  showTimezoneBadge,
  timezone = 'Africa/Nairobi',
  clearable = false,
  size = 'md',
  defaultClockFormat = '24h',
  ariaLabel,
  className = '',
}: TimePickerProps) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const hourListRef = useRef<HTMLDivElement | null>(null);
  const minuteListRef = useRef<HTMLDivElement | null>(null);

  const [open, setOpen] = useState(false);
  const [clockFormat, setClockFormat] = useState<TimePickerClockFormat>(() =>
    readStoredClockFormat(defaultClockFormat)
  );
  const [position, setPosition] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 280,
  });

  useEffect(() => {
    const handleSync = (e: Event) => {
      const next = (e as CustomEvent<TimePickerClockFormat>).detail;
      if (next === '12h' || next === '24h') {
        setClockFormat(next);
      }
    };
    window.addEventListener(CLOCK_FORMAT_EVENT, handleSync);
    return () => window.removeEventListener(CLOCK_FORMAT_EVENT, handleSync);
  }, []);

  const updateClockFormat = (next: TimePickerClockFormat) => {
    setClockFormat(next);
    try {
      window.localStorage.setItem(CLOCK_FORMAT_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
    window.dispatchEvent(new CustomEvent<TimePickerClockFormat>(CLOCK_FORMAT_EVENT, { detail: next }));
  };

  const parsed = useMemo(() => parseTime(value), [value]);
  const selectedHour = parsed?.hour ?? 8;
  const selectedMinute = parsed?.minute ?? 0;
  const selectedPeriod: 'AM' | 'PM' = selectedHour >= 12 ? 'PM' : 'AM';
  const selectedHour12 = selectedHour % 12 === 0 ? 12 : selectedHour % 12;

  const hours24 = useMemo(() => Array.from({ length: 24 }, (_, i) => i), []);
  const hours12 = useMemo(() => [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], []);
  const minutes = useMemo(() => {
    const step = Math.max(1, Math.min(30, Math.floor(minuteStep)));
    const list: number[] = [];
    for (let m = 0; m < 60; m += step) {
      list.push(m);
    }
    if (parsed && !list.includes(parsed.minute)) {
      list.push(parsed.minute);
      list.sort((a, b) => a - b);
    }
    return list;
  }, [minuteStep, parsed]);

  const popoverWidth = clockFormat === '12h' ? 304 : 276;

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estimatedHeight = 344;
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
  }, [popoverWidth]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const scrollToActive = (container: HTMLDivElement | null) => {
      const target = container?.querySelector<HTMLButtonElement>('[data-active="true"]');
      if (target && container) {
        container.scrollTop = Math.max(
          0,
          target.offsetTop - container.clientHeight / 2 + target.offsetHeight / 2
        );
      }
    };
    scrollToActive(hourListRef.current);
    scrollToActive(minuteListRef.current);
  }, [open, clockFormat, updatePosition]);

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

  const setHour24 = (hour: number) => {
    onChange(`${pad2(hour)}:${pad2(selectedMinute)}`);
  };

  const setHour12 = (hour12: number) => {
    let h24 = hour12 % 12;
    if (selectedPeriod === 'PM') h24 += 12;
    onChange(`${pad2(h24)}:${pad2(selectedMinute)}`);
  };

  const setPeriod = (period: 'AM' | 'PM') => {
    if (period === selectedPeriod) return;
    const nextHour = period === 'PM' ? (selectedHour % 12) + 12 : selectedHour % 12;
    onChange(`${pad2(nextHour)}:${pad2(selectedMinute)}`);
  };

  const setMinute = (minute: number) => {
    onChange(`${pad2(selectedHour)}:${pad2(minute)}`);
  };

  const sizeClass = size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-xs';

  const triggerText = parsed
    ? clockFormat === '12h'
      ? format12Hour(parsed.hour, parsed.minute)
      : `${pad2(parsed.hour)}:${pad2(parsed.minute)}`
    : value || placeholder;

  const secondaryPreview = parsed
    ? clockFormat === '12h'
      ? `${pad2(parsed.hour)}:${pad2(parsed.minute)}`
      : format12Hour(parsed.hour, parsed.minute)
    : null;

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
          <Clock className="w-3.5 h-3.5 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
          <span
            className={`truncate font-mono ${
              value
                ? 'text-slate-900 dark:text-slate-100'
                : 'text-slate-400 dark:text-slate-500 font-sans'
            }`}
          >
            {triggerText}
          </span>
          {secondaryPreview && (
            <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500 hidden sm:inline">
              {secondaryPreview}
            </span>
          )}
        </span>
        <span className="inline-flex items-center gap-1.5 shrink-0">
          {showTimezoneBadge && (
            <span className="text-[10px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
              {showTimezoneBadge}
            </span>
          )}
          {clearable && value && !disabled && (
            <span
              role="button"
              tabIndex={0}
              aria-label="Clear time"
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
            aria-label="Time picker"
            style={{ top: position.top, left: position.left, width: position.width }}
            className="fixed z-[90] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-3 text-slate-900 dark:text-slate-100 select-none"
          >
            {/* Header: Active time readout + 24h / 12h selector */}
            <div className="flex items-center justify-between gap-2 mb-2.5 px-0.5">
              <div className="min-w-0">
                <div className="font-mono text-base font-semibold tracking-tight leading-tight text-slate-900 dark:text-slate-100">
                  {clockFormat === '12h'
                    ? format12Hour(selectedHour, selectedMinute)
                    : `${pad2(selectedHour)}:${pad2(selectedMinute)}`}
                </div>
                <div className="text-[10px] font-mono text-slate-400 dark:text-slate-500 leading-tight mt-0.5">
                  {clockFormat === '12h'
                    ? `${pad2(selectedHour)}:${pad2(selectedMinute)}`
                    : format12Hour(selectedHour, selectedMinute)}
                  {showTimezoneBadge ? ` · ${showTimezoneBadge}` : ''}
                </div>
              </div>

              <div
                role="group"
                aria-label="Clock format"
                className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5 shrink-0"
              >
                <button
                  type="button"
                  aria-pressed={clockFormat === '24h'}
                  onClick={() => updateClockFormat('24h')}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    clockFormat === '24h'
                      ? 'bg-white dark:bg-slate-950 text-[#1B6E1B] dark:text-emerald-400 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  24h
                </button>
                <button
                  type="button"
                  aria-pressed={clockFormat === '12h'}
                  onClick={() => updateClockFormat('12h')}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    clockFormat === '12h'
                      ? 'bg-white dark:bg-slate-950 text-[#1B6E1B] dark:text-emerald-400 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  12h
                </button>
              </div>
            </div>

            {/* Hour / Minute / (optional AM/PM) columns */}
            <div className={`grid gap-2 ${clockFormat === '12h' ? 'grid-cols-[1fr_1fr_64px]' : 'grid-cols-2'}`}>
              <div>
                <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                  {clockFormat === '12h' ? 'Hour (12h)' : 'Hour (24h)'}
                </div>
                <div
                  ref={hourListRef}
                  className="h-44 overflow-y-auto rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-1 space-y-0.5"
                >
                  {(clockFormat === '12h' ? hours12 : hours24).map((h) => {
                    const active = clockFormat === '12h' ? h === selectedHour12 : h === selectedHour;
                    return (
                      <button
                        key={h}
                        type="button"
                        data-active={active ? 'true' : 'false'}
                        onClick={() => (clockFormat === '12h' ? setHour12(h) : setHour24(h))}
                        className={`w-full h-7 rounded-md font-mono text-xs transition-colors flex items-center justify-center ${
                          active
                            ? 'bg-[#228B22] text-white font-semibold'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                        }`}
                      >
                        {pad2(h)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                  Minute
                </div>
                <div
                  ref={minuteListRef}
                  className="h-44 overflow-y-auto rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-1 space-y-0.5"
                >
                  {minutes.map((m) => {
                    const active = m === selectedMinute;
                    return (
                      <button
                        key={m}
                        type="button"
                        data-active={active ? 'true' : 'false'}
                        onClick={() => setMinute(m)}
                        className={`w-full h-7 rounded-md font-mono text-xs transition-colors flex items-center justify-center ${
                          active
                            ? 'bg-[#228B22] text-white font-semibold'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                        }`}
                      >
                        {pad2(m)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {clockFormat === '12h' && (
                <div>
                  <div className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500 text-center">
                    Period
                  </div>
                  <div className="h-44 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-1 flex flex-col gap-1">
                    {(['AM', 'PM'] as const).map((period) => {
                      const active = period === selectedPeriod;
                      return (
                        <button
                          key={period}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setPeriod(period)}
                          className={`flex-1 rounded-md text-xs font-semibold transition-colors flex items-center justify-center ${
                            active
                              ? 'bg-[#228B22] text-white'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                          }`}
                        >
                          {period}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Quick presets */}
            {presets.length > 0 && (
              <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex flex-wrap gap-1">
                  {presets.map((preset) => {
                    const active = value === preset.value;
                    return (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() => {
                          onChange(preset.value);
                          setOpen(false);
                          triggerRef.current?.focus();
                        }}
                        className={`px-2 py-0.5 rounded-md border font-mono text-[11px] transition-colors ${
                          active
                            ? 'border-[#228B22] bg-[#228B22]/10 text-[#1B6E1B] dark:text-emerald-300 font-medium'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-[#228B22]/60 hover:bg-[#228B22]/5'
                        }`}
                      >
                        {formatPresetLabel(preset, clockFormat)}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Footer */}
            <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  onChange(getCurrentTime(timezone));
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
                className="text-xs font-medium text-[#1B6E1B] dark:text-emerald-400 hover:underline"
              >
                Now
              </button>
              <div className="flex items-center gap-3">
                {clearable && value && (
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
                  onClick={() => {
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                  className="h-7 px-3 rounded-md bg-[#228B22] hover:bg-[#1B6E1B] text-xs font-semibold text-white transition-colors"
                >
                  Done
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
