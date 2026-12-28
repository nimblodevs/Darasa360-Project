import React, { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { BulkCreateResult, GradeLevelRecord, SubjectCurriculumScope } from '@shared/types.ts';
import { useToast } from '../ToastProvider.tsx';
import { apiFetch } from '../../lib/api.ts';
import {
  AcademicsModalFooter,
  AcademicsModalShell,
} from './academicsShared.tsx';
import {
  formatBulkSummary,
  GRADE_PRESET_PACKS,
  sanitizeCodeToken,
  type GradePresetPack,
} from './academicsPresets.ts';

interface GradeDraftRow {
  rowId: string;
  name: string;
  code: string;
  curriculumCode: SubjectCurriculumScope;
  sequenceOrder: number;
}

let rowSeq = 0;
function nextRowId(): string {
  rowSeq += 1;
  return `grade-draft-${rowSeq}`;
}

export function BulkGradesModal({
  schoolId,
  existingGrades,
  defaultCurriculum,
  onClose,
  onSaved,
}: {
  schoolId: string;
  existingGrades: GradeLevelRecord[];
  defaultCurriculum: SubjectCurriculumScope;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { notify } = useToast();
  const [submitting, setSubmitting] = useState(false);

  const existingCodes = useMemo(
    () => new Set(existingGrades.map((g) => g.code.trim().toUpperCase())),
    [existingGrades]
  );

  const maxOrder = useMemo(
    () => existingGrades.reduce((max, g) => Math.max(max, g.sequenceOrder), 0),
    [existingGrades]
  );

  const [rows, setRows] = useState<GradeDraftRow[]>([
    {
      rowId: nextRowId(),
      name: '',
      code: '',
      curriculumCode: defaultCurriculum,
      sequenceOrder: maxOrder + 1,
    },
  ]);

  const applyPreset = (pack: GradePresetPack) => {
    setRows((prev) => {
      const cleaned = prev.filter((r) => r.name.trim() !== '' || r.code.trim() !== '');
      const presentCodes = new Set(cleaned.map((r) => sanitizeCodeToken(r.code)));
      let nextOrder = Math.max(
        maxOrder,
        ...cleaned.map((r) => (Number.isFinite(r.sequenceOrder) ? r.sequenceOrder : 0))
      );

      const additions: GradeDraftRow[] = [];
      for (const item of pack.items) {
        const code = sanitizeCodeToken(item.code);
        if (presentCodes.has(code)) continue;
        nextOrder += 1;
        presentCodes.add(code);
        additions.push({
          rowId: nextRowId(),
          name: item.name,
          code,
          curriculumCode: item.curriculumCode,
          sequenceOrder: nextOrder,
        });
      }

      if (additions.length === 0) {
        notify('success', `All grades from "${pack.label}" are already in the list.`);
        return prev;
      }
      return [...cleaned, ...additions];
    });
  };

  const addBlankRow = () => {
    setRows((prev) => {
      const lastOrder = prev.reduce(
        (max, r) => Math.max(max, Number.isFinite(r.sequenceOrder) ? r.sequenceOrder : 0),
        maxOrder
      );
      return [
        ...prev,
        {
          rowId: nextRowId(),
          name: '',
          code: '',
          curriculumCode: prev[prev.length - 1]?.curriculumCode ?? defaultCurriculum,
          sequenceOrder: lastOrder + 1,
        },
      ];
    });
  };

  const updateRow = (rowId: string, patch: Partial<GradeDraftRow>) => {
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));
  };

  const removeRow = (rowId: string) => {
    setRows((prev) => {
      const next = prev.filter((r) => r.rowId !== rowId);
      return next.length > 0
        ? next
        : [
            {
              rowId: nextRowId(),
              name: '',
              code: '',
              curriculumCode: defaultCurriculum,
              sequenceOrder: maxOrder + 1,
            },
          ];
    });
  };

  const statusByRowId = useMemo(() => {
    const batchCounts = new Map<string, number>();
    for (const r of rows) {
      const code = sanitizeCodeToken(r.code);
      if (code) batchCounts.set(code, (batchCounts.get(code) ?? 0) + 1);
    }
    const map = new Map<string, 'exists' | 'duplicate' | 'ok'>();
    const seen = new Set<string>();
    for (const r of rows) {
      const code = sanitizeCodeToken(r.code);
      if (!code) {
        map.set(r.rowId, 'ok');
      } else if (existingCodes.has(code)) {
        map.set(r.rowId, 'exists');
      } else if (seen.has(code)) {
        map.set(r.rowId, 'duplicate');
      } else {
        seen.add(code);
        map.set(r.rowId, 'ok');
      }
    }
    return map;
  }, [rows, existingCodes]);

  const validItems = useMemo(
    () =>
      rows
        .map((r) => ({
          name: r.name.trim(),
          code: sanitizeCodeToken(r.code),
          curriculumCode: r.curriculumCode,
          sequenceOrder: Math.max(1, Math.min(100, Number(r.sequenceOrder) || 1)),
        }))
        .filter((r) => r.name.length > 0 && r.code.length > 0),
    [rows]
  );

  const existingCount = useMemo(
    () => rows.filter((r) => statusByRowId.get(r.rowId) === 'exists').length,
    [rows, statusByRowId]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (validItems.length === 0) {
      notify('error', 'Add at least one grade level with a name and code.');
      return;
    }
    setSubmitting(true);
    try {
      const result = await apiFetch<BulkCreateResult<GradeLevelRecord>>(
        `/schools/${schoolId}/grades/bulk`,
        {
          method: 'POST',
          body: JSON.stringify({ items: validItems }),
        }
      );
      const { tone, message } = formatBulkSummary(result, 'grade level', 'grade levels');
      await onSaved();
      notify(tone, message);
      if (result.summary.failed === 0) {
        onClose();
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to bulk-create grade levels.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AcademicsModalShell title="Bulk Add Grade Levels" size="xl" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Quick-load curriculum preset packs
            </p>
            <button
              type="button"
              onClick={() =>
                setRows([
                  {
                    rowId: nextRowId(),
                    name: '',
                    code: '',
                    curriculumCode: defaultCurriculum,
                    sequenceOrder: maxOrder + 1,
                  },
                ])
              }
              className="text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            >
              Clear list
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {GRADE_PRESET_PACKS.map((pack) => (
              <button
                key={pack.id}
                type="button"
                onClick={() => applyPreset(pack)}
                className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 hover:border-[#228B22]/50 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] transition-colors"
              >
                + {pack.label}
              </button>
            ))}
          </div>
        </div>

        <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2 w-20">Order</th>
                  <th className="px-3 py-2">Grade Name</th>
                  <th className="px-3 py-2 w-36">Code</th>
                  <th className="px-3 py-2 w-32">Curriculum</th>
                  <th className="px-3 py-2 w-28">Check</th>
                  <th className="px-3 py-2 w-10" aria-label="Remove" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {rows.map((row) => {
                  const status = statusByRowId.get(row.rowId) ?? 'ok';
                  return (
                    <tr
                      key={row.rowId}
                      className={
                        status !== 'ok' ? 'bg-amber-50/60 dark:bg-amber-950/20' : undefined
                      }
                    >
                      <td className="px-3 py-1.5">
                        <input
                          type="number"
                          min={1}
                          max={100}
                          aria-label="Sequence order"
                          value={row.sequenceOrder}
                          onChange={(e) =>
                            updateRow(row.rowId, { sequenceOrder: Number(e.target.value) })
                          }
                          className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        <input
                          type="text"
                          placeholder="e.g., Grade 8"
                          aria-label="Grade name"
                          value={row.name}
                          onChange={(e) => updateRow(row.rowId, { name: e.target.value })}
                          className="w-full px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        <input
                          type="text"
                          placeholder="GR8"
                          aria-label="Grade code"
                          value={row.code}
                          onChange={(e) =>
                            updateRow(row.rowId, { code: e.target.value.toUpperCase() })
                          }
                          className="w-full px-2 py-1.5 text-xs font-mono uppercase rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        <select
                          aria-label="Curriculum track"
                          value={row.curriculumCode}
                          onChange={(e) =>
                            updateRow(row.rowId, {
                              curriculumCode: e.target.value as SubjectCurriculumScope,
                            })
                          }
                          className="w-full px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <option value="CBE">CBE</option>
                          <option value="IGCSE">IGCSE</option>
                          <option value="SHARED">Shared</option>
                        </select>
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
                        ) : row.name.trim() && row.code.trim() ? (
                          <span className="text-[11px] font-medium text-[#228B22] dark:text-[#4ade80]">
                            Ready
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <button
                          type="button"
                          onClick={() => removeRow(row.rowId)}
                          aria-label="Remove row"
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
          <div className="px-3 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={addBlankRow}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add row</span>
            </button>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {validItems.length} ready
              {existingCount > 0 ? ` · ${existingCount} existing code${existingCount === 1 ? '' : 's'} will be skipped` : ''}
            </span>
          </div>
        </div>

        <AcademicsModalFooter
          submitting={submitting}
          submitLabel={`Save ${validItems.length} grade${validItems.length === 1 ? '' : 's'}`}
          onCancel={onClose}
        />
      </form>
    </AcademicsModalShell>
  );
}
