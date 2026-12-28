import React, { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type {
  BulkCreateResult,
  CampusRecord,
  ClassRecord,
  GradeLevelRecord,
  SubjectCurriculumScope,
} from '@shared/types.ts';
import { useToast } from '../ToastProvider.tsx';
import { apiFetch } from '../../lib/api.ts';
import {
  AcademicsField,
  AcademicsModalFooter,
  AcademicsModalShell,
  curriculumTextClass,
} from './academicsShared.tsx';
import {
  formatBulkSummary,
  sanitizeCodeToken,
  STREAM_PRESETS,
  streamCodeSuffix,
} from './academicsPresets.ts';

interface ClassDraftRow {
  rowKey: string;
  gradeLevelId: string;
  gradeName: string;
  campusId: string;
  campusName: string;
  name: string;
  streamName: string;
  code: string;
  capacity: number;
}

export function BulkClassesModal({
  schoolId,
  gradeLevels,
  campuses,
  existingClasses,
  isStandalone,
  initialGradeId,
  onClose,
  onSaved,
}: {
  schoolId: string;
  gradeLevels: GradeLevelRecord[];
  campuses: CampusRecord[];
  existingClasses: ClassRecord[];
  isStandalone: boolean;
  initialGradeId?: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { notify } = useToast();
  const [submitting, setSubmitting] = useState(false);
  const [trackFilter, setTrackFilter] = useState<'ALL' | SubjectCurriculumScope>('ALL');
  const [selectedGradeIds, setSelectedGradeIds] = useState<string[]>(() =>
    initialGradeId && gradeLevels.some((g) => g.id === initialGradeId)
      ? [initialGradeId]
      : gradeLevels.slice(0, 3).map((g) => g.id)
  );
  const [selectedCampusIds, setSelectedCampusIds] = useState<string[]>(() =>
    campuses.length > 0 ? [campuses[0].id] : []
  );
  const [streamsInput, setStreamsInput] = useState('East, West');
  const [defaultCapacity, setDefaultCapacity] = useState(35);
  const [excludedKeys, setExcludedKeys] = useState<Set<string>>(() => new Set());
  const [overrides, setOverrides] = useState<
    Record<string, Partial<Pick<ClassDraftRow, 'name' | 'code' | 'capacity'>>>
  >({});

  const visibleGrades = useMemo(
    () =>
      (trackFilter === 'ALL'
        ? gradeLevels
        : gradeLevels.filter((g) => g.curriculumCode === trackFilter)
      )
        .slice()
        .sort((a, b) => a.sequenceOrder - b.sequenceOrder),
    [gradeLevels, trackFilter]
  );

  const existingKeys = useMemo(
    () =>
      new Set(existingClasses.map((c) => `${c.campusId}:${c.code.trim().toUpperCase()}`)),
    [existingClasses]
  );

  const parsedStreams = useMemo(() => {
    const raw = streamsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return Array.from(new Set(raw));
  }, [streamsInput]);

  const effectiveCampuses = useMemo(() => {
    if (isStandalone) return campuses.slice(0, 1);
    return campuses.filter((c) => selectedCampusIds.includes(c.id));
  }, [isStandalone, campuses, selectedCampusIds]);

  const generatedRows = useMemo<ClassDraftRow[]>(() => {
    const selectedGrades = gradeLevels
      .filter((g) => selectedGradeIds.includes(g.id))
      .sort((a, b) => a.sequenceOrder - b.sequenceOrder);

    const rows: ClassDraftRow[] = [];
    for (const campus of effectiveCampuses) {
      for (const grade of selectedGrades) {
        const streams = parsedStreams.length > 0 ? parsedStreams : [''];
        for (const stream of streams) {
          const rowKey = `${campus.id}:${grade.id}:${stream.toLowerCase()}`;
          if (excludedKeys.has(rowKey)) continue;
          const baseName = stream ? `${grade.name} ${stream}` : grade.name;
          const suffix = stream ? streamCodeSuffix(stream) : '';
          const baseCode = sanitizeCodeToken(suffix ? `${grade.code}-${suffix}` : grade.code);
          const patch = overrides[rowKey];
          rows.push({
            rowKey,
            gradeLevelId: grade.id,
            gradeName: grade.name,
            campusId: campus.id,
            campusName: campus.name,
            name: patch?.name ?? baseName,
            streamName: stream,
            code: patch?.code ?? baseCode,
            capacity: patch?.capacity ?? defaultCapacity,
          });
        }
      }
    }
    return rows;
  }, [
    gradeLevels,
    selectedGradeIds,
    effectiveCampuses,
    parsedStreams,
    excludedKeys,
    overrides,
    defaultCapacity,
  ]);

  const statusByKey = useMemo(() => {
    const map = new Map<string, 'exists' | 'duplicate' | 'ok'>();
    const seen = new Set<string>();
    for (const row of generatedRows) {
      const code = sanitizeCodeToken(row.code);
      const dedupeKey = `${row.campusId}:${code}`;
      if (!code) {
        map.set(row.rowKey, 'ok');
      } else if (existingKeys.has(dedupeKey)) {
        map.set(row.rowKey, 'exists');
      } else if (seen.has(dedupeKey)) {
        map.set(row.rowKey, 'duplicate');
      } else {
        seen.add(dedupeKey);
        map.set(row.rowKey, 'ok');
      }
    }
    return map;
  }, [generatedRows, existingKeys]);

  const toggleGrade = (id: string) => {
    setExcludedKeys(new Set());
    setSelectedGradeIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleCampus = (id: string) => {
    setExcludedKeys(new Set());
    setSelectedCampusIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const validItems = useMemo(
    () =>
      generatedRows
        .filter((r) => r.name.trim().length > 0 && sanitizeCodeToken(r.code).length > 0)
        .map((r) => ({
          gradeLevelId: r.gradeLevelId,
          ...(!isStandalone ? { campusId: r.campusId } : {}),
          name: r.name.trim(),
          streamName: r.streamName || null,
          code: sanitizeCodeToken(r.code),
          capacity: r.capacity ? Math.max(1, Math.min(500, Number(r.capacity))) : null,
        })),
    [generatedRows, isStandalone]
  );

  const existingCount = useMemo(
    () => generatedRows.filter((r) => statusByKey.get(r.rowKey) === 'exists').length,
    [generatedRows, statusByKey]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (validItems.length === 0) {
      notify('error', 'Select at least one grade level and campus to generate classes.');
      return;
    }
    setSubmitting(true);
    try {
      const result = await apiFetch<BulkCreateResult<ClassRecord>>(
        `/schools/${schoolId}/classes/bulk`,
        {
          method: 'POST',
          body: JSON.stringify({ items: validItems }),
        }
      );
      const { tone, message } = formatBulkSummary(result, 'class', 'classes');
      await onSaved();
      notify(tone, message);
      if (result.summary.failed === 0) {
        onClose();
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to bulk-create classes.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AcademicsModalShell title="Bulk Add Classes & Streams" size="xl" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Grade Multi-Select */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                1. Select grade levels ({selectedGradeIds.length})
              </label>
              <div className="flex items-center gap-2 text-[11px]">
                <select
                  aria-label="Filter grades by curriculum"
                  value={trackFilter}
                  onChange={(e) =>
                    setTrackFilter(e.target.value as 'ALL' | SubjectCurriculumScope)
                  }
                  className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">All</option>
                  <option value="CBE">CBE</option>
                  <option value="IGCSE">IGCSE</option>
                  <option value="SHARED">Shared</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    setExcludedKeys(new Set());
                    setSelectedGradeIds(visibleGrades.map((g) => g.id));
                  }}
                  className="font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExcludedKeys(new Set());
                    setSelectedGradeIds([]);
                  }}
                  className="font-medium text-slate-500 hover:underline"
                >
                  Clear
                </button>
              </div>
            </div>
            <div className="max-h-40 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg p-2 flex flex-wrap gap-1.5 bg-slate-50/40 dark:bg-slate-950/40">
              {visibleGrades.map((g) => {
                const active = selectedGradeIds.includes(g.id);
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => toggleGrade(g.id)}
                    className={`px-2.5 py-1 text-xs rounded-md border transition-colors ${
                      active
                        ? 'border-[#228B22] bg-[#228B22]/10 text-[#1B6E1B] dark:text-[#4ade80] font-semibold'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                    }`}
                  >
                    {g.name}{' '}
                    <span className={`text-[10px] ${curriculumTextClass(g.curriculumCode)}`}>
                      ({g.curriculumCode})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Streams, Capacity & Campuses */}
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <AcademicsField label="2. Streams (comma-separated)" htmlFor="bulk-class-streams">
                  <input
                    id="bulk-class-streams"
                    type="text"
                    placeholder="East, West, North"
                    value={streamsInput}
                    onChange={(e) => {
                      setExcludedKeys(new Set());
                      setStreamsInput(e.target.value);
                    }}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                  />
                </AcademicsField>
              </div>
              <AcademicsField label="Capacity" htmlFor="bulk-class-capacity">
                <input
                  id="bulk-class-capacity"
                  type="number"
                  min={1}
                  max={500}
                  value={defaultCapacity}
                  onChange={(e) => setDefaultCapacity(Number(e.target.value) || 35)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {STREAM_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => {
                    setExcludedKeys(new Set());
                    setStreamsInput(preset.value);
                  }}
                  className="px-2 py-0.5 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 hover:border-[#228B22]/50 hover:text-[#1B6E1B] dark:hover:text-[#4ade80]"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {!isStandalone && campuses.length > 0 && (
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  3. Target campus(es)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {campuses.map((c) => {
                    const active = selectedCampusIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => toggleCampus(c.id)}
                        className={`px-2.5 py-1 text-xs rounded-md border transition-colors ${
                          active
                            ? 'border-[#228B22] bg-[#228B22]/10 text-[#1B6E1B] dark:text-[#4ade80] font-semibold'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                        }`}
                      >
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Live Preview Grid */}
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-200">
              Preview ({generatedRows.length} class{generatedRows.length === 1 ? '' : 'es'})
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {validItems.length} ready
              {existingCount > 0 ? ` · ${existingCount} existing code${existingCount === 1 ? '' : 's'} will be skipped` : ''}
            </span>
          </div>
          {generatedRows.length === 0 ? (
            <p className="px-4 py-6 text-xs text-slate-500 dark:text-slate-400 text-center">
              Select at least one grade level{!isStandalone ? ' and campus' : ''} above to preview classes.
            </p>
          ) : (
            <div className="overflow-x-auto max-h-[300px] overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2">Grade</th>
                    {!isStandalone && <th className="px-3 py-2">Campus</th>}
                    <th className="px-3 py-2">Class Name</th>
                    <th className="px-3 py-2 w-32">Code</th>
                    <th className="px-3 py-2 w-24">Capacity</th>
                    <th className="px-3 py-2 w-28">Check</th>
                    <th className="px-2 py-2 w-10" aria-label="Remove" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {generatedRows.map((row) => {
                    const status = statusByKey.get(row.rowKey) ?? 'ok';
                    return (
                      <tr
                        key={row.rowKey}
                        className={
                          status !== 'ok' ? 'bg-amber-50/60 dark:bg-amber-950/20' : undefined
                        }
                      >
                        <td className="px-3 py-1.5 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {row.gradeName}
                        </td>
                        {!isStandalone && (
                          <td className="px-3 py-1.5 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {row.campusName}
                          </td>
                        )}
                        <td className="px-3 py-1.5">
                          <input
                            type="text"
                            aria-label="Class name"
                            value={row.name}
                            onChange={(e) =>
                              setOverrides((prev) => ({
                                ...prev,
                                [row.rowKey]: { ...prev[row.rowKey], name: e.target.value },
                              }))
                            }
                            className="w-full px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            type="text"
                            aria-label="Class code"
                            value={row.code}
                            onChange={(e) =>
                              setOverrides((prev) => ({
                                ...prev,
                                [row.rowKey]: {
                                  ...prev[row.rowKey],
                                  code: e.target.value.toUpperCase(),
                                },
                              }))
                            }
                            className="w-full px-2 py-1 text-xs font-mono uppercase rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            type="number"
                            min={1}
                            max={500}
                            aria-label="Capacity"
                            value={row.capacity}
                            onChange={(e) =>
                              setOverrides((prev) => ({
                                ...prev,
                                [row.rowKey]: {
                                  ...prev[row.rowKey],
                                  capacity: Number(e.target.value),
                                },
                              }))
                            }
                            className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </td>
                        <td className="px-3 py-1.5 whitespace-nowrap">
                          {status === 'exists' ? (
                            <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                              Exists (skip)
                            </span>
                          ) : status === 'duplicate' ? (
                            <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                              Duplicate
                            </span>
                          ) : (
                            <span className="text-[11px] font-medium text-[#228B22] dark:text-[#4ade80]">
                              Ready
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setExcludedKeys((prev) => {
                                const next = new Set(prev);
                                next.add(row.rowKey);
                                return next;
                              })
                            }
                            aria-label="Exclude class"
                            className="p-1 text-slate-400 hover:text-[#FF6347] rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <AcademicsModalFooter
          submitting={submitting}
          submitLabel={`Create ${validItems.length} class${validItems.length === 1 ? '' : 'es'}`}
          onCancel={onClose}
        />
      </form>
    </AcademicsModalShell>
  );
}
