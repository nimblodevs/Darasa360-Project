import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  Download,
  Inbox,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { GradingScaleBandRecord } from '@shared/types.ts';
import { apiFetchBlob, downloadBlob } from '../../lib/api.ts';
import { useToast } from '../ToastProvider.tsx';
import { LoadingState } from '../LoadingState.tsx';
import { AcademicsIconButton, curriculumTextClass } from './academicsShared.tsx';

interface GradingScaleViewProps {
  bands: GradingScaleBandRecord[];
  curriculumCodes: string[];
  activeFilter: string;
  onFilterChange: (code: string) => void;
  loading: boolean;
  refreshing: boolean;
  canManage: boolean;
  canReset: boolean;
  onRefresh: () => void | Promise<unknown>;
  onAdd: () => void;
  onEdit: (band: GradingScaleBandRecord) => void;
  onDelete: (band: GradingScaleBandRecord) => void;
  onReset: () => void;
}

interface BandTone {
  barBg: string;
  barHover: string;
  gradeText: string;
  levelKey: string;
  levelTitle: string;
  rowHighlight: string;
}

function getBandTone(band: GradingScaleBandRecord): BandTone {
  const curr = band.curriculumCode.trim().toUpperCase();
  const g = band.grade.trim().toUpperCase();

  if (curr === 'CBE') {
    if (g.startsWith('EE')) {
      return {
        barBg: 'bg-[#228B22] dark:bg-[#2ea043]',
        barHover: 'hover:bg-[#1B6E1B] dark:hover:bg-[#3fb950]',
        gradeText: 'text-[#1B6E1B] dark:text-[#4ade80]',
        levelKey: 'EE',
        levelTitle: 'Exceeding Expectations',
        rowHighlight: 'bg-[#228B22]/[0.06] dark:bg-[#4ade80]/[0.08]',
      };
    }
    if (g.startsWith('ME')) {
      return {
        barBg: 'bg-[#008f8f] dark:bg-[#00A8A8]',
        barHover: 'hover:bg-[#007373] dark:hover:bg-[#26bcbc]',
        gradeText: 'text-[#007A7A] dark:text-[#2dd4bf]',
        levelKey: 'ME',
        levelTitle: 'Meeting Expectations',
        rowHighlight: 'bg-[#00A8A8]/[0.07] dark:bg-[#2dd4bf]/[0.08]',
      };
    }
    if (g.startsWith('AE')) {
      return {
        barBg: 'bg-[#d97706] dark:bg-[#f59e0b]',
        barHover: 'hover:bg-[#b45309] dark:hover:bg-[#fbbf24]',
        gradeText: 'text-[#b45309] dark:text-[#fbbf24]',
        levelKey: 'AE',
        levelTitle: 'Approaching Expectations',
        rowHighlight: 'bg-[#f59e0b]/[0.08] dark:bg-[#fbbf24]/[0.08]',
      };
    }
    return {
      barBg: 'bg-[#e05238] dark:bg-[#FF6347]',
      barHover: 'hover:bg-[#c43f27] dark:hover:bg-[#ff7a61]',
      gradeText: 'text-[#c43f27] dark:text-[#FF8A75]',
      levelKey: 'BE',
      levelTitle: 'Below Expectations',
      rowHighlight: 'bg-[#FF6347]/[0.07] dark:bg-[#FF8A75]/[0.08]',
    };
  }

  if (curr === 'IGCSE') {
    if (g === 'A*' || g === 'A') {
      return {
        barBg: 'bg-[#228B22] dark:bg-[#2ea043]',
        barHover: 'hover:bg-[#1B6E1B] dark:hover:bg-[#3fb950]',
        gradeText: 'text-[#1B6E1B] dark:text-[#4ade80]',
        levelKey: 'DIST',
        levelTitle: 'High Achievement',
        rowHighlight: 'bg-[#228B22]/[0.06] dark:bg-[#4ade80]/[0.08]',
      };
    }
    if (g === 'B' || g === 'C') {
      return {
        barBg: 'bg-[#008f8f] dark:bg-[#00A8A8]',
        barHover: 'hover:bg-[#007373] dark:hover:bg-[#26bcbc]',
        gradeText: 'text-[#007A7A] dark:text-[#2dd4bf]',
        levelKey: 'CREDIT',
        levelTitle: 'Credit / Good Pass',
        rowHighlight: 'bg-[#00A8A8]/[0.07] dark:bg-[#2dd4bf]/[0.08]',
      };
    }
    if (g === 'D' || g === 'E') {
      return {
        barBg: 'bg-[#d97706] dark:bg-[#f59e0b]',
        barHover: 'hover:bg-[#b45309] dark:hover:bg-[#fbbf24]',
        gradeText: 'text-[#b45309] dark:text-[#fbbf24]',
        levelKey: 'PASS',
        levelTitle: 'Standard Pass',
        rowHighlight: 'bg-[#f59e0b]/[0.08] dark:bg-[#fbbf24]/[0.08]',
      };
    }
    return {
      barBg: 'bg-[#e05238] dark:bg-[#FF6347]',
      barHover: 'hover:bg-[#c43f27] dark:hover:bg-[#ff7a61]',
      gradeText: 'text-[#c43f27] dark:text-[#FF8A75]',
      levelKey: 'LOW',
      levelTitle: 'Below Pass',
      rowHighlight: 'bg-[#FF6347]/[0.07] dark:bg-[#FF8A75]/[0.08]',
    };
  }

  return {
    barBg: 'bg-slate-600 dark:bg-slate-400',
    barHover: 'hover:bg-slate-700 dark:hover:bg-slate-300',
    gradeText: 'text-slate-800 dark:text-slate-200',
    levelKey: curr,
    levelTitle: curr,
    rowHighlight: 'bg-slate-100/80 dark:bg-slate-800/70',
  };
}

