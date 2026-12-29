import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';

export interface SearchFieldRenderHelpers {
  isActive: boolean;
  disabled: boolean;
  index: number;
  select: () => void;
}

export interface SearchFieldProps<T = never> {
  id?: string;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  value: string;
  onChange: (value: string) => void;
  onSearch?: (query: string) => void;
  debounceMs?: number;
  onClear?: () => void;
  onEnter?: (value: string) => void;
  onFocus?: () => void;
  clearOnEnter?: boolean;
  clearOnSelect?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  loading?: boolean;
  hasSearched?: boolean;
  error?: string | null;
  onRetry?: () => void;
  shortcutHint?: string;
  toolbarRight?: React.ReactNode;
  emptyHint?: React.ReactNode;
  results?: T[];
  getItemKey?: (item: T, index: number) => string;
  isItemDisabled?: (item: T) => boolean;
  onSelectItem?: (item: T) => void;
  renderItem?: (item: T, helpers: SearchFieldRenderHelpers) => React.ReactNode;
  resultsHeader?: React.ReactNode;
  emptyState?: React.ReactNode;
  loadingState?: React.ReactNode;
  showResults?: boolean;
  resultsVariant?: 'inline' | 'dropdown';
  maxResultsHeightClassName?: string;
  className?: string;
  inputWrapperClassName?: string;
  inputClassName?: string;
  resultsClassName?: string;
}