function extractSubDescriptor(label: string): string {
  const parenMatch = label.match(/\(([^)]+)\)\s*$/);
  if (parenMatch) return parenMatch[1].trim();
  return label;
}

function formatPoints(points: number | null): string {
  if (points === null || Number.isNaN(points)) return '—';
  return Number.isInteger(points) ? String(points) : points.toFixed(1);
}

interface BandGroup {
  key: string;
  title: string;
  code: string;
  rangeLabel: string;
  pointsLabel: string;
  rows: GradingScaleBandRecord[];
}

export function GradingScaleView({
  bands,
  curriculumCodes,
  activeFilter,
  onFilterChange,
  loading,
  refreshing,
  canManage,
  canReset,
  onRefresh,
  onAdd,
  onEdit,
  onDelete,
  onReset,
}: GradingScaleViewProps) {
  const { notify } = useToast();
  const [search, setSearch] = useState('');
  const [testScoreInput, setTestScoreInput] = useState('');
  const [hoveredBandId, setHoveredBandId] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<'csv' | 'xlsx' | null>(null);

  const isSingleCurriculum = activeFilter !== 'ALL';
  const showCbeGrouped = activeFilter === 'CBE';

  const visibleBands = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base =
      activeFilter === 'ALL'
        ? bands
        : bands.filter((b) => b.curriculumCode.toUpperCase() === activeFilter.toUpperCase());
    if (!q) return base;
    return base.filter(
      (b) =>
        b.grade.toLowerCase().includes(q) ||
        b.label.toLowerCase().includes(q) ||
        b.curriculumCode.toLowerCase().includes(q) ||
        (b.remark ?? '').toLowerCase().includes(q)
    );
  }, [bands, activeFilter, search]);

  const maxPointsInView = useMemo(() => {
    const numeric = visibleBands
      .map((b) => b.points)
      .filter((p): p is number => typeof p === 'number' && !Number.isNaN(p));
    return numeric.length > 0 ? Math.max(...numeric) : null;
  }, [visibleBands]);

  const parsedTestScore = useMemo<number | null>(() => {
    if (testScoreInput.trim() === '') return null;
    const n = Number(testScoreInput);
    if (!Number.isFinite(n) || n < 0 || n > 100) return null;
    return n;
  }, [testScoreInput]);

  // Bands strictly for the active single curriculum sorted ascending (0 -> 100) for the spectrum strip
  const spectrumBands = useMemo(() => {
    if (!isSingleCurriculum) return [];
    return bands
      .filter((b) => b.curriculumCode.toUpperCase() === activeFilter.toUpperCase())
      .slice()
      .sort((a, b) => a.minPercentage - b.minPercentage);
  }, [bands, activeFilter, isSingleCurriculum]);

  const matchedBand = useMemo<GradingScaleBandRecord | null>(() => {
    if (parsedTestScore === null || spectrumBands.length === 0) return null;
    return (
      spectrumBands.find(
        (b) => parsedTestScore >= b.minPercentage && parsedTestScore <= b.maxPercentage
      ) ?? null
    );
  }, [parsedTestScore, spectrumBands]);

  const activeHighlightId = hoveredBandId ?? matchedBand?.id ?? null;

  const groupedRows = useMemo<BandGroup[]>(() => {
    if (activeFilter === 'ALL') {
      const byCurr = new Map<string, GradingScaleBandRecord[]>();
      for (const b of visibleBands) {
        const key = b.curriculumCode.toUpperCase();
        const arr = byCurr.get(key) ?? [];
        arr.push(b);
        byCurr.set(key, arr);
      }
      return Array.from(byCurr.entries()).map(([curr, rows]) => {
        const min = Math.min(...rows.map((r) => r.minPercentage));
        const max = Math.max(...rows.map((r) => r.maxPercentage));
        const pts = rows.map((r) => r.points).filter((p): p is number => p !== null);
        return {
          key: curr,
          code: curr,
          title:
            curr === 'CBE'
              ? 'Kenyan CBE — 8-Level Achievement Scale'
              : curr === 'IGCSE'
                ? 'Cambridge IGCSE — Standard Scale'
                : curr,
          rangeLabel: `${min}% – ${max}%`,
          pointsLabel: pts.length > 0 ? `${Math.min(...pts)}–${Math.max(...pts)} pts` : '',
          rows,
        };
      });
    }

    if (showCbeGrouped) {
      const order = ['EE', 'ME', 'AE', 'BE'];
      const buckets = new Map<string, { title: string; rows: GradingScaleBandRecord[] }>();
      for (const b of visibleBands) {
        const tone = getBandTone(b);
        const existing = buckets.get(tone.levelKey) ?? { title: tone.levelTitle, rows: [] };
        existing.rows.push(b);
        buckets.set(tone.levelKey, existing);
      }
      return Array.from(buckets.entries())
        .sort(([a], [b]) => {
          const ia = order.indexOf(a);
          const ib = order.indexOf(b);
          if (ia === -1 && ib === -1) return a.localeCompare(b);
          if (ia === -1) return 1;
          if (ib === -1) return -1;
          return ia - ib;
        })
        .map(([key, bucket]) => {
          const min = Math.min(...bucket.rows.map((r) => r.minPercentage));
          const max = Math.max(...bucket.rows.map((r) => r.maxPercentage));
          const pts = bucket.rows.map((r) => r.points).filter((p): p is number => p !== null);
          return {
            key,
            code: key,
            title: bucket.title,
            rangeLabel: `${min}% – ${max}%`,
            pointsLabel:
              pts.length > 0
                ? pts.length === 1
                  ? `${pts[0]} pt`
                  : `${Math.min(...pts)}–${Math.max(...pts)} pts`
                : '',
            rows: bucket.rows,
          };
        });
    }

    return [
      {
        key: activeFilter,
        code: activeFilter,
        title: activeFilter,
        rangeLabel: '',
        pointsLabel: '',
        rows: visibleBands,
      },
    ];
  }, [activeFilter, showCbeGrouped, visibleBands]);

  const handleExport = async (format: 'csv' | 'xlsx') => {
    setExportOpen(false);
    if (visibleBands.length === 0) return;
    setExportingFormat(format);
    try {
      const headers = ['Curriculum', 'Grade', 'Descriptor', 'Min %', 'Max %', 'Points', 'Remark'];
      const rows = visibleBands.map((b) => [
        b.curriculumCode,
        b.grade,
        b.label,
        b.minPercentage,
        b.maxPercentage,
        formatPoints(b.points),
        b.remark ?? '',
      ]);
      const baseName =
        activeFilter === 'ALL' ? 'grading-scale' : `grading-scale-${activeFilter.toLowerCase()}`;
      const { blob, filename } = await apiFetchBlob('/exports/table', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          format,
          filename: baseName,
          title: activeFilter === 'ALL' ? 'Grading Scale' : `${activeFilter} Grading Scale`,
          subtitle: 'Percentage bands, descriptors, and grade points.',
          headers,
          rows,
        }),
      });
      downloadBlob(blob, filename ?? `${baseName}.${format}`);
      notify('success', format === 'xlsx' ? 'Grading scale exported to Excel.' : 'Grading scale exported to CSV.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to export grading scale.');
    } finally {
      setExportingFormat(null);
    }
  };

  return (
    <section className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
      {/* Header row */}
      <div className="px-4 sm:px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-col gap-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-baseline gap-2.5">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Grading Scale
              </h3>
              {!loading && (
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                  {visibleBands.length} {visibleBands.length === 1 ? 'band' : 'bands'}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {activeFilter === 'CBE'
                ? 'Official KNEC 8-level Kenya CBE achievement bands (EE1–BE2) with percentage cutoffs and grade points.'
                : activeFilter === 'IGCSE'
                  ? 'Cambridge IGCSE grade thresholds (A*–U) mapped to percentage bands and points.'
                  : 'Percentage cutoffs, descriptors, and grade points configured per curriculum track.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void onRefresh()}
              disabled={loading || refreshing}
              aria-label="Refresh grading scale"
              title="Refresh"
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[#228B22] dark:text-[#4ade80]' : ''}`}
              />
            </button>

            <div className="relative">
              <button
                type="button"
                disabled={visibleBands.length === 0 || Boolean(exportingFormat)}
                onClick={() => setExportOpen((o) => !o)}
                className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {exportingFormat ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#228B22]" />
                ) : (
                  <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                )}
                <span>Export</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>
              {exportOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-full mt-1.5 w-44 z-30 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleExport('xlsx')}
                    className="w-full px-3 py-2 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Excel (.xlsx)
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleExport('csv')}
                    className="w-full px-3 py-2 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    CSV (.csv)
                  </button>
                </div>
              )}
            </div>

            {canManage && canReset && (
              <button
                type="button"
                onClick={onReset}
                className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                <span>Reset defaults</span>
              </button>
            )}

            {canManage && (
              <button
                type="button"
                onClick={onAdd}
                className="h-9 px-3.5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add grade band</span>
              </button>
            )}
          </div>
        </div>

        {/* Segmented curriculum tabs + search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div
            role="tablist"
            aria-label="Select curriculum grading scale"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 self-start max-w-full overflow-x-auto"
          >
            {[...curriculumCodes, 'ALL'].map((code) => {
              const active = activeFilter === code;
              const label = code === 'ALL' ? 'All curricula' : code;
              return (
                <button
                  key={code}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onFilterChange(code)}
                  className={`px-3 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22] ${
                    active
                      ? 'bg-white dark:bg-slate-900 font-semibold text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="relative flex-1 md:max-w-xs">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              role="searchbox"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search grade, descriptor, or remark…"
              aria-label="Search grading scale"
              className="h-9 w-full pl-8 pr-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22] transition-colors"
            />
            {search && (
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
        </div>
      </div>

      {/* Interactive 0–100% spectrum bar + live score lookup (single-curriculum views) */}
      {isSingleCurriculum && spectrumBands.length > 0 && !loading && (
        <div className="px-4 sm:px-5 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/35">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-3">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
              <span className="font-medium text-slate-800 dark:text-slate-200">
                Score distribution (0–100%)
              </span>
              {activeFilter === 'CBE' && (
                <>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                  <span>EE 75–100</span>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                  <span>ME 41–74</span>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                  <span>AE 21–40</span>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                  <span>BE 0–20</span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              <label
                htmlFor="grading-score-lookup"
                className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap"
              >
                Test score
              </label>
              <div className="relative w-20">
                <input
                  id="grading-score-lookup"
                  type="number"
                  min={0}
                  max={100}
                  step="any"
                  placeholder="0–100"
                  value={testScoreInput}
                  onChange={(e) => setTestScoreInput(e.target.value)}
                  className="h-8 w-full pl-2.5 pr-6 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]"
                />
                <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 font-mono text-[11px] text-slate-400">
                  %
                </span>
              </div>
              {parsedTestScore !== null && matchedBand && (
                <div className="text-xs whitespace-nowrap flex items-center gap-1.5">
                  <span className={`font-mono font-bold ${getBandTone(matchedBand).gradeText}`}>
                    {matchedBand.grade}
                  </span>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {formatPoints(matchedBand.points)} pts
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="relative pt-1">
            <div className="flex h-9 w-full overflow-hidden rounded-lg bg-slate-200/70 dark:bg-slate-800 gap-px">
              {spectrumBands.map((band) => {
                const widthPct = Math.max(2, band.maxPercentage - band.minPercentage + 1);
                const tone = getBandTone(band);
                const isActive = activeHighlightId === band.id;
                const dimmed = activeHighlightId !== null && !isActive;
                return (
                  <button
                    key={band.id}
                    type="button"
                    onMouseEnter={() => setHoveredBandId(band.id)}
                    onMouseLeave={() => setHoveredBandId(null)}
                    onFocus={() => setHoveredBandId(band.id)}
                    onBlur={() => setHoveredBandId(null)}
                    onClick={() => setTestScoreInput(String(Math.round((band.minPercentage + band.maxPercentage) / 2)))}
                    title={`${band.grade} · ${band.minPercentage}%–${band.maxPercentage}% · ${formatPoints(band.points)} pts`}
                    aria-label={`${band.grade}: ${band.minPercentage} to ${band.maxPercentage} percent, ${formatPoints(band.points)} points`}
                    style={{ flexGrow: widthPct, flexBasis: 0 }}
                    className={`relative h-full transition-opacity duration-150 flex items-center justify-center text-[11px] font-mono font-bold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-white ${tone.barBg} ${tone.barHover} ${dimmed ? 'opacity-45' : 'opacity-100'}`}
                  >
                    <span className={widthPct < 9 ? 'hidden sm:inline' : ''}>{band.grade}</span>
                  </button>
                );
              })}
            </div>

            {parsedTestScore !== null && (
              <div
                aria-hidden="true"
                style={{ left: `${Math.max(0, Math.min(100, parsedTestScore))}%` }}
                className="pointer-events-none absolute top-0 bottom-0 -translate-x-1/2 w-0.5 bg-slate-950 dark:bg-white shadow-[0_0_0_1px_rgba(255,255,255,0.85)] dark:shadow-[0_0_0_1px_rgba(15,23,42,0.9)]"
              />
            )}

            <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] tabular-nums text-slate-400 dark:text-slate-500">
              <span>0%</span>
              <span>25%</span>
              <span>50%</span>
              <span>75%</span>
              <span>100%</span>
            </div>
          </div>
        </div>
      )}

      {/* Table body */}
      <div className="relative overflow-x-auto rounded-b-xl" aria-busy={loading || refreshing}>
        {refreshing && !loading && <LoadingState variant="overlay" label="Refreshing grading scale…" />}

        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50 text-[11px] font-semibold tracking-[0.02em] text-slate-500 dark:text-slate-400">
              {activeFilter === 'ALL' && <th scope="col" className="px-4 py-2.5 whitespace-nowrap">Track</th>}
              <th scope="col" className="px-4 sm:px-5 py-2.5 whitespace-nowrap">Band</th>
              <th scope="col" className="px-4 py-2.5 whitespace-nowrap">Performance Descriptor</th>
              <th scope="col" className="px-4 py-2.5 text-right whitespace-nowrap">Score Range</th>
              <th scope="col" className="px-4 py-2.5 whitespace-nowrap hidden md:table-cell">Coverage</th>
              <th scope="col" className="px-4 py-2.5 text-right whitespace-nowrap">Points</th>
              {canManage && <th scope="col" className="px-4 sm:px-5 py-2.5 text-right whitespace-nowrap">Actions</th>}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
            {loading ? (
              Array.from({ length: 8 }).map((_, idx) => (
                <tr key={idx} className="h-14">
                  <td colSpan={canManage ? (activeFilter === 'ALL' ? 7 : 6) : activeFilter === 'ALL' ? 6 : 5} className="px-5 py-3">
                    <div className="h-4 w-full rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                  </td>
                </tr>
              ))
            ) : visibleBands.length === 0 ? (
              <tr>
                <td
                  colSpan={canManage ? (activeFilter === 'ALL' ? 7 : 6) : activeFilter === 'ALL' ? 6 : 5}
                  className="px-6 py-12 text-center"
                >
                  <div className="mx-auto mb-3 w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                    <Inbox className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    No grading bands found
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                    Adjust your search, add a custom grade band, or restore the official defaults.
                  </p>
                </td>
              </tr>
            ) : (
              groupedRows.map((group) => {
                const showGroupHeader = activeFilter === 'ALL' || showCbeGrouped;
                return (
                  <React.Fragment key={group.key}>
                    {showGroupHeader && (
                      <tr className="bg-slate-50/70 dark:bg-slate-800/35">
                        <td
                          colSpan={
                            canManage
                              ? activeFilter === 'ALL'
                                ? 7
                                : 6
                              : activeFilter === 'ALL'
                                ? 6
                                : 5
                          }
                          className="px-4 sm:px-5 py-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2">
                              <span
                                className={`font-mono font-bold ${
                                  activeFilter === 'ALL'
                                    ? curriculumTextClass(group.code)
                                    : getBandTone(group.rows[0]).gradeText
                                }`}
                              >
                                {group.code}
                              </span>
                              <span className="font-semibold text-slate-800 dark:text-slate-200">
                                {group.title}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                              <span>{group.rangeLabel}</span>
                              {group.pointsLabel && (
                                <>
                                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                                  <span>{group.pointsLabel}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}

                    {group.rows.map((band) => {
                      const tone = getBandTone(band);
                      const isHighlighted = activeHighlightId === band.id;
                      const spanPct = Math.max(0, band.maxPercentage - band.minPercentage + 1);
                      const displayDescriptor = showCbeGrouped
                        ? extractSubDescriptor(band.label)
                        : band.label;

                      return (
                        <tr
                          key={band.id}
                          onMouseEnter={() => setHoveredBandId(band.id)}
                          onMouseLeave={() => setHoveredBandId(null)}
                          className={`transition-colors duration-150 ${
                            isHighlighted
                              ? tone.rowHighlight
                              : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          {activeFilter === 'ALL' && (
                            <td className="px-4 py-3 whitespace-nowrap">
                              <span
                                className={`font-mono text-xs font-semibold ${curriculumTextClass(band.curriculumCode)}`}
                              >
                                {band.curriculumCode}
                              </span>
                            </td>
                          )}

                          <td className="px-4 sm:px-5 py-3.5 whitespace-nowrap">
                            <span className={`font-mono text-sm font-bold tabular-nums ${tone.gradeText}`}>
                              {band.grade}
                            </span>
                          </td>

                          <td className="px-4 py-3.5 min-w-[220px] max-w-md">
                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100 leading-snug">
                              {displayDescriptor}
                            </p>
                            {band.remark && (
                              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 leading-snug">
                                {band.remark}
                              </p>
                            )}
                          </td>

                          <td className="px-4 py-3.5 text-right whitespace-nowrap">
                            <span className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {band.minPercentage}% – {band.maxPercentage}%
                            </span>
                            <p className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-400 dark:text-slate-500">
                              {spanPct} mark{spanPct === 1 ? '' : 's'} span
                            </p>
                          </td>

                          <td className="px-4 py-3.5 hidden md:table-cell w-44">
                            <div className="relative h-2 w-36 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                              <div
                                className={`absolute top-0 bottom-0 rounded-full transition-opacity duration-150 ${tone.barBg}`}
                                style={{
                                  left: `${Math.max(0, Math.min(100, band.minPercentage))}%`,
                                  width: `${Math.max(
                                    3,
                                    Math.min(100, band.maxPercentage - band.minPercentage + 1)
                                  )}%`,
                                }}
                              />
                            </div>
                          </td>

                          <td className="px-4 py-3.5 text-right whitespace-nowrap">
                            <span className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {formatPoints(band.points)}
                            </span>
                            {band.points !== null && maxPointsInView !== null && isSingleCurriculum && (
                              <span className="ml-1 font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                                / {formatPoints(maxPointsInView)}
                              </span>
                            )}
                          </td>

                          {canManage && (
                            <td className="px-4 sm:px-5 py-3.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <AcademicsIconButton
                                  label={`Edit ${band.curriculumCode} ${band.grade}`}
                                  onClick={() => onEdit(band)}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </AcademicsIconButton>
                                <AcademicsIconButton
                                  label={`Delete ${band.curriculumCode} ${band.grade}`}
                                  tone="danger"
                                  onClick={() => onDelete(band)}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </AcademicsIconButton>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