export function SearchField<T = never>({
  id,
  inputRef: externalInputRef,
  value,
  onChange,
  onSearch,
  debounceMs = 300,
  onClear,
  onEnter,
  onFocus,
  clearOnEnter = true,
  clearOnSelect = true,
  placeholder = 'Search…',
  ariaLabel,
  disabled = false,
  autoFocus = false,
  loading = false,
  hasSearched = false,
  error = null,
  onRetry,
  shortcutHint,
  toolbarRight,
  emptyHint,
  results,
  getItemKey,
  isItemDisabled,
  onSelectItem,
  renderItem,
  resultsHeader,
  emptyState,
  loadingState,
  showResults,
  resultsVariant = 'inline',
  maxResultsHeightClassName = 'max-h-72',
  className = '',
  inputWrapperClassName = 'relative flex-1',
  inputClassName = '',
  resultsClassName = '',
}: SearchFieldProps<T>) {
  const internalInputRef = useRef<HTMLInputElement>(null);
  const inputRef = externalInputRef ?? internalInputRef;
  const listboxId = useId();
  const [activeIndex, setActiveIndex] = useState(-1);
  const [isDebouncing, setIsDebouncing] = useState(false);
  const debounceTimerRef = useRef<number | null>(null);
  const lastEmittedSearchRef = useRef('');
  const onSearchRef = useRef(onSearch);
  onSearchRef.current = onSearch;

  const trimmed = value.trim();
  const hasResultsProp = results !== undefined;
  const resultList = results ?? [];

  const firstEnabledIndex = useMemo(() => {
    if (!hasResultsProp || resultList.length === 0) return -1;
    return resultList.findIndex((item) => !isItemDisabled?.(item));
  }, [hasResultsProp, resultList, isItemDisabled]);

  useEffect(() => {
    setActiveIndex(firstEnabledIndex);
  }, [firstEnabledIndex, trimmed]);

  useEffect(() => {
    if (!onSearchRef.current) {
      setIsDebouncing(false);
      return;
    }

    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    if (!trimmed) {
      setIsDebouncing(false);
      if (lastEmittedSearchRef.current !== '') {
        lastEmittedSearchRef.current = '';
        onSearchRef.current('');
      }
      return;
    }

    if (trimmed === lastEmittedSearchRef.current) {
      setIsDebouncing(false);
      return;
    }

    setIsDebouncing(true);
    const delay = Math.max(0, debounceMs);
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      setIsDebouncing(false);
      lastEmittedSearchRef.current = trimmed;
      onSearchRef.current?.(trimmed);
    }, delay);

    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [trimmed, debounceMs]);

  const clearField = () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    setIsDebouncing(false);
    if (lastEmittedSearchRef.current !== '') {
      lastEmittedSearchRef.current = '';
      onSearchRef.current?.('');
    }
    onChange('');
    onClear?.();
    setActiveIndex(-1);
  };

  const handleSelectItem = (item: T) => {
    if (isItemDisabled?.(item)) return;
    onSelectItem?.(item);
    if (clearOnSelect) {
      clearField();
    }
  };

  const moveActive = (delta: 1 | -1) => {
    if (resultList.length === 0) return;
    const enabledIndices = resultList
      .map((item, idx) => (!isItemDisabled?.(item) ? idx : -1))
      .filter((idx) => idx >= 0);
    if (enabledIndices.length === 0) return;

    const currentPos = enabledIndices.indexOf(activeIndex);
    if (currentPos === -1) {
      setActiveIndex(delta === 1 ? enabledIndices[0] : enabledIndices[enabledIndices.length - 1]);
      return;
    }
    const nextPos = (currentPos + delta + enabledIndices.length) % enabledIndices.length;
    setActiveIndex(enabledIndices[nextPos]);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && hasResultsProp && resultList.length > 0) {
      e.preventDefault();
      moveActive(1);
      return;
    }

    if (e.key === 'ArrowUp' && hasResultsProp && resultList.length > 0) {
      e.preventDefault();
      moveActive(-1);
      return;
    }

    if (e.key === 'Escape') {
      if (value) {
        e.preventDefault();
        e.stopPropagation();
        clearField();
      }
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();

      if (
        hasResultsProp &&
        activeIndex >= 0 &&
        activeIndex < resultList.length &&
        !isItemDisabled?.(resultList[activeIndex])
      ) {
        handleSelectItem(resultList[activeIndex]);
        return;
      }

      if (onEnter) {
        onEnter(value);
      }

      if (clearOnEnter && value) {
        clearField();
      } else if (trimmed && onSearchRef.current) {
        if (debounceTimerRef.current !== null) {
          window.clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = null;
        }
        setIsDebouncing(false);
        if (trimmed !== lastEmittedSearchRef.current) {
          lastEmittedSearchRef.current = trimmed;
          onSearchRef.current(trimmed);
        }
      }
    }
  };

  const effectiveHasSearched = hasSearched && !isDebouncing;
  const shouldShowResults =
    showResults !== undefined
      ? showResults
      : hasResultsProp &&
        trimmed.length > 0 &&
        (effectiveHasSearched || loading || Boolean(error) || resultList.length > 0);

  const containerPositionClass = resultsVariant === 'dropdown' ? 'relative' : '';
  const resultsContainerClass =
    resultsVariant === 'dropdown'
      ? `absolute left-0 right-0 top-[calc(100%+6px)] z-30 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl overflow-hidden ${resultsClassName}`
      : `rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden ${resultsClassName}`;

  const inputBaseClass =
    inputClassName ||
    'w-full h-10 pl-9 pr-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25 transition-colors disabled:opacity-60 disabled:cursor-not-allowed';

  return (
    <div className={`${containerPositionClass} ${toolbarRight ? 'space-y-4' : 'space-y-2.5'} ${className}`}>
      <div className={toolbarRight ? 'flex flex-wrap items-center justify-between gap-3' : undefined}>
        <div className={inputWrapperClassName}>
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            id={id}
            type="text"
            role={hasResultsProp ? 'combobox' : undefined}
            aria-expanded={hasResultsProp ? Boolean(shouldShowResults) : undefined}
            aria-controls={hasResultsProp ? listboxId : undefined}
            aria-autocomplete={hasResultsProp ? 'list' : undefined}
            aria-label={ariaLabel}
            autoFocus={autoFocus}
            disabled={disabled}
            value={value}
            onFocus={onFocus}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            className={inputBaseClass}
          />
          {loading ? (
            <Loader2
              className="w-4 h-4 text-slate-400 animate-spin absolute right-3 top-1/2 -translate-y-1/2"
              aria-label="Searching"
            />
          ) : value ? (
            <button
              type="button"
              onClick={() => {
                clearField();
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : shortcutHint ? (
            <kbd className="hidden sm:inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10px] font-mono font-semibold text-slate-400 dark:text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
              {shortcutHint}
            </kbd>
          ) : null}
        </div>
        {toolbarRight}
      </div>

      {trimmed.length === 0 && emptyHint ? emptyHint : null}

      {shouldShowResults && (
        <div id={listboxId} role="listbox" className={resultsContainerClass}>
          {resultsHeader}

          {error ? (
            <div className="px-4 py-6 text-center space-y-2">
              <p className="text-xs text-red-600 dark:text-red-400">{error}</p>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Retry
                </button>
              )}
            </div>
          ) : loading && resultList.length === 0 ? (
            loadingState ?? (
              <div className="px-4 py-4 text-xs text-slate-500 dark:text-slate-400">
                Searching…
              </div>
            )
          ) : resultList.length === 0 ? (
            effectiveHasSearched ? (
              emptyState ?? (
                <div className="px-4 py-4 text-xs text-slate-500 dark:text-slate-400">
                  No matching results found.
                </div>
              )
            ) : null
          ) : (
            <div className={`divide-y divide-slate-100 dark:divide-slate-800 ${maxResultsHeightClassName} overflow-y-auto`}>
              {resultList.map((item, index) => {
                const key = getItemKey ? getItemKey(item, index) : String(index);
                const itemDisabled = Boolean(isItemDisabled?.(item));
                const isActive = index === activeIndex && !itemDisabled;
                const select = () => handleSelectItem(item);
                return (
                  <div
                    key={key}
                    role="option"
                    aria-selected={isActive}
                    onMouseEnter={() => {
                      if (!itemDisabled) setActiveIndex(index);
                    }}
                  >
                    {renderItem ? renderItem(item, { isActive, disabled: itemDisabled, index, select }) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
